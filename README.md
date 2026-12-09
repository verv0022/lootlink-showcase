# LootLink — Engineering Showcase

**LootLink** is a fan-made player-to-player item-trade coordination marketplace for *ARC Raiders*. Players post items they are offering and requesting, negotiate in private trade threads, and complete exchanges in-game. LootLink handles **no payments and no escrow**—the engineering focus is workflow clarity, trustworthy state transitions, and responsive multi-party coordination.

**[Explore the live marketplace](https://www.lootlink.trade/listings)** · [Architecture](docs/ARCHITECTURE.md) · [Listing lifecycle](docs/LISTING_LIFECYCLE.md) · [Concurrency control](docs/CONCURRENCY.md) · [Engineering decisions](docs/TECHNICAL_DECISIONS.md) · [UX decisions](docs/UX_DECISIONS.md) · [Code samples](samples/README.md)

![LootLink marketplace feed showing offering and requesting item pairs with search and filter controls](screenshots/01-marketplace-feed.png)
*Public marketplace feed captured against staging with fictional test accounts and items.*

---

## Stack

| Layer | Technology | Role in LootLink |
| --- | --- | --- |
| Application & UI | Next.js App Router, React, TypeScript | Server-first routes with interactive client surfaces for browsing, listing creation, and the trade inbox |
| Styling & primitives | Tailwind CSS, Radix UI | Semantic color tokens and class bundles for surfaces, status feedback, and trade-side clarity |
| Client–server API | tRPC, TanStack Query | End-to-end typed procedures, infinite inbox pagination, optimistic updates with rollback |
| Auth, data & realtime | Supabase (Auth, Postgres, Realtime) | Browser uses Auth and private Realtime channels only; Postgres functions enforce trade and quota invariants |
| Automated checks | Vitest, Testing Library, Playwright | Domain/component unit tests in CI; local Postgres concurrency regressions; manual staging E2E |

---

## Architecture at a glance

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

All application table writes and private reads go through tRPC procedures that verify the access token and authorize the acting profile (`profiles.id`) before invoking Postgres functions. See [Architecture](docs/ARCHITECTURE.md) for trust boundaries and data flow.

---

## Featured engineering stories

1. **[Reusable listings and parallel trades](docs/LISTING_LIFECYCLE.md)** — Moving from a single-accept queue to reusable listings where multiple meets run concurrently, owners choose keep-open or close after completion, and stalled one-sided meets settle after 12 hours on inbox load.
2. **[Listing-grouped trade inbox](docs/TECHNICAL_DECISIONS.md#derive-the-inbox-from-trade-data)** — Deriving conversation state, perspective-reversed item lists ("You give" / "You receive"), and listing-scoped clusters in pure TypeScript ([`01-inbox-model.ts`](samples/01-inbox-model.ts), [`02-infinite-scroll.tsx`](samples/02-infinite-scroll.tsx)).
3. **[Reliable private messaging](docs/ARCHITECTURE.md#chat)** — Transactional Postgres persistence, client-and-server idempotent retries by message UUID, draft-preserving failure recovery, and private Realtime notifications treated strictly as refetch hints ([`03-realtime.ts`](samples/03-realtime.ts), [`06-idempotent-message-send.sql`](samples/06-idempotent-message-send.sql), [`07-chat-send-retry.ts`](samples/07-chat-send-retry.ts)).
4. **[Concurrency control](docs/CONCURRENCY.md)** — Consistent lock ordering across trade operations, an advisory-locked 12-listing quota check shared by creation and reopen, idempotent message insertion, and `FOR NO KEY UPDATE` rating aggregates ([`05-listing-quota-lock.sql`](samples/05-listing-quota-lock.sql)).

For interaction details—optimistic acceptance without exposing private identifiers early, three-phase request confirmation, confirmation queuing, and mobile adaptation—see [UX decisions](docs/UX_DECISIONS.md) and [Code samples](samples/README.md).

---

## Testing

- **CI**: Runs lint, TypeScript type checking, Vitest (domain helpers, inbox derivation, dialog/component behavior, and authorization checks), and a production build.
- **Local Postgres regressions**: Dedicated multi-session runners exercise concurrent lock schedules (listing quota races, deadlock retry handling, concurrent review ratings, and atomic message sends) against disposable local databases. These are run locally, separate from CI.
- **Playwright**: Covers selected multi-user trade journeys against staging and is run manually, not in CI and never against production.

---

This repository is a curated portfolio extract, not the runnable application. Full source, user data, credentials, and infrastructure configuration remain private. LootLink is a fan-made project and is not affiliated with or endorsed by Embark Studios. See [NOTICE](NOTICE.md).
