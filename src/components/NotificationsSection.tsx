import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Bell, Check, CheckCheck, ChevronRight, Info, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ALERT_CATEGORY_LABELS, type OperationalAlertRecord } from "@/lib/operations";
import {
  listOperationalAlertsFn,
  markAlertReadFn,
  markAllAlertsReadFn,
} from "@/server/operations.functions";

export function NotificationsSection({
  onNavigateSection,
}: {
  onNavigateSection: (section: OperationalAlertRecord["targetSection"]) => void;
}) {
  const queryClient = useQueryClient();

  const alertsQuery = useQuery({
    queryKey: ["operational-alerts"],
    queryFn: () => listOperationalAlertsFn(),
  });

  const markOneMutation = useMutation({
    mutationFn: (alertKey: string) => markAlertReadFn({ data: { alertKey } }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["operational-alerts"] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Erro ao marcar aviso.");
    },
  });

  const markAllMutation = useMutation({
    mutationFn: (alertKeys: string[]) => markAllAlertsReadFn({ data: { alertKeys } }),
    onSuccess: async () => {
      toast.success("Todos os avisos marcados como vistos.");
      await queryClient.invalidateQueries({ queryKey: ["operational-alerts"] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Erro ao marcar avisos.");
    },
  });

  const alerts = alertsQuery.data?.alerts ?? [];
  const unreadKeys = alerts.filter((a) => !a.isRead).map((a) => a.key);

  return (
    <div className="space-y-6">
      <div className="sc-page-heading">
        <div>
          <div className="sc-eyebrow">GESTÃO</div>
          <h1 className="sc-page-title">Notificações operacionais</h1>
          <p className="sc-page-description">
            Avisos automáticos sobre prazos expirados, dívidas de revendedores, inspecções e stock
            baixo.
          </p>
        </div>
        {unreadKeys.length > 0 && (
          <Button
            disabled={markAllMutation.isPending}
            onClick={() => markAllMutation.mutate(unreadKeys)}
            size="sm"
            type="button"
            variant="outline"
          >
            {markAllMutation.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <CheckCheck className="h-4 w-4" />
            )}
            <span>Marcar tudo como visto ({unreadKeys.length})</span>
          </Button>
        )}
      </div>

      <section className="sc-card sc-panel">
        {alertsQuery.isLoading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>A verificar alertas do negócio...</span>
          </div>
        ) : alertsQuery.isError ? (
          <div className="py-8 text-center text-sm text-destructive">
            {alertsQuery.error instanceof Error
              ? alertsQuery.error.message
              : "Erro ao carregar notificações."}
          </div>
        ) : alerts.length === 0 ? (
          <div className="py-12 text-center">
            <Bell className="mx-auto h-7 w-7 text-muted-foreground" />
            <p className="mt-2 text-sm font-medium text-foreground">Tudo em ordem</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Não existem entregas em atraso, dívidas pendentes, inspecções ou alertas de stock no
              momento.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-border">
            {alerts.map((alert) => (
              <div
                className={`flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between ${
                  alert.isRead ? "opacity-70" : ""
                }`}
                key={alert.key}
              >
                <div className="flex items-start gap-3">
                  <div className="mt-0.5 shrink-0">
                    {alert.severity === "critical" ? (
                      <AlertTriangle className="h-4 w-4 text-destructive" />
                    ) : alert.severity === "warning" ? (
                      <Bell className="h-4 w-4 text-warning" />
                    ) : (
                      <Info className="h-4 w-4 text-brand" />
                    )}
                  </div>
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-foreground">{alert.title}</span>
                      <Badge
                        variant={
                          alert.severity === "critical"
                            ? "destructive"
                            : alert.severity === "warning"
                              ? "secondary"
                              : "outline"
                        }
                      >
                        {ALERT_CATEGORY_LABELS[alert.category]}
                      </Badge>
                      {!alert.isRead && <Badge variant="default">Novo</Badge>}
                    </div>
                    <p className="text-xs text-muted-foreground">{alert.description}</p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <Button
                    onClick={() => onNavigateSection(alert.targetSection)}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    <span>Abrir área</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </Button>
                  {!alert.isRead && (
                    <Button
                      disabled={markOneMutation.isPending}
                      onClick={() => markOneMutation.mutate(alert.key)}
                      size="sm"
                      type="button"
                      variant="ghost"
                    >
                      <Check className="h-3.5 w-3.5" />
                      <span>Visto</span>
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
