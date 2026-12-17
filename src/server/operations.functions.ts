import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  markAlertReadSchema,
  reportsFilterSchema,
  updateStoreSettingsSchema,
  type AuditLogRecord,
  type OperationalAlertRecord,
  type ReportsPayload,
  type StoreSettingsRecord,
} from "@/lib/operations";
import { formatMzn } from "@/lib/catalog";
import { generateAndSendDailyReport } from "@/server/daily-report";
import { assertActiveAdmin, assertActiveStaff } from "@/server/staff-guard";
import { sendTelegramTestMessage } from "@/server/telegram";

const sendDailyReportInputSchema = z.object({
  email: z
    .string()
    .trim()
    .max(120)
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null)),
  includeTelegram: z.boolean().optional().nullable(),
  dateKey: z
    .string()
    .trim()
    .max(10)
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null)),
});

const testTelegramInputSchema = z.object({
  chatId: z
    .string()
    .trim()
    .max(64)
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null)),
});

const markManyAlertsSchema = z.object({
  alertKeys: z.array(z.string().trim().min(1).max(200)).max(200),
});

export const getStoreSettingsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<StoreSettingsRecord> => {
    await assertActiveStaff(context.supabase, context.userId);

    const { data, error } = await context.supabase
      .from("store_settings")
      .select("*")
      .eq("id", "default")
      .maybeSingle();

    if (error) {
      throw new Error(`Erro ao carregar definições: ${error.message}`);
    }

    if (!data) {
      return {
        id: "default",
        storeName: "StockControl",
        currencyCode: "MZN",
        defaultConsignmentDays: 14,
        lowStockNotificationsEnabled: true,
        overdueDeliveryNotificationsEnabled: true,
        resellerDebtAlertThresholdMzn: 0,
        whatsappNotificationsEnabled: false,
        whatsappNotifyPhone: null,
        telegramNotificationsEnabled: false,
        telegramChatId: null,
        dailyReportEnabled: false,
        dailyReportEmail: null,
        dailyReportIncludeTelegram: true,
        updatedAt: new Date().toISOString(),
      };
    }

    return {
      id: data.id,
      storeName: data.store_name,
      currencyCode: data.currency_code,
      defaultConsignmentDays: data.default_consignment_days,
      lowStockNotificationsEnabled: data.low_stock_notifications_enabled,
      overdueDeliveryNotificationsEnabled: data.overdue_delivery_notifications_enabled,
      resellerDebtAlertThresholdMzn: Number(data.reseller_debt_alert_threshold_mzn ?? 0),
      whatsappNotificationsEnabled: data.whatsapp_notifications_enabled,
      whatsappNotifyPhone: data.whatsapp_notify_phone,
      telegramNotificationsEnabled: data.telegram_notifications_enabled,
      telegramChatId: data.telegram_chat_id,
      dailyReportEnabled: data.daily_report_enabled ?? false,
      dailyReportEmail: data.daily_report_email ?? null,
      dailyReportIncludeTelegram: data.daily_report_include_telegram ?? true,
      updatedAt: data.updated_at,
    };
  });

export const updateStoreSettingsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => updateStoreSettingsSchema.parse(data))
  .handler(async ({ data, context }): Promise<StoreSettingsRecord> => {
    await assertActiveAdmin(context.supabase, context.userId);

    const { data: updated, error } = await context.supabase
      .from("store_settings")
      .update({
        store_name: data.storeName,
        default_consignment_days: data.defaultConsignmentDays,
        low_stock_notifications_enabled: data.lowStockNotificationsEnabled,
        overdue_delivery_notifications_enabled: data.overdueDeliveryNotificationsEnabled,
        reseller_debt_alert_threshold_mzn: data.resellerDebtAlertThresholdMzn,
        whatsapp_notifications_enabled: data.whatsappNotificationsEnabled,
        whatsapp_notify_phone: data.whatsappNotifyPhone,
        telegram_notifications_enabled: data.telegramNotificationsEnabled,
        telegram_chat_id: data.telegramChatId,
        daily_report_enabled: data.dailyReportEnabled,
        daily_report_email: data.dailyReportEmail,
        daily_report_include_telegram: data.dailyReportIncludeTelegram,
        updated_by: context.userId,
      })
      .eq("id", "default")
      .select("*")
      .single();

    if (error || !updated) {
      throw new Error(error?.message || "Erro ao guardar definições.");
    }

    return {
      id: updated.id,
      storeName: updated.store_name,
      currencyCode: updated.currency_code,
      defaultConsignmentDays: updated.default_consignment_days,
      lowStockNotificationsEnabled: updated.low_stock_notifications_enabled,
      overdueDeliveryNotificationsEnabled: updated.overdue_delivery_notifications_enabled,
      resellerDebtAlertThresholdMzn: Number(updated.reseller_debt_alert_threshold_mzn ?? 0),
      whatsappNotificationsEnabled: updated.whatsapp_notifications_enabled,
      whatsappNotifyPhone: updated.whatsapp_notify_phone,
      telegramNotificationsEnabled: updated.telegram_notifications_enabled,
      telegramChatId: updated.telegram_chat_id,
      dailyReportEnabled: updated.daily_report_enabled ?? false,
      dailyReportEmail: updated.daily_report_email ?? null,
      dailyReportIncludeTelegram: updated.daily_report_include_telegram ?? true,
      updatedAt: updated.updated_at,
    };
  });

export const listAuditLogsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<AuditLogRecord[]> => {
    await assertActiveStaff(context.supabase, context.userId);

    const { data, error } = await context.supabase
      .from("audit_logs")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(200);

    if (error) {
      throw new Error(`Erro ao carregar histórico de actividade: ${error.message}`);
    }

    return (data ?? []).map((row) => ({
      id: row.id,
      actorId: row.actor_id,
      actorName: row.actor_name ?? "Sistema",
      entityType: row.entity_type,
      entityId: row.entity_id,
      action: row.action,
      summary: row.summary,
      details:
        row.details && typeof row.details === "object" && !Array.isArray(row.details)
          ? (row.details as Record<string, unknown>)
          : {},
      createdAt: row.created_at,
    }));
  });

export const listOperationalAlertsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(
    async ({
      context,
    }): Promise<{
      alerts: OperationalAlertRecord[];
      unreadCount: number;
    }> => {
      await assertActiveStaff(context.supabase, context.userId);

      const [
        settingsRes,
        readsRes,
        deliveriesRes,
        deliveryItemsRes,
        resellersRes,
        salesRes,
        paymentsRes,
        returnsRes,
        variantsRes,
        productsRes,
      ] = await Promise.all([
        context.supabase.from("store_settings").select("*").eq("id", "default").maybeSingle(),
        context.supabase
          .from("notification_reads")
          .select("alert_key")
          .eq("user_id", context.userId),
        context.supabase
          .from("deliveries")
          .select("id, delivery_code, reseller_id, expected_return_at, status, delivered_at")
          .in("status", ["active", "partially_settled"]),
        context.supabase
          .from("delivery_items")
          .select(
            "delivery_id, quantity, quantity_sold, quantity_returned, agreed_liquidation_price_mzn, status",
          )
          .eq("status", "with_reseller"),
        context.supabase
          .from("resellers")
          .select("id, full_name, business_name, credit_limit_mzn, is_active"),
        context.supabase.from("sales").select("reseller_id, total_liquidation_due_mzn, sold_at"),
        context.supabase.from("payments").select("reseller_id, amount_mzn"),
        context.supabase
          .from("consignment_returns")
          .select("id, return_code, returned_at")
          .eq("inspection_status", "pending_inspection"),
        context.supabase
          .from("product_variants")
          .select("id, product_id, name, sku, stock_available, min_stock_alert, is_active")
          .eq("is_active", true),
        context.supabase
          .from("products")
          .select("id, name, tracking_type, min_stock_alert, is_active"),
      ]);

      if (deliveriesRes.error) throw new Error(deliveriesRes.error.message);

      const settings = settingsRes.data;
      const lowStockEnabled = settings?.low_stock_notifications_enabled ?? true;
      const overdueEnabled = settings?.overdue_delivery_notifications_enabled ?? true;
      const debtThreshold = Number(settings?.reseller_debt_alert_threshold_mzn ?? 0);

      const readKeys = new Set((readsRes.data ?? []).map((r) => r.alert_key));
      const resellerMap = new Map<
        string,
        { name: string; creditLimit: number | null; isActive: boolean }
      >();
      for (const r of resellersRes.data ?? []) {
        resellerMap.set(r.id, {
          name: r.business_name ? `${r.full_name} (${r.business_name})` : r.full_name,
          creditLimit: r.credit_limit_mzn === null ? null : Number(r.credit_limit_mzn),
          isActive: r.is_active,
        });
      }

      const alerts: OperationalAlertRecord[] = [];
      const todayEnd = new Date();
      todayEnd.setHours(0, 0, 0, 0);

      // 1. Overdue deliveries
      const deliveryReseller = new Map<string, string>();
      for (const del of deliveriesRes.data ?? []) {
        deliveryReseller.set(del.id, del.reseller_id);
        if (overdueEnabled && del.expected_return_at) {
          const expected = new Date(`${del.expected_return_at}T00:00:00`);
          if (expected < todayEnd) {
            const key = `overdue:${del.id}:${del.expected_return_at}`;
            const rName = resellerMap.get(del.reseller_id)?.name ?? "Revendedor";
            alerts.push({
              key,
              category: "overdue_delivery",
              severity: "critical",
              title: `Entrega ${del.delivery_code} com prazo expirado`,
              description: `${rName} tinha prazo previsto até ${expected.toLocaleDateString("pt-MZ")}.`,
              targetSection: "deliveries",
              isRead: readKeys.has(key),
              createdAt: del.delivered_at,
            });
          }
        }
      }

      // 2. Reseller outstanding debts & credit limits
      const consignmentValueByReseller = new Map<string, number>();
      for (const item of deliveryItemsRes.data ?? []) {
        const rId = deliveryReseller.get(item.delivery_id);
        if (!rId) continue;
        const openQty = Math.max(0, item.quantity - item.quantity_sold - item.quantity_returned);
        consignmentValueByReseller.set(
          rId,
          (consignmentValueByReseller.get(rId) ?? 0) +
            openQty * Number(item.agreed_liquidation_price_mzn ?? 0),
        );
      }

      const dueByReseller = new Map<string, number>();
      const lastSaleByReseller = new Map<string, string>();
      for (const s of salesRes.data ?? []) {
        if (!s.reseller_id) continue;
        dueByReseller.set(
          s.reseller_id,
          (dueByReseller.get(s.reseller_id) ?? 0) + Number(s.total_liquidation_due_mzn ?? 0),
        );
        const prev = lastSaleByReseller.get(s.reseller_id);
        if (!prev || s.sold_at > prev) lastSaleByReseller.set(s.reseller_id, s.sold_at);
      }

      const paidByReseller = new Map<string, number>();
      for (const p of paymentsRes.data ?? []) {
        if (!p.reseller_id) continue;
        paidByReseller.set(
          p.reseller_id,
          (paidByReseller.get(p.reseller_id) ?? 0) + Number(p.amount_mzn ?? 0),
        );
      }

      for (const [rId, meta] of resellerMap.entries()) {
        const debt = Math.max(0, (dueByReseller.get(rId) ?? 0) - (paidByReseller.get(rId) ?? 0));
        if (debt > debtThreshold) {
          const key = `debt:${rId}:${Math.round(debt)}`;
          alerts.push({
            key,
            category: "reseller_debt",
            severity: "warning",
            title: `Saldo a receber de ${meta.name}`,
            description: `Tem ${formatMzn(debt)} em vendas apuradas ainda por liquidar.`,
            targetSection: "finance",
            isRead: readKeys.has(key),
            createdAt: lastSaleByReseller.get(rId) ?? new Date().toISOString(),
          });
        }

        const consigned = consignmentValueByReseller.get(rId) ?? 0;
        if (meta.creditLimit !== null && consigned > meta.creditLimit) {
          const key = `limit:${rId}:${Math.round(consigned)}`;
          alerts.push({
            key,
            category: "credit_limit",
            severity: "critical",
            title: `Limite excedido: ${meta.name}`,
            description: `Consignação atual (${formatMzn(consigned)}) acima do limite (${formatMzn(meta.creditLimit)}).`,
            targetSection: "resellers",
            isRead: readKeys.has(key),
            createdAt: new Date().toISOString(),
          });
        }
      }

      // 3. Pending inspections
      for (const ret of returnsRes.data ?? []) {
        const key = `inspection:${ret.id}`;
        alerts.push({
          key,
          category: "pending_inspection",
          severity: "info",
          title: `Devolução ${ret.return_code} aguarda inspecção`,
          description: "Avalie se o produto regressa ao stock disponível ou se está danificado.",
          targetSection: "returns",
          isRead: readKeys.has(key),
          createdAt: ret.returned_at,
        });
      }

      // 4. Low stock alerts
      if (lowStockEnabled) {
        const activeProducts = new Map<
          string,
          { name: string; trackingType: "unit" | "quantity"; minStockAlert: number }
        >();
        const unitAvailableByProduct = new Map<string, number>();

        for (const p of productsRes.data ?? []) {
          if (!p.is_active) continue;
          activeProducts.set(p.id, {
            name: p.name,
            trackingType: p.tracking_type,
            minStockAlert: p.min_stock_alert ?? 0,
          });
          if (p.tracking_type === "unit") {
            unitAvailableByProduct.set(p.id, 0);
          }
        }

        for (const v of variantsRes.data ?? []) {
          const prod = activeProducts.get(v.product_id);
          if (!prod) continue;

          if (prod.trackingType === "unit") {
            unitAvailableByProduct.set(
              v.product_id,
              (unitAvailableByProduct.get(v.product_id) ?? 0) + v.stock_available,
            );
            continue;
          }

          if (v.min_stock_alert > 0 && v.stock_available <= v.min_stock_alert) {
            const key = `lowstock:${v.id}:${v.stock_available}`;
            alerts.push({
              key,
              category: "low_stock",
              severity: v.stock_available === 0 ? "critical" : "warning",
              title: `Stock baixo: ${prod.name} (${v.sku})`,
              description: `Apenas ${v.stock_available} un. disponíveis (mínimo configurado: ${v.min_stock_alert}).`,
              targetSection: "inventory",
              isRead: readKeys.has(key),
              createdAt: new Date().toISOString(),
            });
          }
        }

        for (const [productId, prod] of activeProducts.entries()) {
          if (prod.trackingType !== "unit" || prod.minStockAlert <= 0) continue;
          const totalAvailable = unitAvailableByProduct.get(productId) ?? 0;
          if (totalAvailable <= prod.minStockAlert) {
            const key = `lowstock:product:${productId}:${totalAvailable}`;
            alerts.push({
              key,
              category: "low_stock",
              severity: totalAvailable === 0 ? "critical" : "warning",
              title: `Stock baixo: ${prod.name}`,
              description: `Apenas ${totalAvailable} un. disponíveis no produto (mínimo configurado: ${prod.minStockAlert}).`,
              targetSection: "products",
              isRead: readKeys.has(key),
              createdAt: new Date().toISOString(),
            });
          }
        }
      }

      const severityOrder = { critical: 0, warning: 1, info: 2 };
      alerts.sort((a, b) => {
        if (a.isRead !== b.isRead) return a.isRead ? 1 : -1;
        return severityOrder[a.severity] - severityOrder[b.severity];
      });

      return {
        alerts,
        unreadCount: alerts.filter((a) => !a.isRead).length,
      };
    },
  );

export const markAlertReadFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => markAlertReadSchema.parse(data))
  .handler(async ({ data, context }) => {
    await assertActiveStaff(context.supabase, context.userId);

    const { error } = await context.supabase
      .from("notification_reads")
      .upsert(
        { user_id: context.userId, alert_key: data.alertKey },
        { onConflict: "user_id,alert_key" },
      );

    if (error) throw new Error(error.message);
    return { marked: true };
  });

export const markAllAlertsReadFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => markManyAlertsSchema.parse(data))
  .handler(async ({ data, context }) => {
    await assertActiveStaff(context.supabase, context.userId);
    if (data.alertKeys.length === 0) return { marked: 0 };

    const rows = data.alertKeys.map((alertKey) => ({
      user_id: context.userId,
      alert_key: alertKey,
    }));

    const { error } = await context.supabase
      .from("notification_reads")
      .upsert(rows, { onConflict: "user_id,alert_key" });

    if (error) throw new Error(error.message);
    return { marked: rows.length };
  });

export const getReportsDataFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => reportsFilterSchema.parse(data ?? {}))
  .handler(async ({ data, context }): Promise<ReportsPayload> => {
    await assertActiveStaff(context.supabase, context.userId);

    const cutoffIso =
      data.days > 0
        ? new Date(Date.now() - data.days * 24 * 60 * 60 * 1000).toISOString()
        : null;

    const [
      productsRes,
      variantsRes,
      salesRes,
      saleItemsRes,
      paymentsRes,
      resellersRes,
      deliveriesRes,
      deliveryItemsRes,
    ] = await Promise.all([
      context.supabase.from("products").select("id, name"),
      context.supabase.from("product_variants").select("*"),
      cutoffIso
        ? context.supabase.from("sales").select("*").gte("sold_at", cutoffIso)
        : context.supabase.from("sales").select("*"),
      context.supabase.from("sale_items").select("*"),
      cutoffIso
        ? context.supabase.from("payments").select("*").gte("paid_at", cutoffIso)
        : context.supabase.from("payments").select("*"),
      context.supabase.from("resellers").select("id, full_name, business_name"),
      context.supabase
        .from("deliveries")
        .select("id, reseller_id, status")
        .in("status", ["active", "partially_settled"]),
      context.supabase
        .from("delivery_items")
        .select(
          "delivery_id, quantity, quantity_sold, quantity_returned, agreed_liquidation_price_mzn, status",
        )
        .eq("status", "with_reseller"),
    ]);

    if (salesRes.error) throw new Error(salesRes.error.message);
    if (variantsRes.error) throw new Error(variantsRes.error.message);

    const productNames = new Map<string, string>();
    for (const p of productsRes.data ?? []) productNames.set(p.id, p.name);

    const variantInfo = new Map<
      string,
      { name: string; sku: string; productName: string; costMzn: number }
    >();
    let inventoryCostValueMzn = 0;
    let inventoryLiquidationValueMzn = 0;

    for (const v of variantsRes.data ?? []) {
      const qtyOnHand = v.stock_available + v.stock_with_reseller;
      const cost = Number(v.cost_price_mzn ?? 0);
      const liq = Number(v.liquidation_price_mzn ?? 0);
      inventoryCostValueMzn += qtyOnHand * cost;
      inventoryLiquidationValueMzn += qtyOnHand * liq;

      variantInfo.set(v.id, {
        name: v.name,
        sku: v.sku,
        productName: productNames.get(v.product_id) ?? "Produto",
        costMzn: cost,
      });
    }

    const sales = salesRes.data ?? [];
    const saleIdSet = new Set(sales.map((s) => s.id));
    const dailyMap = new Map<string, { salesMzn: number; receivedMzn: number }>();

    let totalFinalSalesMzn = 0;
    let totalLiquidationDueMzn = 0;
    const dueByReseller = new Map<string, number>();

    for (const s of sales) {
      const fin = Number(s.total_final_price_mzn ?? 0);
      const liq = Number(s.total_liquidation_due_mzn ?? 0);
      totalFinalSalesMzn += fin;
      totalLiquidationDueMzn += liq;
      if (s.reseller_id) {
        dueByReseller.set(s.reseller_id, (dueByReseller.get(s.reseller_id) ?? 0) + liq);
      }

      const dayKey = s.sold_at.slice(0, 10);
      const bucket = dailyMap.get(dayKey) ?? { salesMzn: 0, receivedMzn: 0 };
      bucket.salesMzn += liq;
      dailyMap.set(dayKey, bucket);
    }

    let totalPaymentsReceivedMzn = 0;
    const paidByReseller = new Map<string, number>();
    for (const pay of paymentsRes.data ?? []) {
      const amt = Number(pay.amount_mzn ?? 0);
      totalPaymentsReceivedMzn += amt;
      if (pay.reseller_id) {
        paidByReseller.set(pay.reseller_id, (paidByReseller.get(pay.reseller_id) ?? 0) + amt);
      }

      const dayKey = pay.paid_at.slice(0, 10);
      const bucket = dailyMap.get(dayKey) ?? { salesMzn: 0, receivedMzn: 0 };
      bucket.receivedMzn += amt;
      dailyMap.set(dayKey, bucket);
    }

    let estimatedCostMzn = 0;
    let unitsSold = 0;
    const topVariantMap = new Map<
      string,
      {
        variantId: string;
        productName: string;
        variantName: string;
        sku: string;
        unitsSold: number;
        liquidationRevenueMzn: number;
        estimatedMarginMzn: number;
      }
    >();

    for (const item of saleItemsRes.data ?? []) {
      if (!saleIdSet.has(item.sale_id)) continue;
      const vMeta = variantInfo.get(item.variant_id);
      const qty = item.quantity;
      const rev = qty * Number(item.liquidation_unit_price_mzn ?? 0);
      const cost = qty * (vMeta?.costMzn ?? 0);
      unitsSold += qty;
      estimatedCostMzn += cost;

      const existing = topVariantMap.get(item.variant_id) ?? {
        variantId: item.variant_id,
        productName: vMeta?.productName ?? "Produto",
        variantName: vMeta?.name ?? "Variante",
        sku: vMeta?.sku ?? "—",
        unitsSold: 0,
        liquidationRevenueMzn: 0,
        estimatedMarginMzn: 0,
      };
      existing.unitsSold += qty;
      existing.liquidationRevenueMzn += rev;
      existing.estimatedMarginMzn += rev - cost;
      topVariantMap.set(item.variant_id, existing);
    }

    const deliveryReseller = new Map<string, string>();
    for (const d of deliveriesRes.data ?? []) {
      deliveryReseller.set(d.id, d.reseller_id);
    }

    const openUnitsByReseller = new Map<string, number>();
    const openValByReseller = new Map<string, number>();
    for (const di of deliveryItemsRes.data ?? []) {
      const rId = deliveryReseller.get(di.delivery_id);
      if (!rId) continue;
      const openQty = Math.max(0, di.quantity - di.quantity_sold - di.quantity_returned);
      openUnitsByReseller.set(rId, (openUnitsByReseller.get(rId) ?? 0) + openQty);
      openValByReseller.set(
        rId,
        (openValByReseller.get(rId) ?? 0) +
          openQty * Number(di.agreed_liquidation_price_mzn ?? 0),
      );
    }

    const resellerPerformance = (resellersRes.data ?? [])
      .map((r) => {
        const sold = dueByReseller.get(r.id) ?? 0;
        const paid = paidByReseller.get(r.id) ?? 0;
        return {
          resellerId: r.id,
          resellerName: r.business_name ? `${r.full_name} (${r.business_name})` : r.full_name,
          openUnits: openUnitsByReseller.get(r.id) ?? 0,
          openValueMzn: openValByReseller.get(r.id) ?? 0,
          soldLiquidationMzn: sold,
          paidMzn: paid,
          balanceReceivableMzn: Math.max(0, sold - paid),
        };
      })
      .sort((a, b) => b.balanceReceivableMzn - a.balanceReceivableMzn);

    const dailySeries = Array.from(dailyMap.entries())
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([dateKey, vals]) => ({
        dateKey,
        label: new Date(`${dateKey}T00:00:00`).toLocaleDateString("pt-MZ", {
          day: "2-digit",
          month: "short",
        }),
        salesMzn: vals.salesMzn,
        receivedMzn: vals.receivedMzn,
      }));

    const collectionRatePercent =
      totalLiquidationDueMzn > 0
        ? Math.min(100, Math.round((totalPaymentsReceivedMzn / totalLiquidationDueMzn) * 100))
        : 0;

    return {
      kpis: {
        totalFinalSalesMzn,
        totalLiquidationDueMzn,
        estimatedCostMzn,
        estimatedGrossMarginMzn: totalLiquidationDueMzn - estimatedCostMzn,
        totalPaymentsReceivedMzn,
        outstandingBalanceMzn: Math.max(0, totalLiquidationDueMzn - totalPaymentsReceivedMzn),
        collectionRatePercent,
        unitsSold,
        inventoryCostValueMzn,
        inventoryLiquidationValueMzn,
      },
      dailySeries,
      topProducts: Array.from(topVariantMap.values())
        .sort((a, b) => b.liquidationRevenueMzn - a.liquidationRevenueMzn)
        .slice(0, 10),
      resellerPerformance,
    };
  });

export const testTelegramNotificationFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => testTelegramInputSchema.parse(data))
  .handler(async ({ data, context }): Promise<{ ok: true }> => {
    await assertActiveAdmin(context.supabase, context.userId);
    await sendTelegramTestMessage(context.supabase, context.userId, data.chatId);
    return { ok: true };
  });

export const sendDailyReportNowFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => sendDailyReportInputSchema.parse(data))
  .handler(async ({ data, context }) => {
    await assertActiveAdmin(context.supabase, context.userId);
    return await generateAndSendDailyReport({
      supabase: context.supabase,
      dateKey: data.dateKey ?? null,
      targetEmailOverride: data.email ?? null,
      includeTelegramOverride: data.includeTelegram ?? null,
      forceSend: true,
    });
  });
