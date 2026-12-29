import { Router, Route, useRoute } from 'wouter'
import { Toaster } from 'sonner'
import AppShell from './components/AppShell'
import ProfilePage from './components/ProfilePage'
import AccountsExplainer from './components/AccountsExplainer'
import AdminConsole from './components/AdminConsole'

function AppContent() {
  const [isProfileRoute] = useRoute('/profile/:userId')
  const [isAccountsRoute] = useRoute('/accounts')
  const [isAdminRoute] = useRoute('/admin')

  return (
    <>
      <Route path="/profile/:userId">
        {(params) => <ProfilePage userId={params?.userId ?? ''} />}
      </Route>
      {/* 🔴 `/accounts` HIDES the shell rather than unmounting it, exactly as the
          profile route does. AppShell holds nearly all the state — scroll positions,
          the open thread, the visited place — and unmounting it would mean a reader
          who presses the door and comes back has lost the conversation they were in.
          D-37 puts this page after the attempt; the attempt is worth returning to. */}
      <Route path="/accounts">
        <AccountsExplainer />
      </Route>
      {/* The super-admin console. It hides the shell for the same reason the two
          routes above do -- AppShell holds the scroll positions and the open
          thread, and an admin who checks a community list should come back to the
          conversation they were in, not to the top of it. */}
      <Route path="/admin">
        <AdminConsole />
      </Route>
      <div
        style={{ display: isProfileRoute || isAccountsRoute || isAdminRoute ? 'none' : undefined }}
        className="flex flex-col min-h-screen"
      >
        <AppShell />
      </div>
    </>
  )
}

export default function App() {
  return (
    <Router>
      <AppContent />
      <Toaster richColors position="top-center" />
    </Router>
  )
}
