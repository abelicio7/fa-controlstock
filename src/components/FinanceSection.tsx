import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  FileSpreadsheet,
  Loader2,
  MessageCircle,
  Plus,
  Printer,
  Receipt,
  Truck,
  WalletCards,
} from "lucide-react";
import { toast } from "sonner";
import {
  clearUploadedPhotos,
  MultiPhotoPicker,
  removeUploadedPhoto,
  uploadPhotoBatch,
  type UploadedPhoto,
} from "@/components/MultiPhotoPicker";
import { PhotoLinks } from "@/components/PhotoLinks";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatMzn } from "@/lib/catalog";
import { PAYMENT_METHOD_LABELS, type PaymentMethod } from "@/lib/finance";
import {
  buildResellerBalanceMessage,
  buildWhatsAppUrl,
  escapeHtml,
  openPrintableHtmlDocument,
} from "@/lib/integrations";
import {
  getResellerStatementDetailFn,
  listFinanceOverviewFn,
  recordPaymentFn,
} from "@/server/finance.functions";
import { getStoreSettingsFn } from "@/server/operations.functions";

export function FinanceSection() {
  const queryClient = useQueryClient();

  const [showPaymentForm, setShowPaymentForm] = useState(false);
  const [resellerId, setResellerId] = useState("");
  const [amountMzn, setAmountMzn] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("mpesa");
  const [proofPhotos, setProofPhotos] = useState<UploadedPhoto[]>([]);
  const [uploadingProof, setUploadingProof] = useState(false);
  const [notes, setNotes] = useState("");
  const [selectedStatementResellerId, setSelectedStatementResellerId] = useState<string | null>(
    null,
  );

  const financeQuery = useQuery({
    queryKey: ["finance-overview"],
    queryFn: () => listFinanceOverviewFn(),
  });

  const settingsQuery = useQuery({
    queryKey: ["store-settings"],
    queryFn: () => getStoreSettingsFn(),
  });

  const statementDetailQuery = useQuery({
    queryKey: ["reseller-statement", selectedStatementResellerId],
    queryFn: () =>
      getResellerStatementDetailFn({
        data: { resellerId: selectedStatementResellerId ?? "" },
      }),
    enabled: Boolean(selectedStatementResellerId),
  });

  const paymentMutation = useMutation({
    mutationFn: () =>
      recordPaymentFn({
        data: {
          resellerId: resellerId || null,
          amountMzn: Number(amountMzn || 0),
          method,
          reference: null,
          proofPhotoPaths: method === "cash" ? [] : proofPhotos.map((p) => p.path),
          notes,
        },
      }),
    onSuccess: async () => {
      toast.success("Pagamento registado com sucesso.");
      setShowPaymentForm(false);
      setAmountMzn("");
      clearUploadedPhotos(proofPhotos, setProofPhotos);
      setNotes("");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["finance-overview"] }),
        queryClient.invalidateQueries({ queryKey: ["reseller-statement"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard-summary"] }),
        queryClient.invalidateQueries({ queryKey: ["sales"] }),
      ]);
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Erro ao registar pagamento.");
    },
  });

  const data = financeQuery.data;
  const statements = data?.resellerStatements ?? [];
  const payments = data?.payments ?? [];
  const totals = data?.totals ?? {
    totalReceivedMzn: 0,
    totalLiquidationDueMzn: 0,
    balanceReceivableMzn: 0,
    openConsignmentValueMzn: 0,
  };

  const handlePaymentSubmit = (e: FormEvent) => {
    e.preventDefault();
    paymentMutation.mutate();
  };

  const openPaymentForReseller = (id: string, balance: number) => {
    setResellerId(id);
    setAmountMzn(balance > 0 ? String(balance) : "");
    setShowPaymentForm(true);
  };

  return (
    <div className="space-y-6">
      <div className="sc-page-heading">
        <div>
          <div className="sc-eyebrow">FINANCEIRO</div>
          <h1 className="sc-page-title">Finanças e extratos</h1>
          <p className="sc-page-description">
            Consulte recebimentos, dívidas em aberto e extratos individuais de cada revendedor.
          </p>
        </div>
        <Button onClick={() => setShowPaymentForm((prev) => !prev)} size="sm" type="button">
          <Plus className="h-4 w-4" />
          <span>{showPaymentForm ? "Fechar formulário" : "Registar pagamento"}</span>
        </Button>
      </div>

      <section className="sc-metrics-grid" aria-label="Resumo financeiro">
        <article className="sc-card sc-metric-card">
          <div className="sc-metric-top">
            <div className="sc-metric-label">Total recebido</div>
            <div className="sc-metric-icon sc-tone-green">
              <WalletCards aria-hidden="true" size={15} />
            </div>
          </div>
          <div className="sc-metric-value">{formatMzn(totals.totalReceivedMzn)}</div>
          <div className="sc-metric-note">Pagamentos confirmados</div>
        </article>
        <article className="sc-card sc-metric-card">
          <div className="sc-metric-top">
            <div className="sc-metric-label">Saldo a receber</div>
            <div className="sc-metric-icon sc-tone-red">
              <AlertCircle aria-hidden="true" size={15} />
            </div>
          </div>
          <div className="sc-metric-value">{formatMzn(totals.balanceReceivableMzn)}</div>
          <div className="sc-metric-note">Vendas já apuradas e por liquidar</div>
        </article>
        <article className="sc-card sc-metric-card">
          <div className="sc-metric-top">
            <div className="sc-metric-label">Liquidação total apurada</div>
            <div className="sc-metric-icon sc-tone-blue">
              <Receipt aria-hidden="true" size={15} />
            </div>
          </div>
          <div className="sc-metric-value">{formatMzn(totals.totalLiquidationDueMzn)}</div>
          <div className="sc-metric-note">Total de vendas registadas</div>
        </article>
        <article className="sc-card sc-metric-card">
          <div className="sc-metric-top">
            <div className="sc-metric-label">Stock em consignação</div>
            <div className="sc-metric-icon sc-tone-amber">
              <Truck aria-hidden="true" size={15} />
            </div>
          </div>
          <div className="sc-metric-value">{formatMzn(totals.openConsignmentValueMzn)}</div>
          <div className="sc-metric-note">Ainda por vender ou devolver</div>
        </article>
      </section>

      {showPaymentForm && (
        <section className="sc-card sc-panel">
          <div className="sc-panel-header">
            <div>
              <h2 className="sc-panel-title">Registar pagamento de revendedor</h2>
              <p className="sc-panel-description">
                Abate imediatamente no saldo devedor do revendedor selecionado.
              </p>
            </div>
          </div>
          <form className="mt-4 grid gap-4 sm:grid-cols-2" onSubmit={handlePaymentSubmit}>
            <div className="space-y-1.5">
              <Label htmlFor="pay-reseller">Revendedor</Label>
              <select
                className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
                id="pay-reseller"
                onChange={(e) => setResellerId(e.target.value)}
                required
                value={resellerId}
              >
                <option value="">Selecione o revendedor...</option>
                {statements.map((st) => (
                  <option key={st.resellerId} value={st.resellerId}>
                    {st.resellerName} · Saldo: {formatMzn(st.balanceReceivableMzn)}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pay-amount">Valor recebido (MT)</Label>
              <Input
                id="pay-amount"
                min="0.01"
                onChange={(e) => setAmountMzn(e.target.value)}
                placeholder="Ex.: 25000"
                required
                step="0.01"
                type="number"
                value={amountMzn}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pay-method">Método de pagamento</Label>
              <select
                className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
                id="pay-method"
                onChange={(e) => {
                  const next = e.target.value as PaymentMethod;
                  setMethod(next);
                  if (next === "cash") {
                    clearUploadedPhotos(proofPhotos, setProofPhotos);
                  }
                }}
                value={method}
              >
                {(Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[]).map((m) => (
                  <option key={m} value={m}>
                    {PAYMENT_METHOD_LABELS[m]}
                  </option>
                ))}
              </select>
            </div>
            {method !== "cash" && (
              <div className="sm:col-span-2">
                <MultiPhotoPicker
                  description={`Envie uma ou mais fotos do comprovativo (${PAYMENT_METHOD_LABELS[method]}) sem precisar digitar IDs de transação.`}
                  onFilesPicked={(files) =>
                    void uploadPhotoBatch({
                      fileList: files,
                      folder: "payments",
                      existingCount: proofPhotos.length,
                      appendPhotos: (items) => setProofPhotos((prev) => [...prev, ...items]),
                      setUploading: setUploadingProof,
                      successLabel: "confirmação de pagamento",
                    })
                  }
                  onRemovePhoto={(path) => removeUploadedPhoto(path, setProofPhotos)}
                  photos={proofPhotos}
                  title="Comprovativo de pagamento (fotos)"
                  uploading={uploadingProof}
                />
              </div>
            )}
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="pay-notes">Notas (opcional)</Label>
              <Input
                id="pay-notes"
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Observações sobre o acerto de contas"
                value={notes}
              />
            </div>
            <div className="flex justify-end gap-2 sm:col-span-2">
              <Button
                onClick={() => {
                  clearUploadedPhotos(proofPhotos, setProofPhotos);
                  setShowPaymentForm(false);
                }}
                type="button"
                variant="outline"
              >
                Cancelar
              </Button>
              <Button disabled={paymentMutation.isPending || uploadingProof} type="submit">
                {paymentMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>Confirmar pagamento</span>
              </Button>
            </div>
          </form>
        </section>
      )}

      {selectedStatementResellerId && (
        <section className="sc-card sc-panel space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="sc-panel-title">
                Extrato: {statementDetailQuery.data?.summary.resellerName ?? "A carregar..."}
              </h2>
              <p className="sc-panel-description">
                Histórico cronológico de entregas, vendas, devoluções e pagamentos.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {statementDetailQuery.data && (
                <Button
                  onClick={() => {
                    const detail = statementDetailQuery.data;
                    if (!detail) return;
                    const rowsHtml = detail.entries
                      .map(
                        (entry) =>
                          `<tr>
                            <td>${escapeHtml(new Date(entry.date).toLocaleString("pt-MZ"))}</td>
                            <td>${escapeHtml(entry.code)}</td>
                            <td>${escapeHtml(entry.description)}</td>
                            <td>${entry.amountMzn !== null ? escapeHtml(`${entry.kind === "payment" ? "-" : "+"}${formatMzn(entry.amountMzn)}`) : "—"}</td>
                          </tr>`,
                      )
                      .join("");
                    openPrintableHtmlDocument(
                      `Extrato ${detail.summary.resellerName}`,
                      `<h1>Extrato de Conta — ${escapeHtml(detail.summary.resellerName)}</h1>
                      <div class="meta">
                        <strong>Loja:</strong> ${escapeHtml(settingsQuery.data?.storeName ?? "StockControl")} ·
                        <strong>Telefone:</strong> ${escapeHtml(detail.summary.phone)}<br/>
                        <strong>Em custódia:</strong> ${detail.summary.openConsignmentUnits} un. (${escapeHtml(formatMzn(detail.summary.openConsignmentValueMzn))}) ·
                        <strong>Saldo em dívida:</strong> ${escapeHtml(formatMzn(detail.summary.balanceReceivableMzn))}
                      </div>
                      <table>
                        <thead><tr><th>Data</th><th>Referência</th><th>Descrição</th><th>Valor</th></tr></thead>
                        <tbody>${rowsHtml}</tbody>
                      </table>`,
                    );
                  }}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>Imprimir extrato</span>
                </Button>
              )}
              <Button
                onClick={() => setSelectedStatementResellerId(null)}
                size="sm"
                type="button"
                variant="outline"
              >
                Fechar extrato
              </Button>
            </div>
          </div>

          {statementDetailQuery.isLoading ? (
            <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>A gerar extrato...</span>
            </div>
          ) : statementDetailQuery.data ? (
            <>
              <div className="grid gap-3 rounded-lg border border-border bg-muted/30 p-3 text-xs sm:grid-cols-4">
                <div>
                  <span className="text-muted-foreground">Em custódia:</span>{" "}
                  <strong className="text-foreground">
                    {statementDetailQuery.data.summary.openConsignmentUnits} un. (
                    {formatMzn(statementDetailQuery.data.summary.openConsignmentValueMzn)})
                  </strong>
                </div>
                <div>
                  <span className="text-muted-foreground">Liquidação apurada:</span>{" "}
                  <strong className="text-foreground">
                    {formatMzn(statementDetailQuery.data.summary.totalLiquidationDueMzn)}
                  </strong>
                </div>
                <div>
                  <span className="text-muted-foreground">Total pago:</span>{" "}
                  <strong className="text-foreground">
                    {formatMzn(statementDetailQuery.data.summary.totalPaidMzn)}
                  </strong>
                </div>
                <div>
                  <span className="text-muted-foreground">Saldo em dívida:</span>{" "}
                  <strong className="text-destructive">
                    {formatMzn(statementDetailQuery.data.summary.balanceReceivableMzn)}
                  </strong>
                </div>
              </div>

              {statementDetailQuery.data.entries.length === 0 ? (
                <p className="py-6 text-center text-xs text-muted-foreground">
                  Sem movimentos financeiros ou entregas para este revendedor.
                </p>
              ) : (
                <div className="divide-y divide-border">
                  {statementDetailQuery.data.entries.map((entry) => (
                    <div
                      className="flex flex-col gap-1 py-2.5 text-xs sm:flex-row sm:items-center sm:justify-between"
                      key={entry.id}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          variant={
                            entry.kind === "payment"
                              ? "outline"
                              : entry.kind === "sale"
                                ? "default"
                                : "secondary"
                          }
                        >
                          {entry.code}
                        </Badge>
                        <span className="text-foreground">{entry.description}</span>
                      </div>
                      <div className="flex items-center gap-4 text-[11px] text-muted-foreground">
                        {entry.amountMzn !== null && (
                          <strong className="text-xs text-foreground">
                            {entry.kind === "payment" ? "−" : "+"}
                            {formatMzn(entry.amountMzn)}
                          </strong>
                        )}
                        <span>{new Date(entry.date).toLocaleString("pt-MZ")}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : null}
        </section>
      )}

      <section className="sc-card sc-panel space-y-4">
        <div className="sc-panel-header">
          <div>
            <h2 className="sc-panel-title">Conta corrente dos revendedores</h2>
            <p className="sc-panel-description">
              Acompanhe quem tem dívida vencida ou stock em aberto para cobrar atempadamente.
            </p>
          </div>
          <FileSpreadsheet aria-hidden="true" className="text-muted-foreground" size={17} />
        </div>

        {financeQuery.isLoading ? (
          <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>A carregar contas correntes...</span>
          </div>
        ) : statements.length === 0 ? (
          <div className="py-8 text-center text-sm text-muted-foreground">
            Ainda sem revendedores registados.
          </div>
        ) : (
          <div className="divide-y divide-border">
            {statements.map((st) => (
              <div
                className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                key={st.resellerId}
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-foreground">
                      {st.resellerName}
                    </span>
                    {st.businessName && <Badge variant="secondary">{st.businessName}</Badge>}
                    {st.balanceReceivableMzn > 0 && (
                      <Badge variant="destructive">
                        Dívida: {formatMzn(st.balanceReceivableMzn)}
                      </Badge>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                    <span>{st.phone}</span>
                    <span>
                      Em custódia: {st.openConsignmentUnits} un. (
                      {formatMzn(st.openConsignmentValueMzn)})
                    </span>
                    <span>Vendas apuradas: {formatMzn(st.totalLiquidationDueMzn)}</span>
                    <span>Pago: {formatMzn(st.totalPaidMzn)}</span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {(() => {
                    if (st.balanceReceivableMzn <= 0 && st.openConsignmentUnits <= 0) return null;
                    const waUrl = buildWhatsAppUrl(
                      st.phone,
                      buildResellerBalanceMessage({
                        storeName: settingsQuery.data?.storeName ?? "StockControl",
                        resellerName: st.resellerName,
                        openUnits: st.openConsignmentUnits,
                        openConsignmentValueMzn: st.openConsignmentValueMzn,
                        balanceReceivableMzn: st.balanceReceivableMzn,
                      }),
                    );
                    return waUrl ? (
                      <a
                        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-input bg-background px-3 text-xs font-medium shadow-sm transition-colors hover:bg-accent"
                        href={waUrl}
                        rel="noreferrer"
                        target="_blank"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                        <span>Cobrar</span>
                      </a>
                    ) : null;
                  })()}
                  <Button
                    onClick={() => setSelectedStatementResellerId(st.resellerId)}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    Ver extrato
                  </Button>
                  <Button
                    onClick={() => openPaymentForReseller(st.resellerId, st.balanceReceivableMzn)}
                    size="sm"
                    type="button"
                    variant="secondary"
                  >
                    Receber pagamento
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="sc-card sc-panel space-y-4">
        <div className="sc-panel-header">
          <div>
            <h2 className="sc-panel-title">Histórico de recebimentos</h2>
            <p className="sc-panel-description">Todos os pagamentos registados na loja.</p>
          </div>
        </div>

        {payments.length === 0 ? (
          <div className="py-8 text-center text-sm text-muted-foreground">
            Nenhum pagamento registado ainda.
          </div>
        ) : (
          <div className="divide-y divide-border">
            {payments.map((pay) => (
              <div
                className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
                key={pay.id}
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold text-foreground">
                      {pay.paymentCode}
                    </span>
                    <Badge variant="outline">{PAYMENT_METHOD_LABELS[pay.method]}</Badge>
                    <span className="text-xs font-medium text-foreground">
                      {pay.resellerName ?? "Venda direta em loja"}
                    </span>
                    {pay.saleCode && <Badge variant="secondary">{pay.saleCode}</Badge>}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {pay.reference ? `Ref.: ${pay.reference} · ` : ""}
                    {pay.receivedByName ? `Recebido por ${pay.receivedByName} · ` : ""}
                    {new Date(pay.paidAt).toLocaleString("pt-MZ")}
                  </div>
                  <PhotoLinks
                    fallbackUrl={null}
                    multiPrefix="Comprovativo"
                    singleLabel="Ver comprovativo"
                    urls={pay.proofPhotoUrls}
                  />
                </div>
                <span className="text-sm font-bold text-foreground">
                  {formatMzn(pay.amountMzn)}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
