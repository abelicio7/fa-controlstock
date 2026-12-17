-- ============================================================================
-- Daily Email Reports via Resend (Store Settings)
-- ============================================================================

ALTER TABLE public.store_settings
  ADD COLUMN IF NOT EXISTS daily_report_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS daily_report_email text,
  ADD COLUMN IF NOT EXISTS daily_report_include_telegram boolean NOT NULL DEFAULT true;
