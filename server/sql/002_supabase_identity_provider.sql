-- Allow 'supabase' identity provider for ES256/JWKS authenticated Supabase sessions
ALTER TABLE public.user_identities
  DROP CONSTRAINT IF EXISTS user_identities_provider_check;

ALTER TABLE public.user_identities
  ADD CONSTRAINT user_identities_provider_check
  CHECK (provider IN ('google.com', 'password', 'passkey', 'firebase_migrated', 'supabase'));
