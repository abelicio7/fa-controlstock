-- Phase 3: Resellers, Deliveries, Consignment, Attachments, and Custody Stock Movements

-- 1. Enums
CREATE TYPE public.delivery_status AS ENUM (
  'active',
  'partially_settled',
  'settled',
  'cancelled'
);

CREATE TYPE public.delivery_item_status AS ENUM (
  'with_reseller',
  'sold',
  'returned',
  'damaged',
  'lost'
);

-- 2. Resellers (managed internally by store staff; no system login)
CREATE TABLE public.resellers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name text NOT NULL CHECK (length(trim(full_name)) >= 2),
  business_name text,
  phone text NOT NULL CHECK (length(trim(phone)) >= 3),
  alt_phone text,
  document_number text,
  address text,
  credit_limit_mzn numeric(12, 2) CHECK (credit_limit_mzn IS NULL OR credit_limit_mzn >= 0),
  notes text,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_resellers_is_active ON public.resellers (is_active);
CREATE INDEX idx_resellers_created_by ON public.resellers (created_by);

CREATE TRIGGER trg_resellers_updated
  BEFORE UPDATE ON public.resellers
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 3. Track current reseller custody on individual units
ALTER TABLE public.product_units
  ADD COLUMN IF NOT EXISTS current_reseller_id uuid REFERENCES public.resellers(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_product_units_current_reseller_id
  ON public.product_units (current_reseller_id);

-- 4. Consignment Deliveries
CREATE SEQUENCE IF NOT EXISTS public.delivery_code_seq START 1;

CREATE TABLE public.deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  delivery_code text NOT NULL UNIQUE DEFAULT (
    'ENT-' || to_char(now(), 'YYYYMMDD') || '-' || lpad(nextval('public.delivery_code_seq')::text, 4, '0')
  ),
  reseller_id uuid NOT NULL REFERENCES public.resellers(id) ON DELETE RESTRICT,
  delivered_at timestamptz NOT NULL DEFAULT now(),
  expected_return_at date,
  status public.delivery_status NOT NULL DEFAULT 'active',
  notes text,
  delivered_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_deliveries_reseller_id ON public.deliveries (reseller_id);
CREATE INDEX idx_deliveries_status ON public.deliveries (status);
CREATE INDEX idx_deliveries_delivered_at ON public.deliveries (delivered_at DESC);
CREATE INDEX idx_deliveries_delivered_by ON public.deliveries (delivered_by);

CREATE TRIGGER trg_deliveries_updated
  BEFORE UPDATE ON public.deliveries
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 5. Consignment Delivery Items
CREATE TABLE public.delivery_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  delivery_id uuid NOT NULL REFERENCES public.deliveries(id) ON DELETE CASCADE,
  variant_id uuid NOT NULL REFERENCES public.product_variants(id) ON DELETE RESTRICT,
  unit_id uuid REFERENCES public.product_units(id) ON DELETE RESTRICT,
  quantity integer NOT NULL DEFAULT 1 CHECK (quantity > 0),
  quantity_sold integer NOT NULL DEFAULT 0 CHECK (quantity_sold >= 0),
  quantity_returned integer NOT NULL DEFAULT 0 CHECK (quantity_returned >= 0),
  agreed_liquidation_price_mzn numeric(12, 2) NOT NULL CHECK (agreed_liquidation_price_mzn >= 0),
  status public.delivery_item_status NOT NULL DEFAULT 'with_reseller',
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (quantity_sold + quantity_returned <= quantity),
  CHECK (unit_id IS NULL OR quantity = 1)
);

CREATE INDEX idx_delivery_items_delivery_id ON public.delivery_items (delivery_id);
CREATE INDEX idx_delivery_items_variant_id ON public.delivery_items (variant_id);
CREATE INDEX idx_delivery_items_unit_id ON public.delivery_items (unit_id);
CREATE UNIQUE INDEX idx_delivery_items_active_unit
  ON public.delivery_items (unit_id)
  WHERE unit_id IS NOT NULL AND status = 'with_reseller';

CREATE TRIGGER trg_delivery_items_updated
  BEFORE UPDATE ON public.delivery_items
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 6. Delivery Attachments (signed delivery notes, IDs, photos)
CREATE TABLE public.delivery_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  delivery_id uuid NOT NULL REFERENCES public.deliveries(id) ON DELETE CASCADE,
  file_name text NOT NULL,
  storage_path text NOT NULL UNIQUE,
  mime_type text,
  file_size_bytes bigint CHECK (file_size_bytes IS NULL OR file_size_bytes >= 0),
  uploaded_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_delivery_attachments_delivery_id ON public.delivery_attachments (delivery_id);
CREATE INDEX idx_delivery_attachments_uploaded_by ON public.delivery_attachments (uploaded_by);

-- 7. Link inventory movements optionally to a delivery for full traceability
ALTER TABLE public.inventory_movements
  ADD COLUMN IF NOT EXISTS delivery_id uuid REFERENCES public.deliveries(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_inventory_movements_delivery_id
  ON public.inventory_movements (delivery_id);

-- 8. Transactional RPC: Create consignment delivery and move custody atomically
CREATE OR REPLACE FUNCTION public.create_consignment_delivery(
  p_reseller_id uuid,
  p_expected_return_at date DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_items jsonb DEFAULT '[]'::jsonb
)
RETURNS TABLE (delivery_id uuid, delivery_code text)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := (select auth.uid());
  v_reseller_active boolean;
  v_delivery_id uuid;
  v_delivery_code text;
  v_item jsonb;
  v_variant_id uuid;
  v_unit_id uuid;
  v_qty integer;
  v_price numeric(12, 2);
  v_item_notes text;
  v_tracking public.product_tracking_type;
  v_stock_available integer;
  v_unit_status public.unit_status;
  v_unit_variant_id uuid;
BEGIN
  IF v_user_id IS NULL OR NOT private.is_staff() THEN
    RAISE EXCEPTION 'Acesso reservado a membros ativos da equipa.';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Adicione pelo menos um item à entrega em consignação.';
  END IF;

  SELECT r.is_active
  INTO v_reseller_active
  FROM public.resellers r
  WHERE r.id = p_reseller_id;

  IF v_reseller_active IS NULL THEN
    RAISE EXCEPTION 'Revendedor não encontrado.';
  END IF;

  IF NOT v_reseller_active THEN
    RAISE EXCEPTION 'Este revendedor está inativo e não pode receber novas consignações.';
  END IF;

  INSERT INTO public.deliveries (reseller_id, expected_return_at, notes, delivered_by)
  VALUES (p_reseller_id, p_expected_return_at, p_notes, v_user_id)
  RETURNING id, deliveries.delivery_code INTO v_delivery_id, v_delivery_code;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_variant_id := (v_item->>'variant_id')::uuid;
    v_unit_id := NULLIF(v_item->>'unit_id', '')::uuid;
    v_qty := coalesce((v_item->>'quantity')::integer, 1);
    v_price := (v_item->>'agreed_liquidation_price_mzn')::numeric(12, 2);
    v_item_notes := NULLIF(trim(coalesce(v_item->>'notes', '')), '');

    IF v_price IS NULL OR v_price < 0 THEN
      RAISE EXCEPTION 'Preço de liquidação inválido num dos itens.';
    END IF;

    SELECT p.tracking_type, pv.stock_available
    INTO v_tracking, v_stock_available
    FROM public.product_variants pv
    JOIN public.products p ON p.id = pv.product_id
    WHERE pv.id = v_variant_id
    FOR UPDATE OF pv;

    IF v_tracking IS NULL THEN
      RAISE EXCEPTION 'Variante não encontrada.';
    END IF;

    IF v_tracking = 'unit'::public.product_tracking_type THEN
      IF v_unit_id IS NULL THEN
        RAISE EXCEPTION 'Selecione a unidade específica (IMEI/Série) para o produto unitário.';
      END IF;

      SELECT u.status, u.variant_id
      INTO v_unit_status, v_unit_variant_id
      FROM public.product_units u
      WHERE u.id = v_unit_id
      FOR UPDATE;

      IF v_unit_status IS NULL OR v_unit_variant_id <> v_variant_id THEN
        RAISE EXCEPTION 'Unidade inválida para a variante selecionada.';
      END IF;

      IF v_unit_status <> 'available'::public.unit_status THEN
        RAISE EXCEPTION 'Uma das unidades selecionadas já não está disponível em loja.';
      END IF;

      UPDATE public.product_units
      SET status = 'with_reseller'::public.unit_status,
          current_reseller_id = p_reseller_id
      WHERE id = v_unit_id;

      INSERT INTO public.delivery_items (
        delivery_id, variant_id, unit_id, quantity, agreed_liquidation_price_mzn, notes
      )
      VALUES (v_delivery_id, v_variant_id, v_unit_id, 1, v_price, v_item_notes);

      INSERT INTO public.inventory_movements (
        variant_id, unit_id, delivery_id, movement_type, quantity, from_status, to_status, reason, notes, performed_by
      )
      VALUES (
        v_variant_id,
        v_unit_id,
        v_delivery_id,
        'consignment_out'::public.inventory_movement_type,
        1,
        'available'::public.unit_status,
        'with_reseller'::public.unit_status,
        'Entrega em consignação ' || v_delivery_code,
        v_item_notes,
        v_user_id
      );
    ELSE
      IF v_unit_id IS NOT NULL THEN
        RAISE EXCEPTION 'Produtos por quantidade não usam identificador individual de unidade.';
      END IF;

      IF v_qty <= 0 OR v_qty > v_stock_available THEN
        RAISE EXCEPTION 'Stock disponível insuficiente para a quantidade solicitada.';
      END IF;

      UPDATE public.product_variants
      SET stock_available = stock_available - v_qty,
          stock_with_reseller = stock_with_reseller + v_qty
      WHERE id = v_variant_id;

      INSERT INTO public.delivery_items (
        delivery_id, variant_id, unit_id, quantity, agreed_liquidation_price_mzn, notes
      )
      VALUES (v_delivery_id, v_variant_id, NULL, v_qty, v_price, v_item_notes);

      INSERT INTO public.inventory_movements (
        variant_id, unit_id, delivery_id, movement_type, quantity, from_status, to_status, reason, notes, performed_by
      )
      VALUES (
        v_variant_id,
        NULL,
        v_delivery_id,
        'consignment_out'::public.inventory_movement_type,
        v_qty,
        'available'::public.unit_status,
        'with_reseller'::public.unit_status,
        'Entrega em consignação ' || v_delivery_code,
        v_item_notes,
        v_user_id
      );
    END IF;
  END LOOP;

  RETURN QUERY SELECT v_delivery_id, v_delivery_code;
END;
$$;

-- 9. Transactional RPC: Cancel an unsettled delivery and return custody to store
CREATE OR REPLACE FUNCTION public.cancel_consignment_delivery(
  p_delivery_id uuid,
  p_reason text DEFAULT 'Entrega cancelada pela loja'
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := (select auth.uid());
  v_delivery RECORD;
  v_item RECORD;
BEGIN
  IF v_user_id IS NULL OR NOT private.is_staff() THEN
    RAISE EXCEPTION 'Acesso reservado a membros ativos da equipa.';
  END IF;

  SELECT d.id, d.delivery_code, d.status
  INTO v_delivery
  FROM public.deliveries d
  WHERE d.id = p_delivery_id
  FOR UPDATE;

  IF v_delivery.id IS NULL THEN
    RAISE EXCEPTION 'Entrega não encontrada.';
  END IF;

  IF v_delivery.status <> 'active'::public.delivery_status THEN
    RAISE EXCEPTION 'Apenas entregas ativas sem acertos podem ser canceladas.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.delivery_items di
    WHERE di.delivery_id = p_delivery_id
      AND (di.quantity_sold > 0 OR di.quantity_returned > 0 OR di.status <> 'with_reseller'::public.delivery_item_status)
  ) THEN
    RAISE EXCEPTION 'Esta entrega já possui vendas ou devoluções registadas.';
  END IF;

  FOR v_item IN
    SELECT di.* FROM public.delivery_items di WHERE di.delivery_id = p_delivery_id FOR UPDATE
  LOOP
    IF v_item.unit_id IS NOT NULL THEN
      UPDATE public.product_units
      SET status = 'available'::public.unit_status,
          current_reseller_id = NULL
      WHERE id = v_item.unit_id;
    ELSE
      UPDATE public.product_variants
      SET stock_available = stock_available + v_item.quantity,
          stock_with_reseller = stock_with_reseller - v_item.quantity
      WHERE id = v_item.variant_id;
    END IF;

    UPDATE public.delivery_items
    SET status = 'returned'::public.delivery_item_status,
        quantity_returned = v_item.quantity
    WHERE id = v_item.id;

    INSERT INTO public.inventory_movements (
      variant_id, unit_id, delivery_id, movement_type, quantity, from_status, to_status, reason, performed_by
    )
    VALUES (
      v_item.variant_id,
      v_item.unit_id,
      p_delivery_id,
      'return_in'::public.inventory_movement_type,
      v_item.quantity,
      'with_reseller'::public.unit_status,
      'available'::public.unit_status,
      coalesce(NULLIF(trim(p_reason), ''), 'Cancelamento de entrega ' || v_delivery.delivery_code),
      v_user_id
    );
  END LOOP;

  UPDATE public.deliveries
  SET status = 'cancelled'::public.delivery_status
  WHERE id = p_delivery_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_consignment_delivery(uuid, date, text, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cancel_consignment_delivery(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_consignment_delivery(uuid, date, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_consignment_delivery(uuid, text) TO authenticated;

-- 10. Row-Level Security & Grants
REVOKE ALL ON public.resellers FROM anon;
REVOKE ALL ON public.deliveries FROM anon;
REVOKE ALL ON public.delivery_items FROM anon;
REVOKE ALL ON public.delivery_attachments FROM anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.resellers TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.deliveries TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.delivery_items TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.delivery_attachments TO authenticated;

ALTER TABLE public.resellers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_attachments ENABLE ROW LEVEL SECURITY;

-- Resellers policies
CREATE POLICY "Active staff can read resellers"
  ON public.resellers FOR SELECT TO authenticated
  USING (private.is_staff());

CREATE POLICY "Active staff can create resellers"
  ON public.resellers FOR INSERT TO authenticated
  WITH CHECK (private.is_staff());

CREATE POLICY "Active staff can update resellers"
  ON public.resellers FOR UPDATE TO authenticated
  USING (private.is_staff())
  WITH CHECK (private.is_staff());

CREATE POLICY "Admins can delete resellers"
  ON public.resellers FOR DELETE TO authenticated
  USING (private.is_admin());

-- Deliveries policies
CREATE POLICY "Active staff can read deliveries"
  ON public.deliveries FOR SELECT TO authenticated
  USING (private.is_staff());

CREATE POLICY "Active staff can create deliveries"
  ON public.deliveries FOR INSERT TO authenticated
  WITH CHECK (private.is_staff());

CREATE POLICY "Active staff can update deliveries"
  ON public.deliveries FOR UPDATE TO authenticated
  USING (private.is_staff())
  WITH CHECK (private.is_staff());

-- Delivery items policies
CREATE POLICY "Active staff can read delivery items"
  ON public.delivery_items FOR SELECT TO authenticated
  USING (private.is_staff());

CREATE POLICY "Active staff can create delivery items"
  ON public.delivery_items FOR INSERT TO authenticated
  WITH CHECK (private.is_staff());

CREATE POLICY "Active staff can update delivery items"
  ON public.delivery_items FOR UPDATE TO authenticated
  USING (private.is_staff())
  WITH CHECK (private.is_staff());

-- Delivery attachments policies
CREATE POLICY "Active staff can read delivery attachments"
  ON public.delivery_attachments FOR SELECT TO authenticated
  USING (private.is_staff());

CREATE POLICY "Active staff can create delivery attachments"
  ON public.delivery_attachments FOR INSERT TO authenticated
  WITH CHECK (private.is_staff());

CREATE POLICY "Active staff can delete delivery attachments"
  ON public.delivery_attachments FOR DELETE TO authenticated
  USING (private.is_staff());

-- 11. Private Storage Bucket for Delivery Attachments
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'delivery-attachments',
  'delivery-attachments',
  false,
  10485760,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "Active staff can view delivery attachment objects"
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'delivery-attachments' AND private.is_staff());

CREATE POLICY "Active staff can upload delivery attachment objects"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'delivery-attachments' AND private.is_staff());

CREATE POLICY "Active staff can update delivery attachment objects"
  ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'delivery-attachments' AND private.is_staff())
  WITH CHECK (bucket_id = 'delivery-attachments' AND private.is_staff());

CREATE POLICY "Active staff can delete delivery attachment objects"
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'delivery-attachments' AND private.is_staff());
