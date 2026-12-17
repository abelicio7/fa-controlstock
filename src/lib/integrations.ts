import { formatMzn } from "@/lib/catalog";

export function buildWhatsAppUrl(phone: string, message: string): string | null {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 7) return null;

  // Normalize Mozambique local 9-digit numbers (82/83/84/85/86/87...) to 258XXXXXXXXX
  const normalized =
    digits.length === 9 && digits.startsWith("8") ? `258${digits}` : digits;

  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
}

export function buildResellerBalanceMessage(params: {
  storeName: string;
  resellerName: string;
  openUnits: number;
  openConsignmentValueMzn: number;
  balanceReceivableMzn: number;
}): string {
  const lines = [
    `Olá ${params.resellerName}, da equipa ${params.storeName}.`,
    `Resumo da sua conta de consignação:`,
  ];

  if (params.openUnits > 0) {
    lines.push(
      `• Equipamentos em custódia: ${params.openUnits} un. (${formatMzn(params.openConsignmentValueMzn)})`,
    );
  }
  if (params.balanceReceivableMzn > 0) {
    lines.push(
      `• Saldo pendente de vendas apuradas: ${formatMzn(params.balanceReceivableMzn)}`,
    );
  }
  lines.push("Por favor confirme quando puder acertar ou atualizar o estado das unidades.");
  return lines.join("\n");
}

export function buildDeliveryReceiptMessage(params: {
  storeName: string;
  deliveryCode: string;
  resellerName: string;
  totalUnits: number;
  totalLiquidationValueMzn: number;
  expectedReturnAt: string | null;
}): string {
  const lines = [
    `Guia de Consignação ${params.deliveryCode} — ${params.storeName}`,
    `Revendedor: ${params.resellerName}`,
    `Total entregue: ${params.totalUnits} un. (${formatMzn(params.totalLiquidationValueMzn)})`,
  ];
  if (params.expectedReturnAt) {
    lines.push(
      `Prazo previsto: ${new Date(`${params.expectedReturnAt}T00:00:00`).toLocaleDateString("pt-MZ")}`,
    );
  }
  return lines.join("\n");
}

export function addDaysIsoDate(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + Math.max(1, days));
  return date.toISOString().slice(0, 10);
}

export function openPrintableHtmlDocument(title: string, bodyHtml: string): void {
  if (typeof window === "undefined") return;
  const popup = window.open("", "_blank", "noopener,noreferrer,width=820,height=680");
  if (!popup) return;

  popup.document.write(`<!doctype html>
<html lang="pt-MZ">
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(title)}</title>
    <style>
      body { font-family: Inter, system-ui, sans-serif; color: #111827; margin: 28px; font-size: 13px; }
      h1 { font-size: 18px; margin: 0 0 4px; }
      .meta { color: #4b5563; font-size: 12px; margin-bottom: 16px; }
      table { width: 100%; border-collapse: collapse; margin-top: 12px; }
      th, td { border: 1px solid #d1d5db; padding: 7px 9px; text-align: left; }
      th { background: #f3f4f6; font-size: 11px; text-transform: uppercase; }
      .totals { margin-top: 16px; font-weight: 700; text-align: right; }
      .footer { margin-top: 32px; font-size: 11px; color: #6b7280; border-top: 1px dashed #d1d5db; padding-top: 10px; }
      @media print { body { margin: 12mm; } }
    </style>
  </head>
  <body>
    ${bodyHtml}
    <script>window.onload = function () { window.print(); };</script>
  </body>
</html>`);
  popup.document.close();
}

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
