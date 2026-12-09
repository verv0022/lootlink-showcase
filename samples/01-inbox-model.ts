/* Source excerpt from the My Trades inbox adapter; surrounding types and helpers omitted. */

export function buildConversationInbox({
  trades,
  listings,
  referenceTimeMs = Date.now(),
}: {
  trades: ConversationTrade[];
  listings: TradeListing[];
  /** Same clock My Trades uses for expiry labels. */
  referenceTimeMs?: number;
}): ConversationInbox {
  const decisionTradeIds = findListingDecisionTradeIds(trades);
  const listingsById = new Map(listings.map((listing) => [listing.id, listing]));

  const conversations: Conversation[] = [];

  trades.forEach((trade) => {
    const needsListingDecision = decisionTradeIds.has(trade.id);
    const isLive =
      trade.status === TradeStatus.PENDING || trade.status === TradeStatus.ACCEPTED;
    const isDeclined = trade.status === TradeStatus.DECLINED;
    if (!isLive && !needsListingDecision && !isDeclined) return;

    const shopListing = listingsById.get(trade.listingId);
    const expiresAt = shopListing?.expiresAt ?? trade.listing?.expiresAt ?? null;
    const listingExpired = isListingExpired(expiresAt, referenceTimeMs);
    // The trade payload includes the listing even when it has left My Listings.
    const listingLocked = isListingLocked(trade.listing?.status ?? shopListing?.status);
    if (listingExpired && (isDeclined || trade.status === TradeStatus.PENDING)) return;
    if (listingLocked && isDeclined) return;

    const actions = deriveConversationActions(trade, needsListingDecision, {
      listingExpired,
    });

    const listing = trade.listing;
    const latest = lastMessage(trade);

    conversations.push({
      trade,
      direction: trade.isInitiator ? "outgoing" : "incoming",
      listingId: trade.listingId,
      listing: trade.isInitiator ? null : (listingsById.get(trade.listingId) ?? null),
      otherUserId: trade.isInitiator ? trade.recipientId : trade.initiatorId,
      youGive: listing ? (trade.isInitiator ? listing.requesting : listing.offering) : [],
      youReceive: listing ? (trade.isInitiator ? listing.offering : listing.requesting) : [],
      statusLabel: conversationStatusLabel(trade, actions),
      preview: conversationPreview(trade),
      previewTime: latest?.createdAtFormatted || trade.createdAt,
      needsYou:
        actions.canAcceptOrDecline || actions.canMarkComplete || actions.needsListingDecision,
      canChat: isLive,
      actions,
    });
  });

  return {
    conversations,
    listingGroups: groupConversationsByListing(
      conversations.filter((conversation) => conversation.direction === "incoming")
    ),
    sentListingGroups: groupConversationsByListing(
      conversations.filter((conversation) => conversation.direction === "outgoing")
    ),
    needsYouCount: conversations.filter((conversation) => conversation.needsYou).length,
  };
}
