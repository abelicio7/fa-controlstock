import { z } from "zod";
import type { Database } from "@/integrations/supabase/types";

export type TrackingType = Database["public"]["Enums"]["product_tracking_type"];
export type UnitStatus = Database["public"]["Enums"]["unit_status"];
export type MovementType = Database["public"]["Enums"]["inventory_movement_type"];

export type CategoryRecord = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  isActive: boolean;
  productCount: number;
  createdAt: string;
  updatedAt: string;
};

export type ProductVariantRecord = {
  id: string;
  productId: string;
  sku: string;
  name: string;
  attributes: Record<string, string>;
  costPriceMzn: number;
  liquidationPriceMzn: number;
  suggestedSalePriceMzn: number | null;
  minStockAlert: number;
  stockAvailable: number;
  stockWithReseller: number;
  stockPendingInspection: number;
  stockDamaged: number;
  stockLost: number;
  stockSold: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

export type ProductRecord = {
  id: string;
  categoryId: string | null;
  categoryName: string | null;
  name: string;
  brand: string | null;
  model: string | null;
  description: string | null;
  trackingType: TrackingType;
  minStockAlert: number;
  isActive: boolean;
  variants: ProductVariantRecord[];
  createdAt: string;
  updatedAt: string;
};

export type ProductUnitRecord = {
  id: string;
  variantId: string;
  variantName: string;
  variantSku: string;
  productId: string;
  productName: string;
  unitCode: string;
  imei: string | null;
  serialNumber: string | null;
  status: UnitStatus;
  conditionNotes: string | null;
  acquiredAt: string;
  createdAt: string;
  updatedAt: string;
};

export type InventoryMovementRecord = {
  id: string;
  variantId: string;
  variantName: string;
  variantSku: string;
  productName: string;
  unitId: string | null;
  unitCode: string | null;
  movementType: MovementType;
  quantity: number;
  fromStatus: UnitStatus | null;
  toStatus: UnitStatus | null;
  reason: string;
  notes: string | null;
  performedByName: string | null;
  createdAt: string;
};

export type DashboardSalesPoint = {
  dateKey: string;
  label: string;
  salesMzn: number;
  receivedMzn: number;
};

export type DashboardSummary = {
  registeredProducts: number;
  activeVariants: number;
  unitsAvailable: number;
  unitsWithResellers: number;
  unitsSold: number;
  unitsPendingInspection: number;
  unitsDamagedOrLost: number;
  inventoryValueMzn: number;
  totalReceivedMzn: number;
  totalLiquidationDueMzn: number;
  balanceReceivableMzn: number;
  salesMovement: DashboardSalesPoint[];
  recentMovements: InventoryMovementRecord[];
};

export const TRACKING_TYPE_LABELS: Record<TrackingType, string> = {
  unit: "Por unidade (IMEI / Série)",
  quantity: "Por quantidade (Acessório / Lote)",
};

export const UNIT_STATUS_LABELS: Record<UnitStatus, string> = {
  available: "Disponível",
  with_reseller: "Com revendedores",
  sold: "Vendida",
  pending_inspection: "A aguardar inspecção",
  damaged: "Danificada",
  lost: "Perdida",
};

export const MOVEMENT_TYPE_LABELS: Record<MovementType, string> = {
  stock_in: "Entrada de stock",
  adjustment_in: "Ajuste positivo",
  adjustment_out: "Ajuste negativo",
  status_change: "Mudança de estado",
  consignment_out: "Saída em consignação",
  return_in: "Devolução",
  sale_out: "Venda",
};

export function formatMzn(value: number): string {
  const formatted = new Intl.NumberFormat("pt-MZ", {
    minimumFractionDigits: value % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(value);
  return `${formatted} MT`;
}

export function slugifyCategory(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

const optionalTrimmedString = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((value) => (value && value.length > 0 ? value : null));

export const upsertCategorySchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(2, "Indique o nome da categoria.").max(80),
  description: optionalTrimmedString(300),
  isActive: z.boolean().default(true),
});

export const upsertProductSchema = z.object({
  id: z.string().uuid().optional(),
  categoryId: z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((value) => (value && value.length > 0 ? value : null)),
  name: z.string().trim().min(2, "Indique o nome do produto.").max(120),
  brand: optionalTrimmedString(80),
  model: optionalTrimmedString(80),
  description: optionalTrimmedString(500),
  trackingType: z.enum(["unit", "quantity"]),
  minStockAlert: z.coerce.number().int().min(0).default(0),
  isActive: z.boolean().default(true),
});

export const variantUnitInputSchema = z.object({
  unitCode: z.string().trim().min(2, "Indique o identificador da unidade.").max(80),
  imei: optionalTrimmedString(40),
  serialNumber: optionalTrimmedString(80),
  conditionNotes: optionalTrimmedString(300),
});

export const upsertVariantSchema = z.object({
  id: z.string().uuid().optional(),
  productId: z.string().uuid("Produto inválido."),
  sku: z.string().trim().min(2, "Indique o SKU da variante.").max(64).toUpperCase(),
  name: z.string().trim().min(1, "Indique a designação da variante (ex.: 128GB Preto).").max(120),
  color: optionalTrimmedString(50),
  storage: optionalTrimmedString(50),
  condition: optionalTrimmedString(50),
  costPriceMzn: z.coerce.number().min(0, "Preço de custo inválido."),
  liquidationPriceMzn: z.coerce.number().min(0, "Preço de liquidação inválido."),
  suggestedSalePriceMzn: z
    .union([z.coerce.number().min(0), z.literal(""), z.null(), z.undefined()])
    .optional()
    .transform((val) => (val === "" || val === undefined || val === null ? null : Number(val))),
  minStockAlert: z.coerce.number().int().min(0).default(0),
  isActive: z.boolean().default(true),
  initialUnits: z.array(variantUnitInputSchema).max(100).default([]),
  initialStockQuantity: z.coerce.number().int().min(0).max(10000).default(0),
});

export const registerUnitSchema = z.object({
  variantId: z.string().uuid("Variante inválida."),
  unitCode: z.string().trim().min(2, "Indique o identificador da unidade.").max(80),
  imei: optionalTrimmedString(40),
  serialNumber: optionalTrimmedString(80),
  conditionNotes: optionalTrimmedString(300),
  reason: z.string().trim().min(2).max(160).default("Entrada inicial em stock"),
});

export const updateUnitStatusSchema = z.object({
  unitId: z.string().uuid("Unidade inválida."),
  toStatus: z.enum(["available", "pending_inspection", "damaged", "lost"]),
  reason: z.string().trim().min(2, "Indique o motivo da alteração.").max(160),
  notes: optionalTrimmedString(300),
});

export const adjustQuantityStockSchema = z.object({
  variantId: z.string().uuid("Variante inválida."),
  bucket: z.enum(["available", "pending_inspection", "damaged", "lost"]),
  direction: z.enum(["in", "out"]),
  quantity: z.coerce.number().int().min(1, "A quantidade deve ser pelo menos 1.").max(10000),
  reason: z.string().trim().min(2, "Indique o motivo do movimento.").max(160),
  notes: optionalTrimmedString(300),
});
