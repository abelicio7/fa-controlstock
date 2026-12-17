-- Phase 4: Sales, Payments, Returns & Inspection, and Reseller Statements

-- 1. Enums
CREATE TYPE public.sale_channel AS ENUM ('consignment', 'direct');

CREATE TYPE public.payment_method AS ENUM (
  'cash',
  'mpesa',
  'emola',
  'bank_transfer',
  'pos',
  'other'
);

CREATE TYPE public.return_inspection_status AS ENUM (
  'pending_inspection',
  'approved_available',
  'marked_damaged',
  'marked_lost'
);

-- 2. Sequences
CREATE SEQUENCE IF NOT EXISTS public.sale_code_seq START 1;
CREATE SEQUENCE IF NOT EXISTS public.payment_code_seq START 1;
CREATE SEQUENCE IF NOT EXISTS public.return_code_seq START 1;

-- 3. Sales & Sale Items
CREATE TABLE public.sales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_code text NOT NULL UNIQUE DEFAULT (
    'VND-' || to_char(now(), 'YYYYMMDD') || '-' || lpad(nextval('public.sale_code_seq')::text, 4, '0')
  ),
  channel public.sale_channel NOT NULL,
  reseller_id uuid REFERENCES public.resellers(id) ON DELETE RESTRICT,
  delivery_id uuid REFERENCES public.deliveries(id) ON DELETE RESTRICT,
  customer_name text,
  customer_phone text,
  sold_at timestamptz NOT NULL DEFAULT now(),
  total_final_price_mzn numeric(12, 2) NOT NULL DEFAULT 0 CHECK (total_final_price_mzn >= 0),
  total_liquidation_due_mzn numeric(12, 2) NOT NULL DEFAULT 0 CHECK (total_liquidation_due_mzn >= 0),
  notes text,
  recorded_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (channel <> 'consignment' OR reseller_id IS NOT NULL)
);

CREATE INDEX idx_sales_reseller_id ON public.sales (reseller_id);
CREATE INDEX idx_sales_delivery_id ON public.sales (delivery_id);
CREATE INDEX idx_sales_sold_at ON public.sales (sold_at DESC);
CREATE INDEX idx_sales_recorded_by ON public.sales (recorded_by);

CREATE TRIGGER trg_sales_updated
  BEFORE UPDATE ON public.sales
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.sale_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id uuid NOT NULL REFERENCES public.sales(id) ON DELETE CASCADE,
  delivery_item_id uuid REFERENCES public.delivery_items(id) ON DELETE RESTRICT,
  variant_id uuid NOT NULL REFERENCES public.product_variants(id) ON DELETE RESTRICT,
  unit_id uuid REFERENCES public.product_units(id) ON DELETE RESTRICT,
  quantity integer NOT NULL CHECK (quantity > 0),
  final_unit_price_mzn numeric(12, 2) NOT NULL CHECK (final_unit_price_mzn >= 0),
  liquidation_unit_price_mzn numeric(12, 2) NOT NULL CHECK (liquidation_unit_price_mzn >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (unit_id IS NULL OR quantity = 1)
);

CREATE INDEX idx_sale_items_sale_id ON public.sale_items (sale_id);
CREATE INDEX idx_sale_items_delivery_item_id ON public.sale_items (delivery_item_id);
CREATE INDEX idx_sale_items_variant_id ON public.sale_items (variant_id);
CREATE UNIQUE INDEX idx_sale_items_unique_unit
  ON public.sale_items (unit_id)
  WHERE unit_id IS NOT NULL;

-- 4. Payments
CREATE TABLE public.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_code text NOT NULL UNIQUE DEFAULT (
    'PAG-' || to_char(now(), 'YYYYMMDD') || '-' || lpad(nextval('public.payment_code_seq')::text, 4, '0')
  ),
  reseller_id uuid REFERENCES public.resellers(id) ON DELETE RESTRICT,
  sale_id uuid REFERENCES public.sales(id) ON DELETE SET NULL,
  amount_mzn numeric(12, 2) NOT NULL CHECK (amount_mzn > 0),
  method public.payment_method NOT NULL DEFAULT 'cash',
  reference text,
  paid_at timestamptz NOT NULL DEFAULT now(),
  notes text,
  received_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_payments_reseller_id ON public.payments (reseller_id);
CREATE INDEX idx_payments_sale_id ON public.payments (sale_id);
CREATE INDEX idx_payments_paid_at ON public.payments (paid_at DESC);
CREATE INDEX idx_payments_received_by ON public.payments (received_by);

-- 5. Consignment Returns & Inspection
CREATE TABLE public.consignment_returns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  return_code text NOT NULL UNIQUE DEFAULT (
    'DEV-' || to_char(now(), 'YYYYMMDD') || '-' || lpad(nextval('public.return_code_seq')::text, 4, '0')
  ),
  reseller_id uuid NOT NULL REFERENCES public.resellers(id) ON DELETE RESTRICT,
  delivery_id uuid NOT NULL REFERENCES public.deliveries(id) ON DELETE RESTRICT,
  delivery_item_id uuid NOT NULL REFERENCES public.delivery_items(id) ON DELETE RESTRICT,
  variant_id uuid NOT NULL REFERENCES public.product_variants(id) ON DELETE RESTRICT,
  unit_id uuid REFERENCES public.product_units(id) ON DELETE RESTRICT,
  quantity integer NOT NULL CHECK (quantity > 0),
  inspection_status public.return_inspection_status NOT NULL DEFAULT 'pending_inspection',
  reason text NOT NULL,
  inspection_notes text,
  returned_at timestamptz NOT NULL DEFAULT now(),
  inspected_at timestamptz,
  recorded_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  inspected_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_consignment_returns_reseller_id ON public.consignment_returns (reseller_id);
CREATE INDEX idx_consignment_returns_delivery_id ON public.consignment_returns (delivery_id);
CREATE INDEX idx_consignment_returns_delivery_item_id ON public.consignment_returns (delivery_item_id);
CREATE INDEX idx_consignment_returns_variant_id ON public.consignment_returns (variant_id);
CREATE INDEX idx_consignment_returns_unit_id ON public.consignment_returns (unit_id);
CREATE INDEX idx_consignment_returns_status ON public.consignment_returns (inspection_status);

CREATE TRIGGER trg_consignment_returns_updated
  BEFORE UPDATE ON public.consignment_returns
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 6. Helper to recalculate delivery status
CREATE OR REPLACE FUNCTION private.refresh_delivery_status(_delivery_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_current_status public.delivery_status;
  v_has_open boolean;
  v_has_settled_qty boolean;
BEGIN
  SELECT status INTO v_current_status FROM public.deliveries WHERE id = _delivery_id;
  IF v_current_status IS NULL OR v_current_status = 'cancelled'::public.delivery_status THEN
    RETURN;
  END IF;

  SELECT
    EXISTS (
      SELECT 1 FROM public.delivery_items di
      WHERE di.delivery_id = _delivery_id
        AND di.status = 'with_reseller'::public.delivery_item_status
        AND (di.quantity - di.quantity_sold - di.quantity_returned) > 0
    ),
    EXISTS (
      SELECT 1 FROM public.delivery_items di
      WHERE di.delivery_id = _delivery_id
        AND (di.quantity_sold > 0 OR di.quantity_returned > 0 OR di.status <> 'with_reseller'::public.delivery_item_status)
    )
  INTO v_has_open, v_has_settled_qty;

  IF NOT v_has_open THEN
    UPDATE public.deliveries SET status = 'settled'::public.delivery_status WHERE id = _delivery_id;
  ELSIF v_has_settled_qty THEN
    UPDATE public.deliveries SET status = 'partially_settled'::public.delivery_status WHERE id = _delivery_id;
  ELSE
    UPDATE public.deliveries SET status = 'active'::public.delivery_status WHERE id = _delivery_id;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION private.refresh_delivery_status(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.refresh_delivery_status(uuid) TO authenticated;

-- 7. Transactional RPC: Record Sale (consignment or direct) with optional initial payment
CREATE OR REPLACE FUNCTION public.record_sale(
  p_channel public.sale_channel,
  p_reseller_id uuid DEFAULT NULL,
  p_customer_name text DEFAULT NULL,
  p_customer_phone text DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_items jsonb DEFAULT '[]'::jsonb,
  p_initial_payment_mzn numeric(12, 2) DEFAULT 0,
  p_payment_method public.payment_method DEFAULT 'cash',
  p_payment_reference text DEFAULT NULL
)
RETURNS TABLE (sale_id uuid, sale_code text)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := (select auth.uid());
  v_sale_id uuid;
  v_sale_code text;
  v_primary_delivery_id uuid := NULL;
  v_item jsonb;
  v_delivery_item RECORD;
  v_variant RECORD;
  v_unit RECORD;
  v_delivery_item_id uuid;
  v_variant_id uuid;
  v_unit_id uuid;
  v_qty integer;
  v_final_price numeric(12, 2);
  v_liq_price numeric(12, 2);
  v_total_final numeric(12, 2) := 0;
  v_total_liq numeric(12, 2) := 0;
  v_open_qty integer;
BEGIN
  IF v_user_id IS NULL OR NOT private.is_staff() THEN
    RAISE EXCEPTION 'Acesso reservado a membros ativos da equipa.';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Adicione pelo menos um item à venda.';
  END IF;

  IF p_channel = 'consignment'::public.sale_channel AND p_reseller_id IS NULL THEN
    RAISE EXCEPTION 'Selecione o revendedor para registar uma venda em consignação.';
  END IF;

  INSERT INTO public.sales (
    channel,
    reseller_id,
    customer_name,
    customer_phone,
    notes,
    recorded_by
  )
  VALUES (
    p_channel,
    CASE WHEN p_channel = 'consignment'::public.sale_channel THEN p_reseller_id ELSE NULL END,
    NULLIF(trim(coalesce(p_customer_name, '')), ''),
    NULLIF(trim(coalesce(p_customer_phone, '')), ''),
    NULLIF(trim(coalesce(p_notes, '')), ''),
    v_user_id
  )
  RETURNING id, sales.sale_code INTO v_sale_id, v_sale_code;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_qty := coalesce((v_item->>'quantity')::integer, 1);
    v_final_price := (v_item->>'final_unit_price_mzn')::numeric(12, 2);

    IF v_qty <= 0 OR v_final_price IS NULL OR v_final_price < 0 THEN
      RAISE EXCEPTION 'Quantidade ou preço final inválido num dos itens.';
    END IF;

    IF p_channel = 'consignment'::public.sale_channel THEN
      v_delivery_item_id := (v_item->>'delivery_item_id')::uuid;
      IF v_delivery_item_id IS NULL THEN
        RAISE EXCEPTION 'Item de consignação não especificado.';
      END IF;

      SELECT
        di.*,
        d.reseller_id,
        d.delivery_code,
        d.status AS delivery_status
      INTO v_delivery_item
      FROM public.delivery_items di
      JOIN public.deliveries d ON d.id = di.delivery_id
      WHERE di.id = v_delivery_item_id
      FOR UPDATE OF di;

      IF v_delivery_item.id IS NULL THEN
        RAISE EXCEPTION 'Item entregue em consignação não encontrado.';
      END IF;

      IF v_delivery_item.reseller_id <> p_reseller_id THEN
        RAISE EXCEPTION 'Todos os itens da venda devem pertencer ao mesmo revendedor.';
      END IF;

      IF v_delivery_item.delivery_status NOT IN ('active'::public.delivery_status, 'partially_settled'::public.delivery_status)
         OR v_delivery_item.status <> 'with_reseller'::public.delivery_item_status THEN
        RAISE EXCEPTION 'Um dos itens selecionados já foi encerrado ou devolvido.';
      END IF;

      v_open_qty := v_delivery_item.quantity - v_delivery_item.quantity_sold - v_delivery_item.quantity_returned;
      IF v_qty > v_open_qty THEN
        RAISE EXCEPTION 'Quantidade vendida excede o saldo em consignação deste item.';
      END IF;

      v_liq_price := v_delivery_item.agreed_liquidation_price_mzn;
      IF v_primary_delivery_id IS NULL THEN
        v_primary_delivery_id := v_delivery_item.delivery_id;
      END IF;

      UPDATE public.delivery_items
      SET
        quantity_sold = quantity_sold + v_qty,
        status = CASE
          WHEN (quantity_sold + v_qty + quantity_returned) >= quantity
            THEN 'sold'::public.delivery_item_status
          ELSE status
        END
      WHERE id = v_delivery_item.id;

      IF v_delivery_item.unit_id IS NOT NULL THEN
        SELECT * INTO v_unit FROM public.product_units WHERE id = v_delivery_item.unit_id FOR UPDATE;
        IF v_unit.status <> 'with_reseller'::public.unit_status THEN
          RAISE EXCEPTION 'A unidade física já não consta em posse do revendedor.';
        END IF;

        UPDATE public.product_units
        SET status = 'sold'::public.unit_status,
            current_reseller_id = NULL
        WHERE id = v_unit.id;
      ELSE
        UPDATE public.product_variants
        SET stock_with_reseller = stock_with_reseller - v_qty,
            stock_sold = stock_sold + v_qty
        WHERE id = v_delivery_item.variant_id;
      END IF;

      INSERT INTO public.sale_items (
        sale_id, delivery_item_id, variant_id, unit_id, quantity, final_unit_price_mzn, liquidation_unit_price_mzn
      )
      VALUES (
        v_sale_id, v_delivery_item.id, v_delivery_item.variant_id, v_delivery_item.unit_id, v_qty, v_final_price, v_liq_price
      );

      INSERT INTO public.inventory_movements (
        variant_id, unit_id, delivery_id, movement_type, quantity, from_status, to_status, reason, performed_by
      )
      VALUES (
        v_delivery_item.variant_id,
        v_delivery_item.unit_id,
        v_delivery_item.delivery_id,
        'sale_out'::public.inventory_movement_type,
        v_qty,
        'with_reseller'::public.unit_status,
        'sold'::public.unit_status,
        'Venda em consignação ' || v_sale_code || ' (' || v_delivery_item.delivery_code || ')',
        v_user_id
      );

      PERFORM private.refresh_delivery_status(v_delivery_item.delivery_id);
    ELSE
      v_variant_id := (v_item->>'variant_id')::uuid;
      v_unit_id := NULLIF(v_item->>'unit_id', '')::uuid;

      SELECT pv.id, pv.stock_available, p.tracking_type
      INTO v_variant
      FROM public.product_variants pv
      JOIN public.products p ON p.id = pv.product_id
      WHERE pv.id = v_variant_id
      FOR UPDATE OF pv;

      IF v_variant.id IS NULL THEN
        RAISE EXCEPTION 'Variante não encontrada.';
      END IF;

      v_liq_price := v_final_price;

      IF v_variant.tracking_type = 'unit'::public.product_tracking_type THEN
        IF v_unit_id IS NULL THEN
          RAISE EXCEPTION 'Selecione a unidade (IMEI/Série) para o produto unitário.';
        END IF;

        SELECT * INTO v_unit FROM public.product_units WHERE id = v_unit_id FOR UPDATE;
        IF v_unit.id IS NULL OR v_unit.variant_id <> v_variant_id OR v_unit.status <> 'available'::public.unit_status THEN
          RAISE EXCEPTION 'Unidade indisponível para venda direta.';
        END IF;

        UPDATE public.product_units
        SET status = 'sold'::public.unit_status,
            current_reseller_id = NULL
        WHERE id = v_unit.id;
      ELSE
        IF v_unit_id IS NOT NULL THEN
          RAISE EXCEPTION 'Produto por quantidade não aceita unidade individual.';
        END IF;
        IF v_qty > v_variant.stock_available THEN
          RAISE EXCEPTION 'Stock disponível insuficiente na loja para esta venda.';
        END IF;

        UPDATE public.product_variants
        SET stock_available = stock_available - v_qty,
            stock_sold = stock_sold + v_qty
        WHERE id = v_variant_id;
      END IF;

      INSERT INTO public.sale_items (
        sale_id, delivery_item_id, variant_id, unit_id, quantity, final_unit_price_mzn, liquidation_unit_price_mzn
      )
      VALUES (
        v_sale_id, NULL, v_variant_id, v_unit_id, v_qty, v_final_price, v_liq_price
      );

      INSERT INTO public.inventory_movements (
        variant_id, unit_id, movement_type, quantity, from_status, to_status, reason, performed_by
      )
      VALUES (
        v_variant_id,
        v_unit_id,
        'sale_out'::public.inventory_movement_type,
        v_qty,
        'available'::public.unit_status,
        'sold'::public.unit_status,
        'Venda direta em loja ' || v_sale_code,
        v_user_id
      );
    END IF;

    v_total_final := v_total_final + (v_qty * v_final_price);
    v_total_liq := v_total_liq + (v_qty * v_liq_price);
  END LOOP;

  UPDATE public.sales
  SET
    delivery_id = v_primary_delivery_id,
    total_final_price_mzn = v_total_final,
    total_liquidation_due_mzn = v_total_liq
  WHERE id = v_sale_id;

  IF coalesce(p_initial_payment_mzn, 0) > 0 THEN
    INSERT INTO public.payments (
      reseller_id,
      sale_id,
      amount_mzn,
      method,
      reference,
      notes,
      received_by
    )
    VALUES (
      CASE WHEN p_channel = 'consignment'::public.sale_channel THEN p_reseller_id ELSE NULL END,
      v_sale_id,
      p_initial_payment_mzn,
      coalesce(p_payment_method, 'cash'::public.payment_method),
      NULLIF(trim(coalesce(p_payment_reference, '')), ''),
      'Pagamento registado na venda ' || v_sale_code,
      v_user_id
    );
  END IF;

  RETURN QUERY SELECT v_sale_id, v_sale_code;
END;
$$;

-- 8. Transactional RPC: Record Consignment Return (moves stock to pending_inspection)
CREATE OR REPLACE FUNCTION public.record_consignment_return(
  p_delivery_item_id uuid,
  p_quantity integer DEFAULT 1,
  p_reason text DEFAULT 'Devolução de consignação',
  p_notes text DEFAULT NULL
)
RETURNS TABLE (return_id uuid, return_code text)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := (select auth.uid());
  v_di RECORD;
  v_open_qty integer;
  v_return_id uuid;
  v_return_code text;
BEGIN
  IF v_user_id IS NULL OR NOT private.is_staff() THEN
    RAISE EXCEPTION 'Acesso reservado a membros ativos da equipa.';
  END IF;

  SELECT di.*, d.reseller_id, d.delivery_code, d.status AS delivery_status
  INTO v_di
  FROM public.delivery_items di
  JOIN public.deliveries d ON d.id = di.delivery_id
  WHERE di.id = p_delivery_item_id
  FOR UPDATE OF di;

  IF v_di.id IS NULL THEN
    RAISE EXCEPTION 'Item de entrega não encontrado.';
  END IF;

  IF v_di.delivery_status NOT IN ('active'::public.delivery_status, 'partially_settled'::public.delivery_status)
     OR v_di.status <> 'with_reseller'::public.delivery_item_status THEN
    RAISE EXCEPTION 'Este item já não está em aberto com o revendedor.';
  END IF;

  v_open_qty := v_di.quantity - v_di.quantity_sold - v_di.quantity_returned;
  IF p_quantity <= 0 OR p_quantity > v_open_qty THEN
    RAISE EXCEPTION 'Quantidade de devolução inválida para o saldo em aberto.';
  END IF;

  UPDATE public.delivery_items
  SET
    quantity_returned = quantity_returned + p_quantity,
    status = CASE
      WHEN (quantity_sold + quantity_returned + p_quantity) >= quantity
        THEN 'returned'::public.delivery_item_status
      ELSE status
    END
  WHERE id = v_di.id;

  IF v_di.unit_id IS NOT NULL THEN
    UPDATE public.product_units
    SET status = 'pending_inspection'::public.unit_status,
        current_reseller_id = NULL,
        condition_notes = coalesce(NULLIF(trim(coalesce(p_notes, '')), ''), condition_notes)
    WHERE id = v_di.unit_id;
  ELSE
    UPDATE public.product_variants
    SET stock_with_reseller = stock_with_reseller - p_quantity,
        stock_pending_inspection = stock_pending_inspection + p_quantity
    WHERE id = v_di.variant_id;
  END IF;

  INSERT INTO public.consignment_returns (
    reseller_id,
    delivery_id,
    delivery_item_id,
    variant_id,
    unit_id,
    quantity,
    reason,
    inspection_notes,
    recorded_by
  )
  VALUES (
    v_di.reseller_id,
    v_di.delivery_id,
    v_di.id,
    v_di.variant_id,
    v_di.unit_id,
    p_quantity,
    coalesce(NULLIF(trim(coalesce(p_reason, '')), ''), 'Devolução de consignação'),
    NULLIF(trim(coalesce(p_notes, '')), ''),
    v_user_id
  )
  RETURNING id, consignment_returns.return_code INTO v_return_id, v_return_code;

  INSERT INTO public.inventory_movements (
    variant_id, unit_id, delivery_id, movement_type, quantity, from_status, to_status, reason, notes, performed_by
  )
  VALUES (
    v_di.variant_id,
    v_di.unit_id,
    v_di.delivery_id,
    'return_in'::public.inventory_movement_type,
    p_quantity,
    'with_reseller'::public.unit_status,
    'pending_inspection'::public.unit_status,
    'Devolução ' || v_return_code || ' (' || v_di.delivery_code || ')',
    NULLIF(trim(coalesce(p_notes, '')), ''),
    v_user_id
  );

  PERFORM private.refresh_delivery_status(v_di.delivery_id);

  RETURN QUERY SELECT v_return_id, v_return_code;
END;
$$;

-- 9. Transactional RPC: Inspect Returned Item
CREATE OR REPLACE FUNCTION public.inspect_consignment_return(
  p_return_id uuid,
  p_decision public.return_inspection_status,
  p_inspection_notes text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := (select auth.uid());
  v_ret RECORD;
  v_target_unit_status public.unit_status;
BEGIN
  IF v_user_id IS NULL OR NOT private.is_staff() THEN
    RAISE EXCEPTION 'Acesso reservado a membros ativos da equipa.';
  END IF;

  IF p_decision NOT IN (
    'approved_available'::public.return_inspection_status,
    'marked_damaged'::public.return_inspection_status,
    'marked_lost'::public.return_inspection_status
  ) THEN
    RAISE EXCEPTION 'Decisão de inspecção inválida.';
  END IF;

  SELECT * INTO v_ret
  FROM public.consignment_returns
  WHERE id = p_return_id
  FOR UPDATE;

  IF v_ret.id IS NULL THEN
    RAISE EXCEPTION 'Registo de devolução não encontrado.';
  END IF;

  IF v_ret.inspection_status <> 'pending_inspection'::public.return_inspection_status THEN
    RAISE EXCEPTION 'Esta devolução já foi inspecionada.';
  END IF;

  v_target_unit_status := CASE p_decision
    WHEN 'approved_available'::public.return_inspection_status THEN 'available'::public.unit_status
    WHEN 'marked_damaged'::public.return_inspection_status THEN 'damaged'::public.unit_status
    ELSE 'lost'::public.unit_status
  END;

  IF v_ret.unit_id IS NOT NULL THEN
    UPDATE public.product_units
    SET status = v_target_unit_status,
        condition_notes = coalesce(NULLIF(trim(coalesce(p_inspection_notes, '')), ''), condition_notes)
    WHERE id = v_ret.unit_id;

    IF p_decision IN ('marked_damaged'::public.return_inspection_status, 'marked_lost'::public.return_inspection_status) THEN
      UPDATE public.delivery_items
      SET status = CASE
        WHEN p_decision = 'marked_damaged'::public.return_inspection_status THEN 'damaged'::public.delivery_item_status
        ELSE 'lost'::public.delivery_item_status
      END
      WHERE id = v_ret.delivery_item_id;
    END IF;
  ELSE
    UPDATE public.product_variants
    SET
      stock_pending_inspection = stock_pending_inspection - v_ret.quantity,
      stock_available = stock_available + CASE WHEN p_decision = 'approved_available'::public.return_inspection_status THEN v_ret.quantity ELSE 0 END,
      stock_damaged = stock_damaged + CASE WHEN p_decision = 'marked_damaged'::public.return_inspection_status THEN v_ret.quantity ELSE 0 END,
      stock_lost = stock_lost + CASE WHEN p_decision = 'marked_lost'::public.return_inspection_status THEN v_ret.quantity ELSE 0 END
    WHERE id = v_ret.variant_id;
  END IF;

  UPDATE public.consignment_returns
  SET
    inspection_status = p_decision,
    inspection_notes = NULLIF(trim(coalesce(p_inspection_notes, '')), ''),
    inspected_at = now(),
    inspected_by = v_user_id
  WHERE id = p_return_id;

  INSERT INTO public.inventory_movements (
    variant_id, unit_id, delivery_id, movement_type, quantity, from_status, to_status, reason, notes, performed_by
  )
  VALUES (
    v_ret.variant_id,
    v_ret.unit_id,
    v_ret.delivery_id,
    'status_change'::public.inventory_movement_type,
    v_ret.quantity,
    'pending_inspection'::public.unit_status,
    v_target_unit_status,
    'Inspecção da devolução ' || v_ret.return_code,
    NULLIF(trim(coalesce(p_inspection_notes, '')), ''),
    v_user_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.record_sale(public.sale_channel, uuid, text, text, text, jsonb, numeric, public.payment_method, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_consignment_return(uuid, integer, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.inspect_consignment_return(uuid, public.return_inspection_status, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.record_sale(public.sale_channel, uuid, text, text, text, jsonb, numeric, public.payment_method, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_consignment_return(uuid, integer, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.inspect_consignment_return(uuid, public.return_inspection_status, text) TO authenticated;

-- 10. Row-Level Security & Grants
REVOKE ALL ON public.sales FROM anon;
REVOKE ALL ON public.sale_items FROM anon;
REVOKE ALL ON public.payments FROM anon;
REVOKE ALL ON public.consignment_returns FROM anon;

GRANT SELECT, INSERT, UPDATE ON public.sales TO authenticated;
GRANT SELECT, INSERT ON public.sale_items TO authenticated;
GRANT SELECT, INSERT ON public.payments TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.consignment_returns TO authenticated;

ALTER TABLE public.sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sale_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consignment_returns ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Active staff can read sales"
  ON public.sales FOR SELECT TO authenticated USING (private.is_staff());

CREATE POLICY "Active staff can create sales"
  ON public.sales FOR INSERT TO authenticated WITH CHECK (private.is_staff());

CREATE POLICY "Active staff can update sales"
  ON public.sales FOR UPDATE TO authenticated USING (private.is_staff()) WITH CHECK (private.is_staff());

CREATE POLICY "Active staff can read sale items"
  ON public.sale_items FOR SELECT TO authenticated USING (private.is_staff());

CREATE POLICY "Active staff can create sale items"
  ON public.sale_items FOR INSERT TO authenticated WITH CHECK (private.is_staff());

CREATE POLICY "Active staff can read payments"
  ON public.payments FOR SELECT TO authenticated USING (private.is_staff());

CREATE POLICY "Active staff can record payments"
  ON public.payments FOR INSERT TO authenticated WITH CHECK (private.is_staff());

CREATE POLICY "Active staff can read consignment returns"
  ON public.consignment_returns FOR SELECT TO authenticated USING (private.is_staff());

CREATE POLICY "Active staff can create consignment returns"
  ON public.consignment_returns FOR INSERT TO authenticated WITH CHECK (private.is_staff());

CREATE POLICY "Active staff can update consignment returns"
  ON public.consignment_returns FOR UPDATE TO authenticated USING (private.is_staff()) WITH CHECK (private.is_staff());
