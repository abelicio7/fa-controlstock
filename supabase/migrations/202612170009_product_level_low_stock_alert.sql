-- ============================================================================
-- Move low-stock alert threshold to products for unit-tracked electronics
-- ============================================================================

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS min_stock_alert integer NOT NULL DEFAULT 0 CHECK (min_stock_alert >= 0);

CREATE INDEX IF NOT EXISTS idx_products_active_low_stock
  ON public.products (id)
  WHERE is_active = true AND min_stock_alert > 0;

-- Clear legacy per-variant low-stock thresholds on unit-tracked products (IMEI/Serial)
UPDATE public.product_variants pv
SET min_stock_alert = 0
FROM public.products p
WHERE p.id = pv.product_id
  AND p.tracking_type = 'unit'::public.product_tracking_type
  AND pv.min_stock_alert <> 0;
