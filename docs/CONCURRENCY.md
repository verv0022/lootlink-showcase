# Concurrency control

## The problem

Once a listing can host multiple concurrent trades—and a player can trigger listing creation, post-trade reopen, chat messages, and reviews in parallel—application-level "check then write" logic is no longer enough:

- Two concurrent requests from the same owner (for example, creating a new listing while reopening a locked one after a completed trade) can both read 11 active listings and both insert or activate a 12th and 13th.
- A chat message arriving at the same moment a trade is cancelled, declined, closed, or settled can slip past an application pre-check and write into a terminal trade.
- Operations that lock the listing and trade rows in opposite orders can deadlock under load.
- Concurrent reviews for the same player can overwrite each other's cached average rating—or deadlock against foreign-key locks if they upgrade to an incompatible row lock mode.

## Lock order and bounded retries

Database write functions follow a consistent lock order across trade and listing operations:

1. **Owner or participant board advisory lock** (`pg_advisory_xact_lock`, ordered by `profiles.id` when multiple participants are involved)
2. **Listing row lock** (`trade_listings ... FOR UPDATE`, ordered by `id` when multiple)
3. **Trade row lock** (`trades ... FOR UPDATE`, ordered by `id` when multiple)
4. **Profile row lock** (ordered by `id` when multiple)

Where safe—such as listing creation and post-complete resolution—the Postgres function wraps its body in a bounded retry loop (up to 3 attempts) for `deadlock_detected` (`40P01`) and `serialization_failure` (`40001`), failing closed once retries are exhausted. Validation errors such as quota exhaustion are not retried.

## Shared 12-listing quota check

Both `create_owned_listing` and locked-to-active reopen in `resolve_after_trade_complete` enforce the 12-listing board cap through a single helper, `owner_active_listing_count`:

- Item-shape and mode checks run **before** acquiring the board advisory lock so malformed requests never contend on the owner's lock.
- `owner_active_listing_count` takes a transaction-scoped advisory lock keyed to the owner's `profiles.id`, then counts listings where `status = 'active'` and `expires_at > now()`.
- If the count is already 12, the transaction raises a quota error and writes nothing (reopen leaves `owner_post_complete_decision_at` unset so the owner can decide again later).

```mermaid
sequenceDiagram
  participant R1 as Request 1 (create listing)
  participant R2 as Request 2 (keep listing open)
  participant Lock as Owner board advisory lock
  participant PG as trade_listings (11 active)

  R1->>Lock: Acquire advisory lock (owner profile id)
  R2->>Lock: Wait for same advisory lock
  R1->>PG: Count active unexpired = 11 (< 12)
  R1->>PG: Insert 12th active listing & commit
  R1->>Lock: Release lock on commit
  Lock-->>R2: Acquire advisory lock
  R2->>PG: Count active unexpired = 12 (>= 12)
  R2-->>R2: Reject with quota error (no state changed)
```

See [`05-listing-quota-lock.sql`](../samples/05-listing-quota-lock.sql) for the excerpted quota helper and retry loop.

## Atomic, idempotent message send

`send_trade_message` pairs lock ordering with idempotent UUID retries:

- It acquires board advisory locks for the sender, initiator, and recipient in deterministic `profiles.id` order (`ORDER BY pid`), then locks the listing row and the trade row `FOR UPDATE`.
- Because cancel, decline, close, completion, and stall settlement also lock the listing before the trade, a send cannot commit against a trade that just transitioned to a terminal state. A `BEFORE INSERT` trigger enforces the same open-trade status check for direct writes.
- Before inserting, the function checks whether `p_message_id` already exists. If it belongs to the same trade and sender and the trade is still open, it returns the existing row without running `INSERT`—avoiding both duplicate rows and duplicate Realtime notifications. If the UUID belongs to a different trade or sender, it raises a conflict error.

See [`06-idempotent-message-send.sql`](../samples/06-idempotent-message-send.sql) for the database check and [`07-chat-send-retry.ts`](../samples/07-chat-send-retry.ts) for the matching client retry logic.

## Serialized profile rating aggregates

New players start with a `NULL` rating rather than an invented default score. When reviews are added, updated, or removed, `refresh_profile_rating` recomputes `round(avg(rating), 1)` (or `NULL` when no reviews remain):

- The function locks the reviewee's `profiles` row with `FOR NO KEY UPDATE` before computing and storing the average.
- Using `FOR NO KEY UPDATE` instead of `FOR UPDATE` serializes concurrent rating writers while remaining compatible with the `FOR KEY SHARE` locks already held by immediate foreign-key checks on `trade_reviews`.
- When an update moves a review to a different reviewee, both profile rows are locked in `id` order before either aggregate is refreshed.

## Tradeoffs and limits

- **Invariant strength vs. lock complexity**: Placing validation, lock acquisition, and mutation in one database transaction makes invariants hold across concurrent HTTP requests, at the cost of maintaining strict lock-order discipline across every new SQL writer.
- **Serialization latency**: Advisory and row locks intentionally serialize competing writes for the same owner or trade. For a player-to-player coordination board, per-owner serialization is inexpensive compared to cleaning up inconsistent trade state.
- **Not a blanket proof**: These controls target specific, tested races (quota overruns, late chat sends, opposite-order trade locks, concurrent rating writes). They are not a claim that every possible concurrency bug is eliminated.

## Local regression coverage

The private repository includes local multi-session Python/PostgreSQL regression runners (run against disposable local databases, separate from CI) that exercise:

- Concurrent create vs. reopen and reopen vs. reopen at 11 and 12 active listings, plus resolve vs. close, resolve vs. complete, and forced deadlock retries.
- Overlapping message sends against terminal transitions and same-id retry / cross-sender conflict checks.
- Two concurrent review inserts synchronized behind a shared gate after foreign-key checks, verifying both commit with zero deadlocks and the exact serialized average.

These runners document the verification strategy in the private codebase; they were not re-executed to generate this showcase.
