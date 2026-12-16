import { z } from "zod";
import type { Database } from "@/integrations/supabase/types";

export type AppRole = Database["public"]["Enums"]["app_role"];

export type StaffMember = {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  avatarUrl: string | null;
  isActive: boolean;
  role: AppRole | null;
  createdAt: string;
  updatedAt: string;
};

export type StaffContextResult =
  | {
      authorized: true;
      profile: StaffMember;
      role: AppRole;
    }
  | {
      authorized: false;
      reason: "inactive" | "no_role" | "missing_profile";
      email: string | null;
    };

export const ROLE_LABELS: Record<AppRole, string> = {
  admin: "Administrador",
  operator: "Operador",
};

export const createStaffSchema = z.object({
  fullName: z.string().trim().min(2, "Indique o nome completo (mín. 2 caracteres).").max(120),
  email: z.string().trim().email("Indique um email válido.").toLowerCase(),
  password: z
    .string()
    .min(8, "A palavra-passe deve ter pelo menos 8 caracteres.")
    .max(72, "A palavra-passe não pode exceder 72 caracteres."),
  phone: z
    .string()
    .trim()
    .max(40)
    .optional()
    .transform((value) => (value && value.length > 0 ? value : null)),
  role: z.enum(["admin", "operator"]),
});

export const updateStaffSchema = z.object({
  userId: z.string().uuid("Identificador de utilizador inválido."),
  fullName: z.string().trim().min(2, "Indique o nome completo (mín. 2 caracteres).").max(120),
  phone: z
    .string()
    .trim()
    .max(40)
    .nullable()
    .transform((value) => (value && value.length > 0 ? value : null)),
  role: z.enum(["admin", "operator"]),
  isActive: z.boolean(),
});

export type CreateStaffInput = z.input<typeof createStaffSchema>;
export type UpdateStaffInput = z.input<typeof updateStaffSchema>;
