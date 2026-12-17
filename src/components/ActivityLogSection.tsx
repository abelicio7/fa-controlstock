import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { History, Loader2, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { ENTITY_TYPE_LABELS } from "@/lib/operations";
import { listAuditLogsFn } from "@/server/operations.functions";

export function ActivityLogSection() {
  const [searchTerm, setSearchTerm] = useState("");
  const [entityFilter, setEntityFilter] = useState("all");

  const logsQuery = useQuery({
    queryKey: ["audit-logs"],
    queryFn: () => listAuditLogsFn(),
  });

  const logs = logsQuery.data ?? [];
  const filteredLogs = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    return logs.filter((log) => {
      if (entityFilter !== "all" && log.entityType !== entityFilter) return false;
      if (!query) return true;
      return (
        log.summary.toLowerCase().includes(query) ||
        log.actorName.toLowerCase().includes(query) ||
        log.entityType.toLowerCase().includes(query) ||
        log.action.toLowerCase().includes(query)
      );
    });
  }, [logs, entityFilter, searchTerm]);

  return (
    <div className="space-y-6">
      <div className="sc-page-heading">
        <div>
          <div className="sc-eyebrow">GESTÃO</div>
          <h1 className="sc-page-title">Histórico de actividade</h1>
          <p className="sc-page-description">
            Registo rastreável das operações realizadas no sistema com responsável e data.
          </p>
        </div>
        <div className="sc-section-caption">
          <History aria-hidden="true" size={14} />
          <span>{logs.length} eventos registados</span>
        </div>
      </div>

      <section className="sc-card sc-panel space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-muted-foreground" />
            <Input
              className="pl-9"
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Pesquisar por descrição, código ou responsável..."
              value={searchTerm}
            />
          </div>
          <select
            className="flex h-9 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring sm:w-52"
            onChange={(e) => setEntityFilter(e.target.value)}
            value={entityFilter}
          >
            <option value="all">Todas as áreas</option>
            {Object.entries(ENTITY_TYPE_LABELS).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </div>

        {logsQuery.isLoading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>A carregar histórico...</span>
          </div>
        ) : logsQuery.isError ? (
          <div className="py-8 text-center text-sm text-destructive">
            {logsQuery.error instanceof Error
              ? logsQuery.error.message
              : "Erro ao carregar histórico de actividade."}
          </div>
        ) : filteredLogs.length === 0 ? (
          <div className="py-10 text-center text-sm text-muted-foreground">
            Ainda sem operações registadas para o filtro selecionado.
          </div>
        ) : (
          <div className="divide-y divide-border">
            {filteredLogs.map((log) => (
              <div
                className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
                key={log.id}
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline">
                      {ENTITY_TYPE_LABELS[log.entityType] ?? log.entityType}
                    </Badge>
                    <span className="text-xs font-semibold text-foreground">{log.summary}</span>
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    Responsável: <strong className="text-foreground">{log.actorName}</strong> ·
                    Ação: {log.action}
                  </div>
                </div>
                <span className="shrink-0 text-[11px] text-muted-foreground">
                  {new Date(log.createdAt).toLocaleString("pt-MZ")}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
