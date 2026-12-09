# Technical decisions

This page summarizes how LootLink's frontend and database architecture support the reusable listing workflow. Each decision names the problem it solved, the tradeoff accepted, and where to inspect the pattern.

## One listing, independent trade requests

Players often have multiple copies of an item, so a listing acts as a reusable offer rather than a single-accept queue. Accepting one request leaves the listing active and sibling requests open; each trade has its own conversation and completion state, and the owner explicitly chooses keep-open or close after a trade finishes.

- **Case study**: [From a single-accept queue to reusable listings](LISTING_LIFECYCLE.md)
- **Tradeoff**: Parallel meets remove blocking between buyers, at the cost of explicit per-trade status, post-complete prompts, and 12-hour load-time stall settlement.

## Derive the inbox from trade data

After moving to multiple concurrent trades per listing, a flat conversation list made it difficult to tell which requests belonged to the same deal—and short display codes can collide.

Instead of duplicating state in a global store, a pure TypeScript adapter (`buildConversationInbox`) derives conversation direction, "You give" / "You receive" item lists, available actions, and listing clusters directly from tRPC query results. Grouping keys on the underlying `listingId`, not the short display label, and declined threads remain attached to their listing until it closes or expires.

- **Samples**: [`01-inbox-model.ts`](../samples/01-inbox-model.ts), [`02-infinite-scroll.tsx`](../samples/02-infinite-scroll.tsx)
- **Tradeoff**: Pure derivation keeps presentation rules easy to unit-test with Vitest without mounting the full page, while derived client actions remain strictly UI guidance—server procedures and Postgres functions still authorize every operation.

## Realtime as a refresh signal, with idempotent retries

Chat messages must be persisted only for eligible participants on open trades, retries must not create duplicate bubbles, and missed live events must recover cleanly.

Messages are saved through tRPC (`trades.sendMessage`) into a transactional Postgres function keyed by a client-generated UUID. On commit, an `AFTER INSERT` trigger emits a private Realtime notification carrying only the message id. Subscribers never render broadcast payloads as message bodies; instead, receiving a hint—or subscribing/reconnecting—triggers a refetch of saved messages. On the sender side, the UI clears the composer immediately, shows an optimistic row in the query cache, and reuses the same UUID if the player retries a failed send.

- **Details**: [Architecture — Chat](ARCHITECTURE.md#chat)
- **Samples**: [`03-realtime.ts`](../samples/03-realtime.ts), [`06-idempotent-message-send.sql`](../samples/06-idempotent-message-send.sql), [`07-chat-send-retry.ts`](../samples/07-chat-send-retry.ts)
- **Tradeoff**: Refetching on notification adds an extra read compared to trusting wire payloads, and a broadcast failure is deliberately swallowed rather than rolling back a saved message—meaning missed hints recover on the next refetch or reconnect.

## Database-enforced lock order and quotas

Enforcing the 12-listing cap, open-trade message checks, and profile rating averages inside Postgres transactions prevents competing requests from violating invariants or deadlocking on opposite lock orders.

- **Case study**: [Concurrency control](CONCURRENCY.md)
- **Sample**: [`05-listing-quota-lock.sql`](../samples/05-listing-quota-lock.sql)
- **Tradeoff**: Explicit lock ordering and transaction-scoped advisory locks add SQL design complexity and serialize writes per owner/trade, in exchange for database-enforced consistency under concurrent requests.

## Semantic styling tokens

Shared class bundles (`surfaces`, `tradeSide`, `statusUi`) backed by CSS custom properties express surfaces, status feedback, and offering vs. requesting roles by intent rather than scattering raw utility colors across trade components.

- **Tradeoff**: Adding a semantic layer introduces indirection when authoring one-off components, but allows the visual palette to evolve without rewriting component logic or breaking visual distinction between trade sides.
