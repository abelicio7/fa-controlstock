# StockControl

Aplicação de gestão de inventário, consignações, revendedores, entregas, vendas e finanças.

## Stack

- React 19 + TypeScript
- TanStack Start + TanStack Router + TanStack Query
- Tailwind CSS v4 + Radix UI
- Supabase (PostgreSQL, Auth e Storage)
- Nitro + Vite

## Configuração local

1. Instale as dependências (Node.js / npm ou Bun):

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

O projeto está configurado com [vercel.json](./vercel.json) (`"framework": "tanstack-start"`) e `nitro()` no [vite.config.ts](./vite.config.ts), que usa o runtime Node localmente e ativa automaticamente o preset da Vercel no deploy.

Configure nas **Environment Variables** do projeto na Vercel as mesmas variáveis definidas em `.env.example`.
