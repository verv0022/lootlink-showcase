# UX decisions

LootLink helps players coordinate trades that happen outside the app in *ARC Raiders*. These choices address the clarity and feedback players need while several conversations and trade states are active. They describe design intent and implemented behavior—not measured user-research outcomes or a formal accessibility certification.

## Group conversations by listing

**Problem:** One reusable listing can attract several requests, making a flat list of conversations hard to tie back to the items being exchanged.

**Design:** My Trades groups incoming and outgoing conversations under their listing, with expandable clusters and local filters (All, Sent, Received, Declined). Selecting a conversation displays its trade context beside the chat while keeping each request's status independent. Declined threads remain attached to their listing rather than vanishing out of context. Short display codes (`Listing #XXXX`) are display-only; grouping uses the underlying listing ID so truncated codes never merge unrelated listings.

**Tradeoff:** Grouping adds one level of hierarchy to scan and expand. Keeping declined threads visible under their listing preserves context until the listing closes or expires, at the cost of a slightly taller list.

![My Trades desktop split view with listing-grouped inbox and active chat thread](../screenshots/02-my-trades-grouped-inbox.png)

## Keep a trade visible while the other player finishes

**Problem:** Exchanges happen in-game, so one player often marks a trade complete before the other confirms. Archiving the thread immediately would cut off coordination mid-handoff.

**Design:** After one player marks a trade complete, the conversation stays in both inboxes with chat still open and a waiting status communicating whose turn it is. Once both sides mark complete, the owner is prompted to **Keep listing open** or **Close listing**.

**Tradeoff:** Holding an intermediate one-sided state adds status copy and requires a safety valve when the second player never returns—handled by 12-hour load-time settlement (see [Listing lifecycle](LISTING_LIFECYCLE.md)).

## Confirm actions with consequences

**Problem:** Declining a request, cancelling an active trade, or closing a listing can affect multiple counterparties at once.

**Design:** Consequential actions route through a shared, Promise-based confirmation queue (`useConfirm()` backed by Radix `AlertDialog`) so only one decision is presented at a time. When closing a listing, the confirmation copy explicitly summarizes how many pending requests and unstarted in-progress trades will end—while preserving accepted meets where a player has already marked completion. See [`04-confirm-queue.tsx`](../samples/04-confirm-queue.tsx).

**Tradeoff:** Adding a confirmation step introduces friction, so it is reserved for actions with meaningful impact rather than routine navigation.

## Adapt the inbox workflow for smaller screens

**Problem:** A listing-grouped inbox and an active chat thread compete for limited space on a phone.

**Design:** Below desktop breakpoints, My Trades switches from a split view to a focused list-or-conversation flow with a back button, collapsible header/item details, and visual-viewport adjustment when the mobile keyboard opens. Listing clusters expose `aria-expanded` / `aria-controls`, and selected conversation rows expose `aria-current`.

**Tradeoff:** Moving between conversations requires an extra tap on phones. These implementation details support responsive use, but are not presented as a completed accessibility audit.

| Mobile grouped inbox | Mobile active conversation |
| --- | --- |
| ![Mobile My Trades grouped inbox](../screenshots/06-mobile-my-trades-inbox.png) | ![Mobile trade conversation with item summary and action bar](../screenshots/07-mobile-my-trades-chat.png) |

## Give clear next steps after a trade request

**Problem:** After submitting a trade request from the marketplace, a player needs clear confirmation and a direct path to chat without losing their browsing place.

**Design:** `StartTradeDialog` manages three explicit phases (`form` → `loading` → `success`). While in flight, dismissal is blocked and focus moves to the status heading. Once the server confirms creation, the dialog offers **Go to Trade Chat** or **Continue Browsing**. If creation fails, the dialog returns to the form with all item selections and the draft message intact and focuses the error message.

**Tradeoff:** Handling loading, focus transfer, error recovery, and post-submit navigation in one modal adds client state complexity, which is covered by component tests in the private repository.

## Respond immediately in chat while preserving drafts

**Problem:** Waiting on a network round-trip before clearing the composer makes chat feel sluggish and encourages accidental double-sends.

**Design:** A synchronous ref gate blocks duplicate clicks before React re-renders. On submit, the composer clears immediately while the TanStack Query mutation appends an optimistic row to the cached thread (rolling back on error). If persistence fails, the failed text is restored **only** if the player has not already started typing a newer draft, and the client retains the original message UUID so retrying the identical message in the same conversation reuses the same server idempotency key. See [`07-chat-send-retry.ts`](../samples/07-chat-send-retry.ts).

**Tradeoff:** Immediate feedback is provisional: failures must restore state carefully without overwriting new input, and saved messages remain authoritative even if live notifications lag.

## Label exchanges from the viewer's perspective

**Problem:** A listing's "offering" and "requesting" sides mean opposite things to the listing owner and the requester, which gets confusing mid-negotiation—especially when open-request listings include proposed substitute items.

**Design:** Trade context strips reverse item arrays for each participant and label them **"You give"** and **"You receive"**, paired with unrated players shown honestly as unrated rather than given a synthetic default score.

**Tradeoff:** Perspective reversal must stay consistent across inbox rows, conversation headers, and mobile summaries, and remains a display aid rather than a substitute for server-side trade validation.

![Create listing form showing Offering items and Requesting items with Accept offers slot](../screenshots/04-create-listing.png)
*Listing creation separates offering and requesting sides and supports an open "Accept offers" slot alongside specific items.*

![Public player storefront showing active listings and reviews without exposing an Embark ID](../screenshots/05-public-storefront.png)
*Public storefront profiles surface active listings, shop bio, and completed reviews while withholding the player's in-game Embark ID until a trade is accepted.*

## Make acceptance feel responsive without leaking private identifiers early

**Problem:** Waiting for both the accept mutation and an inbox refetch created a noticeable pause after clicking Accept, yet another player's in-game Embark ID must never be exposed before server-confirmed acceptance.

**Design:** Clicking Accept updates the trade status optimistically in the inbox cache, pauses background polling while the mutation is in flight, and rolls back only that trade's status on failure without overwriting newer messages. Because the pending trade payload does not contain the other player's Embark ID, the optimistic update leaves it blank until the post-accept server response returns it.

**Tradeoff:** Optimistic acceptance briefly displays the accepted state before server confirmation; the UI disables **Mark complete** while acceptance is still pending and reconciles with a fresh inbox fetch on settle.
