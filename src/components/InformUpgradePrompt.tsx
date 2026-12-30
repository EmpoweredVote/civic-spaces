import { FILLED_BUTTON } from './panelParts'

interface InformUpgradePromptProps {
  isOpen: boolean
  onClose: () => void
}

export default function InformUpgradePrompt({ isOpen, onClose }: InformUpgradePromptProps) {
  if (!isOpen) return null

  return (
    <div
      className="fixed inset-0 bg-black/50 dark:bg-black/60 flex items-center justify-center z-50 p-6"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-gray-900 border border-gray-200/60 dark:border-white/[0.08] rounded-xl shadow-xl p-6 max-w-sm w-full"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mb-2">
          Join the conversation
        </h3>
        <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">
          Create a Connected account to post, reply, and participate in your civic community.
        </p>
        <div className="flex flex-col gap-2">
          {/*
            🔴 This was `bg-brand-btn … hover:bg-brand-hover` with no dark pair —
            #005366 on gray-900, the exact case FILLED_BUTTON's comment names: a
            button barely distinguishable from the card it sits on. The constant
            carries the dark primary (#59B0C4) and its focus ring; size and
            padding stay here.
          */}
          <a
            href="https://accounts.empowered.vote"
            target="_blank"
            rel="noopener noreferrer"
            className={`w-full px-4 py-2 text-sm text-center ${FILLED_BUTTON}`}
          >
            Create Connected Account
          </a>
          <button
            onClick={onClose}
            className="text-sm text-gray-600 hover:text-gray-700 hover:underline dark:text-gray-400 dark:hover:text-gray-200"
          >
            Not now
          </button>
        </div>
      </div>
    </div>
  )
}
