import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import type { AppRole, StaffContextResult, StaffMember } from "@/lib/auth";
import { getCurrentStaffContextFn } from "@/server/staff.functions";

export type AuthStatus = "loading" | "unauthenticated" | "unauthorized" | "authenticated";

type AuthContextValue = {
  status: AuthStatus;
  session: Session | null;
  profile: StaffMember | null;
  role: AppRole | null;
  unauthorizedReason: "inactive" | "no_role" | "missing_profile" | null;
  unauthorizedEmail: string | null;
  refreshStaffContext: () => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<StaffMember | null>(null);
  const [role, setRole] = useState<AppRole | null>(null);
  const [unauthorizedReason, setUnauthorizedReason] = useState<
    "inactive" | "no_role" | "missing_profile" | null
  >(null);
  const [unauthorizedEmail, setUnauthorizedEmail] = useState<string | null>(null);
  const requestSeqRef = useRef(0);

  const loadStaffContext = useCallback(async (nextSession: Session | null) => {
    const seq = ++requestSeqRef.current;
    setSession(nextSession);

    if (!nextSession) {
      setProfile(null);
      setRole(null);
      setUnauthorizedReason(null);
      setUnauthorizedEmail(null);
      setStatus("unauthenticated");
      return;
    }

    setStatus("loading");
    try {
      const result: StaffContextResult = await getCurrentStaffContextFn();
      if (seq !== requestSeqRef.current) return;

      if (result.authorized) {
        setProfile(result.profile);
        setRole(result.role);
        setUnauthorizedReason(null);
        setUnauthorizedEmail(null);
        setStatus("authenticated");
      } else {
        setProfile(null);
        setRole(null);
        setUnauthorizedReason(result.reason);
        setUnauthorizedEmail(result.email);
        setStatus("unauthorized");
      }
    } catch (error) {
      if (seq !== requestSeqRef.current) return;
      console.error("Failed to verify staff context:", error);
      setProfile(null);
      setRole(null);
      setUnauthorizedReason("missing_profile");
      setUnauthorizedEmail(nextSession.user.email ?? null);
      setStatus("unauthorized");
    }
  }, []);

  useEffect(() => {
    let active = true;

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return;
      void loadStaffContext(nextSession);
    });

    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!active) return;
        if (requestSeqRef.current === 0) {
          void loadStaffContext(data.session);
        }
      })
      .catch(() => {
        if (!active) return;
        setStatus("unauthenticated");
      });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [loadStaffContext]);

  const refreshStaffContext = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    await loadStaffContext(data.session);
  }, [loadStaffContext]);

  const signOut = useCallback(async () => {
    requestSeqRef.current += 1;
    await supabase.auth.signOut();
    setSession(null);
    setProfile(null);
    setRole(null);
    setUnauthorizedReason(null);
    setUnauthorizedEmail(null);
    setStatus("unauthenticated");
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      session,
      profile,
      role,
      unauthorizedReason,
      unauthorizedEmail,
      refreshStaffContext,
      signOut,
    }),
    [
      status,
      session,
      profile,
      role,
      unauthorizedReason,
      unauthorizedEmail,
      refreshStaffContext,
      signOut,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth deve ser utilizado dentro de AuthProvider.");
  }
  return ctx;
}
