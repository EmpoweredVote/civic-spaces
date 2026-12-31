/**
 * The moderation vocabulary, as data.
 *
 * 🔴 WHY THIS MODULE EXISTS, AND WHY IT IS NOT IN THE HOOK. `check:write-access`
 * runs under `node --experimental-strip-types` and imports the SHIPPED source, not
 * a transcription of it — so anything the guard must assert has to live in a module
 * with no React and no TanStack import. `sliceRecord.ts` exists for the same reason.
 * The hook in `src/hooks/useModerationReasons.ts` reads rows; these two functions
 * decide what is done with them, and 95 pins both.
 *
 * 🔴 TWO READERS, TWO QUESTIONS, AND THEY MUST NOT BE COLLAPSED.
 * `pickerOptions` answers "what may I choose today" and is filtered to active rows.
 * `resolveReasonLabel` answers "what was this row filed under" and reads EVERY row,
 * retired ones included. A reason is retired with `is_active = false` and never
 * deleted, because an old `action_log` or `flags` row must keep resolving to the
 * reason it carries — a vocabulary that rewrites history when it changes is worse
 * than a frozen one, and this table is the substrate a Community Council would later
 * read (design §2.1). One filtered read serving both would blank the label on every
 * historical row the moment a category was retired, silently.
 */

export interface ModerationReason {
  key: string
  label: string
  /** Which surfaces may offer this reason: 'flag', 'removal', 'appeal'. */
  appliesTo: string[]
  sortOrder: number
  isActive: boolean
}

/** What a picker on `surface` may offer today: active rows only, in `sortOrder`. */
export function pickerOptions(
  rows: ModerationReason[],
  surface: string,
): ModerationReason[] {
  return rows
    .filter((r) => r.isActive && r.appliesTo.includes(surface))
    .slice()
    .sort((a, b) => a.sortOrder - b.sortOrder)
}

/**
 * The label for a key already written to a row, retired reasons included. An
 * unknown key degrades to itself rather than to `undefined` on screen.
 */
export function resolveReasonLabel(rows: ModerationReason[], key: string): string {
  return rows.find((r) => r.key === key)?.label ?? key
}
