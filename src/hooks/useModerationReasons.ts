import { useQuery } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { pickerOptions, resolveReasonLabel, type ModerationReason } from '../lib/moderationReasons'
import { MOCK_MODERATION_REASONS } from '../lib/devMockData'

/**
 * The moderation vocabulary (`civic_spaces.moderation_reasons`), read once and
 * shared by flags, removal reasons and appeals.
 *
 * 🔴 TWO HOOKS, NOT ONE WITH A FLAG, for the reason `src/lib/moderationReasons.ts`
 * explains at length: a picker and a resolver ask different questions of the same
 * rows. `useModerationReasons` offers what may be CHOSEN today and is filtered to
 * active rows; `useReasonLabels` resolves what a row was FILED under and must see
 * retired rows too. Collapsing them blanks the label on every historical row the
 * moment a category is retired, and nothing on screen would say why.
 *
 * One query backs both, so the filtering happens client-side on a list of four.
 * That is deliberate: a second request to serve a second view of four rows costs
 * more than the filter does, and the resolver needs the unfiltered set anyway.
 *
 * 🔴 The decisions live in `src/lib/moderationReasons.ts`, not here, because
 * `check:write-access` 96/97 runs under `node --experimental-strip-types` and
 * cannot import a module that pulls in React. Same reason `sliceRecord.ts` exists.
 */

const QUERY_KEY = ['moderation-reasons'] as const

async function fetchModerationReasons(): Promise<ModerationReason[]> {
  // A fresh clone has no Supabase (see CLAUDE.md, "Getting it running"), and the
  // moderation surfaces still have to render. Same switch the public hooks use.
  if (!import.meta.env.VITE_SUPABASE_URL) return MOCK_MODERATION_REASONS

  const { data, error } = await supabase
    .schema('civic_spaces')
    .from('moderation_reasons')
    .select('key, label, applies_to, sort_order, is_active')
    .order('sort_order')

  if (error) throw error

  return (data ?? []).map((row) => ({
    key: row.key as string,
    label: row.label as string,
    appliesTo: (row.applies_to as string[]) ?? [],
    sortOrder: row.sort_order as number,
    isActive: row.is_active as boolean,
  }))
}

function useReasonRows() {
  return useQuery({
    queryKey: QUERY_KEY,
    queryFn: fetchModerationReasons,
    // The vocabulary changes about never, and every moderation surface reads it.
    staleTime: 5 * 60_000,
  })
}

/** What a picker on this surface may offer today: active rows, in `sort_order`. */
export function useModerationReasons(surface: 'flag' | 'removal' | 'appeal'): {
  reasons: ModerationReason[]
  isLoading: boolean
} {
  const { data, isLoading } = useReasonRows()
  return { reasons: pickerOptions(data ?? [], surface), isLoading }
}

/**
 * Resolves a key already written to a row — retired reasons included. Returns the
 * key itself for an unknown one, so a removed category degrades to something
 * readable rather than to `undefined` on screen.
 */
export function useReasonLabels(): {
  labelFor: (key: string) => string
  isLoading: boolean
} {
  const { data, isLoading } = useReasonRows()
  return { labelFor: (key: string) => resolveReasonLabel(data ?? [], key), isLoading }
}
