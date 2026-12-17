import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider, useAuth } from "@/lib/auth-context";

const mockGetSession = vi.fn();
const mockOnAuthStateChange = vi.fn();
const mockSignOut = vi.fn();
const mockGetCurrentStaffContextFn = vi.fn();

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: () => mockGetSession(),
      onAuthStateChange: (cb: (event: string, session: unknown) => void) =>
        mockOnAuthStateChange(cb),
      signOut: () => mockSignOut(),
    },
  },
}));

vi.mock("@/server/staff.functions", () => ({
  getCurrentStaffContextFn: () => mockGetCurrentStaffContextFn(),
}));

function AuthProbe() {
  const { status, role, unauthorizedReason, unauthorizedEmail } = useAuth();
  return (
    <div>
      <span data-testid="auth-status">{status}</span>
      <span data-testid="auth-role">{role ?? "none"}</span>
      <span data-testid="auth-reason">{unauthorizedReason ?? "none"}</span>
      <span data-testid="auth-email">{unauthorizedEmail ?? "none"}</span>
    </div>
  );
}

describe("AuthProvider workflow states", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockOnAuthStateChange.mockReturnValue({
      data: { subscription: { unsubscribe: vi.fn() } },
    });
    mockSignOut.mockResolvedValue({ error: null });
  });

  it("transitions to unauthenticated when there is no active Supabase session", async () => {
    mockGetSession.mockResolvedValue({ data: { session: null } });

    render(
      <AuthProvider>
        <AuthProbe />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("auth-status")).toHaveTextContent("unauthenticated");
    });
  });

  it("transitions to authenticated with staff role when active admin session exists", async () => {
    mockGetSession.mockResolvedValue({
      data: { session: { user: { id: "u1", email: "abeliciosimoney@gmail.com" } } },
    });
    mockGetCurrentStaffContextFn.mockResolvedValue({
      authorized: true,
      role: "admin",
      profile: {
        id: "u1",
        fullName: "Abelício Gonçalves",
        email: "abeliciosimoney@gmail.com",
        phone: null,
        avatarUrl: null,
        isActive: true,
        role: "admin",
        createdAt: "2026-12-16T00:00:00Z",
        updatedAt: "2026-12-16T00:00:00Z",
      },
    });

    render(
      <AuthProvider>
        <AuthProbe />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("auth-status")).toHaveTextContent("authenticated");
      expect(screen.getByTestId("auth-role")).toHaveTextContent("admin");
    });
  });

  it("blocks access cleanly when account is inactive or lacks a staff role", async () => {
    mockGetSession.mockResolvedValue({
      data: { session: { user: { id: "u2", email: "externo@example.com" } } },
    });
    mockGetCurrentStaffContextFn.mockResolvedValue({
      authorized: false,
      reason: "no_role",
      email: "externo@example.com",
    });

    render(
      <AuthProvider>
        <AuthProbe />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("auth-status")).toHaveTextContent("unauthorized");
      expect(screen.getByTestId("auth-reason")).toHaveTextContent("no_role");
      expect(screen.getByTestId("auth-email")).toHaveTextContent("externo@example.com");
    });
  });
});
