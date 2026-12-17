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
import { getFreshSupabaseSession, supabase } from "@/integrations/supabase/client";
import type { AppRole, StaffContextResult, StaffMember } from "@/lib/auth";
import { getCurrentStaffContextFn } from "@/server/staff.functions";

export type AuthStatus = "loading" | "unauthenticated" | "unauthorized" | "authenticated";

type AuthContextValue = {
  status: AuthStatus;
  session: Session | null;
  profile: StaffMember | null;
  role: AppRole | null;
  isPasswordRecovery: boolean;
  unauthorizedReason: "inactive" | "no_role" | "missing_profile" | null;
  unauthorizedEmail: string | null;
  clearPasswordRecovery: () => void;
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
  const [isPasswordRecovery, setIsPasswordRecovery] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.location.hash.includes("type=recovery") : false,
  );
  const requestSeqRef = useRef(0);
  const statusRef = useRef<AuthStatus>("loading");
  const sessionUserIdRef = useRef<string | null>(null);
  const lastVerifiedAtRef = useRef<number>(0);

  statusRef.current = status;
  sessionUserIdRef.current = session?.user.id ?? null;

  const clearAuthState = useCallback((nextStatus: AuthStatus) => {
    setProfile(null);
    setRole(null);
    setUnauthorizedReason(null);
    setUnauthorizedEmail(null);
    setStatus(nextStatus);
  }, []);

  const loadStaffContext = useCallback(
    async (nextSession: Session | null, options?: { silent?: boolean }) => {
      const seq = ++requestSeqRef.current;
      setSession(nextSession);

      if (!nextSession) {
        lastVerifiedAtRef.current = 0;
        clearAuthState("unauthenticated");
        return;
      }

      const isSameAuthenticatedUser =
        statusRef.current === "authenticated" &&
        sessionUserIdRef.current === nextSession.user.id;

      if (!isSameAuthenticatedUser && !options?.silent) {
        setStatus("loading");
      }

      const fetchContext = async (): Promise<StaffContextResult> => {
        try {
          return await getCurrentStaffContextFn();
        } catch (err) {
          const message = err instanceof Error ? err.message.toLowerCase() : "";
          if (message.includes("unauthorized")) {
            const refreshed = await getFreshSupabaseSession(Number.POSITIVE_INFINITY);
            if (!refreshed) {
              throw new Error("SESSION_EXPIRED");
            }
            if (seq === requestSeqRef.current) {
              setSession(refreshed);
            }
            return await getCurrentStaffContextFn();
          }
          throw err;
        }
      };

      try {
        const result = await fetchContext();
        if (seq !== requestSeqRef.current) return;

        lastVerifiedAtRef.current = Date.now();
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
        const message = error instanceof Error ? error.message : "";

        if (message === "SESSION_EXPIRED" || message.toLowerCase().includes("unauthorized")) {
          await supabase.auth.signOut().catch(() => undefined);
          setSession(null);
          lastVerifiedAtRef.current = 0;
          clearAuthState("unauthenticated");
          return;
        }

        // Preserve active session on transient mobile network hiccups upon wake-up.
        if (isSameAuthenticatedUser) {
          console.warn("Transient error refreshing staff context:", error);
          return;
        }

        console.error("Failed to verify staff context:", error);
        setProfile(null);
        setRole(null);
        setUnauthorizedReason("missing_profile");
        setUnauthorizedEmail(nextSession.user.email ?? null);
        setStatus("unauthorized");
      }
    },
    [clearAuthState],
  );

  useEffect(() => {
    let active = true;

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!active) return;
      if (event === "PASSWORD_RECOVERY") {
        setIsPasswordRecovery(true);
      } else if (event === "SIGNED_OUT") {
        setIsPasswordRecovery(false);
      }
      void loadStaffContext(nextSession, {
        silent: event === "TOKEN_REFRESHED",
      });
    });

    getFreshSupabaseSession(5 * 60_000)
      .then((initialSession) => {
        if (!active) return;
        if (requestSeqRef.current === 0) {
          void loadStaffContext(initialSession);
        }
      })
      .catch(() => {
        if (!active) return;
        setStatus("unauthenticated");
      });

    if (typeof window !== "undefined" && typeof document !== "undefined") {
      void supabase.auth.startAutoRefresh();

      let lastResumeCheckAt = 0;

      const handleAppResume = () => {
        if (document.visibilityState === "hidden") {
          void supabase.auth.stopAutoRefresh();
          return;
        }

        const now = Date.now();
        if (now - lastResumeCheckAt < 1500) {
          return;
        }
        lastResumeCheckAt = now;

        void supabase.auth.startAutoRefresh();
        if (
          statusRef.current === "authenticated" &&
          now - lastVerifiedAtRef.current < 60_000
        ) {
          void getFreshSupabaseSession(5 * 60_000);
          return;
        }

        void getFreshSupabaseSession(5 * 60_000).then((freshSession) => {
          if (!active || !freshSession) return;
          void loadStaffContext(freshSession, { silent: true });
        });
      };

      document.addEventListener("visibilitychange", handleAppResume);
      window.addEventListener("focus", handleAppResume);
      window.addEventListener("online", handleAppResume);

      return () => {
        active = false;
        subscription.unsubscribe();
        document.removeEventListener("visibilitychange", handleAppResume);
        window.removeEventListener("focus", handleAppResume);
        window.removeEventListener("online", handleAppResume);
      };
    }

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [loadStaffContext]);

  const clearPasswordRecovery = useCallback(() => {
    setIsPasswordRecovery(false);
  }, []);

  const refreshStaffContext = useCallback(async () => {
    const freshSession = await getFreshSupabaseSession(60_000);
    await loadStaffContext(freshSession);
  }, [loadStaffContext]);

  const signOut = useCallback(async () => {
    requestSeqRef.current += 1;
    lastVerifiedAtRef.current = 0;
    await supabase.auth.signOut();
    setSession(null);
    setIsPasswordRecovery(false);
    clearAuthState("unauthenticated");
  }, [clearAuthState]);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      session,
      profile,
      role,
      isPasswordRecovery,
      unauthorizedReason,
      unauthorizedEmail,
      clearPasswordRecovery,
      refreshStaffContext,
      signOut,
    }),
    [
      status,
      session,
      profile,
      role,
      isPasswordRecovery,
      unauthorizedReason,
      unauthorizedEmail,
      clearPasswordRecovery,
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
