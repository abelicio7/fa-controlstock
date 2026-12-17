import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Boxes, Edit3, Layers, Loader2, Package, Plus, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LabelCaptureTools } from "@/components/LabelCaptureTools";
import { useAuth } from "@/lib/auth-context";
import {
  formatMzn,
  TRACKING_TYPE_LABELS,
  type ProductRecord,
  type ProductVariantRecord,
  type TrackingType,
} from "@/lib/catalog";
import type { ExtractedLabelResult } from "@/lib/vision";
import {
  deleteProductFn,
  listCatalogFn,
  listCategoriesFn,
  upsertProductFn,
  upsertVariantFn,
} from "@/server/catalog.functions";

type DraftVariantUnit = {
  key: string;
  unitCode: string;
  imei: string;
  serialNumber: string;
  conditionNotes: string;
};

export function ProductsSection({ onOpenInventory }: { onOpenInventory: () => void }) {
  const { role } = useAuth();
  const queryClient = useQueryClient();

  const [searchTerm, setSearchTerm] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");

  // Product form state
  const [showProductForm, setShowProductForm] = useState(false);
  const [editingProduct, setEditingProduct] = useState<ProductRecord | null>(null);
  const [productName, setProductName] = useState("");
  const [productBrand, setProductBrand] = useState("");
  const [productModel, setProductModel] = useState("");
  const [productCategoryId, setProductCategoryId] = useState("");
  const [productTrackingType, setProductTrackingType] = useState<TrackingType>("unit");
  const [productMinStockAlert, setProductMinStockAlert] = useState("0");
  const [productDescription, setProductDescription] = useState("");
  const [productActive, setProductActive] = useState(true);

  // Variant form state
  const [variantTargetProduct, setVariantTargetProduct] = useState<ProductRecord | null>(null);
  const [editingVariant, setEditingVariant] = useState<ProductVariantRecord | null>(null);
  const [sku, setSku] = useState("");
  const [variantName, setVariantName] = useState("");
  const [color, setColor] = useState("");
  const [storage, setStorage] = useState("");
  const [condition, setCondition] = useState("");
  const [costPriceMzn, setCostPriceMzn] = useState("0");
  const [liquidationPriceMzn, setLiquidationPriceMzn] = useState("0");
  const [suggestedSalePriceMzn, setSuggestedSalePriceMzn] = useState("");
  const [minStockAlert, setMinStockAlert] = useState("0");
  const [variantActive, setVariantActive] = useState(true);
  const [initialStockQuantity, setInitialStockQuantity] = useState("0");
  const [draftUnits, setDraftUnits] = useState<DraftVariantUnit[]>([]);
  const [draftUnitCode, setDraftUnitCode] = useState("");
  const [draftUnitImei, setDraftUnitImei] = useState("");
  const [draftUnitSerial, setDraftUnitSerial] = useState("");
  const [draftUnitNotes, setDraftUnitNotes] = useState("");

  const categoriesQuery = useQuery({
    queryKey: ["catalog-categories"],
    queryFn: () => listCategoriesFn(),
  });

  const catalogQuery = useQuery({
    queryKey: ["catalog-products"],
    queryFn: () => listCatalogFn(),
  });

  const invalidateAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["catalog-products"] }),
      queryClient.invalidateQueries({ queryKey: ["catalog-categories"] }),
      queryClient.invalidateQueries({ queryKey: ["inventory-data"] }),
      queryClient.invalidateQueries({ queryKey: ["consignment-options"] }),
      queryClient.invalidateQueries({ queryKey: ["sale-options"] }),
      queryClient.invalidateQueries({ queryKey: ["operational-alerts"] }),
      queryClient.invalidateQueries({ queryKey: ["dashboard-summary"] }),
    ]);
  };

  const saveProductMutation = useMutation({
    mutationFn: () =>
      upsertProductFn({
        data: {
          ...(editingProduct ? { id: editingProduct.id } : {}),
          categoryId: productCategoryId || null,
          name: productName,
          brand: productBrand,
          model: productModel,
          description: productDescription,
          trackingType: productTrackingType,
          minStockAlert:
            productTrackingType === "unit" ? Number(productMinStockAlert || 0) : 0,
          isActive: productActive,
        },
      }),
    onSuccess: async () => {
      toast.success(editingProduct ? "Produto atualizado." : "Produto criado com sucesso.");
      resetProductForm();
      await invalidateAll();
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Erro ao guardar produto.");
    },
  });

  const saveVariantMutation = useMutation({
    mutationFn: () => {
      if (!variantTargetProduct) throw new Error("Produto não selecionado.");

      const pendingUnits = [...draftUnits];
      if (
        variantTargetProduct.trackingType === "unit" &&
        (draftUnitCode.trim() || draftUnitImei.trim() || draftUnitSerial.trim())
      ) {
        const autoCode =
          draftUnitCode.trim() || draftUnitImei.trim() || draftUnitSerial.trim();
        pendingUnits.push({
          key: `inline-${Date.now()}`,
          unitCode: autoCode,
          imei: draftUnitImei.trim(),
          serialNumber: draftUnitSerial.trim(),
          conditionNotes: draftUnitNotes.trim(),
        });
      }

      return upsertVariantFn({
        data: {
          ...(editingVariant ? { id: editingVariant.id } : {}),
          productId: variantTargetProduct.id,
          sku,
          name: variantName,
          color,
          storage,
          condition,
          costPriceMzn: Number(costPriceMzn || 0),
          liquidationPriceMzn: Number(liquidationPriceMzn || 0),
          suggestedSalePriceMzn:
            suggestedSalePriceMzn.trim() === "" ? null : Number(suggestedSalePriceMzn),
          minStockAlert:
            variantTargetProduct.trackingType === "quantity" ? Number(minStockAlert || 0) : 0,
          isActive: variantActive,
          initialUnits:
            variantTargetProduct.trackingType === "unit"
              ? pendingUnits.map((u) => ({
                  unitCode: u.unitCode,
                  imei: u.imei || null,
                  serialNumber: u.serialNumber || null,
                  conditionNotes: u.conditionNotes || null,
                }))
              : [],
          initialStockQuantity:
            !editingVariant && variantTargetProduct.trackingType === "quantity"
              ? Number(initialStockQuantity || 0)
              : 0,
        },
      });
    },
    onSuccess: async () => {
      const hasInlineDraft = Boolean(
        variantTargetProduct?.trackingType === "unit" &&
          (draftUnitCode.trim() || draftUnitImei.trim() || draftUnitSerial.trim()),
      );
      const addedUnitsCount = draftUnits.length + (hasInlineDraft ? 1 : 0);
      if (addedUnitsCount > 0) {
        toast.success(
          editingVariant
            ? `Variante atualizada e ${addedUnitsCount} unidade(s) adicionada(s).`
            : `Variante criada com ${addedUnitsCount} unidade(s) em stock.`,
        );
      } else {
        toast.success(editingVariant ? "Variante atualizada." : "Variante adicionada.");
      }
      resetVariantForm();
      await invalidateAll();
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Erro ao guardar variante.");
    },
  });

  const deleteProductMutation = useMutation({
    mutationFn: (id: string) => deleteProductFn({ data: { id } }),
    onSuccess: async () => {
      toast.success("Produto eliminado.");
      await invalidateAll();
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Erro ao eliminar produto.");
    },
  });

  const resetProductForm = () => {
    setShowProductForm(false);
    setEditingProduct(null);
    setProductName("");
    setProductBrand("");
    setProductModel("");
    setProductCategoryId("");
    setProductTrackingType("unit");
    setProductMinStockAlert("0");
    setProductDescription("");
    setProductActive(true);
  };

  const startCreateProduct = () => {
    resetProductForm();
    setShowProductForm(true);
  };

  const startEditProduct = (product: ProductRecord) => {
    setEditingProduct(product);
    setProductName(product.name);
    setProductBrand(product.brand ?? "");
    setProductModel(product.model ?? "");
    setProductCategoryId(product.categoryId ?? "");
    setProductTrackingType(product.trackingType);
    setProductMinStockAlert(String(product.minStockAlert ?? 0));
    setProductDescription(product.description ?? "");
    setProductActive(product.isActive);
    setShowProductForm(true);
  };

  const resetVariantForm = () => {
    setVariantTargetProduct(null);
    setEditingVariant(null);
    setSku("");
    setVariantName("");
    setColor("");
    setStorage("");
    setCondition("");
    setCostPriceMzn("0");
    setLiquidationPriceMzn("0");
    setSuggestedSalePriceMzn("");
    setMinStockAlert("0");
    setVariantActive(true);
    setInitialStockQuantity("0");
    setDraftUnits([]);
    setDraftUnitCode("");
    setDraftUnitImei("");
    setDraftUnitSerial("");
    setDraftUnitNotes("");
  };

  const startAddVariant = (product: ProductRecord) => {
    resetVariantForm();
    setVariantTargetProduct(product);
  };

  const startEditVariant = (product: ProductRecord, variant: ProductVariantRecord) => {
    setVariantTargetProduct(product);
    setEditingVariant(variant);
    setSku(variant.sku);
    setVariantName(variant.name);
    setColor(variant.attributes["cor"] ?? "");
    setStorage(variant.attributes["capacidade"] ?? "");
    setCondition(variant.attributes["condicao"] ?? "");
    setCostPriceMzn(String(variant.costPriceMzn));
    setLiquidationPriceMzn(String(variant.liquidationPriceMzn));
    setSuggestedSalePriceMzn(
      variant.suggestedSalePriceMzn === null ? "" : String(variant.suggestedSalePriceMzn),
    );
    setMinStockAlert(String(variant.minStockAlert));
    setVariantActive(variant.isActive);
  };

  const products = catalogQuery.data ?? [];
  const categories = categoriesQuery.data ?? [];

  const filteredProducts = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    return products.filter((product) => {
      if (categoryFilter !== "all" && product.categoryId !== categoryFilter) {
        return false;
      }
      if (!query) return true;
      const matchesProduct =
        product.name.toLowerCase().includes(query) ||
        (product.brand ?? "").toLowerCase().includes(query) ||
        (product.model ?? "").toLowerCase().includes(query);
      const matchesVariant = product.variants.some(
        (v) => v.sku.toLowerCase().includes(query) || v.name.toLowerCase().includes(query),
      );
      return matchesProduct || matchesVariant;
    });
  }, [products, categoryFilter, searchTerm]);

  const totalVariants = products.reduce((sum, p) => sum + p.variants.length, 0);
  const totalAvailable = products.reduce(
    (sum, p) => sum + p.variants.reduce((vSum, v) => vSum + v.stockAvailable, 0),
    0,
  );

  const handleProductSubmit = (e: FormEvent) => {
    e.preventDefault();
    saveProductMutation.mutate();
  };

  const handleVariantSubmit = (e: FormEvent) => {
    e.preventDefault();
    saveVariantMutation.mutate();
  };

  const handleAddDraftUnit = () => {
    const code = draftUnitCode.trim() || draftUnitImei.trim() || draftUnitSerial.trim();
    if (!code) {
      toast.error("Indique pelo menos o Código, IMEI ou Nº de Série da unidade.");
      return;
    }
    const duplicate = draftUnits.some(
      (u) =>
        u.unitCode.toLowerCase() === code.toLowerCase() ||
        (draftUnitImei.trim() && u.imei === draftUnitImei.trim()) ||
        (draftUnitSerial.trim() &&
          u.serialNumber.toLowerCase() === draftUnitSerial.trim().toLowerCase()),
    );
    if (duplicate) {
      toast.warning("Esta unidade (Código, IMEI ou Série) já está na lista.");
      return;
    }
    setDraftUnits((prev) => [
      ...prev,
      {
        key: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        unitCode: code,
        imei: draftUnitImei.trim(),
        serialNumber: draftUnitSerial.trim(),
        conditionNotes: draftUnitNotes.trim(),
      },
    ]);
    setDraftUnitCode("");
    setDraftUnitImei("");
    setDraftUnitSerial("");
    setDraftUnitNotes("");
  };

  const handleProductLabelExtracted = (results: ExtractedLabelResult[]) => {
    const first = results[0];
    if (!first) return;
    let filled = 0;
    if (!productName.trim() && first.productName) {
      setProductName(first.productName);
      filled += 1;
    }
    if (!productBrand.trim() && first.brand) {
      setProductBrand(first.brand);
      filled += 1;
    }
    if (!productModel.trim() && first.model) {
      setProductModel(first.model);
      filled += 1;
    }
    if (filled > 0) {
      toast.success("Dados do produto preenchidos a partir da foto.");
    } else {
      toast.info("Foto lida. Complete ou ajuste os campos manualmente se necessário.");
    }
  };

  const handleVariantLabelsExtracted = (results: ExtractedLabelResult[]) => {
    let filledFields = 0;
    const primary = results[0];
    if (primary) {
      if (!color.trim() && primary.color) {
        setColor(primary.color);
        filledFields += 1;
      }
      if (!storage.trim() && primary.storage) {
        setStorage(primary.storage);
        filledFields += 1;
      }
      if (!condition.trim() && primary.condition) {
        setCondition(primary.condition);
        filledFields += 1;
      }
      if (!variantName.trim()) {
        const composed =
          primary.variantNameSuggestion ||
          [primary.storage, primary.color, primary.condition].filter(Boolean).join(" · ");
        if (composed) {
          setVariantName(composed);
          filledFields += 1;
        }
      }
      if (!sku.trim() && primary.skuSuggestion) {
        setSku(primary.skuSuggestion.toUpperCase());
        filledFields += 1;
      }
    }

    let addedUnits = 0;
    if (variantTargetProduct?.trackingType === "unit") {
      setDraftUnits((prev) => {
        const next = [...prev];
        for (const res of results) {
          for (const unit of res.units) {
            const imeiVal = unit.imei?.trim() ?? "";
            const snVal = unit.serialNumber?.trim() ?? "";
            const codeVal = unit.unitCode?.trim() || imeiVal || snVal;
            if (!codeVal) continue;
            const exists = next.some(
              (u) =>
                u.unitCode.toLowerCase() === codeVal.toLowerCase() ||
                (imeiVal && u.imei === imeiVal) ||
                (snVal && u.serialNumber.toLowerCase() === snVal.toLowerCase()),
            );
            if (exists) continue;
            next.push({
              key: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              unitCode: codeVal,
              imei: imeiVal,
              serialNumber: snVal,
              conditionNotes: unit.imei2 ? `IMEI2: ${unit.imei2}` : "",
            });
            addedUnits += 1;
          }
        }
        return next;
      });
    }

    if (addedUnits > 0 || filledFields > 0) {
      toast.success(
        addedUnits > 0
          ? `${addedUnits} unidade(s) extraída(s) da etiqueta${filledFields > 0 ? " e atributos da variante preenchidos" : ""}.`
          : "Atributos da variante preenchidos pela foto.",
      );
    } else {
      toast.warning("Não foram encontrados IMEI, Série ou atributos novos nesta foto.");
    }
  };

  const handleVariantBarcodeDetected = (rawValue: string) => {
    const clean = rawValue.trim();
    if (!clean) return;
    const looksLikeImei = /^\d{15}$/.test(clean);

    if (looksLikeImei) {
      if (draftUnitImei.trim() && draftUnitImei.trim() !== clean) {
        handleAddDraftUnit();
      }
      setDraftUnitImei(clean);
      setDraftUnitCode((prev) => prev.trim() || clean);
      toast.success(`IMEI lido: ${clean}`);
      return;
    }

    if (draftUnitSerial.trim() && draftUnitSerial.trim() !== clean) {
      handleAddDraftUnit();
    }
    setDraftUnitSerial(clean);
    setDraftUnitCode((prev) => prev.trim() || clean);
    toast.success(`Código / Série lido: ${clean}`);
  };

  return (
    <div className="space-y-6">
      <div className="sc-page-heading">
        <div>
          <div className="sc-eyebrow">CATÁLOGO</div>
          <h1 className="sc-page-title">Produtos e variantes</h1>
          <p className="sc-page-description">
            Catálogo de equipamentos, variantes, SKUs e preços de liquidação da loja.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={onOpenInventory} size="sm" type="button" variant="outline">
            <Boxes className="h-4 w-4" />
            <span>Gerir inventário</span>
          </Button>
          <Button
            onClick={showProductForm && !editingProduct ? resetProductForm : startCreateProduct}
            size="sm"
            type="button"
          >
            <Plus className="h-4 w-4" />
            <span>{showProductForm && !editingProduct ? "Fechar" : "Novo produto"}</span>
          </Button>
        </div>
      </div>

      <section className="sc-metrics-grid" aria-label="Resumo do catálogo">
        <article className="sc-card sc-metric-card">
          <div className="sc-metric-top">
            <div className="sc-metric-label">Produtos</div>
            <div className="sc-metric-icon sc-tone-blue">
              <Package aria-hidden="true" size={15} />
            </div>
          </div>
          <div className="sc-metric-value">{products.length}</div>
          <div className="sc-metric-note">Modelos registados</div>
        </article>
        <article className="sc-card sc-metric-card">
          <div className="sc-metric-top">
            <div className="sc-metric-label">Variantes / SKUs</div>
            <div className="sc-metric-icon sc-tone-amber">
              <Layers aria-hidden="true" size={15} />
            </div>
          </div>
          <div className="sc-metric-value">{totalVariants}</div>
          <div className="sc-metric-note">Configurações com preço definido</div>
        </article>
        <article className="sc-card sc-metric-card">
          <div className="sc-metric-top">
            <div className="sc-metric-label">Disponíveis em loja</div>
            <div className="sc-metric-icon sc-tone-green">
              <Boxes aria-hidden="true" size={15} />
            </div>
          </div>
          <div className="sc-metric-value">{totalAvailable}</div>
          <div className="sc-metric-note">Unidades prontas a entregar</div>
        </article>
      </section>

      {showProductForm && (
        <section className="sc-card sc-panel">
          <div className="sc-panel-header">
            <div>
              <h2 className="sc-panel-title">
                {editingProduct ? `Editar produto: ${editingProduct.name}` : "Novo produto"}
              </h2>
              <p className="sc-panel-description">
                Defina se o produto é rastreado por unidade individual (IMEI/Série) ou por
                quantidade.
              </p>
            </div>
          </div>
          <form className="mt-4 grid gap-4 sm:grid-cols-2" onSubmit={handleProductSubmit}>
            {!editingProduct && (
              <div className="sm:col-span-2">
                <LabelCaptureTools
                  allowMultiplePhotos={false}
                  compact
                  onExtracted={handleProductLabelExtracted}
                />
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="prod-name">Nome do produto</Label>
              <Input
                id="prod-name"
                onChange={(e) => setProductName(e.target.value)}
                placeholder="Ex.: iPhone 15 Pro"
                required
                value={productName}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="prod-category">Categoria</Label>
              <select
                className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
                id="prod-category"
                onChange={(e) => setProductCategoryId(e.target.value)}
                value={productCategoryId}
              >
                <option value="">Sem categoria</option>
                {categories
                  .filter((c) => c.isActive || c.id === productCategoryId)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="prod-brand">Marca (opcional)</Label>
              <Input
                id="prod-brand"
                onChange={(e) => setProductBrand(e.target.value)}
                placeholder="Ex.: Apple"
                value={productBrand}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="prod-model">Modelo (opcional)</Label>
              <Input
                id="prod-model"
                onChange={(e) => setProductModel(e.target.value)}
                placeholder="Ex.: A3102"
                value={productModel}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="prod-tracking">Tipo de controlo</Label>
              <select
                className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50"
                disabled={Boolean(editingProduct && editingProduct.variants.length > 0)}
                id="prod-tracking"
                onChange={(e) => setProductTrackingType(e.target.value as TrackingType)}
                value={productTrackingType}
              >
                <option value="unit">{TRACKING_TYPE_LABELS.unit}</option>
                <option value="quantity">{TRACKING_TYPE_LABELS.quantity}</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="prod-active">Estado</Label>
              <select
                className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
                id="prod-active"
                onChange={(e) => setProductActive(e.target.value === "active")}
                value={productActive ? "active" : "inactive"}
              >
                <option value="active">Ativo</option>
                <option value="inactive">Inativo</option>
              </select>
            </div>
            {productTrackingType === "unit" && (
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="prod-min-alert">
                  Alerta de stock baixo do produto (opcional)
                </Label>
                <Input
                  id="prod-min-alert"
                  min="0"
                  onChange={(e) => setProductMinStockAlert(e.target.value)}
                  placeholder="0 = desativado"
                  step="1"
                  type="number"
                  value={productMinStockAlert}
                />
                <p className="text-[11px] text-muted-foreground">
                  Controla o total de unidades disponíveis entre todas as variantes ativas deste produto (0 = sem alerta).
                </p>
              </div>
            )}
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="prod-description">Notas / Descrição (opcional)</Label>
              <Input
                id="prod-description"
                onChange={(e) => setProductDescription(e.target.value)}
                placeholder="Especificações gerais ou observações de catálogo"
                value={productDescription}
              />
            </div>
            <div className="flex justify-end gap-2 sm:col-span-2">
              <Button onClick={resetProductForm} type="button" variant="outline">
                Cancelar
              </Button>
              <Button disabled={saveProductMutation.isPending} type="submit">
                {saveProductMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>{editingProduct ? "Guardar produto" : "Criar produto"}</span>
              </Button>
            </div>
          </form>
        </section>
      )}

      {variantTargetProduct && (
        <section className="sc-card sc-panel">
          <div className="sc-panel-header">
            <div>
              <h2 className="sc-panel-title">
                {editingVariant
                  ? `Editar variante (${editingVariant.sku})`
                  : `Nova variante para ${variantTargetProduct.name}`}
              </h2>
              <p className="sc-panel-description">
                Defina o SKU, atributos e o preço de liquidação devido à loja em Meticais (MZN).
              </p>
            </div>
          </div>
          <form className="mt-4 grid gap-4 sm:grid-cols-3" onSubmit={handleVariantSubmit}>
            <div className="sm:col-span-3">
              <LabelCaptureTools
                contextHint={`${variantTargetProduct.name}${variantTargetProduct.brand ? ` (${variantTargetProduct.brand})` : ""}`}
                onBarcodeDetected={
                  variantTargetProduct.trackingType === "unit"
                    ? handleVariantBarcodeDetected
                    : undefined
                }
                onExtracted={handleVariantLabelsExtracted}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="var-sku">SKU</Label>
              <Input
                id="var-sku"
                onChange={(e) => setSku(e.target.value)}
                placeholder="Ex.: IP15P-256-BLK"
                required
                value={sku}
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="var-name">Designação da variante</Label>
              <Input
                id="var-name"
                onChange={(e) => setVariantName(e.target.value)}
                placeholder="Ex.: 256GB · Preto Titânio · Novo"
                required
                value={variantName}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="var-color">Cor (opcional)</Label>
              <Input
                id="var-color"
                onChange={(e) => setColor(e.target.value)}
                placeholder="Ex.: Preto"
                value={color}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="var-storage">Capacidade / Tamanho (opcional)</Label>
              <Input
                id="var-storage"
                onChange={(e) => setStorage(e.target.value)}
                placeholder="Ex.: 256GB"
                value={storage}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="var-condition">Condição (opcional)</Label>
              <Input
                id="var-condition"
                onChange={(e) => setCondition(e.target.value)}
                placeholder="Ex.: Selado / Grau A"
                value={condition}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="var-cost">Preço de custo (MT)</Label>
              <Input
                id="var-cost"
                min="0"
                onChange={(e) => setCostPriceMzn(e.target.value)}
                required
                step="0.01"
                type="number"
                value={costPriceMzn}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="var-liq">Preço de liquidação loja (MT)</Label>
              <Input
                id="var-liq"
                min="0"
                onChange={(e) => setLiquidationPriceMzn(e.target.value)}
                required
                step="0.01"
                type="number"
                value={liquidationPriceMzn}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="var-sug">Preço venda sugerido (MT)</Label>
              <Input
                id="var-sug"
                min="0"
                onChange={(e) => setSuggestedSalePriceMzn(e.target.value)}
                placeholder="Opcional"
                step="0.01"
                type="number"
                value={suggestedSalePriceMzn}
              />
            </div>
            {variantTargetProduct.trackingType === "quantity" && (
              <div className="space-y-1.5">
                <Label htmlFor="var-min">Alerta de stock mínimo</Label>
                <Input
                  id="var-min"
                  min="0"
                  onChange={(e) => setMinStockAlert(e.target.value)}
                  placeholder="0 = desativado"
                  step="1"
                  type="number"
                  value={minStockAlert}
                />
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="var-active">Estado</Label>
              <select
                className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
                id="var-active"
                onChange={(e) => setVariantActive(e.target.value === "active")}
                value={variantActive ? "active" : "inactive"}
              >
                <option value="active">Ativa</option>
                <option value="inactive">Inativa</option>
              </select>
            </div>
            {!editingVariant && variantTargetProduct.trackingType === "quantity" && (
              <div className="space-y-1.5">
                <Label htmlFor="var-init-qty">Stock inicial disponível (opcional)</Label>
                <Input
                  id="var-init-qty"
                  min="0"
                  onChange={(e) => setInitialStockQuantity(e.target.value)}
                  step="1"
                  type="number"
                  value={initialStockQuantity}
                />
              </div>
            )}

            {variantTargetProduct.trackingType === "unit" && (
              <div className="space-y-3 rounded-xl border border-border bg-muted/20 p-4 sm:col-span-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-foreground">
                      Unidades a registar nesta variante (IMEI / Nº de Série)
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      As fotos ou códigos bipados acima preenchem esta secção automaticamente. Também pode adicionar manualmente.
                    </p>
                  </div>
                  <Badge variant="secondary">{draftUnits.length} na lista</Badge>
                </div>

                <div className="grid gap-2 sm:grid-cols-12">
                  <div className="space-y-1 sm:col-span-3">
                    <Label className="text-[11px]" htmlFor="var-unit-code">
                      Código único
                    </Label>
                    <Input
                      id="var-unit-code"
                      onChange={(e) => setDraftUnitCode(e.target.value)}
                      placeholder="Auto pelo IMEI/SN"
                      value={draftUnitCode}
                    />
                  </div>
                  <div className="space-y-1 sm:col-span-3">
                    <Label className="text-[11px]" htmlFor="var-unit-imei">
                      IMEI
                    </Label>
                    <Input
                      id="var-unit-imei"
                      onChange={(e) => setDraftUnitImei(e.target.value)}
                      placeholder="15 dígitos"
                      value={draftUnitImei}
                    />
                  </div>
                  <div className="space-y-1 sm:col-span-2">
                    <Label className="text-[11px]" htmlFor="var-unit-sn">
                      Nº de Série
                    </Label>
                    <Input
                      id="var-unit-sn"
                      onChange={(e) => setDraftUnitSerial(e.target.value)}
                      placeholder="S/N"
                      value={draftUnitSerial}
                    />
                  </div>
                  <div className="space-y-1 sm:col-span-2">
                    <Label className="text-[11px]" htmlFor="var-unit-notes">
                      Notas
                    </Label>
                    <Input
                      id="var-unit-notes"
                      onChange={(e) => setDraftUnitNotes(e.target.value)}
                      placeholder="Ex.: IMEI2..."
                      value={draftUnitNotes}
                    />
                  </div>
                  <div className="flex items-end sm:col-span-2">
                    <Button
                      className="w-full"
                      onClick={handleAddDraftUnit}
                      size="sm"
                      type="button"
                      variant="secondary"
                    >
                      + Unidade
                    </Button>
                  </div>
                </div>

                {draftUnits.length > 0 && (
                  <div className="divide-y divide-border rounded-lg border border-border bg-card">
                    {draftUnits.map((unit) => (
                      <div
                        className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                        key={unit.key}
                      >
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                          <span className="font-mono font-semibold text-foreground">
                            {unit.unitCode}
                          </span>
                          {unit.imei && (
                            <span className="text-muted-foreground">IMEI: {unit.imei}</span>
                          )}
                          {unit.serialNumber && (
                            <span className="text-muted-foreground">
                              Série: {unit.serialNumber}
                            </span>
                          )}
                          {unit.conditionNotes && (
                            <span className="text-muted-foreground">{unit.conditionNotes}</span>
                          )}
                        </div>
                        <Button
                          onClick={() =>
                            setDraftUnits((prev) => prev.filter((u) => u.key !== unit.key))
                          }
                          size="sm"
                          type="button"
                          variant="ghost"
                        >
                          <Trash2 className="h-3.5 w-3.5 text-destructive" />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="flex items-end justify-end gap-2 sm:col-span-3">
              <Button onClick={resetVariantForm} type="button" variant="outline">
                Cancelar
              </Button>
              <Button disabled={saveVariantMutation.isPending} type="submit">
                {saveVariantMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>{editingVariant ? "Guardar variante" : "Adicionar variante"}</span>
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
              placeholder="Pesquisar por produto, marca, modelo ou SKU..."
              value={searchTerm}
            />
          </div>
          <select
            className="flex h-9 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring sm:w-56"
            onChange={(e) => setCategoryFilter(e.target.value)}
            value={categoryFilter}
          >
            <option value="all">Todas as categorias</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        {catalogQuery.isLoading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>A carregar catálogo...</span>
          </div>
        ) : catalogQuery.isError ? (
          <div className="py-8 text-center text-sm text-destructive">
            {catalogQuery.error instanceof Error
              ? catalogQuery.error.message
              : "Erro ao carregar produtos."}
          </div>
        ) : filteredProducts.length === 0 ? (
          <div className="py-10 text-center">
            <p className="text-sm font-medium text-foreground">Nenhum produto encontrado</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Crie um produto e adicione as respetivas variantes para começar a registar stock.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {filteredProducts.map((product) => {
              const productAvailableTotal = product.variants
                .filter((v) => v.isActive)
                .reduce((sum, v) => sum + v.stockAvailable, 0);
              const isProductLowStock =
                product.trackingType === "unit" &&
                product.isActive &&
                product.minStockAlert > 0 &&
                productAvailableTotal <= product.minStockAlert;

              return (
              <div className="rounded-xl border border-border p-4" key={product.id}>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-foreground">{product.name}</h3>
                      {product.categoryName && (
                        <Badge variant="secondary">{product.categoryName}</Badge>
                      )}
                      <Badge variant="outline">
                        {product.trackingType === "unit" ? "Por unidade (IMEI/Série)" : "Quantidade"}
                      </Badge>
                      {product.trackingType === "unit" && product.variants.length > 0 && (
                        <Badge variant="outline">Disp. total: {productAvailableTotal}</Badge>
                      )}
                      {isProductLowStock && (
                        <Badge variant="destructive">Stock baixo</Badge>
                      )}
                      {!product.isActive && <Badge variant="destructive">Inativo</Badge>}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {[product.brand, product.model, product.description]
                        .filter(Boolean)
                        .join(" · ") || "Sem detalhes adicionais"}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      onClick={() => startAddVariant(product)}
                      size="sm"
                      type="button"
                      variant="outline"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Variante</span>
                    </Button>
                    <Button
                      onClick={() => startEditProduct(product)}
                      size="sm"
                      type="button"
                      variant="ghost"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      <span>Editar</span>
                    </Button>
                    {role === "admin" && product.variants.length === 0 && (
                      <Button
                        disabled={deleteProductMutation.isPending}
                        onClick={() => deleteProductMutation.mutate(product.id)}
                        size="sm"
                        type="button"
                        variant="ghost"
                      >
                        <Trash2 className="h-3.5 w-3.5 text-destructive" />
                      </Button>
                    )}
                  </div>
                </div>

                {product.variants.length === 0 ? (
                  <div className="mt-3 rounded-lg bg-muted/50 px-3 py-2.5 text-xs text-muted-foreground">
                    Nenhuma variante criada ainda. Adicione uma variante com SKU e preço de
                    liquidação para poder dar entrada em stock.
                  </div>
                ) : (
                  <div className="mt-3 divide-y divide-border rounded-lg border border-border/80 bg-muted/20">
                    {product.variants.map((variant) => {
                      const isLowStock =
                        product.trackingType === "quantity" &&
                        variant.minStockAlert > 0 &&
                        variant.stockAvailable <= variant.minStockAlert;
                      return (
                        <div
                          className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                          key={variant.id}
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-xs font-semibold text-foreground">
                                {variant.sku}
                              </span>
                              <span className="text-xs font-medium text-foreground">
                                {variant.name}
                              </span>
                              {!variant.isActive && <Badge variant="destructive">Inativa</Badge>}
                              {isLowStock && <Badge variant="destructive">Stock baixo</Badge>}
                            </div>
                            <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
                              <span>Custo: {formatMzn(variant.costPriceMzn)}</span>
                              <span>
                                Liquidação:{" "}
                                <strong className="text-foreground">
                                  {formatMzn(variant.liquidationPriceMzn)}
                                </strong>
                              </span>
                              {variant.suggestedSalePriceMzn !== null && (
                                <span>
                                  Sugerido: {formatMzn(variant.suggestedSalePriceMzn)}
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-3">
                            <div className="flex flex-wrap gap-1.5 text-[11px]">
                              <Badge variant="outline">Disp: {variant.stockAvailable}</Badge>
                              {variant.stockWithReseller > 0 && (
                                <Badge variant="secondary">
                                  Revend: {variant.stockWithReseller}
                                </Badge>
                              )}
                              {variant.stockPendingInspection > 0 && (
                                <Badge variant="secondary">
                                  Inspec: {variant.stockPendingInspection}
                                </Badge>
                              )}
                              {variant.stockDamaged + variant.stockLost > 0 && (
                                <Badge variant="destructive">
                                  Dan/Perd: {variant.stockDamaged + variant.stockLost}
                                </Badge>
                              )}
                            </div>
                            <Button
                              onClick={() => startEditVariant(product, variant)}
                              size="sm"
                              type="button"
                              variant="ghost"
                            >
                              Editar
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
