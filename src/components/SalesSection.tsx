import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Loader2,
  Plus,
  Search,
  ShoppingCart,
  Store,
  Trash2,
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
import {
  PAYMENT_METHOD_LABELS,
  SALE_CHANNEL_LABELS,
  type PaymentMethod,
  type SaleChannel,
} from "@/lib/finance";
import { listSaleOptionsFn, listSalesFn, recordSaleFn } from "@/server/sales.functions";

type DraftSaleLine = {
  key: string;
  deliveryItemId: string | null;
  variantId: string;
  unitId: string | null;
  label: string;
  quantity: number;
  finalUnitPriceMzn: number;
  liquidationUnitPriceMzn: number;
};

export function SalesSection() {
  const queryClient = useQueryClient();
  const [searchTerm, setSearchTerm] = useState("");
  const [channelFilter, setChannelFilter] = useState<"all" | SaleChannel>("all");

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [channel, setChannel] = useState<SaleChannel>("consignment");
  const [resellerId, setResellerId] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [notes, setNotes] = useState("");

  // Item selection state
  const [selectedDeliveryItemId, setSelectedDeliveryItemId] = useState("");
  const [selectedDirectVariantId, setSelectedDirectVariantId] = useState("");
  const [selectedDirectUnitId, setSelectedDirectUnitId] = useState("");
  const [draftQty, setDraftQty] = useState("1");
  const [draftFinalPrice, setDraftFinalPrice] = useState("0");
  const [draftItems, setDraftItems] = useState<DraftSaleLine[]>([]);

  // Initial payment state
  const [initialPaymentMzn, setInitialPaymentMzn] = useState("0");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("cash");
  const [paymentProofPhotos, setPaymentProofPhotos] = useState<UploadedPhoto[]>([]);
  const [uploadingPaymentProof, setUploadingPaymentProof] = useState(false);

  const optionsQuery = useQuery({
    queryKey: ["sale-options"],
    queryFn: () => listSaleOptionsFn(),
  });

  const salesQuery = useQuery({
    queryKey: ["sales"],
    queryFn: () => listSalesFn(),
  });

  const invalidateAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["sales"] }),
      queryClient.invalidateQueries({ queryKey: ["sale-options"] }),
      queryClient.invalidateQueries({ queryKey: ["deliveries"] }),
      queryClient.invalidateQueries({ queryKey: ["resellers"] }),
      queryClient.invalidateQueries({ queryKey: ["finance-overview"] }),
      queryClient.invalidateQueries({ queryKey: ["inventory-data"] }),
      queryClient.invalidateQueries({ queryKey: ["catalog-products"] }),
      queryClient.invalidateQueries({ queryKey: ["dashboard-summary"] }),
    ]);
  };

  const recordMutation = useMutation({
    mutationFn: () => {
      const paidAmount = Number(initialPaymentMzn || 0);
      const paymentProofPaths =
        paidAmount > 0 && paymentMethod !== "cash" ? paymentProofPhotos.map((p) => p.path) : [];
      return recordSaleFn({
        data: {
          channel,
          resellerId: channel === "consignment" ? resellerId : null,
          customerName,
          customerPhone,
          notes,
          initialPaymentMzn: paidAmount,
          paymentMethod,
          paymentReference: null,
          paymentProofPaths,
          items: draftItems.map((i) => ({
            deliveryItemId: i.deliveryItemId,
            variantId: i.variantId,
            unitId: i.unitId,
            quantity: i.quantity,
            finalUnitPriceMzn: i.finalUnitPriceMzn,
          })),
        },
      });
    },
    onSuccess: async (res) => {
      toast.success(`Venda ${res.saleCode} registada com sucesso.`);
      setShowCreateForm(false);
      setDraftItems([]);
      setCustomerName("");
      setCustomerPhone("");
      setNotes("");
      setInitialPaymentMzn("0");
      setPaymentMethod("cash");
      clearUploadedPhotos(paymentProofPhotos, setPaymentProofPhotos);
      await invalidateAll();
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Erro ao registar venda.");
    },
  });

  const options = optionsQuery.data;

  const resellerOpenItems = useMemo(() => {
    if (!options || !resellerId) return [];
    const usedIds = new Set(
      draftItems.map((d) => d.deliveryItemId).filter((id): id is string => Boolean(id)),
    );
    return options.openConsignmentItems.filter(
      (i) => i.resellerId === resellerId && (!i.unitId || !usedIds.has(i.deliveryItemId)),
    );
  }, [options, resellerId, draftItems]);

  const selectedConsignmentOption = useMemo(
    () => resellerOpenItems.find((i) => i.deliveryItemId === selectedDeliveryItemId) ?? null,
    [resellerOpenItems, selectedDeliveryItemId],
  );

  const selectedDirectVariant = useMemo(
    () => options?.directVariants.find((v) => v.id === selectedDirectVariantId) ?? null,
    [options, selectedDirectVariantId],
  );

  const availableDirectUnits = useMemo(() => {
    if (!options || !selectedDirectVariant || selectedDirectVariant.trackingType !== "unit") {
      return [];
    }
    const usedUnitIds = new Set(
      draftItems.map((d) => d.unitId).filter((id): id is string => Boolean(id)),
    );
    return options.availableUnits.filter(
      (u) => u.variantId === selectedDirectVariant.id && !usedUnitIds.has(u.id),
    );
  }, [options, selectedDirectVariant, draftItems]);

  const handleChannelChange = (nextChannel: SaleChannel) => {
    setChannel(nextChannel);
    setDraftItems([]);
    setSelectedDeliveryItemId("");
    setSelectedDirectVariantId("");
    setSelectedDirectUnitId("");
    setDraftFinalPrice("0");
    setInitialPaymentMzn("0");
  };

  const handleAddConsignmentLine = () => {
    if (!selectedConsignmentOption) {
      toast.error("Selecione um item em consignação.");
      return;
    }

    const qty = selectedConsignmentOption.unitId ? 1 : Number(draftQty || 0);
    const alreadyUsedQty = draftItems
      .filter((d) => d.deliveryItemId === selectedConsignmentOption.deliveryItemId)
      .reduce((sum, d) => sum + d.quantity, 0);
    const remaining = selectedConsignmentOption.openQuantity - alreadyUsedQty;

    if (!Number.isInteger(qty) || qty <= 0 || qty > remaining) {
      toast.error(`Quantidade inválida (disponível em aberto: ${remaining}).`);
      return;
    }

    const finalPrice = Number(draftFinalPrice || 0);
    if (Number.isNaN(finalPrice) || finalPrice < 0) {
      toast.error("Preço final inválido.");
      return;
    }

    const unitText = selectedConsignmentOption.unitCode
      ? ` [${selectedConsignmentOption.unitCode}${selectedConsignmentOption.imei ? ` / ${selectedConsignmentOption.imei}` : ""}]`
      : "";

    setDraftItems((prev) => [
      ...prev,
      {
        key: `${selectedConsignmentOption.deliveryItemId}-${Date.now()}`,
        deliveryItemId: selectedConsignmentOption.deliveryItemId,
        variantId: selectedConsignmentOption.variantId,
        unitId: selectedConsignmentOption.unitId,
        label: `${selectedConsignmentOption.deliveryCode} · ${selectedConsignmentOption.productName} (${selectedConsignmentOption.variantName})${unitText}`,
        quantity: qty,
        finalUnitPriceMzn: finalPrice,
        liquidationUnitPriceMzn: selectedConsignmentOption.agreedLiquidationPriceMzn,
      },
    ]);
    setSelectedDeliveryItemId("");
    setDraftQty("1");
  };

  const handleAddDirectLine = () => {
    if (!selectedDirectVariant) {
      toast.error("Selecione uma variante disponível.");
      return;
    }

    const finalPrice = Number(draftFinalPrice || 0);
    if (Number.isNaN(finalPrice) || finalPrice < 0) {
      toast.error("Preço final inválido.");
      return;
    }

    if (selectedDirectVariant.trackingType === "unit") {
      const unit = availableDirectUnits.find((u) => u.id === selectedDirectUnitId);
      if (!unit) {
        toast.error("Selecione a unidade física (IMEI / Série).");
        return;
      }
      setDraftItems((prev) => [
        ...prev,
        {
          key: `${selectedDirectVariant.id}-${unit.id}`,
          deliveryItemId: null,
          variantId: selectedDirectVariant.id,
          unitId: unit.id,
          label: `${selectedDirectVariant.productName} · ${selectedDirectVariant.variantName} [${unit.unitCode}]`,
          quantity: 1,
          finalUnitPriceMzn: finalPrice,
          liquidationUnitPriceMzn: finalPrice,
        },
      ]);
      setSelectedDirectUnitId("");
      return;
    }

    const qty = Number(draftQty || 0);
    const usedQty = draftItems
      .filter((d) => d.variantId === selectedDirectVariant.id)
      .reduce((sum, d) => sum + d.quantity, 0);
    const remaining = selectedDirectVariant.stockAvailable - usedQty;
    if (!Number.isInteger(qty) || qty <= 0 || qty > remaining) {
      toast.error(`Stock disponível insuficiente (restam ${remaining}).`);
      return;
    }

    setDraftItems((prev) => [
      ...prev,
      {
        key: `${selectedDirectVariant.id}-${Date.now()}`,
        deliveryItemId: null,
        variantId: selectedDirectVariant.id,
        unitId: null,
        label: `${selectedDirectVariant.productName} · ${selectedDirectVariant.variantName} (${selectedDirectVariant.sku})`,
        quantity: qty,
        finalUnitPriceMzn: finalPrice,
        liquidationUnitPriceMzn: finalPrice,
      },
    ]);
    setDraftQty("1");
  };

  const draftTotalFinal = draftItems.reduce(
    (sum, i) => sum + i.quantity * i.finalUnitPriceMzn,
    0,
  );
  const draftTotalLiquidation = draftItems.reduce(
    (sum, i) => sum + i.quantity * i.liquidationUnitPriceMzn,
    0,
  );

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (channel === "consignment" && !resellerId) {
      toast.error("Selecione o revendedor.");
      return;
    }
    if (draftItems.length === 0) {
      toast.error("Adicione pelo menos um item à venda.");
      return;
    }
    recordMutation.mutate();
  };

  const sales = salesQuery.data ?? [];
  const filteredSales = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    return sales.filter((s) => {
      if (channelFilter !== "all" && s.channel !== channelFilter) return false;
      if (!query) return true;
      return (
        s.saleCode.toLowerCase().includes(query) ||
        (s.resellerName ?? "").toLowerCase().includes(query) ||
        (s.customerName ?? "").toLowerCase().includes(query) ||
        s.items.some(
          (i) =>
            i.productName.toLowerCase().includes(query) ||
            i.variantSku.toLowerCase().includes(query) ||
            (i.unitCode ?? "").toLowerCase().includes(query),
        )
      );
    });
  }, [sales, channelFilter, searchTerm]);

  const totalFinalSales = sales.reduce((sum, s) => sum + s.totalFinalPriceMzn, 0);
  const totalLiquidationSales = sales.reduce((sum, s) => sum + s.totalLiquidationDueMzn, 0);
  const totalResellerMargin = Math.max(0, totalFinalSales - totalLiquidationSales);

  return (
    <div className="space-y-6">
      <div className="sc-page-heading">
        <div>
          <div className="sc-eyebrow">OPERAÇÕES</div>
          <h1 className="sc-page-title">Vendas</h1>
          <p className="sc-page-description">
            Registe vendas de consignação ou diretas na loja, separando o preço final da liquidação
            devida à loja.
          </p>
        </div>
        <Button onClick={() => setShowCreateForm((prev) => !prev)} size="sm" type="button">
          <Plus className="h-4 w-4" />
          <span>{showCreateForm ? "Fechar formulário" : "Registar venda"}</span>
        </Button>
      </div>

      <section className="sc-metrics-grid" aria-label="Resumo de vendas">
        <article className="sc-card sc-metric-card">
          <div className="sc-metric-top">
            <div className="sc-metric-label">Vendas registadas</div>
            <div className="sc-metric-icon sc-tone-blue">
              <ShoppingCart aria-hidden="true" size={15} />
            </div>
          </div>
          <div className="sc-metric-value">{sales.length}</div>
          <div className="sc-metric-note">Transações concluídas</div>
        </article>
        <article className="sc-card sc-metric-card">
          <div className="sc-metric-top">
            <div className="sc-metric-label">Preço final vendido</div>
            <div className="sc-metric-icon sc-tone-slate">
              <Store aria-hidden="true" size={15} />
            </div>
          </div>
          <div className="sc-metric-value">{formatMzn(totalFinalSales)}</div>
          <div className="sc-metric-note">Valor total ao consumidor</div>
        </article>
        <article className="sc-card sc-metric-card">
          <div className="sc-metric-top">
            <div className="sc-metric-label">Liquidação devida à loja</div>
            <div className="sc-metric-icon sc-tone-green">
              <WalletCards aria-hidden="true" size={15} />
            </div>
          </div>
          <div className="sc-metric-value">{formatMzn(totalLiquidationSales)}</div>
          <div className="sc-metric-note">Base financeira a receber</div>
        </article>
        <article className="sc-card sc-metric-card">
          <div className="sc-metric-top">
            <div className="sc-metric-label">Margem de revendedores</div>
            <div className="sc-metric-icon sc-tone-amber">
              <Truck aria-hidden="true" size={15} />
            </div>
          </div>
          <div className="sc-metric-value">{formatMzn(totalResellerMargin)}</div>
          <div className="sc-metric-note">Diferença sobre liquidação</div>
        </article>
      </section>

      {showCreateForm && (
        <section className="sc-card sc-panel space-y-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="sc-panel-title">Registar nova venda</h2>
              <p className="sc-panel-description">
                Atualiza o stock e apura automaticamente o valor devido à loja.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-muted p-1">
              <button
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  channel === "consignment"
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground"
                }`}
                onClick={() => handleChannelChange("consignment")}
                type="button"
              >
                Consignação
              </button>
              <button
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  channel === "direct"
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground"
                }`}
                onClick={() => handleChannelChange("direct")}
                type="button"
              >
                Venda direta
              </button>
            </div>
          </div>

          <form className="space-y-4" onSubmit={handleSubmit}>
            <div className="grid gap-4 sm:grid-cols-3">
              {channel === "consignment" && (
                <div className="space-y-1.5">
                  <Label htmlFor="sale-reseller">Revendedor</Label>
                  <select
                    className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
                    id="sale-reseller"
                    onChange={(e) => {
                      setResellerId(e.target.value);
                      setDraftItems([]);
                      setSelectedDeliveryItemId("");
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
              )}
              <div className="space-y-1.5">
                <Label htmlFor="sale-cust-name">Cliente final (opcional)</Label>
                <Input
                  id="sale-cust-name"
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Nome do comprador"
                  value={customerName}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="sale-cust-phone">Contacto do cliente (opcional)</Label>
                <Input
                  id="sale-cust-phone"
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="+258 84 ..."
                  value={customerPhone}
                />
              </div>
            </div>

            <div className="rounded-xl border border-border bg-muted/20 p-4 space-y-3">
              {channel === "consignment" ? (
                <div className="grid gap-3 sm:grid-cols-12">
                  <div className="space-y-1.5 sm:col-span-6">
                    <Label htmlFor="sale-con-item">Equipamento / lote em consignação</Label>
                    <select
                      className="flex h-9 w-full rounded-md border border-input bg-card px-3 py-1 text-sm shadow-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
                      disabled={!resellerId}
                      id="sale-con-item"
                      onChange={(e) => {
                        const id = e.target.value;
                        setSelectedDeliveryItemId(id);
                        const opt = resellerOpenItems.find((x) => x.deliveryItemId === id);
                        setDraftFinalPrice(
                          opt
                            ? String(opt.suggestedSalePriceMzn ?? opt.agreedLiquidationPriceMzn)
                            : "0",
                        );
                        setDraftQty("1");
                      }}
                      value={selectedDeliveryItemId}
                    >
                      <option value="">
                        {resellerId
                          ? resellerOpenItems.length > 0
                            ? "Selecione o item vendido..."
                            : "Este revendedor não tem itens em aberto"
                          : "Escolha primeiro o revendedor"}
                      </option>
                      {resellerOpenItems.map((i) => (
                        <option key={i.deliveryItemId} value={i.deliveryItemId}>
                          {i.deliveryCode} · {i.productName} ({i.variantName})
                          {i.unitCode ? ` · ${i.unitCode}` : ` · Qtd aberta: ${i.openQuantity}`} ·
                          Liq: {formatMzn(i.agreedLiquidationPriceMzn)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="sale-con-qty">Qtd</Label>
                    <Input
                      disabled={!selectedConsignmentOption || Boolean(selectedConsignmentOption.unitId)}
                      id="sale-con-qty"
                      max={selectedConsignmentOption?.openQuantity ?? 1}
                      min="1"
                      onChange={(e) => setDraftQty(e.target.value)}
                      type="number"
                      value={draftQty}
                    />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="sale-con-final">Preço final (MT)</Label>
                    <Input
                      disabled={!selectedConsignmentOption}
                      id="sale-con-final"
                      min="0"
                      onChange={(e) => setDraftFinalPrice(e.target.value)}
                      step="0.01"
                      type="number"
                      value={draftFinalPrice}
                    />
                  </div>
                  <div className="flex items-end sm:col-span-2">
                    <Button
                      className="w-full"
                      onClick={handleAddConsignmentLine}
                      size="sm"
                      type="button"
                      variant="secondary"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Adicionar</span>
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-12">
                  <div className="space-y-1.5 sm:col-span-5">
                    <Label htmlFor="sale-dir-var">Produto / Variante em loja</Label>
                    <select
                      className="flex h-9 w-full rounded-md border border-input bg-card px-3 py-1 text-sm shadow-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
                      id="sale-dir-var"
                      onChange={(e) => {
                        const id = e.target.value;
                        setSelectedDirectVariantId(id);
                        setSelectedDirectUnitId("");
                        const v = options?.directVariants.find((x) => x.id === id);
                        setDraftFinalPrice(
                          v ? String(v.suggestedSalePriceMzn ?? v.liquidationPriceMzn) : "0",
                        );
                        setDraftQty("1");
                      }}
                      value={selectedDirectVariantId}
                    >
                      <option value="">Selecione uma variante disponível...</option>
                      {(options?.directVariants ?? []).map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.productName} — {v.variantName} ({v.sku}) · Disp: {v.stockAvailable}
                        </option>
                      ))}
                    </select>
                  </div>

                  {selectedDirectVariant?.trackingType === "unit" ? (
                    <div className="space-y-1.5 sm:col-span-3">
                      <Label htmlFor="sale-dir-unit">Unidade</Label>
                      <select
                        className="flex h-9 w-full rounded-md border border-input bg-card px-3 py-1 text-sm shadow-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
                        id="sale-dir-unit"
                        onChange={(e) => setSelectedDirectUnitId(e.target.value)}
                        value={selectedDirectUnitId}
                      >
                        <option value="">Selecione...</option>
                        {availableDirectUnits.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.unitCode}
                            {u.imei ? ` · ${u.imei}` : ""}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <div className="space-y-1.5 sm:col-span-3">
                      <Label htmlFor="sale-dir-qty">Quantidade</Label>
                      <Input
                        disabled={!selectedDirectVariant}
                        id="sale-dir-qty"
                        min="1"
                        onChange={(e) => setDraftQty(e.target.value)}
                        type="number"
                        value={draftQty}
                      />
                    </div>
                  )}

                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="sale-dir-price">Preço (MT)</Label>
                    <Input
                      disabled={!selectedDirectVariant}
                      id="sale-dir-price"
                      min="0"
                      onChange={(e) => setDraftFinalPrice(e.target.value)}
                      step="0.01"
                      type="number"
                      value={draftFinalPrice}
                    />
                  </div>
                  <div className="flex items-end sm:col-span-2">
                    <Button
                      className="w-full"
                      onClick={handleAddDirectLine}
                      size="sm"
                      type="button"
                      variant="secondary"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Adicionar</span>
                    </Button>
                  </div>
                </div>
              )}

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
                          Qtd: {item.quantity} · Preço final:{" "}
                          {formatMzn(item.finalUnitPriceMzn * item.quantity)} · Liquidação loja:{" "}
                          <strong className="text-foreground">
                            {formatMzn(item.liquidationUnitPriceMzn * item.quantity)}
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
                  <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs font-semibold">
                    <span>Preço final total: {formatMzn(draftTotalFinal)}</span>
                    <span>Liquidação devida à loja: {formatMzn(draftTotalLiquidation)}</span>
                  </div>
                </div>
              )}
            </div>

            <div className="grid gap-4 rounded-xl border border-border p-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="sale-init-pay">Pagamento recebido no ato (MT)</Label>
                <Input
                  id="sale-init-pay"
                  min="0"
                  onChange={(e) => setInitialPaymentMzn(e.target.value)}
                  step="0.01"
                  type="number"
                  value={initialPaymentMzn}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="sale-pay-method">Método de pagamento</Label>
                <select
                  className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
                  id="sale-pay-method"
                  onChange={(e) => {
                    const next = e.target.value as PaymentMethod;
                    setPaymentMethod(next);
                    if (next === "cash") {
                      clearUploadedPhotos(paymentProofPhotos, setPaymentProofPhotos);
                    }
                  }}
                  value={paymentMethod}
                >
                  {(Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[]).map((m) => (
                    <option key={m} value={m}>
                      {PAYMENT_METHOD_LABELS[m]}
                    </option>
                  ))}
                </select>
              </div>
              {paymentMethod !== "cash" && (
                <div className="sm:col-span-2">
                  <MultiPhotoPicker
                    description={`Envie uma ou mais fotos do comprovativo (${PAYMENT_METHOD_LABELS[paymentMethod]}) sem precisar digitar IDs de transação.`}
                    onFilesPicked={(files) =>
                      void uploadPhotoBatch({
                        fileList: files,
                        folder: "payments",
                        existingCount: paymentProofPhotos.length,
                        appendPhotos: (items) => setPaymentProofPhotos((prev) => [...prev, ...items]),
                        setUploading: setUploadingPaymentProof,
                        successLabel: "confirmação de pagamento",
                      })
                    }
                    onRemovePhoto={(path) => removeUploadedPhoto(path, setPaymentProofPhotos)}
                    photos={paymentProofPhotos}
                    title="Comprovativo de pagamento (fotos)"
                    uploading={uploadingPaymentProof}
                  />
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sale-notes">Observações (opcional)</Label>
              <Input
                id="sale-notes"
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Detalhes adicionais da venda"
                value={notes}
              />
            </div>

            <div className="flex justify-end gap-2">
              <Button
                onClick={() => {
                  clearUploadedPhotos(paymentProofPhotos, setPaymentProofPhotos);
                  setShowCreateForm(false);
                }}
                type="button"
                variant="outline"
              >
                Cancelar
              </Button>
              <Button
                disabled={recordMutation.isPending || uploadingPaymentProof}
                type="submit"
              >
                {recordMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>Concluir venda</span>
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
              placeholder="Pesquisar por código VND, revendedor, cliente, SKU ou unidade..."
              value={searchTerm}
            />
          </div>
          <select
            className="flex h-9 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring sm:w-52"
            onChange={(e) => setChannelFilter(e.target.value as "all" | SaleChannel)}
            value={channelFilter}
          >
            <option value="all">Todos os canais</option>
            <option value="consignment">Consignação</option>
            <option value="direct">Venda direta</option>
          </select>
        </div>

        {salesQuery.isLoading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>A carregar vendas...</span>
          </div>
        ) : filteredSales.length === 0 ? (
          <div className="py-10 text-center">
            <p className="text-sm font-medium text-foreground">Nenhuma venda registada</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Registe vendas de consignação ou diretas para apurar a liquidação devida à loja.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredSales.map((sale) => (
              <article className="rounded-xl border border-border p-4 space-y-2.5" key={sale.id}>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-bold text-foreground">
                        {sale.saleCode}
                      </span>
                      <Badge variant={sale.channel === "consignment" ? "secondary" : "outline"}>
                        {SALE_CHANNEL_LABELS[sale.channel]}
                      </Badge>
                      {sale.paymentMethod && (
                        <Badge variant="outline">
                          {PAYMENT_METHOD_LABELS[sale.paymentMethod]}
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {sale.resellerName ? `Revendedor: ${sale.resellerName}` : "Venda direta em loja"}
                      {sale.customerName ? ` · Cliente: ${sale.customerName}` : ""}
                      {" · "}
                      {new Date(sale.soldAt).toLocaleString("pt-MZ")}
                    </p>
                    <PhotoLinks
                      fallbackUrl={sale.photoUrl}
                      singleLabel="Ver foto do produto vendido"
                      urls={sale.photoUrls}
                    />
                    <PhotoLinks
                      fallbackUrl={null}
                      multiPrefix="Comprovativo"
                      singleLabel="Ver comprovativo de pagamento"
                      urls={sale.paymentProofUrls}
                    />
                  </div>
                  <div className="text-left text-xs sm:text-right">
                    <div className="text-muted-foreground">
                      Final: {formatMzn(sale.totalFinalPriceMzn)}
                    </div>
                    <div className="text-sm font-bold text-foreground">
                      Liquidação loja: {formatMzn(sale.totalLiquidationDueMzn)}
                    </div>
                    {sale.paidAmountMzn > 0 && (
                      <div className="text-[11px] text-muted-foreground">
                        Pago no ato: {formatMzn(sale.paidAmountMzn)}
                      </div>
                    )}
                  </div>
                </div>
                <div className="divide-y divide-border rounded-lg border border-border/70 bg-muted/20">
                  {sale.items.map((item) => (
                    <div
                      className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                      key={item.id}
                    >
                      <div className="min-w-0">
                        <span className="font-medium text-foreground">
                          {item.productName} · {item.variantName}
                        </span>{" "}
                        <span className="font-mono text-[11px] text-muted-foreground">
                          ({item.variantSku})
                        </span>
                        {item.unitCode && (
                          <span className="ml-2 text-[11px] text-muted-foreground">
                            [{item.unitCode}]
                          </span>
                        )}
                      </div>
                      <span className="shrink-0 font-semibold text-foreground">
                        {item.quantity} × {formatMzn(item.liquidationUnitPriceMzn)}
                      </span>
                    </div>
                  ))}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
