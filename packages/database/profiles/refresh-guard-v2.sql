-- Operator only. Authorization ledger 001-013 and 015. Never run at startup.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
LOCK TABLE public.wepuu_schema_migrations IN SHARE MODE;
LOCK TABLE platform.grants, oauth.secret_artifacts IN SHARE ROW EXCLUSIVE MODE;

DO $preflight$
BEGIN
  IF EXISTS (
    SELECT 1 FROM (VALUES
      ('001_foundation.sql', '9053f812cbb2bafe1a3b4068cc8458110329bbe65bce8f8a932fbd8f4216d513'),
      ('002_pairing_and_grants.sql', 'cb490789b324ffc48f1aa2ee28c4be1f359128b6ec370f2881609f011321db2d'),
      ('003_account_login.sql', '1b111491e2496dd14010482f67eca8ab0e6b2841a8f4c2078cd72147bab37203'),
      ('004_grant_reconsent.sql', '5fb8d523916894711e9c0bbfdb1d2c292cf58bb5b75b61090a32e66efe171b20'),
      ('005_token_lifecycle.sql', 'a1ea478ea15875ff7b5585c886a6480d76db7bef1e94621876a6f891e23b6177'),
      ('006_oauth_client_id_constraint.sql', '5cfa878e4b8408e66746c5cc50687fd7404127764b34460bf428cfbbb49a0b0d'),
      ('007_deletion_lifecycle.sql', '24169eb85e00fcf26e53ad8a08955c319330e2348c0acbb7f7eb1024ff14b999'),
      ('008_account_workspaces.sql', '56662fd2b0a9e921bb8bba5e9a60ee2ac9a6728632824ae0eed0c1817457b32d'),
      ('009_local_signing_custody.sql', '38e11fc0e52050daa630dd2125ada0e0798de90d016b0ec6b56c8073563a7402'),
      ('010_better_auth_schema.sql', '22726362c945e743acf05b66cdeb8b98758fa21778bc30a688c731b9f7238369'),
      ('011_account_auth_links.sql', 'de833a37625641c7c4ba9a0028a929967957015bc2a8addcf1568101d35f87dd'),
      ('012_better_auth_identity_uniqueness.sql', '7b47198a50237e3b27b606249e9de4539d38a03e7caf93386bbd0ba8dcaa5544'),
      ('013_email_otp_login.sql', 'a91d41a20c8664c19545f32e339f834c791d6c409abc4f4cbc3d19a8ea115717'),
      ('015_email_otp_send_budget.sql', '35a2efb46872e3b195a9363e5a1f0dfce5b50346b30f431146a60e734c43d0ac')
    ) AS expected(name, sha256)
    FULL JOIN public.wepuu_schema_migrations AS actual USING (name, sha256)
    WHERE expected.name IS NULL OR actual.name IS NULL
  ) THEN
    RAISE EXCEPTION 'refresh_guard_ledger_mismatch';
  END IF;
  IF to_regprocedure('oauth.guard_refresh_v2()') IS NOT NULL
     OR to_regprocedure('oauth.expire_refresh_v2()') IS NOT NULL THEN
    RAISE EXCEPTION 'refresh_guard_already_installed';
  END IF;
END $preflight$;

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
