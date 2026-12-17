-- Phase 7b: Support multiple photos per delivery, sale, and consignment return

-- 1. Add photo_paths array columns and backfill any existing photo_path
ALTER TABLE public.deliveries
  ADD COLUMN IF NOT EXISTS photo_paths text[] NOT NULL DEFAULT '{}'::text[];

ALTER TABLE public.sales
  ADD COLUMN IF NOT EXISTS photo_paths text[] NOT NULL DEFAULT '{}'::text[];

ALTER TABLE public.consignment_returns
  ADD COLUMN IF NOT EXISTS photo_paths text[] NOT NULL DEFAULT '{}'::text[];

UPDATE public.deliveries
SET photo_paths = ARRAY[photo_path]
WHERE photo_path IS NOT NULL AND cardinality(photo_paths) = 0;

UPDATE public.sales
SET photo_paths = ARRAY[photo_path]
WHERE photo_path IS NOT NULL AND cardinality(photo_paths) = 0;

UPDATE public.consignment_returns
SET photo_paths = ARRAY[photo_path]
WHERE photo_path IS NOT NULL AND cardinality(photo_paths) = 0;

-- 2. Update create_consignment_delivery to accept p_photo_paths text[]
DROP FUNCTION IF EXISTS public.create_consignment_delivery(uuid, date, text, jsonb, text);
CREATE OR REPLACE FUNCTION public.create_consignment_delivery(
  p_reseller_id uuid,
  p_expected_return_at date DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_items jsonb DEFAULT '[]'::jsonb,
  p_photo_path text DEFAULT NULL,
  p_photo_paths text[] DEFAULT '{}'::text[]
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
  v_photo_paths text[];
  v_path text;
  v_idx integer := 0;
BEGIN
  IF v_user_id IS NULL OR NOT private.is_staff() THEN
    RAISE EXCEPTION 'Acesso reservado a membros ativos da equipa.';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Adicione pelo menos um item à entrega em consignação.';
  END IF;

  SELECT coalesce(array_agg(DISTINCT trimmed), '{}'::text[])
  INTO v_photo_paths
  FROM (
    SELECT NULLIF(trim(x), '') AS trimmed
    FROM unnest(
      coalesce(p_photo_paths, '{}'::text[]) ||
      CASE WHEN NULLIF(trim(coalesce(p_photo_path, '')), '') IS NOT NULL
        THEN ARRAY[trim(p_photo_path)]
        ELSE '{}'::text[]
      END
    ) AS x
  ) s
  WHERE trimmed IS NOT NULL;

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

  INSERT INTO public.deliveries (reseller_id, expected_return_at, notes, delivered_by, photo_path, photo_paths)
  VALUES (p_reseller_id, p_expected_return_at, p_notes, v_user_id, v_photo_paths[1], v_photo_paths)
  RETURNING id, deliveries.delivery_code INTO v_delivery_id, v_delivery_code;

  FOREACH v_path IN ARRAY v_photo_paths
  LOOP
    v_idx := v_idx + 1;
    INSERT INTO public.delivery_attachments (delivery_id, file_name, storage_path, uploaded_by)
    VALUES (v_delivery_id, 'Foto da saída ' || v_idx, v_path, v_user_id)
    ON CONFLICT (storage_path) DO NOTHING;
  END LOOP;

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

-- 3. Update record_sale to accept p_photo_paths text[]
DROP FUNCTION IF EXISTS public.record_sale(public.sale_channel, uuid, text, text, text, jsonb, numeric, public.payment_method, text, text);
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
  p_photo_path text DEFAULT NULL,
  p_photo_paths text[] DEFAULT '{}'::text[]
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
  v_photo_paths text[];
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

  SELECT coalesce(array_agg(DISTINCT trimmed), '{}'::text[])
  INTO v_photo_paths
  FROM (
    SELECT NULLIF(trim(x), '') AS trimmed
    FROM unnest(
      coalesce(p_photo_paths, '{}'::text[]) ||
      CASE WHEN NULLIF(trim(coalesce(p_photo_path, '')), '') IS NOT NULL
        THEN ARRAY[trim(p_photo_path)]
        ELSE '{}'::text[]
      END
    ) AS x
  ) s
  WHERE trimmed IS NOT NULL;

  INSERT INTO public.sales (
    channel,
    reseller_id,
    customer_name,
    customer_phone,
    notes,
    recorded_by,
    photo_path,
    photo_paths
  )
  VALUES (
    p_channel,
    CASE WHEN p_channel = 'consignment'::public.sale_channel THEN p_reseller_id ELSE NULL END,
    NULLIF(trim(coalesce(p_customer_name, '')), ''),
    NULLIF(trim(coalesce(p_customer_phone, '')), ''),
    NULLIF(trim(coalesce(p_notes, '')), ''),
    v_user_id,
    v_photo_paths[1],
    v_photo_paths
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

-- 4. Update record_consignment_return to accept p_photo_paths text[]
DROP FUNCTION IF EXISTS public.record_consignment_return(uuid, integer, text, text, text);
CREATE OR REPLACE FUNCTION public.record_consignment_return(
  p_delivery_item_id uuid,
  p_quantity integer DEFAULT 1,
  p_reason text DEFAULT 'Devolução de consignação',
  p_notes text DEFAULT NULL,
  p_photo_path text DEFAULT NULL,
  p_photo_paths text[] DEFAULT '{}'::text[]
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
  v_photo_paths text[];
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

  SELECT coalesce(array_agg(DISTINCT trimmed), '{}'::text[])
  INTO v_photo_paths
  FROM (
    SELECT NULLIF(trim(x), '') AS trimmed
    FROM unnest(
      coalesce(p_photo_paths, '{}'::text[]) ||
      CASE WHEN NULLIF(trim(coalesce(p_photo_path, '')), '') IS NOT NULL
        THEN ARRAY[trim(p_photo_path)]
        ELSE '{}'::text[]
      END
    ) AS x
  ) s
  WHERE trimmed IS NOT NULL;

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
    photo_path,
    photo_paths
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
    v_photo_paths[1],
    v_photo_paths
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

REVOKE ALL ON FUNCTION public.create_consignment_delivery(uuid, date, text, jsonb, text, text[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_sale(public.sale_channel, uuid, text, text, text, jsonb, numeric, public.payment_method, text, text, text[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_consignment_return(uuid, integer, text, text, text, text[]) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.create_consignment_delivery(uuid, date, text, jsonb, text, text[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_sale(public.sale_channel, uuid, text, text, text, jsonb, numeric, public.payment_method, text, text, text[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_consignment_return(uuid, integer, text, text, text, text[]) TO authenticated;
