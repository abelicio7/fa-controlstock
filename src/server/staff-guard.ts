import type { SupabaseClient } from "@supabase/supabase-js";
import type { AppRole } from "@/lib/auth";
import type { Database } from "@/integrations/supabase/types";

export async function assertActiveStaff(
  supabase: SupabaseClient<Database>,
  userId: string,
): Promise<AppRole> {
  const [profileRes, roleRes] = await Promise.all([
    supabase.from("profiles").select("is_active").eq("id", userId).maybeSingle(),
    supabase.from("user_roles").select("role").eq("user_id", userId).maybeSingle(),
  ]);

  if (profileRes.error || roleRes.error) {
    throw new Error("Não foi possível validar o acesso da equipa.");
  }

  const role = roleRes.data?.role;
  if (!profileRes.data?.is_active || !role) {
    throw new Error("Acesso reservado a membros ativos da equipa.");
  }

  return role;
}

export async function assertActiveAdmin(
  supabase: SupabaseClient<Database>,
  userId: string,
): Promise<void> {
  const role = await assertActiveStaff(supabase, userId);
  if (role !== "admin") {
    throw new Error("Acesso reservado a administradores ativos.");
  }
}
