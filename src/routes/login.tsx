import { useState, type FormEvent } from "react";
import { createFileRoute, Navigate } from "@tanstack/react-router";
import { KeyRound, Loader2, LogOut, Mail, ShieldAlert, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";

export const Route = createFileRoute("/login")({
  head: () => ({
    meta: [
      { title: "StockControl | Iniciar sessão" },
      {
        name: "description",
        content: "Acesso reservado a administradores e operadores do StockControl.",
      },
    ],
  }),
  component: LoginPage,
});

type LoginMode = "password" | "magic";

function LoginPage() {
  const { status, isPasswordRecovery, unauthorizedReason, unauthorizedEmail, signOut } = useAuth();
  const [mode, setMode] = useState<LoginMode>("password");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [sendingReset, setSendingReset] = useState(false);
  const [magicSentTo, setMagicSentTo] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (isPasswordRecovery) {
    return <Navigate to="/reset-password" replace />;
  }

  if (status === "authenticated") {
    return <Navigate to="/" replace />;
  }

  const handlePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || !password) {
      setErrorMessage("Introduza o seu email e palavra-passe.");
      return;
    }

    setSubmitting(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: normalizedEmail,
        password,
      });

      if (error) {
        setErrorMessage("Credenciais inválidas ou conta sem acesso ativo.");
        return;
      }

      toast.success("Sessão iniciada com sucesso.");
    } catch {
      setErrorMessage("Ocorreu um erro ao tentar iniciar sessão.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleMagicLinkSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setMagicSentTo(null);

    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) {
      setErrorMessage("Introduza o email da sua conta de equipa.");
      return;
    }

    setSubmitting(true);
    try {
      const redirectTo =
        typeof window !== "undefined" ? `${window.location.origin}/` : undefined;
      const { error } = await supabase.auth.signInWithOtp({
        email: normalizedEmail,
        options: {
          shouldCreateUser: false,
          ...(redirectTo !== undefined ? { emailRedirectTo: redirectTo } : {}),
        },
      });

      if (error) {
        setErrorMessage(
          "Não foi possível enviar o link de acesso. Verifique se o email pertence à equipa.",
        );
        return;
      }

      setMagicSentTo(normalizedEmail);
      toast.success("Link de acesso enviado para o seu email.");
    } catch {
      setErrorMessage("Erro ao enviar link de acesso.");
    } finally {
      setSubmitting(false);
    }
  };

  const handlePasswordReset = async () => {
    setErrorMessage(null);
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) {
      setErrorMessage("Introduza primeiro o seu email para recuperar a palavra-passe.");
      return;
    }

    setSendingReset(true);
    try {
      const redirectTo =
        typeof window !== "undefined" ? `${window.location.origin}/reset-password` : undefined;
      const { error } = await supabase.auth.resetPasswordForEmail(
        normalizedEmail,
        redirectTo !== undefined ? { redirectTo } : undefined,
      );

      if (error) {
        setErrorMessage("Não foi possível enviar o email de recuperação.");
        return;
      }

      toast.success("Se o email existir na equipa, receberá instruções para redefinir a palavra-passe.");
    } catch {
      setErrorMessage("Erro ao solicitar recuperação de palavra-passe.");
    } finally {
      setSendingReset(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-10">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center">
          <div className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
            <ShieldCheck className="h-3.5 w-3.5 text-brand" />
            <span>Acesso interno da loja</span>
          </div>
          <h1 className="mt-4 text-2xl font-bold tracking-tight text-foreground">
            Stock<span className="text-brand">Control</span>
          </h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            Gestão de inventário, consignações e operações
          </p>
        </div>

        {status === "loading" ? (
          <div className="sc-card flex flex-col items-center justify-center gap-3 p-8 text-center">
            <Loader2 className="h-6 w-6 animate-spin text-brand" />
            <p className="text-sm text-muted-foreground">A verificar sessão...</p>
          </div>
        ) : status === "unauthorized" ? (
          <div className="sc-card space-y-4 p-6">
            <div className="flex items-start gap-3 rounded-lg border border-destructive/30 bg-destructive/5 p-4">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-destructive" />
              <div className="space-y-1 text-sm">
                <p className="font-semibold text-foreground">Acesso não autorizado</p>
                <p className="text-muted-foreground">
                  {unauthorizedReason === "inactive"
                    ? "Esta conta encontra-se desativada pelo administrador."
                    : "Esta conta não possui perfil de administrador ou operador atribuído no StockControl."}
                </p>
                {unauthorizedEmail && (
                  <p className="pt-1 text-xs font-medium text-foreground">
                    Conta: {unauthorizedEmail}
                  </p>
                )}
              </div>
            </div>
            <Button className="w-full" onClick={() => void signOut()} variant="outline">
              <LogOut className="h-4 w-4" />
              <span>Terminar sessão e tentar outra conta</span>
            </Button>
          </div>
        ) : (
          <div className="sc-card p-6 sm:p-7">
            <div className="mb-5 grid grid-cols-2 gap-1.5 rounded-lg bg-muted p-1">
              <button
                className={`flex items-center justify-center gap-1.5 rounded-md px-3 py-2 text-xs font-semibold transition-colors ${
                  mode === "password"
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
                onClick={() => {
                  setMode("password");
                  setErrorMessage(null);
                  setMagicSentTo(null);
                }}
                type="button"
              >
                <KeyRound className="h-3.5 w-3.5" />
                <span>Palavra-passe</span>
              </button>
              <button
                className={`flex items-center justify-center gap-1.5 rounded-md px-3 py-2 text-xs font-semibold transition-colors ${
                  mode === "magic"
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
                onClick={() => {
                  setMode("magic");
                  setErrorMessage(null);
                }}
                type="button"
              >
                <Mail className="h-3.5 w-3.5" />
                <span>Link por email</span>
              </button>
            </div>

            {errorMessage && (
              <div
                role="alert"
                className="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-xs font-medium text-destructive"
              >
                {errorMessage}
              </div>
            )}

            {magicSentTo && mode === "magic" && (
              <div className="mb-4 rounded-lg border border-success/30 bg-success/10 px-3.5 py-2.5 text-xs text-foreground">
                Enviámos um link de acesso para <strong>{magicSentTo}</strong>. Abra o email para
                entrar no painel.
              </div>
            )}

            <form
              className="space-y-4"
              onSubmit={mode === "password" ? handlePasswordSubmit : handleMagicLinkSubmit}
            >
              <div className="space-y-1.5">
                <Label htmlFor="login-email">Email</Label>
                <Input
                  autoComplete="email"
                  id="login-email"
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nome@empresa.co.mz"
                  required
                  type="email"
                  value={email}
                />
              </div>

              {mode === "password" && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="login-password">Palavra-passe</Label>
                    <button
                      className="text-xs font-medium text-brand hover:underline disabled:opacity-50"
                      disabled={sendingReset}
                      onClick={() => void handlePasswordReset()}
                      type="button"
                    >
                      {sendingReset ? "A enviar..." : "Esqueceu a palavra-passe?"}
                    </button>
                  </div>
                  <Input
                    autoComplete="current-password"
                    id="login-password"
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    required
                    type="password"
                    value={password}
                  />
                </div>
              )}

              <Button className="w-full" disabled={submitting} type="submit">
                {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>{mode === "password" ? "Entrar no painel" : "Enviar link de acesso"}</span>
              </Button>
            </form>
          </div>
        )}

        <p className="text-center text-xs leading-relaxed text-muted-foreground">
          Acesso exclusivo para administradores e operadores da loja. Revendedores são geridos
          internamente e não têm acesso ao sistema.
        </p>
      </div>
    </div>
  );
}
