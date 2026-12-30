import { createClient } from '@/lib/supabase/server';

/**
 * Who is asking, as the sign-in itself says: the id of the signed-in user, or null.
 *
 * The session cookie is checked with the auth server on every call (auth.getUser, not getSession, which only
 * reads the cookie). Nothing the browser sends besides that cookie is believed: in particular no header that
 * names a user. Every route that reads or writes somebody's data starts with this.
 */
export async function currentUserId(): Promise<string | null> {
  try {
    const { data: { user }, error } = await createClient().auth.getUser();
    return error || !user ? null : user.id;
  } catch {
    return null;
  }
}
