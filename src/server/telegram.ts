import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import type { PaymentMethod, SaleChannel } from "@/lib/finance";
import { escapeHtml } from "@/lib/integrations";
import {
  buildTelegramDeliveryMessage,
  buildTelegramPaymentMessage,
  buildTelegramReturnMessage,
  buildTelegramSaleMessage,
  type TelegramLineItem,
} from "@/lib/telegram-messages";

type AppSupabaseClient = SupabaseClient<Database>;

type TelegramSettings = {
  token: string;
  chatId: string;
  storeName: string;
};

async function getTelegramConfig(supabase: AppSupabaseClient): Promise<TelegramSettings | null> {
  const token = process.env["TELEGRAM_BOT_TOKEN"]?.trim();
  if (!token) return null;

  const { data } = await supabase
    .from("store_settings")
    .select("store_name, telegram_notifications_enabled, telegram_chat_id")
    .eq("id", "default")
    .maybeSingle();

  const chatId = data?.telegram_chat_id?.trim();
  if (!data?.telegram_notifications_enabled || !chatId) {
    return null;
  }

  return {
    token,
    chatId,
    storeName: data.store_name || "StockControl",
  };
}

async function getStaffDisplayName(supabase: AppSupabaseClient, userId: string): Promise<string> {
  const { data } = await supabase
    .from("profiles")
    .select("full_name, email")
    .eq("id", userId)
    .maybeSingle();

  return data?.full_name || data?.email || "Equipa";
}

async function signStorageUrls(
  supabase: AppSupabaseClient,
  paths: string[],
): Promise<string[]> {
  const uniquePaths = Array.from(new Set(paths.filter((p) => p.trim().length > 0))).slice(0, 10);
  if (uniquePaths.length === 0) return [];

  const { data } = await supabase.storage
    .from("delivery-attachments")
    .createSignedUrls(uniquePaths, 600);

  return (data ?? [])
    .map((entry) => entry.signedUrl)
    .filter((url): url is string => Boolean(url));
}

async function callTelegramApi(
  token: string,
  method: "sendMessage" | "sendPhoto" | "sendMediaGroup",
  body: Record<string, unknown>,
): Promise<{ ok: boolean; description?: string }> {
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(4500),
  });

  const payload = (await response.json().catch(() => null)) as
    | { ok?: boolean; description?: string }
    | null;

  return {
    ok: Boolean(response.ok && payload?.ok),
    ...(payload?.description ? { description: payload.description } : {}),
  };
}

async function dispatchTelegramNotification(
  config: TelegramSettings,
  htmlText: string,
  photoUrls: string[],
): Promise<void> {
  const msgResult = await callTelegramApi(config.token, "sendMessage", {
    chat_id: config.chatId,
    text: htmlText,
    parse_mode: "HTML",
    disable_web_page_preview: true,
  });

  if (!msgResult.ok) {
    console.error("[Telegram] sendMessage failed:", msgResult.description);
    return;
  }

  if (photoUrls.length === 1 && photoUrls[0]) {
    const photoResult = await callTelegramApi(config.token, "sendPhoto", {
      chat_id: config.chatId,
      photo: photoUrls[0],
    });
    if (!photoResult.ok) {
      console.error("[Telegram] sendPhoto failed:", photoResult.description);
    }
    return;
  }

  if (photoUrls.length > 1) {
    const media = photoUrls.slice(0, 10).map((url) => ({
      type: "photo",
      media: url,
    }));
    const mediaResult = await callTelegramApi(config.token, "sendMediaGroup", {
      chat_id: config.chatId,
      media,
    });
    if (!mediaResult.ok) {
      console.error("[Telegram] sendMediaGroup failed:", mediaResult.description);
    }
  }
}

async function resolveLineItemMetadata(
  supabase: AppSupabaseClient,
  variantIds: string[],
  unitIds: string[],
) {
  const uniqueVariants = Array.from(new Set(variantIds));
  const uniqueUnits = Array.from(new Set(unitIds));

  const [variantsRes, unitsRes] = await Promise.all([
    uniqueVariants.length > 0
      ? supabase.from("product_variants").select("id, product_id, name").in("id", uniqueVariants)
      : Promise.resolve({ data: [], error: null }),
    uniqueUnits.length > 0
      ? supabase.from("product_units").select("id, unit_code, imei, serial_number").in("id", uniqueUnits)
      : Promise.resolve({ data: [], error: null }),
  ]);

  const productIds = Array.from(new Set((variantsRes.data ?? []).map((v) => v.product_id)));
  const productsRes =
    productIds.length > 0
      ? await supabase.from("products").select("id, name").in("id", productIds)
      : { data: [], error: null };

  const productNameById = new Map<string, string>();
  for (const p of productsRes.data ?? []) {
    productNameById.set(p.id, p.name);
  }

  const variantMeta = new Map<string, { productName: string; variantName: string }>();
  for (const v of variantsRes.data ?? []) {
    variantMeta.set(v.id, {
      productName: productNameById.get(v.product_id) ?? "Produto",
      variantName: v.name,
    });
  }

  const unitMeta = new Map<
    string,
    { unitCode: string; imei: string | null; serialNumber: string | null }
  >();
  for (const u of unitsRes.data ?? []) {
    unitMeta.set(u.id, {
      unitCode: u.unit_code,
      imei: u.imei,
      serialNumber: u.serial_number,
    });
  }

  return { variantMeta, unitMeta };
}

/** Sends a test message directly to validate `TELEGRAM_BOT_TOKEN` and chat ID. */
export async function sendTelegramTestMessage(
  supabase: AppSupabaseClient,
  userId: string,
  chatIdOverride?: string | null,
): Promise<void> {
  const token = process.env["TELEGRAM_BOT_TOKEN"]?.trim();
  if (!token) {
    throw new Error(
      "Variável TELEGRAM_BOT_TOKEN não configurada no servidor (Vercel / .env). Crie um bot no @BotFather e adicione o token.",
    );
  }

  const { data: settings } = await supabase
    .from("store_settings")
    .select("store_name, telegram_chat_id")
    .eq("id", "default")
    .maybeSingle();

  const chatId = chatIdOverride?.trim() || settings?.telegram_chat_id?.trim();
  if (!chatId) {
    throw new Error("Indique o Telegram Chat ID do dono antes de testar.");
  }

  const staffName = await getStaffDisplayName(supabase, userId);
  const storeName = settings?.store_name || "StockControl";
  const text = [
    `✅ <b>Teste de Notificações Telegram — ${escapeHtml(storeName)}</b>`,
    `Ligação configurada com sucesso por ${escapeHtml(staffName)}.`,
    "A partir de agora receberá alertas em tempo real de saídas, vendas, devoluções e pagamentos.",
  ].join("\n");

  const result = await callTelegramApi(token, "sendMessage", {
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    disable_web_page_preview: true,
  });

  if (!result.ok) {
    const desc = result.description ?? "Erro desconhecido do Telegram.";
    if (desc.toLowerCase().includes("chat not found")) {
      throw new Error(
        "Chat não encontrado. Confirme o Chat ID e envie /start para o seu bot no Telegram antes de testar.",
      );
    }
    throw new Error(`Falha ao enviar para o Telegram: ${desc}`);
  }
}

/** Sends a pre-formatted HTML text message to the configured owner Telegram chat if active. */
export async function sendTelegramHtmlMessage(
  supabase: AppSupabaseClient,
  htmlText: string,
): Promise<boolean> {
  try {
    const config = await getTelegramConfig(supabase);
    if (!config) return false;
    await dispatchTelegramNotification(config, htmlText, []);
    return true;
  } catch (err) {
    console.error("[Telegram] sendTelegramHtmlMessage error:", err);
    return false;
  }
}

export async function notifyTelegramDelivery(
  supabase: AppSupabaseClient,
  userId: string,
  deliveryId: string,
  photoPaths: string[],
): Promise<void> {
  try {
    const config = await getTelegramConfig(supabase);
    if (!config) return;

    const [deliveryRes, itemsRes, staffName] = await Promise.all([
      supabase
        .from("deliveries")
        .select("delivery_code, reseller_id, expected_return_at, notes")
        .eq("id", deliveryId)
        .maybeSingle(),
      supabase
        .from("delivery_items")
        .select("variant_id, unit_id, quantity, agreed_liquidation_price_mzn")
        .eq("delivery_id", deliveryId),
      getStaffDisplayName(supabase, userId),
    ]);

    const del = deliveryRes.data;
    if (!del) return;

    const { data: reseller } = await supabase
      .from("resellers")
      .select("full_name, business_name")
      .eq("id", del.reseller_id)
      .maybeSingle();

    const rawItems = itemsRes.data ?? [];
    const { variantMeta, unitMeta } = await resolveLineItemMetadata(
      supabase,
      rawItems.map((i) => i.variant_id),
      rawItems.map((i) => i.unit_id).filter((id): id is string => Boolean(id)),
    );

    const items: TelegramLineItem[] = rawItems.map((row) => {
      const vm = variantMeta.get(row.variant_id);
      const um = row.unit_id ? unitMeta.get(row.unit_id) : undefined;
      return {
        productName: vm?.productName ?? "Produto",
        variantName: vm?.variantName ?? "Variante",
        unitCode: um?.unitCode ?? null,
        imei: um?.imei ?? null,
        serialNumber: um?.serialNumber ?? null,
        quantity: row.quantity,
        unitPriceMzn: Number(row.agreed_liquidation_price_mzn ?? 0),
      };
    });

    const resellerName = reseller
      ? reseller.business_name
        ? `${reseller.full_name} (${reseller.business_name})`
        : reseller.full_name
      : "Revendedor";

    const photoUrls = await signStorageUrls(supabase, photoPaths);
    const html = buildTelegramDeliveryMessage({
      storeName: config.storeName,
      deliveryCode: del.delivery_code,
      resellerName,
      staffName,
      expectedReturnAt: del.expected_return_at,
      notes: del.notes,
      photoCount: photoPaths.length,
      items,
    });

    await dispatchTelegramNotification(config, html, photoUrls);
  } catch (err) {
    console.error("[Telegram] notifyTelegramDelivery error:", err);
  }
}

export async function notifyTelegramSale(
  supabase: AppSupabaseClient,
  userId: string,
  saleId: string,
  opts: {
    channel: SaleChannel;
    initialPaymentMzn: number;
    paymentMethod: PaymentMethod;
    photoPaths: string[];
    paymentProofPaths: string[];
  },
): Promise<void> {
  try {
    const config = await getTelegramConfig(supabase);
    if (!config) return;

    const [saleRes, itemsRes, staffName] = await Promise.all([
      supabase
        .from("sales")
        .select("sale_code, reseller_id, customer_name, total_final_price_mzn, notes")
        .eq("id", saleId)
        .maybeSingle(),
      supabase
        .from("sale_items")
        .select("variant_id, unit_id, quantity, final_unit_price_mzn")
        .eq("sale_id", saleId),
      getStaffDisplayName(supabase, userId),
    ]);

    const sale = saleRes.data;
    if (!sale) return;

    let resellerName: string | null = null;
    if (sale.reseller_id) {
      const { data: reseller } = await supabase
        .from("resellers")
        .select("full_name, business_name")
        .eq("id", sale.reseller_id)
        .maybeSingle();
      if (reseller) {
        resellerName = reseller.business_name
          ? `${reseller.full_name} (${reseller.business_name})`
          : reseller.full_name;
      }
    }

    const rawItems = itemsRes.data ?? [];
    const { variantMeta, unitMeta } = await resolveLineItemMetadata(
      supabase,
      rawItems.map((i) => i.variant_id),
      rawItems.map((i) => i.unit_id).filter((id): id is string => Boolean(id)),
    );

    const items: TelegramLineItem[] = rawItems.map((row) => {
      const vm = variantMeta.get(row.variant_id);
      const um = row.unit_id ? unitMeta.get(row.unit_id) : undefined;
      return {
        productName: vm?.productName ?? "Produto",
        variantName: vm?.variantName ?? "Variante",
        unitCode: um?.unitCode ?? null,
        imei: um?.imei ?? null,
        serialNumber: um?.serialNumber ?? null,
        quantity: row.quantity,
        unitPriceMzn: Number(row.final_unit_price_mzn ?? 0),
      };
    });

    const allPhotoUrls = await signStorageUrls(supabase, [
      ...opts.photoPaths,
      ...opts.paymentProofPaths,
    ]);

    const html = buildTelegramSaleMessage({
      storeName: config.storeName,
      saleCode: sale.sale_code,
      channel: opts.channel,
      staffName,
      resellerName,
      customerName: sale.customer_name,
      totalFinalPriceMzn: Number(sale.total_final_price_mzn ?? 0),
      initialPaymentMzn: opts.initialPaymentMzn,
      paymentMethod: opts.paymentMethod,
      productPhotoCount: opts.photoPaths.length,
      proofPhotoCount: opts.paymentProofPaths.length,
      notes: sale.notes,
      items,
    });

    await dispatchTelegramNotification(config, html, allPhotoUrls);
  } catch (err) {
    console.error("[Telegram] notifyTelegramSale error:", err);
  }
}

export async function notifyTelegramReturn(
  supabase: AppSupabaseClient,
  userId: string,
  returnId: string,
  photoPaths: string[],
): Promise<void> {
  try {
    const config = await getTelegramConfig(supabase);
    if (!config) return;

    const [retRes, staffName] = await Promise.all([
      supabase
        .from("consignment_returns")
        .select("return_code, reseller_id, delivery_id, variant_id, unit_id, quantity, reason, inspection_notes")
        .eq("id", returnId)
        .maybeSingle(),
      getStaffDisplayName(supabase, userId),
    ]);

    const ret = retRes.data;
    if (!ret) return;

    const [resellerRes, deliveryRes, meta] = await Promise.all([
      supabase
        .from("resellers")
        .select("full_name, business_name")
        .eq("id", ret.reseller_id)
        .maybeSingle(),
      supabase.from("deliveries").select("delivery_code").eq("id", ret.delivery_id).maybeSingle(),
      resolveLineItemMetadata(
        supabase,
        [ret.variant_id],
        ret.unit_id ? [ret.unit_id] : [],
      ),
    ]);

    const resellerName = resellerRes.data
      ? resellerRes.data.business_name
        ? `${resellerRes.data.full_name} (${resellerRes.data.business_name})`
        : resellerRes.data.full_name
      : "Revendedor";

    const vm = meta.variantMeta.get(ret.variant_id);
    const um = ret.unit_id ? meta.unitMeta.get(ret.unit_id) : undefined;
    const photoUrls = await signStorageUrls(supabase, photoPaths);

    const html = buildTelegramReturnMessage({
      storeName: config.storeName,
      returnCode: ret.return_code,
      deliveryCode: deliveryRes.data?.delivery_code ?? "—",
      staffName,
      resellerName,
      productName: vm?.productName ?? "Produto",
      variantName: vm?.variantName ?? "Variante",
      unitCode: um?.unitCode ?? null,
      imei: um?.imei ?? null,
      serialNumber: um?.serialNumber ?? null,
      quantity: ret.quantity,
      reason: ret.reason,
      notes: ret.inspection_notes,
      photoCount: photoPaths.length,
    });

    await dispatchTelegramNotification(config, html, photoUrls);
  } catch (err) {
    console.error("[Telegram] notifyTelegramReturn error:", err);
  }
}

export async function notifyTelegramPayment(
  supabase: AppSupabaseClient,
  userId: string,
  payment: {
    paymentCode: string;
    resellerId: string | null;
    saleId: string | null;
    amountMzn: number;
    method: PaymentMethod;
    notes: string | null;
    proofPhotoPaths: string[];
  },
): Promise<void> {
  try {
    const config = await getTelegramConfig(supabase);
    if (!config) return;

    const [staffName, resellerRes, saleRes] = await Promise.all([
      getStaffDisplayName(supabase, userId),
      payment.resellerId
        ? supabase
            .from("resellers")
            .select("full_name, business_name")
            .eq("id", payment.resellerId)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      payment.saleId
        ? supabase.from("sales").select("sale_code").eq("id", payment.saleId).maybeSingle()
        : Promise.resolve({ data: null }),
    ]);

    const resellerName = resellerRes.data
      ? resellerRes.data.business_name
        ? `${resellerRes.data.full_name} (${resellerRes.data.business_name})`
        : resellerRes.data.full_name
      : null;

    const proofUrls = await signStorageUrls(supabase, payment.proofPhotoPaths);
    const html = buildTelegramPaymentMessage({
      storeName: config.storeName,
      paymentCode: payment.paymentCode,
      staffName,
      resellerName,
      saleCode: saleRes.data?.sale_code ?? null,
      amountMzn: payment.amountMzn,
      method: payment.method,
      proofPhotoCount: payment.proofPhotoPaths.length,
      notes: payment.notes,
    });

    await dispatchTelegramNotification(config, html, proofUrls);
  } catch (err) {
    console.error("[Telegram] notifyTelegramPayment error:", err);
  }
}
