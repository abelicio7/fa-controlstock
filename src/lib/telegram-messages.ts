import { formatMzn } from "@/lib/catalog";
import {
  PAYMENT_METHOD_LABELS,
  SALE_CHANNEL_LABELS,
  type PaymentMethod,
  type SaleChannel,
} from "@/lib/finance";
import { escapeHtml } from "@/lib/integrations";

export type TelegramLineItem = {
  productName: string;
  variantName: string;
  unitCode?: string | null;
  imei?: string | null;
  serialNumber?: string | null;
  quantity: number;
  unitPriceMzn: number;
};

function formatItemLines(items: TelegramLineItem[]): string[] {
  return items.map((item) => {
    const idParts = [
      item.imei ? `IMEI: ${item.imei}` : null,
      item.serialNumber ? `Série: ${item.serialNumber}` : null,
      !item.imei && item.unitCode ? item.unitCode : null,
    ].filter(Boolean);
    const idTag = idParts.length > 0 ? ` [${escapeHtml(idParts.join(" · "))}]` : "";
    return `• ${escapeHtml(item.productName)} (${escapeHtml(item.variantName)})${idTag} — ${item.quantity} × ${escapeHtml(formatMzn(item.unitPriceMzn))}`;
  });
}

export function buildTelegramDeliveryMessage(params: {
  storeName: string;
  deliveryCode: string;
  resellerName: string;
  staffName: string;
  expectedReturnAt: string | null;
  notes: string | null;
  photoCount: number;
  items: TelegramLineItem[];
}): string {
  const totalValue = params.items.reduce((sum, i) => sum + i.quantity * i.unitPriceMzn, 0);
  const lines = [
    `📦 <b>Nova Saída em Consignação — ${escapeHtml(params.deliveryCode)}</b>`,
    `<b>Loja:</b> ${escapeHtml(params.storeName)}`,
    `<b>Registado por:</b> ${escapeHtml(params.staffName)}`,
    `<b>Revendedor:</b> ${escapeHtml(params.resellerName)}`,
  ];

  if (params.expectedReturnAt) {
    lines.push(
      `<b>Prazo previsto:</b> ${escapeHtml(new Date(`${params.expectedReturnAt}T00:00:00`).toLocaleDateString("pt-MZ"))}`,
    );
  }

  if (params.items.length > 0) {
    lines.push("", "<b>Equipamentos:</b>", ...formatItemLines(params.items));
  }

  lines.push("", `<b>Total liquidação:</b> ${escapeHtml(formatMzn(totalValue))}`);

  if (params.photoCount > 0) {
    lines.push(`<b>Fotos anexadas:</b> ${params.photoCount}`);
  }
  if (params.notes) {
    lines.push(`<b>Notas:</b> ${escapeHtml(params.notes)}`);
  }

  return lines.join("\n").slice(0, 4000);
}

export function buildTelegramSaleMessage(params: {
  storeName: string;
  saleCode: string;
  channel: SaleChannel;
  staffName: string;
  resellerName: string | null;
  customerName: string | null;
  totalFinalPriceMzn: number;
  initialPaymentMzn: number;
  paymentMethod: PaymentMethod;
  productPhotoCount: number;
  proofPhotoCount: number;
  notes: string | null;
  items: TelegramLineItem[];
}): string {
  const lines = [
    `🛒 <b>Nova Venda — ${escapeHtml(params.saleCode)}</b>`,
    `<b>Loja:</b> ${escapeHtml(params.storeName)}`,
    `<b>Canal:</b> ${escapeHtml(SALE_CHANNEL_LABELS[params.channel])}`,
    `<b>Registado por:</b> ${escapeHtml(params.staffName)}`,
  ];

  if (params.resellerName) {
    lines.push(`<b>Revendedor:</b> ${escapeHtml(params.resellerName)}`);
  }
  if (params.customerName) {
    lines.push(`<b>Cliente:</b> ${escapeHtml(params.customerName)}`);
  }

  if (params.items.length > 0) {
    lines.push("", "<b>Itens vendidos:</b>", ...formatItemLines(params.items));
  }

  lines.push("", `<b>Total venda:</b> ${escapeHtml(formatMzn(params.totalFinalPriceMzn))}`);

  if (params.initialPaymentMzn > 0) {
    lines.push(
      `<b>Pago no ato:</b> ${escapeHtml(formatMzn(params.initialPaymentMzn))} (${escapeHtml(PAYMENT_METHOD_LABELS[params.paymentMethod])})`,
    );
  } else {
    lines.push("<b>Pagamento:</b> Por pagar / Em conta");
  }

  if (params.productPhotoCount > 0 || params.proofPhotoCount > 0) {
    const parts = [
      params.productPhotoCount > 0 ? `${params.productPhotoCount} foto(s) produto` : null,
      params.proofPhotoCount > 0 ? `${params.proofPhotoCount} comprovativo(s)` : null,
    ].filter(Boolean);
    lines.push(`<b>Anexos:</b> ${escapeHtml(parts.join(" · "))}`);
  }
  if (params.notes) {
    lines.push(`<b>Notas:</b> ${escapeHtml(params.notes)}`);
  }

  return lines.join("\n").slice(0, 4000);
}

export function buildTelegramReturnMessage(params: {
  storeName: string;
  returnCode: string;
  deliveryCode: string;
  staffName: string;
  resellerName: string;
  productName: string;
  variantName: string;
  unitCode: string | null;
  imei: string | null;
  serialNumber: string | null;
  quantity: number;
  reason: string;
  notes: string | null;
  photoCount: number;
}): string {
  const idParts = [
    params.imei ? `IMEI: ${params.imei}` : null,
    params.serialNumber ? `Série: ${params.serialNumber}` : null,
    !params.imei && params.unitCode ? params.unitCode : null,
  ].filter(Boolean);
  const idTag = idParts.length > 0 ? ` [${escapeHtml(idParts.join(" · "))}]` : "";

  const lines = [
    `↩️ <b>Nova Devolução — ${escapeHtml(params.returnCode)}</b>`,
    `<b>Loja:</b> ${escapeHtml(params.storeName)}`,
    `<b>Registado por:</b> ${escapeHtml(params.staffName)}`,
    `<b>Revendedor:</b> ${escapeHtml(params.resellerName)}`,
    `<b>Guia:</b> ${escapeHtml(params.deliveryCode)}`,
    `<b>Equipamento:</b> ${escapeHtml(params.productName)} (${escapeHtml(params.variantName)})${idTag} — ${params.quantity} un.`,
    `<b>Motivo:</b> ${escapeHtml(params.reason)}`,
  ];

  if (params.photoCount > 0) {
    lines.push(`<b>Fotos devolução:</b> ${params.photoCount}`);
  }
  if (params.notes) {
    lines.push(`<b>Notas:</b> ${escapeHtml(params.notes)}`);
  }

  return lines.join("\n").slice(0, 4000);
}

export function buildTelegramPaymentMessage(params: {
  storeName: string;
  paymentCode: string;
  staffName: string;
  resellerName: string | null;
  saleCode: string | null;
  amountMzn: number;
  method: PaymentMethod;
  proofPhotoCount: number;
  notes: string | null;
}): string {
  const origin = params.resellerName
    ? `Revendedor: ${params.resellerName}`
    : params.saleCode
      ? `Venda ${params.saleCode}`
      : "Loja";

  const lines = [
    `💳 <b>Novo Recebimento — ${escapeHtml(params.paymentCode)}</b>`,
    `<b>Loja:</b> ${escapeHtml(params.storeName)}`,
    `<b>Registado por:</b> ${escapeHtml(params.staffName)}`,
    `<b>Origem:</b> ${escapeHtml(origin)}`,
    `<b>Valor:</b> ${escapeHtml(formatMzn(params.amountMzn))} (${escapeHtml(PAYMENT_METHOD_LABELS[params.method])})`,
  ];

  if (params.proofPhotoCount > 0) {
    lines.push(`<b>Comprovativos:</b> ${params.proofPhotoCount} foto(s)`);
  }
  if (params.notes) {
    lines.push(`<b>Notas:</b> ${escapeHtml(params.notes)}`);
  }

  return lines.join("\n").slice(0, 4000);
}
