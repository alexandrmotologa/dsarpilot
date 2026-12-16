-- Isolated schema and tables for dsarpilot on Supabase Postgres.
-- Configure environment variables in Vercel / .env.local:
--   SUPABASE_URL, SUPABASE_API_KEY, DSARPILOT_SERVER_DB_SECRET

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

CREATE SCHEMA IF NOT EXISTS dsarpilot_internal;
REVOKE ALL ON SCHEMA dsarpilot_internal FROM PUBLIC;
GRANT USAGE ON SCHEMA dsarpilot_internal TO anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS dsarpilot_internal.app_config (
  key text PRIMARY KEY,
  secret_hash text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON TABLE dsarpilot_internal.app_config FROM PUBLIC, anon, authenticated;
ALTER TABLE dsarpilot_internal.app_config ENABLE ROW LEVEL SECURITY;

-- Populate server secret hash (lowercase hex SHA-256 of DSARPILOT_SERVER_DB_SECRET):
-- INSERT INTO dsarpilot_internal.app_config (key, secret_hash)
-- VALUES ('server_secret', '<SHA256_OF_DSARPILOT_SERVER_DB_SECRET>')
-- ON CONFLICT (key) DO UPDATE SET secret_hash = EXCLUDED.secret_hash, updated_at = now();

CREATE OR REPLACE FUNCTION dsarpilot_internal.verify_server_secret()
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  provided text;
  expected_hash text;
BEGIN
  provided := coalesce(current_setting('request.headers', true)::jsonb ->> 'x-dsarpilot-server-secret', '');
  IF provided = '' THEN
    RETURN false;
  END IF;
  SELECT secret_hash INTO expected_hash
  FROM dsarpilot_internal.app_config
  WHERE key = 'server_secret'
  LIMIT 1;
  IF expected_hash IS NULL THEN
    RETURN false;
  END IF;
  RETURN encode(extensions.digest(convert_to(provided, 'UTF8'), 'sha256'), 'hex') = expected_hash;
END;
$$;

REVOKE ALL ON FUNCTION dsarpilot_internal.verify_server_secret() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION dsarpilot_internal.verify_server_secret() TO anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS public.dsarpilot_workspaces (
  id text PRIMARY KEY,
  version int NOT NULL DEFAULT 1,
  policy jsonb NOT NULL,
  metrics jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.dsarpilot_requests (
  workspace_id text NOT NULL REFERENCES public.dsarpilot_workspaces(id) ON DELETE CASCADE,
  id text NOT NULL,
  reference_code text NOT NULL,
  request_type text NOT NULL,
  subject_name text NOT NULL,
  subject_email text NOT NULL,
  subject_phone text NOT NULL DEFAULT '',
  subject_iban text NOT NULL DEFAULT '',
  customer_id text NOT NULL DEFAULT '',
  identity_verified boolean NOT NULL DEFAULT false,
  verification_method text NOT NULL DEFAULT 'pending',
  intake_date text NOT NULL,
  due_date text NOT NULL,
  extended_days int NOT NULL DEFAULT 0,
  extension_justification text NOT NULL DEFAULT '',
  status text NOT NULL,
  dpo_signoff boolean NOT NULL DEFAULT false,
  dpo_reviewer text NOT NULL DEFAULT '',
  dpo_notes text NOT NULL DEFAULT '',
  sources jsonb NOT NULL DEFAULT '[]'::jsonb,
  records jsonb NOT NULL DEFAULT '[]'::jsonb,
  redaction_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  response_letter text NOT NULL DEFAULT '',
  ai_engine text NOT NULL DEFAULT 'deterministic-fallback',
  created_at text NOT NULL,
  updated_at text NOT NULL,
  PRIMARY KEY (workspace_id, id)
);

CREATE TABLE IF NOT EXISTS public.dsarpilot_audit_log (
  workspace_id text NOT NULL REFERENCES public.dsarpilot_workspaces(id) ON DELETE CASCADE,
  id text NOT NULL,
  timestamp text NOT NULL,
  request_id text NOT NULL DEFAULT '',
  actor text NOT NULL,
  actor_name text NOT NULL,
  action text NOT NULL,
  summary text NOT NULL,
  minutes_saved int NOT NULL DEFAULT 0,
  PRIMARY KEY (workspace_id, id)
);

CREATE TABLE IF NOT EXISTS public.dsarpilot_outbox (
  workspace_id text NOT NULL REFERENCES public.dsarpilot_workspaces(id) ON DELETE CASCADE,
  id text NOT NULL,
  timestamp text NOT NULL,
  channel text NOT NULL,
  recipient text NOT NULL,
  subject text NOT NULL,
  body_preview text NOT NULL,
  payload_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  delivery_status text NOT NULL,
  request_id text NOT NULL DEFAULT '',
  PRIMARY KEY (workspace_id, id)
);

CREATE TABLE IF NOT EXISTS public.dsarpilot_rate_limits (
  key text PRIMARY KEY,
  window_hits bigint[] NOT NULL DEFAULT '{}'::bigint[],
  day_key text NOT NULL,
  day_count int NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.dsarpilot_workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dsarpilot_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dsarpilot_audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dsarpilot_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dsarpilot_rate_limits ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.dsarpilot_workspaces TO anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.dsarpilot_requests TO anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.dsarpilot_audit_log TO anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.dsarpilot_outbox TO anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.dsarpilot_rate_limits TO anon, authenticated, service_role;

CREATE POLICY dsarpilot_workspaces_server_only ON public.dsarpilot_workspaces
  FOR ALL TO anon, authenticated
  USING (dsarpilot_internal.verify_server_secret())
  WITH CHECK (dsarpilot_internal.verify_server_secret());

CREATE POLICY dsarpilot_requests_server_only ON public.dsarpilot_requests
  FOR ALL TO anon, authenticated
  USING (dsarpilot_internal.verify_server_secret())
  WITH CHECK (dsarpilot_internal.verify_server_secret());

CREATE POLICY dsarpilot_audit_server_only ON public.dsarpilot_audit_log
  FOR ALL TO anon, authenticated
  USING (dsarpilot_internal.verify_server_secret())
  WITH CHECK (dsarpilot_internal.verify_server_secret());

CREATE POLICY dsarpilot_outbox_server_only ON public.dsarpilot_outbox
  FOR ALL TO anon, authenticated
  USING (dsarpilot_internal.verify_server_secret())
  WITH CHECK (dsarpilot_internal.verify_server_secret());

CREATE POLICY dsarpilot_rate_limits_server_only ON public.dsarpilot_rate_limits
  FOR ALL TO anon, authenticated
  USING (dsarpilot_internal.verify_server_secret())
  WITH CHECK (dsarpilot_internal.verify_server_secret());
