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
| `apps/mcp-server` | `API_URL` | The Commerce API every tool call goes to, e.g. `http://localhost:4000` |
| `apps/web` | `API_URL` | Where Genie forwards `/api/*`, e.g. `http://localhost:4000` |
| `apps/web` | `MCP_SERVER_URL` | Where Genie forwards `/mcp`, and the MCP server its agent connects to, e.g. `http://localhost:4001` |
| `apps/web` | `GROQ_API_KEY` | Groq key for the two Groq models and, later, Whisper ([console.groq.com](https://console.groq.com), free) |
| `apps/web` | `OPENROUTER_API_KEY` | OpenRouter key for the model named in `OPENROUTER_MODEL` ([openrouter.ai](https://openrouter.ai)) |
| `apps/web` | `OPENROUTER_MODEL` | Default `openrouter/free`: no cost, tried last. Set a paid model such as `openai/gpt-oss-120b` (the live link's choice, about $0.001 a turn) and it answers first, with the free Groq models as fallbacks |
| `apps/web` | `GENIE_DATABASE_URL` | Postgres connection string for Genie's own `genie` role, where conversations are checkpointed |

Create the tables and load the catalogue (120 restaurants and 3,000 dishes from `data/twiggy_genie_v1`) once:

```sh
pnpm --filter @twiggy/api db:migrate
pnpm --filter @twiggy/api db:seed
```

The seed validates every record, keeps the dataset's ids (`R001`, `D0001`) and removes the instructions injected into
eight restaurant descriptions. It can be run again safely.

Genie keeps conversations in a separate `genie` schema, owned by a role that cannot read the Commerce API's tables.
Create the role (for example in the Neon console, as `genie`), then, as the database owner:

```sql
CREATE SCHEMA genie AUTHORIZATION genie;
```

Put that role's connection string in `GENIE_DATABASE_URL` and create the checkpoint tables once:

```sh
pnpm --filter @twiggy/web db:setup
```

Run all three apps:

```sh
pnpm dev
```

This builds `packages/shared` once, then starts the three apps. After changing `packages/shared`, run
`pnpm --filter @twiggy/shared build`; the running apps reload on their own.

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

## Test logins

Sign in to Genie with any of these accounts. They share the password `Twiggy@Demo2026`, and each profile exercises a
different guardrail:

| Email | Diet | Allergies | City | Budget |
| --- | --- | --- | --- | --- |
| `priya.veg@twiggy.test` | veg | peanut | Bengaluru | ₹500 |
| `arjun.jain@twiggy.test` | Jain | none | Mumbai | ₹400 |
| `meera.nonveg@twiggy.test` | non-veg | shellfish | Chennai | ₹600 |
| `rohan.egg@twiggy.test` | eggetarian | dairy | Delhi | none |

They are ordinary accounts created through sign-up. To create them in a fresh database, after the catalogue seed:

```sh
pnpm --filter @twiggy/api db:seed-test-users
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

## Connecting an MCP client

The MCP endpoint is `/mcp` (locally `http://localhost:4001/mcp`), served over Streamable HTTP. Every request needs a
bearer token from the section above. It exposes eight tools: `search_restaurants`, `get_menu`, `add_to_cart`,
`view_cart`, `preview_order`, `place_order`, `track_order` and `cancel_order`.

**MCP Inspector**: run `npx @modelcontextprotocol/inspector`, choose Streamable HTTP, enter the endpoint URL and paste
the token as the bearer token under Authentication.

**Cursor**, in `~/.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "twiggy": {
      "url": "http://localhost:4001/mcp",
      "headers": { "Authorization": "Bearer <token>" }
    }
  }
}
```

**Claude Desktop** reaches remote servers with a fixed token through `mcp-remote`, in `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "twiggy": {
      "command": "npx",
      "args": ["mcp-remote", "http://localhost:4001/mcp", "--header", "Authorization:${TWIGGY_AUTH}"],
      "env": { "TWIGGY_AUTH": "Bearer <token>" }
    }
  }
}
```

A refused tool call comes back as a tool error that starts with the reason's code, for example
`dish_not_allowed: ... is not allowed for your profile: contains peanut.`

## Commerce API

| Endpoint | What it does |
| --- | --- |
| `POST /api/auth/signup`, `POST /api/auth/login`, `POST /api/auth/logout` | Accounts; login sets an httpOnly session cookie, logout revokes every token |
| `GET /api/auth/session` | Checks a token; the MCP server uses it |
| `POST /api/eval/token` | Fresh test user and bearer token |
| `GET /api/users/me`, `PATCH /api/users/me` | Profile: diet, allergens, budget, city and address |
| `GET /api/restaurants` | Search by city, cuisine, `veg_only`, `max_price`, `min_rating`, `max_eta_minutes`, `min_spice`, `max_spice`, `query` and `include_closed` |
| `GET /api/restaurants/:id/menu` | Every dish, marked allowed or blocked for the user, with the reason |
| `GET /api/cart` | Dishes, total, ETA and whether the total needs a second confirmation |
| `PUT /api/cart/items/:dishId` | Sets a dish's quantity (`{ "quantity": 2 }`, 0 removes it); refuses dishes the user can't eat, closed or out-of-city restaurants and a second restaurant |
| `POST /api/orders/preview` | Confirmation id, valid for 10 minutes, with the items, total, ETA and delivery address |
| `POST /api/orders` | Places a previewed order: `{ "confirmation_id": "...", "reconfirmed": true }`; a retry returns the same order |
| `GET /api/orders`, `GET /api/orders/:id` | Recent orders, or one order with its status timeline |
| `POST /api/orders/:id/cancel` | Cancels while the order is `PLACED` or `ACCEPTED` |

Every endpoint except sign-up, login and the eval token needs the session cookie or a bearer token. Errors come back as
`{ "error": { "code", "message" } }` with the matching HTTP status.

## Feature status

| Requirement | Status |
| --- | --- |
| Workspace and the three apps, with health checks and tests | Done |
| MCP endpoint: stateless, serves current and 2025-era clients | Done |
| Database schema, migrations and catalogue seed | Done |
| M1 Sign-up, login and profile | Done |
| M2 Commerce API: search with ETA, menus, carts, order lifecycle | Done |
| M3 The 8 MCP tools with per-user auth and confirmation ids | Done locally: contract tests drive all 8 tools through the official MCP client against the real API; desktop clients are checked once deployed |
| M4 Genie agent | Done locally: tested live with the Groq models (spicy veg under ₹300 in 30 minutes, "make it two", a clarifying question, a shellfish-allergy refusal, the ₹2,000 double confirmation); Postgres checkpoints and deployment next |
| M5 Guardrails: allergens, diet, budget, ₹2,000 re-confirmation, injected text | In progress: all four rules are enforced in the Commerce API (search, menus, cart, preview and place) and injected text is removed at seed time; Genie's prompt layer comes with the agent |
| M6 Evals | Not started |
| G1 Streaming with tool-call trace, G2 preference memory, G3 live tracking | In progress: streamed replies, tool-call trace and live cart panel built; preference memory and live tracking next |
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
| 25 Dec 2026 | Claude Code | Built the cart, order previews with confirmation ids, order placement, tracking with the status simulator and cancellation | 86 API tests, covering made-up, expired, reused, stale and other users' confirmation ids, the ₹2,000 and budget re-asks, and diet and allergen re-checks at checkout |
| 25 Dec 2026 | Claude Code | Built the 8 MCP tools, bearer-token checks through the Commerce API and the server instructions | 11 contract tests drive the official MCP client through this server into the real API; they caught a dish-id pattern that JSON Schema would have published without its case-insensitive flag |
| 25 Dec 2026 | Claude Code | Rewrote the MCP server instructions as a full ordering prompt and reorganised both apps by domain: one guardrails folder, typed shared error codes, a single auth check in front of every protected route | 102 tests pass after the move, including new unit tests for the order-eligibility rule and a test that new routes are protected by default |
| 25 Dec 2026 | Claude Code | Built Genie's first slice: the LangGraph agent on the MCP tools, the confirmation gate, Groq and OpenRouter fallbacks, streamed chat with a tool trace and live cart, sign-up and login | 10 agent tests with a scripted model (no keys, no network): the gate never places without a yes, asks twice above ₹2,000, sends only the previewed id; a production build caught a bundling problem in LangChain's tracing client |
| 26 Dec 2026 | Claude Code | Live-tested Genie with the Groq models and fixed what broke: "spicy" sent as a search term, invented filters, a double confirmation, Groq's 8,000 tokens-a-minute limit, and search matching restaurant names before dish names; added the README test logins | Five scripted conversations through the running app; 16 agent tests, 12 catalog tests and the test-login seed test pass; the model's choices were checked against the catalogue (Bengaluru has no biryani at all) |
