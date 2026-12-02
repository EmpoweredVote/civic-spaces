import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ReactQueryDevtools } from '@tanstack/react-query-devtools'
import './index.css'
import App from './App'
import { DevPlaceBadge } from './components/DevPlaceBadge'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      retry: 1,
    },
  },
})

const rootElement = document.getElementById('root')
if (!rootElement) {
  throw new Error('Root element not found')
}

const root = createRoot(rootElement)

// Local development only: the local copy of the sign-in page (security audit
// F6-04). The real sign-in page never sends anyone back to localhost, so in dev
// "Log in" opens this page instead (src/lib/auth.ts `loginUrl`); it signs in
// through the `/api` proxy, which stores the session cookie for localhost.
// `import.meta.env.DEV` is false in a build, so the build drops this branch and
// never contains the page.
if (import.meta.env.DEV && window.location.pathname === '/dev-sign-in') {
  void import('@empoweredvote/ev-ui/dev-sign-in').then(({ DevSignIn }) => {
    root.render(<DevSignIn />)
  })
} else root.render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
      {import.meta.env.DEV && <ReactQueryDevtools initialIsOpen={false} buttonPosition="bottom-left" />}
      {/* Dev-only, and silent unless ?dev=1&place= has repointed the fixture slices. */}
      {import.meta.env.DEV && <DevPlaceBadge />}
    </QueryClientProvider>
  </StrictMode>,
)
