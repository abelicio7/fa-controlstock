-- Phase 7: Separate Operator Portal, Admin-only Catalog Controls, Operation Photos, Realtime, and Alert Channels

-- 1. Add operation photo columns and external alert settings
ALTER TABLE public.deliveries
  ADD COLUMN IF NOT EXISTS photo_path text;

ALTER TABLE public.sales
  ADD COLUMN IF NOT EXISTS photo_path text;

ALTER TABLE public.consignment_returns
  ADD COLUMN IF NOT EXISTS photo_path text;

ALTER TABLE public.store_settings
  ADD COLUMN IF NOT EXISTS whatsapp_notifications_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS whatsapp_notify_phone text,
  ADD COLUMN IF NOT EXISTS telegram_notifications_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS telegram_chat_id text;

-- 2. Tighten Catalog & Direct Stock RLS: Only Admins can create/edit/delete catalog & initial stock.
--    Operators have read access to catalog/units and act exclusively through operational flows.
DROP POLICY IF EXISTS "Active staff can create categories" ON public.categories;
DROP POLICY IF EXISTS "Active staff can update categories" ON public.categories;
CREATE POLICY "Admins can create categories"
  ON public.categories FOR INSERT TO authenticated
  WITH CHECK (private.is_admin());
CREATE POLICY "Admins can update categories"
  ON public.categories FOR UPDATE TO authenticated
  USING (private.is_admin())
  WITH CHECK (private.is_admin());

DROP POLICY IF EXISTS "Active staff can create products" ON public.products;
DROP POLICY IF EXISTS "Active staff can update products" ON public.products;
CREATE POLICY "Admins can create products"
  ON public.products FOR INSERT TO authenticated
  WITH CHECK (private.is_admin());
CREATE POLICY "Admins can update products"
  ON public.products FOR UPDATE TO authenticated
  USING (private.is_admin())
  WITH CHECK (private.is_admin());

DROP POLICY IF EXISTS "Active staff can create product variants" ON public.product_variants;
DROP POLICY IF EXISTS "Active staff can update product variants" ON public.product_variants;
CREATE POLICY "Admins can create product variants"
  ON public.product_variants FOR INSERT TO authenticated
  WITH CHECK (private.is_admin());
CREATE POLICY "Admins can update product variants"
  ON public.product_variants FOR UPDATE TO authenticated
  USING (private.is_admin())
  WITH CHECK (private.is_admin());

DROP POLICY IF EXISTS "Active staff can create product units" ON public.product_units;
DROP POLICY IF EXISTS "Active staff can update product units" ON public.product_units;
CREATE POLICY "Admins can create product units"
  ON public.product_units FOR INSERT TO authenticated
  WITH CHECK (private.is_admin());
CREATE POLICY "Admins can update product units"
  ON public.product_units FOR UPDATE TO authenticated
  USING (private.is_admin())
  WITH CHECK (private.is_admin());

-- 3. Upgrade transactional RPCs to SECURITY DEFINER with strict private.is_staff() checks
--    so operators can record exits, sales, and returns safely without direct UPDATE access to stock tables.

CREATE OR REPLACE FUNCTION private.refresh_delivery_status(_delivery_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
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

REVOKE ALL ON FUNCTION private.refresh_delivery_status(uuid) FROM PUBLIC, anon, authenticated;

-- Drop old signatures before recreating with p_photo_path support
DROP FUNCTION IF EXISTS public.create_consignment_delivery(uuid, date, text, jsonb);
CREATE OR REPLACE FUNCTION public.create_consignment_delivery(
  p_reseller_id uuid,
  p_expected_return_at date DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_items jsonb DEFAULT '[]'::jsonb,
  p_photo_path text DEFAULT NULL
)
RETURNS TABLE (delivery_id uuid, delivery_code text)
LANGUAGE plpgsql
SECURITY DEFINER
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
  v_photo_path text := NULLIF(trim(coalesce(p_photo_path, '')), '');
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

  INSERT INTO public.deliveries (reseller_id, expected_return_at, notes, delivered_by, photo_path)
  VALUES (p_reseller_id, p_expected_return_at, p_notes, v_user_id, v_photo_path)
  RETURNING id, deliveries.delivery_code INTO v_delivery_id, v_delivery_code;

  IF v_photo_path IS NOT NULL THEN
    INSERT INTO public.delivery_attachments (delivery_id, file_name, storage_path, uploaded_by)
    VALUES (v_delivery_id, 'Foto da entrega / saída', v_photo_path, v_user_id)
    ON CONFLICT (storage_path) DO NOTHING;
  END IF;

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

CREATE OR REPLACE FUNCTION public.cancel_consignment_delivery(
  p_delivery_id uuid,
  p_reason text DEFAULT 'Entrega cancelada pela loja'
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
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

DROP FUNCTION IF EXISTS public.record_sale(public.sale_channel, uuid, text, text, text, jsonb, numeric, public.payment_method, text);
CREATE OR REPLACE FUNCTION public.record_sale(
  p_channel public.sale_channel,
  p_reseller_id uuid DEFAULT NULL,
  p_customer_name text DEFAULT NULL,
  p_customer_phone text DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_items jsonb DEFAULT '[]'::jsonb,
  p_initial_payment_mzn numeric(12, 2) DEFAULT 0,
  p_payment_method public.payment_method DEFAULT 'cash',
  p_payment_reference text DEFAULT NULL,
  p_photo_path text DEFAULT NULL
)
RETURNS TABLE (sale_id uuid, sale_code text)
LANGUAGE plpgsql
SECURITY DEFINER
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
  v_photo_path text := NULLIF(trim(coalesce(p_photo_path, '')), '');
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
    recorded_by,
    photo_path
  )
  VALUES (
    p_channel,
    CASE WHEN p_channel = 'consignment'::public.sale_channel THEN p_reseller_id ELSE NULL END,
    NULLIF(trim(coalesce(p_customer_name, '')), ''),
    NULLIF(trim(coalesce(p_customer_phone, '')), ''),
    NULLIF(trim(coalesce(p_notes, '')), ''),
    v_user_id,
    v_photo_path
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

DROP FUNCTION IF EXISTS public.record_consignment_return(uuid, integer, text, text);
CREATE OR REPLACE FUNCTION public.record_consignment_return(
  p_delivery_item_id uuid,
  p_quantity integer DEFAULT 1,
  p_reason text DEFAULT 'Devolução de consignação',
  p_notes text DEFAULT NULL,
  p_photo_path text DEFAULT NULL
)
RETURNS TABLE (return_id uuid, return_code text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := (select auth.uid());
  v_di RECORD;
  v_open_qty integer;
  v_return_id uuid;
  v_return_code text;
  v_photo_path text := NULLIF(trim(coalesce(p_photo_path, '')), '');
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
    recorded_by,
    photo_path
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
    v_user_id,
    v_photo_path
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

CREATE OR REPLACE FUNCTION public.inspect_consignment_return(
  p_return_id uuid,
  p_decision public.return_inspection_status,
  p_inspection_notes text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := (select auth.uid());
  v_ret RECORD;
  v_target_unit_status public.unit_status;
BEGIN
  IF v_user_id IS NULL OR NOT private.is_admin() THEN
    RAISE EXCEPTION 'A inspecção final de devoluções é reservada ao administrador.';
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

REVOKE ALL ON FUNCTION public.create_consignment_delivery(uuid, date, text, jsonb, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cancel_consignment_delivery(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_sale(public.sale_channel, uuid, text, text, text, jsonb, numeric, public.payment_method, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_consignment_return(uuid, integer, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.inspect_consignment_return(uuid, public.return_inspection_status, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.create_consignment_delivery(uuid, date, text, jsonb, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_consignment_delivery(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_sale(public.sale_channel, uuid, text, text, text, jsonb, numeric, public.payment_method, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_consignment_return(uuid, integer, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.inspect_consignment_return(uuid, public.return_inspection_status, text) TO authenticated;

-- 4. Enable Supabase Realtime on core operational tables so the owner dashboard updates live
DO $$
DECLARE
  v_table text;
BEGIN
  FOR v_table IN SELECT unnest(ARRAY[
    'product_variants',
    'deliveries',
    'sales',
    'consignment_returns',
    'payments',
    'audit_logs'
  ])
  LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = v_table
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_table);
    END IF;
  END LOOP;
END;
$$;
