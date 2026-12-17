import { formatMzn } from "@/lib/catalog";
import {
  PAYMENT_METHOD_LABELS,
  RETURN_INSPECTION_LABELS,
  SALE_CHANNEL_LABELS,
  type PaymentMethod,
  type ReturnInspectionStatus,
  type SaleChannel,
} from "@/lib/finance";
import { escapeHtml } from "@/lib/integrations";

export type DailyStockEntry = {
  time: string;
  productName: string;
  variantName: string;
  unitCode: string | null;
  imei: string | null;
  serialNumber: string | null;
  quantity: number;
  reason: string;
  staffName: string;
};

export type DailyDeliveryEntry = {
  time: string;
  deliveryCode: string;
  resellerName: string;
  staffName: string;
  totalUnits: number;
  totalValueMzn: number;
  itemsSummary: string;
};

export type DailySaleEntry = {
  time: string;
  saleCode: string;
  channel: SaleChannel;
  partyName: string;
  staffName: string;
  totalFinalMzn: number;
  paidMzn: number;
  itemsSummary: string;
};

export type DailyReturnEntry = {
  time: string;
  returnCode: string;
  resellerName: string;
  staffName: string;
  productLabel: string;
  quantity: number;
  reason: string;
  inspectionStatus: ReturnInspectionStatus;
};

export type DailyPaymentEntry = {
  time: string;
  paymentCode: string;
  originLabel: string;
  method: PaymentMethod;
  amountMzn: number;
  staffName: string;
};

export type DailyReportSummary = {
  dateKey: string;
  displayDate: string;
  storeName: string;
  stockEntries: DailyStockEntry[];
  deliveries: DailyDeliveryEntry[];
  sales: DailySaleEntry[];
  returns: DailyReturnEntry[];
  payments: DailyPaymentEntry[];
  totals: {
    stockEntriesUnits: number;
    deliveriesCount: number;
    deliveriesUnits: number;
    deliveriesValueMzn: number;
    salesCount: number;
    salesTotalMzn: number;
    returnsCount: number;
    returnsUnits: number;
    paymentsTotalMzn: number;
    currentAvailableUnits: number;
    currentResellerUnits: number;
    currentReceivableMzn: number;
  };
};

/** Returns UTC ISO start/end boundaries for a calendar day in Africa/Maputo (UTC+2, no DST). */
export function getMaputoDayBounds(dateKeyInput?: string | null): {
  dateKey: string;
  displayDate: string;
  startIso: string;
  endIso: string;
} {
  let dateKey = dateKeyInput?.trim();
  if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
    const maputoNow = new Date(Date.now() + 2 * 60 * 60 * 1000);
    dateKey = maputoNow.toISOString().slice(0, 10);
  }

  const startMs = Date.parse(`${dateKey}T00:00:00+02:00`);
  const endMs = startMs + 24 * 60 * 60 * 1000;
  const [year, month, day] = dateKey.split("-");

  return {
    dateKey,
    displayDate: `${day}/${month}/${year}`,
    startIso: new Date(startMs).toISOString(),
    endIso: new Date(endMs).toISOString(),
  };
}

export function formatMaputoTime(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return "—";
  const shifted = new Date(ms + 2 * 60 * 60 * 1000);
  return shifted.toISOString().slice(11, 16);
}

function renderRowsOrEmpty(
  rowsHtml: string[],
  colSpan: number,
  emptyText: string,
): string {
  if (rowsHtml.length === 0) {
    return `<tr><td colspan="${colSpan}" style="padding:10px;color:#6b7280;text-align:center;">${escapeHtml(emptyText)}</td></tr>`;
  }
  return rowsHtml.join("");
}

function tableShell(title: string, headers: string[], bodyRows: string): string {
  const ths = headers
    .map(
      (h) =>
        `<th style="padding:8px 10px;text-align:left;background:#f3f4f6;border-bottom:1px solid #e5e7eb;font-size:11px;text-transform:uppercase;color:#374151;">${escapeHtml(h)}</th>`,
    )
    .join("");
  return `
    <h2 style="margin:22px 0 8px;font-size:15px;color:#111827;">${escapeHtml(title)}</h2>
    <table style="width:100%;border-collapse:collapse;border:1px solid #e5e7eb;font-size:12px;">
      <thead><tr>${ths}</tr></thead>
      <tbody>${bodyRows}</tbody>
    </table>
  `;
}

export function buildDailyReportEmailHtml(summary: DailyReportSummary): string {
  const { totals } = summary;

  const entryRows = summary.stockEntries.map((e) => {
    const idTag = [e.imei ? `IMEI ${e.imei}` : null, e.serialNumber ? `SN ${e.serialNumber}` : null, !e.imei && e.unitCode ? e.unitCode : null]
      .filter(Boolean)
      .join(" · ");
    return `<tr>
      <td style="padding:7px 10px;border-bottom:1px solid #f3f4f6;">${escapeHtml(e.time)}</td>
      <td style="padding:7px 10px;border-bottom:1px solid #f3f4f6;">${escapeHtml(e.productName)} (${escapeHtml(e.variantName)})${idTag ? `<br/><span style="color:#6b7280;font-size:11px;">${escapeHtml(idTag)}</span>` : ""}</td>
      <td style="padding:7px 10px;border-bottom:1px solid #f3f4f6;">${e.quantity}</td>
      <td style="padding:7px 10px;border-bottom:1px solid #f3f4f6;">${escapeHtml(e.reason)}</td>
      <td style="padding:7px 10px;border-bottom:1px solid #f3f4f6;">${escapeHtml(e.staffName)}</td>
    </tr>`;
  });

  const deliveryRows = summary.deliveries.map(
    (d) => `<tr>
      <td style="padding:7px 10px;border-bottom:1px solid #f3f4f6;">${escapeHtml(d.time)}</td>
      <td style="padding:7px 10px;border-bottom:1px solid #f3f4f6;font-family:monospace;">${escapeHtml(d.deliveryCode)}</td>
      <td style="padding:7px 10px;border-bottom:1px solid #f3f4f6;">${escapeHtml(d.resellerName)}<br/><span style="color:#6b7280;font-size:11px;">${escapeHtml(d.itemsSummary)}</span></td>
      <td style="padding:7px 10px;border-bottom:1px solid #f3f4f6;">${d.totalUnits} un.</td>
      <td style="padding:7px 10px;border-bottom:1px solid #f3f4f6;font-weight:600;">${escapeHtml(formatMzn(d.totalValueMzn))}</td>
      <td style="padding:7px 10px;border-bottom:1px solid #f3f4f6;">${escapeHtml(d.staffName)}</td>
    </tr>`,
  );

  const saleRows = summary.sales.map(
    (s) => `<tr>
      <td style="padding:7px 10px;border-bottom:1px solid #f3f4f6;">${escapeHtml(s.time)}</td>
      <td style="padding:7px 10px;border-bottom:1px solid #f3f4f6;font-family:monospace;">${escapeHtml(s.saleCode)}</td>
      <td style="padding:7px 10px;border-bottom:1px solid #f3f4f6;">${escapeHtml(SALE_CHANNEL_LABELS[s.channel])} · ${escapeHtml(s.partyName)}<br/><span style="color:#6b7280;font-size:11px;">${escapeHtml(s.itemsSummary)}</span></td>
      <td style="padding:7px 10px;border-bottom:1px solid #f3f4f6;font-weight:600;">${escapeHtml(formatMzn(s.totalFinalMzn))}</td>
      <td style="padding:7px 10px;border-bottom:1px solid #f3f4f6;">${escapeHtml(formatMzn(s.paidMzn))}</td>
      <td style="padding:7px 10px;border-bottom:1px solid #f3f4f6;">${escapeHtml(s.staffName)}</td>
    </tr>`,
  );

  const returnRows = summary.returns.map(
    (r) => `<tr>
      <td style="padding:7px 10px;border-bottom:1px solid #f3f4f6;">${escapeHtml(r.time)}</td>
      <td style="padding:7px 10px;border-bottom:1px solid #f3f4f6;font-family:monospace;">${escapeHtml(r.returnCode)}</td>
      <td style="padding:7px 10px;border-bottom:1px solid #f3f4f6;">${escapeHtml(r.resellerName)}</td>
      <td style="padding:7px 10px;border-bottom:1px solid #f3f4f6;">${escapeHtml(r.productLabel)} (${r.quantity} un.)</td>
      <td style="padding:7px 10px;border-bottom:1px solid #f3f4f6;">${escapeHtml(r.reason)} · ${escapeHtml(RETURN_INSPECTION_LABELS[r.inspectionStatus])}</td>
      <td style="padding:7px 10px;border-bottom:1px solid #f3f4f6;">${escapeHtml(r.staffName)}</td>
    </tr>`,
  );

  const paymentRows = summary.payments.map(
    (p) => `<tr>
      <td style="padding:7px 10px;border-bottom:1px solid #f3f4f6;">${escapeHtml(p.time)}</td>
      <td style="padding:7px 10px;border-bottom:1px solid #f3f4f6;font-family:monospace;">${escapeHtml(p.paymentCode)}</td>
      <td style="padding:7px 10px;border-bottom:1px solid #f3f4f6;">${escapeHtml(p.originLabel)}</td>
      <td style="padding:7px 10px;border-bottom:1px solid #f3f4f6;">${escapeHtml(PAYMENT_METHOD_LABELS[p.method])}</td>
      <td style="padding:7px 10px;border-bottom:1px solid #f3f4f6;font-weight:600;">${escapeHtml(formatMzn(p.amountMzn))}</td>
      <td style="padding:7px 10px;border-bottom:1px solid #f3f4f6;">${escapeHtml(p.staffName)}</td>
    </tr>`,
  );

  return `<!doctype html>
<html lang="pt-MZ">
<body style="margin:0;padding:24px;background:#f8fafc;font-family:Inter,system-ui,-apple-system,sans-serif;color:#111827;">
  <div style="max-width:760px;margin:0 auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:12px;padding:24px;">
    <div style="border-bottom:1px solid #e5e7eb;padding-bottom:14px;">
      <div style="font-size:11px;font-weight:700;letter-spacing:0.08em;color:#2563eb;text-transform:uppercase;">${escapeHtml(summary.storeName)} · Relatório Diário</div>
      <h1 style="margin:6px 0 4px;font-size:20px;">Entradas, Saídas e Caixa — ${escapeHtml(summary.displayDate)}</h1>
      <p style="margin:0;font-size:12px;color:#6b7280;">Horário de Moçambique (CAT · UTC+2)</p>
    </div>

    <table style="width:100%;border-collapse:separate;border-spacing:8px;margin:14px -8px 4px;">
      <tr>
        <td style="background:#f8fafc;border:1px solid #e5e7eb;border-radius:8px;padding:10px;width:25%;">
          <div style="font-size:11px;color:#6b7280;">Entradas hoje</div>
          <div style="font-size:17px;font-weight:700;margin-top:2px;">${totals.stockEntriesUnits} un.</div>
        </td>
        <td style="background:#f8fafc;border:1px solid #e5e7eb;border-radius:8px;padding:10px;width:25%;">
          <div style="font-size:11px;color:#6b7280;">Saídas consignação</div>
          <div style="font-size:17px;font-weight:700;margin-top:2px;">${totals.deliveriesUnits} un. (${escapeHtml(formatMzn(totals.deliveriesValueMzn))})</div>
        </td>
        <td style="background:#f8fafc;border:1px solid #e5e7eb;border-radius:8px;padding:10px;width:25%;">
          <div style="font-size:11px;color:#6b7280;">Vendas hoje</div>
          <div style="font-size:17px;font-weight:700;margin-top:2px;">${totals.salesCount} (${escapeHtml(formatMzn(totals.salesTotalMzn))})</div>
        </td>
        <td style="background:#f8fafc;border:1px solid #e5e7eb;border-radius:8px;padding:10px;width:25%;">
          <div style="font-size:11px;color:#6b7280;">Recebido hoje</div>
          <div style="font-size:17px;font-weight:700;color:#059669;margin-top:2px;">${escapeHtml(formatMzn(totals.paymentsTotalMzn))}</div>
        </td>
      </tr>
    </table>

    <div style="background:#eff6ff;border:1px solid #bfdbfe;border-radius:8px;padding:10px 12px;font-size:12px;color:#1e3a8a;margin-top:8px;">
      <strong>Posição atual do stock:</strong> ${totals.currentAvailableUnits} un. disponíveis em loja · ${totals.currentResellerUnits} un. em poder de revendedores · <strong>Saldo a receber:</strong> ${escapeHtml(formatMzn(totals.currentReceivableMzn))}
    </div>

    ${tableShell(
      `1. Entradas de Stock (${summary.stockEntries.length})`,
      ["Hora", "Equipamento / IMEI", "Qtd", "Motivo", "Responsável"],
      renderRowsOrEmpty(entryRows, 5, "Sem entradas de stock registadas hoje."),
    )}

    ${tableShell(
      `2. Saídas para Revendedores (${summary.deliveries.length})`,
      ["Hora", "Guia", "Revendedor & Itens", "Qtd", "Valor Liq.", "Responsável"],
      renderRowsOrEmpty(deliveryRows, 6, "Sem saídas em consignação registadas hoje."),
    )}

    ${tableShell(
      `3. Vendas Registadas (${summary.sales.length})`,
      ["Hora", "Código", "Origem & Itens", "Total", "Pago no ato", "Responsável"],
      renderRowsOrEmpty(saleRows, 6, "Sem vendas registadas hoje."),
    )}

    ${tableShell(
      `4. Devoluções (${summary.returns.length})`,
      ["Hora", "Código", "Revendedor", "Equipamento", "Motivo / Estado", "Responsável"],
      renderRowsOrEmpty(returnRows, 6, "Sem devoluções registadas hoje."),
    )}

    ${tableShell(
      `5. Recebimentos / Pagamentos (${summary.payments.length})`,
      ["Hora", "Código", "Origem", "Método", "Valor", "Responsável"],
      renderRowsOrEmpty(paymentRows, 6, "Sem pagamentos registados hoje."),
    )}

    <p style="margin:24px 0 0;font-size:11px;color:#9ca3af;text-align:center;">
      Relatório gerado automaticamente por ${escapeHtml(summary.storeName)} · StockControl
    </p>
  </div>
</body>
</html>`;
}

export function buildDailyReportTelegramText(summary: DailyReportSummary): string {
  const { totals } = summary;
  return [
    `📊 <b>Resumo Diário — ${escapeHtml(summary.storeName)} (${escapeHtml(summary.displayDate)})</b>`,
    `• <b>Entradas de stock:</b> ${totals.stockEntriesUnits} un. (${summary.stockEntries.length} registo(s))`,
    `• <b>Saídas consignação:</b> ${totals.deliveriesCount} guia(s) · ${totals.deliveriesUnits} un. (${escapeHtml(formatMzn(totals.deliveriesValueMzn))})`,
    `• <b>Vendas do dia:</b> ${totals.salesCount} venda(s) (${escapeHtml(formatMzn(totals.salesTotalMzn))})`,
    `• <b>Devoluções:</b> ${totals.returnsCount} (${totals.returnsUnits} un.)`,
    `• <b>Pagamentos recebidos:</b> ${escapeHtml(formatMzn(totals.paymentsTotalMzn))}`,
    "",
    `📦 <b>Stock atual:</b> ${totals.currentAvailableUnits} un. em loja · ${totals.currentResellerUnits} un. com revendedores`,
    `💰 <b>Saldo total a receber:</b> ${escapeHtml(formatMzn(totals.currentReceivableMzn))}`,
  ].join("\n");
}
