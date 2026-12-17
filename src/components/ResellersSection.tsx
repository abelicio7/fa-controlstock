import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Edit3,
  Loader2,
  Phone,
  Plus,
  Search,
  Trash2,
  Truck,
  Users,
  WalletCards,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/lib/auth-context";
import { formatMzn } from "@/lib/catalog";
import type { ResellerRecord } from "@/lib/consignment";
import { deleteResellerFn, listResellersFn, upsertResellerFn } from "@/server/resellers.functions";

export function ResellersSection({
  onOpenDeliveries,
}: {
  onOpenDeliveries: (resellerId?: string) => void;
}) {
  const { role } = useAuth();
  const queryClient = useQueryClient();

  const [searchTerm, setSearchTerm] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<ResellerRecord | null>(null);
  const [fullName, setFullName] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [phone, setPhone] = useState("");
  const [altPhone, setAltPhone] = useState("");
  const [documentNumber, setDocumentNumber] = useState("");
  const [address, setAddress] = useState("");
  const [creditLimitMzn, setCreditLimitMzn] = useState("");
  const [notes, setNotes] = useState("");
  const [isActive, setIsActive] = useState(true);

  const resellersQuery = useQuery({
    queryKey: ["resellers"],
    queryFn: () => listResellersFn(),
  });

  const invalidateAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["resellers"] }),
      queryClient.invalidateQueries({ queryKey: ["consignment-options"] }),
      queryClient.invalidateQueries({ queryKey: ["deliveries"] }),
    ]);
  };

  const saveMutation = useMutation({
    mutationFn: () =>
      upsertResellerFn({
        data: {
          ...(editing ? { id: editing.id } : {}),
          fullName,
          businessName,
          phone,
          altPhone,
          documentNumber,
          address,
          creditLimitMzn: creditLimitMzn.trim() === "" ? null : Number(creditLimitMzn),
          notes,
          isActive,
        },
      }),
    onSuccess: async () => {
      toast.success(editing ? "Revendedor atualizado." : "Revendedor registado com sucesso.");
      resetForm();
      await invalidateAll();
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Erro ao guardar revendedor.");
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteResellerFn({ data: { id } }),
    onSuccess: async () => {
      toast.success("Revendedor eliminado.");
      await invalidateAll();
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Erro ao eliminar revendedor.");
    },
  });

  const resetForm = () => {
    setShowForm(false);
    setEditing(null);
    setFullName("");
    setBusinessName("");
    setPhone("");
    setAltPhone("");
    setDocumentNumber("");
    setAddress("");
    setCreditLimitMzn("");
    setNotes("");
    setIsActive(true);
  };

  const startCreate = () => {
    resetForm();
    setShowForm(true);
  };

  const startEdit = (reseller: ResellerRecord) => {
    setEditing(reseller);
    setFullName(reseller.fullName);
    setBusinessName(reseller.businessName ?? "");
    setPhone(reseller.phone);
    setAltPhone(reseller.altPhone ?? "");
    setDocumentNumber(reseller.documentNumber ?? "");
    setAddress(reseller.address ?? "");
    setCreditLimitMzn(reseller.creditLimitMzn === null ? "" : String(reseller.creditLimitMzn));
    setNotes(reseller.notes ?? "");
    setIsActive(reseller.isActive);
    setShowForm(true);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    saveMutation.mutate();
  };

  const resellers = resellersQuery.data ?? [];
  const filteredResellers = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    if (!query) return resellers;
    return resellers.filter(
      (r) =>
        r.fullName.toLowerCase().includes(query) ||
        (r.businessName ?? "").toLowerCase().includes(query) ||
        r.phone.toLowerCase().includes(query) ||
        (r.documentNumber ?? "").toLowerCase().includes(query),
    );
  }, [resellers, searchTerm]);

  const activeResellers = resellers.filter((r) => r.isActive).length;
  const totalUnitsWithResellers = resellers.reduce((sum, r) => sum + r.activeUnitsCount, 0);
  const totalConsignmentValue = resellers.reduce(
    (sum, r) => sum + r.activeConsignmentValueMzn,
    0,
  );

  return (
    <div className="space-y-6">
      <div className="sc-page-heading">
        <div>
          <div className="sc-eyebrow">OPERAÇÕES</div>
          <h1 className="sc-page-title">Revendedores</h1>
          <p className="sc-page-description">
            Registo interno de parceiros para controlo de consignações e saldos. Sem acesso de login
            ao sistema.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => onOpenDeliveries()} size="sm" type="button" variant="outline">
            <Truck className="h-4 w-4" />
            <span>Ver entregas</span>
          </Button>
          <Button onClick={showForm && !editing ? resetForm : startCreate} size="sm" type="button">
            <Plus className="h-4 w-4" />
            <span>{showForm && !editing ? "Fechar" : "Novo revendedor"}</span>
          </Button>
        </div>
      </div>

      <section className="sc-metrics-grid" aria-label="Resumo de revendedores">
        <article className="sc-card sc-metric-card">
          <div className="sc-metric-top">
            <div className="sc-metric-label">Revendedores</div>
            <div className="sc-metric-icon sc-tone-blue">
              <Users aria-hidden="true" size={15} />
            </div>
          </div>
          <div className="sc-metric-value">{resellers.length}</div>
          <div className="sc-metric-note">{activeResellers} ativos</div>
        </article>
        <article className="sc-card sc-metric-card">
          <div className="sc-metric-top">
            <div className="sc-metric-label">Unidades em custódia</div>
            <div className="sc-metric-icon sc-tone-amber">
              <Truck aria-hidden="true" size={15} />
            </div>
          </div>
          <div className="sc-metric-value">{totalUnitsWithResellers}</div>
          <div className="sc-metric-note">Equipamentos em posse externa</div>
        </article>
        <article className="sc-card sc-metric-card">
          <div className="sc-metric-top">
            <div className="sc-metric-label">Valor em consignação</div>
            <div className="sc-metric-icon sc-tone-green">
              <WalletCards aria-hidden="true" size={15} />
            </div>
          </div>
          <div className="sc-metric-value">{formatMzn(totalConsignmentValue)}</div>
          <div className="sc-metric-note">Liquidação em aberto</div>
        </article>
      </section>

      {showForm && (
        <section className="sc-card sc-panel">
          <div className="sc-panel-header">
            <div>
              <h2 className="sc-panel-title">
                {editing ? `Editar revendedor: ${editing.fullName}` : "Registar novo revendedor"}
              </h2>
              <p className="sc-panel-description">
                Guarde contacto, documento (BI/NUIT) e limite de crédito para acompanhar as
                entregas.
              </p>
            </div>
          </div>
          <form className="mt-4 grid gap-4 sm:grid-cols-2" onSubmit={handleSubmit}>
            <div className="space-y-1.5">
              <Label htmlFor="res-name">Nome completo</Label>
              <Input
                id="res-name"
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Ex.: Carlos Machel"
                required
                value={fullName}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="res-biz">Loja / Nome comercial (opcional)</Label>
              <Input
                id="res-biz"
                onChange={(e) => setBusinessName(e.target.value)}
                placeholder="Ex.: Tech Ponto Maputo"
                value={businessName}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="res-phone">Telefone principal</Label>
              <Input
                id="res-phone"
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+258 84 000 0000"
                required
                value={phone}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="res-alt-phone">Telefone alternativo (opcional)</Label>
              <Input
                id="res-alt-phone"
                onChange={(e) => setAltPhone(e.target.value)}
                placeholder="+258 82 000 0000"
                value={altPhone}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="res-doc">BI / NUIT (opcional)</Label>
              <Input
                id="res-doc"
                onChange={(e) => setDocumentNumber(e.target.value)}
                placeholder="Número do documento"
                value={documentNumber}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="res-limit">Limite de consignação (MT, opcional)</Label>
              <Input
                id="res-limit"
                min="0"
                onChange={(e) => setCreditLimitMzn(e.target.value)}
                placeholder="Ex.: 150000"
                step="0.01"
                type="number"
                value={creditLimitMzn}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="res-address">Endereço / Zona (opcional)</Label>
              <Input
                id="res-address"
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Bairro, mercado ou loja"
                value={address}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="res-active">Estado</Label>
              <select
                className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
                id="res-active"
                onChange={(e) => setIsActive(e.target.value === "active")}
                value={isActive ? "active" : "inactive"}
              >
                <option value="active">Ativo (pode receber entregas)</option>
                <option value="inactive">Inativo (bloqueado para novas entregas)</option>
              </select>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="res-notes">Observações (opcional)</Label>
              <Input
                id="res-notes"
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Condições acordadas, histórico de pagamentos, etc."
                value={notes}
              />
            </div>
            <div className="flex justify-end gap-2 sm:col-span-2">
              <Button onClick={resetForm} type="button" variant="outline">
                Cancelar
              </Button>
              <Button disabled={saveMutation.isPending} type="submit">
                {saveMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>{editing ? "Guardar alterações" : "Registar revendedor"}</span>
              </Button>
            </div>
          </form>
        </section>
      )}

      <section className="sc-card sc-panel space-y-4">
        <div className="relative">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-muted-foreground" />
          <Input
            className="pl-9"
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Pesquisar por nome, loja, telefone ou BI/NUIT..."
            value={searchTerm}
          />
        </div>

        {resellersQuery.isLoading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>A carregar revendedores...</span>
          </div>
        ) : resellersQuery.isError ? (
          <div className="py-8 text-center text-sm text-destructive">
            {resellersQuery.error instanceof Error
              ? resellersQuery.error.message
              : "Erro ao carregar revendedores."}
          </div>
        ) : filteredResellers.length === 0 ? (
          <div className="py-10 text-center">
            <p className="text-sm font-medium text-foreground">Nenhum revendedor registado</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Registe os revendedores para acompanhar exatamente quem levou cada equipamento em
              consignação.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-border">
            {filteredResellers.map((reseller) => {
              const limitExceeded =
                reseller.creditLimitMzn !== null &&
                reseller.activeConsignmentValueMzn > reseller.creditLimitMzn;
              return (
                <div
                  className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between"
                  key={reseller.id}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-foreground">
                        {reseller.fullName}
                      </span>
                      {reseller.businessName && (
                        <Badge variant="secondary">{reseller.businessName}</Badge>
                      )}
                      <Badge variant={reseller.isActive ? "outline" : "destructive"}>
                        {reseller.isActive ? "Ativo" : "Bloqueado"}
                      </Badge>
                      {limitExceeded && (
                        <Badge variant="destructive">
                          <AlertTriangle className="mr-1 h-3 w-3" />
                          Limite excedido
                        </Badge>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1">
                        <Phone className="h-3 w-3" />
                        {reseller.phone}
                        {reseller.altPhone ? ` / ${reseller.altPhone}` : ""}
                      </span>
                      {reseller.documentNumber && <span>Doc: {reseller.documentNumber}</span>}
                      {reseller.address && <span>{reseller.address}</span>}
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                      <span>
                        Em consignação:{" "}
                        <strong className="text-foreground">
                          {reseller.activeUnitsCount} un. ·{" "}
                          {formatMzn(reseller.activeConsignmentValueMzn)}
                        </strong>
                      </span>
                      {reseller.creditLimitMzn !== null && (
                        <span className="text-muted-foreground">
                          Limite: {formatMzn(reseller.creditLimitMzn)}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {reseller.isActive && (
                      <Button
                        onClick={() => onOpenDeliveries(reseller.id)}
                        size="sm"
                        type="button"
                        variant="outline"
                      >
                        <Truck className="h-3.5 w-3.5" />
                        <span>Entregar</span>
                      </Button>
                    )}
                    <Button
                      onClick={() => startEdit(reseller)}
                      size="sm"
                      type="button"
                      variant="ghost"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      <span>Editar</span>
                    </Button>
                    {role === "admin" && reseller.activeDeliveriesCount === 0 && (
                      <Button
                        disabled={deleteMutation.isPending}
                        onClick={() => deleteMutation.mutate(reseller.id)}
                        size="sm"
                        type="button"
                        variant="ghost"
                      >
                        <Trash2 className="h-3.5 w-3.5 text-destructive" />
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
