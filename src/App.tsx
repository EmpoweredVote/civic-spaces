import { Router, Route, useRoute } from 'wouter'
import { Toaster } from 'sonner'
import AppShell from './components/AppShell'
import ProfilePage from './components/ProfilePage'
import AccountsExplainer from './components/AccountsExplainer'
import AdminConsole from './components/AdminConsole'
import InvitationsPage from './components/InvitationsPage'
import AppealPage from './components/AppealPage'

function AppContent() {
  const [isProfileRoute] = useRoute('/profile/:userId')
  const [isAccountsRoute] = useRoute('/accounts')
  const [isAdminRoute] = useRoute('/admin')
  const [isInvitationsRoute] = useRoute('/invitations')
  const [isAppealRoute] = useRoute('/appeal/:actionId')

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
      {/* Invitations. A full screen, because these are terms someone is agreeing
          to rather than a notice to glance at — see InvitationsPage. It hides
          the shell for the same reason the routes above do. */}
      <Route path="/invitations">
        <InvitationsPage />
      </Route>
      {/* An appeal. A full screen for the same reason Invitations is one: this is
          someone reading what was done to them and deciding whether to contest
          it, not a notice to glance at. It hides the shell, like the routes
          above, so the conversation they were in is still there afterwards. */}
      <Route path="/appeal/:actionId">
        <AppealPage />
      </Route>
      <div
        style={{ display: isProfileRoute || isAccountsRoute || isAdminRoute || isInvitationsRoute || isAppealRoute ? 'none' : undefined }}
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
