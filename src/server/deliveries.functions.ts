import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database, Json } from "@/integrations/supabase/types";
import {
  cancelDeliverySchema,
  createDeliverySchema,
  deleteDeliveryAttachmentSchema,
  registerDeliveryAttachmentSchema,
  type DeliveryAttachmentRecord,
  type DeliveryItemRecord,
  type DeliveryRecord,
} from "@/lib/consignment";
import type { TrackingType } from "@/lib/catalog";
import { assertActiveStaff } from "@/server/staff-guard";
import { notifyTelegramDelivery } from "@/server/telegram";

const ATTACHMENT_BUCKET = "delivery-attachments";

export type ConsignmentOptionsPayload = {
  resellers: {
    id: string;
    fullName: string;
    businessName: string | null;
    phone: string;
    creditLimitMzn: number | null;
    activeConsignmentValueMzn: number;
  }[];
  variants: {
    id: string;
    productId: string;
    productName: string;
    variantName: string;
    sku: string;
    trackingType: TrackingType;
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

export const listConsignmentOptionsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<ConsignmentOptionsPayload> => {
    await assertActiveStaff(context.supabase, context.userId);

    const [resellersRes, productsRes, variantsRes, unitsRes, activeDeliveriesRes, openItemsRes] =
      await Promise.all([
        context.supabase
          .from("resellers")
          .select("id, full_name, business_name, phone, credit_limit_mzn")
          .eq("is_active", true)
          .order("full_name", { ascending: true }),
        context.supabase
          .from("products")
          .select("id, name, tracking_type")
          .eq("is_active", true),
        context.supabase
          .from("product_variants")
          .select("id, product_id, name, sku, liquidation_price_mzn, stock_available")
          .eq("is_active", true)
          .gt("stock_available", 0)
          .order("name", { ascending: true }),
        context.supabase
          .from("product_units")
          .select("id, variant_id, unit_code, imei, serial_number")
          .eq("status", "available")
          .order("created_at", { ascending: false }),
        context.supabase
          .from("deliveries")
          .select("id, reseller_id")
          .in("status", ["active", "partially_settled"]),
        context.supabase
          .from("delivery_items")
          .select("delivery_id, quantity, quantity_sold, quantity_returned, agreed_liquidation_price_mzn")
          .eq("status", "with_reseller"),
      ]);

    if (resellersRes.error) throw new Error(resellersRes.error.message);
    if (productsRes.error) throw new Error(productsRes.error.message);
    if (variantsRes.error) throw new Error(variantsRes.error.message);
    if (unitsRes.error) throw new Error(unitsRes.error.message);

    const deliveryReseller = new Map<string, string>();
    for (const d of activeDeliveriesRes.data ?? []) {
      deliveryReseller.set(d.id, d.reseller_id);
    }

    const activeBalanceByReseller = new Map<string, number>();
    for (const item of openItemsRes.data ?? []) {
      const rId = deliveryReseller.get(item.delivery_id);
      if (!rId) continue;
      const openQty = Math.max(0, item.quantity - item.quantity_sold - item.quantity_returned);
      activeBalanceByReseller.set(
        rId,
        (activeBalanceByReseller.get(rId) ?? 0) +
          openQty * Number(item.agreed_liquidation_price_mzn ?? 0),
      );
    }

    const productById = new Map<string, { name: string; trackingType: TrackingType }>();
    for (const p of productsRes.data ?? []) {
      productById.set(p.id, { name: p.name, trackingType: p.tracking_type });
    }

    const variants: ConsignmentOptionsPayload["variants"] = [];
    for (const v of variantsRes.data ?? []) {
      const prod = productById.get(v.product_id);
      if (!prod) continue;
      variants.push({
        id: v.id,
        productId: v.product_id,
        productName: prod.name,
        variantName: v.name,
        sku: v.sku,
        trackingType: prod.trackingType,
        liquidationPriceMzn: Number(v.liquidation_price_mzn ?? 0),
        stockAvailable: v.stock_available,
      });
    }

    return {
      resellers: (resellersRes.data ?? []).map((r) => ({
        id: r.id,
        fullName: r.full_name,
        businessName: r.business_name,
        phone: r.phone,
        creditLimitMzn: r.credit_limit_mzn === null ? null : Number(r.credit_limit_mzn),
        activeConsignmentValueMzn: activeBalanceByReseller.get(r.id) ?? 0,
      })),
      variants,
      availableUnits: (unitsRes.data ?? []).map((u) => ({
        id: u.id,
        variantId: u.variant_id,
        unitCode: u.unit_code,
        imei: u.imei,
        serialNumber: u.serial_number,
      })),
    };
  });

export const listDeliveriesFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<DeliveryRecord[]> => {
    await assertActiveStaff(context.supabase, context.userId);

    const [
      deliveriesRes,
      itemsRes,
      attachmentsRes,
      resellersRes,
      productsRes,
      variantsRes,
      unitsRes,
      profilesRes,
    ] = await Promise.all([
      context.supabase.from("deliveries").select("*").order("delivered_at", { ascending: false }),
      context.supabase.from("delivery_items").select("*").order("created_at", { ascending: true }),
      context.supabase
        .from("delivery_attachments")
        .select("*")
        .order("created_at", { ascending: false }),
      context.supabase.from("resellers").select("id, full_name, business_name, phone"),
      context.supabase.from("products").select("id, name"),
      context.supabase.from("product_variants").select("id, product_id, name, sku"),
      context.supabase.from("product_units").select("id, unit_code, imei, serial_number"),
      context.supabase.from("profiles").select("id, full_name, email"),
    ]);

    if (deliveriesRes.error) throw new Error(deliveriesRes.error.message);
    if (itemsRes.error) throw new Error(itemsRes.error.message);
    if (attachmentsRes.error) throw new Error(attachmentsRes.error.message);

    const resellerById = new Map<string, { name: string; phone: string }>();
    for (const r of resellersRes.data ?? []) {
      resellerById.set(r.id, {
        name: r.business_name ? `${r.full_name} (${r.business_name})` : r.full_name,
        phone: r.phone,
      });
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

    const unitMeta = new Map<
      string,
      { unitCode: string; imei: string | null; serialNumber: string | null }
    >();
    for (const u of unitsRes.data ?? []) {
      unitMeta.set(u.id, {
        unitCode: u.unit_code,
        imei: u.imei,
        serialNumber: u.serial_number,
      });
    }

    const profileNames = new Map<string, string>();
    for (const p of profilesRes.data ?? []) {
      profileNames.set(p.id, p.full_name || p.email);
    }

    const itemsByDelivery = new Map<string, DeliveryItemRecord[]>();
    for (const row of itemsRes.data ?? []) {
      const vMeta = variantMeta.get(row.variant_id);
      const uMeta = row.unit_id ? unitMeta.get(row.unit_id) : undefined;
      const list = itemsByDelivery.get(row.delivery_id) ?? [];
      list.push({
        id: row.id,
        deliveryId: row.delivery_id,
        variantId: row.variant_id,
        variantName: vMeta?.name ?? "Variante",
        variantSku: vMeta?.sku ?? "—",
        productName: vMeta?.productName ?? "Produto",
        unitId: row.unit_id,
        unitCode: uMeta?.unitCode ?? null,
        imei: uMeta?.imei ?? null,
        serialNumber: uMeta?.serialNumber ?? null,
        quantity: row.quantity,
        quantitySold: row.quantity_sold,
        quantityReturned: row.quantity_returned,
        agreedLiquidationPriceMzn: Number(row.agreed_liquidation_price_mzn ?? 0),
        status: row.status,
        notes: row.notes,
      });
      itemsByDelivery.set(row.delivery_id, list);
    }

    const attachmentsList = attachmentsRes.data ?? [];
    const signedUrlsByPath = new Map<string, string>();
    if (attachmentsList.length > 0) {
      const paths = attachmentsList.map((a) => a.storage_path);
      const { data: signedList } = await context.supabase.storage
        .from(ATTACHMENT_BUCKET)
        .createSignedUrls(paths, 3600);
      for (const entry of signedList ?? []) {
        if (entry.path && entry.signedUrl) {
          signedUrlsByPath.set(entry.path, entry.signedUrl);
        }
      }
    }

    const attachmentsByDelivery = new Map<string, DeliveryAttachmentRecord[]>();
    for (const att of attachmentsList) {
      const list = attachmentsByDelivery.get(att.delivery_id) ?? [];
      list.push({
        id: att.id,
        deliveryId: att.delivery_id,
        fileName: att.file_name,
        storagePath: att.storage_path,
        mimeType: att.mime_type,
        fileSizeBytes: att.file_size_bytes,
        signedUrl: signedUrlsByPath.get(att.storage_path) ?? null,
        createdAt: att.created_at,
      });
      attachmentsByDelivery.set(att.delivery_id, list);
    }

    return (deliveriesRes.data ?? []).map((del) => {
      const reseller = resellerById.get(del.reseller_id);
      const items = itemsByDelivery.get(del.id) ?? [];
      const totalUnits = items.reduce((sum, i) => sum + i.quantity, 0);
      const openUnits = items.reduce(
        (sum, i) =>
          i.status === "with_reseller"
            ? sum + Math.max(0, i.quantity - i.quantitySold - i.quantityReturned)
            : sum,
        0,
      );
      const totalLiquidationValueMzn = items.reduce(
        (sum, i) => sum + i.quantity * i.agreedLiquidationPriceMzn,
        0,
      );
      const openConsignmentValueMzn = items.reduce((sum, i) => {
        if (i.status !== "with_reseller") return sum;
        const openQty = Math.max(0, i.quantity - i.quantitySold - i.quantityReturned);
        return sum + openQty * i.agreedLiquidationPriceMzn;
      }, 0);

      return {
        id: del.id,
        deliveryCode: del.delivery_code,
        resellerId: del.reseller_id,
        resellerName: reseller?.name ?? "Revendedor",
        resellerPhone: reseller?.phone ?? "—",
        deliveredAt: del.delivered_at,
        expectedReturnAt: del.expected_return_at,
        status: del.status,
        notes: del.notes,
        deliveredByName: del.delivered_by ? (profileNames.get(del.delivered_by) ?? null) : null,
        totalUnits,
        openUnits,
        totalLiquidationValueMzn,
        openConsignmentValueMzn,
        items,
        attachments: attachmentsByDelivery.get(del.id) ?? [],
        createdAt: del.created_at,
        updatedAt: del.updated_at,
      };
    });
  });

export const createDeliveryFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => createDeliverySchema.parse(data))
  .handler(async ({ data, context }): Promise<{ deliveryId: string; deliveryCode: string }> => {
    await assertActiveStaff(context.supabase, context.userId);

    const rpcItems: Json = data.items.map((item) => ({
      variant_id: item.variantId,
      unit_id: item.unitId,
      quantity: item.unitId ? 1 : item.quantity,
      agreed_liquidation_price_mzn: item.agreedLiquidationPriceMzn,
      notes: item.notes,
    }));

    const photoPaths = Array.from(
      new Set([...data.photoPaths, ...(data.photoPath ? [data.photoPath] : [])]),
    );
    const rpcArgs: Database["public"]["Functions"]["create_consignment_delivery"]["Args"] = {
      p_reseller_id: data.resellerId,
      p_expected_return_at: data.expectedReturnAt,
      p_notes: data.notes,
      p_items: rpcItems,
      p_photo_path: photoPaths[0] ?? null,
      p_photo_paths: photoPaths,
    };

    const { data: created, error } = await context.supabase.rpc(
      "create_consignment_delivery",
      rpcArgs,
    );

    if (error) {
      throw new Error(error.message || "Erro ao registar entrega em consignação.");
    }

    const row = Array.isArray(created) ? created[0] : created;
    if (!row) {
      throw new Error("A entrega foi criada, mas não foi possível ler a guia gerada.");
    }

    await notifyTelegramDelivery(context.supabase, context.userId, row.delivery_id, photoPaths);

    return {
      deliveryId: row.delivery_id,
      deliveryCode: row.delivery_code,
    };
  });

export const cancelDeliveryFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => cancelDeliverySchema.parse(data))
  .handler(async ({ data, context }): Promise<{ cancelled: true }> => {
    await assertActiveStaff(context.supabase, context.userId);

    const { error } = await context.supabase.rpc("cancel_consignment_delivery", {
      p_delivery_id: data.deliveryId,
      p_reason: data.reason,
    });

    if (error) {
      throw new Error(error.message || "Erro ao cancelar entrega.");
    }

    return { cancelled: true };
  });

export const registerDeliveryAttachmentFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => registerDeliveryAttachmentSchema.parse(data))
  .handler(async ({ data, context }) => {
    await assertActiveStaff(context.supabase, context.userId);

    const { data: inserted, error } = await context.supabase
      .from("delivery_attachments")
      .insert({
        delivery_id: data.deliveryId,
        file_name: data.fileName,
        storage_path: data.storagePath,
        mime_type: data.mimeType ?? null,
        file_size_bytes: data.fileSizeBytes ?? null,
        uploaded_by: context.userId,
      })
      .select("*")
      .single();

    if (error || !inserted) {
      throw new Error(error?.message || "Erro ao registar anexo da entrega.");
    }

    return inserted;
  });

export const deleteDeliveryAttachmentFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => deleteDeliveryAttachmentSchema.parse(data))
  .handler(async ({ data, context }) => {
    await assertActiveStaff(context.supabase, context.userId);

    const { data: existing, error: fetchError } = await context.supabase
      .from("delivery_attachments")
      .select("id, storage_path")
      .eq("id", data.attachmentId)
      .maybeSingle();

    if (fetchError || !existing) {
      throw new Error("Anexo não encontrado.");
    }

    await context.supabase.storage.from(ATTACHMENT_BUCKET).remove([existing.storage_path]);

    const { error: deleteError } = await context.supabase
      .from("delivery_attachments")
      .delete()
      .eq("id", data.attachmentId);

    if (deleteError) {
      throw new Error(deleteError.message || "Erro ao remover anexo.");
    }

    return { deletedId: data.attachmentId };
  });
