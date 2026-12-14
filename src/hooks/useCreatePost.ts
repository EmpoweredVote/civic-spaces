import { useMutation, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import type { CreatePostInput } from '../lib/validators'
import { isSyntheticUserId, DEV_REFUSE_WRITES, devRefusedWriteError } from '../lib/devMockData'
import { TestAccountWriteError } from '../lib/writeErrors'
import { noteWriteError } from '../lib/writeRefusal'

/**
 * Create a post, and show it only once the database has it.
 *
 * 🔴 Not optimistic. This used to insert a temporary "You" post into the feed before
 * the request returned and roll it back on failure — a post that looked saved, then
 * vanished. Now the feed is refreshed from the server after the insert succeeds, and
 * the composer opens the saved post by its real id. Nothing is shown that was not saved.
 */
export function useCreatePost(sliceId: string, userId: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({ title, body }: CreatePostInput) => {
      // Dev-only (?refusewrites=1), dropped from a build. First, or `dev-guest`
      // refuses below and the refusal path is unreachable on a fresh clone.
      if (DEV_REFUSE_WRITES) {
        const refusal = devRefusedWriteError()
        noteWriteError(refusal)
        throw refusal
      }
      // The local test id has no session and fixture slice ids: refuse, send nothing.
      if (isSyntheticUserId(userId)) throw new TestAccountWriteError()
      const { data, error } = await supabase
        .schema('civic_spaces')
        .from('posts')
        .insert({ slice_id: sliceId, user_id: userId, title, body })
        .select('id')
        .single()

      // 🔴 Recorded HERE, not in the composer. A 42501 means the database refuses
      // this member's writes, and the shell has to stop offering a composer it can
      // only refuse again — see src/lib/writeRefusal.ts. The composer still shows
      // the error; this is what closes the door behind it.
      if (error) {
        noteWriteError(error)
        throw error
      }
      return data as { id: string }
    },

    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['boosted-feed', sliceId] }),
  })
}
