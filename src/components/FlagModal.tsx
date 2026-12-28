import { useState } from 'react'
import { Sheet } from 'react-modal-sheet'
import { useFlagPost } from '../hooks/useFlag'
import { FILLED_BUTTON, PANEL_INPUT } from './panelParts'
import type { FlagCategory } from '../types/database'

interface FlagModalProps {
  contentId: string
  contentType: 'post' | 'reply'
  userId: string
  open: boolean
  onClose: () => void
}

const CATEGORIES: { value: FlagCategory; label: string }[] = [
  { value: 'spam', label: 'Spam' },
  { value: 'harassment', label: 'Harassment' },
  { value: 'misinformation', label: 'Misinformation' },
  { value: 'other', label: 'Other' },
]

export default function FlagModal({ contentId, contentType, userId, open, onClose }: FlagModalProps) {
  const [selectedCategory, setSelectedCategory] = useState<FlagCategory | null>(null)
  const [detail, setDetail] = useState('')
  const flagPost = useFlagPost()

  function handleSubmit() {
    if (!selectedCategory) return
    flagPost.mutate(
      {
        content_id: contentId,
        content_type: contentType,
        reporter_id: userId,
        category: selectedCategory,
        detail: detail.trim() || null,
      },
      {
        onSettled: () => {
          onClose()
          setSelectedCategory(null)
          setDetail('')
        },
      },
    )
  }

  return (
    <Sheet isOpen={open} onClose={onClose} snapPoints={[0.55]} initialSnap={0}>
      {/*
       * 🔴 react-modal-sheet hardcodes `backgroundColor: '#fff'` as an INLINE style on the
       * container, and this app ships no override for it — so without this class the sheet
       * is a white slab in dark mode no matter how its contents are themed. Tailwind's
       * importance modifier is what beats an inline style; a plain `dark:bg-gray-900` loses.
       * ⚠ `NotificationBell` mounts the same component with the same default and has the
       * same defect — not fixed here, reported instead; it is outside this change.
       */}
      <Sheet.Container className="bg-white! dark:bg-gray-900!">
        <Sheet.Header />
        <Sheet.Content>
          <div className="px-6 pb-8">
            <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100 mb-4">
              Report this {contentType}
            </h2>

            <div className="space-y-3">
              {CATEGORIES.map(({ value, label }) => (
                <label key={value} className="flex items-center gap-3 cursor-pointer">
                  <input
                    type="radio"
                    name="flag-category"
                    value={value}
                    checked={selectedCategory === value}
                    onChange={() => setSelectedCategory(value)}
                    /*
                     * `accent-brand`, not `text-brand`: a native radio takes its mark from
                     * `accent-color`, and nothing in this app sets `color-scheme`, so the
                     * UA paints these light even in dark mode. Accent is what makes the
                     * selected dot the brand colour on both grounds.
                     */
                    className="w-4 h-4 accent-brand dark:accent-brand-light"
                  />
                  <span className="text-sm text-gray-800 dark:text-gray-200">{label}</span>
                </label>
              ))}
            </div>

            {selectedCategory === 'other' && (
              <textarea
                /* PANEL_INPUT is the house input in both schemes — same borders, same
                   placeholder, same dark:focus:ring-brand-light. Hand-rolling a second
                   set of greys here is how two inputs drift apart. */
                className={`mt-4 resize-none ${PANEL_INPUT}`}
                rows={3}
                maxLength={280}
                placeholder="Tell us more (optional)"
                value={detail}
                onChange={(e) => setDetail(e.target.value)}
              />
            )}

            {/*
              * 🔴 This was `bg-brand-btn … text-white` with no dark pair, which is the exact
              * defect panelParts.tsx documents: #005366 is the LIGHT-mode button, and on a
              * dark sheet it is barely distinguishable from the surface behind it. In dark
              * the brand primary is brand-light (#59B0C4) with brand-hover text on it, 4.71:1.
              * FILLED_BUTTON already carries both schemes and the focus-ring offsets.
              */}
            <button
              onClick={handleSubmit}
              disabled={!selectedCategory || flagPost.isPending}
              className={`mt-5 w-full px-4 py-2 text-sm disabled:cursor-not-allowed ${FILLED_BUTTON}`}
            >
              {flagPost.isPending ? 'Submitting…' : 'Submit report'}
            </button>
          </div>
        </Sheet.Content>
      </Sheet.Container>
      <Sheet.Backdrop onTap={onClose} />
    </Sheet>
  )
}
