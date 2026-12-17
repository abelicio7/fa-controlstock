import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDownUp,
  Barcode,
  Boxes,
  History,
  Loader2,
  PackagePlus,
  Search,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LabelCaptureTools } from "@/components/LabelCaptureTools";
import {
  MOVEMENT_TYPE_LABELS,
  UNIT_STATUS_LABELS,
  type ProductUnitRecord,
  type UnitStatus,
} from "@/lib/catalog";
import type { ExtractedLabelResult } from "@/lib/vision";
import { listCatalogFn } from "@/server/catalog.functions";
import {
  adjustQuantityStockFn,
  listInventoryDataFn,
  registerProductUnitFn,
  updateUnitStatusFn,
} from "@/server/inventory.functions";

type InventoryTab = "units" | "movements";
type EditableUnitStatus = "available" | "pending_inspection" | "damaged" | "lost";

function statusBadgeVariant(
  status: UnitStatus,
): "default" | "secondary" | "destructive" | "outline" {
  switch (status) {
    case "available":
      return "outline";
    case "with_reseller":
    case "pending_inspection":
      return "secondary";
    case "damaged":
    case "lost":
      return "destructive";
    case "sold":
      return "default";
  }
}

export function InventorySection() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<InventoryTab>("units");
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | UnitStatus>("all");

  // Unit registration state
  const [unitVariantId, setUnitVariantId] = useState("");
  const [unitCode, setUnitCode] = useState("");
  const [imei, setImei] = useState("");
  const [serialNumber, setSerialNumber] = useState("");
  const [conditionNotes, setConditionNotes] = useState("");

  // Quantity adjustment state
  const [qtyVariantId, setQtyVariantId] = useState("");
  const [qtyBucket, setQtyBucket] = useState<EditableUnitStatus>("available");
  const [qtyDirection, setQtyDirection] = useState<"in" | "out">("in");
  const [qtyAmount, setQtyAmount] = useState("1");
  const [qtyReason, setQtyReason] = useState("Entrada inicial em stock");

  // Unit status change state
  const [editingUnit, setEditingUnit] = useState<ProductUnitRecord | null>(null);
  const [nextUnitStatus, setNextUnitStatus] = useState<EditableUnitStatus>("available");
  const [statusReason, setStatusReason] = useState("");

  const catalogQuery = useQuery({
    queryKey: ["catalog-products"],
    queryFn: () => listCatalogFn(),
  });

  const inventoryQuery = useQuery({
    queryKey: ["inventory-data"],
    queryFn: () => listInventoryDataFn(),
  });

  const invalidateAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["inventory-data"] }),
      queryClient.invalidateQueries({ queryKey: ["catalog-products"] }),
      queryClient.invalidateQueries({ queryKey: ["dashboard-summary"] }),
    ]);
  };

  const registerUnitMutation = useMutation({
    mutationFn: () =>
      registerProductUnitFn({
        data: {
          variantId: unitVariantId,
          unitCode,
          imei,
          serialNumber,
          conditionNotes,
          reason: "Entrada inicial em stock",
        },
      }),
    onSuccess: async () => {
      toast.success("Unidade registada em inventário.");
      setUnitCode("");
      setImei("");
      setSerialNumber("");
      setConditionNotes("");
      await invalidateAll();
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Erro ao registar unidade.");
    },
  });

  const adjustQuantityMutation = useMutation({
    mutationFn: () =>
      adjustQuantityStockFn({
        data: {
          variantId: qtyVariantId,
          bucket: qtyBucket,
          direction: qtyDirection,
          quantity: Number(qtyAmount || 1),
          reason: qtyReason,
        },
      }),
    onSuccess: async () => {
      toast.success("Movimento de stock registado.");
      setQtyAmount("1");
      await invalidateAll();
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Erro ao ajustar stock.");
    },
  });

  const updateStatusMutation = useMutation({
    mutationFn: () => {
      if (!editingUnit) throw new Error("Unidade não selecionada.");
      return updateUnitStatusFn({
        data: {
          unitId: editingUnit.id,
          toStatus: nextUnitStatus,
          reason: statusReason,
        },
      });
    },
    onSuccess: async () => {
      toast.success("Estado da unidade atualizado.");
      setEditingUnit(null);
      setStatusReason("");
      await invalidateAll();
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Erro ao atualizar estado.");
    },
  });

  const products = catalogQuery.data ?? [];
  const unitVariants = useMemo(
    () =>
      products
        .filter((p) => p.trackingType === "unit" && p.isActive)
        .flatMap((p) =>
          p.variants
            .filter((v) => v.isActive)
            .map((v) => ({ id: v.id, label: `${p.name} — ${v.name} (${v.sku})` })),
        ),
    [products],
  );

  const quantityVariants = useMemo(
    () =>
      products
        .filter((p) => p.trackingType === "quantity" && p.isActive)
        .flatMap((p) =>
          p.variants
            .filter((v) => v.isActive)
            .map((v) => ({
              id: v.id,
              label: `${p.name} — ${v.name} (${v.sku}) · Disp: ${v.stockAvailable}`,
            })),
        ),
    [products],
  );

  const units = inventoryQuery.data?.units ?? [];
  const movements = inventoryQuery.data?.movements ?? [];

  const filteredUnits = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    return units.filter((u) => {
      if (statusFilter !== "all" && u.status !== statusFilter) return false;
      if (!query) return true;
      return (
        u.unitCode.toLowerCase().includes(query) ||
        (u.imei ?? "").toLowerCase().includes(query) ||
        (u.serialNumber ?? "").toLowerCase().includes(query) ||
        u.variantSku.toLowerCase().includes(query) ||
        u.productName.toLowerCase().includes(query) ||
        u.variantName.toLowerCase().includes(query)
      );
    });
  }, [units, statusFilter, searchTerm]);

  const totals = useMemo(() => {
    let available = 0;
    let withReseller = 0;
    let inspection = 0;
    let damagedOrLost = 0;
    for (const p of products) {
      for (const v of p.variants) {
        available += v.stockAvailable;
        withReseller += v.stockWithReseller;
        inspection += v.stockPendingInspection;
        damagedOrLost += v.stockDamaged + v.stockLost;
      }
    }
    return { available, withReseller, inspection, damagedOrLost };
  }, [products]);

  const handleRegisterUnit = (e: FormEvent) => {
    e.preventDefault();
    registerUnitMutation.mutate();
  };

  const handleInventoryLabelExtracted = (results: ExtractedLabelResult[]) => {
    const unit = results.flatMap((r) => r.units)[0];
    if (!unit) {
      toast.warning("Nenhum IMEI ou Número de Série detetado na foto.");
      return;
    }
    const code = unit.unitCode || unit.imei || unit.serialNumber || "";
    if (code) setUnitCode(code);
    if (unit.imei) setImei(unit.imei);
    if (unit.serialNumber) setSerialNumber(unit.serialNumber);
    if (unit.imei2 && !conditionNotes.trim()) setConditionNotes(`IMEI2: ${unit.imei2}`);
    toast.success("Campos da unidade preenchidos a partir da foto.");
  };

  const handleInventoryBarcodeDetected = (rawValue: string) => {
    const clean = rawValue.trim();
    if (!clean) return;
    if (/^\d{15}$/.test(clean)) {
      setImei(clean);
      setUnitCode((prev) => prev.trim() || clean);
      toast.success(`IMEI lido: ${clean}`);
    } else {
      setSerialNumber(clean);
      setUnitCode((prev) => prev.trim() || clean);
      toast.success(`Número de série lido: ${clean}`);
    }
  };

  const handleAdjustQty = (e: FormEvent) => {
    e.preventDefault();
    adjustQuantityMutation.mutate();
  };

  const handleStatusSubmit = (e: FormEvent) => {
    e.preventDefault();
    updateStatusMutation.mutate();
  };

  return (
    <div className="space-y-6">
      <div className="sc-page-heading">
        <div>
          <div className="sc-eyebrow">INVENTÁRIO</div>
          <h1 className="sc-page-title">Inventário e unidades</h1>
          <p className="sc-page-description">
            Registe identificadores individuais (IMEI/Série), ajuste quantidades e acompanhe as
            movimentações.
          </p>
        </div>
        <div className="flex gap-1.5 rounded-lg bg-muted p-1">
          <button
            className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
              activeTab === "units"
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
            onClick={() => setActiveTab("units")}
            type="button"
          >
            <Barcode className="h-3.5 w-3.5" />
            <span>Unidades e stock</span>
          </button>
          <button
            className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
              activeTab === "movements"
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
            onClick={() => setActiveTab("movements")}
            type="button"
          >
            <History className="h-3.5 w-3.5" />
            <span>Movimentos ({movements.length})</span>
          </button>
        </div>
      </div>

      <section className="sc-metrics-grid" aria-label="Posição global de inventário">
        <article className="sc-card sc-metric-card">
          <div className="sc-metric-top">
            <div className="sc-metric-label">Disponível em loja</div>
            <div className="sc-metric-icon sc-tone-green">
              <Boxes aria-hidden="true" size={15} />
            </div>
          </div>
          <div className="sc-metric-value">{totals.available}</div>
          <div className="sc-metric-note">Pronto para consignação ou venda</div>
        </article>
        <article className="sc-card sc-metric-card">
          <div className="sc-metric-top">
            <div className="sc-metric-label">Com revendedores</div>
            <div className="sc-metric-icon sc-tone-amber">
              <ArrowDownUp aria-hidden="true" size={15} />
            </div>
          </div>
          <div className="sc-metric-value">{totals.withReseller}</div>
          <div className="sc-metric-note">Em custódia externa</div>
        </article>
        <article className="sc-card sc-metric-card">
          <div className="sc-metric-top">
            <div className="sc-metric-label">A aguardar inspecção</div>
            <div className="sc-metric-icon sc-tone-slate">
              <Barcode aria-hidden="true" size={15} />
            </div>
          </div>
          <div className="sc-metric-value">{totals.inspection}</div>
          <div className="sc-metric-note">Devoluções ou revisão</div>
        </article>
        <article className="sc-card sc-metric-card">
          <div className="sc-metric-top">
            <div className="sc-metric-label">Danificado ou perdido</div>
            <div className="sc-metric-icon sc-tone-red">
              <PackagePlus aria-hidden="true" size={15} />
            </div>
          </div>
          <div className="sc-metric-value">{totals.damagedOrLost}</div>
          <div className="sc-metric-note">Baixas e ocorrências</div>
        </article>
      </section>

      {activeTab === "units" ? (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            <section className="sc-card sc-panel">
              <div className="sc-panel-header">
                <div>
                  <h2 className="sc-panel-title">Entrada de unidade (IMEI / Nº de Série)</h2>
                  <p className="sc-panel-description">
                    Para equipamentos rastreados unidade a unidade.
                  </p>
                </div>
              </div>
              <form className="mt-4 space-y-3" onSubmit={handleRegisterUnit}>
                <LabelCaptureTools
                  allowMultiplePhotos={false}
                  compact
                  onBarcodeDetected={handleInventoryBarcodeDetected}
                  onExtracted={handleInventoryLabelExtracted}
                />
                <div className="space-y-1.5">
                  <Label htmlFor="unit-variant">Variante do produto</Label>
                  <select
                    className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
                    id="unit-variant"
                    onChange={(e) => setUnitVariantId(e.target.value)}
                    required
                    value={unitVariantId}
                  >
                    <option value="">Selecione uma variante...</option>
                    {unitVariants.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="unit-code">Código / Identificador único</Label>
                    <Input
                      id="unit-code"
                      onChange={(e) => setUnitCode(e.target.value)}
                      placeholder="Ex.: SC-0001 ou IMEI"
                      required
                      value={unitCode}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="unit-imei">IMEI (opcional)</Label>
                    <Input
                      id="unit-imei"
                      onChange={(e) => setImei(e.target.value)}
                      placeholder="15 dígitos"
                      value={imei}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="unit-serial">Número de série (opcional)</Label>
                    <Input
                      id="unit-serial"
                      onChange={(e) => setSerialNumber(e.target.value)}
                      placeholder="Ex.: SN-XYZ123"
                      value={serialNumber}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="unit-notes">Estado / Notas (opcional)</Label>
                    <Input
                      id="unit-notes"
                      onChange={(e) => setConditionNotes(e.target.value)}
                      placeholder="Ex.: Bateria 98%, caixa original"
                      value={conditionNotes}
                    />
                  </div>
                </div>
                <div className="flex justify-end">
                  <Button
                    disabled={registerUnitMutation.isPending || unitVariants.length === 0}
                    size="sm"
                    type="submit"
                  >
                    {registerUnitMutation.isPending && (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    )}
                    <span>Registar unidade</span>
                  </Button>
                </div>
              </form>
            </section>

            <section className="sc-card sc-panel">
              <div className="sc-panel-header">
                <div>
                  <h2 className="sc-panel-title">Ajuste de stock por quantidade</h2>
                  <p className="sc-panel-description">
                    Para acessórios e artigos controlados por lote/quantidade.
                  </p>
                </div>
              </div>
              <form className="mt-4 space-y-3" onSubmit={handleAdjustQty}>
                <div className="space-y-1.5">
                  <Label htmlFor="qty-variant">Variante (controlo por quantidade)</Label>
                  <select
                    className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
                    id="qty-variant"
                    onChange={(e) => setQtyVariantId(e.target.value)}
                    required
                    value={qtyVariantId}
                  >
                    <option value="">Selecione um acessório/lote...</option>
                    {quantityVariants.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="qty-direction">Operação</Label>
                    <select
                      className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
                      id="qty-direction"
                      onChange={(e) => setQtyDirection(e.target.value as "in" | "out")}
                      value={qtyDirection}
                    >
                      <option value="in">Entrada (+)</option>
                      <option value="out">Saída / Baixa (-)</option>
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="qty-bucket">Estado</Label>
                    <select
                      className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
                      id="qty-bucket"
                      onChange={(e) => setQtyBucket(e.target.value as EditableUnitStatus)}
                      value={qtyBucket}
                    >
                      <option value="available">Disponível</option>
                      <option value="pending_inspection">Em inspecção</option>
                      <option value="damaged">Danificado</option>
                      <option value="lost">Perdido</option>
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="qty-amount">Quantidade</Label>
                    <Input
                      id="qty-amount"
                      min="1"
                      onChange={(e) => setQtyAmount(e.target.value)}
                      required
                      type="number"
                      value={qtyAmount}
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="qty-reason">Motivo do movimento</Label>
                  <Input
                    id="qty-reason"
                    onChange={(e) => setQtyReason(e.target.value)}
                    placeholder="Ex.: Reposição de fornecedor / Contagem física"
                    required
                    value={qtyReason}
                  />
                </div>
                <div className="flex justify-end">
                  <Button
                    disabled={adjustQuantityMutation.isPending || quantityVariants.length === 0}
                    size="sm"
                    type="submit"
                  >
                    {adjustQuantityMutation.isPending && (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    )}
                    <span>Registar ajuste</span>
                  </Button>
                </div>
              </form>
            </section>
          </div>

          {editingUnit && (
            <section className="sc-card sc-panel">
              <div className="sc-panel-header">
                <div>
                  <h2 className="sc-panel-title">
                    Alterar estado da unidade: {editingUnit.unitCode}
                  </h2>
                  <p className="sc-panel-description">
                    {editingUnit.productName} · {editingUnit.variantName}
                  </p>
                </div>
              </div>
              <form className="mt-4 grid gap-4 sm:grid-cols-3" onSubmit={handleStatusSubmit}>
                <div className="space-y-1.5">
                  <Label htmlFor="edit-unit-status">Novo estado</Label>
                  <select
                    className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
                    id="edit-unit-status"
                    onChange={(e) => setNextUnitStatus(e.target.value as EditableUnitStatus)}
                    value={nextUnitStatus}
                  >
                    <option value="available">Disponível</option>
                    <option value="pending_inspection">A aguardar inspecção</option>
                    <option value="damaged">Danificada</option>
                    <option value="lost">Perdida</option>
                  </select>
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="edit-unit-reason">Motivo da alteração</Label>
                  <Input
                    id="edit-unit-reason"
                    onChange={(e) => setStatusReason(e.target.value)}
                    placeholder="Ex.: Aprovada na inspecção / Ecrã partido no armazém"
                    required
                    value={statusReason}
                  />
                </div>
                <div className="flex justify-end gap-2 sm:col-span-3">
                  <Button onClick={() => setEditingUnit(null)} type="button" variant="outline">
                    Cancelar
                  </Button>
                  <Button disabled={updateStatusMutation.isPending} type="submit">
                    {updateStatusMutation.isPending && (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    )}
                    <span>Confirmar alteração</span>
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
                  placeholder="Pesquisar por código, IMEI, nº de série, SKU ou produto..."
                  value={searchTerm}
                />
              </div>
              <select
                className="flex h-9 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring sm:w-52"
                onChange={(e) => setStatusFilter(e.target.value as "all" | UnitStatus)}
                value={statusFilter}
              >
                <option value="all">Todos os estados</option>
                {(Object.keys(UNIT_STATUS_LABELS) as UnitStatus[]).map((status) => (
                  <option key={status} value={status}>
                    {UNIT_STATUS_LABELS[status]}
                  </option>
                ))}
              </select>
            </div>

            {inventoryQuery.isLoading ? (
              <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>A carregar unidades...</span>
              </div>
            ) : filteredUnits.length === 0 ? (
              <div className="py-10 text-center">
                <p className="text-sm font-medium text-foreground">Nenhuma unidade encontrada</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Registe as unidades no formulário acima para acompanhar o estado individual de
                  cada equipamento.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-border">
                {filteredUnits.map((unit) => {
                  const lockedByOperation =
                    unit.status === "with_reseller" || unit.status === "sold";
                  return (
                    <div
                      className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between"
                      key={unit.id}
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-foreground">
                            {unit.unitCode}
                          </span>
                          <Badge variant={statusBadgeVariant(unit.status)}>
                            {UNIT_STATUS_LABELS[unit.status]}
                          </Badge>
                          <span className="text-xs font-medium text-foreground">
                            {unit.productName} · {unit.variantName}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
                          <span>SKU: {unit.variantSku}</span>
                          {unit.imei && <span>IMEI: {unit.imei}</span>}
                          {unit.serialNumber && <span>Série: {unit.serialNumber}</span>}
                          {unit.conditionNotes && <span>Notas: {unit.conditionNotes}</span>}
                        </div>
                      </div>

                      {!lockedByOperation && (
                        <Button
                          onClick={() => {
                            setEditingUnit(unit);
                            setNextUnitStatus(
                              unit.status === "available" ? "pending_inspection" : "available",
                            );
                            setStatusReason("");
                          }}
                          size="sm"
                          type="button"
                          variant="outline"
                        >
                          Alterar estado
                        </Button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      ) : (
        <section className="sc-card sc-panel">
          <div className="sc-panel-header">
            <div>
              <h2 className="sc-panel-title">Histórico de movimentações</h2>
              <p className="sc-panel-description">
                Registo auditável de entradas, ajustes e mudanças de estado do inventário.
              </p>
            </div>
          </div>

          {inventoryQuery.isLoading ? (
            <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>A carregar movimentos...</span>
            </div>
          ) : movements.length === 0 ? (
            <div className="py-10 text-center text-sm text-muted-foreground">
              Ainda não existem movimentações de stock registadas.
            </div>
          ) : (
            <div className="mt-4 divide-y divide-border">
              {movements.map((mov) => (
                <div
                  className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
                  key={mov.id}
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline">{MOVEMENT_TYPE_LABELS[mov.movementType]}</Badge>
                      <span className="text-xs font-semibold text-foreground">
                        {mov.productName} · {mov.variantName}
                      </span>
                      <span className="font-mono text-[11px] text-muted-foreground">
                        ({mov.variantSku})
                      </span>
                      {mov.unitCode && <Badge variant="secondary">{mov.unitCode}</Badge>}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {mov.reason}
                      {mov.fromStatus && mov.toStatus
                        ? ` · ${UNIT_STATUS_LABELS[mov.fromStatus]} → ${UNIT_STATUS_LABELS[mov.toStatus]}`
                        : mov.toStatus
                          ? ` · Estado: ${UNIT_STATUS_LABELS[mov.toStatus]}`
                          : ""}
                    </p>
                  </div>
                  <div className="text-left text-[11px] text-muted-foreground sm:text-right">
                    <div className="font-semibold text-foreground">Qtd: {mov.quantity}</div>
                    <div>
                      {mov.performedByName ?? "Sistema"} ·{" "}
                      {new Date(mov.createdAt).toLocaleString("pt-MZ")}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
