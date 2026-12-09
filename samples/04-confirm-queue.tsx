/* Source excerpt from the app-wide confirmation dialog provider; Radix AlertDialog markup omitted. */

  const enqueue = useCallback(
    (options: DialogOptions) => {
      return new Promise<boolean>((resolve) => {
        const pending = { options, resolve };
        if (currentRef.current) {
          queueRef.current.push(pending);
          return;
        }
        present(pending);
      });
    },
    [present]
  );

  const finish = useCallback(
    (confirmed: boolean) => {
      const active = currentRef.current;
      if (!active) return;
      active.resolve(confirmed);
      present(queueRef.current.shift() ?? null);
    },
    [present]
  );
