import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUpRight,
  Boxes,
  Loader2,
  LogOut,
  Package,
  RotateCcw,
  Search,
  ShoppingCart,
  Trash2,
  Truck,
  UserPlus,
} from "lucide-react";
import { toast } from "sonner";
import {
  clearUploadedPhotos,
  MAX_UPLOAD_PHOTOS,
  MultiPhotoPicker,
  removeUploadedPhoto,
  uploadPhotoBatch,
  type UploadedPhoto,
} from "@/components/MultiPhotoPicker";
import { LabelCaptureTools } from "@/components/LabelCaptureTools";
import { PhotoLinks } from "@/components/PhotoLinks";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/lib/auth-context";
import { formatMzn } from "@/lib/catalog";
import {
  extractIdentifierCandidates,
  findMatchingAvailableUnit,
  findMatchingConsignmentItem,
  findMatchingVariantFallback,
} from "@/lib/device-match";
import { PAYMENT_METHOD_LABELS, type PaymentMethod } from "@/lib/finance";
import { addDaysIsoDate } from "@/lib/integrations";
import type { ExtractedLabelResult } from "@/lib/vision";
import { listCatalogFn } from "@/server/catalog.functions";
import {
  createDeliveryFn,
  listConsignmentOptionsFn,
  listDeliveriesFn,
} from "@/server/deliveries.functions";
import {
  listReturnsFn,
  recordConsignmentReturnFn,
  recordPaymentFn,
} from "@/server/finance.functions";
import { getStoreSettingsFn } from "@/server/operations.functions";
import { upsertResellerFn } from "@/server/resellers.functions";
import { listSaleOptionsFn, listSalesFn, recordSaleFn } from "@/server/sales.functions";

type OperatorTab = "exit" | "return" | "stock";
type ExitMode = "consignment" | "direct_sale" | "consignment_sale";
type PaymentStatusOption = "unpaid" | "partial" | "paid";

type DraftExitLine = {
  key: string;
  variantId: string;
  unitId: string | null;
  deliveryItemId: string | null;
  label: string;
  quantity: number;
  unitPriceMzn: number;
};

function formatActionError(err: unknown, fallback: string): string {
  if (!(err instanceof Error)) return fallback;
  const msg = err.message.trim();
  if (msg.startsWith("[")) {
    try {
      const issues = JSON.parse(msg) as Array<{ message?: string }>;
      const readable = issues
        .map((i) => i.message)
        .filter((m): m is string => Boolean(m))
        .join(" · ");
      if (readable) return readable;
    } catch {
      // Fallback to raw message if not JSON
    }
  }
  return msg || fallback;
}

export function OperatorPortal() {
  const { profile, signOut } = useAuth();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<OperatorTab>("exit");

  // Exit form state
  const [exitMode, setExitMode] = useState<ExitMode>("consignment");
  const [resellerId, setResellerId] = useState("");
  const [showQuickReseller, setShowQuickReseller] = useState(false);
  const [quickResellerName, setQuickResellerName] = useState("");
  const [quickResellerPhone, setQuickResellerPhone] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [exitNotes, setExitNotes] = useState("");

  // Item picker state
  const [selectedVariantId, setSelectedVariantId] = useState("");
  const [selectedUnitId, setSelectedUnitId] = useState("");
  const [selectedDeliveryItemId, setSelectedDeliveryItemId] = useState("");
  const [draftQty, setDraftQty] = useState("1");
  const [draftPrice, setDraftPrice] = useState("0");
  const [draftLines, setDraftLines] = useState<DraftExitLine[]>([]);

  // Payment status state
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatusOption>("unpaid");
  const [partialAmount, setPartialAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("cash");
  const [paymentProofPhotos, setPaymentProofPhotos] = useState<UploadedPhoto[]>([]);
  const [uploadingPaymentProof, setUploadingPaymentProof] = useState(false);

  // Exit photo state
  const [exitPhotos, setExitPhotos] = useState<UploadedPhoto[]>([]);
  const [uploadingExitPhoto, setUploadingExitPhoto] = useState(false);

  // Return form state
  const [retResellerId, setRetResellerId] = useState("");
  const [retDeliveryItemId, setRetDeliveryItemId] = useState("");
  const [retQty, setRetQty] = useState("1");
  const [retReason, setRetReason] = useState("");
  const [retNotes, setRetNotes] = useState("");
  const [retPhotos, setRetPhotos] = useState<UploadedPhoto[]>([]);
  const [uploadingRetPhoto, setUploadingRetPhoto] = useState(false);

  // Stock search state
  const [stockSearch, setStockSearch] = useState("");

  const settingsQuery = useQuery({
    queryKey: ["store-settings"],
    queryFn: () => getStoreSettingsFn(),
  });

  const catalogQuery = useQuery({
    queryKey: ["catalog-products"],
    queryFn: () => listCatalogFn(),
  });

  const consignmentOptionsQuery = useQuery({
    queryKey: ["consignment-options"],
    queryFn: () => listConsignmentOptionsFn(),
  });

  const saleOptionsQuery = useQuery({
    queryKey: ["sale-options"],
    queryFn: () => listSaleOptionsFn(),
  });

  const deliveriesQuery = useQuery({
    queryKey: ["deliveries"],
    queryFn: () => listDeliveriesFn(),
  });

  const salesQuery = useQuery({
    queryKey: ["sales"],
    queryFn: () => listSalesFn(),
  });

  const returnsQuery = useQuery({
    queryKey: ["consignment-returns"],
    queryFn: () => listReturnsFn(),
  });

  const invalidateAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["catalog-products"] }),
      queryClient.invalidateQueries({ queryKey: ["consignment-options"] }),
      queryClient.invalidateQueries({ queryKey: ["sale-options"] }),
      queryClient.invalidateQueries({ queryKey: ["deliveries"] }),
      queryClient.invalidateQueries({ queryKey: ["sales"] }),
      queryClient.invalidateQueries({ queryKey: ["consignment-returns"] }),
      queryClient.invalidateQueries({ queryKey: ["resellers"] }),
      queryClient.invalidateQueries({ queryKey: ["dashboard-summary"] }),
    ]);
  };

  const quickResellerMutation = useMutation({
    mutationFn: () => {
      const fullName = quickResellerName.trim();
      const phone = quickResellerPhone.trim();
      if (fullName.length < 2) {
        throw new Error("Indique o nome completo do revendedor (mínimo 2 caracteres).");
      }
      if (phone.length < 3) {
        throw new Error("Indique o telefone principal do revendedor.");
      }
      return upsertResellerFn({
        data: {
          fullName,
          phone,
          creditLimitMzn: null,
          isActive: true,
        },
      });
    },
    onSuccess: async (created) => {
      toast.success(`Revendedor ${created.full_name} adicionado.`);
      setResellerId(created.id);
      setQuickResellerName("");
      setQuickResellerPhone("");
      setShowQuickReseller(false);
      await invalidateAll();
    },
    onError: (err) => {
      toast.error(formatActionError(err, "Erro ao registar revendedor."));
    },
  });

  const submitExitMutation = useMutation({
    mutationFn: async () => {
      if (draftLines.length === 0) {
        throw new Error("Adicione pelo menos um produto à saída.");
      }
      const totalValue = draftLines.reduce((sum, l) => sum + l.quantity * l.unitPriceMzn, 0);
      const paidAmount =
        paymentStatus === "paid"
          ? totalValue
          : paymentStatus === "partial"
            ? Number(partialAmount || 0)
            : 0;

      if (paymentStatus === "partial" && (paidAmount <= 0 || paidAmount >= totalValue)) {
        throw new Error("No pagamento parcial, indique um valor maior que 0 e menor que o total.");
      }

      const exitPhotoPaths = exitPhotos.map((p) => p.path);
      const paymentProofPaths =
        paymentStatus !== "unpaid" && paymentMethod !== "cash"
          ? paymentProofPhotos.map((p) => p.path)
          : [];

      if (exitMode === "consignment") {
        if (!resellerId) throw new Error("Selecione o revendedor que levou o produto.");
        const defaultDays = settingsQuery.data?.defaultConsignmentDays ?? 14;
        const created = await createDeliveryFn({
          data: {
            resellerId,
            expectedReturnAt: addDaysIsoDate(defaultDays),
            notes: exitNotes || null,
            photoPath: exitPhotoPaths[0] ?? null,
            photoPaths: exitPhotoPaths,
            items: draftLines.map((l) => ({
              variantId: l.variantId,
              unitId: l.unitId,
              quantity: l.quantity,
              agreedLiquidationPriceMzn: l.unitPriceMzn,
            })),
          },
        });

        if (paidAmount > 0) {
          await recordPaymentFn({
            data: {
              resellerId,
              amountMzn: paidAmount,
              method: paymentMethod,
              reference: null,
              proofPhotoPaths: paymentProofPaths,
              notes: `Adiantamento na entrega ${created.deliveryCode}`,
            },
          });
        }

        return `Saída em consignação ${created.deliveryCode} registada.`;
      }

      if (exitMode === "consignment_sale") {
        if (!resellerId) throw new Error("Selecione o revendedor.");
        const created = await recordSaleFn({
          data: {
            channel: "consignment",
            resellerId,
            customerName: customerName || null,
            customerPhone: customerPhone || null,
            notes: exitNotes || null,
            initialPaymentMzn: paidAmount,
            paymentMethod,
            paymentReference: null,
            paymentProofPaths,
            photoPath: exitPhotoPaths[0] ?? null,
            photoPaths: exitPhotoPaths,
            items: draftLines.map((l) => ({
              deliveryItemId: l.deliveryItemId,
              variantId: l.variantId,
              unitId: l.unitId,
              quantity: l.quantity,
              finalUnitPriceMzn: l.unitPriceMzn,
            })),
          },
        });
        return `Venda de consignação ${created.saleCode} registada.`;
      }

      const created = await recordSaleFn({
        data: {
          channel: "direct",
          resellerId: null,
          customerName: customerName || null,
          customerPhone: customerPhone || null,
          notes: exitNotes || null,
          initialPaymentMzn: paidAmount,
          paymentMethod,
          paymentReference: null,
          paymentProofPaths,
          photoPath: exitPhotoPaths[0] ?? null,
          photoPaths: exitPhotoPaths,
          items: draftLines.map((l) => ({
            deliveryItemId: null,
            variantId: l.variantId,
            unitId: l.unitId,
            quantity: l.quantity,
            finalUnitPriceMzn: l.unitPriceMzn,
          })),
        },
      });
      return `Venda direta ${created.saleCode} registada.`;
    },
    onSuccess: async (msg) => {
      toast.success(msg);
      setDraftLines([]);
      setExitNotes("");
      setCustomerName("");
      setCustomerPhone("");
      setPaymentStatus("unpaid");
      setPartialAmount("");
      clearUploadedPhotos(paymentProofPhotos, setPaymentProofPhotos);
      clearUploadedPhotos(exitPhotos, setExitPhotos);
      await invalidateAll();
    },
    onError: (err) => {
      toast.error(formatActionError(err, "Erro ao registar saída."));
    },
  });

  const submitReturnMutation = useMutation({
    mutationFn: () => {
      const retPhotoPaths = retPhotos.map((p) => p.path);
      return recordConsignmentReturnFn({
        data: {
          deliveryItemId: retDeliveryItemId,
          quantity: Number(retQty || 1),
          reason: retReason,
          notes: retNotes || null,
          photoPath: retPhotoPaths[0] ?? null,
          photoPaths: retPhotoPaths,
        },
      });
    },
    onSuccess: async (res) => {
      toast.success(`Devolução ${res.returnCode} enviada para o administrador.`);
      setRetDeliveryItemId("");
      setRetQty("1");
      setRetReason("");
      setRetNotes("");
      clearUploadedPhotos(retPhotos, setRetPhotos);
      await invalidateAll();
    },
    onError: (err) => {
      toast.error(formatActionError(err, "Erro ao registar devolução."));
    },
  });

  const consignmentOpts = consignmentOptionsQuery.data;
  const saleOpts = saleOptionsQuery.data;

  const selectedStoreVariant = useMemo(
    () => consignmentOpts?.variants.find((v) => v.id === selectedVariantId) ?? null,
    [consignmentOpts, selectedVariantId],
  );

  const availableUnitsForStoreVariant = useMemo(() => {
    if (!consignmentOpts || !selectedStoreVariant || selectedStoreVariant.trackingType !== "unit") {
      return [];
    }
    const usedIds = new Set(draftLines.map((l) => l.unitId).filter((id): id is string => Boolean(id)));
    return consignmentOpts.availableUnits.filter(
      (u) => u.variantId === selectedStoreVariant.id && !usedIds.has(u.id),
    );
  }, [consignmentOpts, selectedStoreVariant, draftLines]);

  const openConsignmentItemsForReseller = useMemo(() => {
    if (!saleOpts || !resellerId) return [];
    const usedIds = new Set(
      draftLines.map((l) => l.deliveryItemId).filter((id): id is string => Boolean(id)),
    );
    return saleOpts.openConsignmentItems.filter(
      (i) => i.resellerId === resellerId && (!i.unitId || !usedIds.has(i.deliveryItemId)),
    );
  }, [saleOpts, resellerId, draftLines]);

  const selectedOpenConsignmentItem = useMemo(
    () =>
      openConsignmentItemsForReseller.find((i) => i.deliveryItemId === selectedDeliveryItemId) ??
      null,
    [openConsignmentItemsForReseller, selectedDeliveryItemId],
  );

  const returnOpenItemsForReseller = useMemo(() => {
    if (!saleOpts || !retResellerId) return [];
    return saleOpts.openConsignmentItems.filter((i) => i.resellerId === retResellerId);
  }, [saleOpts, retResellerId]);

  const selectedReturnOpenItem = useMemo(
    () =>
      returnOpenItemsForReseller.find((i) => i.deliveryItemId === retDeliveryItemId) ?? null,
    [returnOpenItemsForReseller, retDeliveryItemId],
  );

  const handleExitModeChange = (nextMode: ExitMode) => {
    setExitMode(nextMode);
    setDraftLines([]);
    setSelectedVariantId("");
    setSelectedUnitId("");
    setSelectedDeliveryItemId("");
    setDraftQty("1");
    setDraftPrice("0");
    setPaymentStatus(nextMode === "consignment" ? "unpaid" : "paid");
    if (nextMode === "consignment") {
      clearUploadedPhotos(paymentProofPhotos, setPaymentProofPhotos);
    }
  };

  const handleAddLine = () => {
    if (exitMode === "consignment_sale") {
      if (!selectedOpenConsignmentItem) {
        toast.error("Selecione o item em consignação.");
        return;
      }
      const qty = selectedOpenConsignmentItem.unitId ? 1 : Number(draftQty || 0);
      if (qty <= 0 || qty > selectedOpenConsignmentItem.openQuantity) {
        toast.error("Quantidade inválida.");
        return;
      }
      const price = Number(draftPrice || 0);
      setDraftLines((prev) => [
        ...prev,
        {
          key: `${selectedOpenConsignmentItem.deliveryItemId}-${Date.now()}`,
          variantId: selectedOpenConsignmentItem.variantId,
          unitId: selectedOpenConsignmentItem.unitId,
          deliveryItemId: selectedOpenConsignmentItem.deliveryItemId,
          label: `${selectedOpenConsignmentItem.deliveryCode} · ${selectedOpenConsignmentItem.productName} (${selectedOpenConsignmentItem.variantName})${
            selectedOpenConsignmentItem.unitCode ? ` [${selectedOpenConsignmentItem.unitCode}]` : ""
          }`,
          quantity: qty,
          unitPriceMzn: price,
        },
      ]);
      setSelectedDeliveryItemId("");
      setDraftQty("1");
      return;
    }

    if (!selectedStoreVariant) {
      toast.error("Selecione um produto disponível.");
      return;
    }

    const price = Number(draftPrice || 0);
    if (Number.isNaN(price) || price < 0) {
      toast.error("Preço inválido.");
      return;
    }

    if (selectedStoreVariant.trackingType === "unit") {
      const unit = availableUnitsForStoreVariant.find((u) => u.id === selectedUnitId);
      if (!unit) {
        toast.error("Selecione o código / IMEI da unidade.");
        return;
      }
      setDraftLines((prev) => [
        ...prev,
        {
          key: `${selectedStoreVariant.id}-${unit.id}`,
          variantId: selectedStoreVariant.id,
          unitId: unit.id,
          deliveryItemId: null,
          label: `${selectedStoreVariant.productName} · ${selectedStoreVariant.variantName} [${unit.unitCode}${unit.imei ? ` / ${unit.imei}` : ""}]`,
          quantity: 1,
          unitPriceMzn: price,
        },
      ]);
      setSelectedUnitId("");
      return;
    }

    const qty = Number(draftQty || 0);
    const alreadyAdded = draftLines
      .filter((l) => l.variantId === selectedStoreVariant.id)
      .reduce((s, l) => s + l.quantity, 0);
    const remaining = selectedStoreVariant.stockAvailable - alreadyAdded;
    if (!Number.isInteger(qty) || qty <= 0 || qty > remaining) {
      toast.error(`Stock disponível insuficiente (restam ${remaining}).`);
      return;
    }

    setDraftLines((prev) => [
      ...prev,
      {
        key: `${selectedStoreVariant.id}-${Date.now()}`,
        variantId: selectedStoreVariant.id,
        unitId: null,
        deliveryItemId: null,
        label: `${selectedStoreVariant.productName} · ${selectedStoreVariant.variantName}`,
        quantity: qty,
        unitPriceMzn: price,
      },
    ]);
    setDraftQty("1");
  };

  const attachCapturedPhotos = (
    sourceFiles: File[] | undefined,
    folder: string,
    existingCount: number,
    appendPhotos: (items: UploadedPhoto[]) => void,
    setUploading: (loading: boolean) => void,
    successLabel: string,
  ) => {
    if (!sourceFiles || sourceFiles.length === 0 || existingCount >= MAX_UPLOAD_PHOTOS) return;
    void uploadPhotoBatch({
      fileList: sourceFiles,
      folder,
      existingCount,
      appendPhotos,
      setUploading,
      successLabel,
    });
  };

  const handleExitDeviceMatch = (
    candidateGroups: string[][],
    extractedResults?: ExtractedLabelResult[],
    sourceFiles?: File[],
  ) => {
    attachCapturedPhotos(
      sourceFiles,
      exitMode === "consignment" ? "deliveries" : "sales",
      exitPhotos.length,
      (items) => setExitPhotos((prev) => [...prev, ...items]),
      setUploadingExitPhoto,
      "saída",
    );

    if (exitMode === "consignment_sale") {
      const usedDeliveryIds = new Set(
        draftLines.map((l) => l.deliveryItemId).filter((id): id is string => Boolean(id)),
      );
      const allOpen = saleOpts?.openConsignmentItems ?? [];
      const newLines: DraftExitLine[] = [];
      let detectedResellerId = resellerId;

      for (const group of candidateGroups) {
        const candidatesPool = allOpen.filter(
          (i) =>
            (!detectedResellerId || i.resellerId === detectedResellerId) &&
            (!i.unitId || !usedDeliveryIds.has(i.deliveryItemId)),
        );
        const matched = findMatchingConsignmentItem(
          group,
          candidatesPool.length > 0 ? candidatesPool : allOpen.filter((i) => !i.unitId || !usedDeliveryIds.has(i.deliveryItemId)),
          detectedResellerId || undefined,
        );
        if (!matched) continue;

        if (!detectedResellerId) {
          detectedResellerId = matched.resellerId;
          setResellerId(matched.resellerId);
        } else if (matched.resellerId !== detectedResellerId) {
          continue;
        }

        const unitPrice = matched.suggestedSalePriceMzn ?? matched.agreedLiquidationPriceMzn;
        if (matched.unitId) {
          usedDeliveryIds.add(matched.deliveryItemId);
          newLines.push({
            key: `${matched.deliveryItemId}-${Date.now()}-${newLines.length}`,
            variantId: matched.variantId,
            unitId: matched.unitId,
            deliveryItemId: matched.deliveryItemId,
            label: `${matched.deliveryCode} · ${matched.productName} (${matched.variantName})${
              matched.unitCode ? ` [${matched.unitCode}]` : ""
            }`,
            quantity: 1,
            unitPriceMzn: unitPrice,
          });
        } else {
          setSelectedDeliveryItemId(matched.deliveryItemId);
          setDraftPrice(String(unitPrice));
          setDraftQty("1");
          toast.success(`Item selecionado: ${matched.productName} (${matched.deliveryCode}).`);
          return;
        }
      }

      if (newLines.length > 0) {
        setDraftLines((prev) => [...prev, ...newLines]);
        toast.success(
          newLines.length === 1
            ? "Aparelho em consignação identificado e adicionado."
            : `${newLines.length} aparelhos em consignação adicionados.`,
        );
      } else {
        toast.warning("Nenhum item em consignação em aberto corresponde a este IMEI / Nº de Série.");
      }
      return;
    }

    const usedUnitIds = new Set(
      draftLines.map((l) => l.unitId).filter((id): id is string => Boolean(id)),
    );
    const availableUnits = consignmentOpts?.availableUnits ?? [];
    const variants = consignmentOpts?.variants ?? [];
    const newLines: DraftExitLine[] = [];
    let alreadyInList = false;

    for (const group of candidateGroups) {
      const unit = findMatchingAvailableUnit(
        group,
        availableUnits.filter((u) => !usedUnitIds.has(u.id)),
      );
      if (!unit) {
        if (findMatchingAvailableUnit(group, availableUnits)) {
          alreadyInList = true;
        }
        continue;
      }
      const variant = variants.find((v) => v.id === unit.variantId);
      if (!variant) continue;

      const directMatch =
        exitMode === "direct_sale"
          ? saleOpts?.directVariants.find((dv) => dv.id === variant.id)
          : undefined;
      const unitPrice = directMatch?.suggestedSalePriceMzn ?? variant.liquidationPriceMzn;

      usedUnitIds.add(unit.id);
      setSelectedVariantId(variant.id);
      setSelectedUnitId("");
      setDraftPrice(String(unitPrice));

      newLines.push({
        key: `${variant.id}-${unit.id}`,
        variantId: variant.id,
        unitId: unit.id,
        deliveryItemId: null,
        label: `${variant.productName} · ${variant.variantName} [${unit.unitCode}${unit.imei ? ` / ${unit.imei}` : ""}]`,
        quantity: 1,
        unitPriceMzn: unitPrice,
      });
    }

    if (newLines.length > 0) {
      setDraftLines((prev) => [...prev, ...newLines]);
      toast.success(
        newLines.length === 1
          ? "Aparelho identificado no stock e adicionado à saída."
          : `${newLines.length} aparelhos identificados e adicionados à saída.`,
      );
      return;
    }

    if (alreadyInList) {
      toast.warning("Este aparelho já foi adicionado à saída.");
      return;
    }

    if (extractedResults && extractedResults.length > 0) {
      const fallbackVariant = findMatchingVariantFallback(extractedResults, variants);
      if (fallbackVariant) {
        const directMatch =
          exitMode === "direct_sale"
            ? saleOpts?.directVariants.find((dv) => dv.id === fallbackVariant.id)
            : undefined;
        const unitPrice = directMatch?.suggestedSalePriceMzn ?? fallbackVariant.liquidationPriceMzn;
        setSelectedVariantId(fallbackVariant.id);
        setSelectedUnitId("");
        setDraftPrice(String(unitPrice));
        toast.info(
          `Modelo identificado (${fallbackVariant.productName} — ${fallbackVariant.variantName}). Selecione a unidade ou quantidade.`,
        );
        return;
      }
    }

    toast.warning("Nenhum aparelho disponível em stock corresponde a esta etiqueta.");
  };

  const handleReturnDeviceMatch = (candidates: string[], sourceFiles?: File[]) => {
    attachCapturedPhotos(
      sourceFiles,
      "returns",
      retPhotos.length,
      (items) => setRetPhotos((prev) => [...prev, ...items]),
      setUploadingRetPhoto,
      "devolução",
    );

    const matched = findMatchingConsignmentItem(
      candidates,
      saleOpts?.openConsignmentItems ?? [],
      retResellerId || undefined,
    );
    if (!matched) {
      toast.warning("Nenhum aparelho em posse de revendedores corresponde a este IMEI / Nº de Série.");
      return;
    }

    setRetResellerId(matched.resellerId);
    setRetDeliveryItemId(matched.deliveryItemId);
    setRetQty("1");
    toast.success(`Aparelho identificado: ${matched.productName} (${matched.deliveryCode}).`);
  };

  const draftTotalValue = draftLines.reduce((sum, l) => sum + l.quantity * l.unitPriceMzn, 0);
  const storeName = settingsQuery.data?.storeName ?? "StockControl";

  const filteredStockProducts = useMemo(() => {
    const q = stockSearch.trim().toLowerCase();
    const active = (catalogQuery.data ?? []).filter((p) => p.isActive);
    if (!q) return active;
    return active.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.brand ?? "").toLowerCase().includes(q) ||
        (p.model ?? "").toLowerCase().includes(q) ||
        p.variants.some(
          (v) =>
            v.name.toLowerCase().includes(q) ||
            v.sku.toLowerCase().includes(q) ||
            Object.values(v.attributes).some((attr) => attr.toLowerCase().includes(q)),
        ),
    );
  }, [catalogQuery.data, stockSearch]);

  const totalAvailableUnits = (catalogQuery.data ?? []).reduce(
    (sum, p) => sum + p.variants.reduce((vSum, v) => vSum + v.stockAvailable, 0),
    0,
  );

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <div>
            <div className="text-[10px] font-bold tracking-widest text-brand uppercase">
              PORTAL DO FUNCIONÁRIO · {storeName}
            </div>
            <h1 className="text-lg font-bold tracking-tight text-foreground">
              Controlo de Saídas e Devoluções
            </h1>
          </div>

          <div className="flex items-center gap-3">
            <div className="text-right text-xs">
              <div className="font-semibold text-foreground">
                {profile?.fullName || profile?.email}
              </div>
              <div className="text-[11px] text-muted-foreground">
                Stock disponível: <strong className="text-foreground">{totalAvailableUnits}</strong>{" "}
                un.
              </div>
            </div>
            <Button onClick={() => void signOut()} size="sm" type="button" variant="outline">
              <LogOut className="h-3.5 w-3.5" />
              <span>Sair</span>
            </Button>
          </div>
        </div>

        <div className="mx-auto flex max-w-5xl gap-2 overflow-x-auto px-4 pb-3 sm:px-6">
          <button
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
              activeTab === "exit"
                ? "bg-primary text-primary-foreground"
                : "bg-muted text-muted-foreground hover:text-foreground"
            }`}
            onClick={() => setActiveTab("exit")}
            type="button"
          >
            <ArrowUpRight className="h-4 w-4" />
            <span>Registar Saída</span>
          </button>
          <button
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
              activeTab === "return"
                ? "bg-primary text-primary-foreground"
                : "bg-muted text-muted-foreground hover:text-foreground"
            }`}
            onClick={() => setActiveTab("return")}
            type="button"
          >
            <RotateCcw className="h-4 w-4" />
            <span>Registar Devolução</span>
          </button>
          <button
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
              activeTab === "stock"
                ? "bg-primary text-primary-foreground"
                : "bg-muted text-muted-foreground hover:text-foreground"
            }`}
            onClick={() => setActiveTab("stock")}
            type="button"
          >
            <Boxes className="h-4 w-4" />
            <span>Stock Disponível & Registos</span>
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6">
        {activeTab === "exit" && (
          <section className="sc-card sc-panel space-y-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="sc-panel-title">Registar saída de produto</h2>
                <p className="sc-panel-description">
                  Indique quem levou o dispositivo, o estado de pagamento e anexe a foto.
                </p>
              </div>
              <div className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1 text-xs">
                <button
                  className={`rounded-md px-2.5 py-1.5 font-semibold transition-colors ${
                    exitMode === "consignment"
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground"
                  }`}
                  onClick={() => handleExitModeChange("consignment")}
                  type="button"
                >
                  Revendedor
                </button>
                <button
                  className={`rounded-md px-2.5 py-1.5 font-semibold transition-colors ${
                    exitMode === "direct_sale"
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground"
                  }`}
                  onClick={() => handleExitModeChange("direct_sale")}
                  type="button"
                >
                  Venda Loja
                </button>
                <button
                  className={`rounded-md px-2.5 py-1.5 font-semibold transition-colors ${
                    exitMode === "consignment_sale"
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground"
                  }`}
                  onClick={() => handleExitModeChange("consignment_sale")}
                  type="button"
                >
                  Baixa Consig.
                </button>
              </div>
            </div>

            <form
              className="space-y-4"
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                submitExitMutation.mutate();
              }}
            >
              {exitMode !== "direct_sale" ? (
                <div className="space-y-3 rounded-xl border border-border p-4">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                    <div className="flex-1 space-y-1.5">
                      <Label htmlFor="op-reseller">Nome do revendedor que levou</Label>
                      <select
                        className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
                        id="op-reseller"
                        onChange={(e) => {
                          setResellerId(e.target.value);
                          if (exitMode === "consignment_sale") setDraftLines([]);
                        }}
                        required
                        value={resellerId}
                      >
                        <option value="">Selecione o revendedor...</option>
                        {(consignmentOpts?.resellers ?? []).map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.businessName ? `${r.fullName} (${r.businessName})` : r.fullName} ·{" "}
                            {r.phone}
                          </option>
                        ))}
                      </select>
                    </div>
                    {exitMode === "consignment" && (
                      <Button
                        onClick={() => setShowQuickReseller((p) => !p)}
                        size="sm"
                        type="button"
                        variant="outline"
                      >
                        <UserPlus className="h-3.5 w-3.5" />
                        <span>Novo revendedor</span>
                      </Button>
                    )}
                  </div>

                  {showQuickReseller && (
                    <div className="grid gap-3 rounded-lg bg-muted/40 p-3 sm:grid-cols-3">
                      <Input
                        onChange={(e) => setQuickResellerName(e.target.value)}
                        placeholder="Nome completo *"
                        value={quickResellerName}
                      />
                      <Input
                        onChange={(e) => setQuickResellerPhone(e.target.value)}
                        placeholder="Telefone * (+258...)"
                        value={quickResellerPhone}
                      />
                      <Button
                        disabled={quickResellerMutation.isPending}
                        onClick={() => quickResellerMutation.mutate()}
                        size="sm"
                        type="button"
                      >
                        {quickResellerMutation.isPending && (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        )}
                        <span>Guardar revendedor</span>
                      </Button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="op-cust-name">Nome do cliente (opcional)</Label>
                    <Input
                      id="op-cust-name"
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="Ex.: Cliente em balcão"
                      value={customerName}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="op-cust-phone">Contacto do cliente (opcional)</Label>
                    <Input
                      id="op-cust-phone"
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="+258 84 ..."
                      value={customerPhone}
                    />
                  </div>
                </div>
              )}

              <div className="space-y-3 rounded-xl border border-border bg-muted/20 p-4">
                <LabelCaptureTools
                  compact
                  contextHint={
                    exitMode === "consignment_sale"
                      ? "Identificação de aparelho em consignação pelo IMEI ou Série"
                      : "Identificação de aparelho disponível em stock pelo IMEI ou Série"
                  }
                  onBarcodeDetected={(raw) => handleExitDeviceMatch([[raw]])}
                  onExtracted={(results, files) =>
                    handleExitDeviceMatch(
                      results.map((r) => extractIdentifierCandidates([r])),
                      results,
                      files,
                    )
                  }
                />
                {exitMode === "consignment_sale" ? (
                  <div className="grid gap-3 sm:grid-cols-12">
                    <div className="space-y-1.5 sm:col-span-6">
                      <Label htmlFor="op-con-item">Produto em poder do revendedor</Label>
                      <select
                        className="flex h-9 w-full rounded-md border border-input bg-card px-3 py-1 text-sm shadow-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
                        disabled={!resellerId}
                        id="op-con-item"
                        onChange={(e) => {
                          const id = e.target.value;
                          setSelectedDeliveryItemId(id);
                          const opt = openConsignmentItemsForReseller.find(
                            (x) => x.deliveryItemId === id,
                          );
                          setDraftPrice(
                            opt
                              ? String(opt.suggestedSalePriceMzn ?? opt.agreedLiquidationPriceMzn)
                              : "0",
                          );
                          setDraftQty("1");
                        }}
                        value={selectedDeliveryItemId}
                      >
                        <option value="">Selecione o item vendido...</option>
                        {openConsignmentItemsForReseller.map((i) => (
                          <option key={i.deliveryItemId} value={i.deliveryItemId}>
                            {i.deliveryCode} · {i.productName} ({i.variantName})
                            {i.unitCode ? ` · ${i.unitCode}` : ` · Disp: ${i.openQuantity}`}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1.5 sm:col-span-2">
                      <Label htmlFor="op-con-qty">Qtd</Label>
                      <Input
                        disabled={
                          !selectedOpenConsignmentItem ||
                          Boolean(selectedOpenConsignmentItem.unitId)
                        }
                        id="op-con-qty"
                        max={selectedOpenConsignmentItem?.openQuantity ?? 1}
                        min="1"
                        onChange={(e) => setDraftQty(e.target.value)}
                        type="number"
                        value={draftQty}
                      />
                    </div>
                    <div className="space-y-1.5 sm:col-span-2">
                      <Label htmlFor="op-con-price">Preço (MT)</Label>
                      <Input
                        id="op-con-price"
                        min="0"
                        onChange={(e) => setDraftPrice(e.target.value)}
                        step="0.01"
                        type="number"
                        value={draftPrice}
                      />
                    </div>
                    <div className="flex items-end sm:col-span-2">
                      <Button
                        className="w-full"
                        onClick={handleAddLine}
                        size="sm"
                        type="button"
                        variant="secondary"
                      >
                        Adicionar
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="grid gap-3 sm:grid-cols-12">
                    <div className="space-y-1.5 sm:col-span-5">
                      <Label htmlFor="op-var">Produto / Cor / Especificação</Label>
                      <select
                        className="flex h-9 w-full rounded-md border border-input bg-card px-3 py-1 text-sm shadow-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
                        id="op-var"
                        onChange={(e) => {
                          const id = e.target.value;
                          setSelectedVariantId(id);
                          setSelectedUnitId("");
                          const v = consignmentOpts?.variants.find((x) => x.id === id);
                          setDraftPrice(v ? String(v.liquidationPriceMzn) : "0");
                          setDraftQty("1");
                        }}
                        value={selectedVariantId}
                      >
                        <option value="">Selecione o equipamento em stock...</option>
                        {(consignmentOpts?.variants ?? []).map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.productName} — {v.variantName} · Stock: {v.stockAvailable}
                          </option>
                        ))}
                      </select>
                    </div>

                    {selectedStoreVariant?.trackingType === "unit" ? (
                      <div className="space-y-1.5 sm:col-span-3">
                        <Label htmlFor="op-unit">Unidade (IMEI / Série)</Label>
                        <select
                          className="flex h-9 w-full rounded-md border border-input bg-card px-3 py-1 text-sm shadow-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
                          id="op-unit"
                          onChange={(e) => setSelectedUnitId(e.target.value)}
                          value={selectedUnitId}
                        >
                          <option value="">Selecione...</option>
                          {availableUnitsForStoreVariant.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.unitCode}
                              {u.imei ? ` · ${u.imei}` : ""}
                            </option>
                          ))}
                        </select>
                      </div>
                    ) : (
                      <div className="space-y-1.5 sm:col-span-3">
                        <Label htmlFor="op-qty">Quantidade</Label>
                        <Input
                          disabled={!selectedStoreVariant}
                          id="op-qty"
                          max={selectedStoreVariant?.stockAvailable ?? 1}
                          min="1"
                          onChange={(e) => setDraftQty(e.target.value)}
                          type="number"
                          value={draftQty}
                        />
                      </div>
                    )}

                    <div className="space-y-1.5 sm:col-span-2">
                      <Label htmlFor="op-price">Valor (MT)</Label>
                      <Input
                        disabled={!selectedStoreVariant}
                        id="op-price"
                        min="0"
                        onChange={(e) => setDraftPrice(e.target.value)}
                        step="0.01"
                        type="number"
                        value={draftPrice}
                      />
                    </div>
                    <div className="flex items-end sm:col-span-2">
                      <Button
                        className="w-full"
                        onClick={handleAddLine}
                        size="sm"
                        type="button"
                        variant="secondary"
                      >
                        Adicionar
                      </Button>
                    </div>
                  </div>
                )}

                {draftLines.length > 0 && (
                  <div className="divide-y divide-border rounded-lg border border-border bg-card">
                    {draftLines.map((line) => (
                      <div
                        className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                        key={line.key}
                      >
                        <div className="min-w-0">
                          <div className="truncate font-medium text-foreground">{line.label}</div>
                          <div className="text-[11px] text-muted-foreground">
                            {line.quantity} × {formatMzn(line.unitPriceMzn)} ={" "}
                            <strong className="text-foreground">
                              {formatMzn(line.quantity * line.unitPriceMzn)}
                            </strong>
                          </div>
                        </div>
                        <Button
                          onClick={() =>
                            setDraftLines((prev) => prev.filter((x) => x.key !== line.key))
                          }
                          size="sm"
                          type="button"
                          variant="ghost"
                        >
                          <Trash2 className="h-3.5 w-3.5 text-destructive" />
                        </Button>
                      </div>
                    ))}
                    <div className="flex items-center justify-between px-3 py-2 text-xs font-bold">
                      <span>Total desta saída</span>
                      <span>{formatMzn(draftTotalValue)}</span>
                    </div>
                  </div>
                )}
              </div>

              <div className="grid gap-4 rounded-xl border border-border p-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="op-pay-status">Estado do pagamento</Label>
                  <select
                    className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
                    id="op-pay-status"
                    onChange={(e) => {
                      const next = e.target.value as PaymentStatusOption;
                      setPaymentStatus(next);
                      if (next === "unpaid") {
                        clearUploadedPhotos(paymentProofPhotos, setPaymentProofPhotos);
                      }
                    }}
                    value={paymentStatus}
                  >
                    <option value="unpaid">Por pagar (Fica em dívida / consignação)</option>
                    <option value="partial">Pago parcialmente</option>
                    <option value="paid">Pago na totalidade ({formatMzn(draftTotalValue)})</option>
                  </select>
                </div>

                {paymentStatus === "partial" && (
                  <div className="space-y-1.5">
                    <Label htmlFor="op-partial-amount">Valor pago agora (MT)</Label>
                    <Input
                      id="op-partial-amount"
                      min="1"
                      onChange={(e) => setPartialAmount(e.target.value)}
                      placeholder="Ex.: 10000"
                      required
                      step="0.01"
                      type="number"
                      value={partialAmount}
                    />
                  </div>
                )}

                {paymentStatus !== "unpaid" && (
                  <div className="space-y-1.5">
                    <Label htmlFor="op-pay-method">Método de pagamento</Label>
                    <select
                      className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
                      id="op-pay-method"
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
                )}

                {paymentStatus !== "unpaid" && paymentMethod !== "cash" && (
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

              <MultiPhotoPicker
                description="Tire várias fotos com a câmara ou selecione múltiplas imagens da galeria para o dono conferir."
                onFilesPicked={(files) =>
                  void uploadPhotoBatch({
                    fileList: files,
                    folder: exitMode === "consignment" ? "deliveries" : "sales",
                    existingCount: exitPhotos.length,
                    appendPhotos: (items) => setExitPhotos((prev) => [...prev, ...items]),
                    setUploading: setUploadingExitPhoto,
                    successLabel: "saída",
                  })
                }
                onRemovePhoto={(path) => removeUploadedPhoto(path, setExitPhotos)}
                photos={exitPhotos}
                title="Fotos do produto entregue ou vendido"
                uploading={uploadingExitPhoto}
              />

              <div className="space-y-1.5">
                <Label htmlFor="op-notes">Observações (opcional)</Label>
                <Input
                  id="op-notes"
                  onChange={(e) => setExitNotes(e.target.value)}
                  placeholder="Ex.: Levou com carregador original, prometeu liquidar sexta-feira"
                  value={exitNotes}
                />
              </div>

              <div className="flex justify-end">
                <Button
                  disabled={
                    submitExitMutation.isPending || uploadingExitPhoto || uploadingPaymentProof
                  }
                  type="submit"
                >
                  {submitExitMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>Confirmar saída em tempo real</span>
                </Button>
              </div>
            </form>
          </section>
        )}

        {activeTab === "return" && (
          <section className="sc-card sc-panel space-y-4">
            <div>
              <h2 className="sc-panel-title">Registar devolução de produto</h2>
              <p className="sc-panel-description">
                Selecione o equipamento devolvido pelo revendedor e envie a foto do estado atual.
              </p>
            </div>

            <form
              className="space-y-4"
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                submitReturnMutation.mutate();
              }}
            >
              <LabelCaptureTools
                allowMultiplePhotos={false}
                compact
                contextHint="Identificação de aparelho devolvido pelo IMEI ou Série"
                onBarcodeDetected={(raw) => handleReturnDeviceMatch([raw])}
                onExtracted={(results, files) =>
                  handleReturnDeviceMatch(extractIdentifierCandidates(results), files)
                }
              />
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="op-ret-reseller">Revendedor</Label>
                  <select
                    className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
                    id="op-ret-reseller"
                    onChange={(e) => {
                      setRetResellerId(e.target.value);
                      setRetDeliveryItemId("");
                      setRetQty("1");
                    }}
                    required
                    value={retResellerId}
                  >
                    <option value="">Selecione o revendedor...</option>
                    {(saleOpts?.resellers ?? []).map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.businessName ? `${r.fullName} (${r.businessName})` : r.fullName}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="op-ret-item">Produto levado</Label>
                  <select
                    className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
                    disabled={!retResellerId}
                    id="op-ret-item"
                    onChange={(e) => {
                      setRetDeliveryItemId(e.target.value);
                      setRetQty("1");
                    }}
                    required
                    value={retDeliveryItemId}
                  >
                    <option value="">
                      {retResellerId
                        ? returnOpenItemsForReseller.length > 0
                          ? "Selecione o item devolvido..."
                          : "Sem itens em aberto com este revendedor"
                        : "Escolha primeiro o revendedor"}
                    </option>
                    {returnOpenItemsForReseller.map((i) => (
                      <option key={i.deliveryItemId} value={i.deliveryItemId}>
                        {i.deliveryCode} · {i.productName} ({i.variantName})
                        {i.unitCode ? ` · ${i.unitCode}` : ` · Em aberto: ${i.openQuantity}`}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="op-ret-qty">Quantidade devolvida</Label>
                  <Input
                    disabled={!selectedReturnOpenItem || Boolean(selectedReturnOpenItem.unitId)}
                    id="op-ret-qty"
                    max={selectedReturnOpenItem?.openQuantity ?? 1}
                    min="1"
                    onChange={(e) => setRetQty(e.target.value)}
                    required
                    type="number"
                    value={retQty}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="op-ret-reason">Motivo da devolução</Label>
                  <Input
                    id="op-ret-reason"
                    onChange={(e) => setRetReason(e.target.value)}
                    placeholder="Ex.: Cliente desistiu / Troca de modelo / Defeito"
                    required
                    value={retReason}
                  />
                </div>
              </div>

              <MultiPhotoPicker
                description="Registe uma ou mais fotos do dispositivo no estado em que foi devolvido."
                onFilesPicked={(files) =>
                  void uploadPhotoBatch({
                    fileList: files,
                    folder: "returns",
                    existingCount: retPhotos.length,
                    appendPhotos: (items) => setRetPhotos((prev) => [...prev, ...items]),
                    setUploading: setUploadingRetPhoto,
                    successLabel: "devolução",
                  })
                }
                onRemovePhoto={(path) => removeUploadedPhoto(path, setRetPhotos)}
                photos={retPhotos}
                title="Fotos do produto devolvido"
                uploading={uploadingRetPhoto}
              />

              <div className="space-y-1.5">
                <Label htmlFor="op-ret-notes">Observações de estado (opcional)</Label>
                <Input
                  id="op-ret-notes"
                  onChange={(e) => setRetNotes(e.target.value)}
                  placeholder="Ex.: Caixa completa, sem riscos"
                  value={retNotes}
                />
              </div>

              <div className="flex justify-end">
                <Button
                  disabled={submitReturnMutation.isPending || uploadingRetPhoto}
                  type="submit"
                >
                  {submitReturnMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>Registar devolução</span>
                </Button>
              </div>
            </form>
          </section>
        )}

        {activeTab === "stock" && (
          <div className="space-y-6">
            <section className="sc-card sc-panel space-y-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="sc-panel-title">Stock disponível na loja</h2>
                  <p className="sc-panel-description">
                    Produtos registados pelo administrador. A contagem atualiza a cada saída.
                  </p>
                </div>
                <div className="relative w-full sm:w-72">
                  <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-muted-foreground" />
                  <Input
                    className="pl-9"
                    onChange={(e) => setStockSearch(e.target.value)}
                    placeholder="Pesquisar telemóvel, TV, cor..."
                    value={stockSearch}
                  />
                </div>
              </div>

              {catalogQuery.isLoading ? (
                <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>A carregar stock...</span>
                </div>
              ) : filteredStockProducts.length === 0 ? (
                <p className="py-8 text-center text-xs text-muted-foreground">
                  Nenhum produto disponível para mostrar.
                </p>
              ) : (
                <div className="space-y-3">
                  {filteredStockProducts.map((product) => (
                    <div className="rounded-xl border border-border p-3.5" key={product.id}>
                      <div className="flex flex-wrap items-center gap-2">
                        <Package className="h-4 w-4 text-brand" />
                        <span className="text-sm font-semibold text-foreground">
                          {product.name}
                        </span>
                        {product.categoryName && (
                          <Badge variant="secondary">{product.categoryName}</Badge>
                        )}
                      </div>
                      <div className="mt-2 divide-y divide-border rounded-lg border border-border/70 bg-muted/20">
                        {product.variants
                          .filter((v) => v.isActive)
                          .map((variant) => (
                            <div
                              className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                              key={variant.id}
                            >
                              <div>
                                <div className="font-medium text-foreground">
                                  {variant.name}{" "}
                                  <span className="font-mono text-[11px] text-muted-foreground">
                                    ({variant.sku})
                                  </span>
                                </div>
                                <div className="text-[11px] text-muted-foreground">
                                  Valor ref.: {formatMzn(variant.liquidationPriceMzn)}
                                  {Object.values(variant.attributes).length > 0
                                    ? ` · ${Object.values(variant.attributes).join(" · ")}`
                                    : ""}
                                </div>
                              </div>
                              <Badge variant={variant.stockAvailable > 0 ? "outline" : "destructive"}>
                                {variant.stockAvailable} disp.
                              </Badge>
                            </div>
                          ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <div className="grid gap-4 md:grid-cols-3">
              <section className="sc-card sc-panel space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                  <Truck className="h-4 w-4 text-brand" />
                  <span>Últimas entregas</span>
                </div>
                {(deliveriesQuery.data ?? []).slice(0, 5).map((d) => (
                  <div className="border-t border-border pt-2 text-xs" key={d.id}>
                    <div className="font-medium text-foreground">
                      {d.deliveryCode} · {d.resellerName}
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      {d.totalUnits} un. · {formatMzn(d.totalLiquidationValueMzn)}
                    </div>
                  </div>
                ))}
              </section>

              <section className="sc-card sc-panel space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                  <ShoppingCart className="h-4 w-4 text-success" />
                  <span>Últimas vendas</span>
                </div>
                {(salesQuery.data ?? []).slice(0, 5).map((s) => (
                  <div className="border-t border-border pt-2 text-xs" key={s.id}>
                    <div className="font-medium text-foreground">{s.saleCode}</div>
                    <div className="text-[11px] text-muted-foreground">
                      {s.resellerName ?? "Balcão"} · {formatMzn(s.totalLiquidationDueMzn)}
                    </div>
                    <PhotoLinks
                      fallbackUrl={null}
                      multiPrefix="Comprovativo"
                      singleLabel="Ver comprovativo"
                      urls={s.paymentProofUrls}
                    />
                  </div>
                ))}
              </section>

              <section className="sc-card sc-panel space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                  <RotateCcw className="h-4 w-4 text-warning" />
                  <span>Últimas devoluções</span>
                </div>
                {(returnsQuery.data ?? []).slice(0, 5).map((r) => (
                  <div className="border-t border-border pt-2 text-xs" key={r.id}>
                    <div className="font-medium text-foreground">
                      {r.returnCode} · {r.productName}
                    </div>
                    <div className="text-[11px] text-muted-foreground">{r.resellerName}</div>
                  </div>
                ))}
              </section>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
