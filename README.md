# Twiggy Genie

Order food from any AI assistant over MCP, or from Twiggy's own agent, Genie.

A customer can say "order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I'm vegetarian" in Claude
Desktop, Cursor or Genie, and the order comes out right and safe: allergens, diet, budget and confirmation rules are
enforced by the server, not left to the model.

## How it fits together

| App | What it does |
| --- | --- |
| [`apps/api`](apps/api) | Commerce API (Express): accounts, restaurants, menus, carts, orders, the order-status simulator and every business rule |
| [`apps/mcp-server`](apps/mcp-server) | Twiggy MCP server (Express + official MCP SDK): the 8 ordering tools over stateless Streamable HTTP |
| [`apps/web`](apps/web) | Genie (Next.js): streaming chat with a tool-call trace and a live cart panel, built on the same MCP tools |

The MCP server holds no data and no rules: every tool call goes to the Commerce API with the caller's token, so the same
safety rules apply to Genie, Claude Desktop and any other MCP client. [ARCHITECTURE.md](ARCHITECTURE.md) has the diagrams,
the data model, the business rules and the trade-offs.

## Tech stack

TypeScript, Zod, Express 5, Next.js 16, Tailwind CSS 4, the official MCP TypeScript SDK (v2), Neon Postgres with Drizzle
ORM, LangGraph.js, Groq and OpenRouter models, Vitest, Biome and pnpm workspaces. Everything runs on free tiers.

## Getting started

Requirements: Node.js 24 and pnpm 9.

```sh
pnpm install
```

Each app reads its settings from a `.env` file in its own folder. Copy the app's `.env.example` to `.env` and adjust the
values:

| App | Variable | Purpose |
| --- | --- | --- |
| `apps/api` | `PORT` | Port for the local server (default `4000`) |
| `apps/api` | `DATABASE_URL` | Pooled Postgres connection string, used by the app and the seed |
| `apps/api` | `DATABASE_URL_UNPOOLED` | Direct Postgres connection string, used only for migrations |
| `apps/api` | `JWT_SECRET` | Signs sessions and bearer tokens; at least 32 random characters |
| `apps/mcp-server` | `PORT` | Port for the local server (default `4001`) |
| `apps/web` | `API_URL` | Where Genie forwards `/api/*`, e.g. `http://localhost:4000` |
| `apps/web` | `MCP_SERVER_URL` | Where Genie forwards `/mcp`, e.g. `http://localhost:4001` |

Create the tables and load the catalogue (120 restaurants and 3,000 dishes from `data/twiggy_genie_v1`) once:

```sh
pnpm --filter @twiggy/api db:migrate
pnpm --filter @twiggy/api db:seed
```

The seed validates every record, keeps the dataset's ids (`R001`, `D0001`) and removes the instructions injected into
eight restaurant descriptions. It can be run again safely.

Run all three apps:

```sh
pnpm dev
```

| Service | Local URL |
| --- | --- |
| Genie | http://localhost:3000 |
| Commerce API health check | http://localhost:4000/api/health |
| MCP endpoint | http://localhost:4001/mcp, also forwarded at http://localhost:3000/mcp |

Checks:

```sh
pnpm lint        # Biome
pnpm typecheck   # TypeScript, all apps
pnpm test        # Vitest
```

## Getting a test token

`POST /api/eval/token` creates a fresh user with the profile you send and returns a bearer token for it. The token works
on every Commerce API endpoint and on the MCP endpoint, as `Authorization: Bearer <token>`.

```sh
curl -X POST http://localhost:4000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 500}'
```

```json
{ "token": "eyJhbGciOiJIUzI1NiJ9..." }
```

`diet` is one of `veg`, `jain`, `eggetarian` or `nonveg`. `allergens` takes `gluten`, `tree_nut`, `peanut`, `soy`,
`dairy`, `egg` and `shellfish`, and common spellings such as "peanuts" or "milk". `city` is one of Bengaluru, Mumbai,
Delhi, Hyderabad, Chennai or Pune. `budget`, in rupees, is optional. Tokens are valid for 30 days.

## Commerce API

| Endpoint | What it does |
| --- | --- |
| `POST /api/auth/signup`, `POST /api/auth/login`, `POST /api/auth/logout` | Accounts; login sets an httpOnly session cookie, logout revokes every token |
| `GET /api/auth/session` | Checks a token; the MCP server uses it |
| `POST /api/eval/token` | Fresh test user and bearer token |
| `GET /api/users/me`, `PATCH /api/users/me` | Profile: diet, allergens, budget, city and address |
| `GET /api/restaurants` | Search by city, cuisine, `veg_only`, `max_price`, `min_rating`, `max_eta_minutes`, `min_spice`, `max_spice`, `query` and `include_closed` |
| `GET /api/restaurants/:id/menu` | Every dish, marked allowed or blocked for the user, with the reason |

Every endpoint except sign-up, login and the eval token needs the session cookie or a bearer token. Errors come back as
`{ "error": { "code", "message" } }` with the matching HTTP status.

## Feature status

| Requirement | Status |
| --- | --- |
| Workspace and the three apps, with health checks and tests | Done |
| MCP endpoint: stateless, serves current and 2025-era clients | Done |
| Database schema, migrations and catalogue seed | Done |
| M1 Sign-up, login and profile | Done |
| M2 Commerce API: search with ETA, menus, carts, order lifecycle | In progress: search and menus done; carts and orders next |
| M3 The 8 MCP tools with per-user auth and confirmation ids | Not started |
| M4 Genie agent | Not started |
| M5 Guardrails: allergens, diet, budget, ₹2,000 re-confirmation, injected text | In progress: diet and allergen rules apply to search and menus; injected text is removed at seed time |
| M6 Evals | Not started |
| G1 Streaming with tool-call trace, G2 preference memory, G3 live tracking | Not started |
| Bonus: voice, Hinglish, time and weather suggestions | Not started |
| Deployment | Not started |

## AI usage log

| Date | Tool | What it helped with | How it was checked |
| --- | --- | --- | --- |
| 21 Dec 2026 | Claude Code | Compared free-tier hosting, database and model options against current provider documentation | Stack chosen by the author: Express, LangGraph, Groq with OpenRouter fallback, three separate apps |
| 21 Dec 2026 | Claude Code | Drafted ARCHITECTURE.md from the agreed design and the dataset's actual fields | Reviewed against the brief's requirements and evaluation checklist |
| 21 Dec 2026 | Another AI assistant | Second-opinion review of the architecture | Accepted: token checks only in the Commerce API, atomic single-use confirmation ids, one spending rule |
| 22 Dec 2026 | Claude Code | Scaffolded the pnpm workspace and the three app skeletons with tests | `pnpm lint`, `pnpm typecheck`, `pnpm test` and `next build` all pass |
| 23 Dec 2026 | Claude Code | Wrote the database schema, the first migration, the catalogue seed and the injected-text filter | Tests run the real migrations and seed on an in-memory Postgres; a review of the data found two injected descriptions (R007, R077) the first keyword scan had missed |
| 25 Dec 2026 | Claude Code | Built accounts, the eval-token endpoint, profiles, restaurant search with ETA, menus and the diet and allergen rule | 49 API tests over real HTTP and an in-memory Postgres with the full catalogue |
