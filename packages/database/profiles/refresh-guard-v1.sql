-- Optional operator migration. Requires 001–013. Never installed by service startup.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE FUNCTION oauth.guard_refresh_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  requested text[];
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.consumed_at IS NULL OR OLD.consumed_at IS NOT NULL OR NEW.payload IS DISTINCT FROM OLD.payload) THEN
    RAISE EXCEPTION 'refresh_write_denied' USING ERRCODE = 'WP401';
  END IF;
  IF NEW.expires_at IS NULL OR NEW.expires_at <= clock_timestamp()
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

CREATE FUNCTION oauth.expire_refresh_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  UPDATE oauth.secret_artifacts
    SET expires_at = LEAST(expires_at, clock_timestamp()), updated_at = clock_timestamp()
    WHERE model = 'RefreshToken' AND payload->>'grantId' = NEW.id
      AND (expires_at IS NULL OR expires_at > clock_timestamp());
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION oauth.guard_refresh_v1(), oauth.expire_refresh_v1() FROM PUBLIC;

CREATE TRIGGER guard_refresh_v1 BEFORE INSERT OR UPDATE OF consumed_at, payload
ON oauth.secret_artifacts FOR EACH ROW WHEN (NEW.model = 'RefreshToken')
EXECUTE FUNCTION oauth.guard_refresh_v1();

CREATE TRIGGER expire_refresh_v1 AFTER UPDATE OF status ON platform.grants
FOR EACH ROW WHEN (NEW.status = 'revoked' AND OLD.status IS DISTINCT FROM NEW.status)
EXECUTE FUNCTION oauth.expire_refresh_v1();
COMMIT;
