import { useMutation } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { MOCK_APPEAL_EVIDENCE } from '../mocks/modQueue'
import type { AppealEvidence } from '../types/database'

/**
 * The removed post a platform moderator is being asked to rule on.
 *
 * 🔴 A MUTATION, AND NEVER A QUERY. `appeal_read_post` writes an `action_log`
 * row every time it is called, and that row is rendered to the whole community
 * as *"Empowered.vote read a removed post while deciding an appeal"*. A query
 * refetches on window focus and on remount, so the sentence would be false
 * about a tab somebody left open — and the rows are identical afterwards, so
 * nothing could tell the two apart. The read happens when a moderator presses
 * the control and at no other moment. `check:write-access` 125 pins this.
 *
 * 🔑 NO CACHE INVALIDATION. Reading changes nothing a cache here holds. The one
 * thing it does change is the community's History, which this moderator is not
 * looking at and does not belong to.
 *
 * 🔴 Why this hook exists at all: until 20-03 the ONLY path that served a
 * removed post's words was `useThread`'s `.select('*')` — any member of the
 * community, with the link, unchecked and unlogged — while the feed RPCs, the
 * four public RPCs, the admin mirrors and the appeal branch of `get_mod_queue`
 * all withheld them. The person with a decision to make was the one person who
 * could not look. Closing the member half is its own piece: see
 * `docs/superpowers/specs/2026-12-30-reading-removed-content-design.md` §7.
 */
export function useAppealEvidence() {
  return useMutation<AppealEvidence | null, Error, string>({
    mutationFn: async (appealId: string) => {
      // 🔴 BY ID, not unconditionally. A fixture that answers whatever it is
      //    asked is a fixture that cannot show the harness a wrong answer —
      //    the deferred minor from plan 3, where useModerationAction's fixture
      //    branch ignores its argument and so hid a real finding.
      if (!import.meta.env.VITE_SUPABASE_URL) {
        return MOCK_APPEAL_EVIDENCE[appealId] ?? null
      }

      const { data, error } = await supabase
        .schema('civic_spaces')
        .rpc('appeal_read_post', { p_appeal_id: appealId })

      if (error) throw error

      const row = ((data ?? []) as Record<string, unknown>[])[0]
      // 🔑 NO ROW IS A REAL ANSWER, not an error: the post is gone from the
      //    table entirely. The card says so rather than showing an empty block.
      if (!row) return null
      return {
        postId: row.post_id as string,
        title: (row.title as string | null) ?? null,
        body: row.body as string,
        createdAt: row.created_at as string,
      }
    },
  })
}
