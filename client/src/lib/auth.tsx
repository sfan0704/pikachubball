import { createContext, useContext } from "react";
import { useMutation } from "@tanstack/react-query";
import { signOut } from "@/api/endpoints";
import type { Feature } from "@shared/api/admin";
import { useMe } from "@/api/hooks";
import { isApiError } from "@/api/errors";

interface User {
  id: string;
  displayName: string | null;
  email: string | null;
  /** The invite-only features the user may use right now. */
  access: readonly Feature[];
}

interface AuthContextType {
  user: User | null;
  isLoading: boolean;
  /** Why the sign-in check failed, when it was not a plain signed-out 401; null otherwise. */
  error: Error | null;
  /** Rechecks who is signed in after a failed check. */
  retry: () => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

/** Who is signed in, from `GET /api/me`; a 401 means nobody, any other failure is an error, not a sign-out. Signing out starts the page afresh. */
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const me = useMe();
  const logoutMutation = useMutation({
    mutationFn: signOut,
    onSuccess: () => window.location.assign("/auth"),
  });

  const value: AuthContextType = {
    // Cached data outlives a failed refetch; a genuine 401 still means signed out.
    user:
      me.data && !isApiError(me.error, "UNAUTHORIZED")
        ? { ...me.data.user, access: me.data.access }
        : null,
    isLoading: me.isPending,
    error: me.error && !isApiError(me.error, "UNAUTHORIZED") ? me.error : null,
    retry: () => void me.refetch(),
    logout: async () => {
      await logoutMutation.mutateAsync();
    },
  };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
