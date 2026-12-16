import { useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { KeyRound, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";

export const Route = createFileRoute("/reset-password")({
  head: () => ({
    meta: [{ title: "StockControl | Redefinir palavra-passe" }],
  }),
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const navigate = useNavigate();
  const { clearPasswordRecovery } = useAuth();
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (password.length < 8) {
      setErrorMessage("A nova palavra-passe deve ter pelo menos 8 caracteres.");
      return;
    }

    if (password !== confirmPassword) {
      setErrorMessage("As palavras-passe não coincidem.");
      return;
    }

    setSubmitting(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) {
        setErrorMessage(
          "Não foi possível atualizar a palavra-passe. Solicite um novo link de recuperação.",
        );
        return;
      }

      clearPasswordRecovery();
      toast.success("Palavra-passe atualizada com sucesso.");
      await navigate({ to: "/" });
    } catch {
      setErrorMessage("Erro inesperado ao atualizar a palavra-passe.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-10">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center">
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            Stock<span className="text-brand">Control</span>
          </h1>
          <p className="mt-1.5 text-sm text-muted-foreground">Defina a sua nova palavra-passe</p>
        </div>

        <div className="sc-card p-6 sm:p-7">
          {errorMessage && (
            <div
              role="alert"
              className="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-xs font-medium text-destructive"
            >
              {errorMessage}
            </div>
          )}

          <form className="space-y-4" onSubmit={handleSubmit}>
            <div className="space-y-1.5">
              <Label htmlFor="new-password">Nova palavra-passe</Label>
              <Input
                autoComplete="new-password"
                id="new-password"
                minLength={8}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Mínimo 8 caracteres"
                required
                type="password"
                value={password}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="confirm-password">Confirmar palavra-passe</Label>
              <Input
                autoComplete="new-password"
                id="confirm-password"
                minLength={8}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Repita a palavra-passe"
                required
                type="password"
                value={confirmPassword}
              />
            </div>

            <Button className="w-full" disabled={submitting} type="submit">
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <KeyRound className="h-4 w-4" />
              )}
              <span>Guardar palavra-passe</span>
            </Button>
          </form>

          <div className="mt-4 text-center">
            <Link className="text-xs font-medium text-muted-foreground hover:text-foreground" to="/login">
              Voltar ao início de sessão
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
