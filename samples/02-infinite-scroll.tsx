/* Source excerpt from the TradeInbox scroll sentinel; surrounding imports omitted. */

export function TradeListScrollSentinel({
  root,
  hasMore,
  isLoadingMore,
  onLoadMore,
  loadMoreError,
  loadingLabel = "Loading older trades…",
}: {
  root?: HTMLElement | null;
  hasMore: boolean;
  isLoadingMore: boolean;
  onLoadMore: () => void;
  loadMoreError?: boolean;
  loadingLabel?: string;
}) {
  const sentinelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || !hasMore) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !isLoadingMore && !loadMoreError) {
          onLoadMore();
        }
      },
      { root: root ?? null, rootMargin: "240px 0px" }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, isLoadingMore, loadMoreError, onLoadMore, root]);

  if (!hasMore && !isLoadingMore && !loadMoreError) return null;

  return (
    <div className="px-1 py-2">
      <div ref={sentinelRef} className="h-px w-full" aria-hidden />
      {isLoadingMore && (
        <p className="text-center text-xs text-muted-foreground">{loadingLabel}</p>
      )}
      {loadMoreError && !isLoadingMore && (
        <Button type="button" variant="outline" size="sm" className="w-full" onClick={onLoadMore}>
          Couldn&apos;t load older trades. Try again
        </Button>
      )}
    </div>
  );
}
