import { z } from "zod";
import type { Database } from "@/integrations/supabase/types";

export type SaleChannel = Database["public"]["Enums"]["sale_channel"];
export type PaymentMethod = Database["public"]["Enums"]["payment_method"];
export type ReturnInspectionStatus = Database["public"]["Enums"]["return_inspection_status"];

export type SaleItemRecord = {
  id: string;
  saleId: string;
  deliveryItemId: string | null;
  variantId: string;
  variantName: string;
  variantSku: string;
  productName: string;
  unitId: string | null;
  unitCode: string | null;
  imei: string | null;
  quantity: number;
  finalUnitPriceMzn: number;
  liquidationUnitPriceMzn: number;
};

export type SaleRecord = {
  id: string;
  saleCode: string;
  channel: SaleChannel;
  resellerId: string | null;
  resellerName: string | null;
  deliveryId: string | null;
  customerName: string | null;
  customerPhone: string | null;
  soldAt: string;
  totalFinalPriceMzn: number;
  totalLiquidationDueMzn: number;
  paidAmountMzn: number;
  paymentMethod: PaymentMethod | null;
  paymentProofUrls: string[];
  photoPath: string | null;
  photoUrl: string | null;
  photoUrls: string[];
  notes: string | null;
  recordedByName: string | null;
  items: SaleItemRecord[];
};

export type PaymentRecord = {
  id: string;
  paymentCode: string;
  resellerId: string | null;
  resellerName: string | null;
  saleId: string | null;
  saleCode: string | null;
  amountMzn: number;
  method: PaymentMethod;
  reference: string | null;
  paidAt: string;
  notes: string | null;
  receivedByName: string | null;
  proofPhotoPaths: string[];
  proofPhotoUrls: string[];
};

export type ConsignmentReturnRecord = {
  id: string;
  returnCode: string;
  resellerId: string;
  resellerName: string;
  deliveryId: string;
  deliveryCode: string;
  deliveryItemId: string;
  variantId: string;
  variantName: string;
  variantSku: string;
  productName: string;
  unitId: string | null;
  unitCode: string | null;
  imei: string | null;
  quantity: number;
  inspectionStatus: ReturnInspectionStatus;
  reason: string;
  inspectionNotes: string | null;
  photoPath: string | null;
  photoUrl: string | null;
  photoUrls: string[];
  returnedAt: string;
  inspectedAt: string | null;
  recordedByName: string | null;
  inspectedByName: string | null;
};

export type ResellerStatementSummary = {
  resellerId: string;
  resellerName: string;
  businessName: string | null;
  phone: string;
  isActive: boolean;
  openConsignmentUnits: number;
  openConsignmentValueMzn: number;
  totalLiquidationDueMzn: number;
  totalPaidMzn: number;
  balanceReceivableMzn: number;
  lastActivityAt: string | null;
};

export type ResellerStatementDetail = {
  summary: ResellerStatementSummary;
  entries: {
    id: string;
    date: string;
    kind: "delivery" | "sale" | "payment" | "return";
    code: string;
    description: string;
    amountMzn: number | null;
  }[];
};

export const SALE_CHANNEL_LABELS: Record<SaleChannel, string> = {
  consignment: "Consignação (Revendedor)",
  direct: "Venda direta (Loja)",
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: "Numerário",
  mpesa: "M-Pesa",
  emola: "e-Mola",
  bank_transfer: "Transferência bancária",
  pos: "POS / Cartão",
  other: "Outro",
};

export const RETURN_INSPECTION_LABELS: Record<ReturnInspectionStatus, string> = {
  pending_inspection: "A aguardar inspecção",
  approved_available: "Aprovada (Disponível)",
  marked_damaged: "Danificada",
  marked_lost: "Perdida",
};

const optionalTrimmed = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((value) => (value && value.length > 0 ? value : null));

export const recordSaleSchema = z.object({
  channel: z.enum(["consignment", "direct"]),
  resellerId: optionalTrimmed(64),
  customerName: optionalTrimmed(120),
  customerPhone: optionalTrimmed(40),
  notes: optionalTrimmed(500),
  initialPaymentMzn: z.coerce.number().min(0).default(0),
  paymentMethod: z
    .enum(["cash", "mpesa", "emola", "bank_transfer", "pos", "other"])
    .default("cash"),
  paymentReference: optionalTrimmed(120),
  paymentProofPaths: z.array(z.string().trim().min(1).max(400)).max(10).default([]),
  photoPath: optionalTrimmed(400),
  photoPaths: z.array(z.string().trim().min(1).max(400)).max(10).default([]),
  items: z
    .array(
      z.object({
        deliveryItemId: optionalTrimmed(64),
        variantId: optionalTrimmed(64),
        unitId: optionalTrimmed(64),
        quantity: z.coerce.number().int().min(1).max(5000).default(1),
        finalUnitPriceMzn: z.coerce.number().min(0, "Preço final inválido."),
      }),
    )
    .min(1, "Adicione pelo menos um item à venda."),
});

export const recordPaymentSchema = z.object({
  resellerId: optionalTrimmed(64),
  saleId: optionalTrimmed(64),
  amountMzn: z.coerce.number().positive("O valor do pagamento deve ser maior que zero."),
  method: z.enum(["cash", "mpesa", "emola", "bank_transfer", "pos", "other"]),
  reference: optionalTrimmed(120),
  proofPhotoPaths: z.array(z.string().trim().min(1).max(400)).max(10).default([]),
  notes: optionalTrimmed(400),
});

export const recordReturnSchema = z.object({
  deliveryItemId: z.string().uuid("Item de entrega inválido."),
  quantity: z.coerce.number().int().min(1).max(5000).default(1),
  reason: z.string().trim().min(2, "Indique o motivo da devolução.").max(200),
  notes: optionalTrimmed(400),
  photoPath: optionalTrimmed(400),
  photoPaths: z.array(z.string().trim().min(1).max(400)).max(10).default([]),
});

export const inspectReturnSchema = z.object({
  returnId: z.string().uuid("Devolução inválida."),
  decision: z.enum(["approved_available", "marked_damaged", "marked_lost"]),
  inspectionNotes: optionalTrimmed(400),
});
