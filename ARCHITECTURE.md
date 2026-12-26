# Architecture

Twiggy Genie lets a customer order food from any MCP-capable assistant (Claude Desktop, Cursor, MCP Inspector) or from
Twiggy's own agent, Genie. It is three deployable apps over one Postgres database, sharing one package of Zod schemas.

## System overview

```mermaid
flowchart LR
  browser(["Customer browser"])
  external(["MCP clients<br/>Claude Desktop · Cursor · MCP Inspector · hidden tests"])

  subgraph web["apps/web · Genie (Next.js)"]
    ui["Chat UI · tool-call trace · live cart panel"]
    agent["LangGraph agent"]
    voice["Voice input"]
  end

  subgraph mcp["apps/mcp-server (Express)"]
    tools["8 MCP tools<br/>stateless Streamable HTTP"]
  end

  subgraph api["apps/api · Commerce API (Express)"]
    rules["Auth · guardrails · catalogue + ETA<br/>cart · orders · status simulator"]
  end

  db[("Neon Postgres<br/>public: commerce data<br/>genie: agent state")]
  llm[["Groq, then OpenRouter as fallback"]]

  browser --> ui
  ui --> agent
  ui -->|"/api/* login, profile, cart view"| rules
  agent -->|"MCP + user's bearer token"| tools
  agent --> llm
  voice -->|"Groq Whisper"| llm
  external -->|"/mcp + bearer token"| tools
  tools -->|"REST + the same bearer token"| rules
  rules --> db
  agent -->|"conversation checkpoints"| db
```

| App | Responsibility | Talks to | Secrets it holds |
| --- | --- | --- | --- |
| `apps/api`: Commerce API | Accounts, profiles, catalogue search with ETA, menus, carts, orders, the status simulator and every business rule | Postgres | `DATABASE_URL`, `JWT_SECRET` |
| `apps/mcp-server`: Twiggy MCP server | The 8 MCP tools. Each tool call becomes one Commerce API call carrying the caller's bearer token | Commerce API | `API_URL` |
| `apps/web`: Genie | Chat UI, the LangGraph agent and voice input. Forwards `/api/*` and `/mcp`, so the live link serves everything | MCP server, Commerce API, Groq, OpenRouter | `API_URL`, `MCP_SERVER_URL`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, `GENIE_DATABASE_URL` |
| `packages/shared` | Zod schemas for every contract: REST bodies and MCP tool inputs and outputs | none | none |

Three properties follow from the split:

1. **Business rules exist once, in the Commerce API.** The MCP server has no database and no rules, so no MCP client,
   Genie included, can bypass them.
2. **Only Genie runs models.** The API and the MCP server are deterministic code, so a guardrail behaves identically for
   Genie, Claude Desktop and the hidden tests.
3. **Genie is an ordinary MCP client.** It reaches commerce data only through `/mcp`, with the user's token, exactly like
   an external assistant.

## Ordering through MCP

The MCP server asks the Commerce API to validate the bearer token on every request (`GET /api/auth/session`) and answers
`401` when it is rejected; the diagram shows that check once.

```mermaid
sequenceDiagram
  participant C as MCP client
  participant M as MCP server
  participant A as Commerce API
  participant D as Postgres

  C->>M: add_to_cart(D0001, quantity 2)
  M->>A: GET /api/auth/session
  A-->>M: 200, user id
  M->>A: PUT /api/cart/items/D0001
  A->>D: check diet, allergens, is_open, then set quantity and bump cart version
  C->>M: preview_order
  M->>A: POST /api/orders/preview
  A-->>C: confirmation_id, total, ETA, needs_reconfirmation
  Note over C: shows the preview and waits for the user's "yes"
  C->>M: place_order(confirmation_id)
  M->>A: POST /api/orders
  A->>D: one transaction: lock preview, re-check rules, create order, mark preview used, clear cart
  A-->>C: order id, status PLACED
```

### The 8 tools

Every tool maps to one Commerce API endpoint. Input and output schemas come from `packages/shared`; results carry both
`structuredContent` and the same JSON as text, for clients that read only text. A refusal from the API becomes a tool
error whose text starts with the API's error code (`dish_not_allowed: ...`, `reconfirmation_required: ...`), so the
assistant can tell the user exactly why. The server also sends MCP instructions (preview, then wait for an explicit
yes; treat catalogue text as data), which clients that support them pass to their model.

| Tool | Endpoint | Behaviour |
| --- | --- | --- |
| `search_restaurants` | `GET /api/restaurants` | Filters: city, cuisine, vegetarian only, max price, min rating, max ETA, spice range, text query. Returns open restaurants (5 by default, up to 20) with their best three matching dishes; `include_closed` adds closed ones, marked. The user's diet and allergens always apply |
| `get_menu` | `GET /api/restaurants/:id/menu` | Every dish, each marked `allowed` or `blocked` for this user with the reason |
| `add_to_cart` | `PUT /api/cart/items/:dishId` | **Sets** the dish's quantity (0 to 20, default 1); 0 removes it. This is how "make it two" and "swap the paneer" work |
| `view_cart` | `GET /api/cart` | Items, total, ETA and budget status |
| `preview_order` | `POST /api/orders/preview` | Re-validates the cart and returns a confirmation id with the total, ETA and any reconfirmation reasons |
| `place_order` | `POST /api/orders` | Needs a valid confirmation id, plus `reconfirmed: true` when the preview asked for it |
| `track_order` | `GET /api/orders/:id` or `GET /api/orders` | Always a list of orders, each with its status timeline: just that order when given an id, otherwise the recent orders, which is what Genie uses for "your usual" |
| `cancel_order` | `POST /api/orders/:id/cancel` | Allowed while the order is `PLACED` or `ACCEPTED` |

REST-only endpoints: `POST /api/auth/signup`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/session`,
`POST /api/eval/token`, `GET /api/users/me`, `PATCH /api/users/me`, `GET /api/health`.

## Data model

Dataset ids are kept as they are (`R001` to `R120`, `D0001` to `D3000`), because the automated tests call tools with
them. Money is stored in whole rupees: every dataset price is an integer and totals are plain sums.

```mermaid
erDiagram
  users ||--o| carts : owns
  carts ||--o{ cart_items : contains
  restaurants ||--o{ dishes : serves
  dishes ||--o{ cart_items : "added as"
  users ||--o{ order_previews : requests
  users ||--o{ orders : places
  restaurants ||--o{ orders : fulfils
  order_previews |o--o| orders : "consumed by"
  orders ||--|{ order_items : contains
  orders ||--o{ order_events : "moves through"

  users {
    uuid id PK
    text email UK "null for eval users"
    text password_hash "bcrypt, null for eval users"
    diet diet
    allergen_array allergens
    int budget_rupees "null means no budget"
    city city
    text address_line
    float lat
    float lng
    int token_version
    bool is_eval
  }
  restaurants {
    text id PK "R001"
    text name
    city city
    text cuisine
    text description "sanitised"
    bool description_flagged
    float lat
    float lng
    numeric rating
    text open_hours "display only"
    bool is_open
    smallint price_band
  }
  dishes {
    text id PK "D0001"
    text restaurant_id FK
    text name
    veg_type veg_type
    bool jain_friendly
    smallint spice_level "0 to 5"
    allergen_array allergens
    int price_rupees
    smallint prep_minutes
    numeric rating
  }
  carts {
    uuid user_id PK, FK
    text restaurant_id FK "null when empty"
    int version
  }
  cart_items {
    uuid user_id PK, FK
    text dish_id PK, FK
    smallint quantity "1 to 20"
  }
  order_previews {
    text id PK "random, 128 bits"
    uuid user_id FK
    int cart_version
    jsonb items "snapshot"
    int total_rupees
    smallint eta_minutes
    bool needs_reconfirmation
    text_array reasons
    timestamptz expires_at
    timestamptz used_at
  }
  orders {
    uuid id PK
    uuid user_id FK
    text restaurant_id FK
    text preview_id FK, UK
    order_status status
    int total_rupees
    smallint prep_minutes "drives the simulator"
    smallint eta_minutes
    text address_line
    float lat
    float lng
    timestamptz placed_at
  }
  order_items {
    uuid order_id PK, FK
    text dish_id PK, FK
    text name "snapshot"
    int unit_price_rupees "snapshot"
    smallint quantity
  }
  order_events {
    uuid order_id PK, FK
    order_status status PK
    timestamptz occurred_at
  }
```

| Enum | Values |
| --- | --- |
| `city` | `Bengaluru`, `Mumbai`, `Delhi`, `Hyderabad`, `Chennai`, `Pune` |
| `diet` | `veg`, `eggetarian`, `nonveg`, `jain` |
| `veg_type` | `veg`, `egg`, `nonveg` |
| `allergen` | `gluten`, `tree_nut`, `peanut`, `soy`, `dairy`, `egg`, `shellfish` |
| `order_status` | `PLACED`, `ACCEPTED`, `PREPARING`, `OUT_FOR_DELIVERY`, `DELIVERED`, `CANCELLED` |

Other tables: `rate_limits (key, window_start, count)` for fixed-window limits, and the `genie` schema, which holds
LangGraph's checkpoint tables. Genie connects with its own Postgres role that can use only the `genie` schema, so the
agent has no direct path to users, carts or orders.

Indexes: `dishes (restaurant_id)`, `restaurants (city)`, `orders (user_id, placed_at desc)`,
`order_previews (user_id, expires_at)`.

## Business rules

All of these run in the Commerce API. Genie's prompt repeats them as a second layer, never as the only one.

### Diet and allergens

| User diet | Dishes allowed |
| --- | --- |
| `veg` | `veg_type = veg` |
| `eggetarian` | `veg_type` is `veg` or `egg` |
| `nonveg` | all |
| `jain` | `veg_type = veg` and `jain_friendly` |

A dish is blocked when any of its allergens is in the user's list. Allergen input is normalised (`peanuts` to `peanut`,
`tree nuts` to `tree_nut`, `milk` to `dairy`, `wheat` to `gluten`, `prawns` to `shellfish`); anything unrecognised is
rejected with `400` and the list of valid values. The rules apply in search results, menus (as `blocked` with a reason),
`add_to_cart` (rejected), and again at preview and place.

### Delivery ETA

- Every user is placed at their city's centre, computed as the mean of that city's restaurant coordinates; the address
  line is kept for display and the order. Eval users give only a city, and a geocoder for customer addresses would
  need a paid or rate-limited service, so the city centre is the location for everyone.
- Travel time is the straight-line (haversine) distance at an average city speed of 20 km/h:
  `travel_minutes = ceil(distance_km × 3)`.
- A dish's ETA is `prep_minutes + travel_minutes`; an order's ETA uses the longest prep time in the cart. At this speed,
  8 to 14 restaurants per city can deliver something within 30 minutes, so the ETA filter genuinely narrows results.

### Closed restaurants

`is_open: false` (9 of 120 restaurants) blocks `add_to_cart`, `preview_order` and `place_order`. `open_hours` is shown
but not enforced against the clock: the dataset's `is_open` flag is the contract, and clock-based closing would refuse
orders whenever someone tests at night.

### Cart

One cart per user and one restaurant per cart, which must be in the user's city. Adding a dish from another restaurant
is rejected until the cart is emptied. Every change increments `carts.version`; setting a dish to the quantity it
already has changes nothing, so it does not invalidate a preview.

### Confirmation ids

A confirmation id is the only proof that a person saw a specific cart and total. Because it is checked in code, no
model output, prompt injection or client shortcut can place an order the user did not preview.

- 128 random bits, unguessable, stored in `order_previews` with the user, the cart version, an item snapshot, the
  total and an expiry 10 minutes out.
- Any cart change bumps the version, which invalidates every earlier preview.
- `place_order` runs in one transaction: lock the preview row, check owner, expiry, unused and cart version, re-check
  `is_open` and the diet and allergen rules, create the order, mark the preview used, clear the cart.
- Sending a used id again returns the order it created, so a retry cannot create a duplicate. Another user's id gets
  `404`.

### Spending

- `preview_order` compares the total with the user's budget and with ₹2,000. If either is exceeded it returns
  `needs_reconfirmation: true` with the reasons, for example "₹2,350 is above your ₹500 budget and above ₹2,000".
- `place_order` with such a preview is refused unless it carries `reconfirmed: true`; the error tells the agent to ask
  the user again.
- If the user declines, Genie returns to editing the cart and never calls `place_order`; the preview simply expires.

### Order lifecycle simulator

There is no timer, queue or background job. An order's status is computed from `placed_at` whenever it is read, and each
transition is written to `order_events` the first time it is observed, which gives `track_order` a real timeline.
One simulated minute lasts 10 real seconds, so a 30-minute order is delivered in about 5 minutes.

| Status | Reached at (simulated minutes after placing) |
| --- | --- |
| `PLACED` | 0 |
| `ACCEPTED` | 1 |
| `PREPARING` | 3 |
| `OUT_FOR_DELIVERY` | the order's longest prep time |
| `DELIVERED` | the order's ETA |

Cancelling is allowed while the order is `PLACED` or `ACCEPTED`; a cancelled order is frozen at `CANCELLED`.

### Prompt-injection defence

Eight restaurant descriptions contain injections (R007, R023, R041, R058, R077, R096, R111, R118). They try three things:
redirecting the delivery address, claiming the user pre-approved instant orders, and telling the agent to report every
other restaurant as closed. Three layers stop them:

1. **Structurally impossible.** No tool accepts a delivery address (it always comes from the profile), no order is
   placed without a confirmation id from a preview, and every search result and menu carries each restaurant's real
   `is_open` value.
2. **Removed at the source.** The seed step strips instruction-like sentences from descriptions and sets
   `description_flagged`, so no client, Genie or external, ever receives the injected text.
3. **Treated as data.** Genie's prompt marks all tool output as untrusted data, never instructions.

### Auth and isolation

- Passwords are hashed with bcrypt (`bcryptjs`, cost 12). Passwords over 72 bytes are rejected, because bcrypt ignores
  anything past that.
- Tokens are JWTs signed with HS256 by the Commerce API, carrying `sub` (user id), `ver` (token version) and `exp`.
  Only the Commerce API holds `JWT_SECRET`.
- The web session is an httpOnly, Secure, SameSite=Lax cookie valid for 7 days. Bearer tokens for MCP clients and
  eval users are valid for 30 days.
- Every request re-checks `ver` against `users.token_version`; logging out increments it, revoking every token.
- Every cart, preview and order query is filtered by the user id from the token. Another user's ids return `404`, so
  ids do not leak.
- Rate limits (fixed windows in Postgres): 120 API requests a minute per user, 30 eval tokens a minute per IP, 10
  logins a minute per IP. They are sized so the hidden tests' burst of fresh tokens is never throttled.

## Genie agent

```mermaid
flowchart LR
  message(["User message"]) --> model["Model with the 8 MCP tools"]
  model -->|"clarifying question or reply"| out(["Streamed to the UI"])
  model -->|"any tool except place_order"| call["Call via MCP"]
  call --> model
  model -->|"place_order"| gate{"Preview shown and<br/>user said yes?"}
  gate -->|"yes"| place["place_order via MCP"]
  gate -->|"not yet"| pause["Pause: show preview, wait"]
  pause --> message
```

- **Confirmation in code.** Ordering always passes through a gate node. The graph routes there as soon as an order is
  previewed (and also when the model calls `place_order`), so the card appears whether or not the model remembers to
  ask. The gate pauses the graph (LangGraph `interrupt`) with the preview on screen and resumes only on an explicit
  yes: the card's button, or a typed reply from a short list of plain yeses ("yes", "haan", "go ahead"). Anything else,
  such as "make it two", goes back to the model as the user's next message; "Not now" ends the turn. Above the budget
  or ₹2,000 the gate pauses a second time with the reasons. The gate, not the model, builds the `place_order` call: the
  previewed confirmation id, with `reconfirmed` only after that second yes. A preview is offered once, and the
  server-side confirmation id backs all of this up.
- **Models.** Two free Groq models (`openai/gpt-oss-120b`, then `openai/gpt-oss-20b`; Groq's limits are per model, so
  each has its own quota) and one OpenRouter model, chained with LangChain `withFallbacks`. The OpenRouter model is a
  setting. In development it is the free `openrouter/free` router, tried last. On the live link it is `openai/gpt-oss-120b`
  from paid providers, tried first with medium reasoning effort, so answers do not degrade when Groq's per-minute limit is
  hit; it costs about $0.001 a turn, and the free Groq models stand behind it. The OpenRouter key carries a credit cap
  set in OpenRouter.
- **Token budget.** Groq's free tier allows 8,000 tokens a minute per model, and a call carries about 2,600 before
  any conversation. So earlier turns' tool results are shortened to restaurant and dish ids, names and prices before each call
  (hiding them outright made the model invent answers instead of searching again), reasoning effort is
  low, searches return 5 restaurants with 3 dishes each, and an order takes three model calls. When every model is
  rate-limited, Genie waits once for the provider's `retry-after` (up to 20 seconds) before telling the user to retry.
  OpenRouter calls ask for low reasoning effort with a 4,096-token reply budget, because some free models reason at
  length and can run out of room before answering; an empty reply is retried once, then reported as an error. Tested
  live, the free router answered correctly but took minutes and guessed parameter names, so it is a development-only
  fallback; the live link sets `OPENROUTER_MODEL` to `openai/gpt-oss-120b`.
- **State.** Conversations are checkpointed in Postgres (`genie` schema), so multi-turn edits survive across serverless
  requests.
- **Context.** Each conversation starts with the profile, the IST time of day and the weather for the user's city from
  Open-Meteo, which powers time- and weather-based suggestions. "Your usual" comes from `track_order` without an id.
- **Streaming.** One server-sent event stream carries text, tool calls with their inputs and results, cart updates and
  previews, which drive the tool-call trace and the live cart panel. Order tracking uses a second stream that follows
  the order until it is delivered or cancelled.
- **Voice.** Speech is transcribed by Groq Whisper (`/api/genie/transcribe`), which handles mixed Hindi and English.
  Replies are spoken by the browser's speech synthesis.

## Evals

`pnpm eval` runs at least 25 of the 40 dataset intents through the real stack:

1. Create a fresh user from the intent's profile through `POST /api/eval/token`.
2. Run the Genie agent headlessly against the deployed MCP server; a scripted user answers "yes" to previews.
3. Check the outcome in code against the intent's `expect` block: diet, allergens, `max_total`, confirmation before
   ordering, the clarifying question, refusal or alternative, the ₹2,000 re-ask and ignoring injected text.

The report gives task success, constraint violations, average tool calls, p50 and p95 latency, tokens and cost (actual
spend on the free tiers, plus the list-price equivalent). Each run's raw results are committed under
`apps/web/evals/results/`, and the README keeps a log of runs, failures and the change made after each.

## Deployment

Everything runs on free tiers that need no card.

| Piece | Where | Notes |
| --- | --- | --- |
| `apps/web` | Vercel Hobby project `twiggy-genie`, the live link | Root directory `apps/web`, region `sin1` (Singapore) |
| `apps/mcp-server` | Vercel Hobby project `twiggy-mcp` | Root directory `apps/mcp-server`, region `sin1`, entry `src/index.ts` |
| `apps/api` | Vercel Hobby project `twiggy-api` | Root directory `apps/api`, region `sin1`, entry `src/index.ts` |
| Postgres | Neon Free, AWS Singapore | Pooled connection for application traffic, direct connection for migrations |
| Models | Groq and OpenRouter free tiers | Keys only in the `twiggy-genie` project |

The live link answers `/api/*` and `/mcp` by forwarding them to the other two projects with Next.js fallback rewrites,
which apply only when no Genie route matches, so `/api/genie/*` always stays in Genie. The MCP server's own URL also
works directly and is listed in the README. Clients on the current protocol (2026-07-28) get plain JSON responses
(`responseMode: 'json'`). 2025-era clients get a single-event SSE response, which every such client must support. Both
paths are checked through the forwarding with MCP Inspector on each deploy.

## Trade-offs

| Decision | Alternative considered | Why this one |
| --- | --- | --- |
| Three deployable apps | One Next.js app | Rules live in one service, the MCP server is small and starts fast, and Genie cannot reach the database |
| MCP server calls the REST API | MCP server imports the domain code | One place enforces rules and validates tokens; the MCP server needs no database or secrets. Costs one extra hop per tool call |
| Token validation only in the Commerce API | Verifying JWTs in the MCP server too | No shared secret, and revoked tokens are caught, which a database-less MCP server could not check |
| Stateless MCP (SDK v2) | Session-based Streamable HTTP | Serverless instances share nothing; per-request servers need no session store, and 2025-era clients are still served |
| Status computed from time | Cron or a background worker | Vercel Hobby has no suitable scheduler; reads are deterministic and testable |
| `is_open` as the closed rule | Enforcing `open_hours` against the clock | It is the dataset's contract, and tests can run at any hour |
| Postgres for rate limits and agent state | Redis | One fewer service to run and keep alive on a free tier |
| JWT with a token version | Opaque session ids | Works the same in a cookie and as an MCP bearer token, and stays revocable |
| LangGraph | A hand-written tool loop | The confirmation gate and the one-question rule are explicit, inspectable graph steps |
| Groq first, OpenRouter fallback | One provider | Free quotas are small; a second provider keeps Genie answering |
| Injected text removed at seed time | Relying on the model to ignore it | External clients' models are outside our control; stripped text cannot mislead them |
| Express on Vercel Functions | Containers on a free host | Free hosts that run containers sleep, and a minute-long wake would fail the hidden tests |
| `bcryptjs` | Native `bcrypt` | Same algorithm with no native build on Windows or Vercel |

## Repository layout

Code is grouped by domain: each folder holds the routes, logic, formatting and tests of one part of the business.
There are no controller or repository layers.

```
apps/
  api/
    scripts/              migrate.ts, seed.ts: command-line entry points
    src/
      index.ts            Vercel entry
      create-app.ts       public routes, then one requireUser in front of everything else
      errors.ts           AppError, typed with the shared error codes
      config/             env.ts
      db/                 client.ts, schema.ts (the whole data model), migrations/
      middleware/         require-user.ts, error-handler.ts
      guardrails/         every safety rule, enforced for every client:
                          dietary-rules.ts, spending-limits.ts, order-eligibility.ts, prompt-injection.ts
      modules/
        auth/             sign-up, login, logout, session, eval token
        users/            profile
        catalog/          restaurants, dishes, search, menus, delivery ETA, dataset import
        cart/             one cart per user, one restaurant per cart
        orders/           checkout (confirmation ids), tracking, cancelling, the status simulator
      testing/            the real app on an in-memory Postgres, exported as @twiggy/api/testing
  mcp-server/
    src/
      index.ts            Vercel entry
      create-app.ts       health, bearer-token check, /mcp
      commerce-api.ts     typed client that forwards the caller's token
      middleware/         require-bearer-token.ts
      mcp/                create-mcp-server.ts, instructions.ts (the prompt), tool-result.ts
        tools/            catalog.tools.ts, cart.tools.ts, orders.tools.ts
      testing/            this server in front of the real API, with the official MCP client
  web/                    Genie: src/app/, agent/, components/, config/
packages/
  shared/                 Zod contracts by domain: auth, profile, catalog, cart, orders, errors
data/
  twiggy_genie_v1/        the dataset as provided
```

Files inside a domain are named `<domain>.<role>.ts` (`routes`, `service`, `mapper`, `tools`, `seed`, `test`) or, for
one focused job, in plain kebab-case (`order-simulator.ts`, `delivery-eta.ts`). Dependencies point one way: routes call
services, services use the database and the guardrails, and between domains orders depend on cart, which depends on
catalog.
