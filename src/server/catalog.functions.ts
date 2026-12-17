import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database } from "@/integrations/supabase/types";
import {
  slugifyCategory,
  upsertCategorySchema,
  upsertProductSchema,
  upsertVariantSchema,
  type CategoryRecord,
  type ProductRecord,
  type ProductVariantRecord,
} from "@/lib/catalog";
import { assertActiveAdmin, assertActiveStaff } from "@/server/staff-guard";

const idInputSchema = z.object({
  id: z.string().uuid("Identificador inválido."),
});

function parseVariantAttributes(raw: Database["public"]["Tables"]["product_variants"]["Row"]["attributes"]): Record<string, string> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {};
  }
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === "string" && value.trim().length > 0) {
      result[key] = value;
    }
  }
  return result;
}

function mapVariantRow(
  row: Database["public"]["Tables"]["product_variants"]["Row"],
): ProductVariantRecord {
  return {
    id: row.id,
    productId: row.product_id,
    sku: row.sku,
    name: row.name,
    attributes: parseVariantAttributes(row.attributes),
    costPriceMzn: Number(row.cost_price_mzn ?? 0),
    liquidationPriceMzn: Number(row.liquidation_price_mzn ?? 0),
    suggestedSalePriceMzn:
      row.suggested_sale_price_mzn === null ? null : Number(row.suggested_sale_price_mzn),
    minStockAlert: row.min_stock_alert,
    stockAvailable: row.stock_available,
    stockWithReseller: row.stock_with_reseller,
    stockPendingInspection: row.stock_pending_inspection,
    stockDamaged: row.stock_damaged,
    stockLost: row.stock_lost,
    stockSold: row.stock_sold,
    isActive: row.is_active,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export const listCategoriesFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<CategoryRecord[]> => {
    await assertActiveStaff(context.supabase, context.userId);

    const [categoriesRes, productsRes] = await Promise.all([
      context.supabase.from("categories").select("*").order("name", { ascending: true }),
      context.supabase.from("products").select("category_id"),
    ]);

    if (categoriesRes.error) {
      throw new Error(`Erro ao carregar categorias: ${categoriesRes.error.message}`);
    }
    if (productsRes.error) {
      throw new Error(`Erro ao contar produtos por categoria: ${productsRes.error.message}`);
    }

    const counts = new Map<string, number>();
    for (const product of productsRes.data ?? []) {
      if (product.category_id) {
        counts.set(product.category_id, (counts.get(product.category_id) ?? 0) + 1);
      }
    }

    return (categoriesRes.data ?? []).map((row) => ({
      id: row.id,
      name: row.name,
      slug: row.slug,
      description: row.description,
      isActive: row.is_active,
      productCount: counts.get(row.id) ?? 0,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
  });

export const upsertCategoryFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => upsertCategorySchema.parse(data))
  .handler(async ({ data, context }): Promise<CategoryRecord> => {
    await assertActiveAdmin(context.supabase, context.userId);

    const slug = slugifyCategory(data.name);
    if (!slug) {
      throw new Error("O nome da categoria deve conter letras ou números.");
    }

    if (data.id) {
      const { data: updated, error } = await context.supabase
        .from("categories")
        .update({
          name: data.name,
          slug,
          description: data.description,
          is_active: data.isActive,
        })
        .eq("id", data.id)
        .select("*")
        .single();

      if (error || !updated) {
        if (error?.code === "23505") {
          throw new Error("Já existe uma categoria com este nome.");
        }
        throw new Error(error?.message || "Erro ao atualizar categoria.");
      }

      return {
        id: updated.id,
        name: updated.name,
        slug: updated.slug,
        description: updated.description,
        isActive: updated.is_active,
        productCount: 0,
        createdAt: updated.created_at,
        updatedAt: updated.updated_at,
      };
    }

    const { data: inserted, error } = await context.supabase
      .from("categories")
      .insert({
        name: data.name,
        slug,
        description: data.description,
        is_active: data.isActive,
        created_by: context.userId,
      })
      .select("*")
      .single();

    if (error || !inserted) {
      if (error?.code === "23505") {
        throw new Error("Já existe uma categoria com este nome.");
      }
      throw new Error(error?.message || "Erro ao criar categoria.");
    }

    return {
      id: inserted.id,
      name: inserted.name,
      slug: inserted.slug,
      description: inserted.description,
      isActive: inserted.is_active,
      productCount: 0,
      createdAt: inserted.created_at,
      updatedAt: inserted.updated_at,
    };
  });

export const deleteCategoryFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => idInputSchema.parse(data))
  .handler(async ({ data, context }): Promise<{ deletedId: string }> => {
    await assertActiveAdmin(context.supabase, context.userId);

    const { error } = await context.supabase.from("categories").delete().eq("id", data.id);
    if (error) {
      throw new Error(error.message || "Erro ao eliminar categoria.");
    }

    return { deletedId: data.id };
  });

export const listCatalogFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<ProductRecord[]> => {
    await assertActiveStaff(context.supabase, context.userId);

    const [categoriesRes, productsRes, variantsRes] = await Promise.all([
      context.supabase.from("categories").select("id, name"),
      context.supabase.from("products").select("*").order("created_at", { ascending: false }),
      context.supabase.from("product_variants").select("*").order("name", { ascending: true }),
    ]);

    if (categoriesRes.error) {
      throw new Error(`Erro ao carregar categorias: ${categoriesRes.error.message}`);
    }
    if (productsRes.error) {
      throw new Error(`Erro ao carregar produtos: ${productsRes.error.message}`);
    }
    if (variantsRes.error) {
      throw new Error(`Erro ao carregar variantes: ${variantsRes.error.message}`);
    }

    const categoryNames = new Map<string, string>();
    for (const cat of categoriesRes.data ?? []) {
      categoryNames.set(cat.id, cat.name);
    }

    const variantsByProduct = new Map<string, ProductVariantRecord[]>();
    for (const row of variantsRes.data ?? []) {
      const list = variantsByProduct.get(row.product_id) ?? [];
      list.push(mapVariantRow(row));
      variantsByProduct.set(row.product_id, list);
    }

    return (productsRes.data ?? []).map((product) => ({
      id: product.id,
      categoryId: product.category_id,
      categoryName: product.category_id ? (categoryNames.get(product.category_id) ?? null) : null,
      name: product.name,
      brand: product.brand,
      model: product.model,
      description: product.description,
      trackingType: product.tracking_type,
      minStockAlert: product.min_stock_alert ?? 0,
      isActive: product.is_active,
      variants: variantsByProduct.get(product.id) ?? [],
      createdAt: product.created_at,
      updatedAt: product.updated_at,
    }));
  });

export const upsertProductFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => upsertProductSchema.parse(data))
  .handler(async ({ data, context }) => {
    await assertActiveAdmin(context.supabase, context.userId);

    const productMinStockAlert = data.trackingType === "unit" ? data.minStockAlert : 0;

    if (data.id) {
      const { data: updated, error } = await context.supabase
        .from("products")
        .update({
          category_id: data.categoryId,
          name: data.name,
          brand: data.brand,
          model: data.model,
          description: data.description,
          tracking_type: data.trackingType,
          min_stock_alert: productMinStockAlert,
          is_active: data.isActive,
        })
        .eq("id", data.id)
        .select("*")
        .single();

      if (error || !updated) {
        throw new Error(error?.message || "Erro ao atualizar produto.");
      }

      return updated;
    }

    const { data: inserted, error } = await context.supabase
      .from("products")
      .insert({
        category_id: data.categoryId,
        name: data.name,
        brand: data.brand,
        model: data.model,
        description: data.description,
        tracking_type: data.trackingType,
        min_stock_alert: productMinStockAlert,
        is_active: data.isActive,
        created_by: context.userId,
      })
      .select("*")
      .single();

    if (error || !inserted) {
      throw new Error(error?.message || "Erro ao criar produto.");
    }

    return inserted;
  });

export const upsertVariantFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => upsertVariantSchema.parse(data))
  .handler(async ({ data, context }): Promise<ProductVariantRecord> => {
    await assertActiveAdmin(context.supabase, context.userId);

    const { data: productRow, error: productError } = await context.supabase
      .from("products")
      .select("id, tracking_type")
      .eq("id", data.productId)
      .maybeSingle();

    if (productError || !productRow) {
      throw new Error("Produto não encontrado.");
    }

    const attributes: Record<string, string> = {};
    if (data.color) attributes["cor"] = data.color;
    if (data.storage) attributes["capacidade"] = data.storage;
    if (data.condition) attributes["condicao"] = data.condition;

    let savedVariant: Database["public"]["Tables"]["product_variants"]["Row"] | null = null;

    const variantMinStockAlert =
      productRow.tracking_type === "quantity" ? data.minStockAlert : 0;

    if (data.id) {
      const { data: updated, error } = await context.supabase
        .from("product_variants")
        .update({
          sku: data.sku,
          name: data.name,
          attributes,
          cost_price_mzn: data.costPriceMzn,
          liquidation_price_mzn: data.liquidationPriceMzn,
          suggested_sale_price_mzn: data.suggestedSalePriceMzn,
          min_stock_alert: variantMinStockAlert,
          is_active: data.isActive,
        })
        .eq("id", data.id)
        .select("*")
        .single();

      if (error || !updated) {
        if (error?.code === "23505") {
          throw new Error("Já existe uma variante com este SKU.");
        }
        throw new Error(error?.message || "Erro ao atualizar variante.");
      }
      savedVariant = updated;
    } else {
      const { data: inserted, error } = await context.supabase
        .from("product_variants")
        .insert({
          product_id: data.productId,
          sku: data.sku,
          name: data.name,
          attributes,
          cost_price_mzn: data.costPriceMzn,
          liquidation_price_mzn: data.liquidationPriceMzn,
          suggested_sale_price_mzn: data.suggestedSalePriceMzn,
          min_stock_alert: variantMinStockAlert,
          is_active: data.isActive,
        })
        .select("*")
        .single();

      if (error || !inserted) {
        if (error?.code === "23505") {
          throw new Error("Já existe uma variante com este SKU.");
        }
        throw new Error(error?.message || "Erro ao criar variante.");
      }
      savedVariant = inserted;

      if (productRow.tracking_type === "quantity" && data.initialStockQuantity > 0) {
        const { data: stocked, error: stockError } = await context.supabase
          .from("product_variants")
          .update({ stock_available: data.initialStockQuantity })
          .eq("id", savedVariant.id)
          .select("*")
          .single();

        if (stockError || !stocked) {
          throw new Error(
            stockError?.message || "Variante criada, mas falhou ao definir o stock inicial.",
          );
        }
        savedVariant = stocked;

        await context.supabase.from("inventory_movements").insert({
          variant_id: savedVariant.id,
          movement_type: "stock_in",
          quantity: data.initialStockQuantity,
          from_status: null,
          to_status: "available",
          reason: "Stock inicial ao criar variante",
          performed_by: context.userId,
        });
      }
    }

    if (productRow.tracking_type === "unit" && data.initialUnits.length > 0) {
      for (const unit of data.initialUnits) {
        const { data: unitRow, error: unitError } = await context.supabase
          .from("product_units")
          .insert({
            variant_id: savedVariant.id,
            unit_code: unit.unitCode,
            imei: unit.imei,
            serial_number: unit.serialNumber,
            condition_notes: unit.conditionNotes,
            status: "available",
            created_by: context.userId,
          })
          .select("id")
          .single();

        if (unitError || !unitRow) {
          if (unitError?.code === "23505") {
            throw new Error(
              `Variante guardada, mas a unidade "${unit.unitCode}" (IMEI/Série) já existe no inventário.`,
            );
          }
          throw new Error(
            unitError?.message || `Variante guardada, mas falhou ao registar "${unit.unitCode}".`,
          );
        }

        const { error: moveError } = await context.supabase.from("inventory_movements").insert({
          variant_id: savedVariant.id,
          unit_id: unitRow.id,
          movement_type: "stock_in",
          quantity: 1,
          from_status: null,
          to_status: "available",
          reason: "Entrada ao registar variante",
          notes: unit.conditionNotes,
          performed_by: context.userId,
        });

        if (moveError) {
          throw new Error(
            `Unidade "${unit.unitCode}" registada, mas falhou o histórico: ${moveError.message}`,
          );
        }
      }

      const { data: refreshed } = await context.supabase
        .from("product_variants")
        .select("*")
        .eq("id", savedVariant.id)
        .single();
      if (refreshed) savedVariant = refreshed;
    }

    return mapVariantRow(savedVariant);
  });

export const deleteProductFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => idInputSchema.parse(data))
  .handler(async ({ data, context }): Promise<{ deletedId: string }> => {
    await assertActiveAdmin(context.supabase, context.userId);

    const { error } = await context.supabase.from("products").delete().eq("id", data.id);
    if (error) {
      if (error.code === "23503") {
        throw new Error(
          "Não é possível eliminar um produto com unidades ou movimentações registadas. Desative-o em alternativa.",
        );
      }
      throw new Error(error.message || "Erro ao eliminar produto.");
    }

    return { deletedId: data.id };
  });
