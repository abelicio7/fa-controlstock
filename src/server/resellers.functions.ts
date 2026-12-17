import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { upsertResellerSchema, type ResellerRecord } from "@/lib/consignment";
import { assertActiveAdmin, assertActiveStaff } from "@/server/staff-guard";

const idInputSchema = z.object({
  id: z.string().uuid("Identificador inválido."),
});

export const listResellersFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<ResellerRecord[]> => {
    await assertActiveStaff(context.supabase, context.userId);

    const [resellersRes, deliveriesRes, itemsRes] = await Promise.all([
      context.supabase.from("resellers").select("*").order("full_name", { ascending: true }),
      context.supabase
        .from("deliveries")
        .select("id, reseller_id, status")
        .in("status", ["active", "partially_settled"]),
      context.supabase
        .from("delivery_items")
        .select("delivery_id, quantity, quantity_sold, quantity_returned, agreed_liquidation_price_mzn, status")
        .eq("status", "with_reseller"),
    ]);

    if (resellersRes.error) {
      throw new Error(`Erro ao carregar revendedores: ${resellersRes.error.message}`);
    }
    if (deliveriesRes.error) {
      throw new Error(`Erro ao carregar entregas ativas: ${deliveriesRes.error.message}`);
    }
    if (itemsRes.error) {
      throw new Error(`Erro ao calcular saldos de consignação: ${itemsRes.error.message}`);
    }

    const deliveryResellerMap = new Map<string, string>();
    const activeDeliveriesCount = new Map<string, number>();

    for (const del of deliveriesRes.data ?? []) {
      deliveryResellerMap.set(del.id, del.reseller_id);
      activeDeliveriesCount.set(
        del.reseller_id,
        (activeDeliveriesCount.get(del.reseller_id) ?? 0) + 1,
      );
    }

    const activeUnitsCount = new Map<string, number>();
    const activeConsignmentValue = new Map<string, number>();

    for (const item of itemsRes.data ?? []) {
      const resellerId = deliveryResellerMap.get(item.delivery_id);
      if (!resellerId) continue;
      const openQty = Math.max(0, item.quantity - item.quantity_sold - item.quantity_returned);
      if (openQty <= 0) continue;
      activeUnitsCount.set(resellerId, (activeUnitsCount.get(resellerId) ?? 0) + openQty);
      activeConsignmentValue.set(
        resellerId,
        (activeConsignmentValue.get(resellerId) ?? 0) +
          openQty * Number(item.agreed_liquidation_price_mzn ?? 0),
      );
    }

    return (resellersRes.data ?? []).map((row) => ({
      id: row.id,
      fullName: row.full_name,
      businessName: row.business_name,
      phone: row.phone,
      altPhone: row.alt_phone,
      documentNumber: row.document_number,
      address: row.address,
      creditLimitMzn: row.credit_limit_mzn === null ? null : Number(row.credit_limit_mzn),
      notes: row.notes,
      isActive: row.is_active,
      activeUnitsCount: activeUnitsCount.get(row.id) ?? 0,
      activeConsignmentValueMzn: activeConsignmentValue.get(row.id) ?? 0,
      activeDeliveriesCount: activeDeliveriesCount.get(row.id) ?? 0,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
  });

export const upsertResellerFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => upsertResellerSchema.parse(data))
  .handler(async ({ data, context }) => {
    await assertActiveStaff(context.supabase, context.userId);

    if (data.id) {
      const { data: updated, error } = await context.supabase
        .from("resellers")
        .update({
          full_name: data.fullName,
          business_name: data.businessName,
          phone: data.phone,
          alt_phone: data.altPhone,
          document_number: data.documentNumber,
          address: data.address,
          credit_limit_mzn: data.creditLimitMzn,
          notes: data.notes,
          is_active: data.isActive,
        })
        .eq("id", data.id)
        .select("*")
        .single();

      if (error || !updated) {
        throw new Error(error?.message || "Erro ao atualizar revendedor.");
      }

      return updated;
    }

    const { data: inserted, error } = await context.supabase
      .from("resellers")
      .insert({
        full_name: data.fullName,
        business_name: data.businessName,
        phone: data.phone,
        alt_phone: data.altPhone,
        document_number: data.documentNumber,
        address: data.address,
        credit_limit_mzn: data.creditLimitMzn,
        notes: data.notes,
        is_active: data.isActive,
        created_by: context.userId,
      })
      .select("*")
      .single();

    if (error || !inserted) {
      throw new Error(error?.message || "Erro ao registar revendedor.");
    }

    return inserted;
  });

export const deleteResellerFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => idInputSchema.parse(data))
  .handler(async ({ data, context }) => {
    await assertActiveAdmin(context.supabase, context.userId);

    const { error } = await context.supabase.from("resellers").delete().eq("id", data.id);
    if (error) {
      if (error.code === "23503") {
        throw new Error(
          "Este revendedor já tem entregas registadas e não pode ser eliminado. Desative-o em alternativa.",
        );
      }
      throw new Error(error.message || "Erro ao eliminar revendedor.");
    }

    return { deletedId: data.id };
  });
