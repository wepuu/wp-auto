-- Optional operator migration. Requires 001–013. Never installed by service startup.
BEGIN;
SET LOCAL lock_timeout = '5s';

DROP TRIGGER IF EXISTS guard_refresh_v1 ON oauth.secret_artifacts;
DROP TRIGGER IF EXISTS expire_refresh_v1 ON platform.grants;

CREATE FUNCTION oauth.guard_refresh_v2() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  requested text[];
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.model <> 'RefreshToken' AND NEW.model <> 'RefreshToken' THEN RETURN NEW; END IF;
    IF (NEW.model,NEW.lookup_version,NEW.artifact_hash,NEW.tenant_id,NEW.partition_kind,NEW.payload,NEW.created_at)
       IS DISTINCT FROM
       (OLD.model,OLD.lookup_version,OLD.artifact_hash,OLD.tenant_id,OLD.partition_kind,OLD.payload,OLD.created_at) THEN
      RAISE EXCEPTION 'refresh_write_denied' USING ERRCODE = 'WP401';
    END IF;
    IF NEW.consumed_at IS NOT DISTINCT FROM OLD.consumed_at THEN
      -- The existing replay procedure may expire an already expired family again.
      NEW.expires_at := LEAST(NEW.expires_at, OLD.expires_at);
      RETURN NEW;
    END IF;
    IF OLD.consumed_at IS NOT NULL OR NEW.expires_at IS DISTINCT FROM OLD.expires_at THEN
      RAISE EXCEPTION 'refresh_write_denied' USING ERRCODE = 'WP401';
    END IF;
  ELSIF NEW.model <> 'RefreshToken' THEN
    RETURN NEW;
  ELSIF NEW.consumed_at IS NOT NULL THEN
    RAISE EXCEPTION 'refresh_write_denied' USING ERRCODE = 'WP401';
  END IF;
  IF NEW.expires_at IS NULL OR NEW.expires_at <= clock_timestamp()
     OR jsonb_typeof(NEW.payload->'grantId') IS DISTINCT FROM 'string'
     OR jsonb_typeof(NEW.payload->'accountId') IS DISTINCT FROM 'string'
     OR jsonb_typeof(NEW.payload->'clientId') IS DISTINCT FROM 'string'
     OR jsonb_typeof(NEW.payload->'scope') IS DISTINCT FROM 'string'
     OR jsonb_typeof(NEW.payload->'resource') IS DISTINCT FROM 'string' THEN
    RAISE EXCEPTION 'refresh_write_denied' USING ERRCODE = 'WP401';
  END IF;
  SELECT array_agg(s ORDER BY s) INTO requested
    FROM unnest(string_to_array(NEW.payload->>'scope', ' ')) AS s
    WHERE s NOT IN ('offline_access', 'openid');

  -- Never wait behind a revoker that might itself be waiting for this token.
  PERFORM 1 FROM platform.grants g
    JOIN platform.sites s ON (s.tenant_id,s.id) = (g.tenant_id,g.site_id)
    JOIN platform.tenants t ON t.id = g.tenant_id
    JOIN platform.accounts a ON a.id = g.subject_id
    JOIN platform.tenant_memberships m ON (m.tenant_id,m.account_id) = (g.tenant_id,g.subject_id)
    JOIN oauth.clients c ON c.client_id = g.client_id
    WHERE g.id = NEW.payload->>'grantId'
      AND g.subject_id = NEW.payload->>'accountId'
      AND g.client_id = NEW.payload->>'clientId'
      AND s.resource_uri = NEW.payload->>'resource'
      AND (NEW.tenant_id IS NULL OR NEW.tenant_id = g.tenant_id)
      AND g.status = 'active' AND s.status = 'active' AND a.status = 'active'
      AND m.status = 'active' AND t.status = 'active' AND c.status = 'active'
      AND requested = ARRAY(SELECT unnest(g.scopes) ORDER BY 1)
    FOR SHARE OF g,s,t,a,m,c NOWAIT;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'refresh_write_denied' USING ERRCODE = 'WP401';
  END IF;
  RETURN NEW;
EXCEPTION WHEN lock_not_available THEN
  RAISE EXCEPTION 'refresh_write_denied' USING ERRCODE = 'WP401';
END $$;

CREATE FUNCTION oauth.expire_refresh_v2() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NEW.status <> 'revoked' OR OLD.status = 'revoked' THEN RETURN NEW; END IF;
  UPDATE oauth.secret_artifacts
    SET expires_at = LEAST(expires_at, clock_timestamp()), updated_at = clock_timestamp()
    WHERE model = 'RefreshToken' AND payload->>'grantId' = NEW.id
      AND (expires_at IS NULL OR expires_at > clock_timestamp());
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION oauth.guard_refresh_v2(), oauth.expire_refresh_v2() FROM PUBLIC;

CREATE TRIGGER guard_refresh_v2 BEFORE INSERT OR UPDATE
ON oauth.secret_artifacts FOR EACH ROW
EXECUTE FUNCTION oauth.guard_refresh_v2();

CREATE TRIGGER expire_refresh_v2 AFTER UPDATE ON platform.grants
FOR EACH ROW
EXECUTE FUNCTION oauth.expire_refresh_v2();
COMMIT;
