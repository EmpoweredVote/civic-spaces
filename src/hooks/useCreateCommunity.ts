import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { supabase } from '../lib/supabase'
import { noteWriteError } from '../lib/writeRefusal'

export interface CreateCommunityInput {
  name: string
  slug: string
  tagline: string
  firstModerator: string
}

/**
 * Stands a community up. Super-admin only, refused in the function body.
 *
 * 🔴 `noteWriteError(error)` beside the throw, the rule every write path in this
 * app follows. A fifth write hook that skipped it would be a surface that goes on
 * offering a control the database can only refuse.
 *
 * 🔴 The server's message is shown, not swallowed and not replaced. A duplicate
 * slug, a name left blank and a first moderator who is not a member all raise
 * distinct messages, and the person filling this form is the one who can fix each
 * of them. The ONE message that is deliberately uninformative is 'forbidden',
 * which the function uses for every authorisation failure so a caller cannot
 * learn their own tier from it.
 */
export function useCreateCommunity() {
  const qc = useQueryClient()

  return useMutation({
    mutationFn: async (input: CreateCommunityInput): Promise<string> => {
      const { data, error } = await supabase
        .schema('civic_spaces')
        .rpc('create_community', {
          p_name: input.name.trim(),
          p_slug: input.slug.trim(),
          p_tagline: input.tagline.trim(),
          p_first_moderator: input.firstModerator,
        })

      if (error) {
        noteWriteError(error)
        throw error
      }
      return data as string
    },
    onSuccess: (_id, input) => {
      void qc.invalidateQueries({ queryKey: ['admin-communities'] })
      toast.success(`${input.name.trim()} is live`)
    },
    onError: (error: unknown) => {
      const message =
        error instanceof Error ? error.message : 'The community could not be created.'
      toast.error(message)
    },
  })
}
