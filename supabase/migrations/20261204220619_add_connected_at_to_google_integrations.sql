ALTER TABLE public.google_integrations
  ADD COLUMN IF NOT EXISTS connected_at timestamptz;

UPDATE public.google_integrations
SET connected_at = COALESCE(connected_at, updated_at)
WHERE refresh_token IS NOT NULL AND refresh_token <> '';

GRANT SELECT (connected_at) ON TABLE public.google_integrations TO authenticated;
