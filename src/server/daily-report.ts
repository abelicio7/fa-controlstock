import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import {
  buildDailyReportEmailHtml,
  buildDailyReportTelegramText,
  formatMaputoTime,
  getMaputoDayBounds,
  type DailyReportSummary,
} from "@/lib/daily-report";
import { sendTelegramHtmlMessage } from "@/server/telegram";

type AppSupabaseClient = SupabaseClient<Database>;

const DEFAULT_REPORT_DOMAIN = "fa-stockcontrol.online";

async function resolveSenderEmail(apiKey: string): Promise<{ from: string; domainVerified: boolean }> {
  const explicitFrom = process.env["RESEND_FROM_EMAIL"]?.trim();
  if (explicitFrom) {
    return { from: explicitFrom, domainVerified: true };
  }

  try {
    const res = await fetch("https://api.resend.com/domains", {
      method: "GET",
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(4000),
    });
    if (res.ok) {
      const payload = (await res.json()) as {
        data?: Array<{ name?: string; status?: string }>;
      };
      const verifiedDomain = payload.data?.find(
        (d) => d.status === "verified" && Boolean(d.name),
      );
      if (verifiedDomain?.name) {
        return {
          from: `StockControl <relatorios@${verifiedDomain.name}>`,
          domainVerified: true,
        };
      }
    }
  } catch {
    // Fall back to sandbox sender below when domain lookup fails
  }

  return {
    from: "StockControl <onboarding@resend.dev>",
    domainVerified: false,
  };
}

async function sendViaResend(params: {
  apiKey: string;
  from: string;
  to: string;
  subject: string;
  html: string;
}): Promise<{ id: string }> {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${params.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: params.from,
      to: [params.to],
      subject: params.subject,
      html: params.html,
    }),
    signal: AbortSignal.timeout(8000),
  });

  const payload = (await res.json().catch(() => null)) as
    | { id?: string; message?: string; name?: string }
    | null;

  if (!res.ok || !payload?.id) {
    const msg = payload?.message || `Erro HTTP ${res.status} ao enviar via Resend.`;
    if (msg.toLowerCase().includes("verify a domain") || msg.toLowerCase().includes("testing emails")) {
      throw new Error(
        `O domínio ${DEFAULT_REPORT_DOMAIN} ainda não está verificado no Resend (DNS pendente). Enquanto não concluir os registos DNS, o Resend só permite enviar para o email da própria conta.`,
      );
    }
    throw new Error(`Falha no envio Resend: ${msg}`);
  }

  return { id: payload.id };
}

export async function buildDailyReportSummary(
  supabase: AppSupabaseClient,
  dateKeyInput?: string | null,
): Promise<{
  summary: DailyReportSummary;
  settings: {
    enabled: boolean;
    email: string | null;
    includeTelegram: boolean;
  };
}> {
  const { dateKey, displayDate, startIso, endIso } = getMaputoDayBounds(dateKeyInput);

  const [
    settingsRes,
    movementsRes,
    deliveriesRes,
    salesRes,
    returnsRes,
    paymentsRes,
    allSalesRes,
    allPaymentsRes,
    productsRes,
    variantsRes,
    unitsRes,
    resellersRes,
    profilesRes,
  ] = await Promise.all([
    supabase.from("store_settings").select("*").eq("id", "default").maybeSingle(),
    supabase
      .from("inventory_movements")
      .select("*")
      .in("movement_type", ["stock_in", "adjustment_in"])
      .gte("created_at", startIso)
      .lt("created_at", endIso)
      .order("created_at", { ascending: true }),
    supabase
      .from("deliveries")
      .select("*")
      .gte("delivered_at", startIso)
      .lt("delivered_at", endIso)
      .neq("status", "cancelled")
      .order("delivered_at", { ascending: true }),
    supabase
      .from("sales")
      .select("*")
      .gte("sold_at", startIso)
      .lt("sold_at", endIso)
      .order("sold_at", { ascending: true }),
    supabase
      .from("consignment_returns")
      .select("*")
      .gte("returned_at", startIso)
      .lt("returned_at", endIso)
      .order("returned_at", { ascending: true }),
    supabase
      .from("payments")
      .select("*")
      .gte("paid_at", startIso)
      .lt("paid_at", endIso)
      .order("paid_at", { ascending: true }),
    supabase.from("sales").select("reseller_id, total_liquidation_due_mzn"),
    supabase.from("payments").select("reseller_id, amount_mzn"),
    supabase.from("products").select("id, name"),
    supabase
      .from("product_variants")
      .select("id, product_id, name, stock_available, stock_with_reseller"),
    supabase.from("product_units").select("id, unit_code, imei, serial_number"),
    supabase.from("resellers").select("id, full_name, business_name"),
    supabase.from("profiles").select("id, full_name, email"),
  ]);

  const deliveryIds = (deliveriesRes.data ?? []).map((d) => d.id);
  const saleIds = (salesRes.data ?? []).map((s) => s.id);
  const [deliveryItemsRes, saleItemsRes] = await Promise.all([
    deliveryIds.length > 0
      ? supabase.from("delivery_items").select("*").in("delivery_id", deliveryIds)
      : Promise.resolve({ data: [], error: null }),
    saleIds.length > 0
      ? supabase.from("sale_items").select("*").in("sale_id", saleIds)
      : Promise.resolve({ data: [], error: null }),
  ]);

  const productNames = new Map<string, string>();
  for (const p of productsRes.data ?? []) {
    productNames.set(p.id, p.name);
  }

  let currentAvailableUnits = 0;
  let currentResellerUnits = 0;
  const variantMeta = new Map<string, { productName: string; variantName: string }>();
  for (const v of variantsRes.data ?? []) {
    currentAvailableUnits += v.stock_available;
    currentResellerUnits += v.stock_with_reseller;
    variantMeta.set(v.id, {
      productName: productNames.get(v.product_id) ?? "Produto",
      variantName: v.name,
    });
  }

  const unitMeta = new Map<
    string,
    { unitCode: string; imei: string | null; serialNumber: string | null }
  >();
  for (const u of unitsRes.data ?? []) {
    unitMeta.set(u.id, { unitCode: u.unit_code, imei: u.imei, serialNumber: u.serial_number });
  }

  const resellerNames = new Map<string, string>();
  for (const r of resellersRes.data ?? []) {
    resellerNames.set(r.id, r.business_name ? `${r.full_name} (${r.business_name})` : r.full_name);
  }

  const staffNames = new Map<string, string>();
  for (const p of profilesRes.data ?? []) {
    staffNames.set(p.id, p.full_name || p.email);
  }

  // Current total receivable across resellers
  const dueByReseller = new Map<string, number>();
  for (const s of allSalesRes.data ?? []) {
    if (!s.reseller_id) continue;
    dueByReseller.set(
      s.reseller_id,
      (dueByReseller.get(s.reseller_id) ?? 0) + Number(s.total_liquidation_due_mzn ?? 0),
    );
  }
  const paidByReseller = new Map<string, number>();
  for (const p of allPaymentsRes.data ?? []) {
    if (!p.reseller_id) continue;
    paidByReseller.set(
      p.reseller_id,
      (paidByReseller.get(p.reseller_id) ?? 0) + Number(p.amount_mzn ?? 0),
    );
  }
  let currentReceivableMzn = 0;
  for (const [rId, due] of dueByReseller.entries()) {
    currentReceivableMzn += Math.max(0, due - (paidByReseller.get(rId) ?? 0));
  }

  // Build sections
  const stockEntries = (movementsRes.data ?? []).map((m) => {
    const vm = variantMeta.get(m.variant_id);
    const um = m.unit_id ? unitMeta.get(m.unit_id) : undefined;
    return {
      time: formatMaputoTime(m.created_at),
      productName: vm?.productName ?? "Produto",
      variantName: vm?.variantName ?? "Variante",
      unitCode: um?.unitCode ?? null,
      imei: um?.imei ?? null,
      serialNumber: um?.serialNumber ?? null,
      quantity: m.quantity,
      reason: m.reason,
      staffName: m.performed_by ? (staffNames.get(m.performed_by) ?? "Equipa") : "Sistema",
    };
  });

  const deliveryItemsByDel = new Map<
    string,
    { units: number; value: number; labels: string[] }
  >();
  for (const di of deliveryItemsRes.data ?? []) {
    const cur = deliveryItemsByDel.get(di.delivery_id) ?? { units: 0, value: 0, labels: [] };
    cur.units += di.quantity;
    cur.value += di.quantity * Number(di.agreed_liquidation_price_mzn ?? 0);
    const vm = variantMeta.get(di.variant_id);
    const um = di.unit_id ? unitMeta.get(di.unit_id) : undefined;
    cur.labels.push(
      `${vm?.productName ?? "Produto"} (${vm?.variantName ?? ""})${um?.imei ? ` [${um.imei}]` : um?.unitCode ? ` [${um.unitCode}]` : ` ×${di.quantity}`}`,
    );
    deliveryItemsByDel.set(di.delivery_id, cur);
  }

  const deliveries = (deliveriesRes.data ?? []).map((d) => {
    const agg = deliveryItemsByDel.get(d.id) ?? { units: 0, value: 0, labels: [] };
    return {
      time: formatMaputoTime(d.delivered_at),
      deliveryCode: d.delivery_code,
      resellerName: resellerNames.get(d.reseller_id) ?? "Revendedor",
      staffName: d.delivered_by ? (staffNames.get(d.delivered_by) ?? "Equipa") : "Equipa",
      totalUnits: agg.units,
      totalValueMzn: agg.value,
      itemsSummary: agg.labels.join(", "),
    };
  });

  const saleItemsBySale = new Map<string, string[]>();
  for (const si of saleItemsRes.data ?? []) {
    const list = saleItemsBySale.get(si.sale_id) ?? [];
    const vm = variantMeta.get(si.variant_id);
    const um = si.unit_id ? unitMeta.get(si.unit_id) : undefined;
    list.push(
      `${vm?.productName ?? "Produto"} (${vm?.variantName ?? ""})${um?.imei ? ` [${um.imei}]` : um?.unitCode ? ` [${um.unitCode}]` : ` ×${si.quantity}`}`,
    );
    saleItemsBySale.set(si.sale_id, list);
  }

  const paidBySaleToday = new Map<string, number>();
  for (const p of paymentsRes.data ?? []) {
    if (!p.sale_id) continue;
    paidBySaleToday.set(
      p.sale_id,
      (paidBySaleToday.get(p.sale_id) ?? 0) + Number(p.amount_mzn ?? 0),
    );
  }

  const sales = (salesRes.data ?? []).map((s) => ({
    time: formatMaputoTime(s.sold_at),
    saleCode: s.sale_code,
    channel: s.channel,
    partyName: s.reseller_id
      ? (resellerNames.get(s.reseller_id) ?? "Revendedor")
      : s.customer_name || "Cliente em balcão",
    staffName: s.recorded_by ? (staffNames.get(s.recorded_by) ?? "Equipa") : "Equipa",
    totalFinalMzn: Number(s.total_final_price_mzn ?? 0),
    paidMzn: paidBySaleToday.get(s.id) ?? 0,
    itemsSummary: (saleItemsBySale.get(s.id) ?? []).join(", "),
  }));

  const returns = (returnsRes.data ?? []).map((r) => {
    const vm = variantMeta.get(r.variant_id);
    const um = r.unit_id ? unitMeta.get(r.unit_id) : undefined;
    return {
      time: formatMaputoTime(r.returned_at),
      returnCode: r.return_code,
      resellerName: resellerNames.get(r.reseller_id) ?? "Revendedor",
      staffName: r.recorded_by ? (staffNames.get(r.recorded_by) ?? "Equipa") : "Equipa",
      productLabel: `${vm?.productName ?? "Produto"} (${vm?.variantName ?? ""})${um?.imei ? ` [${um.imei}]` : um?.unitCode ? ` [${um.unitCode}]` : ""}`,
      quantity: r.quantity,
      reason: r.reason,
      inspectionStatus: r.inspection_status,
    };
  });

  const saleCodeById = new Map<string, string>();
  for (const s of salesRes.data ?? []) {
    saleCodeById.set(s.id, s.sale_code);
  }

  const payments = (paymentsRes.data ?? []).map((p) => ({
    time: formatMaputoTime(p.paid_at),
    paymentCode: p.payment_code,
    originLabel: p.reseller_id
      ? (resellerNames.get(p.reseller_id) ?? "Revendedor")
      : p.sale_id
        ? `Venda ${saleCodeById.get(p.sale_id) ?? ""}`.trim()
        : "Loja",
    method: p.method,
    amountMzn: Number(p.amount_mzn ?? 0),
    staffName: p.received_by ? (staffNames.get(p.received_by) ?? "Equipa") : "Equipa",
  }));

  const settingsRow = settingsRes.data;
  const storeName = settingsRow?.store_name || "StockControl";

  const summary: DailyReportSummary = {
    dateKey,
    displayDate,
    storeName,
    stockEntries,
    deliveries,
    sales,
    returns,
    payments,
    totals: {
      stockEntriesUnits: stockEntries.reduce((s, e) => s + e.quantity, 0),
      deliveriesCount: deliveries.length,
      deliveriesUnits: deliveries.reduce((s, d) => s + d.totalUnits, 0),
      deliveriesValueMzn: deliveries.reduce((s, d) => s + d.totalValueMzn, 0),
      salesCount: sales.length,
      salesTotalMzn: sales.reduce((s, x) => s + x.totalFinalMzn, 0),
      returnsCount: returns.length,
      returnsUnits: returns.reduce((s, r) => s + r.quantity, 0),
      paymentsTotalMzn: payments.reduce((s, p) => s + p.amountMzn, 0),
      currentAvailableUnits,
      currentResellerUnits,
      currentReceivableMzn,
    },
  };

  return {
    summary,
    settings: {
      enabled: settingsRow?.daily_report_enabled ?? false,
      email: settingsRow?.daily_report_email ?? null,
      includeTelegram: settingsRow?.daily_report_include_telegram ?? true,
    },
  };
}

export async function generateAndSendDailyReport(params: {
  supabase: AppSupabaseClient;
  dateKey?: string | null;
  targetEmailOverride?: string | null;
  includeTelegramOverride?: boolean | null;
  forceSend?: boolean;
}): Promise<{
  skipped?: boolean;
  emailId?: string;
  sentTo?: string;
  from?: string;
  telegramSent?: boolean;
  displayDate: string;
}> {
  const { summary, settings } = await buildDailyReportSummary(params.supabase, params.dateKey);

  if (!params.forceSend && !settings.enabled) {
    return { skipped: true, displayDate: summary.displayDate };
  }

  const resendKey = process.env["RESEND_API_KEY"]?.trim();
  if (!resendKey) {
    throw new Error(
      "Variável RESEND_API_KEY não configurada no servidor (Vercel / .env).",
    );
  }

  const toEmail =
    params.targetEmailOverride?.trim() ||
    settings.email?.trim() ||
    process.env["DAILY_REPORT_TO_EMAIL"]?.trim();

  if (!toEmail) {
    throw new Error("Defina o email destinatário do relatório diário nas Definições.");
  }

  const { from } = await resolveSenderEmail(resendKey);
  const html = buildDailyReportEmailHtml(summary);
  const subject = `[${summary.storeName}] Relatório Diário — ${summary.displayDate}`;

  const { id } = await sendViaResend({
    apiKey: resendKey,
    from,
    to: toEmail,
    subject,
    html,
  });

  const sendTelegram =
    params.includeTelegramOverride !== undefined && params.includeTelegramOverride !== null
      ? params.includeTelegramOverride
      : settings.includeTelegram;

  let telegramSent = false;
  if (sendTelegram) {
    telegramSent = await sendTelegramHtmlMessage(
      params.supabase,
      buildDailyReportTelegramText(summary),
    );
  }

  return {
    emailId: id,
    sentTo: toEmail,
    from,
    telegramSent,
    displayDate: summary.displayDate,
  };
}
