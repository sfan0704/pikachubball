import { lazy, Suspense, type ReactElement } from "react";
import { Switch, Route, Redirect } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { FreshnessProvider } from "@/api/freshness";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider, useAuth } from "@/lib/auth";
import { ErrorBoundary } from "@/components/common/ErrorBoundary";
import LeaguePage from "@/pages/LeaguePage";
import AuthPage from "@/pages/AuthPage";
import ConsentPage from "@/pages/ConsentPage";
import NotFound from "@/pages/NotFoundPage";

import { Skeleton } from "@/components/ui/skeleton";
import { ErrorScreen } from "@/features/league/ErrorScreen";

function ProtectedRoute({ component: Component }: { component: () => ReactElement }) {
  const { user, isLoading, error, retry } = useAuth();

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <div className="w-full max-w-md space-y-4">
          <Skeleton className="h-8 w-48 mx-auto" />
          <Skeleton className="h-4 w-32 mx-auto" />
        </div>
      </div>
    );
  }

  // A failed sign-in check is not a sign-out: say so instead of redirecting.
  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <div className="w-full max-w-md">
          <ErrorScreen error={error} onRetry={retry} onPickLeague={retry} />
        </div>
      </div>
    );
  }

  if (!user) {
    return <Redirect to="/auth" />;
  }

  return <Component />;
}

// Only the admin opens it, so it loads on its own and adds nothing to everyone's first visit.
const AdminPage = lazy(() => import("@/pages/AdminPage"));

const AdminPeople = () => (
  <Suspense fallback={null}>
    <AdminPage tab="people" />
  </Suspense>
);
const AdminActivity = () => (
  <Suspense fallback={null}>
    <AdminPage tab="activity" />
  </Suspense>
);

function Router() {
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <div className="w-full max-w-md space-y-4">
          <Skeleton className="h-8 w-48 mx-auto" />
          <Skeleton className="h-4 w-32 mx-auto" />
        </div>
      </div>
    );
  }

  return (
    <Switch>
      <Route path="/auth">{user ? <Redirect to="/" /> : <AuthPage />}</Route>
      <Route path="/oauth/consent">
        <ConsentPage />
      </Route>
      <Route path="/admin">
        <ProtectedRoute component={AdminPeople} />
      </Route>
      <Route path="/admin/activity">
        <ProtectedRoute component={AdminActivity} />
      </Route>
      <Route path="/leagues/:leagueKey/teams/:teamKey/:screen">
        <ProtectedRoute component={LeaguePage} />
      </Route>
      <Route path="/leagues/:leagueKey/teams/:teamKey/analytics/:view">
        <ProtectedRoute component={LeaguePage} />
      </Route>
      <Route path="/leagues/:leagueKey/teams/:teamKey/matchup/:day">
        <ProtectedRoute component={LeaguePage} />
      </Route>
      {/* `week/<n>` for a past week, `day/<date>` for a past day. */}
      <Route path="/leagues/:leagueKey/teams/:teamKey/matchup/:period/:detail">
        <ProtectedRoute component={LeaguePage} />
      </Route>
      <Route path="/">
        <ProtectedRoute component={LeaguePage} />
      </Route>
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <FreshnessProvider>
          <AuthProvider>
            <TooltipProvider>
              <Toaster />
              <ErrorBoundary>
                <Router />
              </ErrorBoundary>
            </TooltipProvider>
          </AuthProvider>
        </FreshnessProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}

export default App;
