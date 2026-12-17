import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database, Json } from "@/integrations/supabase/types";
import type { TrackingType } from "@/lib/catalog";
import { recordSaleSchema, type SaleItemRecord, type SaleRecord } from "@/lib/finance";
import { assertActiveStaff } from "@/server/staff-guard";
import { notifyTelegramSale } from "@/server/telegram";

export type OpenConsignmentOption = {
  deliveryItemId: string;
  deliveryId: string;
  deliveryCode: string;
  resellerId: string;
  variantId: string;
  productName: string;
  variantName: string;
  sku: string;
  unitId: string | null;
  unitCode: string | null;
  imei: string | null;
  serialNumber: string | null;
  openQuantity: number;
  agreedLiquidationPriceMzn: number;
  suggestedSalePriceMzn: number | null;
};

export type SaleOptionsPayload = {
  resellers: {
    id: string;
    fullName: string;
    businessName: string | null;
    phone: string;
  }[];
  openConsignmentItems: OpenConsignmentOption[];
  directVariants: {
    id: string;
    productName: string;
    variantName: string;
    sku: string;
    trackingType: TrackingType;
    suggestedSalePriceMzn: number | null;
    liquidationPriceMzn: number;
    stockAvailable: number;
  }[];
  availableUnits: {
    id: string;
    variantId: string;
    unitCode: string;
    imei: string | null;
    serialNumber: string | null;
  }[];
};

export const listSaleOptionsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<SaleOptionsPayload> => {
    await assertActiveStaff(context.supabase, context.userId);

    const [
      resellersRes,
      deliveriesRes,
      deliveryItemsRes,
      productsRes,
      variantsRes,
      unitsRes,
    ] = await Promise.all([
      context.supabase
        .from("resellers")
        .select("id, full_name, business_name, phone")
        .order("full_name", { ascending: true }),
      context.supabase
        .from("deliveries")
        .select("id, delivery_code, reseller_id, status")
        .in("status", ["active", "partially_settled"]),
      context.supabase
        .from("delivery_items")
        .select("*")
        .eq("status", "with_reseller"),
      context.supabase.from("products").select("id, name, tracking_type, is_active"),
      context.supabase
        .from("product_variants")
        .select(
          "id, product_id, name, sku, liquidation_price_mzn, suggested_sale_price_mzn, stock_available, is_active",
        ),
      context.supabase
        .from("product_units")
        .select("id, variant_id, unit_code, imei, serial_number, status"),
    ]);

    if (resellersRes.error) throw new Error(resellersRes.error.message);
    if (deliveriesRes.error) throw new Error(deliveriesRes.error.message);
    if (deliveryItemsRes.error) throw new Error(deliveryItemsRes.error.message);
    if (productsRes.error) throw new Error(productsRes.error.message);
    if (variantsRes.error) throw new Error(variantsRes.error.message);
    if (unitsRes.error) throw new Error(unitsRes.error.message);

    const productById = new Map<
      string,
      { name: string; trackingType: TrackingType; isActive: boolean }
    >();
    for (const p of productsRes.data ?? []) {
      productById.set(p.id, {
        name: p.name,
        trackingType: p.tracking_type,
        isActive: p.is_active,
      });
    }

    const variantById = new Map<
      string,
      {
        id: string;
        productId: string;
        productName: string;
        variantName: string;
        sku: string;
        trackingType: TrackingType;
        liquidationPriceMzn: number;
        suggestedSalePriceMzn: number | null;
        stockAvailable: number;
        isActive: boolean;
      }
    >();
    for (const v of variantsRes.data ?? []) {
      const prod = productById.get(v.product_id);
      if (!prod) continue;
      variantById.set(v.id, {
        id: v.id,
        productId: v.product_id,
        productName: prod.name,
        variantName: v.name,
        sku: v.sku,
        trackingType: prod.trackingType,
        liquidationPriceMzn: Number(v.liquidation_price_mzn ?? 0),
        suggestedSalePriceMzn:
          v.suggested_sale_price_mzn === null ? null : Number(v.suggested_sale_price_mzn),
        stockAvailable: v.stock_available,
        isActive: v.is_active && prod.isActive,
      });
    }

    const unitById = new Map<
      string,
      { id: string; variantId: string; unitCode: string; imei: string | null; serialNumber: string | null; status: string }
    >();
    for (const u of unitsRes.data ?? []) {
      unitById.set(u.id, {
        id: u.id,
        variantId: u.variant_id,
        unitCode: u.unit_code,
        imei: u.imei,
        serialNumber: u.serial_number,
        status: u.status,
      });
    }

    const deliveryById = new Map<string, { code: string; resellerId: string }>();
    for (const d of deliveriesRes.data ?? []) {
      deliveryById.set(d.id, { code: d.delivery_code, resellerId: d.reseller_id });
    }

    const openConsignmentItems: OpenConsignmentOption[] = [];
    for (const di of deliveryItemsRes.data ?? []) {
      const del = deliveryById.get(di.delivery_id);
      if (!del) continue;
      const openQty = Math.max(0, di.quantity - di.quantity_sold - di.quantity_returned);
      if (openQty <= 0) continue;
      const v = variantById.get(di.variant_id);
      const u = di.unit_id ? unitById.get(di.unit_id) : undefined;
      openConsignmentItems.push({
        deliveryItemId: di.id,
        deliveryId: di.delivery_id,
        deliveryCode: del.code,
        resellerId: del.resellerId,
        variantId: di.variant_id,
        productName: v?.productName ?? "Produto",
        variantName: v?.variantName ?? "Variante",
        sku: v?.sku ?? "—",
        unitId: di.unit_id,
        unitCode: u?.unitCode ?? null,
        imei: u?.imei ?? null,
        serialNumber: u?.serialNumber ?? null,
        openQuantity: openQty,
        agreedLiquidationPriceMzn: Number(di.agreed_liquidation_price_mzn ?? 0),
        suggestedSalePriceMzn: v?.suggestedSalePriceMzn ?? null,
      });
    }

    return {
      resellers: (resellersRes.data ?? []).map((r) => ({
        id: r.id,
        fullName: r.full_name,
        businessName: r.business_name,
        phone: r.phone,
      })),
      openConsignmentItems,
      directVariants: Array.from(variantById.values())
        .filter((v) => v.isActive && v.stockAvailable > 0)
        .map((v) => ({
          id: v.id,
          productName: v.productName,
          variantName: v.variantName,
          sku: v.sku,
          trackingType: v.trackingType,
          suggestedSalePriceMzn: v.suggestedSalePriceMzn,
          liquidationPriceMzn: v.liquidationPriceMzn,
          stockAvailable: v.stockAvailable,
        })),
      availableUnits: Array.from(unitById.values())
        .filter((u) => u.status === "available")
        .map((u) => ({
          id: u.id,
          variantId: u.variantId,
          unitCode: u.unitCode,
          imei: u.imei,
          serialNumber: u.serialNumber,
        })),
    };
  });

export const listSalesFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<SaleRecord[]> => {
    await assertActiveStaff(context.supabase, context.userId);

    const [
      salesRes,
      saleItemsRes,
      paymentsRes,
      resellersRes,
      productsRes,
      variantsRes,
      unitsRes,
      profilesRes,
    ] = await Promise.all([
      context.supabase.from("sales").select("*").order("sold_at", { ascending: false }),
      context.supabase.from("sale_items").select("*").order("created_at", { ascending: true }),
      context.supabase.from("payments").select("sale_id, amount_mzn, method, proof_photo_paths"),
      context.supabase.from("resellers").select("id, full_name, business_name"),
      context.supabase.from("products").select("id, name"),
      context.supabase.from("product_variants").select("id, product_id, name, sku"),
      context.supabase.from("product_units").select("id, unit_code, imei"),
      context.supabase.from("profiles").select("id, full_name, email"),
    ]);

    if (salesRes.error) throw new Error(salesRes.error.message);
    if (saleItemsRes.error) throw new Error(saleItemsRes.error.message);

    const resellerNameById = new Map<string, string>();
    for (const r of resellersRes.data ?? []) {
      resellerNameById.set(r.id, r.business_name ? `${r.full_name} (${r.business_name})` : r.full_name);
    }

    const productNameById = new Map<string, string>();
    for (const p of productsRes.data ?? []) {
      productNameById.set(p.id, p.name);
    }

    const variantMeta = new Map<string, { name: string; sku: string; productName: string }>();
    for (const v of variantsRes.data ?? []) {
      variantMeta.set(v.id, {
        name: v.name,
        sku: v.sku,
        productName: productNameById.get(v.product_id) ?? "Produto",
      });
    }

    const unitMeta = new Map<string, { unitCode: string; imei: string | null }>();
    for (const u of unitsRes.data ?? []) {
      unitMeta.set(u.id, { unitCode: u.unit_code, imei: u.imei });
    }

    const profileNames = new Map<string, string>();
    for (const p of profilesRes.data ?? []) {
      profileNames.set(p.id, p.full_name || p.email);
    }

    const paidBySale = new Map<string, number>();
    const paymentMethodBySale = new Map<string, PaymentMethod>();
    const proofPathsBySale = new Map<string, string[]>();
    const allPhotoPaths = new Set<string>();
    for (const pay of paymentsRes.data ?? []) {
      if (!pay.sale_id) continue;
      paidBySale.set(pay.sale_id, (paidBySale.get(pay.sale_id) ?? 0) + Number(pay.amount_mzn ?? 0));
      if (!paymentMethodBySale.has(pay.sale_id)) {
        paymentMethodBySale.set(pay.sale_id, pay.method);
      }
      const existing = proofPathsBySale.get(pay.sale_id) ?? [];
      for (const path of pay.proof_photo_paths ?? []) {
        if (!path) continue;
        if (!existing.includes(path)) existing.push(path);
        allPhotoPaths.add(path);
      }
      proofPathsBySale.set(pay.sale_id, existing);
    }

    const itemsBySale = new Map<string, SaleItemRecord[]>();
    for (const row of saleItemsRes.data ?? []) {
      const vMeta = variantMeta.get(row.variant_id);
      const uMeta = row.unit_id ? unitMeta.get(row.unit_id) : undefined;
      const list = itemsBySale.get(row.sale_id) ?? [];
      list.push({
        id: row.id,
        saleId: row.sale_id,
        deliveryItemId: row.delivery_item_id,
        variantId: row.variant_id,
        variantName: vMeta?.name ?? "Variante",
        variantSku: vMeta?.sku ?? "—",
        productName: vMeta?.productName ?? "Produto",
        unitId: row.unit_id,
        unitCode: uMeta?.unitCode ?? null,
        imei: uMeta?.imei ?? null,
        quantity: row.quantity,
        finalUnitPriceMzn: Number(row.final_unit_price_mzn ?? 0),
        liquidationUnitPriceMzn: Number(row.liquidation_unit_price_mzn ?? 0),
      });
      itemsBySale.set(row.sale_id, list);
    }

    const salesList = salesRes.data ?? [];
    const pathsBySale = new Map<string, string[]>();
    for (const sale of salesList) {
      const paths = Array.from(
        new Set([...(sale.photo_paths ?? []), ...(sale.photo_path ? [sale.photo_path] : [])]),
      );
      pathsBySale.set(sale.id, paths);
      for (const path of paths) {
        allPhotoPaths.add(path);
      }
    }
    const photoPaths = Array.from(allPhotoPaths);
    const signedPhotoByPath = new Map<string, string>();
    if (photoPaths.length > 0) {
      const { data: signedList } = await context.supabase.storage
        .from("delivery-attachments")
        .createSignedUrls(photoPaths, 3600);
      for (const entry of signedList ?? []) {
        if (entry.path && entry.signedUrl) {
          signedPhotoByPath.set(entry.path, entry.signedUrl);
        }
      }
    }

    return salesList.map((sale) => {
      const paths = pathsBySale.get(sale.id) ?? [];
      const photoUrls = paths
        .map((path) => signedPhotoByPath.get(path))
        .filter((url): url is string => Boolean(url));
      const paymentProofUrls = (proofPathsBySale.get(sale.id) ?? [])
        .map((path) => signedPhotoByPath.get(path))
        .filter((url): url is string => Boolean(url));
      return {
        id: sale.id,
        saleCode: sale.sale_code,
        channel: sale.channel,
        resellerId: sale.reseller_id,
        resellerName: sale.reseller_id ? (resellerNameById.get(sale.reseller_id) ?? null) : null,
        deliveryId: sale.delivery_id,
        customerName: sale.customer_name,
        customerPhone: sale.customer_phone,
        soldAt: sale.sold_at,
        totalFinalPriceMzn: Number(sale.total_final_price_mzn ?? 0),
        totalLiquidationDueMzn: Number(sale.total_liquidation_due_mzn ?? 0),
        paidAmountMzn: paidBySale.get(sale.id) ?? 0,
        paymentMethod: paymentMethodBySale.get(sale.id) ?? null,
        paymentProofUrls,
        photoPath: paths[0] ?? null,
        photoUrl: photoUrls[0] ?? null,
        photoUrls,
        notes: sale.notes,
        recordedByName: sale.recorded_by ? (profileNames.get(sale.recorded_by) ?? null) : null,
        items: itemsBySale.get(sale.id) ?? [],
      };
    });
  });

export const recordSaleFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => recordSaleSchema.parse(data))
  .handler(async ({ data, context }): Promise<{ saleId: string; saleCode: string }> => {
    await assertActiveStaff(context.supabase, context.userId);

    const rpcItems: Json = data.items.map((item) => ({
      delivery_item_id: item.deliveryItemId,
      variant_id: item.variantId,
      unit_id: item.unitId,
      quantity: item.quantity,
      final_unit_price_mzn: item.finalUnitPriceMzn,
    }));

    const photoPaths = Array.from(
      new Set([...data.photoPaths, ...(data.photoPath ? [data.photoPath] : [])]),
    );
    const paymentProofPaths =
      data.paymentMethod === "cash" ? [] : Array.from(new Set(data.paymentProofPaths));
    const args: Database["public"]["Functions"]["record_sale"]["Args"] = {
      p_channel: data.channel,
      p_reseller_id: data.channel === "consignment" ? data.resellerId : null,
      p_customer_name: data.customerName,
      p_customer_phone: data.customerPhone,
      p_notes: data.notes,
      p_items: rpcItems,
      p_initial_payment_mzn: data.initialPaymentMzn,
      p_payment_method: data.paymentMethod,
      p_payment_reference: data.paymentReference,
      p_photo_path: photoPaths[0] ?? null,
      p_photo_paths: photoPaths,
      p_payment_proof_paths: paymentProofPaths,
    };

    const { data: created, error } = await context.supabase.rpc("record_sale", args);
    if (error) {
      throw new Error(error.message || "Erro ao registar venda.");
    }

    const row = Array.isArray(created) ? created[0] : created;
    if (!row) {
      throw new Error("A venda foi criada, mas não foi possível obter o código gerado.");
    }

    await notifyTelegramSale(context.supabase, context.userId, row.sale_id, {
      channel: data.channel,
      initialPaymentMzn: data.initialPaymentMzn,
      paymentMethod: data.paymentMethod,
      photoPaths,
      paymentProofPaths,
    });

    return { saleId: row.sale_id, saleCode: row.sale_code };
  });
