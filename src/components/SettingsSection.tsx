import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Save, Send, Settings } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/lib/auth-context";
import {
  getStoreSettingsFn,
  testTelegramNotificationFn,
  updateStoreSettingsFn,
} from "@/server/operations.functions";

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
  const [whatsappNotificationsEnabled, setWhatsappNotificationsEnabled] = useState(false);
  const [whatsappNotifyPhone, setWhatsappNotifyPhone] = useState("");
  const [telegramNotificationsEnabled, setTelegramNotificationsEnabled] = useState(false);
  const [telegramChatId, setTelegramChatId] = useState("");

  useEffect(() => {
    if (!settingsQuery.data) return;
    setStoreName(settingsQuery.data.storeName);
    setDefaultConsignmentDays(String(settingsQuery.data.defaultConsignmentDays));
    setResellerDebtAlertThresholdMzn(String(settingsQuery.data.resellerDebtAlertThresholdMzn));
    setLowStockNotificationsEnabled(settingsQuery.data.lowStockNotificationsEnabled);
    setOverdueDeliveryNotificationsEnabled(
      settingsQuery.data.overdueDeliveryNotificationsEnabled,
    );
    setWhatsappNotificationsEnabled(settingsQuery.data.whatsappNotificationsEnabled);
    setWhatsappNotifyPhone(settingsQuery.data.whatsappNotifyPhone ?? "");
    setTelegramNotificationsEnabled(settingsQuery.data.telegramNotificationsEnabled);
    setTelegramChatId(settingsQuery.data.telegramChatId ?? "");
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
          whatsappNotificationsEnabled,
          whatsappNotifyPhone: whatsappNotifyPhone || null,
          telegramNotificationsEnabled,
          telegramChatId: telegramChatId || null,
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

  const testTelegramMutation = useMutation({
    mutationFn: () =>
      testTelegramNotificationFn({
        data: { chatId: telegramChatId || null },
      }),
    onSuccess: () => {
      toast.success("Mensagem de teste enviada para o seu Telegram!");
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Erro ao testar Telegram.");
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

            <div className="space-y-4 rounded-lg border border-border p-4">
              <div>
                <h2 className="text-sm font-semibold text-foreground">
                  Canais externos de notificação em tempo real (WhatsApp &amp; Telegram)
                </h2>
                <p className="text-xs text-muted-foreground">
                  Configure os destinatários do dono para receber alertas automáticos de saídas e
                  devoluções na próxima integração.
                </p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <label className="flex items-center gap-2 text-xs font-medium text-foreground">
                    <input
                      checked={whatsappNotificationsEnabled}
                      disabled={!isAdmin}
                      onChange={(e) => setWhatsappNotificationsEnabled(e.target.checked)}
                      type="checkbox"
                    />
                    <span>Ativar notificações via WhatsApp</span>
                  </label>
                  <Input
                    disabled={!isAdmin}
                    onChange={(e) => setWhatsappNotifyPhone(e.target.value)}
                    placeholder="Nº WhatsApp do dono (+258 84 ...)"
                    value={whatsappNotifyPhone}
                  />
                </div>
                <div className="space-y-2">
                  <label className="flex items-center gap-2 text-xs font-medium text-foreground">
                    <input
                      checked={telegramNotificationsEnabled}
                      disabled={!isAdmin}
                      onChange={(e) => setTelegramNotificationsEnabled(e.target.checked)}
                      type="checkbox"
                    />
                    <span>Ativar notificações via Telegram</span>
                  </label>
                  <div className="flex gap-2">
                    <Input
                      disabled={!isAdmin}
                      onChange={(e) => setTelegramChatId(e.target.value)}
                      placeholder="Telegram Chat ID do dono"
                      value={telegramChatId}
                    />
                    {isAdmin && (
                      <Button
                        disabled={testTelegramMutation.isPending || !telegramChatId.trim()}
                        onClick={() => testTelegramMutation.mutate()}
                        size="sm"
                        type="button"
                        variant="outline"
                      >
                        {testTelegramMutation.isPending ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Send className="h-3.5 w-3.5" />
                        )}
                        <span>Testar</span>
                      </Button>
                    )}
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Requer <code>TELEGRAM_BOT_TOKEN</code> no servidor (Vercel). No Telegram, abra o seu bot e envie <code>/start</code> antes de testar.
                  </p>
                </div>
              </div>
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
