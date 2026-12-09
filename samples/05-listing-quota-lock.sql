-- Source excerpt from the listing quota helper and creation function.
-- Surrounding ACL statements, item-shape helper, and unrelated functions omitted.

CREATE FUNCTION public.owner_active_listing_count(p_owner_profile_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_count integer;
BEGIN
  IF p_owner_profile_id IS NULL THEN
    RAISE EXCEPTION 'lootlink_no_profile' USING ERRCODE = 'P0001';
  END IF;

  -- Transaction-scoped advisory lock keyed to the owner profile id.
  -- Both listing creation and locked-to-active reopen call this helper
  -- before reading or mutating listings so the 12-listing cap holds under races.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_owner_profile_id::text, 0));

  SELECT count(*)::integer
    INTO v_count
  FROM public.trade_listings l
  WHERE l.user_id = p_owner_profile_id
    AND l.status = 'active'
    AND l.expires_at > now();

  RETURN v_count;
END;
$fn$;

-- Excerpt from create_owned_listing: validate item shape before acquiring
-- the advisory lock, then retry transient deadlock / serialization errors.

  IF v_mode NOT IN ('specific', 'open_requesting')
     OR NOT public.listing_items_match_mode(v_mode, v_offering, v_requesting)
  THEN
    RAISE EXCEPTION 'lootlink_invalid_listing_items' USING ERRCODE = 'P0001';
  END IF;

  FOR v_attempt IN 1..3 LOOP
    BEGIN
      SELECT p.id
        INTO v_actor_profile_id
      FROM public.profiles p
      WHERE p.user_id = p_actor_user_id;

      IF v_actor_profile_id IS NULL THEN
        RAISE EXCEPTION 'lootlink_no_profile' USING ERRCODE = 'P0001';
      END IF;

      IF public.owner_active_listing_count(v_actor_profile_id) >= 12 THEN
        RAISE EXCEPTION 'lootlink_listing_limit' USING ERRCODE = 'P0001';
      END IF;

      INSERT INTO public.trade_listings (
        user_id,
        offering_items,
        requesting_items,
        offer_mode,
        status,
        seller_note
      )
      VALUES (
        v_actor_profile_id,
        v_offering,
        v_requesting,
        v_mode,
        'active',
        nullif(btrim(p_seller_note), '')
      )
      RETURNING id INTO v_listing_id;

      RETURN v_listing_id;
    EXCEPTION
      WHEN deadlock_detected OR serialization_failure THEN
        IF v_attempt >= 3 THEN
          RAISE EXCEPTION 'lootlink_lock_retry_exhausted'
            USING ERRCODE = 'P0001',
                  DETAIL = SQLSTATE;
        END IF;
    END;
  END LOOP;
