import type { Features, MeResponse, Preferences } from "../../shared/api/account";
import type { RequestContext } from "../http/request-context";
import type { AdminAccess } from "../storage/supabase-admin-access";

/** The signed-in user, whether Yahoo is connected, their saved choices, the wired features, their granted features and whether they are the admin. */
export async function getMe(
  { user, storage, features: access }: RequestContext,
  features: Features,
  admin: Pick<AdminAccess, "isAdmin">
): Promise<MeResponse> {
  const [token, preferences, isAdmin] = await Promise.all([
    storage.getYahooToken(user.userId),
    storage.getPreferences(),
    admin.isAdmin(),
  ]);
  return {
    user: { id: user.userId, displayName: user.displayName, email: user.email },
    yahoo: { connected: token !== undefined },
    preferences,
    features,
    access: [...access],
    isAdmin,
  };
}

/** Saves the user's choices and returns what is now stored. */
export async function savePreferences(
  { storage }: Pick<RequestContext, "storage">,
  preferences: Preferences
): Promise<Preferences> {
  await storage.savePreferences(preferences);
  return storage.getPreferences();
}
