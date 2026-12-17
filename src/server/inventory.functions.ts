import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database } from "@/integrations/supabase/types";
import {
  adjustQuantityStockSchema,
  registerUnitSchema,
  updateUnitStatusSchema,
  type DashboardSummary,
  type InventoryMovementRecord,
  type ProductUnitRecord,
  type UnitStatus,
} from "@/lib/catalog";
import { assertActiveAdmin, assertActiveStaff } from "@/server/staff-guard";

type VariantJoinMeta = {
  id: string;
  name: string;
  sku: string;
  productId: string;
  productName: string;
  trackingType: Database["public"]["Enums"]["product_tracking_type"];
};

async function loadVariantMetaMap(
  supabase: Parameters<typeof assertActiveStaff>[0],
): Promise<Map<string, VariantJoinMeta>> {
  const [productsRes, variantsRes] = await Promise.all([
    supabase.from("products").select("id, name, tracking_type"),
    supabase.from("product_variants").select("id, product_id, name, sku"),
  ]);

  if (productsRes.error) {
    throw new Error(`Erro ao carregar produtos: ${productsRes.error.message}`);
  }
  if (variantsRes.error) {
    throw new Error(`Erro ao carregar variantes: ${variantsRes.error.message}`);
  }

  const productById = new Map<
    string,
    { name: string; trackingType: Database["public"]["Enums"]["product_tracking_type"] }
  >();
  for (const p of productsRes.data ?? []) {
    productById.set(p.id, { name: p.name, trackingType: p.tracking_type });
  }

  const map = new Map<string, VariantJoinMeta>();
  for (const v of variantsRes.data ?? []) {
    const product = productById.get(v.product_id);
    if (!product) continue;
    map.set(v.id, {
      id: v.id,
      name: v.name,
      sku: v.sku,
      productId: v.product_id,
      productName: product.name,
      trackingType: product.trackingType,
    });
  }

  return map;
}

export const listInventoryDataFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(
    async ({
      context,
    }): Promise<{
      units: ProductUnitRecord[];
      movements: InventoryMovementRecord[];
    }> => {
      await assertActiveStaff(context.supabase, context.userId);

      const [variantMeta, unitsRes, movementsRes, profilesRes] = await Promise.all([
        loadVariantMetaMap(context.supabase),
        context.supabase
          .from("product_units")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(300),
        context.supabase
          .from("inventory_movements")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(150),
        context.supabase.from("profiles").select("id, full_name, email"),
      ]);

      if (unitsRes.error) {
        throw new Error(`Erro ao carregar unidades: ${unitsRes.error.message}`);
      }
      if (movementsRes.error) {
        throw new Error(`Erro ao carregar movimentos: ${movementsRes.error.message}`);
      }

      const profileNames = new Map<string, string>();
      for (const p of profilesRes.data ?? []) {
        profileNames.set(p.id, p.full_name || p.email);
      }

      const unitCodeById = new Map<string, string>();
      const units: ProductUnitRecord[] = [];
      for (const row of unitsRes.data ?? []) {
        unitCodeById.set(row.id, row.unit_code);
        const meta = variantMeta.get(row.variant_id);
        units.push({
          id: row.id,
          variantId: row.variant_id,
          variantName: meta?.name ?? "Variante",
          variantSku: meta?.sku ?? "—",
          productId: meta?.productId ?? "",
          productName: meta?.productName ?? "Produto",
          unitCode: row.unit_code,
          imei: row.imei,
          serialNumber: row.serial_number,
          status: row.status,
          conditionNotes: row.condition_notes,
          acquiredAt: row.acquired_at,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        });
      }

      const movements: InventoryMovementRecord[] = (movementsRes.data ?? []).map((row) => {
        const meta = variantMeta.get(row.variant_id);
        return {
          id: row.id,
          variantId: row.variant_id,
          variantName: meta?.name ?? "Variante",
          variantSku: meta?.sku ?? "—",
          productName: meta?.productName ?? "Produto",
          unitId: row.unit_id,
          unitCode: row.unit_id ? (unitCodeById.get(row.unit_id) ?? null) : null,
          movementType: row.movement_type,
          quantity: row.quantity,
          fromStatus: row.from_status,
          toStatus: row.to_status,
          reason: row.reason,
          notes: row.notes,
          performedByName: row.performed_by ? (profileNames.get(row.performed_by) ?? null) : null,
          createdAt: row.created_at,
        };
      });

      return { units, movements };
    },
  );

export const registerProductUnitFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => registerUnitSchema.parse(data))
  .handler(async ({ data, context }) => {
    await assertActiveAdmin(context.supabase, context.userId);

    const { data: variantRow, error: variantError } = await context.supabase
      .from("product_variants")
      .select("id, product_id")
      .eq("id", data.variantId)
      .maybeSingle();

    if (variantError || !variantRow) {
      throw new Error("Variante não encontrada.");
    }

    const { data: productRow, error: productError } = await context.supabase
      .from("products")
      .select("tracking_type")
      .eq("id", variantRow.product_id)
      .maybeSingle();

    if (productError || !productRow) {
      throw new Error("Produto associado não encontrado.");
    }

    if (productRow.tracking_type !== "unit") {
      throw new Error(
        "Este produto usa controlo por quantidade. Utilize o ajuste de stock por quantidade.",
      );
    }

    const { data: unitRow, error: unitError } = await context.supabase
      .from("product_units")
      .insert({
        variant_id: data.variantId,
        unit_code: data.unitCode,
        imei: data.imei,
        serial_number: data.serialNumber,
        condition_notes: data.conditionNotes,
        status: "available",
        created_by: context.userId,
      })
      .select("*")
      .single();

    if (unitError || !unitRow) {
      if (unitError?.code === "23505") {
        throw new Error(
          "Já existe uma unidade registada com este Código, IMEI ou Número de Série.",
        );
      }
      throw new Error(unitError?.message || "Erro ao registar unidade em inventário.");
    }

    const { error: movementError } = await context.supabase.from("inventory_movements").insert({
      variant_id: data.variantId,
      unit_id: unitRow.id,
      movement_type: "stock_in",
      quantity: 1,
      from_status: null,
      to_status: "available",
      reason: data.reason,
      notes: data.conditionNotes,
      performed_by: context.userId,
    });

    if (movementError) {
      throw new Error(`Unidade criada, mas falhou o registo do movimento: ${movementError.message}`);
    }

    return unitRow;
  });

export const updateUnitStatusFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => updateUnitStatusSchema.parse(data))
  .handler(async ({ data, context }) => {
    await assertActiveAdmin(context.supabase, context.userId);

    const { data: existing, error: fetchError } = await context.supabase
      .from("product_units")
      .select("*")
      .eq("id", data.unitId)
      .maybeSingle();

    if (fetchError || !existing) {
      throw new Error("Unidade não encontrada.");
    }

    if (existing.status === "with_reseller" || existing.status === "sold") {
      throw new Error(
        "Unidades em consignação ou vendidas só podem mudar de estado através das operações de entregas/devoluções.",
      );
    }

    if (existing.status === data.toStatus) {
      throw new Error("A unidade já se encontra no estado selecionado.");
    }

    const { data: updated, error: updateError } = await context.supabase
      .from("product_units")
      .update({
        status: data.toStatus,
        condition_notes: data.notes ?? existing.condition_notes,
      })
      .eq("id", data.unitId)
      .select("*")
      .single();

    if (updateError || !updated) {
      throw new Error(updateError?.message || "Erro ao atualizar estado da unidade.");
    }

    const { error: movementError } = await context.supabase.from("inventory_movements").insert({
      variant_id: existing.variant_id,
      unit_id: existing.id,
      movement_type: "status_change",
      quantity: 1,
      from_status: existing.status,
      to_status: data.toStatus,
      reason: data.reason,
      notes: data.notes,
      performed_by: context.userId,
    });

    if (movementError) {
      throw new Error(`Estado atualizado, mas falhou o registo do movimento: ${movementError.message}`);
    }

    return updated;
  });

const BUCKET_COLUMN_MAP = {
  available: "stock_available",
  pending_inspection: "stock_pending_inspection",
  damaged: "stock_damaged",
  lost: "stock_lost",
} as const;

export const adjustQuantityStockFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => adjustQuantityStockSchema.parse(data))
  .handler(async ({ data, context }) => {
    await assertActiveAdmin(context.supabase, context.userId);

    const { data: variantRow, error: variantError } = await context.supabase
      .from("product_variants")
      .select("*")
      .eq("id", data.variantId)
      .maybeSingle();

    if (variantError || !variantRow) {
      throw new Error("Variante não encontrada.");
    }

    const { data: productRow, error: productError } = await context.supabase
      .from("products")
      .select("tracking_type")
      .eq("id", variantRow.product_id)
      .maybeSingle();

    if (productError || !productRow) {
      throw new Error("Produto associado não encontrado.");
    }

    if (productRow.tracking_type !== "quantity") {
      throw new Error(
        "Este produto rastreia unidades individuais (IMEI / Série). Registe cada unidade individualmente.",
      );
    }

    const column = BUCKET_COLUMN_MAP[data.bucket];
    const currentValue = variantRow[column];
    const nextValue =
      data.direction === "in" ? currentValue + data.quantity : currentValue - data.quantity;

    if (nextValue < 0) {
      throw new Error("Stock insuficiente neste estado para realizar a saída/ajuste negativo.");
    }

    const { data: updatedVariant, error: updateError } = await context.supabase
      .from("product_variants")
      .update({ [column]: nextValue })
      .eq("id", data.variantId)
      .select("*")
      .single();

    if (updateError || !updatedVariant) {
      throw new Error(updateError?.message || "Erro ao ajustar quantidade em stock.");
    }

    const targetStatus: UnitStatus = data.bucket;
    const { error: movementError } = await context.supabase.from("inventory_movements").insert({
      variant_id: data.variantId,
      unit_id: null,
      movement_type: data.direction === "in" ? "adjustment_in" : "adjustment_out",
      quantity: data.quantity,
      from_status: data.direction === "out" ? targetStatus : null,
      to_status: data.direction === "in" ? targetStatus : null,
      reason: data.reason,
      notes: data.notes,
      performed_by: context.userId,
    });

    if (movementError) {
      throw new Error(`Stock ajustado, mas falhou o registo do movimento: ${movementError.message}`);
    }

    return updatedVariant;
  });

export const getDashboardSummaryFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<DashboardSummary> => {
    await assertActiveStaff(context.supabase, context.userId);

    const [productsRes, variantsRes, movementsRes, unitsRes, profilesRes, salesRes, paymentsRes] =
      await Promise.all([
        context.supabase.from("products").select("id, name, is_active"),
        context.supabase.from("product_variants").select("*"),
        context.supabase
          .from("inventory_movements")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(8),
        context.supabase.from("product_units").select("id, unit_code"),
        context.supabase.from("profiles").select("id, full_name, email"),
        context.supabase
          .from("sales")
          .select("sold_at, total_liquidation_due_mzn")
          .order("sold_at", { ascending: true }),
        context.supabase
          .from("payments")
          .select("paid_at, amount_mzn")
          .order("paid_at", { ascending: true }),
      ]);

    if (productsRes.error) {
      throw new Error(`Erro ao carregar resumo de produtos: ${productsRes.error.message}`);
    }
    if (variantsRes.error) {
      throw new Error(`Erro ao carregar resumo de variantes: ${variantsRes.error.message}`);
    }

    const products = productsRes.data ?? [];
    const variants = variantsRes.data ?? [];

    let unitsAvailable = 0;
    let unitsWithResellers = 0;
    let unitsSold = 0;
    let unitsPendingInspection = 0;
    let unitsDamagedOrLost = 0;
    let inventoryValueMzn = 0;
    let activeVariants = 0;

    const productNameById = new Map<string, string>();
    for (const p of products) {
      productNameById.set(p.id, p.name);
    }

    const variantMetaById = new Map<string, { name: string; sku: string; productName: string }>();
    for (const v of variants) {
      if (v.is_active) activeVariants += 1;
      unitsAvailable += v.stock_available;
      unitsWithResellers += v.stock_with_reseller;
      unitsSold += v.stock_sold;
      unitsPendingInspection += v.stock_pending_inspection;
      unitsDamagedOrLost += v.stock_damaged + v.stock_lost;
      inventoryValueMzn +=
        (v.stock_available + v.stock_with_reseller) * Number(v.liquidation_price_mzn ?? 0);

      variantMetaById.set(v.id, {
        name: v.name,
        sku: v.sku,
        productName: productNameById.get(v.product_id) ?? "Produto",
      });
    }

    const unitCodeById = new Map<string, string>();
    for (const u of unitsRes.data ?? []) {
      unitCodeById.set(u.id, u.unit_code);
    }

    const profileNames = new Map<string, string>();
    for (const p of profilesRes.data ?? []) {
      profileNames.set(p.id, p.full_name || p.email);
    }

    const recentMovements: InventoryMovementRecord[] = (movementsRes.data ?? []).map((row) => {
      const meta = variantMetaById.get(row.variant_id);
      return {
        id: row.id,
        variantId: row.variant_id,
        variantName: meta?.name ?? "Variante",
        variantSku: meta?.sku ?? "—",
        productName: meta?.productName ?? "Produto",
        unitId: row.unit_id,
        unitCode: row.unit_id ? (unitCodeById.get(row.unit_id) ?? null) : null,
        movementType: row.movement_type,
        quantity: row.quantity,
        fromStatus: row.from_status,
        toStatus: row.to_status,
        reason: row.reason,
        notes: row.notes,
        performedByName: row.performed_by ? (profileNames.get(row.performed_by) ?? null) : null,
        createdAt: row.created_at,
      };
    });

    let totalLiquidationDueMzn = 0;
    let totalReceivedMzn = 0;
    const movementByDay = new Map<string, { salesMzn: number; receivedMzn: number }>();

    for (const s of salesRes.data ?? []) {
      const due = Number(s.total_liquidation_due_mzn ?? 0);
      totalLiquidationDueMzn += due;
      const dayKey = s.sold_at.slice(0, 10);
      const entry = movementByDay.get(dayKey) ?? { salesMzn: 0, receivedMzn: 0 };
      entry.salesMzn += due;
      movementByDay.set(dayKey, entry);
    }

    for (const pay of paymentsRes.data ?? []) {
      const amt = Number(pay.amount_mzn ?? 0);
      totalReceivedMzn += amt;
      const dayKey = pay.paid_at.slice(0, 10);
      const entry = movementByDay.get(dayKey) ?? { salesMzn: 0, receivedMzn: 0 };
      entry.receivedMzn += amt;
      movementByDay.set(dayKey, entry);
    }

    const salesMovement = Array.from(movementByDay.entries())
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .slice(-7)
      .map(([dateKey, vals]) => ({
        dateKey,
        label: new Date(`${dateKey}T00:00:00`).toLocaleDateString("pt-MZ", {
          day: "2-digit",
          month: "short",
        }),
        salesMzn: vals.salesMzn,
        receivedMzn: vals.receivedMzn,
      }));

    return {
      registeredProducts: products.filter((p) => p.is_active).length,
      activeVariants,
      unitsAvailable,
      unitsWithResellers,
      unitsSold,
      unitsPendingInspection,
      unitsDamagedOrLost,
      inventoryValueMzn,
      totalReceivedMzn,
      totalLiquidationDueMzn,
      balanceReceivableMzn: Math.max(0, totalLiquidationDueMzn - totalReceivedMzn),
      salesMovement,
      recentMovements,
    };
  });
