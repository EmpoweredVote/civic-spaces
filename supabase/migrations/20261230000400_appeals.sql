-- ============================================================================
-- Appeals — Phase 20-02, plan 3 task 5
-- 2026-12-30
--
-- Goal 3: "A person removed from a community, or whose post is removed, is TOLD
-- WHY and can APPEAL TO EV." The notification was task 2's half; this is the
-- other one.
--
-- Design: docs/superpowers/specs/2026-12-29-community-consoles-and-governance-design.md §8.4, §8.5
-- Depends on: 20261230000000_the_record.sql, 20261230000100_community_removal.sql
--
-- 🔴 IT LANDS IN THE QUEUE WE ALREADY HAVE (§8.4), not a second surface: an
--    appeal is an item in get_mod_queue alongside a flag, with its own type.
--    A platform moderator who is not a super-admin needs it without needing the
--    rest of the admin route.
--
-- 🔴 `my_moderation_action` EXISTS BECAUSE THE SUBJECT CANNOT READ THEIR OWN
--    REMOVAL. action_log's only SELECT policy is `action_log_select_moderator`,
--    so the appeal page would otherwise have nothing to show the person it is
--    for. It returns ONE row, only to that action's subject, and only for the
--    two removal actions.
--
-- 🔴 ONE APPEAL PER ACTION — `UNIQUE (action_log_id)`. Not one per appellant and
--    not one per attempt: a second appeal on the same removal is a queue the two
--    platform moderators cannot work, and a second uphold would write a
--    membership row that is already there.
--
-- 🔴 THE QUEUE IS ADMIN REACH TOO, AND IT IS ALREADY OPEN (C7, measured).
--    get_mod_queue joins flags to content with NO slice scoping, so a flagged
--    post inside a private community already surfaces its body to any platform
--    moderator — unlogged and unlabelled. Chris's tier split puts flags with
--    platform moderators ON PURPOSE, so the fix is not to restrict it: LABEL the
--    item with its community and LOG the read, the same way §8.5 logs an admin
--    opening one. Unlogged, the invitation card's "EV admins" is true and
--    anti-goal 3 is false at the same time.
--
-- 🔑 THE QUEUE READ IS LOGGED ONCE PER MODERATOR PER COMMUNITY PER UTC DAY.
--    §8.5 asks for one trail row per call; useModQueue POLLS EVERY 30 SECONDS,
--    so "every row" there is 2,880 rows a day per moderator and buries the
--    removals the trail exists to show. The de-duplication is an IF NOT EXISTS
--    inside the function, not a unique index: two concurrent polls racing it
--    write two rows, which is a harmless duplicate log line, while an index on a
--    now()-derived expression is not IMMUTABLE and cannot be built at all.
--    Admin reads through the four mirrors (task 7) DO keep every row.
--
-- ⚠ get_mod_queue BECOMES VOLATILE. A STABLE function cannot INSERT, and the
--   logging is the point. Its authority check is unchanged: is_moderator() or
--   `forbidden`.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. The table.
-- ---------------------------------------------------------------------------
CREATE TABLE civic_spaces.appeals (
    id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    action_log_id uuid        NOT NULL UNIQUE
                              REFERENCES civic_spaces.action_log(id) ON DELETE CASCADE,
    appellant_id  text        NOT NULL,
    statement     text,
    status        text        NOT NULL DEFAULT 'pending'
                              CHECK (status IN ('pending', 'upheld', 'rejected')),
    decided_by    text,
    decided_at    timestamptz,
    decision_note text,
    created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_appeals_pending ON civic_spaces.appeals (created_at) WHERE status = 'pending';

COMMENT ON TABLE civic_spaces.appeals IS
  'One appeal per moderation action (UNIQUE action_log_id). Filed by the subject of the action; decided by a platform moderator. An upheld appeal REVERSES the removal — see uphold_appeal.';

-- 🔴 RLS, one policy, and no write policy at all — the slice_members pattern,
--    where the ABSENCE is the gate. Every write goes through a DEFINER.
ALTER TABLE civic_spaces.appeals ENABLE ROW LEVEL SECURITY;

CREATE POLICY appeals_select_own ON civic_spaces.appeals
  FOR SELECT TO authenticated
  USING (appellant_id = civic_spaces.current_user_id());

REVOKE ALL ON civic_spaces.appeals FROM PUBLIC, anon;
GRANT SELECT ON civic_spaces.appeals TO authenticated;

-- ---------------------------------------------------------------------------
-- 2. What the subject of a removal may read about it.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION civic_spaces.my_moderation_action(p_action_log_id uuid)
RETURNS TABLE (
  entry_id       uuid,
  action         text,
  community_name text,
  reason_label   text,
  reason_note    text,
  created_at     timestamptz,
  appeal_status  text,
  decision_note  text,
  -- 🔴 WHICH OF THE TWO READERS THIS IS. The subject and the overruled
  --    moderator both reach this function and the page must not tell the second
  --    one that THEY were removed. Decided here, under current_user_id(), never
  --    inferred by the client from an id it holds.
  viewer_is_subject boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller text := civic_spaces.current_user_id();
BEGIN
  RETURN QUERY
  SELECT
    al.id,
    al.action,
    c.name,
    mr.label,
    al.notes,
    al.created_at,
    ap.status,
    ap.decision_note,
    (al.action = 'community_remove_member' AND al.target_id = v_caller)
      OR (al.action = 'community_remove_post' AND p.user_id = v_caller)
  FROM civic_spaces.action_log al
  LEFT JOIN civic_spaces.communities c         ON c.id  = al.community_id
  LEFT JOIN civic_spaces.moderation_reasons mr ON mr.key = al.reason_key
  LEFT JOIN civic_spaces.appeals ap            ON ap.action_log_id = al.id
  LEFT JOIN civic_spaces.posts p               ON p.id::text = al.target_id
                                              AND al.target_type = 'post'
  WHERE al.id = p_action_log_id
    AND al.action IN ('community_remove_post', 'community_remove_member')
    -- 🔴 THE SUBJECT, OR THE MODERATOR WHOSE ACTION IT WAS, AND NOBODY ELSE.
    --
    --    The subject is obvious: for a member removal the target_id, for a post
    --    removal the post's author.
    --
    --    The moderator arm is NOT a convenience. uphold_appeal sends them a
    --    `moderation_reversed` notification, and §8.4 is explicit about why:
    --    "being reversed without being told is the thing that makes a moderator
    --    stop trusting the system they are volunteering inside." That
    --    notification routes HERE. Without this arm it landed them on a page
    --    reading "There is nothing here to appeal", and the decision note -- the
    --    one thing the queue's own confirm copy promises them -- was on screen
    --    nowhere.
    --
    --    ⚠ It discloses nothing new: it is their own action, and the decision
    --      note is the explanation they were promised. The appellant's statement
    --      is NOT returned by this function to anyone.
    AND (
      (al.action = 'community_remove_member' AND al.target_id = v_caller)
      OR (al.action = 'community_remove_post' AND p.user_id = v_caller)
      OR al.moderator_id = v_caller
    );
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. Filing one.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION civic_spaces.file_appeal(
    p_action_log_id uuid,
    p_statement     text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller    text := civic_spaces.current_user_id();
  v_subject   boolean;
  v_action    text;
  v_appeal_id uuid;
BEGIN
  IF NOT connect.caller_may_write() THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  SELECT al.action,
         (al.action = 'community_remove_member' AND al.target_id = v_caller)
           OR (al.action = 'community_remove_post'
               AND EXISTS (SELECT 1 FROM civic_spaces.posts p
                            WHERE p.id::text = al.target_id AND p.user_id = v_caller))
    INTO v_action, v_subject
    FROM civic_spaces.action_log al
   WHERE al.id = p_action_log_id;

  IF v_action IS NULL
     OR v_action NOT IN ('community_remove_post', 'community_remove_member')
     OR NOT v_subject THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  -- An action already reversed has nothing left to appeal. A NAMED error: the
  -- appellant is the one person entitled to know this, and it is good news.
  IF EXISTS (
    SELECT 1 FROM civic_spaces.appeals a
     WHERE a.action_log_id = p_action_log_id AND a.status = 'upheld'
  ) THEN
    RAISE EXCEPTION 'that removal has already been reversed';
  END IF;

  INSERT INTO civic_spaces.appeals (action_log_id, appellant_id, statement)
  VALUES (p_action_log_id, v_caller, NULLIF(btrim(COALESCE(p_statement, '')), ''))
  RETURNING id INTO v_appeal_id;

  RETURN v_appeal_id;
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. The queue: flags and appeals, labelled by community, and logged.
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS civic_spaces.get_mod_queue(text, text);

CREATE OR REPLACE FUNCTION civic_spaces.get_mod_queue(
  p_status   text DEFAULT 'pending',
  p_category text DEFAULT NULL
)
RETURNS TABLE (
  item_type        text,
  content_id       text,
  content_type     text,
  body             text,
  title            text,
  author_id        text,
  post_created_at  timestamptz,
  flag_count       bigint,
  flag_categories  text[],
  first_flagged_at timestamptz,
  priority         text,
  community_id     uuid,
  community_name   text,
  appeal_id        uuid,
  appellant_name   text,
  appeal_statement text,
  reason_label     text
)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller text := civic_spaces.current_user_id();
  r        record;
BEGIN
  IF NOT civic_spaces.is_moderator() THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  -- 🔴 LOG THE READ FIRST, once per community per UTC day. Before the rows, so a
  --    client that abandons the request mid-stream has still left the trace.
  FOR r IN
    SELECT DISTINCT c.id
      FROM civic_spaces.flags f
      JOIN civic_spaces.posts p   ON p.id::text = f.content_id AND f.content_type = 'post'
      JOIN civic_spaces.communities c ON c.slice_id = p.slice_id
     WHERE f.status = p_status
    UNION
    SELECT DISTINCT c.id
      FROM civic_spaces.flags f
      JOIN civic_spaces.replies rp ON rp.id::text = f.content_id AND f.content_type = 'reply'
      JOIN civic_spaces.posts p    ON p.id = rp.post_id
      JOIN civic_spaces.communities c ON c.slice_id = p.slice_id
     WHERE f.status = p_status
    UNION
    SELECT DISTINCT al.community_id
      FROM civic_spaces.appeals a
      JOIN civic_spaces.action_log al ON al.id = a.action_log_id
     WHERE a.status = 'pending' AND al.community_id IS NOT NULL
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM civic_spaces.action_log l
       WHERE l.moderator_id = v_caller
         AND l.action = 'queue_read'
         AND l.target_id = r.id::text
         AND l.created_at >= date_trunc('day', now())
    ) THEN
      INSERT INTO civic_spaces.action_log (moderator_id, action, target_type, target_id, community_id)
      VALUES (v_caller, 'queue_read', 'community', r.id::text, r.id);
    END IF;
  END LOOP;

  RETURN QUERY
  WITH content AS (
    SELECT p.id::text AS cid, 'post'::text AS ctype, p.body, p.title,
           p.user_id AS author_id, p.created_at, p.slice_id
      FROM civic_spaces.posts p WHERE NOT p.is_deleted
    UNION ALL
    SELECT rp.id::text, 'reply'::text, rp.body, NULL::text,
           rp.user_id, rp.created_at, p.slice_id
      FROM civic_spaces.replies rp
      JOIN civic_spaces.posts p ON p.id = rp.post_id
     WHERE NOT rp.is_deleted
  ),
  flag_items AS (
    SELECT
      'flag'::text        AS item_type,
      f.content_id,
      f.content_type,
      c.body,
      c.title,
      c.author_id,
      c.created_at        AS post_created_at,
      COUNT(f.id)         AS flag_count,
      ARRAY_AGG(DISTINCT f.category) AS flag_categories,
      MIN(f.created_at)   AS first_flagged_at,
      CASE WHEN COUNT(f.id) >= 5 THEN 'high'::text ELSE 'normal'::text END AS priority,
      com.id              AS community_id,
      com.name            AS community_name,
      NULL::uuid          AS appeal_id,
      NULL::text          AS appellant_name,
      NULL::text          AS appeal_statement,
      NULL::text          AS reason_label
    FROM civic_spaces.flags f
    JOIN content c ON c.cid = f.content_id AND c.ctype = f.content_type
    LEFT JOIN civic_spaces.communities com ON com.slice_id = c.slice_id
    WHERE f.status = p_status
      AND (p_category IS NULL OR f.category = p_category)
    GROUP BY f.content_id, f.content_type, c.body, c.title, c.author_id, c.created_at,
             com.id, com.name
  ),
  appeal_items AS (
    SELECT
      'appeal'::text,
      al.target_id,
      CASE WHEN al.action = 'community_remove_post' THEN 'post' ELSE 'user' END,
      -- 🔑 The removed post's BODY is not re-served here. It was removed; a
      --    moderator deciding the appeal reads the REASON and the appellant's
      --    case, and restores the post if they uphold it.
      NULL::text,
      NULL::text,
      a.appellant_id,
      a.created_at,
      0::bigint,
      ARRAY[]::text[],
      a.created_at,
      'normal'::text,
      al.community_id,
      com.name,
      a.id,
      cp.display_name,
      a.statement,
      mr.label
    FROM civic_spaces.appeals a
    JOIN civic_spaces.action_log al ON al.id = a.action_log_id
    LEFT JOIN civic_spaces.communities com      ON com.id = al.community_id
    LEFT JOIN civic_spaces.connected_profiles cp ON cp.user_id = a.appellant_id
    LEFT JOIN civic_spaces.moderation_reasons mr ON mr.key = al.reason_key
    -- An appeal is only ever "pending": the filter mirrors p_status so a
    -- moderator looking at resolved flags is not also shown live appeals.
    WHERE a.status = 'pending' AND p_status = 'pending'
  )
  -- ⚠ THE SUBQUERY AND THE `q.` PREFIXES ARE NOT TIDYING. Every name in a
  --   RETURNS TABLE list is also a PL/pgSQL VARIABLE, so a bare `priority` in an
  --   ORDER BY is "column reference is ambiguous" -- and the next person's fix
  --   for that is usually to rename a column rather than to qualify it.
  SELECT q.* FROM (
    SELECT * FROM flag_items
    UNION ALL
    SELECT * FROM appeal_items
  ) q
  -- Flags first, by priority then age; appeals behind them, oldest first.
  ORDER BY q.item_type DESC,
           CASE WHEN q.priority = 'high' THEN 0 ELSE 1 END,
           q.first_flagged_at ASC;
END;
$$;

-- ---------------------------------------------------------------------------
-- 5. Grants. C5 for the two new DEFINERs; get_mod_queue is recreated, so its
--    ACL was reset by the DROP and has to be stated again.
-- ---------------------------------------------------------------------------
REVOKE EXECUTE ON FUNCTION civic_spaces.my_moderation_action(uuid) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION civic_spaces.my_moderation_action(uuid) TO authenticated;

REVOKE EXECUTE ON FUNCTION civic_spaces.file_appeal(uuid, text) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION civic_spaces.file_appeal(uuid, text) TO authenticated;

REVOKE EXECUTE ON FUNCTION civic_spaces.get_mod_queue(text, text) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION civic_spaces.get_mod_queue(text, text) TO authenticated;

DO $verify$
DECLARE
  v_sig text;
BEGIN
  FOREACH v_sig IN ARRAY ARRAY[
    'civic_spaces.my_moderation_action(uuid)',
    'civic_spaces.file_appeal(uuid, text)',
    'civic_spaces.get_mod_queue(text, text)'
  ] LOOP
    IF has_function_privilege('anon', v_sig, 'EXECUTE') THEN
      RAISE EXCEPTION 'anon can execute % — the REVOKE did not take', v_sig;
    END IF;
    IF NOT has_function_privilege('authenticated', v_sig, 'EXECUTE') THEN
      RAISE EXCEPTION 'authenticated cannot execute % — the GRANT did not take', v_sig;
    END IF;
  END LOOP;

  IF has_table_privilege('anon', 'civic_spaces.appeals', 'SELECT') THEN
    RAISE EXCEPTION 'anon can read civic_spaces.appeals';
  END IF;

  -- The queue must be VOLATILE or it cannot write its own trail row.
  IF (SELECT p.provolatile FROM pg_proc p
       WHERE p.pronamespace = 'civic_spaces'::regnamespace
         AND p.proname = 'get_mod_queue') <> 'v' THEN
    RAISE EXCEPTION 'get_mod_queue is not VOLATILE — it cannot log the read';
  END IF;
END;
$verify$;

COMMIT;
