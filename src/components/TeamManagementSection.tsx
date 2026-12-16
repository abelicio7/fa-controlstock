import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Plus, ShieldCheck, UserCheck, UserCog, UserPlus, UserX } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ROLE_LABELS, type AppRole, type StaffMember } from "@/lib/auth";
import { useAuth } from "@/lib/auth-context";
import {
  createStaffMemberFn,
  listStaffMembersFn,
  updateStaffMemberFn,
} from "@/server/staff.functions";

export function TeamManagementSection() {
  const { profile: currentUser, role: currentRole } = useAuth();
  const queryClient = useQueryClient();

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [newRole, setNewRole] = useState<AppRole>("operator");

  const [editingMember, setEditingMember] = useState<StaffMember | null>(null);
  const [editName, setEditName] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editRole, setEditRole] = useState<AppRole>("operator");
  const [editActive, setEditActive] = useState(true);

  const staffQuery = useQuery({
    queryKey: ["staff-members"],
    queryFn: () => listStaffMembersFn(),
    enabled: currentRole === "admin",
  });

  const createMutation = useMutation({
    mutationFn: () =>
      createStaffMemberFn({
        data: {
          fullName,
          email,
          phone,
          password,
          role: newRole,
        },
      }),
    onSuccess: async () => {
      toast.success("Membro da equipa criado com sucesso.");
      setFullName("");
      setEmail("");
      setPhone("");
      setPassword("");
      setNewRole("operator");
      setShowCreateForm(false);
      await queryClient.invalidateQueries({ queryKey: ["staff-members"] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Erro ao criar membro da equipa.");
    },
  });

  const updateMutation = useMutation({
    mutationFn: (payload: {
      userId: string;
      fullName: string;
      phone: string | null;
      role: AppRole;
      isActive: boolean;
    }) => updateStaffMemberFn({ data: payload }),
    onSuccess: async () => {
      toast.success("Dados do membro atualizados.");
      setEditingMember(null);
      await queryClient.invalidateQueries({ queryKey: ["staff-members"] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Erro ao atualizar membro da equipa.");
    },
  });

  if (currentRole !== "admin") {
    return (
      <section className="sc-card sc-empty-page">
        <div className="sc-empty-icon">
          <ShieldCheck aria-hidden="true" size={23} />
        </div>
        <h2 className="sc-empty-title">Área reservada a administradores</h2>
        <p className="sc-empty-copy">
          Apenas utilizadores com função de Administrador podem gerir os acessos da equipa.
        </p>
      </section>
    );
  }

  const members = staffQuery.data ?? [];
  const activeCount = members.filter((m) => m.isActive).length;
  const adminCount = members.filter((m) => m.role === "admin").length;
  const operatorCount = members.filter((m) => m.role === "operator").length;

  const handleCreateSubmit = (e: FormEvent) => {
    e.preventDefault();
    createMutation.mutate();
  };

  const startEditing = (member: StaffMember) => {
    setEditingMember(member);
    setEditName(member.fullName);
    setEditPhone(member.phone ?? "");
    setEditRole(member.role ?? "operator");
    setEditActive(member.isActive);
  };

  const handleEditSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!editingMember) return;
    updateMutation.mutate({
      userId: editingMember.id,
      fullName: editName,
      phone: editPhone.trim() ? editPhone.trim() : null,
      role: editRole,
      isActive: editActive,
    });
  };

  return (
    <div className="space-y-6">
      <div className="sc-page-heading">
        <div>
          <div className="sc-eyebrow">GESTÃO DE ACESSOS</div>
          <h1 className="sc-page-title">Equipa da loja</h1>
          <p className="sc-page-description">
            Crie e gira contas internas de Administradores e Operadores. Revendedores não têm acesso
            ao sistema.
          </p>
        </div>
        <Button onClick={() => setShowCreateForm((prev) => !prev)} size="sm" type="button">
          <Plus className="h-4 w-4" />
          <span>{showCreateForm ? "Fechar formulário" : "Novo membro"}</span>
        </Button>
      </div>

      <section className="sc-metrics-grid" aria-label="Resumo da equipa">
        <article className="sc-card sc-metric-card">
          <div className="sc-metric-top">
            <div className="sc-metric-label">Total da equipa</div>
            <div className="sc-metric-icon sc-tone-blue">
              <UserCheck aria-hidden="true" size={15} />
            </div>
          </div>
          <div className="sc-metric-value">{members.length}</div>
          <div className="sc-metric-note">Contas internas registadas</div>
        </article>
        <article className="sc-card sc-metric-card">
          <div className="sc-metric-top">
            <div className="sc-metric-label">Contas ativas</div>
            <div className="sc-metric-icon sc-tone-green">
              <ShieldCheck aria-hidden="true" size={15} />
            </div>
          </div>
          <div className="sc-metric-value">{activeCount}</div>
          <div className="sc-metric-note">Com acesso autorizado ao painel</div>
        </article>
        <article className="sc-card sc-metric-card">
          <div className="sc-metric-top">
            <div className="sc-metric-label">Administradores</div>
            <div className="sc-metric-icon sc-tone-amber">
              <UserCog aria-hidden="true" size={15} />
            </div>
          </div>
          <div className="sc-metric-value">{adminCount}</div>
          <div className="sc-metric-note">Controlo total e gestão de equipa</div>
        </article>
        <article className="sc-card sc-metric-card">
          <div className="sc-metric-top">
            <div className="sc-metric-label">Operadores</div>
            <div className="sc-metric-icon sc-tone-slate">
              <UserPlus aria-hidden="true" size={15} />
            </div>
          </div>
          <div className="sc-metric-value">{operatorCount}</div>
          <div className="sc-metric-note">Operações diárias da loja</div>
        </article>
      </section>

      {showCreateForm && (
        <section className="sc-card sc-panel">
          <div className="sc-panel-header">
            <div>
              <h2 className="sc-panel-title">Adicionar membro à equipa</h2>
              <p className="sc-panel-description">
                A conta fica ativa imediatamente para entrar com email e palavra-passe.
              </p>
            </div>
          </div>
          <form className="mt-4 grid gap-4 sm:grid-cols-2" onSubmit={handleCreateSubmit}>
            <div className="space-y-1.5">
              <Label htmlFor="staff-name">Nome completo</Label>
              <Input
                id="staff-name"
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Ex.: Maria Sitoe"
                required
                value={fullName}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="staff-email">Email</Label>
              <Input
                id="staff-email"
                onChange={(e) => setEmail(e.target.value)}
                placeholder="maria@empresa.co.mz"
                required
                type="email"
                value={email}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="staff-phone">Telefone (opcional)</Label>
              <Input
                id="staff-phone"
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+258 84 000 0000"
                value={phone}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="staff-role">Função</Label>
              <select
                className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
                id="staff-role"
                onChange={(e) => setNewRole(e.target.value as AppRole)}
                value={newRole}
              >
                <option value="operator">Operador (Funcionário)</option>
                <option value="admin">Administrador</option>
              </select>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="staff-password">Palavra-passe inicial</Label>
              <Input
                id="staff-password"
                minLength={8}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Mínimo 8 caracteres"
                required
                type="password"
                value={password}
              />
            </div>
            <div className="flex justify-end gap-2 sm:col-span-2">
              <Button
                onClick={() => setShowCreateForm(false)}
                type="button"
                variant="outline"
              >
                Cancelar
              </Button>
              <Button disabled={createMutation.isPending} type="submit">
                {createMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>Criar conta da equipa</span>
              </Button>
            </div>
          </form>
        </section>
      )}

      {editingMember && (
        <section className="sc-card sc-panel">
          <div className="sc-panel-header">
            <div>
              <h2 className="sc-panel-title">Editar membro: {editingMember.email}</h2>
              <p className="sc-panel-description">Atualize nome, contacto, função ou estado.</p>
            </div>
          </div>
          <form className="mt-4 grid gap-4 sm:grid-cols-2" onSubmit={handleEditSubmit}>
            <div className="space-y-1.5">
              <Label htmlFor="edit-name">Nome completo</Label>
              <Input
                id="edit-name"
                onChange={(e) => setEditName(e.target.value)}
                required
                value={editName}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-phone">Telefone</Label>
              <Input
                id="edit-phone"
                onChange={(e) => setEditPhone(e.target.value)}
                placeholder="+258 84 000 0000"
                value={editPhone}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-role">Função</Label>
              <select
                className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50"
                disabled={editingMember.id === currentUser?.id}
                id="edit-role"
                onChange={(e) => setEditRole(e.target.value as AppRole)}
                value={editRole}
              >
                <option value="operator">Operador (Funcionário)</option>
                <option value="admin">Administrador</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-status">Estado da conta</Label>
              <select
                className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50"
                disabled={editingMember.id === currentUser?.id}
                id="edit-status"
                onChange={(e) => setEditActive(e.target.value === "active")}
                value={editActive ? "active" : "inactive"}
              >
                <option value="active">Ativo</option>
                <option value="inactive">Desativado</option>
              </select>
            </div>
            <div className="flex justify-end gap-2 sm:col-span-2">
              <Button onClick={() => setEditingMember(null)} type="button" variant="outline">
                Cancelar
              </Button>
              <Button disabled={updateMutation.isPending} type="submit">
                {updateMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>Guardar alterações</span>
              </Button>
            </div>
          </form>
        </section>
      )}

      <section className="sc-card sc-panel">
        <div className="sc-panel-header">
          <div>
            <h2 className="sc-panel-title">Membros registados</h2>
            <p className="sc-panel-description">
              Apenas utilizadores ativos com função atribuída podem iniciar sessão.
            </p>
          </div>
        </div>

        {staffQuery.isLoading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>A carregar equipa...</span>
          </div>
        ) : staffQuery.isError ? (
          <div className="py-8 text-center text-sm text-destructive">
            Não foi possível carregar os membros da equipa.
          </div>
        ) : members.length === 0 ? (
          <div className="py-8 text-center text-sm text-muted-foreground">
            Nenhum membro registado além do administrador atual.
          </div>
        ) : (
          <div className="mt-4 divide-y divide-border">
            {members.map((member) => {
              const isSelf = member.id === currentUser?.id;
              return (
                <div
                  className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                  key={member.id}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-semibold text-foreground">
                        {member.fullName || member.email}
                      </span>
                      {member.role && (
                        <Badge variant={member.role === "admin" ? "default" : "secondary"}>
                          {ROLE_LABELS[member.role]}
                        </Badge>
                      )}
                      <Badge variant={member.isActive ? "outline" : "destructive"}>
                        {member.isActive ? "Ativo" : "Inativo"}
                      </Badge>
                      {isSelf && (
                        <span className="text-[11px] font-medium text-muted-foreground">
                          (Você)
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                      <span>{member.email}</span>
                      {member.phone && <span>{member.phone}</span>}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      onClick={() => startEditing(member)}
                      size="sm"
                      type="button"
                      variant="outline"
                    >
                      Editar
                    </Button>
                    {!isSelf && (
                      <Button
                        disabled={updateMutation.isPending}
                        onClick={() =>
                          updateMutation.mutate({
                            userId: member.id,
                            fullName: member.fullName,
                            phone: member.phone,
                            role: member.role ?? "operator",
                            isActive: !member.isActive,
                          })
                        }
                        size="sm"
                        type="button"
                        variant={member.isActive ? "ghost" : "secondary"}
                      >
                        {member.isActive ? (
                          <>
                            <UserX className="h-3.5 w-3.5" />
                            <span>Desativar</span>
                          </>
                        ) : (
                          <>
                            <UserCheck className="h-3.5 w-3.5" />
                            <span>Reativar</span>
                          </>
                        )}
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
