import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  inspectReturnSchema,
  recordPaymentSchema,
  recordReturnSchema,
  type ConsignmentReturnRecord,
  type PaymentRecord,
  type ResellerStatementDetail,
  type ResellerStatementSummary,
} from "@/lib/finance";
import { assertActiveAdmin, assertActiveStaff } from "@/server/staff-guard";
import { notifyTelegramPayment, notifyTelegramReturn } from "@/server/telegram";

const resellerStatementInputSchema = z.object({
  resellerId: z.string().uuid("Revendedor inválido."),
});

export const listReturnsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<ConsignmentReturnRecord[]> => {
    await assertActiveStaff(context.supabase, context.userId);

    const [
      returnsRes,
      resellersRes,
      deliveriesRes,
      productsRes,
      variantsRes,
      unitsRes,
      profilesRes,
    ] = await Promise.all([
      context.supabase
        .from("consignment_returns")
        .select("*")
        .order("returned_at", { ascending: false }),
      context.supabase.from("resellers").select("id, full_name, business_name"),
      context.supabase.from("deliveries").select("id, delivery_code"),
      context.supabase.from("products").select("id, name"),
      context.supabase.from("product_variants").select("id, product_id, name, sku"),
      context.supabase.from("product_units").select("id, unit_code, imei"),
      context.supabase.from("profiles").select("id, full_name, email"),
    ]);

    if (returnsRes.error) throw new Error(returnsRes.error.message);

    const resellerNames = new Map<string, string>();
    for (const r of resellersRes.data ?? []) {
      resellerNames.set(r.id, r.business_name ? `${r.full_name} (${r.business_name})` : r.full_name);
    }

    const deliveryCodes = new Map<string, string>();
    for (const d of deliveriesRes.data ?? []) {
      deliveryCodes.set(d.id, d.delivery_code);
    }

    const productNames = new Map<string, string>();
    for (const p of productsRes.data ?? []) {
      productNames.set(p.id, p.name);
    }

    const variantMeta = new Map<string, { name: string; sku: string; productName: string }>();
    for (const v of variantsRes.data ?? []) {
      variantMeta.set(v.id, {
        name: v.name,
        sku: v.sku,
        productName: productNames.get(v.product_id) ?? "Produto",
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

    const returnsList = returnsRes.data ?? [];
    const pathsByReturn = new Map<string, string[]>();
    const allPhotoPaths = new Set<string>();
    for (const row of returnsList) {
      const paths = Array.from(
        new Set([...(row.photo_paths ?? []), ...(row.photo_path ? [row.photo_path] : [])]),
      );
      pathsByReturn.set(row.id, paths);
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

    return returnsList.map((row) => {
      const vMeta = variantMeta.get(row.variant_id);
      const uMeta = row.unit_id ? unitMeta.get(row.unit_id) : undefined;
      const paths = pathsByReturn.get(row.id) ?? [];
      const photoUrls = paths
        .map((path) => signedPhotoByPath.get(path))
        .filter((url): url is string => Boolean(url));
      return {
        id: row.id,
        returnCode: row.return_code,
        resellerId: row.reseller_id,
        resellerName: resellerNames.get(row.reseller_id) ?? "Revendedor",
        deliveryId: row.delivery_id,
        deliveryCode: deliveryCodes.get(row.delivery_id) ?? "—",
        deliveryItemId: row.delivery_item_id,
        variantId: row.variant_id,
        variantName: vMeta?.name ?? "Variante",
        variantSku: vMeta?.sku ?? "—",
        productName: vMeta?.productName ?? "Produto",
        unitId: row.unit_id,
        unitCode: uMeta?.unitCode ?? null,
        imei: uMeta?.imei ?? null,
        quantity: row.quantity,
        inspectionStatus: row.inspection_status,
        reason: row.reason,
        inspectionNotes: row.inspection_notes,
        photoPath: paths[0] ?? null,
        photoUrl: photoUrls[0] ?? null,
        photoUrls,
        returnedAt: row.returned_at,
        inspectedAt: row.inspected_at,
        recordedByName: row.recorded_by ? (profileNames.get(row.recorded_by) ?? null) : null,
        inspectedByName: row.inspected_by ? (profileNames.get(row.inspected_by) ?? null) : null,
      };
    });
  });

export const recordConsignmentReturnFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => recordReturnSchema.parse(data))
  .handler(async ({ data, context }): Promise<{ returnId: string; returnCode: string }> => {
    await assertActiveStaff(context.supabase, context.userId);

    const photoPaths = Array.from(
      new Set([...data.photoPaths, ...(data.photoPath ? [data.photoPath] : [])]),
    );
    const { data: created, error } = await context.supabase.rpc("record_consignment_return", {
      p_delivery_item_id: data.deliveryItemId,
      p_quantity: data.quantity,
      p_reason: data.reason,
      p_notes: data.notes,
      p_photo_path: photoPaths[0] ?? null,
      p_photo_paths: photoPaths,
    });

    if (error) {
      throw new Error(error.message || "Erro ao registar devolução.");
    }

    const row = Array.isArray(created) ? created[0] : created;
    if (!row) {
      throw new Error("Devolução registada, mas não foi possível ler o código gerado.");
    }

    await notifyTelegramReturn(context.supabase, context.userId, row.return_id, photoPaths);

    return { returnId: row.return_id, returnCode: row.return_code };
  });

export const inspectConsignmentReturnFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => inspectReturnSchema.parse(data))
  .handler(async ({ data, context }): Promise<{ inspected: true }> => {
    await assertActiveAdmin(context.supabase, context.userId);

    const { error } = await context.supabase.rpc("inspect_consignment_return", {
      p_return_id: data.returnId,
      p_decision: data.decision,
      p_inspection_notes: data.inspectionNotes,
    });

    if (error) {
      throw new Error(error.message || "Erro ao concluir inspecção da devolução.");
    }

    return { inspected: true };
  });

export const listFinanceOverviewFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(
    async ({
      context,
    }): Promise<{
      payments: PaymentRecord[];
      resellerStatements: ResellerStatementSummary[];
      totals: {
        totalReceivedMzn: number;
        totalLiquidationDueMzn: number;
        balanceReceivableMzn: number;
        openConsignmentValueMzn: number;
      };
    }> => {
      await assertActiveStaff(context.supabase, context.userId);

      const [
        resellersRes,
        deliveriesRes,
        deliveryItemsRes,
        salesRes,
        paymentsRes,
        profilesRes,
      ] = await Promise.all([
        context.supabase
          .from("resellers")
          .select("id, full_name, business_name, phone, is_active")
          .order("full_name", { ascending: true }),
        context.supabase
          .from("deliveries")
          .select("id, reseller_id, status, delivered_at")
          .in("status", ["active", "partially_settled"]),
        context.supabase
          .from("delivery_items")
          .select(
            "delivery_id, quantity, quantity_sold, quantity_returned, agreed_liquidation_price_mzn, status",
          )
          .eq("status", "with_reseller"),
        context.supabase
          .from("sales")
          .select("id, sale_code, channel, reseller_id, total_liquidation_due_mzn, sold_at"),
        context.supabase
          .from("payments")
          .select("*")
          .order("paid_at", { ascending: false }),
        context.supabase.from("profiles").select("id, full_name, email"),
      ]);

      if (resellersRes.error) throw new Error(resellersRes.error.message);
      if (salesRes.error) throw new Error(salesRes.error.message);
      if (paymentsRes.error) throw new Error(paymentsRes.error.message);

      const resellerNameById = new Map<string, string>();
      for (const r of resellersRes.data ?? []) {
        resellerNameById.set(
          r.id,
          r.business_name ? `${r.full_name} (${r.business_name})` : r.full_name,
        );
      }

      const saleCodeById = new Map<string, string>();
      const dueByReseller = new Map<string, number>();
      const lastActivityByReseller = new Map<string, string>();

      const trackActivity = (resellerId: string, iso: string) => {
        const prev = lastActivityByReseller.get(resellerId);
        if (!prev || iso > prev) {
          lastActivityByReseller.set(resellerId, iso);
        }
      };

      let totalLiquidationDueMzn = 0;
      for (const sale of salesRes.data ?? []) {
        saleCodeById.set(sale.id, sale.sale_code);
        const due = Number(sale.total_liquidation_due_mzn ?? 0);
        totalLiquidationDueMzn += due;
        if (sale.reseller_id) {
          dueByReseller.set(sale.reseller_id, (dueByReseller.get(sale.reseller_id) ?? 0) + due);
          trackActivity(sale.reseller_id, sale.sold_at);
        }
      }

      const deliveryResellerMap = new Map<string, string>();
      for (const del of deliveriesRes.data ?? []) {
        deliveryResellerMap.set(del.id, del.reseller_id);
        trackActivity(del.reseller_id, del.delivered_at);
      }

      const openUnitsByReseller = new Map<string, number>();
      const openValueByReseller = new Map<string, number>();
      let openConsignmentValueMzn = 0;

      for (const item of deliveryItemsRes.data ?? []) {
        const rId = deliveryResellerMap.get(item.delivery_id);
        if (!rId) continue;
        const openQty = Math.max(0, item.quantity - item.quantity_sold - item.quantity_returned);
        if (openQty <= 0) continue;
        const val = openQty * Number(item.agreed_liquidation_price_mzn ?? 0);
        openUnitsByReseller.set(rId, (openUnitsByReseller.get(rId) ?? 0) + openQty);
        openValueByReseller.set(rId, (openValueByReseller.get(rId) ?? 0) + val);
        openConsignmentValueMzn += val;
      }

      const profileNames = new Map<string, string>();
      for (const p of profilesRes.data ?? []) {
        profileNames.set(p.id, p.full_name || p.email);
      }

      const paidByReseller = new Map<string, number>();
      let totalReceivedMzn = 0;

      const paymentsRaw = paymentsRes.data ?? [];
      const allProofPaths = new Set<string>();
      for (const pay of paymentsRaw) {
        for (const path of pay.proof_photo_paths ?? []) {
          if (path) allProofPaths.add(path);
        }
      }
      const signedProofByPath = new Map<string, string>();
      if (allProofPaths.size > 0) {
        const { data: signedList } = await context.supabase.storage
          .from("delivery-attachments")
          .createSignedUrls(Array.from(allProofPaths), 3600);
        for (const entry of signedList ?? []) {
          if (entry.path && entry.signedUrl) {
            signedProofByPath.set(entry.path, entry.signedUrl);
          }
        }
      }

      const payments: PaymentRecord[] = paymentsRaw.map((pay) => {
        const amount = Number(pay.amount_mzn ?? 0);
        totalReceivedMzn += amount;
        if (pay.reseller_id) {
          paidByReseller.set(
            pay.reseller_id,
            (paidByReseller.get(pay.reseller_id) ?? 0) + amount,
          );
          trackActivity(pay.reseller_id, pay.paid_at);
        }
        const proofPhotoPaths = pay.proof_photo_paths ?? [];
        const proofPhotoUrls = proofPhotoPaths
          .map((path) => signedProofByPath.get(path))
          .filter((url): url is string => Boolean(url));

        return {
          id: pay.id,
          paymentCode: pay.payment_code,
          resellerId: pay.reseller_id,
          resellerName: pay.reseller_id ? (resellerNameById.get(pay.reseller_id) ?? null) : null,
          saleId: pay.sale_id,
          saleCode: pay.sale_id ? (saleCodeById.get(pay.sale_id) ?? null) : null,
          amountMzn: amount,
          method: pay.method,
          reference: pay.reference,
          paidAt: pay.paid_at,
          notes: pay.notes,
          receivedByName: pay.received_by ? (profileNames.get(pay.received_by) ?? null) : null,
          proofPhotoPaths,
          proofPhotoUrls,
        };
      });

      const resellerStatements: ResellerStatementSummary[] = (resellersRes.data ?? []).map((r) => {
        const due = dueByReseller.get(r.id) ?? 0;
        const paid = paidByReseller.get(r.id) ?? 0;
        return {
          resellerId: r.id,
          resellerName: r.full_name,
          businessName: r.business_name,
          phone: r.phone,
          isActive: r.is_active,
          openConsignmentUnits: openUnitsByReseller.get(r.id) ?? 0,
          openConsignmentValueMzn: openValueByReseller.get(r.id) ?? 0,
          totalLiquidationDueMzn: due,
          totalPaidMzn: paid,
          balanceReceivableMzn: Math.max(0, due - paid),
          lastActivityAt: lastActivityByReseller.get(r.id) ?? null,
        };
      });

      return {
        payments,
        resellerStatements,
        totals: {
          totalReceivedMzn,
          totalLiquidationDueMzn,
          balanceReceivableMzn: Math.max(0, totalLiquidationDueMzn - totalReceivedMzn),
          openConsignmentValueMzn,
        },
      };
    },
  );

export const getResellerStatementDetailFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => resellerStatementInputSchema.parse(data))
  .handler(async ({ data, context }): Promise<ResellerStatementDetail> => {
    await assertActiveStaff(context.supabase, context.userId);

    const [resellerRes, deliveriesRes, salesRes, paymentsRes, returnsRes] = await Promise.all([
      context.supabase.from("resellers").select("*").eq("id", data.resellerId).single(),
      context.supabase
        .from("deliveries")
        .select("id, delivery_code, delivered_at, status")
        .eq("reseller_id", data.resellerId),
      context.supabase
        .from("sales")
        .select("id, sale_code, sold_at, total_final_price_mzn, total_liquidation_due_mzn")
        .eq("reseller_id", data.resellerId),
      context.supabase
        .from("payments")
        .select("id, payment_code, paid_at, amount_mzn, method, reference")
        .eq("reseller_id", data.resellerId),
      context.supabase
        .from("consignment_returns")
        .select("id, return_code, returned_at, quantity, inspection_status, reason")
        .eq("reseller_id", data.resellerId),
    ]);

    if (resellerRes.error || !resellerRes.data) {
      throw new Error("Revendedor não encontrado.");
    }

    const deliveryIds = (deliveriesRes.data ?? []).map((d) => d.id);
    const openItemsRes =
      deliveryIds.length > 0
        ? await context.supabase
            .from("delivery_items")
            .select(
              "delivery_id, quantity, quantity_sold, quantity_returned, agreed_liquidation_price_mzn, status",
            )
            .in("delivery_id", deliveryIds)
            .eq("status", "with_reseller")
        : { data: [], error: null };

    if (openItemsRes.error) throw new Error(openItemsRes.error.message);

    let openUnits = 0;
    let openValue = 0;
    for (const item of openItemsRes.data ?? []) {
      const openQty = Math.max(0, item.quantity - item.quantity_sold - item.quantity_returned);
      openUnits += openQty;
      openValue += openQty * Number(item.agreed_liquidation_price_mzn ?? 0);
    }

    const entries: ResellerStatementDetail["entries"] = [];
    for (const d of deliveriesRes.data ?? []) {
      entries.push({
        id: `del-${d.id}`,
        date: d.delivered_at,
        kind: "delivery",
        code: d.delivery_code,
        description: `Entrega em consignação (${d.status})`,
        amountMzn: null,
      });
    }

    let totalDue = 0;
    for (const s of salesRes.data ?? []) {
      const due = Number(s.total_liquidation_due_mzn ?? 0);
      totalDue += due;
      entries.push({
        id: `sale-${s.id}`,
        date: s.sold_at,
        kind: "sale",
        code: s.sale_code,
        description: "Venda reportada (liquidação devida à loja)",
        amountMzn: due,
      });
    }

    let totalPaid = 0;
    for (const p of paymentsRes.data ?? []) {
      const amt = Number(p.amount_mzn ?? 0);
      totalPaid += amt;
      entries.push({
        id: `pay-${p.id}`,
        date: p.paid_at,
        kind: "payment",
        code: p.payment_code,
        description: p.reference ? `Pagamento (${p.method} · ${p.reference})` : `Pagamento (${p.method})`,
        amountMzn: amt,
      });
    }

    for (const ret of returnsRes.data ?? []) {
      entries.push({
        id: `ret-${ret.id}`,
        date: ret.returned_at,
        kind: "return",
        code: ret.return_code,
        description: `Devolução (${ret.quantity} un.) · ${ret.reason}`,
        amountMzn: null,
      });
    }

    entries.sort((a, b) => (a.date < b.date ? 1 : -1));

    const r = resellerRes.data;
    return {
      summary: {
        resellerId: r.id,
        resellerName: r.full_name,
        businessName: r.business_name,
        phone: r.phone,
        isActive: r.is_active,
        openConsignmentUnits: openUnits,
        openConsignmentValueMzn: openValue,
        totalLiquidationDueMzn: totalDue,
        totalPaidMzn: totalPaid,
        balanceReceivableMzn: Math.max(0, totalDue - totalPaid),
        lastActivityAt: entries[0]?.date ?? null,
      },
      entries,
    };
  });

export const recordPaymentFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => recordPaymentSchema.parse(data))
  .handler(async ({ data, context }) => {
    await assertActiveStaff(context.supabase, context.userId);

    if (!data.resellerId && !data.saleId) {
      throw new Error("Associe o pagamento a um revendedor ou a uma venda específica.");
    }

    const proofPhotoPaths =
      data.method === "cash" ? [] : Array.from(new Set(data.proofPhotoPaths));

    const { data: inserted, error } = await context.supabase
      .from("payments")
      .insert({
        reseller_id: data.resellerId ?? null,
        sale_id: data.saleId ?? null,
        amount_mzn: data.amountMzn,
        method: data.method,
        reference: data.reference ?? null,
        proof_photo_paths: proofPhotoPaths,
        notes: data.notes ?? null,
        received_by: context.userId,
      })
      .select("*")
      .single();

    if (error || !inserted) {
      throw new Error(error?.message || "Erro ao registar pagamento.");
    }

    await notifyTelegramPayment(context.supabase, context.userId, {
      paymentCode: inserted.payment_code,
      resellerId: inserted.reseller_id,
      saleId: inserted.sale_id,
      amountMzn: Number(inserted.amount_mzn ?? data.amountMzn),
      method: inserted.method,
      notes: inserted.notes,
      proofPhotoPaths,
    });

    return inserted;
  });
