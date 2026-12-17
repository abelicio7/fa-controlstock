-- Phase 6: Composite & Partial Indexes for Reporting and Alert Queries

CREATE INDEX IF NOT EXISTS idx_deliveries_active_expected_return
  ON public.deliveries (expected_return_at)
  WHERE status IN ('active', 'partially_settled') AND expected_return_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_delivery_items_with_reseller_delivery
  ON public.delivery_items (delivery_id)
  WHERE status = 'with_reseller';

CREATE INDEX IF NOT EXISTS idx_sales_reseller_sold_at
  ON public.sales (reseller_id, sold_at DESC)
  WHERE reseller_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_payments_reseller_paid_at
  ON public.payments (reseller_id, paid_at DESC)
  WHERE reseller_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_product_variants_active_low_stock
  ON public.product_variants (product_id, stock_available)
  WHERE is_active = true AND min_stock_alert > 0;
