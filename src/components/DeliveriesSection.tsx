import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Boxes,
  ExternalLink,
  FileText,
  Loader2,
  MessageCircle,
  Paperclip,
  Plus,
  Printer,
  Search,
  Trash2,
  Truck,
  Upload,
  WalletCards,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { formatMzn } from "@/lib/catalog";
import {
  DELIVERY_ITEM_STATUS_LABELS,
  DELIVERY_STATUS_LABELS,
  type DeliveryRecord,
  type DeliveryStatus,
} from "@/lib/consignment";
import {
  addDaysIsoDate,
  buildDeliveryReceiptMessage,
  buildWhatsAppUrl,
  escapeHtml,
  openPrintableHtmlDocument,
} from "@/lib/integrations";
import {
  cancelDeliveryFn,
  createDeliveryFn,
  deleteDeliveryAttachmentFn,
  listConsignmentOptionsFn,
  listDeliveriesFn,
  registerDeliveryAttachmentFn,
} from "@/server/deliveries.functions";
import { getStoreSettingsFn } from "@/server/operations.functions";

type DraftDeliveryItem = {
  key: string;
  variantId: string;
  unitId: string | null;
  label: string;
  quantity: number;
  agreedLiquidationPriceMzn: number;
  maxQuantity: number;
  isUnit: boolean;
};

function deliveryBadgeVariant(
  status: DeliveryStatus,
): "default" | "secondary" | "destructive" | "outline" {
  switch (status) {
    case "active":
      return "secondary";
    case "partially_settled":
      return "outline";
    case "settled":
      return "default";
    case "cancelled":
      return "destructive";
  }
}

export function DeliveriesSection({
  preselectedResellerId,
  onClearPreselectedReseller,
}: {
  preselectedResellerId?: string | null;
  onClearPreselectedReseller?: () => void;
}) {
  const queryClient = useQueryClient();

  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | DeliveryStatus>("all");

  // New delivery builder state
  const [showCreateForm, setShowCreateForm] = useState(Boolean(preselectedResellerId));
  const [resellerId, setResellerId] = useState(preselectedResellerId ?? "");
  const [expectedReturnAt, setExpectedReturnAt] = useState("");
  const [notes, setNotes] = useState("");
  const [selectedVariantId, setSelectedVariantId] = useState("");
  const [selectedUnitId, setSelectedUnitId] = useState("");
  const [draftQty, setDraftQty] = useState("1");
  const [draftPrice, setDraftPrice] = useState("0");
  const [draftItems, setDraftItems] = useState<DraftDeliveryItem[]>([]);

  // Cancel modal/inline state
  const [cancellingDelivery, setCancellingDelivery] = useState<DeliveryRecord | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [uploadingDeliveryId, setUploadingDeliveryId] = useState<string | null>(null);

  useEffect(() => {
    if (preselectedResellerId) {
      setResellerId(preselectedResellerId);
      setShowCreateForm(true);
      onClearPreselectedReseller?.();
    }
  }, [preselectedResellerId, onClearPreselectedReseller]);

  const optionsQuery = useQuery({
    queryKey: ["consignment-options"],
    queryFn: () => listConsignmentOptionsFn(),
  });

  const deliveriesQuery = useQuery({
    queryKey: ["deliveries"],
    queryFn: () => listDeliveriesFn(),
  });

  const settingsQuery = useQuery({
    queryKey: ["store-settings"],
    queryFn: () => getStoreSettingsFn(),
  });

  useEffect(() => {
    if (showCreateForm && !expectedReturnAt && settingsQuery.data) {
      setExpectedReturnAt(addDaysIsoDate(settingsQuery.data.defaultConsignmentDays));
    }
  }, [showCreateForm, expectedReturnAt, settingsQuery.data]);

  const invalidateAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["deliveries"] }),
      queryClient.invalidateQueries({ queryKey: ["consignment-options"] }),
      queryClient.invalidateQueries({ queryKey: ["resellers"] }),
      queryClient.invalidateQueries({ queryKey: ["inventory-data"] }),
      queryClient.invalidateQueries({ queryKey: ["catalog-products"] }),
      queryClient.invalidateQueries({ queryKey: ["dashboard-summary"] }),
    ]);
  };

  const createMutation = useMutation({
    mutationFn: () =>
      createDeliveryFn({
        data: {
          resellerId,
          expectedReturnAt: expectedReturnAt || null,
          notes: notes || null,
          items: draftItems.map((item) => ({
            variantId: item.variantId,
            unitId: item.unitId,
            quantity: item.quantity,
            agreedLiquidationPriceMzn: item.agreedLiquidationPriceMzn,
          })),
        },
      }),
    onSuccess: async (res) => {
      toast.success(`Entrega ${res.deliveryCode} registada em consignação.`);
      setShowCreateForm(false);
      setResellerId("");
      setExpectedReturnAt("");
      setNotes("");
      setDraftItems([]);
      await invalidateAll();
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Erro ao criar entrega.");
    },
  });

  const cancelMutation = useMutation({
    mutationFn: () => {
      if (!cancellingDelivery) throw new Error("Entrega não selecionada.");
      return cancelDeliveryFn({
        data: {
          deliveryId: cancellingDelivery.id,
          reason: cancelReason,
        },
      });
    },
    onSuccess: async () => {
      toast.success("Entrega cancelada e stock devolvido à loja.");
      setCancellingDelivery(null);
      setCancelReason("");
      await invalidateAll();
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Erro ao cancelar entrega.");
    },
  });

  const deleteAttachmentMutation = useMutation({
    mutationFn: (attachmentId: string) => deleteDeliveryAttachmentFn({ data: { attachmentId } }),
    onSuccess: async () => {
      toast.success("Anexo removido.");
      await queryClient.invalidateQueries({ queryKey: ["deliveries"] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Erro ao remover anexo.");
    },
  });

  const options = optionsQuery.data;
  const selectedVariant = useMemo(
    () => options?.variants.find((v) => v.id === selectedVariantId) ?? null,
    [options, selectedVariantId],
  );

  const selectedReseller = useMemo(
    () => options?.resellers.find((r) => r.id === resellerId) ?? null,
    [options, resellerId],
  );

  const alreadyPickedUnitIds = useMemo(
    () => new Set(draftItems.map((i) => i.unitId).filter((id): id is string => Boolean(id))),
    [draftItems],
  );

  const remainingQtyForSelectedVariant = useMemo(() => {
    if (!selectedVariant) return 0;
    const used = draftItems
      .filter((i) => i.variantId === selectedVariant.id)
      .reduce((sum, i) => sum + i.quantity, 0);
    return Math.max(0, selectedVariant.stockAvailable - used);
  }, [selectedVariant, draftItems]);

  const availableUnitsForVariant = useMemo(() => {
    if (!options || !selectedVariant || selectedVariant.trackingType !== "unit") return [];
    return options.availableUnits.filter(
      (u) => u.variantId === selectedVariant.id && !alreadyPickedUnitIds.has(u.id),
    );
  }, [options, selectedVariant, alreadyPickedUnitIds]);

  const handleSelectVariant = (variantId: string) => {
    setSelectedVariantId(variantId);
    setSelectedUnitId("");
    setDraftQty("1");
    const variant = options?.variants.find((v) => v.id === variantId);
    setDraftPrice(variant ? String(variant.liquidationPriceMzn) : "0");
  };

  const handleAddDraftItem = () => {
    if (!selectedVariant) {
      toast.error("Selecione um produto / variante disponível.");
      return;
    }

    const price = Number(draftPrice || 0);
    if (Number.isNaN(price) || price < 0) {
      toast.error("Preço de liquidação inválido.");
      return;
    }

    if (selectedVariant.trackingType === "unit") {
      const unit = availableUnitsForVariant.find((u) => u.id === selectedUnitId);
      if (!unit) {
        toast.error("Selecione a unidade (IMEI / Série) a entregar.");
        return;
      }

      const idPart = unit.imei ? `IMEI ${unit.imei}` : unit.serialNumber ? `SN ${unit.serialNumber}` : unit.unitCode;
      setDraftItems((prev) => [
        ...prev,
        {
          key: `${selectedVariant.id}-${unit.id}`,
          variantId: selectedVariant.id,
          unitId: unit.id,
          label: `${selectedVariant.productName} · ${selectedVariant.variantName} [${unit.unitCode} / ${idPart}]`,
          quantity: 1,
          agreedLiquidationPriceMzn: price,
          maxQuantity: 1,
          isUnit: true,
        },
      ]);
      setSelectedUnitId("");
      return;
    }

    const qty = Number(draftQty || 0);
    if (!Number.isInteger(qty) || qty <= 0) {
      toast.error("Indique uma quantidade válida.");
      return;
    }
    if (qty > remainingQtyForSelectedVariant) {
      toast.error(`Stock disponível insuficiente (restam ${remainingQtyForSelectedVariant}).`);
      return;
    }

    setDraftItems((prev) => [
      ...prev,
      {
        key: `${selectedVariant.id}-${Date.now()}`,
        variantId: selectedVariant.id,
        unitId: null,
        label: `${selectedVariant.productName} · ${selectedVariant.variantName} (${selectedVariant.sku})`,
        quantity: qty,
        agreedLiquidationPriceMzn: price,
        maxQuantity: remainingQtyForSelectedVariant,
        isUnit: false,
      },
    ]);
    setDraftQty("1");
  };

  const draftTotalUnits = draftItems.reduce((sum, i) => sum + i.quantity, 0);
  const draftTotalValue = draftItems.reduce(
    (sum, i) => sum + i.quantity * i.agreedLiquidationPriceMzn,
    0,
  );

  const willExceedLimit =
    selectedReseller !== null &&
    selectedReseller.creditLimitMzn !== null &&
    selectedReseller.activeConsignmentValueMzn + draftTotalValue > selectedReseller.creditLimitMzn;

  const handleCreateSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!resellerId) {
      toast.error("Selecione o revendedor.");
      return;
    }
    if (draftItems.length === 0) {
      toast.error("Adicione pelo menos uma unidade ou artigo à entrega.");
      return;
    }
    createMutation.mutate();
  };

  const handleAttachmentUpload = async (
    deliveryId: string,
    e: ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    if (file.size > 10 * 1024 * 1024) {
      toast.error("O ficheiro não pode exceder 10 MB.");
      return;
    }

    const safeFileName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const storagePath = `${deliveryId}/${Date.now()}-${safeFileName}`;

    setUploadingDeliveryId(deliveryId);
    try {
      const { error: uploadError } = await supabase.storage
        .from("delivery-attachments")
        .upload(storagePath, file, {
          contentType: file.type || "application/octet-stream",
          upsert: false,
        });

      if (uploadError) {
        throw new Error(uploadError.message);
      }

      await registerDeliveryAttachmentFn({
        data: {
          deliveryId,
          fileName: file.name,
          storagePath,
          mimeType: file.type || null,
          fileSizeBytes: file.size,
        },
      });

      toast.success("Anexo guardado na entrega.");
      await queryClient.invalidateQueries({ queryKey: ["deliveries"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao carregar anexo.");
    } finally {
      setUploadingDeliveryId(null);
    }
  };

  const deliveries = deliveriesQuery.data ?? [];
  const filteredDeliveries = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    return deliveries.filter((del) => {
      if (statusFilter !== "all" && del.status !== statusFilter) return false;
      if (!query) return true;
      const matchesHeader =
        del.deliveryCode.toLowerCase().includes(query) ||
        del.resellerName.toLowerCase().includes(query) ||
        del.resellerPhone.toLowerCase().includes(query);
      const matchesItem = del.items.some(
        (i) =>
          i.productName.toLowerCase().includes(query) ||
          i.variantSku.toLowerCase().includes(query) ||
          (i.unitCode ?? "").toLowerCase().includes(query) ||
          (i.imei ?? "").toLowerCase().includes(query),
      );
      return matchesHeader || matchesItem;
    });
  }, [deliveries, statusFilter, searchTerm]);

  const activeDeliveriesCount = deliveries.filter(
    (d) => d.status === "active" || d.status === "partially_settled",
  ).length;
  const totalOpenUnits = deliveries.reduce((sum, d) => sum + d.openUnits, 0);
  const totalOpenValue = deliveries.reduce((sum, d) => sum + d.openConsignmentValueMzn, 0);

  return (
    <div className="space-y-6">
      <div className="sc-page-heading">
        <div>
          <div className="sc-eyebrow">OPERAÇÕES</div>
          <h1 className="sc-page-title">Entregas em consignação</h1>
          <p className="sc-page-description">
            Registe guias de entrega, associe IMEIs/quantidades e anexe comprovativos assinados.
          </p>
        </div>
        <Button
          onClick={() => setShowCreateForm((prev) => !prev)}
          size="sm"
          type="button"
        >
          <Plus className="h-4 w-4" />
          <span>{showCreateForm ? "Fechar formulário" : "Nova entrega"}</span>
        </Button>
      </div>

      <section className="sc-metrics-grid" aria-label="Resumo de entregas">
        <article className="sc-card sc-metric-card">
          <div className="sc-metric-top">
            <div className="sc-metric-label">Total de guias</div>
            <div className="sc-metric-icon sc-tone-blue">
              <FileText aria-hidden="true" size={15} />
            </div>
          </div>
          <div className="sc-metric-value">{deliveries.length}</div>
          <div className="sc-metric-note">{activeDeliveriesCount} em aberto</div>
        </article>
        <article className="sc-card sc-metric-card">
          <div className="sc-metric-top">
            <div className="sc-metric-label">Unidades com revendedores</div>
            <div className="sc-metric-icon sc-tone-amber">
              <Boxes aria-hidden="true" size={15} />
            </div>
          </div>
          <div className="sc-metric-value">{totalOpenUnits}</div>
          <div className="sc-metric-note">Sob responsabilidade da loja</div>
        </article>
        <article className="sc-card sc-metric-card">
          <div className="sc-metric-top">
            <div className="sc-metric-label">Valor em custódia</div>
            <div className="sc-metric-icon sc-tone-green">
              <WalletCards aria-hidden="true" size={15} />
            </div>
          </div>
          <div className="sc-metric-value">{formatMzn(totalOpenValue)}</div>
          <div className="sc-metric-note">Liquidação acordada em aberto</div>
        </article>
      </section>

      {showCreateForm && (
        <section className="sc-card sc-panel space-y-5">
          <div className="sc-panel-header">
            <div>
              <h2 className="sc-panel-title">Nova guia de entrega em consignação</h2>
              <p className="sc-panel-description">
                Os equipamentos passam automaticamente para o estado &ldquo;Com revendedores&rdquo;.
              </p>
            </div>
          </div>

          <form className="space-y-4" onSubmit={handleCreateSubmit}>
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="del-reseller">Revendedor</Label>
                <select
                  className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
                  id="del-reseller"
                  onChange={(e) => setResellerId(e.target.value)}
                  required
                  value={resellerId}
                >
                  <option value="">Selecione um revendedor ativo...</option>
                  {(options?.resellers ?? []).map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.businessName ? `${r.fullName} (${r.businessName})` : r.fullName} ·{" "}
                      {r.phone}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="del-return-date">Prazo previsto (opcional)</Label>
                <Input
                  id="del-return-date"
                  onChange={(e) => setExpectedReturnAt(e.target.value)}
                  type="date"
                  value={expectedReturnAt}
                />
              </div>
            </div>

            {selectedReseller && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 px-3.5 py-2.5 text-xs">
                <span>
                  Saldo atual com {selectedReseller.fullName}:{" "}
                  <strong>{formatMzn(selectedReseller.activeConsignmentValueMzn)}</strong>
                  {selectedReseller.creditLimitMzn !== null &&
                    ` / Limite: ${formatMzn(selectedReseller.creditLimitMzn)}`}
                </span>
                {willExceedLimit && (
                  <Badge variant="destructive">
                    <AlertTriangle className="mr-1 h-3 w-3" />
                    Esta entrega ultrapassa o limite definido
                  </Badge>
                )}
              </div>
            )}

            <div className="rounded-xl border border-border bg-muted/20 p-4 space-y-3">
              <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Adicionar equipamento ou lote à guia
              </div>
              <div className="grid gap-3 sm:grid-cols-12">
                <div className="space-y-1.5 sm:col-span-5">
                  <Label htmlFor="del-variant">Produto / Variante disponível</Label>
                  <select
                    className="flex h-9 w-full rounded-md border border-input bg-card px-3 py-1 text-sm shadow-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
                    id="del-variant"
                    onChange={(e) => handleSelectVariant(e.target.value)}
                    value={selectedVariantId}
                  >
                    <option value="">Selecione uma variante com stock...</option>
                    {(options?.variants ?? []).map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.productName} — {v.variantName} ({v.sku}) · Disp: {v.stockAvailable}
                      </option>
                    ))}
                  </select>
                </div>

                {selectedVariant?.trackingType === "unit" ? (
                  <div className="space-y-1.5 sm:col-span-4">
                    <Label htmlFor="del-unit">Unidade (Código / IMEI / Série)</Label>
                    <select
                      className="flex h-9 w-full rounded-md border border-input bg-card px-3 py-1 text-sm shadow-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
                      id="del-unit"
                      onChange={(e) => setSelectedUnitId(e.target.value)}
                      value={selectedUnitId}
                    >
                      <option value="">Selecione a unidade...</option>
                      {availableUnitsForVariant.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.unitCode}
                          {u.imei ? ` · IMEI ${u.imei}` : ""}
                          {u.serialNumber ? ` · SN ${u.serialNumber}` : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="space-y-1.5 sm:col-span-4">
                    <Label htmlFor="del-qty">
                      Quantidade (disp. {remainingQtyForSelectedVariant})
                    </Label>
                    <Input
                      disabled={!selectedVariant}
                      id="del-qty"
                      max={Math.max(1, remainingQtyForSelectedVariant)}
                      min="1"
                      onChange={(e) => setDraftQty(e.target.value)}
                      type="number"
                      value={draftQty}
                    />
                  </div>
                )}

                <div className="space-y-1.5 sm:col-span-3">
                  <Label htmlFor="del-price">Liquidação unit. (MT)</Label>
                  <Input
                    disabled={!selectedVariant}
                    id="del-price"
                    min="0"
                    onChange={(e) => setDraftPrice(e.target.value)}
                    step="0.01"
                    type="number"
                    value={draftPrice}
                  />
                </div>
              </div>

              <div className="flex justify-end">
                <Button onClick={handleAddDraftItem} size="sm" type="button" variant="secondary">
                  <Plus className="h-3.5 w-3.5" />
                  <span>Adicionar item à guia</span>
                </Button>
              </div>

              {draftItems.length > 0 && (
                <div className="divide-y divide-border rounded-lg border border-border bg-card">
                  {draftItems.map((item) => (
                    <div
                      className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                      key={item.key}
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium text-foreground">{item.label}</div>
                        <div className="text-[11px] text-muted-foreground">
                          Qtd: {item.quantity} × {formatMzn(item.agreedLiquidationPriceMzn)} ={" "}
                          <strong className="text-foreground">
                            {formatMzn(item.quantity * item.agreedLiquidationPriceMzn)}
                          </strong>
                        </div>
                      </div>
                      <Button
                        onClick={() =>
                          setDraftItems((prev) => prev.filter((x) => x.key !== item.key))
                        }
                        size="sm"
                        type="button"
                        variant="ghost"
                      >
                        <Trash2 className="h-3.5 w-3.5 text-destructive" />
                      </Button>
                    </div>
                  ))}
                  <div className="flex items-center justify-between px-3 py-2 text-xs font-semibold">
                    <span>Total da guia ({draftTotalUnits} un.)</span>
                    <span>{formatMzn(draftTotalValue)}</span>
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="del-notes">Notas da entrega (opcional)</Label>
              <Input
                id="del-notes"
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ex.: Condições de pagamento, local de entrega, observações"
                value={notes}
              />
            </div>

            <div className="flex justify-end gap-2">
              <Button onClick={() => setShowCreateForm(false)} type="button" variant="outline">
                Cancelar
              </Button>
              <Button disabled={createMutation.isPending} type="submit">
                {createMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>Confirmar entrega em consignação</span>
              </Button>
            </div>
          </form>
        </section>
      )}

      {cancellingDelivery && (
        <section className="sc-card sc-panel">
          <div className="sc-panel-header">
            <div>
              <h2 className="sc-panel-title">
                Cancelar entrega {cancellingDelivery.deliveryCode}
              </h2>
              <p className="sc-panel-description">
                Todas as unidades voltarão automaticamente para &ldquo;Disponível em loja&rdquo;.
              </p>
            </div>
          </div>
          <form
            className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end"
            onSubmit={(e) => {
              e.preventDefault();
              cancelMutation.mutate();
            }}
          >
            <div className="flex-1 space-y-1.5">
              <Label htmlFor="cancel-reason">Motivo do cancelamento</Label>
              <Input
                id="cancel-reason"
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="Ex.: Erro de registo / Revendedor desistiu no ato"
                required
                value={cancelReason}
              />
            </div>
            <div className="flex gap-2">
              <Button
                onClick={() => setCancellingDelivery(null)}
                type="button"
                variant="outline"
              >
                Voltar
              </Button>
              <Button disabled={cancelMutation.isPending} type="submit" variant="destructive">
                {cancelMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>Confirmar cancelamento</span>
              </Button>
            </div>
          </form>
        </section>
      )}

      <section className="sc-card sc-panel space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-muted-foreground" />
            <Input
              className="pl-9"
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Pesquisar por código ENT, revendedor, SKU ou IMEI..."
              value={searchTerm}
            />
          </div>
          <select
            className="flex h-9 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring sm:w-52"
            onChange={(e) => setStatusFilter(e.target.value as "all" | DeliveryStatus)}
            value={statusFilter}
          >
            <option value="all">Todos os estados</option>
            {(Object.keys(DELIVERY_STATUS_LABELS) as DeliveryStatus[]).map((st) => (
              <option key={st} value={st}>
                {DELIVERY_STATUS_LABELS[st]}
              </option>
            ))}
          </select>
        </div>

        {deliveriesQuery.isLoading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>A carregar entregas...</span>
          </div>
        ) : deliveriesQuery.isError ? (
          <div className="py-8 text-center text-sm text-destructive">
            {deliveriesQuery.error instanceof Error
              ? deliveriesQuery.error.message
              : "Erro ao carregar entregas."}
          </div>
        ) : filteredDeliveries.length === 0 ? (
          <div className="py-10 text-center">
            <Truck className="mx-auto h-7 w-7 text-muted-foreground" />
            <p className="mt-2 text-sm font-medium text-foreground">Nenhuma entrega encontrada</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Crie uma entrega para registar equipamentos entregues em consignação a um revendedor.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {filteredDeliveries.map((del) => {
              const isOverdue =
                Boolean(del.expectedReturnAt) &&
                (del.status === "active" || del.status === "partially_settled") &&
                new Date(`${del.expectedReturnAt}T23:59:59`) < new Date();
              const canCancel =
                del.status === "active" &&
                del.items.every(
                  (i) => i.quantitySold === 0 && i.quantityReturned === 0 && i.status === "with_reseller",
                );

              return (
                <article className="rounded-xl border border-border p-4 space-y-3" key={del.id}>
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-bold text-foreground">
                          {del.deliveryCode}
                        </span>
                        <Badge variant={deliveryBadgeVariant(del.status)}>
                          {DELIVERY_STATUS_LABELS[del.status]}
                        </Badge>
                        {isOverdue && (
                          <Badge variant="destructive">
                            <AlertTriangle className="mr-1 h-3 w-3" />
                            Prazo expirado
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs font-medium text-foreground">
                        {del.resellerName} · <span className="text-muted-foreground">{del.resellerPhone}</span>
                      </p>
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
                        <span>
                          Entregue em {new Date(del.deliveredAt).toLocaleString("pt-MZ")}
                        </span>
                        {del.expectedReturnAt && (
                          <span>Prazo: {new Date(del.expectedReturnAt).toLocaleDateString("pt-MZ")}</span>
                        )}
                        {del.deliveredByName && <span>Responsável: {del.deliveredByName}</span>}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <div className="text-left sm:text-right">
                        <div className="text-xs text-muted-foreground">
                          Em aberto: {del.openUnits} / {del.totalUnits} un.
                        </div>
                        <div className="text-sm font-bold text-foreground">
                          {formatMzn(del.openConsignmentValueMzn)}
                        </div>
                      </div>
                      <Button
                        onClick={() => {
                          const storeName = settingsQuery.data?.storeName ?? "StockControl";
                          const rowsHtml = del.items
                            .map(
                              (item) =>
                                `<tr>
                                  <td>${escapeHtml(item.productName)} · ${escapeHtml(item.variantName)} (${escapeHtml(item.variantSku)})</td>
                                  <td>${escapeHtml(item.unitCode ?? item.imei ?? item.serialNumber ?? "—")}</td>
                                  <td>${item.quantity}</td>
                                  <td>${escapeHtml(formatMzn(item.agreedLiquidationPriceMzn))}</td>
                                  <td>${escapeHtml(formatMzn(item.agreedLiquidationPriceMzn * item.quantity))}</td>
                                </tr>`,
                            )
                            .join("");
                          openPrintableHtmlDocument(
                            `Guia ${del.deliveryCode}`,
                            `<h1>Guia de Consignação ${escapeHtml(del.deliveryCode)}</h1>
                            <div class="meta">
                              <strong>Loja:</strong> ${escapeHtml(storeName)} ·
                              <strong>Revendedor:</strong> ${escapeHtml(del.resellerName)} (${escapeHtml(del.resellerPhone)})<br/>
                              <strong>Data:</strong> ${escapeHtml(new Date(del.deliveredAt).toLocaleString("pt-MZ"))}
                              ${del.expectedReturnAt ? ` · <strong>Prazo previsto:</strong> ${escapeHtml(new Date(del.expectedReturnAt).toLocaleDateString("pt-MZ"))}` : ""}
                            </div>
                            <table>
                              <thead><tr><th>Equipamento / Variante</th><th>Unidade / IMEI</th><th>Qtd</th><th>Unit. Liq.</th><th>Subtotal</th></tr></thead>
                              <tbody>${rowsHtml}</tbody>
                            </table>
                            <div class="totals">Total Liquidação Acordada: ${escapeHtml(formatMzn(del.totalLiquidationValueMzn))}</div>
                            ${del.notes ? `<p><strong>Notas:</strong> ${escapeHtml(del.notes)}</p>` : ""}
                            <div class="footer">Os equipamentos permanecem sob responsabilidade da loja até à venda ou devolução aceite.<br/><br/>Assinatura do revendedor: _______________________________________</div>`,
                          );
                        }}
                        size="sm"
                        type="button"
                        variant="outline"
                      >
                        <Printer className="h-3.5 w-3.5" />
                        <span>Imprimir</span>
                      </Button>
                      {(() => {
                        const waUrl = buildWhatsAppUrl(
                          del.resellerPhone,
                          buildDeliveryReceiptMessage({
                            storeName: settingsQuery.data?.storeName ?? "StockControl",
                            deliveryCode: del.deliveryCode,
                            resellerName: del.resellerName,
                            totalUnits: del.totalUnits,
                            totalLiquidationValueMzn: del.totalLiquidationValueMzn,
                            expectedReturnAt: del.expectedReturnAt,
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
                            <span>WhatsApp</span>
                          </a>
                        ) : null;
                      })()}
                      {canCancel && (
                        <Button
                          onClick={() => {
                            setCancellingDelivery(del);
                            setCancelReason("");
                          }}
                          size="sm"
                          type="button"
                          variant="ghost"
                        >
                          <XCircle className="h-3.5 w-3.5 text-destructive" />
                          <span>Cancelar</span>
                        </Button>
                      )}
                    </div>
                  </div>

                  {del.notes && (
                    <p className="rounded-lg bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                      {del.notes}
                    </p>
                  )}

                  <div className="divide-y divide-border rounded-lg border border-border/80 bg-muted/20">
                    {del.items.map((item) => (
                      <div
                        className="flex flex-col gap-1.5 px-3 py-2 text-xs sm:flex-row sm:items-center sm:justify-between"
                        key={item.id}
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium text-foreground">
                              {item.productName} · {item.variantName}
                            </span>
                            <span className="font-mono text-[11px] text-muted-foreground">
                              ({item.variantSku})
                            </span>
                            <Badge variant="outline">
                              {DELIVERY_ITEM_STATUS_LABELS[item.status]}
                            </Badge>
                          </div>
                          <div className="flex flex-wrap gap-x-3 text-[11px] text-muted-foreground">
                            {item.unitCode && <span>Unidade: {item.unitCode}</span>}
                            {item.imei && <span>IMEI: {item.imei}</span>}
                            {item.serialNumber && <span>Série: {item.serialNumber}</span>}
                            <span>
                              Qtd: {item.quantity} (Vend: {item.quantitySold}, Dev:{" "}
                              {item.quantityReturned})
                            </span>
                          </div>
                        </div>
                        <div className="font-semibold text-foreground">
                          {formatMzn(item.agreedLiquidationPriceMzn * item.quantity)}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-col gap-2 border-t border-border pt-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground">
                        <Paperclip className="h-3.5 w-3.5" />
                        Anexos ({del.attachments.length}):
                      </span>
                      {del.attachments.length === 0 ? (
                        <span className="text-xs text-muted-foreground">
                          Sem guias assinadas ou fotos anexadas
                        </span>
                      ) : (
                        del.attachments.map((att) => (
                          <span
                            className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-1 text-xs"
                            key={att.id}
                          >
                            {att.signedUrl ? (
                              <a
                                className="inline-flex items-center gap-1 font-medium text-brand hover:underline"
                                href={att.signedUrl}
                                rel="noreferrer"
                                target="_blank"
                              >
                                <span className="max-w-[160px] truncate">{att.fileName}</span>
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            ) : (
                              <span className="max-w-[160px] truncate">{att.fileName}</span>
                            )}
                            <button
                              aria-label={`Remover ${att.fileName}`}
                              className="ml-1 text-muted-foreground hover:text-destructive"
                              disabled={deleteAttachmentMutation.isPending}
                              onClick={() => deleteAttachmentMutation.mutate(att.id)}
                              type="button"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </span>
                        ))
                      )}
                    </div>

                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-input bg-background px-2.5 py-1.5 text-xs font-medium shadow-sm transition-colors hover:bg-accent">
                      {uploadingDeliveryId === del.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Upload className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {uploadingDeliveryId === del.id ? "A enviar..." : "Anexar comprovativo"}
                      </span>
                      <input
                        accept="image/jpeg,image/png,image/webp,application/pdf"
                        className="sr-only"
                        disabled={uploadingDeliveryId === del.id}
                        onChange={(e) => void handleAttachmentUpload(del.id, e)}
                        type="file"
                      />
                    </label>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
