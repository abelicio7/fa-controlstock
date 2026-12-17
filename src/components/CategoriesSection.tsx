import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Edit3, Loader2, Plus, Tag, Trash2, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/lib/auth-context";
import type { CategoryRecord } from "@/lib/catalog";
import { deleteCategoryFn, listCategoriesFn, upsertCategoryFn } from "@/server/catalog.functions";

export function CategoriesSection() {
  const { role } = useAuth();
  const queryClient = useQueryClient();

  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<CategoryRecord | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [isActive, setIsActive] = useState(true);

  const categoriesQuery = useQuery({
    queryKey: ["catalog-categories"],
    queryFn: () => listCategoriesFn(),
  });

  const invalidateCatalog = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["catalog-categories"] }),
      queryClient.invalidateQueries({ queryKey: ["catalog-products"] }),
    ]);
  };

  const saveMutation = useMutation({
    mutationFn: () =>
      upsertCategoryFn({
        data: {
          ...(editing ? { id: editing.id } : {}),
          name,
          description,
          isActive,
        },
      }),
    onSuccess: async () => {
      toast.success(editing ? "Categoria atualizada." : "Categoria criada com sucesso.");
      resetForm();
      await invalidateCatalog();
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Erro ao guardar categoria.");
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteCategoryFn({ data: { id } }),
    onSuccess: async () => {
      toast.success("Categoria eliminada.");
      await invalidateCatalog();
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Erro ao eliminar categoria.");
    },
  });

  const resetForm = () => {
    setShowForm(false);
    setEditing(null);
    setName("");
    setDescription("");
    setIsActive(true);
  };

  const startCreate = () => {
    setEditing(null);
    setName("");
    setDescription("");
    setIsActive(true);
    setShowForm(true);
  };

  const startEdit = (category: CategoryRecord) => {
    setEditing(category);
    setName(category.name);
    setDescription(category.description ?? "");
    setIsActive(category.isActive);
    setShowForm(true);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    saveMutation.mutate();
  };

  const categories = categoriesQuery.data ?? [];
  const activeCount = categories.filter((c) => c.isActive).length;

  return (
    <div className="space-y-6">
      <div className="sc-page-heading">
        <div>
          <div className="sc-eyebrow">CATÁLOGO</div>
          <h1 className="sc-page-title">Categorias</h1>
          <p className="sc-page-description">
            Organize o catálogo por tipo de equipamento e acessório.
          </p>
        </div>
        <Button onClick={showForm && !editing ? resetForm : startCreate} size="sm" type="button">
          <Plus className="h-4 w-4" />
          <span>{showForm && !editing ? "Fechar formulário" : "Nova categoria"}</span>
        </Button>
      </div>

      <section className="sc-metrics-grid" aria-label="Resumo de categorias">
        <article className="sc-card sc-metric-card">
          <div className="sc-metric-top">
            <div className="sc-metric-label">Total de categorias</div>
            <div className="sc-metric-icon sc-tone-blue">
              <Tag aria-hidden="true" size={15} />
            </div>
          </div>
          <div className="sc-metric-value">{categories.length}</div>
          <div className="sc-metric-note">Grupos do catálogo</div>
        </article>
        <article className="sc-card sc-metric-card">
          <div className="sc-metric-top">
            <div className="sc-metric-label">Categorias ativas</div>
            <div className="sc-metric-icon sc-tone-green">
              <CheckCircle2 aria-hidden="true" size={15} />
            </div>
          </div>
          <div className="sc-metric-value">{activeCount}</div>
          <div className="sc-metric-note">Disponíveis para novos produtos</div>
        </article>
      </section>

      {showForm && (
        <section className="sc-card sc-panel">
          <div className="sc-panel-header">
            <div>
              <h2 className="sc-panel-title">
                {editing ? `Editar categoria: ${editing.name}` : "Nova categoria"}
              </h2>
              <p className="sc-panel-description">
                Ex.: Smartphones, Portáteis, Áudio, Acessórios de Carregamento.
              </p>
            </div>
          </div>
          <form className="mt-4 grid gap-4 sm:grid-cols-2" onSubmit={handleSubmit}>
            <div className="space-y-1.5">
              <Label htmlFor="cat-name">Nome da categoria</Label>
              <Input
                id="cat-name"
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex.: Smartphones"
                required
                value={name}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cat-status">Estado</Label>
              <select
                className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
                id="cat-status"
                onChange={(e) => setIsActive(e.target.value === "active")}
                value={isActive ? "active" : "inactive"}
              >
                <option value="active">Ativa</option>
                <option value="inactive">Inativa</option>
              </select>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="cat-description">Descrição (opcional)</Label>
              <Input
                id="cat-description"
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Breve descrição dos equipamentos ou acessórios desta categoria"
                value={description}
              />
            </div>
            <div className="flex justify-end gap-2 sm:col-span-2">
              <Button onClick={resetForm} type="button" variant="outline">
                Cancelar
              </Button>
              <Button disabled={saveMutation.isPending} type="submit">
                {saveMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>{editing ? "Guardar alterações" : "Criar categoria"}</span>
              </Button>
            </div>
          </form>
        </section>
      )}

      <section className="sc-card sc-panel">
        <div className="sc-panel-header">
          <div>
            <h2 className="sc-panel-title">Lista de categorias</h2>
            <p className="sc-panel-description">
              Categorias inativas mantêm o histórico dos produtos associados.
            </p>
          </div>
        </div>

        {categoriesQuery.isLoading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>A carregar categorias...</span>
          </div>
        ) : categoriesQuery.isError ? (
          <div className="py-8 text-center text-sm text-destructive">
            {categoriesQuery.error instanceof Error
              ? categoriesQuery.error.message
              : "Não foi possível carregar as categorias."}
          </div>
        ) : categories.length === 0 ? (
          <div className="py-10 text-center">
            <p className="text-sm font-medium text-foreground">Ainda sem categorias registadas</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Crie a primeira categoria para organizar os produtos e acessórios da loja.
            </p>
          </div>
        ) : (
          <div className="mt-4 divide-y divide-border">
            {categories.map((category) => (
              <div
                className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                key={category.id}
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-foreground">{category.name}</span>
                    <Badge variant={category.isActive ? "outline" : "destructive"}>
                      {category.isActive ? "Ativa" : "Inativa"}
                    </Badge>
                    <Badge variant="secondary">
                      {category.productCount}{" "}
                      {category.productCount === 1 ? "produto" : "produtos"}
                    </Badge>
                  </div>
                  {category.description && (
                    <p className="text-xs text-muted-foreground">{category.description}</p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    onClick={() => startEdit(category)}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    <span>Editar</span>
                  </Button>
                  <Button
                    disabled={saveMutation.isPending}
                    onClick={() =>
                      upsertCategoryFn({
                        data: {
                          id: category.id,
                          name: category.name,
                          description: category.description,
                          isActive: !category.isActive,
                        },
                      })
                        .then(async () => {
                          toast.success(
                            category.isActive ? "Categoria desativada." : "Categoria reativada.",
                          );
                          await invalidateCatalog();
                        })
                        .catch((err) => {
                          toast.error(
                            err instanceof Error ? err.message : "Erro ao alterar estado.",
                          );
                        })
                    }
                    size="sm"
                    type="button"
                    variant="ghost"
                  >
                    {category.isActive ? (
                      <>
                        <XCircle className="h-3.5 w-3.5" />
                        <span>Desativar</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>Ativar</span>
                      </>
                    )}
                  </Button>
                  {role === "admin" && category.productCount === 0 && (
                    <Button
                      disabled={deleteMutation.isPending}
                      onClick={() => deleteMutation.mutate(category.id)}
                      size="sm"
                      type="button"
                      variant="ghost"
                    >
                      <Trash2 className="h-3.5 w-3.5 text-destructive" />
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
