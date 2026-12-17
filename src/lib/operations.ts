import { z } from "zod";

export type StoreSettingsRecord = {
  id: string;
  storeName: string;
  currencyCode: string;
  defaultConsignmentDays: number;
  lowStockNotificationsEnabled: boolean;
  overdueDeliveryNotificationsEnabled: boolean;
  resellerDebtAlertThresholdMzn: number;
  whatsappNotificationsEnabled: boolean;
  whatsappNotifyPhone: string | null;
  telegramNotificationsEnabled: boolean;
  telegramChatId: string | null;
  dailyReportEnabled: boolean;
  dailyReportEmail: string | null;
  dailyReportIncludeTelegram: boolean;
  updatedAt: string;
};

export type AuditLogRecord = {
  id: string;
  actorId: string | null;
  actorName: string;
  entityType: string;
  entityId: string | null;
  action: string;
  summary: string;
  details: Record<string, unknown>;
  createdAt: string;
};

export type OperationalAlertSeverity = "critical" | "warning" | "info";
export type OperationalAlertCategory =
  | "overdue_delivery"
  | "reseller_debt"
  | "credit_limit"
  | "pending_inspection"
  | "low_stock";

export type OperationalAlertRecord = {
  key: string;
  category: OperationalAlertCategory;
  severity: OperationalAlertSeverity;
  title: string;
  description: string;
  targetSection: "deliveries" | "finance" | "resellers" | "returns" | "inventory";
  isRead: boolean;
  createdAt: string;
};

export type ReportsPayload = {
  kpis: {
    totalFinalSalesMzn: number;
    totalLiquidationDueMzn: number;
    estimatedCostMzn: number;
    estimatedGrossMarginMzn: number;
    totalPaymentsReceivedMzn: number;
    outstandingBalanceMzn: number;
    collectionRatePercent: number;
    unitsSold: number;
    inventoryCostValueMzn: number;
    inventoryLiquidationValueMzn: number;
  };
  dailySeries: {
    dateKey: string;
    label: string;
    salesMzn: number;
    receivedMzn: number;
  }[];
  topProducts: {
    variantId: string;
    productName: string;
    variantName: string;
    sku: string;
    unitsSold: number;
    liquidationRevenueMzn: number;
    estimatedMarginMzn: number;
  }[];
  resellerPerformance: {
    resellerId: string;
    resellerName: string;
    openUnits: number;
    openValueMzn: number;
    soldLiquidationMzn: number;
    paidMzn: number;
    balanceReceivableMzn: number;
  }[];
};

export const ENTITY_TYPE_LABELS: Record<string, string> = {
  product: "Produto",
  variant: "Variante",
  category: "Categoria",
  unit: "Unidade",
  reseller: "Revendedor",
  delivery: "Entrega",
  sale: "Venda",
  payment: "Pagamento",
  return: "Devolução",
  staff: "Equipa",
  settings: "Definições",
};

export const ALERT_CATEGORY_LABELS: Record<OperationalAlertCategory, string> = {
  overdue_delivery: "Entrega em atraso",
  reseller_debt: "Saldo pendente",
  credit_limit: "Limite de crédito",
  pending_inspection: "Inspecção pendente",
  low_stock: "Stock baixo",
};

export const updateStoreSettingsSchema = z.object({
  storeName: z.string().trim().min(2, "Indique o nome da loja.").max(80),
  defaultConsignmentDays: z.coerce
    .number()
    .int()
    .min(1, "Mínimo 1 dia.")
    .max(365, "Máximo 365 dias."),
  lowStockNotificationsEnabled: z.boolean(),
  overdueDeliveryNotificationsEnabled: z.boolean(),
  resellerDebtAlertThresholdMzn: z.coerce.number().min(0, "Valor inválido."),
  whatsappNotificationsEnabled: z.boolean().default(false),
  whatsappNotifyPhone: z
    .string()
    .trim()
    .max(40)
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null)),
  telegramNotificationsEnabled: z.boolean().default(false),
  telegramChatId: z
    .string()
    .trim()
    .max(80)
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null)),
  dailyReportEnabled: z.boolean().default(false),
  dailyReportEmail: z
    .string()
    .trim()
    .max(120)
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null))
    .refine((v) => v === null || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), {
      message: "Indique um email válido para o relatório diário.",
    }),
  dailyReportIncludeTelegram: z.boolean().default(true),
});

export const reportsFilterSchema = z.object({
  days: z.coerce.number().int().min(0).max(3650).default(30),
});

export const markAlertReadSchema = z.object({
  alertKey: z.string().trim().min(1).max(200),
});
