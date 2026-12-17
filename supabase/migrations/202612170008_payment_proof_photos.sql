-- ============================================================================
-- Payment Proof Photos Support (Non-Cash Methods)
-- ============================================================================

-- 1. Add proof_photo_paths text[] to payments
ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS proof_photo_paths text[] NOT NULL DEFAULT '{}'::text[];

-- 2. Update record_sale to accept p_payment_proof_paths text[]
DROP FUNCTION IF EXISTS public.record_sale(
  public.sale_channel,
  uuid,
  text,
  text,
  text,
  jsonb,
  numeric,
  public.payment_method,
  text,
  text,
  text[]
);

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
  p_photo_paths text[] DEFAULT '{}'::text[],
  p_payment_proof_paths text[] DEFAULT '{}'::text[]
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
  v_payment_proof_paths text[];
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

  IF coalesce(p_payment_method, 'cash'::public.payment_method) = 'cash'::public.payment_method THEN
    v_payment_proof_paths := '{}'::text[];
  ELSE
    SELECT coalesce(array_agg(DISTINCT trimmed), '{}'::text[])
    INTO v_payment_proof_paths
    FROM (
      SELECT NULLIF(trim(x), '') AS trimmed
      FROM unnest(coalesce(p_payment_proof_paths, '{}'::text[])) AS x
    ) s
    WHERE trimmed IS NOT NULL;
  END IF;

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
      proof_photo_paths,
      notes,
      received_by
    )
    VALUES (
      CASE WHEN p_channel = 'consignment'::public.sale_channel THEN p_reseller_id ELSE NULL END,
      v_sale_id,
      p_initial_payment_mzn,
      coalesce(p_payment_method, 'cash'::public.payment_method),
      NULLIF(trim(coalesce(p_payment_reference, '')), ''),
      v_payment_proof_paths,
      'Pagamento registado na venda ' || v_sale_code,
      v_user_id
    );
  END IF;

  RETURN QUERY SELECT v_sale_id, v_sale_code;
END;
$$;

REVOKE ALL ON FUNCTION public.record_sale(
  public.sale_channel,
  uuid,
  text,
  text,
  text,
  jsonb,
  numeric,
  public.payment_method,
  text,
  text,
  text[],
  text[]
) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.record_sale(
  public.sale_channel,
  uuid,
  text,
  text,
  text,
  jsonb,
  numeric,
  public.payment_method,
  text,
  text,
  text[],
  text[]
) TO authenticated;
