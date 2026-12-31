import { useQueryClient } from '@tanstack/react-query'
import { useMemberChannel } from './useMemberChannel'
import { isMockSliceId } from '../lib/devMockData'

export function useRealtimeInvalidation(sliceId: string | null) {
  const queryClient = useQueryClient()

  // Fixture slices have no rows to watch, and their join fails the slice_id filter check.
  // useMemberChannel opens nothing without a member token (src/lib/realtimeAuth.ts).
  useMemberChannel(
    sliceId && !isMockSliceId(sliceId)
      ? { name: `feed-${sliceId}`, table: 'posts', filter: `slice_id=eq.${sliceId}` }
      : null,
    () => {
      queryClient.invalidateQueries({ queryKey: ['feed', sliceId] })
    },
  )
}
