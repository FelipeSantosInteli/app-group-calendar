# Calendário de Grupo

Aplicação web para grupos compartilharem um calendário: criar, visualizar, editar e apagar eventos, com atualização em tempo real e isolamento entre grupos.

- **Frontend:** HTML, um único CSS (`public/css/styles.css`, estilo *Liquid Glass*) e scripts JS separados por responsabilidade, sem framework e sem build.
- **Backend:** funções serverless da Vercel em `/api` (Node, ES modules).
- **Banco:** Supabase (Auth, Postgres com Row Level Security e Realtime).

---

## Estrutura

```
api/                      Funções serverless (uma por rota)
  _lib/                   Utilitários (HTTP, cliente Supabase, validação, auth)
  auth/[action].js        signup | login | logout | refresh | me
  groups/                 grupos, entrar por código, membros, convite
  events/                 listar/criar, detalhe/editar/apagar, restaurar
public/                   Site estático
  index.html, login.html
  css/styles.css          ÚNICO arquivo de estilos
  js/                     Scripts do frontend (um por responsabilidade)
  js/shared/validation.js Regras de validação usadas no front E no back
supabase/schema.sql       Tabelas, funções, RLS e Realtime
scripts/dev-server.js     Servidor local que imita a Vercel
scripts/test-*.js         Testes (validação e RLS)
```

## 1. Configurar o Supabase

1. Crie um projeto em [supabase.com](https://supabase.com).
2. Abra **SQL Editor → New query**, cole todo o conteúdo de [`supabase/schema.sql`](supabase/schema.sql) e execute. O script é idempotente e pode ser rodado de novo.
3. Em **Authentication → Sign In / Providers → Email**:
   - Mantenha **Email** habilitado.
   - **Confirm email:** desative para testar rapidamente. Se ativar, o usuário precisa clicar no link do e-mail antes do primeiro login. O SMTP padrão do Supabase tem limite baixo de envios; em produção configure um SMTP próprio.
4. Em **Authentication → URL Configuration**, defina a **Site URL** com a URL da Vercel (ex.: `https://seu-app.vercel.app`) e adicione `http://localhost:3000/**` em *Redirect URLs*.
5. Em **Project Settings → API**, copie a *Project URL*, a chave *anon public* e (só para o teste de RLS) a *service_role*.

> O Realtime da tabela `events` é habilitado pelo próprio `schema.sql`. Confira em **Database → Publications → supabase_realtime**.

## 2. Rodar localmente

Requer Node 22 ou superior.

```bash
npm install
cp .env.example .env      # preencha SUPABASE_URL e SUPABASE_ANON_KEY
npm run dev               # http://localhost:3000
```

O `scripts/dev-server.js` serve `public/` e executa as funções de `api/` exatamente como a Vercel faria (inclusive rotas dinâmicas como `[id]`). Se preferir, `vercel dev` também funciona.

## 3. Testes

```bash
npm test             # regras de validação (não precisa de Supabase)
npm run test:rls     # isolamento entre grupos (US-14); precisa do .env completo
```

O `test:rls` cria dois usuários temporários em grupos diferentes e confirma que o usuário B **não** consegue ler, criar, editar, apagar nem restaurar eventos do grupo A. A verificação é feita direto no banco (RLS) e também pela API, se `npm run dev` estiver rodando em outro terminal. Por fim, testa a entrada com convite válido e inválido e apaga tudo o que criou. A `SUPABASE_SERVICE_ROLE_KEY` é usada **somente** por esse script.

## 4. Deploy na Vercel

1. Suba o projeto para um repositório Git e importe-o na Vercel (ou rode `npx vercel`).
2. *Framework preset:* **Other**. Não há build command; o `vercel.json` já define `public/` como saída.
3. Em **Settings → Environment Variables**, adicione:
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`

   **Não** configure a `service_role` na Vercel.
4. Faça o deploy e atualize a *Site URL* no Supabase com a URL gerada.

O projeto usa 9 funções serverless, dentro do limite de 12 do plano Hobby.

---

## API

Todas as rotas (exceto `config`, `auth/login`, `auth/signup` e `auth/refresh`) exigem `Authorization: Bearer <access_token>`. Cada requisição usa um cliente Supabase com o JWT do usuário, então **o RLS do banco é sempre aplicado**. Erros retornam `{ "error": "mensagem", "fields"?: { campo: "mensagem" } }`.

| Método | Rota | Descrição | US |
|---|---|---|---|
| GET | `/api/config` | URL e chave pública do Supabase (para o Realtime) | 09 |
| POST | `/api/auth/signup` | `{ name, email, password }` | 01 |
| POST | `/api/auth/login` | `{ email, password }` → sessão | 01 |
| POST | `/api/auth/refresh` | `{ refresh_token }` → nova sessão | 01 |
| POST | `/api/auth/logout` | encerra a sessão | 01 |
| GET | `/api/auth/me` | usuário atual | 01 |
| GET | `/api/groups` | grupos do usuário | 02 |
| POST | `/api/groups` | `{ name }` cria grupo (criador = admin) | 02 |
| POST | `/api/groups/join` | `{ code }` (código ou link) entra no grupo; 404 se inválido | 02 |
| GET | `/api/groups/:id/members` | membros, papel e nº de eventos criados | 03 |
| GET / POST | `/api/groups/:id/invite` | código atual / gera novo código | 02 |
| GET | `/api/events?group_id&from&to` | eventos do período (visão mensal) | 06 |
| GET | `/api/events?group_id&from&upcoming=1` | próximos eventos ordenados | 07 |
| POST | `/api/events` | cria evento (validação US-05) | 04, 05 |
| GET | `/api/events/:id` | detalhes | 08 |
| PATCH | `/api/events/:id` | edita (mesmas validações) | 10 |
| DELETE | `/api/events/:id` | exclusão lógica (`deleted_at`) | 12 |
| POST | `/api/events/:id/restore` | desfaz a exclusão | 13 |

## Como cada user story foi atendida

| US | Implementação |
|---|---|
| 01 Cadastro e login | `login.html` + `/api/auth/*`. `guard.js` redireciona quem não tem sessão. O token é renovado automaticamente (`api.js`). |
| 02 Entrar em grupo | Link `/?convite=CÓDIGO` ou código colado. RPC `join_group_by_code` (código inválido → mensagem). "Gerar novo link" invalida o anterior. |
| 03 Membros | Tela Membros com nome, papel e eventos criados. "Criado por" na lista, no detalhe e no tooltip do calendário. |
| 04/05 Criar e validar | Formulário com obrigatórios marcados. `shared/validation.js` valida no navegador e de novo na API, e há CHECKs no banco. |
| 06 Mês | Grade mensal, navegação ‹ › e "Hoje", "+N" quando há mais de 3 eventos no dia. |
| 07 Lista | Próximos eventos a partir de hoje, por data e hora, com local. |
| 08 Detalhes | Título, data, horário, local, descrição, criador e quem editou. Botões Editar e Apagar. |
| 09 Tempo real | `realtime.js` assina `postgres_changes` do grupo. A tela e o detalhe aberto se atualizam sozinhos. |
| 10 Editar | Formulário pré-preenchido. `updated_by` e `updated_at` registrados por trigger. |
| 11 Cancelar | Cancelar, Esc e clique fora pedem confirmação se houver alterações. |
| 12/13 Apagar e desfazer | Confirmação, exclusão lógica e toast "Desfazer" por 6 s. |
| 14 Isolamento | RLS em todas as tabelas + `npm run test:rls`. |
| 15 Responsivo | Abaixo de 768 px: lista por padrão, tab bar inferior, botão flutuante, modais em *bottom sheet* e alvos de toque ≥ 44 px. |

### Decisões

- **Permissões:** qualquer membro do grupo pode editar e apagar qualquer evento do grupo. O papel *Admin* (criador do grupo) é só informativo, já que permissões por papel estão fora do escopo.
- **Exclusão lógica:** eventos apagados ficam com `deleted_at` preenchido, o que permite o "Desfazer". Não existe policy de `DELETE` físico.
- **Visual:** o layout segue as telas do Figma; a estilização usa materiais translúcidos no estilo *Liquid Glass*, com suporte a modo escuro, `prefers-reduced-motion` e `prefers-reduced-transparency`.
