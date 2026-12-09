# From a single-accept queue to reusable listings

## The product problem

In LootLink, players coordinate trades that happen in-game. A player often holds several copies of an item, so a listing acts as a deal template ("I offer X for Y") rather than a single-use claim on one physical item.

The earlier standing-listing design allowed only one `accepted` trade per listing. That made the active meet easy to track, but one slow or unresponsive player blocked the listing owner from arranging other meets. Asking the owner to repost after every exchange would add repeated friction.

## Alternatives considered

The project's decision record weighed four alternatives before selecting the reusable listing model:

| Alternative | Why it was rejected |
| --- | --- |
| One-shot listing plus repost | Repeated work for owners holding multiple copies; expiry already handles board freshness |
| Single-accept queue | Blocks parallel meets and creates stall traps when one participant goes quiet |
| Requester "give up" button | Adds another manual escape hatch; a time-based settlement rule handles one-sided stalls |
| Third "decide later" option after completion | Binary keep-or-close is clearer; dismissing the prompt defers without adding another state |

## The decision

LootLink adopted a **reusable (shop) listing** model:

- **Multiple parallel accepts**: A listing stays active on the board while its owner accepts more than one request. Accepting or completing a trade does not automatically close the listing.
- **Independent trade threads**: Each request has its own conversation, status, and completion flags.
- **Post-complete owner decision**: After a trade finishes (both players mark complete), the owner chooses **Keep listing open** or **Close listing**. Closing stamps the decision on completed trades so the inbox stops prompting.
- **Selective close scope**: Closing a listing declines pending requests and cancels accepted trades that neither player has marked complete. Accepted trades where one player has already marked complete stay open so that meet can finish.
- **Expiry and board cap**: Listings expire 7 days after creation and leave public browse, while existing accepted trades can still complete. Owners are capped at 12 concurrent active, unexpired listings on the board (enforced under a database lock; see [Concurrency control](CONCURRENCY.md)).
- **Counterparty continuity**: If a buyer leaves the platform mid-meet after completion has started, that trade resolves without locking the seller's listing for other buyers.

```mermaid
flowchart LR
  L["Reusable listing (active)"] --> A["Trade A: accepted"]
  L --> B["Trade B: accepted"]
  L --> C["Trade C: pending"]
  A --> D["Both players complete"]
  D --> E{"Owner decision"}
  E -->|"Keep listing open"| L
  E -->|"Close listing"| F["Listing locked; pending declined, unstarted accepted cancelled"]
```

![My Trades grouped inbox showing one listing expanded into two independent conversations with different states](../screenshots/02-my-trades-grouped-inbox.png)
*One listing (`Listing #E083`) with two independent conversations—one accepted and active in chat, one still pending—alongside another listing awaiting a post-complete decision.*

![Completed trade conversation showing Keep listing open and Close listing owner controls](../screenshots/03-trade-keep-or-close.png)
*After both players mark a trade complete, chat closes and the owner decides whether to keep the listing open for more meets or close it.*

## Consequences and tradeoffs

Allowing parallel meets changed the entire surrounding workflow, not only the database schema:

- **Inbox grouping and perspective**: Each conversation needed its own status, actions, and "You give" / "You receive" perspective labels, grouped under the listing so multiple requests for the same offer remain distinguishable.
- **One-sided completion stall settlement**: Because trades happen in-game, one player can mark a trade complete while the other never returns. After 12 hours, a one-sided accepted trade becomes eligible for `settle_stalled_trade`, which marks it completed without affecting sibling trades on the same listing.
- **Load-time settlement tradeoff**: Settlement runs when an inbox page containing an eligible trade is loaded, rather than via a continuously running background job. That keeps infrastructure simple, at the cost of settling lazily on read instead of at the exact 12-hour mark. Repeating a completion call does not move the trade's timestamp, so a repeat action cannot reset the 12-hour clock.

## Coverage in the private repository

The application repository includes manually run staging Playwright scenarios covering two requesters on one listing, concurrent accepts, and duplicate pending-request rejection, alongside Vitest tests for inbox derivation and database regressions for keep-open, close, and repeat-complete stall-clock behavior. These are listed as existing coverage, not a claim that the suite was freshly run for this showcase.
