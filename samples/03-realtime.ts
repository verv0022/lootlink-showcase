/* Source excerpt from the trade realtime chat hook; auth setup, retries, and cleanup omitted. */

      const newChannel = supabase.channel(tradeRealtimeTopic(tradeId), {
        config: { private: true },
      });
      joinedChannel = newChannel;
      channelRef.current = newChannel;
      joining = false;

      newChannel
        .on("broadcast", { event: EVENT_MESSAGE_TYPE }, (payload) => {
          if (!isCurrentChannel(newChannel)) {
            return;
          }

          const receivedMessage = (payload.payload ?? {}) as BroadcastPayload;

          // A client-originated payload names its sender and is already on that
          // screen. Database pings carry only the message id, so both
          // participants refetch instead of rendering the payload.
          if (receivedMessage.user?.id === currentUserProfileId) {
            return;
          }

          // The payload is not a saved message. Reload from the server.
          onRemoteBroadcastRef.current?.();
        })
        .subscribe((status, err) => {
          if (!isCurrentChannel(newChannel)) {
            return;
          }
          subscribedRef.current = status === "SUBSCRIBED";
          setSubscribed(status === "SUBSCRIBED");

          if (status === "SUBSCRIBED") {
            // The database already notified peers. This load covers anything
            // sent before the socket joined, including after a reconnect.
            onRemoteBroadcastRef.current?.();
            return;
          }

          // Transient CHANNEL_ERROR / TIMED_OUT retry handling omitted.
        });
