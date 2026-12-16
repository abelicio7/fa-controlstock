import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database } from "@/integrations/supabase/types";
import {
  createStaffSchema,
  updateStaffSchema,
  type AppRole,
  type StaffContextResult,
  type StaffMember,
} from "@/lib/auth";

function mapProfileRow(
  row: Database["public"]["Tables"]["profiles"]["Row"],
  role: AppRole | null,
): StaffMember {
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    phone: row.phone,
    avatarUrl: row.avatar_url,
    isActive: row.is_active,
    role,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function assertActiveAdmin(
  supabase: SupabaseClient<Database>,
  userId: string,
): Promise<void> {
  const [profileRes, roleRes] = await Promise.all([
    supabase.from("profiles").select("is_active").eq("id", userId).maybeSingle(),
    supabase.from("user_roles").select("role").eq("user_id", userId).maybeSingle(),
  ]);

  if (profileRes.error || roleRes.error) {
    throw new Error("Não foi possível validar as permissões de administrador.");
  }

  if (!profileRes.data?.is_active || roleRes.data?.role !== "admin") {
    throw new Error("Acesso reservado a administradores ativos.");
  }
}

export const getCurrentStaffContextFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<StaffContextResult> => {
    const { supabase, userId, claims } = context;
    const claimEmail = typeof claims["email"] === "string" ? claims["email"] : null;

    const [profileRes, roleRes] = await Promise.all([
      supabase.from("profiles").select("*").eq("id", userId).maybeSingle(),
      supabase.from("user_roles").select("role").eq("user_id", userId).maybeSingle(),
    ]);

    if (profileRes.error) {
      throw new Error(`Erro ao carregar perfil: ${profileRes.error.message}`);
    }
    if (roleRes.error) {
      throw new Error(`Erro ao carregar função: ${roleRes.error.message}`);
    }

    const profileRow = profileRes.data;
    if (!profileRow) {
      return { authorized: false, reason: "missing_profile", email: claimEmail };
    }

    if (!profileRow.is_active) {
      return { authorized: false, reason: "inactive", email: profileRow.email || claimEmail };
    }

    const role = roleRes.data?.role ?? null;
    if (!role) {
      return { authorized: false, reason: "no_role", email: profileRow.email || claimEmail };
    }

    return {
      authorized: true,
      profile: mapProfileRow(profileRow, role),
      role,
    };
  });

export const listStaffMembersFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<StaffMember[]> => {
    await assertActiveAdmin(context.supabase, context.userId);

    const [profilesRes, rolesRes] = await Promise.all([
      context.supabase.from("profiles").select("*").order("created_at", { ascending: true }),
      context.supabase.from("user_roles").select("user_id, role"),
    ]);

    if (profilesRes.error) {
      throw new Error(`Erro ao listar equipa: ${profilesRes.error.message}`);
    }
    if (rolesRes.error) {
      throw new Error(`Erro ao listar funções: ${rolesRes.error.message}`);
    }

    const roleByUser = new Map<string, AppRole>();
    for (const row of rolesRes.data ?? []) {
      roleByUser.set(row.user_id, row.role);
    }

    return (profilesRes.data ?? [])
      .map((profile) => mapProfileRow(profile, roleByUser.get(profile.id) ?? null))
      .filter((member) => member.role !== null);
  });

export const createStaffMemberFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => createStaffSchema.parse(data))
  .handler(async ({ data, context }): Promise<StaffMember> => {
    await assertActiveAdmin(context.supabase, context.userId);

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const userMetadata: Record<string, string> = { full_name: data.fullName };
    if (data.phone) {
      userMetadata["phone"] = data.phone;
    }

    const { data: createdUserData, error: createUserError } =
      await supabaseAdmin.auth.admin.createUser({
        email: data.email,
        password: data.password,
        email_confirm: true,
        user_metadata: userMetadata,
      });

    if (createUserError || !createdUserData.user) {
      throw new Error(createUserError?.message || "Não foi possível criar a conta do utilizador.");
    }

    const newUserId = createdUserData.user.id;

    const { data: profileRow, error: profileError } = await supabaseAdmin
      .from("profiles")
      .upsert(
        {
          id: newUserId,
          full_name: data.fullName,
          email: data.email,
          phone: data.phone,
          is_active: true,
        },
        { onConflict: "id" },
      )
      .select("*")
      .single();

    if (profileError || !profileRow) {
      await supabaseAdmin.auth.admin.deleteUser(newUserId);
      throw new Error(profileError?.message || "Erro ao guardar o perfil do utilizador.");
    }

    const { error: roleError } = await supabaseAdmin
      .from("user_roles")
      .upsert({ user_id: newUserId, role: data.role }, { onConflict: "user_id,role" });

    if (roleError) {
      await supabaseAdmin.auth.admin.deleteUser(newUserId);
      throw new Error(roleError.message || "Erro ao atribuir a função ao utilizador.");
    }

    return mapProfileRow(profileRow, data.role);
  });

export const updateStaffMemberFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => updateStaffSchema.parse(data))
  .handler(async ({ data, context }): Promise<StaffMember> => {
    await assertActiveAdmin(context.supabase, context.userId);

    if (data.userId === context.userId) {
      if (!data.isActive) {
        throw new Error("Não pode desativar a sua própria conta de administrador.");
      }
      if (data.role !== "admin") {
        throw new Error("Não pode remover a sua própria função de administrador.");
      }
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: updatedProfile, error: profileError } = await supabaseAdmin
      .from("profiles")
      .update({
        full_name: data.fullName,
        phone: data.phone,
        is_active: data.isActive,
      })
      .eq("id", data.userId)
      .select("*")
      .single();

    if (profileError || !updatedProfile) {
      throw new Error(profileError?.message || "Erro ao atualizar o perfil do membro.");
    }

    const { data: existingRole, error: existingRoleError } = await supabaseAdmin
      .from("user_roles")
      .select("id, role")
      .eq("user_id", data.userId)
      .maybeSingle();

    if (existingRoleError) {
      throw new Error(existingRoleError.message || "Erro ao consultar a função do membro.");
    }

    if (existingRole) {
      if (existingRole.role !== data.role) {
        const { error: updateRoleError } = await supabaseAdmin
          .from("user_roles")
          .update({ role: data.role })
          .eq("id", existingRole.id);

        if (updateRoleError) {
          throw new Error(updateRoleError.message || "Erro ao atualizar a função do membro.");
        }
      }
    } else {
      const { error: insertRoleError } = await supabaseAdmin
        .from("user_roles")
        .insert({ user_id: data.userId, role: data.role });

      if (insertRoleError) {
        throw new Error(insertRoleError.message || "Erro ao gravar a nova função do membro.");
      }
    }

    return mapProfileRow(updatedProfile, data.role);
  });
