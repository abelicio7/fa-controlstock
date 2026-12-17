import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Camera,
  CheckCircle2,
  CircleHelp,
  Loader2,
  Plus,
  RotateCcw,
  ShieldAlert,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  RETURN_INSPECTION_LABELS,
  type ConsignmentReturnRecord,
  type ReturnInspectionStatus,
} from "@/lib/finance";
import {
  inspectConsignmentReturnFn,
  listReturnsFn,
  recordConsignmentReturnFn,
} from "@/server/finance.functions";
import { listSaleOptionsFn } from "@/server/sales.functions";

function inspectionBadgeVariant(
  status: ReturnInspectionStatus,
): "default" | "secondary" | "destructive" | "outline" {
  switch (status) {
    case "pending_inspection":
      return "secondary";
    case "approved_available":
      return "outline";
    case "marked_damaged":
    case "marked_lost":
      return "destructive";
  }
}

export function ReturnsSection() {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<"all" | ReturnInspectionStatus>("all");

  // Record return form state
  const [showReturnForm, setShowReturnForm] = useState(false);
  const [resellerId, setResellerId] = useState("");
  const [deliveryItemId, setDeliveryItemId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [reason, setReason] = useState("");
  const [notes, setNotes] = useState("");

  // Inspection action state
  const [inspectingReturn, setInspectingReturn] = useState<ConsignmentReturnRecord | null>(null);
  const [decision, setDecision] = useState<
    "approved_available" | "marked_damaged" | "marked_lost"
  >("approved_available");
  const [inspectionNotes, setInspectionNotes] = useState("");

  const optionsQuery = useQuery({
    queryKey: ["sale-options"],
    queryFn: () => listSaleOptionsFn(),
  });

  const returnsQuery = useQuery({
    queryKey: ["consignment-returns"],
    queryFn: () => listReturnsFn(),
  });

  const invalidateAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["consignment-returns"] }),
      queryClient.invalidateQueries({ queryKey: ["sale-options"] }),
      queryClient.invalidateQueries({ queryKey: ["deliveries"] }),
      queryClient.invalidateQueries({ queryKey: ["resellers"] }),
      queryClient.invalidateQueries({ queryKey: ["inventory-data"] }),
      queryClient.invalidateQueries({ queryKey: ["catalog-products"] }),
      queryClient.invalidateQueries({ queryKey: ["finance-overview"] }),
      queryClient.invalidateQueries({ queryKey: ["dashboard-summary"] }),
    ]);
  };

  const recordMutation = useMutation({
    mutationFn: () =>
      recordConsignmentReturnFn({
        data: {
          deliveryItemId,
          quantity: Number(quantity || 1),
          reason,
          notes,
        },
      }),
    onSuccess: async (res) => {
      toast.success(`Devolução ${res.returnCode} registada para inspecção.`);
      setShowReturnForm(false);
      setDeliveryItemId("");
      setQuantity("1");
      setReason("");
      setNotes("");
      await invalidateAll();
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Erro ao registar devolução.");
    },
  });

  const inspectMutation = useMutation({
    mutationFn: () => {
      if (!inspectingReturn) throw new Error("Devolução não selecionada.");
      return inspectConsignmentReturnFn({
        data: {
          returnId: inspectingReturn.id,
          decision,
          inspectionNotes,
        },
      });
    },
    onSuccess: async () => {
      toast.success("Inspecção concluída e inventário atualizado.");
      setInspectingReturn(null);
      setInspectionNotes("");
      await invalidateAll();
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Erro ao concluir inspecção.");
    },
  });

  const options = optionsQuery.data;
  const openItemsForReseller = useMemo(() => {
    if (!options || !resellerId) return [];
    return options.openConsignmentItems.filter((i) => i.resellerId === resellerId);
  }, [options, resellerId]);

  const selectedOpenItem = useMemo(
    () => openItemsForReseller.find((i) => i.deliveryItemId === deliveryItemId) ?? null,
    [openItemsForReseller, deliveryItemId],
  );

  const returns = returnsQuery.data ?? [];
  const filteredReturns = useMemo(() => {
    if (statusFilter === "all") return returns;
    return returns.filter((r) => r.inspectionStatus === statusFilter);
  }, [returns, statusFilter]);

  const pendingCount = returns.filter((r) => r.inspectionStatus === "pending_inspection").length;
  const approvedCount = returns.filter((r) => r.inspectionStatus === "approved_available").length;
  const damagedLostCount = returns.filter(
    (r) => r.inspectionStatus === "marked_damaged" || r.inspectionStatus === "marked_lost",
  ).length;

  const handleRecordSubmit = (e: FormEvent) => {
    e.preventDefault();
    recordMutation.mutate();
  };

  const handleInspectSubmit = (e: FormEvent) => {
    e.preventDefault();
    inspectMutation.mutate();
  };

  return (
    <div className="space-y-6">
      <div className="sc-page-heading">
        <div>
          <div className="sc-eyebrow">OPERAÇÕES</div>
          <h1 className="sc-page-title">Devoluções e inspecção</h1>
          <p className="sc-page-description">
            Receba equipamentos devolvidos por revendedores e avalie o destino final no stock.
          </p>
        </div>
        <Button onClick={() => setShowReturnForm((prev) => !prev)} size="sm" type="button">
          <Plus className="h-4 w-4" />
          <span>{showReturnForm ? "Fechar formulário" : "Registar devolução"}</span>
        </Button>
      </div>

      <section className="sc-metrics-grid" aria-label="Resumo de devoluções">
        <article className="sc-card sc-metric-card">
          <div className="sc-metric-top">
            <div className="sc-metric-label">Total de devoluções</div>
            <div className="sc-metric-icon sc-tone-blue">
              <RotateCcw aria-hidden="true" size={15} />
            </div>
          </div>
          <div className="sc-metric-value">{returns.length}</div>
          <div className="sc-metric-note">Registos de retorno</div>
        </article>
        <article className="sc-card sc-metric-card">
          <div className="sc-metric-top">
            <div className="sc-metric-label">Aguardam inspecção</div>
            <div className="sc-metric-icon sc-tone-amber">
              <CircleHelp aria-hidden="true" size={15} />
            </div>
          </div>
          <div className="sc-metric-value">{pendingCount}</div>
          <div className="sc-metric-note">Pendentes de avaliação</div>
        </article>
        <article className="sc-card sc-metric-card">
          <div className="sc-metric-top">
            <div className="sc-metric-label">Aprovadas para loja</div>
            <div className="sc-metric-icon sc-tone-green">
              <CheckCircle2 aria-hidden="true" size={15} />
            </div>
          </div>
          <div className="sc-metric-value">{approvedCount}</div>
          <div className="sc-metric-note">Reintegradas no stock disponível</div>
        </article>
        <article className="sc-card sc-metric-card">
          <div className="sc-metric-top">
            <div className="sc-metric-label">Danificadas / Perdidas</div>
            <div className="sc-metric-icon sc-tone-red">
              <ShieldAlert aria-hidden="true" size={15} />
            </div>
          </div>
          <div className="sc-metric-value">{damagedLostCount}</div>
          <div className="sc-metric-note">Ocorrências na devolução</div>
        </article>
      </section>

      {showReturnForm && (
        <section className="sc-card sc-panel">
          <div className="sc-panel-header">
            <div>
              <h2 className="sc-panel-title">Registar devolução de consignação</h2>
              <p className="sc-panel-description">
                O equipamento entra em &ldquo;A aguardar inspecção&rdquo; até ser aprovado ou
                marcado como avariado.
              </p>
            </div>
          </div>
          <form className="mt-4 grid gap-4 sm:grid-cols-2" onSubmit={handleRecordSubmit}>
            <div className="space-y-1.5">
              <Label htmlFor="ret-reseller">Revendedor</Label>
              <select
                className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
                id="ret-reseller"
                onChange={(e) => {
                  setResellerId(e.target.value);
                  setDeliveryItemId("");
                  setQuantity("1");
                }}
                required
                value={resellerId}
              >
                <option value="">Selecione o revendedor...</option>
                {(options?.resellers ?? []).map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.businessName ? `${r.fullName} (${r.businessName})` : r.fullName}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ret-item">Item em consignação</Label>
              <select
                className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
                disabled={!resellerId}
                id="ret-item"
                onChange={(e) => {
                  setDeliveryItemId(e.target.value);
                  setQuantity("1");
                }}
                required
                value={deliveryItemId}
              >
                <option value="">
                  {resellerId
                    ? openItemsForReseller.length > 0
                      ? "Selecione o item devolvido..."
                      : "Sem itens em aberto com este revendedor"
                    : "Escolha primeiro o revendedor"}
                </option>
                {openItemsForReseller.map((i) => (
                  <option key={i.deliveryItemId} value={i.deliveryItemId}>
                    {i.deliveryCode} · {i.productName} ({i.variantName})
                    {i.unitCode ? ` · ${i.unitCode}` : ` · Qtd aberta: ${i.openQuantity}`}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ret-qty">Quantidade</Label>
              <Input
                disabled={!selectedOpenItem || Boolean(selectedOpenItem.unitId)}
                id="ret-qty"
                max={selectedOpenItem?.openQuantity ?? 1}
                min="1"
                onChange={(e) => setQuantity(e.target.value)}
                required
                type="number"
                value={quantity}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ret-reason">Motivo da devolução</Label>
              <Input
                id="ret-reason"
                onChange={(e) => setReason(e.target.value)}
                placeholder="Ex.: Não vendido no prazo / Defeito reportado"
                required
                value={reason}
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="ret-notes">Notas iniciais de estado (opcional)</Label>
              <Input
                id="ret-notes"
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Observações visuais no momento da receção"
                value={notes}
              />
            </div>
            <div className="flex justify-end gap-2 sm:col-span-2">
              <Button onClick={() => setShowReturnForm(false)} type="button" variant="outline">
                Cancelar
              </Button>
              <Button disabled={recordMutation.isPending} type="submit">
                {recordMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>Registar devolução</span>
              </Button>
            </div>
          </form>
        </section>
      )}

      {inspectingReturn && (
        <section className="sc-card sc-panel">
          <div className="sc-panel-header">
            <div>
              <h2 className="sc-panel-title">
                Inspecionar devolução {inspectingReturn.returnCode}
              </h2>
              <p className="sc-panel-description">
                {inspectingReturn.productName} · {inspectingReturn.variantName}
                {inspectingReturn.unitCode ? ` [${inspectingReturn.unitCode}]` : ""}
              </p>
            </div>
          </div>
          <form className="mt-4 grid gap-4 sm:grid-cols-3" onSubmit={handleInspectSubmit}>
            <div className="space-y-1.5">
              <Label htmlFor="insp-decision">Resultado da avaliação</Label>
              <select
                className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
                id="insp-decision"
                onChange={(e) =>
                  setDecision(
                    e.target.value as "approved_available" | "marked_damaged" | "marked_lost",
                  )
                }
                value={decision}
              >
                <option value="approved_available">Aprovar e voltar a Disponível</option>
                <option value="marked_damaged">Marcar como Danificada</option>
                <option value="marked_lost">Marcar como Perdida</option>
              </select>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="insp-notes">Parecer técnico / Notas (opcional)</Label>
              <Input
                id="insp-notes"
                onChange={(e) => setInspectionNotes(e.target.value)}
                placeholder="Ex.: Testado, 100% funcional / Ecrã riscado"
                value={inspectionNotes}
              />
            </div>
            <div className="flex justify-end gap-2 sm:col-span-3">
              <Button onClick={() => setInspectingReturn(null)} type="button" variant="outline">
                Cancelar
              </Button>
              <Button disabled={inspectMutation.isPending} type="submit">
                {inspectMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>Concluir inspecção</span>
              </Button>
            </div>
          </form>
        </section>
      )}

      <section className="sc-card sc-panel space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="sc-panel-title">Registo de devoluções</h2>
            <p className="sc-panel-description">
              Acompanhe o estado de avaliação e destino de cada item devolvido.
            </p>
          </div>
          <select
            className="flex h-9 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring sm:w-56"
            onChange={(e) => setStatusFilter(e.target.value as "all" | ReturnInspectionStatus)}
            value={statusFilter}
          >
            <option value="all">Todos os estados</option>
            {(Object.keys(RETURN_INSPECTION_LABELS) as ReturnInspectionStatus[]).map((st) => (
              <option key={st} value={st}>
                {RETURN_INSPECTION_LABELS[st]}
              </option>
            ))}
          </select>
        </div>

        {returnsQuery.isLoading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>A carregar devoluções...</span>
          </div>
        ) : filteredReturns.length === 0 ? (
          <div className="py-10 text-center text-sm text-muted-foreground">
            Sem devoluções registadas para o filtro selecionado.
          </div>
        ) : (
          <div className="divide-y divide-border">
            {filteredReturns.map((ret) => (
              <div
                className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                key={ret.id}
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold text-foreground">
                      {ret.returnCode}
                    </span>
                    <Badge variant={inspectionBadgeVariant(ret.inspectionStatus)}>
                      {RETURN_INSPECTION_LABELS[ret.inspectionStatus]}
                    </Badge>
                    <span className="text-xs font-medium text-foreground">
                      {ret.productName} · {ret.variantName}
                    </span>
                    {ret.unitCode && <Badge variant="outline">{ret.unitCode}</Badge>}
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                    <span>Revendedor: {ret.resellerName}</span>
                    <span>Guia: {ret.deliveryCode}</span>
                    <span>Qtd: {ret.quantity}</span>
                    <span>Motivo: {ret.reason}</span>
                  </div>
                  {ret.inspectionNotes && (
                    <p className="text-[11px] text-muted-foreground">
                      Notas: {ret.inspectionNotes}
                    </p>
                  )}
                  {ret.photoUrl && (
                    <a
                      className="inline-flex items-center gap-1 text-xs font-medium text-brand hover:underline"
                      href={ret.photoUrl}
                      rel="noreferrer"
                      target="_blank"
                    >
                      <Camera className="h-3.5 w-3.5" />
                      <span>Ver foto da devolução</span>
                    </a>
                  )}
                </div>

                {ret.inspectionStatus === "pending_inspection" ? (
                  <Button
                    onClick={() => {
                      setInspectingReturn(ret);
                      setDecision("approved_available");
                      setInspectionNotes(ret.inspectionNotes ?? "");
                    }}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    Inspecionar
                  </Button>
                ) : (
                  <span className="text-[11px] text-muted-foreground">
                    {ret.inspectedByName ? `Avaliado por ${ret.inspectedByName}` : "Concluída"}
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
