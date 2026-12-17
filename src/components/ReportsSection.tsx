import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  BarChart3,
  Download,
  Loader2,
  Mail,
  Percent,
  TrendingUp,
  Users,
  WalletCards,
} from "lucide-react";
import { toast } from "sonner";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth-context";
import { formatMzn } from "@/lib/catalog";
import { getReportsDataFn, sendDailyReportNowFn } from "@/server/operations.functions";

export function ReportsSection() {
  const { role } = useAuth();
  const [days, setDays] = useState<number>(30);

  const sendTodayMutation = useMutation({
    mutationFn: () => sendDailyReportNowFn({ data: {} }),
    onSuccess: (res) => {
      toast.success(`Relatório de ${res.displayDate} enviado para ${res.sentTo}!`);
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Erro ao enviar relatório diário.");
    },
  });

  const reportsQuery = useQuery({
    queryKey: ["reports-data", days],
    queryFn: () => getReportsDataFn({ data: { days } }),
  });

  const data = reportsQuery.data;

  const handleExportCsv = () => {
    if (!data) return;
    const rows = [
      ["Revendedor", "Unidades em custódia", "Valor em custódia (MT)", "Vendas apuradas (MT)", "Total pago (MT)", "Saldo a receber (MT)"],
      ...data.resellerPerformance.map((r) => [
        r.resellerName,
        String(r.openUnits),
        String(r.openValueMzn),
        String(r.soldLiquidationMzn),
        String(r.paidMzn),
        String(r.balanceReceivableMzn),
      ]),
    ];

    const csvContent = rows
      .map((cols) => cols.map((c) => `"${c.replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob(["\uFEFF" + csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `stockcontrol-relatorio-${days === 0 ? "completo" : `${days}d`}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="sc-page-heading">
        <div>
          <div className="sc-eyebrow">GESTÃO</div>
          <h1 className="sc-page-title">Relatórios</h1>
          <p className="sc-page-description">
            Analise o desempenho do inventário, das vendas, margens estimadas e cobranças.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            className="flex h-9 rounded-md border border-input bg-card px-3 py-1 text-xs font-medium shadow-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
            onChange={(e) => setDays(Number(e.target.value))}
            value={days}
          >
            <option value={7}>Últimos 7 dias</option>
            <option value={30}>Últimos 30 dias</option>
            <option value={90}>Últimos 90 dias</option>
            <option value={0}>Todo o histórico</option>
          </select>
          <Button
            disabled={!data}
            onClick={handleExportCsv}
            size="sm"
            type="button"
            variant="outline"
          >
            <Download className="h-4 w-4" />
            <span>Exportar CSV</span>
          </Button>
          {role === "admin" && (
            <Button
              disabled={sendTodayMutation.isPending}
              onClick={() => sendTodayMutation.mutate()}
              size="sm"
              type="button"
              variant="outline"
            >
              {sendTodayMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Mail className="h-4 w-4" />
              )}
              <span>Enviar relatório de hoje</span>
            </Button>
          )}
        </div>
      </div>

      {reportsQuery.isLoading ? (
        <div className="sc-card flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>A calcular relatórios...</span>
        </div>
      ) : reportsQuery.isError ? (
        <div className="sc-card py-10 text-center text-sm text-destructive">
          {reportsQuery.error instanceof Error
            ? reportsQuery.error.message
            : "Erro ao gerar relatórios."}
        </div>
      ) : data ? (
        <>
          <section className="sc-metrics-grid" aria-label="Indicadores do período">
            <article className="sc-card sc-metric-card">
              <div className="sc-metric-top">
                <div className="sc-metric-label">Liquidação apurada</div>
                <div className="sc-metric-icon sc-tone-blue">
                  <BarChart3 aria-hidden="true" size={15} />
                </div>
              </div>
              <div className="sc-metric-value">{formatMzn(data.kpis.totalLiquidationDueMzn)}</div>
              <div className="sc-metric-note">{data.kpis.unitsSold} unidades vendidas</div>
            </article>
            <article className="sc-card sc-metric-card">
              <div className="sc-metric-top">
                <div className="sc-metric-label">Margem bruta estimada</div>
                <div className="sc-metric-icon sc-tone-green">
                  <TrendingUp aria-hidden="true" size={15} />
                </div>
              </div>
              <div className="sc-metric-value">{formatMzn(data.kpis.estimatedGrossMarginMzn)}</div>
              <div className="sc-metric-note">
                Custo estimado: {formatMzn(data.kpis.estimatedCostMzn)}
              </div>
            </article>
            <article className="sc-card sc-metric-card">
              <div className="sc-metric-top">
                <div className="sc-metric-label">Recebimentos</div>
                <div className="sc-metric-icon sc-tone-amber">
                  <WalletCards aria-hidden="true" size={15} />
                </div>
              </div>
              <div className="sc-metric-value">
                {formatMzn(data.kpis.totalPaymentsReceivedMzn)}
              </div>
              <div className="sc-metric-note">
                Saldo em aberto: {formatMzn(data.kpis.outstandingBalanceMzn)}
              </div>
            </article>
            <article className="sc-card sc-metric-card">
              <div className="sc-metric-top">
                <div className="sc-metric-label">Taxa de cobrança</div>
                <div className="sc-metric-icon sc-tone-slate">
                  <Percent aria-hidden="true" size={15} />
                </div>
              </div>
              <div className="sc-metric-value">{data.kpis.collectionRatePercent}%</div>
              <div className="sc-metric-note">
                Stock atual (liq.): {formatMzn(data.kpis.inventoryLiquidationValueMzn)}
              </div>
            </article>
          </section>

          <section className="sc-card sc-panel">
            <div className="sc-panel-header">
              <div>
                <h2 className="sc-panel-title">Evolução diária: Vendas vs. Recebimentos</h2>
                <p className="sc-panel-description">
                  Comparação entre o valor de liquidação vendido e o dinheiro efetivamente recebido
                </p>
              </div>
            </div>
            {data.dailySeries.length === 0 ? (
              <div className="py-10 text-center text-xs text-muted-foreground">
                Sem movimentos financeiros registados no período selecionado.
              </div>
            ) : (
              <div className="mt-4 h-64 w-full">
                <ResponsiveContainer height="100%" width="100%">
                  <BarChart data={data.dailySeries}>
                    <XAxis dataKey="label" fontSize={11} tickLine={false} axisLine={false} />
                    <YAxis fontSize={11} tickLine={false} axisLine={false} width={56} />
                    <Tooltip
                      formatter={(value, name) => [
                        formatMzn(Number(value ?? 0)),
                        name === "salesMzn" ? "Vendas (Liquidação)" : "Recebido",
                      ]}
                    />
                    <Bar dataKey="salesMzn" fill="var(--chart-1)" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="receivedMzn" fill="var(--chart-2)" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            <section className="sc-card sc-panel space-y-3">
              <div className="sc-panel-header">
                <div>
                  <h2 className="sc-panel-title">Produtos mais vendidos</h2>
                  <p className="sc-panel-description">Por receita de liquidação no período</p>
                </div>
              </div>
              {data.topProducts.length === 0 ? (
                <p className="py-8 text-center text-xs text-muted-foreground">
                  Ainda sem vendas no período.
                </p>
              ) : (
                <div className="divide-y divide-border">
                  {data.topProducts.map((item) => (
                    <div
                      className="flex items-center justify-between gap-3 py-2.5 text-xs"
                      key={item.variantId}
                    >
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-foreground">
                          {item.productName} · {item.variantName}
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          SKU: {item.sku} · {item.unitsSold} un. vendidas
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="font-bold text-foreground">
                          {formatMzn(item.liquidationRevenueMzn)}
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          Margem: {formatMzn(item.estimatedMarginMzn)}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="sc-card sc-panel space-y-3">
              <div className="sc-panel-header">
                <div>
                  <h2 className="sc-panel-title">Desempenho por revendedor</h2>
                  <p className="sc-panel-description">
                    Ordenado pelo maior saldo devedor a cobrar
                  </p>
                </div>
                <Users aria-hidden="true" className="text-muted-foreground" size={16} />
              </div>
              {data.resellerPerformance.length === 0 ? (
                <p className="py-8 text-center text-xs text-muted-foreground">
                  Sem revendedores registados.
                </p>
              ) : (
                <div className="divide-y divide-border">
                  {data.resellerPerformance.map((res) => (
                    <div
                      className="flex items-center justify-between gap-3 py-2.5 text-xs"
                      key={res.resellerId}
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate font-semibold text-foreground">
                            {res.resellerName}
                          </span>
                          {res.balanceReceivableMzn > 0 && (
                            <Badge variant="destructive">
                              Dívida: {formatMzn(res.balanceReceivableMzn)}
                            </Badge>
                          )}
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          Em custódia: {res.openUnits} un. ({formatMzn(res.openValueMzn)}) ·
                          Vendas: {formatMzn(res.soldLiquidationMzn)}
                        </div>
                      </div>
                      <div className="shrink-0 text-right font-semibold text-foreground">
                        Pago: {formatMzn(res.paidMzn)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </>
      ) : null}
    </div>
  );
}
