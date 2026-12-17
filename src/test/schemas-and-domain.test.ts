import { describe, expect, it } from "vitest";
import { createStaffSchema, updateStaffSchema } from "@/lib/auth";
import {
  adjustQuantityStockSchema,
  formatMzn,
  registerUnitSchema,
  slugifyCategory,
  upsertCategorySchema,
  upsertProductSchema,
  upsertVariantSchema,
} from "@/lib/catalog";
import {
  cancelDeliverySchema,
  createDeliverySchema,
  upsertResellerSchema,
} from "@/lib/consignment";
import {
  inspectReturnSchema,
  recordPaymentSchema,
  recordReturnSchema,
  recordSaleSchema,
} from "@/lib/finance";
import {
  addDaysIsoDate,
  buildDeliveryReceiptMessage,
  buildResellerBalanceMessage,
  buildWhatsAppUrl,
  escapeHtml,
} from "@/lib/integrations";
import {
  extractIdentifierCandidates,
  findMatchingAvailableUnit,
  findMatchingConsignmentItem,
  findMatchingVariantFallback,
} from "@/lib/device-match";
import {
  buildDailyReportEmailHtml,
  buildDailyReportTelegramText,
  getMaputoDayBounds,
} from "@/lib/daily-report";
import { reportsFilterSchema, updateStoreSettingsSchema } from "@/lib/operations";
import {
  buildTelegramDeliveryMessage,
  buildTelegramPaymentMessage,
  buildTelegramReturnMessage,
  buildTelegramSaleMessage,
} from "@/lib/telegram-messages";
import { extractedLabelResultSchema } from "@/lib/vision";

const SAMPLE_UUID = "00000000-0000-4000-8000-000000000001";

describe("StockControl domain schemas and helpers", () => {
  it("validates staff creation and restricts roles to admin/operator", () => {
    const valid = createStaffSchema.parse({
      fullName: "Maria Sitoe",
      email: "MARIA@EMPRESA.CO.MZ",
      password: "password123",
      phone: " 841234567 ",
      role: "operator",
    });

    expect(valid.email).toBe("maria@empresa.co.mz");
    expect(valid.phone).toBe("841234567");
    expect(() =>
      createStaffSchema.parse({
        fullName: "X",
        email: "invalid",
        password: "123",
        role: "reseller",
      }),
    ).toThrow();

    const updated = updateStaffSchema.parse({
      userId: SAMPLE_UUID,
      fullName: "Maria Sitoe",
      phone: "",
      role: "admin",
      isActive: true,
    });
    expect(updated.phone).toBeNull();
  });

  it("formats MZN currency and normalizes category slugs", () => {
    expect(slugifyCategory("Acessórios & Áudio")).toBe("acessorios-audio");
    expect(formatMzn(1500)).toContain("MT");

    const cat = upsertCategorySchema.parse({ name: "Smartphones", description: "" });
    expect(cat.description).toBeNull();

    const prod = upsertProductSchema.parse({
      name: "iPhone 15",
      trackingType: "unit",
      categoryId: "",
      minStockAlert: "3",
    });
    expect(prod.categoryId).toBeNull();
    expect(prod.minStockAlert).toBe(3);

    const prodDefault = upsertProductSchema.parse({
      name: "Starlink Standard",
      trackingType: "unit",
    });
    expect(prodDefault.minStockAlert).toBe(0);

    const variant = upsertVariantSchema.parse({
      productId: SAMPLE_UUID,
      sku: "ip15-128-blk",
      name: "128GB Preto",
      costPriceMzn: "40000",
      liquidationPriceMzn: "48000",
      suggestedSalePriceMzn: "",
      minStockAlert: "2",
    });
    expect(variant.sku).toBe("IP15-128-BLK");
    expect(variant.suggestedSalePriceMzn).toBeNull();

    const unit = registerUnitSchema.parse({
      variantId: SAMPLE_UUID,
      unitCode: "SC-001",
      imei: "",
      serialNumber: "SN123",
    });
    expect(unit.imei).toBeNull();

    const adj = adjustQuantityStockSchema.parse({
      variantId: SAMPLE_UUID,
      bucket: "available",
      direction: "in",
      quantity: 5,
      reason: "Compra fornecedor",
    });
    expect(adj.quantity).toBe(5);
  });

  it("validates resellers, consignment deliveries, sales, returns, and payments", () => {
    const reseller = upsertResellerSchema.parse({
      fullName: "Carlos Machel",
      phone: "841112233",
      creditLimitMzn: "",
    });
    expect(reseller.creditLimitMzn).toBeNull();

    const quickReseller = upsertResellerSchema.parse({
      fullName: "Cliton",
      phone: "841234567",
      isActive: true,
    });
    expect(quickReseller.creditLimitMzn).toBeNull();

    const delivery = createDeliverySchema.parse({
      resellerId: SAMPLE_UUID,
      photoPath: "deliveries/123-foto.jpg",
      photoPaths: ["deliveries/123-foto.jpg", "deliveries/124-foto2.jpg"],
      items: [
        {
          variantId: SAMPLE_UUID,
          unitId: SAMPLE_UUID,
          quantity: 1,
          agreedLiquidationPriceMzn: 25000,
        },
      ],
    });
    expect(delivery.items).toHaveLength(1);
    expect(delivery.photoPath).toBe("deliveries/123-foto.jpg");
    expect(delivery.photoPaths).toEqual([
      "deliveries/123-foto.jpg",
      "deliveries/124-foto2.jpg",
    ]);

    expect(() =>
      cancelDeliverySchema.parse({ deliveryId: SAMPLE_UUID, reason: "" }),
    ).toThrow();

    const sale = recordSaleSchema.parse({
      channel: "consignment",
      resellerId: SAMPLE_UUID,
      initialPaymentMzn: 10000,
      paymentMethod: "mpesa",
      paymentProofPaths: ["payments/1-mpesa.jpg", "payments/2-mpesa.jpg"],
      photoPath: "sales/123-venda.jpg",
      photoPaths: ["sales/123-venda.jpg", "sales/124-venda2.jpg"],
      items: [
        {
          deliveryItemId: SAMPLE_UUID,
          quantity: 1,
          finalUnitPriceMzn: 28000,
        },
      ],
    });
    expect(sale.paymentMethod).toBe("mpesa");
    expect(sale.paymentProofPaths).toEqual([
      "payments/1-mpesa.jpg",
      "payments/2-mpesa.jpg",
    ]);
    expect(sale.photoPath).toBe("sales/123-venda.jpg");
    expect(sale.photoPaths).toEqual([
      "sales/123-venda.jpg",
      "sales/124-venda2.jpg",
    ]);

    const payment = recordPaymentSchema.parse({
      resellerId: SAMPLE_UUID,
      amountMzn: 5000,
      method: "emola",
      proofPhotoPaths: ["payments/emola-recibo.jpg"],
    });
    expect(payment.amountMzn).toBe(5000);
    expect(payment.proofPhotoPaths).toEqual(["payments/emola-recibo.jpg"]);

    const ret = recordReturnSchema.parse({
      deliveryItemId: SAMPLE_UUID,
      quantity: 1,
      reason: "Não vendido",
      photoPaths: ["returns/1-frente.jpg", "returns/2-verso.jpg"],
    });
    expect(ret.quantity).toBe(1);
    expect(ret.photoPaths).toEqual([
      "returns/1-frente.jpg",
      "returns/2-verso.jpg",
    ]);

    expect(() =>
      recordReturnSchema.parse({
        deliveryItemId: SAMPLE_UUID,
        quantity: 1,
        reason: "Muitas fotos",
        photoPaths: Array.from({ length: 11 }, (_, idx) => `returns/${idx}.jpg`),
      }),
    ).toThrow();

    const inspection = inspectReturnSchema.parse({
      returnId: SAMPLE_UUID,
      decision: "approved_available",
    });
    expect(inspection.decision).toBe("approved_available");
  });

  it("validates store settings and builds Mozambique WhatsApp links safely", () => {
    const settings = updateStoreSettingsSchema.parse({
      storeName: "FA StockControl",
      defaultConsignmentDays: 14,
      lowStockNotificationsEnabled: true,
      overdueDeliveryNotificationsEnabled: true,
      resellerDebtAlertThresholdMzn: 500,
      whatsappNotificationsEnabled: true,
      whatsappNotifyPhone: "+258 84 000 0000",
      telegramNotificationsEnabled: true,
      telegramChatId: "123456789",
    });
    expect(settings.defaultConsignmentDays).toBe(14);
    expect(settings.whatsappNotificationsEnabled).toBe(true);
    expect(settings.telegramChatId).toBe("123456789");
    expect(reportsFilterSchema.parse({ days: 30 }).days).toBe(30);

    const wa = buildWhatsAppUrl("84 773 1016", "Teste");
    expect(wa).toBe("https://wa.me/258847731016?text=Teste");
    expect(buildWhatsAppUrl("123", "Teste")).toBeNull();

    const balanceMsg = buildResellerBalanceMessage({
      storeName: "FA Store",
      resellerName: "Carlos",
      openUnits: 2,
      openConsignmentValueMzn: 20000,
      balanceReceivableMzn: 5000,
    });
    expect(balanceMsg).toContain("Carlos");
    expect(balanceMsg).toContain("FA Store");

    const deliveryMsg = buildDeliveryReceiptMessage({
      storeName: "FA Store",
      deliveryCode: "ENT-20261217-0001",
      resellerName: "Carlos",
      totalUnits: 2,
      totalLiquidationValueMzn: 20000,
      expectedReturnAt: "2026-12-31",
    });
    expect(deliveryMsg).toContain("ENT-20261217-0001");

    expect(addDaysIsoDate(7)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(escapeHtml('<script>"alert"</script>')).toBe(
      "&lt;script&gt;&quot;alert&quot;&lt;/script&gt;",
    );
  });

  it("validates variant inline units/stock and AI label extraction payloads", () => {
    const variantWithUnits = upsertVariantSchema.parse({
      productId: SAMPLE_UUID,
      sku: "ip15p-256-blk",
      name: "256GB · Preto",
      costPriceMzn: 45000,
      liquidationPriceMzn: 52000,
      initialUnits: [
        {
          unitCode: "356938110123456",
          imei: "356938110123456",
          serialNumber: "F2LXY12345",
          conditionNotes: "IMEI2: 356938110999999",
        },
      ],
    });
    expect(variantWithUnits.sku).toBe("IP15P-256-BLK");
    expect(variantWithUnits.initialUnits).toHaveLength(1);

    const extracted = extractedLabelResultSchema.parse({
      productName: "iPhone 15 Pro",
      brand: "Apple",
      model: "A3102",
      color: "Preto Titânio",
      storage: "256GB",
      units: [
        {
          unitCode: "356938110123456",
          imei: "356938110123456",
          imei2: null,
          serialNumber: "F2LXY12345",
        },
      ],
    });
    expect(extracted.units[0]?.imei).toBe("356938110123456");
    expect(extracted.storage).toBe("256GB");

    const candidates = extractIdentifierCandidates([extracted]);
    expect(candidates).toContain("356938110123456");
    expect(candidates).toContain("F2LXY12345");

    const matchedUnit = findMatchingAvailableUnit(candidates, [
      {
        id: "u1",
        variantId: "v1",
        unitCode: "SC-001",
        imei: "356938110123456",
        serialNumber: null,
      },
    ]);
    expect(matchedUnit?.id).toBe("u1");

    const matchedConsignment = findMatchingConsignmentItem(["f2lxy12345"], [
      {
        deliveryItemId: "di1",
        resellerId: "r1",
        variantId: "v1",
        productName: "iPhone 15 Pro",
        variantName: "256GB Preto",
        sku: "IP15P-256-BLK",
        unitId: "u1",
        unitCode: "SC-001",
        imei: "356938110123456",
        serialNumber: "F2LXY12345",
      },
    ]);
    expect(matchedConsignment?.deliveryItemId).toBe("di1");

    const matchedVariant = findMatchingVariantFallback([extracted], [
      {
        id: "v1",
        productName: "iPhone 15 Pro",
        variantName: "256GB · Preto Titânio",
        sku: "IP15P-256-BLK",
      },
    ]);
    expect(matchedVariant?.id).toBe("v1");
  });

  it("formats Telegram real-time notification messages safely with HTML escaping", () => {
    const delMsg = buildTelegramDeliveryMessage({
      storeName: "FA <Electronics>",
      deliveryCode: "ENT-20261217-0001",
      resellerName: "Carlos & Filhos",
      staffName: "João",
      expectedReturnAt: "2026-12-31",
      notes: "Com carregador",
      photoCount: 2,
      items: [
        {
          productName: "iPhone 15 Pro",
          variantName: "256GB Preto",
          imei: "356938110123456",
          quantity: 1,
          unitPriceMzn: 52000,
        },
      ],
    });
    expect(delMsg).toContain("ENT-20261217-0001");
    expect(delMsg).toContain("FA &lt;Electronics&gt;");
    expect(delMsg).toContain("IMEI: 356938110123456");
    expect(delMsg).toContain("Fotos anexadas:");

    const saleMsg = buildTelegramSaleMessage({
      storeName: "FA Store",
      saleCode: "VND-20261217-0001",
      channel: "direct",
      staffName: "João",
      resellerName: null,
      customerName: "Ana",
      totalFinalPriceMzn: 48000,
      initialPaymentMzn: 48000,
      paymentMethod: "mpesa",
      productPhotoCount: 1,
      proofPhotoCount: 1,
      notes: null,
      items: [
        {
          productName: "Starlink Standard",
          variantName: "Kit V4",
          serialNumber: "SN-SL-01",
          quantity: 1,
          unitPriceMzn: 48000,
        },
      ],
    });
    expect(saleMsg).toContain("VND-20261217-0001");
    expect(saleMsg).toContain("M-Pesa");
    expect(saleMsg).toContain("1 comprovativo(s)");

    const retMsg = buildTelegramReturnMessage({
      storeName: "FA Store",
      returnCode: "DEV-20261217-0001",
      deliveryCode: "ENT-20261217-0001",
      staffName: "João",
      resellerName: "Carlos",
      productName: "iPhone 15 Pro",
      variantName: "256GB Preto",
      unitCode: "SC-001",
      imei: "356938110123456",
      serialNumber: null,
      quantity: 1,
      reason: "Cliente desistiu",
      notes: null,
      photoCount: 2,
    });
    expect(retMsg).toContain("DEV-20261217-0001");
    expect(retMsg).toContain("Cliente desistiu");

    const payMsg = buildTelegramPaymentMessage({
      storeName: "FA Store",
      paymentCode: "PAG-20261217-0001",
      staffName: "João",
      resellerName: "Carlos",
      saleCode: null,
      amountMzn: 15000,
      method: "emola",
      proofPhotoCount: 1,
      notes: null,
    });
    expect(payMsg).toContain("PAG-20261217-0001");
    expect(payMsg).toContain("e-Mola");
  });

  it("builds Maputo daily email & Telegram report summaries safely", () => {
    const bounds = getMaputoDayBounds("2026-12-17");
    expect(bounds.displayDate).toBe("17/12/2026");
    expect(bounds.startIso).toBe("2026-12-16T22:00:00.000Z");

    const settings = updateStoreSettingsSchema.parse({
      storeName: "FA Store",
      defaultConsignmentDays: 14,
      lowStockNotificationsEnabled: true,
      overdueDeliveryNotificationsEnabled: true,
      resellerDebtAlertThresholdMzn: 0,
      dailyReportEnabled: true,
      dailyReportEmail: "admin@fa-stockcontrol.online",
      dailyReportIncludeTelegram: true,
    });
    expect(settings.dailyReportEmail).toBe("admin@fa-stockcontrol.online");

    const summary = {
      dateKey: "2026-12-17",
      displayDate: "17/12/2026",
      storeName: "FA <Store>",
      stockEntries: [
        {
          time: "09:15",
          productName: "iPhone 15 Pro",
          variantName: "256GB Preto",
          unitCode: "SC-001",
          imei: "356938110123456",
          serialNumber: null,
          quantity: 1,
          reason: "Entrada inicial",
          staffName: "Abelício",
        },
      ],
      deliveries: [],
      sales: [],
      returns: [],
      payments: [],
      totals: {
        stockEntriesUnits: 1,
        deliveriesCount: 0,
        deliveriesUnits: 0,
        deliveriesValueMzn: 0,
        salesCount: 0,
        salesTotalMzn: 0,
        returnsCount: 0,
        returnsUnits: 0,
        paymentsTotalMzn: 0,
        currentAvailableUnits: 10,
        currentResellerUnits: 2,
        currentReceivableMzn: 50000,
      },
    };

    const html = buildDailyReportEmailHtml(summary);
    expect(html).toContain("FA &lt;Store&gt;");
    expect(html).toContain("356938110123456");

    const tg = buildDailyReportTelegramText(summary);
    expect(tg).toContain("17/12/2026");
    expect(tg).toContain("1 un.");
  });
});
