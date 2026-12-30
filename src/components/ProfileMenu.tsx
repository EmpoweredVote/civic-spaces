import { useState, useRef, useEffect } from 'react'
import { toast } from 'sonner'
import { useLocation } from 'wouter'
import { signOut } from '../lib/auth'
import { useAuth } from '../hooks/useAuth'
import { useMyInvites } from '../hooks/useMyInvites'

interface ProfileMenuProps {
  isAuthenticated: boolean
  /** True until the first session check finishes: offer no "Log in" yet (no signed-out flash). */
  isLoading?: boolean
  loginUrl: string
}

export function ProfileMenu({ isAuthenticated, isLoading = false, loginUrl }: ProfileMenuProps) {
  const [open, setOpen] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const [, navigate] = useLocation()
  const { userId } = useAuth()
  const { invites } = useMyInvites(isAuthenticated ? userId : null)
  const inviteCount = invites.length

  async function handleSignOut() {
    setSigningOut(true)
    try {
      const result = await signOut()
      if (result === 'still_signed_in') {
        toast.error('Could not sign you out. Please try again.')
        return
      }
      setOpen(false)
    } finally {
      setSigningOut(false)
    }
  }
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    function handleClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [open])

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={isAuthenticated ? 'Profile menu' : 'Account'}
        aria-expanded={open}
        className="w-9 h-9 flex items-center justify-center rounded-full border-2 border-brand dark:border-brand-light text-brand dark:text-brand-light hover:bg-brand-muted dark:hover:bg-gray-800 transition-colors"
      >
        <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
          <circle cx="12" cy="8" r="4" />
          <path d="M4 20c0-4 3.6-7 8-7s8 3 8 7" />
        </svg>
      </button>

      {open && !isLoading && (
        <div className="absolute right-0 top-12 z-50 w-56 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 shadow-lg py-1">
          {isAuthenticated ? (
            <>
            <a
              href="https://accounts.empowered.vote/profile"
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setOpen(false)}
              className="w-full flex items-center gap-3 px-4 py-3 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
            >
              <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
              </svg>
              <span>Account Settings</span>
            </a>
            {/* 🔴 THE ONLY WAY IN WITHOUT A NOTIFICATION. `/invitations` shipped
                as a route nothing linked to: the bell's tap handler had no
                branch for `community_invite` and no menu carried it, so the
                card was reachable only by typing the URL. The harness used
                page.goto and could not see that. The count is shown when there
                is one, because an empty menu item invites no one to look. */}
            <button
              type="button"
              onClick={() => {
                setOpen(false)
                navigate('/invitations')
              }}
              className="w-full flex items-center gap-3 px-4 py-3 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
            >
              <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M3 8l9 6 9-6M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
              </svg>
              <span>Invitations</span>
              {inviteCount > 0 && (
                <span className="ml-auto rounded-full bg-brand-btn px-2 py-0.5 text-xs font-semibold text-white">
                  {inviteCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              disabled={signingOut}
              className="w-full flex items-center gap-3 px-4 py-3 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors disabled:opacity-60 disabled:cursor-wait"
            >
              <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9" />
              </svg>
              <span>{signingOut ? 'Signing out…' : 'Sign out'}</span>
            </button>
            </>
          ) : (
            <a
              href={loginUrl}
              onClick={() => setOpen(false)}
              className="w-full flex items-center gap-3 px-4 py-3 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
            >
              <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 3h4a2 2 0 012 2v14a2 2 0 01-2 2h-4M10 17l5-5-5-5M15 12H3" />
              </svg>
              <span>Log in</span>
            </a>
          )}
        </div>
      )}
    </div>
  )
}
