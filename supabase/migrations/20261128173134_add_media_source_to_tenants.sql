ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS media_source text NOT NULL DEFAULT 'drive';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'tenants_media_source_check'
      AND conrelid = 'public.tenants'::regclass
  ) THEN
    ALTER TABLE public.tenants
      ADD CONSTRAINT tenants_media_source_check
      CHECK (media_source = ANY (ARRAY['drive'::text, 'internal'::text]));
  END IF;
END $$;
