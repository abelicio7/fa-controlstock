import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Navigate } from "@tanstack/react-router";
import {
  Activity,
  ArrowRight,
  BarChart3,
  Bell,
  Boxes,
  ChevronRight,
  CircleHelp,
  Clock3,
  History,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  Package,
  RotateCcw,
  Settings,
  ShoppingCart,
  Tag,
  Truck,
  Users,
  WalletCards,
  X,
  type LucideIcon,
} from "lucide-react";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ActivityLogSection } from "@/components/ActivityLogSection";
import { CategoriesSection } from "@/components/CategoriesSection";
import { DeliveriesSection } from "@/components/DeliveriesSection";
import { FinanceSection } from "@/components/FinanceSection";
import { InventorySection } from "@/components/InventorySection";
import { NotificationsSection } from "@/components/NotificationsSection";
import { ProductsSection } from "@/components/ProductsSection";
import { ReportsSection } from "@/components/ReportsSection";
import { ResellersSection } from "@/components/ResellersSection";
import { ReturnsSection } from "@/components/ReturnsSection";
import { SalesSection } from "@/components/SalesSection";
import { SettingsSection } from "@/components/SettingsSection";
import { TeamManagementSection } from "@/components/TeamManagementSection";
import { ROLE_LABELS } from "@/lib/auth";
import { useAuth } from "@/lib/auth-context";
import { formatMzn, MOVEMENT_TYPE_LABELS } from "@/lib/catalog";
import { getDashboardSummaryFn } from "@/server/inventory.functions";
import { listOperationalAlertsFn } from "@/server/operations.functions";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "StockControl | Visão geral" },
      {
        name: "description",
        content: "Resumo do inventário, consignações, vendas e finanças do StockControl.",
      },
      { property: "og:title", content: "StockControl | Visão geral" },
      {
        property: "og:description",
        content: "Resumo do inventário, consignações, vendas e finanças do StockControl.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

type DashboardSection =
  | "dashboard"
  | "products"
  | "categories"
  | "inventory"
  | "resellers"
  | "deliveries"
  | "sales"
  | "returns"
  | "finance"
  | "reports"
  | "employees"
  | "activity"
  | "notifications"
  | "settings";

type NavigationItem = {
  id: DashboardSection;
  label: string;
  icon: LucideIcon;
};

const navigationGroups: { label: string; items: NavigationItem[] }[] = [
  { label: "PRINCIPAL", items: [{ id: "dashboard", label: "Dashboard", icon: LayoutDashboard }] },
  {
    label: "INVENTÁRIO",
    items: [
      { id: "products", label: "Produtos", icon: Package },
      { id: "categories", label: "Categorias", icon: Tag },
      { id: "inventory", label: "Inventário", icon: Boxes },
    ],
  },
  {
    label: "OPERAÇÕES",
    items: [
      { id: "resellers", label: "Revendedores", icon: Users },
      { id: "deliveries", label: "Entregas", icon: Truck },
      { id: "sales", label: "Vendas", icon: ShoppingCart },
      { id: "returns", label: "Devoluções", icon: RotateCcw },
    ],
  },
  { label: "FINANCEIRO", items: [{ id: "finance", label: "Finanças", icon: WalletCards }] },
  {
    label: "GESTÃO",
    items: [
      { id: "reports", label: "Relatórios", icon: BarChart3 },
      { id: "employees", label: "Equipa", icon: Users },
      { id: "activity", label: "Histórico de actividade", icon: History },
      { id: "notifications", label: "Notificações", icon: Bell },
      { id: "settings", label: "Definições", icon: Settings },
    ],
  },
];

const pageContent: Record<
  DashboardSection,
  {
    title: string;
    description: string;
    emptyTitle: string;
    emptyDescription: string;
    icon: LucideIcon;
  }
> = {
  dashboard: {
    title: "Visão geral",
    description: "Acompanhe produtos, consignações e valores a receber.",
    emptyTitle: "Sem dados carregados",
    emptyDescription: "Os indicadores serão apresentados quando os registos do negócio estiverem ligados ao StockControl.",
    icon: LayoutDashboard,
  },
  products: {
    title: "Produtos",
    description: "Catálogo de equipamentos, variantes e preços de liquidação da loja.",
    emptyTitle: "O catálogo está pronto para começar",
    emptyDescription: "Os produtos registados serão apresentados aqui, com as respectivas variantes e valores acordados.",
    icon: Package,
  },
  categories: {
    title: "Categorias",
    description: "Organize o catálogo por tipo de equipamento e acessório.",
    emptyTitle: "Ainda sem categorias carregadas",
    emptyDescription: "As categorias do catálogo aparecerão aqui quando os respectivos registos estiverem ligados.",
    icon: Tag,
  },
  inventory: {
    title: "Inventário",
    description: "Consulte a posição das unidades e o histórico de movimentações.",
    emptyTitle: "Sem movimentos de inventário carregados",
    emptyDescription: "As quantidades disponíveis, em consignação e em inspecção serão apresentadas com base nos movimentos registados.",
    icon: Boxes,
  },
  resellers: {
    title: "Revendedores",
    description: "Acompanhe os parceiros e os respectivos saldos de consignação.",
    emptyTitle: "Ainda sem revendedores carregados",
    emptyDescription: "Os revendedores e os seus registos de consignação aparecerão nesta área.",
    icon: Users,
  },
  deliveries: {
    title: "Entregas",
    description: "Registe e acompanhe equipamentos entregues em consignação.",
    emptyTitle: "Sem entregas carregadas",
    emptyDescription: "As entregas ficarão visíveis aqui. Uma entrega mantém os produtos sob responsabilidade da loja até à venda ou devolução aceite.",
    icon: Truck,
  },
  sales: {
    title: "Vendas",
    description: "Consulte vendas, preços finais e valores de liquidação da loja.",
    emptyTitle: "Sem vendas carregadas",
    emptyDescription: "As vendas registadas serão apresentadas aqui, separando o preço final da liquidação devida à loja.",
    icon: ShoppingCart,
  },
  returns: {
    title: "Devoluções",
    description: "Acompanhe devoluções e unidades que aguardam inspecção.",
    emptyTitle: "Sem devoluções carregadas",
    emptyDescription: "As devoluções aparecerão aqui com o respectivo estado de avaliação e destino do produto.",
    icon: RotateCcw,
  },
  finance: {
    title: "Finanças",
    description: "Consulte recebimentos e saldos pendentes dos revendedores.",
    emptyTitle: "Sem movimentos financeiros carregados",
    emptyDescription: "Os pagamentos e valores pendentes serão apresentados com base nos registos financeiros do negócio.",
    icon: WalletCards,
  },
  reports: {
    title: "Relatórios",
    description: "Analise o desempenho do inventário, das vendas e dos recebimentos.",
    emptyTitle: "Relatórios ainda sem dados",
    emptyDescription: "Os relatórios serão formados a partir dos movimentos e transacções registados no StockControl.",
    icon: BarChart3,
  },
  employees: {
    title: "Equipa",
    description: "Gestão de acessos e responsabilidades da equipa da loja.",
    emptyTitle: "Sem membros da equipa carregados",
    emptyDescription: "Os membros e os seus níveis de acesso serão apresentados aqui quando a gestão de utilizadores estiver ligada.",
    icon: Users,
  },
  activity: {
    title: "Histórico de actividade",
    description: "Registo rastreável das operações realizadas no sistema.",
    emptyTitle: "Sem actividade carregada",
    emptyDescription: "As operações registadas aparecerão aqui com responsável, data, estado e detalhes.",
    icon: History,
  },
  notifications: {
    title: "Notificações",
    description: "Avisos importantes sobre inventário, vendas e saldos.",
    emptyTitle: "Sem notificações carregadas",
    emptyDescription: "Os avisos relevantes do negócio serão apresentados nesta área.",
    icon: Bell,
  },
  settings: {
    title: "Definições",
    description: "Preferências gerais da operação e do sistema.",
    emptyTitle: "Definições por configurar",
    emptyDescription: "As preferências disponíveis serão apresentadas aqui quando as definições do sistema estiverem ligadas.",
    icon: Settings,
  },
};

const metrics: { label: string; value: string; note: string; icon: LucideIcon; tone: string }[] = [
  { label: "Produtos registados", value: "0", note: "Sem dados carregados", icon: Package, tone: "blue" },
  { label: "Unidades disponíveis", value: "0", note: "Sem dados carregados", icon: Boxes, tone: "green" },
  { label: "Com revendedores", value: "0", note: "Sem dados carregados", icon: Truck, tone: "amber" },
  { label: "Unidades vendidas", value: "0", note: "Sem dados carregados", icon: ShoppingCart, tone: "slate" },
  { label: "Aguardam inspecção", value: "0", note: "Sem dados carregados", icon: CircleHelp, tone: "amber" },
  { label: "Unidades danificadas", value: "0", note: "Sem dados carregados", icon: Activity, tone: "red" },
  { label: "Total recebido", value: "0 MT", note: "Sem dados carregados", icon: WalletCards, tone: "green" },
  { label: "Saldo a receber", value: "0 MT", note: "Sem dados carregados", icon: Bell, tone: "blue" },
];

function Index() {
  const { status, profile, role, isPasswordRecovery, signOut } = useAuth();
  const [activeSection, setActiveSection] = useState<DashboardSection>("dashboard");
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [preselectedResellerId, setPreselectedResellerId] = useState<string | null>(null);

  const alertsQuery = useQuery({
    queryKey: ["operational-alerts"],
    queryFn: () => listOperationalAlertsFn(),
    enabled: status === "authenticated",
    staleTime: 60_000,
  });

  const unreadAlertCount = alertsQuery.data?.unreadCount ?? 0;

  if (isPasswordRecovery) {
    return <Navigate to="/reset-password" replace />;
  }

  if (status === "loading") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-4">
        <div className="flex flex-col items-center gap-3 text-center">
          <Loader2 className="h-6 w-6 animate-spin text-brand" />
          <p className="text-sm text-muted-foreground">A validar sessão...</p>
        </div>
      </div>
    );
  }

  if (status !== "authenticated") {
    return <Navigate to="/login" replace />;
  }

  const effectiveSection: DashboardSection =
    activeSection === "employees" && role !== "admin" ? "dashboard" : activeSection;
  const page = pageContent[effectiveSection];

  const visibleNavigationGroups = navigationGroups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => item.id !== "employees" || role === "admin"),
    }))
    .filter((group) => group.items.length > 0);

  const navigateTo = (section: DashboardSection) => {
    setActiveSection(section);
    setIsMenuOpen(false);
  };

  return (
    <div className="sc-shell">
      {isMenuOpen && (
        <button
          aria-label="Fechar menu de navegação"
          className="sc-mobile-backdrop"
          onClick={() => setIsMenuOpen(false)}
          type="button"
        />
      )}
      <aside className={`sc-sidebar${isMenuOpen ? " sc-sidebar-open" : ""}`} aria-label="Navegação principal">
        <div className="sc-brand">
          <div className="sc-brand-name">Stock<span>Control</span></div>
          <div className="sc-brand-caption">Gestão de inventário</div>
        </div>

        <nav className="sc-nav" id="primary-navigation">
          {visibleNavigationGroups.map((group) => (
            <div className="sc-nav-group" key={group.label}>
              <div className="sc-nav-label">{group.label}</div>
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    aria-current={effectiveSection === item.id ? "page" : undefined}
                    className="sc-nav-item"
                    key={item.id}
                    onClick={() => navigateTo(item.id)}
                    type="button"
                  >
                    <Icon aria-hidden="true" size={16} strokeWidth={1.8} />
                    <span className="flex-1 truncate">{item.label}</span>
                    {item.id === "notifications" && unreadAlertCount > 0 && (
                      <span className="rounded-full bg-destructive px-1.5 py-0.5 text-[10px] font-bold leading-none text-destructive-foreground">
                        {unreadAlertCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="sc-sidebar-footer space-y-2.5">
          <div>
            <div className="sc-sidebar-footer-title truncate">
              {profile?.fullName || profile?.email || "Utilizador"}
            </div>
            <div className="sc-sidebar-footer-copy">
              {role ? ROLE_LABELS[role] : "Equipa"} · {profile?.email}
            </div>
          </div>
          <button
            className="flex w-full items-center justify-center gap-1.5 rounded-md border border-sidebar-border bg-sidebar-accent/70 px-2.5 py-1.5 text-[11px] font-medium text-sidebar-foreground transition-colors hover:bg-sidebar-accent"
            onClick={() => void signOut()}
            type="button"
          >
            <LogOut aria-hidden="true" size={13} />
            <span>Terminar sessão</span>
          </button>
        </div>
      </aside>

      <div className="sc-main">
        <header className="sc-topbar">
          <div className="sc-topbar-leading">
            <button
              aria-controls="primary-navigation"
              aria-expanded={isMenuOpen}
              aria-label={isMenuOpen ? "Fechar navegação" : "Abrir navegação"}
              className="sc-mobile-menu"
              onClick={() => setIsMenuOpen((open) => !open)}
              type="button"
            >
              {isMenuOpen ? <X aria-hidden="true" size={17} /> : <Menu aria-hidden="true" size={17} />}
            </button>
            <div className="sc-breadcrumb" aria-label="Localização">
              <span>Painel</span>
              <ChevronRight aria-hidden="true" size={13} />
              <span className="sc-breadcrumb-current">{page.title}</span>
            </div>
          </div>
          <div className="sc-currency" aria-label="Moeda base: Metical moçambicano">
            <span className="sc-currency-label">MOEDA BASE</span>
            <strong>MT · MZN</strong>
          </div>
        </header>

        <main className="sc-content" aria-live="polite">
          {effectiveSection === "dashboard" ? (
            <DashboardHome onNavigate={navigateTo} />
          ) : effectiveSection === "categories" ? (
            <CategoriesSection />
          ) : effectiveSection === "products" ? (
            <ProductsSection onOpenInventory={() => navigateTo("inventory")} />
          ) : effectiveSection === "inventory" ? (
            <InventorySection />
          ) : effectiveSection === "resellers" ? (
            <ResellersSection
              onOpenDeliveries={(resellerId) => {
                if (resellerId) setPreselectedResellerId(resellerId);
                navigateTo("deliveries");
              }}
            />
          ) : effectiveSection === "deliveries" ? (
            <DeliveriesSection
              onClearPreselectedReseller={() => setPreselectedResellerId(null)}
              preselectedResellerId={preselectedResellerId}
            />
          ) : effectiveSection === "sales" ? (
            <SalesSection />
          ) : effectiveSection === "returns" ? (
            <ReturnsSection />
          ) : effectiveSection === "finance" ? (
            <FinanceSection />
          ) : effectiveSection === "reports" ? (
            <ReportsSection />
          ) : effectiveSection === "activity" ? (
            <ActivityLogSection />
          ) : effectiveSection === "notifications" ? (
            <NotificationsSection onNavigateSection={(section) => navigateTo(section)} />
          ) : effectiveSection === "settings" ? (
            <SettingsSection />
          ) : effectiveSection === "employees" ? (
            <TeamManagementSection />
          ) : (
            <SectionEmpty section={effectiveSection} onNavigate={navigateTo} />
          )}
        </main>
      </div>
    </div>
  );
}

function DashboardHome({ onNavigate }: { onNavigate: (section: DashboardSection) => void }) {
  const summaryQuery = useQuery({
    queryKey: ["dashboard-summary"],
    queryFn: () => getDashboardSummaryFn(),
  });

  const summary = summaryQuery.data;
  const liveMetrics: { label: string; value: string; note: string; icon: LucideIcon; tone: string }[] = summary
    ? [
        {
          label: "Produtos registados",
          value: String(summary.registeredProducts),
          note: `${summary.activeVariants} variantes ativas`,
          icon: Package,
          tone: "blue",
        },
        {
          label: "Unidades disponíveis",
          value: String(summary.unitsAvailable),
          note: `Valor liquidação: ${formatMzn(summary.inventoryValueMzn)}`,
          icon: Boxes,
          tone: "green",
        },
        {
          label: "Com revendedores",
          value: String(summary.unitsWithResellers),
          note: summary.unitsWithResellers === 0 ? "Sem entregas ativas" : "Em consignação",
          icon: Truck,
          tone: "amber",
        },
        {
          label: "Unidades vendidas",
          value: String(summary.unitsSold),
          note: `Liquidação: ${formatMzn(summary.totalLiquidationDueMzn)}`,
          icon: ShoppingCart,
          tone: "slate",
        },
        {
          label: "Aguardam inspecção",
          value: String(summary.unitsPendingInspection),
          note: "Em avaliação na loja",
          icon: CircleHelp,
          tone: "amber",
        },
        {
          label: "Danificadas / perdidas",
          value: String(summary.unitsDamagedOrLost),
          note: "Baixas registadas",
          icon: Activity,
          tone: "red",
        },
        {
          label: "Total recebido",
          value: formatMzn(summary.totalReceivedMzn),
          note: "Pagamentos confirmados",
          icon: WalletCards,
          tone: "green",
        },
        {
          label: "Saldo a receber",
          value: formatMzn(summary.balanceReceivableMzn),
          note: summary.balanceReceivableMzn > 0 ? "Em cobrança" : "Sem saldo pendente",
          icon: Bell,
          tone: "blue",
        },
      ]
    : metrics;

  const liveInventoryStatuses = [
    {
      label: "Disponível",
      tone: "blue",
      count: summary ? String(summary.unitsAvailable) : "—",
    },
    {
      label: "Com revendedores",
      tone: "amber",
      count: summary ? String(summary.unitsWithResellers) : "—",
    },
    {
      label: "A aguardar inspecção",
      tone: "slate",
      count: summary ? String(summary.unitsPendingInspection) : "—",
    },
    {
      label: "Danificado ou perdido",
      tone: "red",
      count: summary ? String(summary.unitsDamagedOrLost) : "—",
    },
  ];

  const recentMovements = summary?.recentMovements ?? [];

  return (
    <>
      <div className="sc-page-heading">
        <div>
          <div className="sc-eyebrow">RESUMO DO NEGÓCIO</div>
          <h1 className="sc-page-title">Visão geral</h1>
          <p className="sc-page-description">Acompanhe produtos, consignações e valores a receber.</p>
        </div>
        <div className="sc-section-caption">
          <Activity aria-hidden="true" size={14} />
          <span>Painel administrativo</span>
        </div>
      </div>

      <section aria-label="Indicadores principais" className="sc-metrics-grid">
        {liveMetrics.map((metric) => {
          const Icon = metric.icon;
          return (
            <article className="sc-card sc-metric-card" key={metric.label}>
              <div className="sc-metric-top">
                <div className="sc-metric-label">{metric.label}</div>
                <div className={`sc-metric-icon sc-tone-${metric.tone}`}>
                  <Icon aria-hidden="true" size={15} strokeWidth={1.8} />
                </div>
              </div>
              <div className="sc-metric-value">{metric.value}</div>
              <div className="sc-metric-note">{metric.note}</div>
            </article>
          );
        })}
      </section>

      <div className="sc-panels-grid">
        <section className="sc-card sc-panel" aria-labelledby="sales-movement-title">
          <div className="sc-panel-header">
            <div>
              <h2 className="sc-panel-title" id="sales-movement-title">Movimento de vendas</h2>
              <p className="sc-panel-description">Liquidação apurada vs. recebimentos em MT</p>
            </div>
            <BarChart3 aria-hidden="true" className="text-muted-foreground" size={17} />
          </div>
          {!summary || summary.salesMovement.length === 0 ? (
            <div className="sc-chart-empty">
              <div className="sc-empty-icon"><BarChart3 aria-hidden="true" size={20} /></div>
              <h3 className="sc-empty-title">Sem vendas para analisar</h3>
              <p className="sc-empty-copy">O movimento aparecerá aqui quando os registos de vendas e recebimentos estiverem disponíveis.</p>
            </div>
          ) : (
            <div className="mt-4 h-52 w-full">
              <ResponsiveContainer height="100%" width="100%">
                <BarChart data={summary.salesMovement}>
                  <XAxis dataKey="label" fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis fontSize={11} tickLine={false} axisLine={false} width={52} />
                  <Tooltip
                    formatter={(value, name) => [
                      formatMzn(Number(value ?? 0)),
                      name === "salesMzn" ? "Vendas (Liquidação)" : "Recebido",
                    ]}
                  />
                  <Bar dataKey="salesMzn" fill="var(--chart-1)" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="receivedMzn" fill="var(--chart-2)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="sc-card sc-panel" aria-labelledby="inventory-status-title">
          <div className="sc-panel-header">
            <div>
              <h2 className="sc-panel-title" id="inventory-status-title">Estado do inventário</h2>
              <p className="sc-panel-description">Unidades por estado de custódia</p>
            </div>
            <Boxes aria-hidden="true" className="text-muted-foreground" size={17} />
          </div>
          <div className="sc-status-list">
            {liveInventoryStatuses.map((status) => (
              <div className="sc-status-row" key={status.label}>
                <div className="sc-status-label">
                  <span className={`sc-status-dot sc-tone-${status.tone}`} aria-hidden="true" />
                  <span>{status.label}</span>
                </div>
                <span className="sc-status-count">{status.count}</span>
              </div>
            ))}
          </div>
        </section>
      </div>

      <div className="sc-lower-grid">
        <section className="sc-card sc-panel" aria-labelledby="recent-activity-title">
          <div className="sc-panel-header">
            <div>
              <h2 className="sc-panel-title" id="recent-activity-title">Actividade recente</h2>
              <p className="sc-panel-description">Movimentos de inventário mais recentes</p>
            </div>
            <Clock3 aria-hidden="true" className="text-muted-foreground" size={16} />
          </div>
          {recentMovements.length === 0 ? (
            <div className="sc-activity-empty">
              <div className="sc-empty-icon"><Clock3 aria-hidden="true" size={16} /></div>
              <div>
                <h3 className="sc-empty-title">Sem actividade carregada</h3>
                <p className="sc-empty-copy">Os movimentos de stock registados aparecerão aqui com os respectivos detalhes.</p>
              </div>
            </div>
          ) : (
            <div className="mt-3 divide-y divide-border">
              {recentMovements.slice(0, 5).map((mov) => (
                <div className="flex items-center justify-between gap-3 py-2 text-xs" key={mov.id}>
                  <div className="min-w-0">
                    <div className="truncate font-medium text-foreground">
                      {MOVEMENT_TYPE_LABELS[mov.movementType]} · {mov.productName} ({mov.variantSku})
                    </div>
                    <div className="truncate text-[11px] text-muted-foreground">
                      {mov.unitCode ? `${mov.unitCode} · ` : ""}
                      {mov.reason}
                    </div>
                  </div>
                  <span className="shrink-0 font-semibold text-foreground">×{mov.quantity}</span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="sc-card sc-panel" aria-labelledby="getting-started-title">
          <div className="sc-panel-header">
            <div>
              <h2 className="sc-panel-title" id="getting-started-title">Comece por aqui</h2>
              <p className="sc-panel-description">Prepare o catálogo e o inventário inicial</p>
            </div>
            <ArrowRight aria-hidden="true" className="text-muted-foreground" size={16} />
          </div>
          <div className="sc-activity-empty">
            <div className="sc-empty-icon"><Package aria-hidden="true" size={17} /></div>
            <div>
              <h3 className="sc-empty-title">Organize o catálogo e unidades</h3>
              <p className="sc-empty-copy">Crie categorias, adicione produtos/variantes e dê entrada às unidades com IMEI ou nº de série.</p>
            </div>
          </div>
        </section>
      </div>

      <section className="sc-setup-card" aria-label="Atalhos de configuração">
        <div className="sc-setup-heading">
          <div className="sc-empty-icon"><Boxes aria-hidden="true" size={17} /></div>
          <div>
            <h2 className="sc-empty-title">Atalhos da operação</h2>
            <p className="sc-empty-copy">Aceda rapidamente ao catálogo, revendedores e entregas em consignação.</p>
          </div>
        </div>
        <div className="sc-setup-links">
          <button className="sc-setup-link" onClick={() => onNavigate("products")} type="button">
            <span>Ver produtos</span><ChevronRight aria-hidden="true" size={14} />
          </button>
          <button className="sc-setup-link" onClick={() => onNavigate("resellers")} type="button">
            <span>Ver revendedores</span><ChevronRight aria-hidden="true" size={14} />
          </button>
          <button className="sc-setup-link" onClick={() => onNavigate("deliveries")} type="button">
            <span>Ver consignações</span><ChevronRight aria-hidden="true" size={14} />
          </button>
        </div>
      </section>
    </>
  );
}

function SectionEmpty({
  section,
  onNavigate,
}: {
  section: DashboardSection;
  onNavigate: (section: DashboardSection) => void;
}) {
  const content = pageContent[section];
  const Icon = content.icon;

  return (
    <>
      <div className="sc-page-heading">
        <div>
          <div className="sc-eyebrow">STOCKCONTROL</div>
          <h1 className="sc-page-title">{content.title}</h1>
          <p className="sc-page-description">{content.description}</p>
        </div>
        <div className="sc-section-caption"><CircleHelp aria-hidden="true" size={14} /><span>Área de gestão</span></div>
      </div>
      <section className="sc-card sc-empty-page" aria-labelledby="section-empty-title">
        <div className="sc-empty-icon"><Icon aria-hidden="true" size={23} strokeWidth={1.7} /></div>
        <h2 className="sc-empty-title" id="section-empty-title">{content.emptyTitle}</h2>
        <p className="sc-empty-copy">{content.emptyDescription}</p>
        <button className="sc-empty-back" onClick={() => onNavigate("dashboard")} type="button">
          <LayoutDashboard aria-hidden="true" size={14} />
          <span>Voltar à visão geral</span>
        </button>
      </section>
    </>
  );
}