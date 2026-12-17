import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Save, Settings } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/lib/auth-context";
import { getStoreSettingsFn, updateStoreSettingsFn } from "@/server/operations.functions";

export function SettingsSection() {
  const { role } = useAuth();
  const queryClient = useQueryClient();
  const isAdmin = role === "admin";

  const settingsQuery = useQuery({
    queryKey: ["store-settings"],
    queryFn: () => getStoreSettingsFn(),
  });

  const [storeName, setStoreName] = useState("StockControl");
  const [defaultConsignmentDays, setDefaultConsignmentDays] = useState("14");
  const [resellerDebtAlertThresholdMzn, setResellerDebtAlertThresholdMzn] = useState("0");
  const [lowStockNotificationsEnabled, setLowStockNotificationsEnabled] = useState(true);
  const [overdueDeliveryNotificationsEnabled, setOverdueDeliveryNotificationsEnabled] =
    useState(true);

  useEffect(() => {
    if (!settingsQuery.data) return;
    setStoreName(settingsQuery.data.storeName);
    setDefaultConsignmentDays(String(settingsQuery.data.defaultConsignmentDays));
    setResellerDebtAlertThresholdMzn(String(settingsQuery.data.resellerDebtAlertThresholdMzn));
    setLowStockNotificationsEnabled(settingsQuery.data.lowStockNotificationsEnabled);
    setOverdueDeliveryNotificationsEnabled(
      settingsQuery.data.overdueDeliveryNotificationsEnabled,
    );
  }, [settingsQuery.data]);

  const saveMutation = useMutation({
    mutationFn: () =>
      updateStoreSettingsFn({
        data: {
          storeName,
          defaultConsignmentDays: Number(defaultConsignmentDays || 14),
          lowStockNotificationsEnabled,
          overdueDeliveryNotificationsEnabled,
          resellerDebtAlertThresholdMzn: Number(resellerDebtAlertThresholdMzn || 0),
        },
      }),
    onSuccess: async () => {
      toast.success("Definições guardadas com sucesso.");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["store-settings"] }),
        queryClient.invalidateQueries({ queryKey: ["operational-alerts"] }),
        queryClient.invalidateQueries({ queryKey: ["audit-logs"] }),
      ]);
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Erro ao guardar definições.");
    },
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    saveMutation.mutate();
  };

  return (
    <div className="space-y-6">
      <div className="sc-page-heading">
        <div>
          <div className="sc-eyebrow">GESTÃO</div>
          <h1 className="sc-page-title">Definições do sistema</h1>
          <p className="sc-page-description">
            Preferências operacionais da loja, prazos padrão e limiares de notificação.
          </p>
        </div>
        <div className="sc-section-caption">
          <Settings aria-hidden="true" size={14} />
          <span>{isAdmin ? "Modo Administrador" : "Apenas leitura"}</span>
        </div>
      </div>

      <section className="sc-card sc-panel">
        {settingsQuery.isLoading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>A carregar definições...</span>
          </div>
        ) : (
          <form className="space-y-5" onSubmit={handleSubmit}>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="set-store-name">Nome da operação / loja</Label>
                <Input
                  disabled={!isAdmin}
                  id="set-store-name"
                  onChange={(e) => setStoreName(e.target.value)}
                  required
                  value={storeName}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="set-days">Prazo padrão de consignação (dias)</Label>
                <Input
                  disabled={!isAdmin}
                  id="set-days"
                  max="365"
                  min="1"
                  onChange={(e) => setDefaultConsignmentDays(e.target.value)}
                  required
                  type="number"
                  value={defaultConsignmentDays}
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="set-debt">
                  Limiar mínimo de dívida para gerar alerta (MT)
                </Label>
                <Input
                  disabled={!isAdmin}
                  id="set-debt"
                  min="0"
                  onChange={(e) => setResellerDebtAlertThresholdMzn(e.target.value)}
                  step="0.01"
                  type="number"
                  value={resellerDebtAlertThresholdMzn}
                />
              </div>
            </div>

            <div className="space-y-3 rounded-lg border border-border p-4">
              <label className="flex items-center gap-2.5 text-xs font-medium text-foreground">
                <input
                  checked={lowStockNotificationsEnabled}
                  disabled={!isAdmin}
                  onChange={(e) => setLowStockNotificationsEnabled(e.target.checked)}
                  type="checkbox"
                />
                <span>Ativar alertas automáticos de stock baixo</span>
              </label>
              <label className="flex items-center gap-2.5 text-xs font-medium text-foreground">
                <input
                  checked={overdueDeliveryNotificationsEnabled}
                  disabled={!isAdmin}
                  onChange={(e) => setOverdueDeliveryNotificationsEnabled(e.target.checked)}
                  type="checkbox"
                />
                <span>Ativar alertas automáticos de entregas com prazo expirado</span>
              </label>
            </div>

            {isAdmin && (
              <div className="flex justify-end">
                <Button disabled={saveMutation.isPending} type="submit">
                  {saveMutation.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="h-4 w-4" />
                  )}
                  <span>Guardar definições</span>
                </Button>
              </div>
            )}
          </form>
        )}
      </section>
    </div>
  );
}
