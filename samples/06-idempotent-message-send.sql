-- Source excerpt from send_trade_message.
-- Input checks, participant/snapshot validation, ACLs, and trigger definitions omitted.

  -- Step 1: acquire participant board advisory locks in deterministic profile-id order.
  FOR v_profile_id IN
    SELECT DISTINCT pid
    FROM unnest(ARRAY[v_locked_actor, v_initiator, v_recipient]) AS pid
    WHERE pid IS NOT NULL
    ORDER BY pid
  LOOP
    PERFORM pg_advisory_xact_lock(hashtextextended(v_profile_id::text, 0));
  END LOOP;

  -- Step 2: lock the listing row, then Step 3: lock the trade row.
  PERFORM l.id
  FROM public.trade_listings l
  WHERE l.id = v_listing_id
  ORDER BY l.id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'lootlink_listing_not_found' USING ERRCODE = 'P0001';
  END IF;

  SELECT t.*
    INTO v_trade
  FROM public.trades t
  WHERE t.id = p_trade_id
  ORDER BY t.id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'lootlink_trade_not_found' USING ERRCODE = 'P0001';
  END IF;

  -- Participant and snapshot checks omitted.

  -- Idempotent same-UUID retry: return the existing row before INSERT so
  -- neither a duplicate message nor a second Realtime notification is emitted.
  SELECT m.*
    INTO v_existing
  FROM public.trade_messages m
  WHERE m.id = p_message_id;

  IF FOUND THEN
    IF v_existing.trade_id IS DISTINCT FROM p_trade_id
       OR v_existing.user_id IS DISTINCT FROM v_actor THEN
      RAISE EXCEPTION 'lootlink_message_conflict' USING ERRCODE = 'P0001';
    END IF;

    IF v_trade.status NOT IN ('pending', 'accepted') THEN
      RAISE EXCEPTION 'lootlink_terminal_trade'
        USING ERRCODE = 'P0001', DETAIL = v_trade.status;
    END IF;

    RETURN v_existing;
  END IF;

  IF v_trade.status NOT IN ('pending', 'accepted') THEN
    RAISE EXCEPTION 'lootlink_terminal_trade'
      USING ERRCODE = 'P0001', DETAIL = v_trade.status;
  END IF;

  BEGIN
    INSERT INTO public.trade_messages (id, trade_id, user_id, message)
    VALUES (p_message_id, p_trade_id, v_actor, p_message)
    RETURNING * INTO v_message;
  EXCEPTION
    WHEN unique_violation THEN
      RAISE EXCEPTION 'lootlink_message_conflict' USING ERRCODE = 'P0001';
  END;

  RETURN v_message;
