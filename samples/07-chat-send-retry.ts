/*
 * Source excerpt from the client chat-send helper.
 * A retry UUID is reused only for the same body, trade, and sender so a lost
 * response cannot attach a different message to an earlier row.
 */

export type ChatSendRetry = {
  messageId: string;
  content: string;
  tradeId: string;
  profileId: string;
};

export type ResolveChatSendAttemptInput = {
  inFlight: boolean;
  draft: string;
  maxLength: number;
  tradeId: string;
  profileId: string;
  retry: ChatSendRetry | null;
  createId: () => string;
};

export type ResolveChatSendAttemptResult =
  | { ok: false }
  | { ok: true; content: string; messageId: string };

/** Begin a send only when idle and the draft is nonempty. Reuse the retry UUID for the same logical message. */
export function resolveChatSendAttempt(
  input: ResolveChatSendAttemptInput
): ResolveChatSendAttemptResult {
  if (input.inFlight) return { ok: false };

  const content = input.draft.trim().slice(0, input.maxLength);
  if (!content) return { ok: false };

  const retry = input.retry;
  const messageId =
    retry &&
    retry.tradeId === input.tradeId &&
    retry.profileId === input.profileId &&
    retry.content === content
      ? retry.messageId
      : input.createId();

  return { ok: true, content, messageId };
}

/** Keep text typed during an outstanding send; restore the failed body only if the field is empty. */
export function draftAfterPersistFailure(currentDraft: string, failedContent: string): string {
  return currentDraft.trim() ? currentDraft : failedContent;
}

/**
 * Confirmed history wins. Optimistic copies of those ids, and repeated optimistic
 * ids, are dropped so a refetch cannot render the same message twice.
 */
export function withoutDuplicateMessageIds<T extends { id: string }>(
  confirmed: readonly T[],
  optimistic: readonly T[]
): T[] {
  const seen = new Set(confirmed.map((message) => message.id));
  const pendingOnly = optimistic.filter((message) => {
    if (seen.has(message.id)) return false;
    seen.add(message.id);
    return true;
  });
  return [...confirmed, ...pendingOnly];
}
