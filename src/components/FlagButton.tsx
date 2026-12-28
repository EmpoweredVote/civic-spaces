import { useState } from 'react'
import { useMyFlags } from '../hooks/useFlag'
import FlagModal from './FlagModal'

interface FlagButtonProps {
  contentId: string
  contentType: 'post' | 'reply'
  userId: string
}

export default function FlagButton({ contentId, contentType, userId }: FlagButtonProps) {
  const [modalOpen, setModalOpen] = useState(false)
  const { data: flaggedContent } = useMyFlags(userId)
  const isFlagged = flaggedContent?.has(contentId) ?? false

  return (
    <>
      <button
        type="button"
        aria-label={isFlagged ? 'Already reported' : `Report this ${contentType}`}
        onClick={(e) => {
          e.stopPropagation()
          if (!isFlagged) setModalOpen(true)
        }}
        /*
         * 🔴 The flagged state was `text-red-500`, which is the SAME defect #233 fixed on
         * EmpoweredBadge: a red that is not in the palette, carrying meaning, measured there
         * at 2.74:1 on gray-700 — under the 3:1 floor WCAG 1.4.11 sets for a graphic that
         * says something. The remedy is the one that landed there, and the token exists for
         * exactly this: coral-text on light (#FF5740 is only 3.14:1 on white), coral itself
         * on dark. The icon is the only thing telling a member they already reported this.
         */
        className={`p-1 rounded transition-colors ${
          isFlagged
            ? 'text-brand-coral-text dark:text-brand-coral cursor-default'
            : 'text-gray-500 hover:text-gray-600 hover:bg-gray-100 dark:text-gray-400 dark:hover:text-gray-200 dark:hover:bg-gray-700'
        }`}
      >
        {isFlagged ? (
          <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor">
            <path d="M3 21V4m0 0l6-1.5L15 4l6-1.5V16.5L15 18l-6-1.5L3 16.5z" />
          </svg>
        ) : (
          <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M3 21V4m0 0l6-1.5L15 4l6-1.5V16.5L15 18l-6-1.5L3 16.5" />
          </svg>
        )}
      </button>
      <FlagModal
        contentId={contentId}
        contentType={contentType}
        userId={userId}
        open={modalOpen}
        onClose={() => setModalOpen(false)}
      />
    </>
  )
}
