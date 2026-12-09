-- Preserve existing research, but require its owner to read it.
ALTER TABLE public.research_sessions
  ALTER COLUMN is_public SET DEFAULT FALSE,
  ADD COLUMN guest_owner_hash TEXT,
  ADD CONSTRAINT research_sessions_guest_owner_check CHECK (
    guest_owner_hash IS NULL OR (
      user_id IS NULL AND guest_owner_hash ~ '^[0-9a-f]{64}$'
    )
  ),
  DROP CONSTRAINT research_sessions_user_id_fkey,
  ADD CONSTRAINT research_sessions_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES public.user_profiles(id) ON DELETE CASCADE;

CREATE INDEX idx_research_sessions_guest_owner
  ON public.research_sessions (guest_owner_hash, updated_at DESC)
  WHERE guest_owner_hash IS NOT NULL;

UPDATE public.research_sessions SET is_public = FALSE WHERE is_public = TRUE;

-- Historical demand-driven leads may contain private user research context.
UPDATE public.discovery_queries
SET status = 'paused', updated_at = now()
WHERE query_variant_type = 'user_search_gap' AND status = 'active';

-- During deployment, normalize writes from the previous app version as well.
CREATE FUNCTION public.keep_research_session_private()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.is_public := FALSE;
  RETURN NEW;
END;
$$;

CREATE TRIGGER keep_research_session_private
  BEFORE INSERT OR UPDATE OF is_public ON public.research_sessions
  FOR EACH ROW EXECUTE FUNCTION public.keep_research_session_private();

REVOKE EXECUTE ON FUNCTION public.keep_research_session_private()
  FROM PUBLIC, anon, authenticated;

DROP POLICY "research_sessions_select" ON public.research_sessions;
DROP POLICY "research_sessions_owner_modify" ON public.research_sessions;
DROP POLICY "research_turns_select" ON public.research_turns;
DROP POLICY "intelligence_briefings_select" ON public.intelligence_briefings;
-- Read through the application so ownership and current source availability are checked.

-- The account API enforces token scopes, expiry, revocation, and audit logging.
DROP POLICY "api_tokens_crud_own" ON public.api_tokens;

-- Only the server may use operational RPCs that bypass table policies.
REVOKE EXECUTE ON FUNCTION
  public.lease_next_jobs(TEXT, INTEGER, INTEGER),
  public.consume_quota(TEXT, TEXT, INTEGER),
  public.propagate_post_tombstone(TEXT, TEXT, TEXT, UUID),
  public.propagate_profile_tombstone(TEXT, TEXT, TEXT, UUID)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.lease_next_jobs(TEXT, INTEGER, INTEGER),
  public.consume_quota(TEXT, TEXT, INTEGER),
  public.propagate_post_tombstone(TEXT, TEXT, TEXT, UUID),
  public.propagate_profile_tombstone(TEXT, TEXT, TEXT, UUID)
  TO service_role;

-- Commit the session summary and turn together; a stale follow-up must be retried.
CREATE FUNCTION public.save_research_turn(p_session JSONB, p_turn JSONB)
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  incoming_session public.research_sessions := jsonb_populate_record(NULL::public.research_sessions, p_session);
  incoming_turn public.research_turns := jsonb_populate_record(NULL::public.research_turns, p_turn);
BEGIN
  IF incoming_session.id IS NULL OR incoming_turn.session_id IS DISTINCT FROM incoming_session.id
    OR incoming_turn.turn_index IS NULL OR incoming_turn.turn_index < 1 THEN
    RAISE EXCEPTION 'Invalid research turn' USING ERRCODE = '22023';
  END IF;

  IF incoming_turn.turn_index = 1 THEN
    INSERT INTO public.research_sessions (
      id, user_id, guest_owner_hash, share_slug, title, initial_objective,
      business_context, turn_count, total_verified_sources, latest_summary, updated_at
    ) VALUES (
      incoming_session.id, incoming_session.user_id, incoming_session.guest_owner_hash,
      incoming_session.share_slug, incoming_session.title, incoming_session.initial_objective,
      incoming_session.business_context, incoming_turn.turn_index,
      incoming_session.total_verified_sources, incoming_session.latest_summary,
      incoming_session.updated_at
    );
  ELSE
    UPDATE public.research_sessions s
    SET business_context = incoming_session.business_context,
        turn_count = incoming_turn.turn_index,
        total_verified_sources = incoming_session.total_verified_sources,
        latest_summary = incoming_session.latest_summary,
        updated_at = incoming_session.updated_at
    WHERE s.id = incoming_session.id
      AND s.user_id IS NOT DISTINCT FROM incoming_session.user_id
      AND s.guest_owner_hash IS NOT DISTINCT FROM incoming_session.guest_owner_hash
      AND s.turn_count = incoming_turn.turn_index - 1;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Research session changed' USING ERRCODE = '40001';
    END IF;
  END IF;

  INSERT INTO public.research_turns SELECT (incoming_turn).*;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.save_research_turn(JSONB, JSONB)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.save_research_turn(JSONB, JSONB) TO service_role;
