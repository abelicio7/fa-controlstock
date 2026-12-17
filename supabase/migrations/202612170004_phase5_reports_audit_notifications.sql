-- Phase 5: Reporting, Audit History, Operational Notifications, and Store Settings

-- 1. Store Settings
CREATE TABLE public.store_settings (
  id text PRIMARY KEY DEFAULT 'default',
  store_name text NOT NULL DEFAULT 'StockControl',
  currency_code text NOT NULL DEFAULT 'MZN',
  default_consignment_days integer NOT NULL DEFAULT 14 CHECK (default_consignment_days >= 1 AND default_consignment_days <= 365),
  low_stock_notifications_enabled boolean NOT NULL DEFAULT true,
  overdue_delivery_notifications_enabled boolean NOT NULL DEFAULT true,
  reseller_debt_alert_threshold_mzn numeric(12, 2) NOT NULL DEFAULT 0 CHECK (reseller_debt_alert_threshold_mzn >= 0),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_store_settings_updated
  BEFORE UPDATE ON public.store_settings
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

INSERT INTO public.store_settings (id) VALUES ('default') ON CONFLICT (id) DO NOTHING;

-- 2. Audit Logs (append-only)
CREATE TABLE public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_name text,
  entity_type text NOT NULL,
  entity_id text,
  action text NOT NULL,
  summary text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_audit_logs_created_at ON public.audit_logs (created_at DESC);
CREATE INDEX idx_audit_logs_entity_type ON public.audit_logs (entity_type);
CREATE INDEX idx_audit_logs_actor_id ON public.audit_logs (actor_id);

-- 3. Per-user Notification Acknowledgements
CREATE TABLE public.notification_reads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  alert_key text NOT NULL,
  read_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, alert_key)
);

CREATE INDEX idx_notification_reads_user_id ON public.notification_reads (user_id);

-- 4. Audit Logging Helper & Triggers (kept in private schema)
CREATE OR REPLACE FUNCTION private.record_audit_event(
  _actor_id uuid,
  _entity_type text,
  _entity_id text,
  _action text,
  _summary text,
  _details jsonb DEFAULT '{}'::jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor_id uuid := coalesce(_actor_id, (select auth.uid()));
  v_actor_name text;
BEGIN
  IF v_actor_id IS NOT NULL THEN
    SELECT coalesce(NULLIF(trim(p.full_name), ''), p.email)
    INTO v_actor_name
    FROM public.profiles p
    WHERE p.id = v_actor_id;
  END IF;

  INSERT INTO public.audit_logs (
    actor_id,
    actor_name,
    entity_type,
    entity_id,
    action,
    summary,
    details
  )
  VALUES (
    v_actor_id,
    coalesce(v_actor_name, 'Sistema'),
    _entity_type,
    _entity_id,
    _action,
    _summary,
    coalesce(_details, '{}'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION private.record_audit_event(uuid, text, text, text, text, jsonb) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.audit_trigger_fn()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_TABLE_NAME = 'products' THEN
    IF TG_OP = 'INSERT' THEN
      PERFORM private.record_audit_event(
        NEW.created_by, 'product', NEW.id::text, 'created',
        'Produto criado: ' || NEW.name,
        jsonb_build_object('tracking_type', NEW.tracking_type)
      );
    ELSIF TG_OP = 'UPDATE' AND (OLD.name IS DISTINCT FROM NEW.name OR OLD.is_active IS DISTINCT FROM NEW.is_active) THEN
      PERFORM private.record_audit_event(
        NULL, 'product', NEW.id::text, 'updated',
        'Produto atualizado: ' || NEW.name,
        jsonb_build_object('is_active', NEW.is_active)
      );
    END IF;
  ELSIF TG_TABLE_NAME = 'resellers' THEN
    IF TG_OP = 'INSERT' THEN
      PERFORM private.record_audit_event(
        NEW.created_by, 'reseller', NEW.id::text, 'created',
        'Revendedor registado: ' || NEW.full_name,
        jsonb_build_object('phone', NEW.phone)
      );
    ELSIF TG_OP = 'UPDATE' AND (OLD.full_name IS DISTINCT FROM NEW.full_name OR OLD.is_active IS DISTINCT FROM NEW.is_active OR OLD.credit_limit_mzn IS DISTINCT FROM NEW.credit_limit_mzn) THEN
      PERFORM private.record_audit_event(
        NULL, 'reseller', NEW.id::text, 'updated',
        'Revendedor atualizado: ' || NEW.full_name,
        jsonb_build_object('is_active', NEW.is_active, 'credit_limit_mzn', NEW.credit_limit_mzn)
      );
    END IF;
  ELSIF TG_TABLE_NAME = 'deliveries' THEN
    IF TG_OP = 'INSERT' THEN
      PERFORM private.record_audit_event(
        NEW.delivered_by, 'delivery', NEW.id::text, 'created',
        'Entrega em consignação emitida: ' || NEW.delivery_code,
        jsonb_build_object('reseller_id', NEW.reseller_id, 'expected_return_at', NEW.expected_return_at)
      );
    ELSIF TG_OP = 'UPDATE' AND OLD.status IS DISTINCT FROM NEW.status THEN
      PERFORM private.record_audit_event(
        NULL, 'delivery', NEW.id::text,
        CASE WHEN NEW.status = 'cancelled'::public.delivery_status THEN 'cancelled' ELSE 'status_changed' END,
        'Entrega ' || NEW.delivery_code || ' mudou para ' || NEW.status::text,
        jsonb_build_object('from_status', OLD.status, 'to_status', NEW.status)
      );
    END IF;
  ELSIF TG_TABLE_NAME = 'sales' THEN
    IF TG_OP = 'UPDATE' AND (
      OLD.total_final_price_mzn IS DISTINCT FROM NEW.total_final_price_mzn
      OR OLD.total_liquidation_due_mzn IS DISTINCT FROM NEW.total_liquidation_due_mzn
    ) THEN
      PERFORM private.record_audit_event(
        NEW.recorded_by, 'sale', NEW.id::text, 'created',
        'Venda registada: ' || NEW.sale_code || ' (' || NEW.total_liquidation_due_mzn::text || ' MT)',
        jsonb_build_object('channel', NEW.channel, 'total_final_price_mzn', NEW.total_final_price_mzn, 'total_liquidation_due_mzn', NEW.total_liquidation_due_mzn)
      );
    END IF;
  ELSIF TG_TABLE_NAME = 'payments' THEN
    IF TG_OP = 'INSERT' THEN
      PERFORM private.record_audit_event(
        NEW.received_by, 'payment', NEW.id::text, 'payment_recorded',
        'Pagamento recebido: ' || NEW.payment_code || ' (' || NEW.amount_mzn::text || ' MT)',
        jsonb_build_object('method', NEW.method, 'reseller_id', NEW.reseller_id, 'reference', NEW.reference)
      );
    END IF;
  ELSIF TG_TABLE_NAME = 'consignment_returns' THEN
    IF TG_OP = 'INSERT' THEN
      PERFORM private.record_audit_event(
        NEW.recorded_by, 'return', NEW.id::text, 'created',
        'Devolução registada: ' || NEW.return_code,
        jsonb_build_object('quantity', NEW.quantity, 'reason', NEW.reason)
      );
    ELSIF TG_OP = 'UPDATE' AND OLD.inspection_status IS DISTINCT FROM NEW.inspection_status THEN
      PERFORM private.record_audit_event(
        NEW.inspected_by, 'return', NEW.id::text, 'inspected',
        'Inspecção concluída em ' || NEW.return_code || ': ' || NEW.inspection_status::text,
        jsonb_build_object('from_status', OLD.inspection_status, 'to_status', NEW.inspection_status)
      );
    END IF;
  ELSIF TG_TABLE_NAME = 'store_settings' THEN
    IF TG_OP = 'UPDATE' THEN
      PERFORM private.record_audit_event(
        NEW.updated_by, 'settings', NEW.id, 'updated',
        'Definições gerais do sistema atualizadas',
        jsonb_build_object('store_name', NEW.store_name, 'default_consignment_days', NEW.default_consignment_days)
      );
    END IF;
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

REVOKE ALL ON FUNCTION public.audit_trigger_fn() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_audit_products
  AFTER INSERT OR UPDATE ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.audit_trigger_fn();

CREATE TRIGGER trg_audit_resellers
  AFTER INSERT OR UPDATE ON public.resellers
  FOR EACH ROW EXECUTE FUNCTION public.audit_trigger_fn();

CREATE TRIGGER trg_audit_deliveries
  AFTER INSERT OR UPDATE ON public.deliveries
  FOR EACH ROW EXECUTE FUNCTION public.audit_trigger_fn();

CREATE TRIGGER trg_audit_sales
  AFTER UPDATE ON public.sales
  FOR EACH ROW EXECUTE FUNCTION public.audit_trigger_fn();

CREATE TRIGGER trg_audit_payments
  AFTER INSERT ON public.payments
  FOR EACH ROW EXECUTE FUNCTION public.audit_trigger_fn();

CREATE TRIGGER trg_audit_consignment_returns
  AFTER INSERT OR UPDATE ON public.consignment_returns
  FOR EACH ROW EXECUTE FUNCTION public.audit_trigger_fn();

CREATE TRIGGER trg_audit_store_settings
  AFTER UPDATE ON public.store_settings
  FOR EACH ROW EXECUTE FUNCTION public.audit_trigger_fn();

-- 5. Row-Level Security & Grants
REVOKE ALL ON public.store_settings FROM anon;
REVOKE ALL ON public.audit_logs FROM anon;
REVOKE ALL ON public.notification_reads FROM anon;

GRANT SELECT, UPDATE ON public.store_settings TO authenticated;
GRANT SELECT, INSERT ON public.audit_logs TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.notification_reads TO authenticated;

ALTER TABLE public.store_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_reads ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Active staff can read store settings"
  ON public.store_settings FOR SELECT TO authenticated
  USING (private.is_staff());

CREATE POLICY "Admins can update store settings"
  ON public.store_settings FOR UPDATE TO authenticated
  USING (private.is_admin())
  WITH CHECK (private.is_admin());

CREATE POLICY "Active staff can read audit logs"
  ON public.audit_logs FOR SELECT TO authenticated
  USING (private.is_staff());

CREATE POLICY "Active staff can insert audit logs"
  ON public.audit_logs FOR INSERT TO authenticated
  WITH CHECK (private.is_staff());

CREATE POLICY "Users manage own notification reads"
  ON public.notification_reads FOR SELECT TO authenticated
  USING ((select auth.uid()) = user_id AND private.is_staff());

CREATE POLICY "Users insert own notification reads"
  ON public.notification_reads FOR INSERT TO authenticated
  WITH CHECK ((select auth.uid()) = user_id AND private.is_staff());

CREATE POLICY "Users delete own notification reads"
  ON public.notification_reads FOR DELETE TO authenticated
  USING ((select auth.uid()) = user_id AND private.is_staff());
