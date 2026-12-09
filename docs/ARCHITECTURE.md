# Architecture

LootLink separates interactive browser state from server-authoritative trade data. One listing can receive multiple requests, and each request carries its own conversation, status, and completion state.

```mermaid
flowchart LR
  subgraph Browser
    UI["React components and hooks"]
    Query["TanStack Query / tRPC client"]
    Auth["Supabase Auth"]
    RT["Private Realtime subscription"]
    UI --> Query
    UI --> Auth
    UI --> RT
  end
  subgraph Server["Next.js server"]
    API["tRPC procedures"]
    DBClient["Server database client"]
    API --> DBClient
  end
  subgraph Supabase
    PG[("Postgres")]
    Realtime["Realtime"]
    DBClient --> PG
    RT <--> Realtime
    PG -. "message notification" .-> Realtime
  end
  Query -->|"authenticated requests"| API
```

## Client, server, and trust boundaries

- **Browser client boundary**: The browser uses Supabase only for authentication and private Realtime subscriptions. It never reads or writes application tables directly; all application data access goes through tRPC.
- **Identity model**: Domain records key on `profiles.id` rather than `auth.users.id`. tRPC procedures resolve the acting profile from the verified session and never trust a client-supplied profile identifier for the acting user.
- **Token verification and tradeoff**: Server requests verify the Bearer JWT locally via cached JWKS (`issuer`, `audience: "authenticated"`, role, and expiration) to avoid an Auth network round-trip on every API call. The tradeoff is that an already-issued access token remains valid until it expires (configured to 900 seconds), even after refresh tokens are revoked on sign-out.
- **Server-side authorization**: The server database client has elevated access, so procedure-level authentication and Postgres-level ownership and participant checks are required on every operation. UI state (disabled buttons, hidden actions) is treated strictly as guidance, never as authorization.
- **Restricted public Data API surface**: Direct browser-role Data API grants are limited to read-only access on public listings (active and unexpired) and public reviews. Profiles, trades, and chat messages have no direct browser-role table grants.
- **Private identifier privacy**: Another player's in-game Embark ID is withheld by the server until the listing owner accepts the trade. Private Realtime channel participation is enforced in the database rather than only in the client UI.

## My Trades

The inbox fetches pages of trades through tRPC and TanStack Query (`useInfiniteQuery`). A pure adapter derives conversation labels, perspective-reversed item lists ("You give" / "You receive"), available actions, and listing groups from the returned trade and listing data.

The UI renders a split list-and-conversation view on desktop and adapts to a single-pane flow on smaller screens. An `IntersectionObserver` sentinel requests older pages as the reader nears the end of the scroll container, guards against overlapping fetches, and exposes a retry control on page-load failure. See [`01-inbox-model.ts`](../samples/01-inbox-model.ts) and [`02-infinite-scroll.tsx`](../samples/02-infinite-scroll.tsx).

## Chat

Chat is designed so persistence is authoritative, retries do not duplicate rows, and missed live notifications still recover cleanly:

```mermaid
sequenceDiagram
  participant Sender as Sender UI
  participant API as tRPC sendMessage
  participant PG as Postgres
  participant RT as Private Realtime
  participant Peer as Recipient UI

  Sender->>Sender: Clear composer and add optimistic row
  Sender->>API: Send message with client UUID
  API->>PG: send_trade_message (lock, check status, insert)
  PG-->>RT: After-insert trigger sends message id on private topic
  PG-->>API: Committed message row
  API-->>Sender: Confirm saved message
  RT-->>Peer: Private broadcast hint (message id only)
  Peer->>API: Refetch thread / inbox page
  API-->>Peer: Saved messages from Postgres
```

- **Transactional persistence**: `trades.sendMessage` calls a Postgres function that locks participant boards, the listing, and the trade in a defined order, confirms the trade is still `pending` or `accepted`, and inserts the row in the same transaction.
- **Idempotent retries**: The client mints a UUID per logical message and reuses it if the player retries the exact failed draft in the same trade. On the server, a repeated message UUID from the same sender and trade returns the existing row without inserting a duplicate or emitting a second notification. See [`06-idempotent-message-send.sql`](../samples/06-idempotent-message-send.sql) and [`07-chat-send-retry.ts`](../samples/07-chat-send-retry.ts).
- **Realtime as a refetch hint**: An `AFTER INSERT` trigger emits a private broadcast carrying only the new message id. Clients never render the broadcast payload as message text; receiving a hint triggers a debounced tRPC refetch of saved messages. See [`03-realtime.ts`](../samples/03-realtime.ts).
- **Failure and disconnect tradeoff**: A broadcast failure is caught so it cannot roll back a committed message. Because live notification delivery is not guaranteed, opening a thread, joining a channel, and reconnecting after idle periods all refetch saved rows to recover anything missed.

## Testing

The private repository separates checks by cost and scope:

- **CI**: Runs lint, TypeScript, Vitest (domain helpers, inbox derivation, dialog/component flows, authorization checks), and a production build.
- **Local Postgres regressions**: Multi-session runners test concurrent lock schedules (listing quota races, deadlock retry behavior, concurrent review ratings, and atomic message sends) against disposable local databases.
- **Staging Playwright**: Exercises selected multi-user trade journeys manually against staging, never against production and not in CI.

The excerpts in this showcase are for reading and discussion and are not a runnable test suite.
