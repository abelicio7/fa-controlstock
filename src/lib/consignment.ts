import { z } from "zod";
import type { Database } from "@/integrations/supabase/types";

export type DeliveryStatus = Database["public"]["Enums"]["delivery_status"];
export type DeliveryItemStatus = Database["public"]["Enums"]["delivery_item_status"];

export type ResellerRecord = {
  id: string;
  fullName: string;
  businessName: string | null;
  phone: string;
  altPhone: string | null;
  documentNumber: string | null;
  address: string | null;
  creditLimitMzn: number | null;
  notes: string | null;
  isActive: boolean;
  activeUnitsCount: number;
  activeConsignmentValueMzn: number;
  activeDeliveriesCount: number;
  createdAt: string;
  updatedAt: string;
};

export type DeliveryItemRecord = {
  id: string;
  deliveryId: string;
  variantId: string;
  variantName: string;
  variantSku: string;
  productName: string;
  unitId: string | null;
  unitCode: string | null;
  imei: string | null;
  serialNumber: string | null;
  quantity: number;
  quantitySold: number;
  quantityReturned: number;
  agreedLiquidationPriceMzn: number;
  status: DeliveryItemStatus;
  notes: string | null;
};

export type DeliveryAttachmentRecord = {
  id: string;
  deliveryId: string;
  fileName: string;
  storagePath: string;
  mimeType: string | null;
  fileSizeBytes: number | null;
  signedUrl: string | null;
  createdAt: string;
};

export type DeliveryRecord = {
  id: string;
  deliveryCode: string;
  resellerId: string;
  resellerName: string;
  resellerPhone: string;
  deliveredAt: string;
  expectedReturnAt: string | null;
  status: DeliveryStatus;
  notes: string | null;
  deliveredByName: string | null;
  totalUnits: number;
  openUnits: number;
  totalLiquidationValueMzn: number;
  openConsignmentValueMzn: number;
  items: DeliveryItemRecord[];
  attachments: DeliveryAttachmentRecord[];
  createdAt: string;
  updatedAt: string;
};

export const DELIVERY_STATUS_LABELS: Record<DeliveryStatus, string> = {
  active: "Em consignação",
  partially_settled: "Parcialmente liquidada",
  settled: "Liquidada",
  cancelled: "Cancelada",
};

export const DELIVERY_ITEM_STATUS_LABELS: Record<DeliveryItemStatus, string> = {
  with_reseller: "Com revendedor",
  sold: "Vendido",
  returned: "Devolvido",
  damaged: "Danificado",
  lost: "Perdido",
};

const optionalTrimmed = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((value) => (value && value.length > 0 ? value : null));

export const upsertResellerSchema = z.object({
  id: z.string().uuid().optional(),
  fullName: z.string().trim().min(2, "Indique o nome completo do revendedor.").max(120),
  businessName: optionalTrimmed(120),
  phone: z.string().trim().min(3, "Indique o telefone principal.").max(40),
  altPhone: optionalTrimmed(40),
  documentNumber: optionalTrimmed(60),
  address: optionalTrimmed(250),
  creditLimitMzn: z
    .union([z.coerce.number().min(0), z.literal(""), z.null(), z.undefined()])
    .optional()
    .transform((val) => (val === "" || val === undefined || val === null ? null : Number(val))),
  notes: optionalTrimmed(500),
  isActive: z.boolean().default(true),
});

export const createDeliveryItemSchema = z.object({
  variantId: z.string().uuid("Variante inválida."),
  unitId: z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((value) => (value && value.length > 0 ? value : null)),
  quantity: z.coerce.number().int().min(1).max(5000).default(1),
  agreedLiquidationPriceMzn: z.coerce
    .number()
    .min(0, "Preço de liquidação inválido."),
  notes: optionalTrimmed(250),
});

export const createDeliverySchema = z.object({
  resellerId: z.string().uuid("Selecione um revendedor válido."),
  expectedReturnAt: optionalTrimmed(30),
  notes: optionalTrimmed(500),
  photoPath: optionalTrimmed(400),
  photoPaths: z.array(z.string().trim().min(1).max(400)).max(10).default([]),
  items: z.array(createDeliveryItemSchema).min(1, "Adicione pelo menos um equipamento ou lote."),
});

export const cancelDeliverySchema = z.object({
  deliveryId: z.string().uuid("Entrega inválida."),
  reason: z.string().trim().min(2, "Indique o motivo do cancelamento.").max(200),
});

export const registerDeliveryAttachmentSchema = z.object({
  deliveryId: z.string().uuid("Entrega inválida."),
  fileName: z.string().trim().min(1).max(200),
  storagePath: z.string().trim().min(1).max(400),
  mimeType: optionalTrimmed(120),
  fileSizeBytes: z.number().int().min(0).max(15_000_000).nullable().optional(),
});

export const deleteDeliveryAttachmentSchema = z.object({
  attachmentId: z.string().uuid("Anexo inválido."),
});
