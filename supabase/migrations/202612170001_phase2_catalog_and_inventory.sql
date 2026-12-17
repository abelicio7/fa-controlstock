-- Phase 2: Catalog, Product Variants, Unit Identifiers, and Inventory

-- 1. Enums
CREATE TYPE public.product_tracking_type AS ENUM ('unit', 'quantity');

CREATE TYPE public.unit_status AS ENUM (
  'available',
  'with_reseller',
  'sold',
  'pending_inspection',
  'damaged',
  'lost'
);

CREATE TYPE public.inventory_movement_type AS ENUM (
  'stock_in',
  'adjustment_in',
  'adjustment_out',
  'status_change',
  'consignment_out',
  'return_in',
  'sale_out'
);

-- 2. Categories
CREATE TABLE public.categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  description text,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_categories_is_active ON public.categories (is_active);
CREATE INDEX idx_categories_created_by ON public.categories (created_by);

CREATE TRIGGER trg_categories_updated
  BEFORE UPDATE ON public.categories
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 3. Products
CREATE TABLE public.products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id uuid REFERENCES public.categories(id) ON DELETE SET NULL,
  name text NOT NULL,
  brand text,
  model text,
  description text,
  tracking_type public.product_tracking_type NOT NULL DEFAULT 'unit',
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_products_category_id ON public.products (category_id);
CREATE INDEX idx_products_is_active ON public.products (is_active);
CREATE INDEX idx_products_created_by ON public.products (created_by);

CREATE TRIGGER trg_products_updated
  BEFORE UPDATE ON public.products
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 4. Product Variants
CREATE TABLE public.product_variants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  sku text NOT NULL UNIQUE,
  name text NOT NULL,
  attributes jsonb NOT NULL DEFAULT '{}'::jsonb,
  cost_price_mzn numeric(12, 2) NOT NULL DEFAULT 0 CHECK (cost_price_mzn >= 0),
  liquidation_price_mzn numeric(12, 2) NOT NULL DEFAULT 0 CHECK (liquidation_price_mzn >= 0),
  suggested_sale_price_mzn numeric(12, 2) CHECK (suggested_sale_price_mzn IS NULL OR suggested_sale_price_mzn >= 0),
  min_stock_alert integer NOT NULL DEFAULT 0 CHECK (min_stock_alert >= 0),
  stock_available integer NOT NULL DEFAULT 0 CHECK (stock_available >= 0),
  stock_with_reseller integer NOT NULL DEFAULT 0 CHECK (stock_with_reseller >= 0),
  stock_pending_inspection integer NOT NULL DEFAULT 0 CHECK (stock_pending_inspection >= 0),
  stock_damaged integer NOT NULL DEFAULT 0 CHECK (stock_damaged >= 0),
  stock_lost integer NOT NULL DEFAULT 0 CHECK (stock_lost >= 0),
  stock_sold integer NOT NULL DEFAULT 0 CHECK (stock_sold >= 0),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_product_variants_product_id ON public.product_variants (product_id);
CREATE INDEX idx_product_variants_is_active ON public.product_variants (is_active);

CREATE TRIGGER trg_product_variants_updated
  BEFORE UPDATE ON public.product_variants
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 5. Individual Unit Identifiers (IMEI, Serial Number, Internal Unit Code)
CREATE TABLE public.product_units (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  variant_id uuid NOT NULL REFERENCES public.product_variants(id) ON DELETE RESTRICT,
  unit_code text NOT NULL UNIQUE CHECK (length(trim(unit_code)) > 0),
  imei text UNIQUE CHECK (imei IS NULL OR length(trim(imei)) > 0),
  serial_number text UNIQUE CHECK (serial_number IS NULL OR length(trim(serial_number)) > 0),
  status public.unit_status NOT NULL DEFAULT 'available',
  condition_notes text,
  acquired_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_product_units_variant_id ON public.product_units (variant_id);
CREATE INDEX idx_product_units_status ON public.product_units (status);
CREATE INDEX idx_product_units_created_by ON public.product_units (created_by);

CREATE TRIGGER trg_product_units_updated
  BEFORE UPDATE ON public.product_units
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 6. Inventory Movements Ledger
CREATE TABLE public.inventory_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  variant_id uuid NOT NULL REFERENCES public.product_variants(id) ON DELETE RESTRICT,
  unit_id uuid REFERENCES public.product_units(id) ON DELETE SET NULL,
  movement_type public.inventory_movement_type NOT NULL,
  quantity integer NOT NULL CHECK (quantity > 0),
  from_status public.unit_status,
  to_status public.unit_status,
  reason text NOT NULL,
  notes text,
  performed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_inventory_movements_variant_id ON public.inventory_movements (variant_id);
CREATE INDEX idx_inventory_movements_unit_id ON public.inventory_movements (unit_id);
CREATE INDEX idx_inventory_movements_performed_by ON public.inventory_movements (performed_by);
CREATE INDEX idx_inventory_movements_created_at ON public.inventory_movements (created_at DESC);

-- 7. Keep variant stock counters synchronized for unit-tracked products
CREATE OR REPLACE FUNCTION private.recompute_variant_unit_counts(_variant_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_tracking public.product_tracking_type;
BEGIN
  SELECT p.tracking_type
  INTO v_tracking
  FROM public.product_variants pv
  JOIN public.products p ON p.id = pv.product_id
  WHERE pv.id = _variant_id;

  IF v_tracking IS DISTINCT FROM 'unit'::public.product_tracking_type THEN
    RETURN;
  END IF;

  UPDATE public.product_variants pv
  SET
    stock_available = coalesce((SELECT count(*)::int FROM public.product_units u WHERE u.variant_id = _variant_id AND u.status = 'available'), 0),
    stock_with_reseller = coalesce((SELECT count(*)::int FROM public.product_units u WHERE u.variant_id = _variant_id AND u.status = 'with_reseller'), 0),
    stock_pending_inspection = coalesce((SELECT count(*)::int FROM public.product_units u WHERE u.variant_id = _variant_id AND u.status = 'pending_inspection'), 0),
    stock_damaged = coalesce((SELECT count(*)::int FROM public.product_units u WHERE u.variant_id = _variant_id AND u.status = 'damaged'), 0),
    stock_lost = coalesce((SELECT count(*)::int FROM public.product_units u WHERE u.variant_id = _variant_id AND u.status = 'lost'), 0),
    stock_sold = coalesce((SELECT count(*)::int FROM public.product_units u WHERE u.variant_id = _variant_id AND u.status = 'sold'), 0)
  WHERE pv.id = _variant_id;
END;
$$;

REVOKE ALL ON FUNCTION private.recompute_variant_unit_counts(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.sync_variant_counts_from_units()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM private.recompute_variant_unit_counts(OLD.variant_id);
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.variant_id IS DISTINCT FROM NEW.variant_id THEN
    PERFORM private.recompute_variant_unit_counts(OLD.variant_id);
  END IF;

  PERFORM private.recompute_variant_unit_counts(NEW.variant_id);
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_variant_counts_from_units() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_product_units_sync_counts
  AFTER INSERT OR UPDATE OF status, variant_id OR DELETE ON public.product_units
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_variant_counts_from_units();

-- 8. Row-Level Security & Grants
REVOKE ALL ON public.categories FROM anon;
REVOKE ALL ON public.products FROM anon;
REVOKE ALL ON public.product_variants FROM anon;
REVOKE ALL ON public.product_units FROM anon;
REVOKE ALL ON public.inventory_movements FROM anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.categories TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.products TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.product_variants TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.product_units TO authenticated;
GRANT SELECT, INSERT ON public.inventory_movements TO authenticated;

ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_variants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_units ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_movements ENABLE ROW LEVEL SECURITY;

-- Categories policies
CREATE POLICY "Active staff can read categories"
  ON public.categories FOR SELECT TO authenticated
  USING (private.is_staff());

CREATE POLICY "Active staff can create categories"
  ON public.categories FOR INSERT TO authenticated
  WITH CHECK (private.is_staff());

CREATE POLICY "Active staff can update categories"
  ON public.categories FOR UPDATE TO authenticated
  USING (private.is_staff())
  WITH CHECK (private.is_staff());

CREATE POLICY "Admins can delete categories"
  ON public.categories FOR DELETE TO authenticated
  USING (private.is_admin());

-- Products policies
CREATE POLICY "Active staff can read products"
  ON public.products FOR SELECT TO authenticated
  USING (private.is_staff());

CREATE POLICY "Active staff can create products"
  ON public.products FOR INSERT TO authenticated
  WITH CHECK (private.is_staff());

CREATE POLICY "Active staff can update products"
  ON public.products FOR UPDATE TO authenticated
  USING (private.is_staff())
  WITH CHECK (private.is_staff());

CREATE POLICY "Admins can delete products"
  ON public.products FOR DELETE TO authenticated
  USING (private.is_admin());

-- Product variants policies
CREATE POLICY "Active staff can read product variants"
  ON public.product_variants FOR SELECT TO authenticated
  USING (private.is_staff());

CREATE POLICY "Active staff can create product variants"
  ON public.product_variants FOR INSERT TO authenticated
  WITH CHECK (private.is_staff());

CREATE POLICY "Active staff can update product variants"
  ON public.product_variants FOR UPDATE TO authenticated
  USING (private.is_staff())
  WITH CHECK (private.is_staff());

CREATE POLICY "Admins can delete product variants"
  ON public.product_variants FOR DELETE TO authenticated
  USING (private.is_admin());

-- Product units policies
CREATE POLICY "Active staff can read product units"
  ON public.product_units FOR SELECT TO authenticated
  USING (private.is_staff());

CREATE POLICY "Active staff can create product units"
  ON public.product_units FOR INSERT TO authenticated
  WITH CHECK (private.is_staff());

CREATE POLICY "Active staff can update product units"
  ON public.product_units FOR UPDATE TO authenticated
  USING (private.is_staff())
  WITH CHECK (private.is_staff());

CREATE POLICY "Admins can delete product units"
  ON public.product_units FOR DELETE TO authenticated
  USING (private.is_admin());

-- Inventory movements policies (append-only audit trail for staff)
CREATE POLICY "Active staff can read inventory movements"
  ON public.inventory_movements FOR SELECT TO authenticated
  USING (private.is_staff());

CREATE POLICY "Active staff can record inventory movements"
  ON public.inventory_movements FOR INSERT TO authenticated
  WITH CHECK (private.is_staff());
