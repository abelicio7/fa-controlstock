# StockControl

Aplicação de gestão de inventário, consignações com revendedores, entregas, vendas, devoluções, finanças e auditoria operacional (Moçambique · `MZN`).

## Stack

- React 19 + TypeScript
- TanStack Start + TanStack Router + TanStack Query
- Tailwind CSS v4 + Radix UI + Recharts
- Supabase (PostgreSQL, Auth, RLS e Storage privado)
- Nitro + Vite (deploy na Vercel)

## Módulos implementados

- **Autenticação & Equipa:** Login por email/palavra-passe e link por email, recuperação de senha, rotas protegidas e controlo de acesso por função (`admin` e `operator`).
- **Catálogo & Inventário:** Categorias, produtos, variantes/SKUs com preço de custo e liquidação, rastreio individual por IMEI / Nº de série (`product_units`) ou por quantidade, leitura automática de etiquetas por foto (`GEMINI_API_KEY`) e scanner de código de barras pela câmara, e histórico de movimentos.
- **Revendedores & Consignação:** Registo interno de revendedores (sem login), limites de consignação, guias de entrega (`ENT-...`) com anexos privados no Storage, impressão de guia e envio rápido via WhatsApp.
- **Vendas, Devoluções & Finanças:** Vendas em consignação e diretas na loja (`VND-...`), recebimentos (`PAG-...` — Numerário, M-Pesa, e-Mola, Transferência, POS), fila de devoluções/inspecção (`DEV-...`), conta corrente e extrato imprimível por revendedor.
- **Relatórios, Auditoria & Notificações:** Relatórios por período com exportação CSV, histórico de actividade automático por triggers, alertas operacionais automáticos, notificações em tempo real via Telegram (`TELEGRAM_BOT_TOKEN` com envio de fotos) e definições gerais.

## Base de dados (Migrações SQL)

Execute as migrações em `supabase/migrations/` por ordem no **SQL Editor** do Supabase (ou via Supabase CLI):

1. `202612170001_phase2_catalog_and_inventory.sql`
2. `202612170002_phase3_resellers_deliveries_consignment.sql`
3. `202612170003_phase4_sales_payments_returns.sql`
4. `202612170004_phase5_reports_audit_notifications.sql`
5. `202612170005_phase6_indexes_and_optimization.sql`
6. `202612170006_phase7_operator_portal_photos_realtime.sql`
7. `202612170007_multi_photo_support.sql`
8. `202612170008_payment_proof_photos.sql`
9. `202612170009_product_level_low_stock_alert.sql`
10. `202612170010_daily_email_reports.sql`

## Configuração local

1. Instale as dependências:

```sh
npm install
```

2. Copie o ficheiro de exemplo e preencha as credenciais do seu projeto Supabase:

```sh
cp .env.example .env
```

3. Inicie o servidor de desenvolvimento:

```sh
npm run dev
```

## Scripts disponíveis

- `npm run dev` — servidor de desenvolvimento
- `npm run build` — build de produção
- `npm run preview` — pré-visualização da build
- `npm run test` — executar testes com Vitest
- `npm run lint` — verificar lint com ESLint
- `npm run format` — formatar código com Prettier

## Deploy na Vercel

O projeto está configurado com [vercel.json](./vercel.json) (`"framework": "tanstack-start"`) e `nitro()` no [vite.config.ts](./vite.config.ts). Configure nas **Environment Variables** da Vercel as variáveis definidas em [`.env.example`](./.env.example).
