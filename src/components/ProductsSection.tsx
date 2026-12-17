import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Boxes, Edit3, Layers, Loader2, Package, Plus, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/lib/auth-context";
import {
  formatMzn,
  TRACKING_TYPE_LABELS,
  type ProductRecord,
  type ProductVariantRecord,
  type TrackingType,
} from "@/lib/catalog";
import {
  deleteProductFn,
  listCatalogFn,
  listCategoriesFn,
  upsertProductFn,
  upsertVariantFn,
} from "@/server/catalog.functions";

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
  const [minStockAlert, setMinStockAlert] = useState("1");
  const [variantActive, setVariantActive] = useState(true);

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
          minStockAlert: Number(minStockAlert || 0),
          isActive: variantActive,
        },
      });
    },
    onSuccess: async () => {
      toast.success(editingVariant ? "Variante atualizada." : "Variante adicionada.");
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
    setMinStockAlert("1");
    setVariantActive(true);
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
            <div className="space-y-1.5">
              <Label htmlFor="var-min">Alerta de stock mínimo</Label>
              <Input
                id="var-min"
                min="0"
                onChange={(e) => setMinStockAlert(e.target.value)}
                step="1"
                type="number"
                value={minStockAlert}
              />
            </div>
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
            <div className="flex items-end justify-end gap-2">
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
            {filteredProducts.map((product) => (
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
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
