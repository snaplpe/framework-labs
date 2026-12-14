import { createAdminClient } from '@/lib/supabase/admin';

export async function checkRateLimit(
  key: string,
  maxRequests: number,
  windowSeconds: number
): Promise<{ allowed: boolean; remaining: number; resetAt: number }> {
  const admin = createAdminClient();

  const { data: allowed } = await admin.rpc('increment_rate_limit', {
    p_key: key,
    p_window_seconds: windowSeconds,
    p_max_requests: maxRequests,
  });

  // Get current count for remaining
  const { data: current } = await admin
    .from('api_rate_limits')
    .select('count, window_start, blocked_until')
    .eq('key', key)
    .single();

  const now = Date.now();
  const windowStart = current?.window_start ? new Date(current.window_start).getTime() : Date.now();
  const windowEnd = windowStart + windowSeconds * 1000;
  const resetAt = Math.max(windowEnd, current?.blocked_until ? new Date(current.blocked_until).getTime() : 0);

  return {
    allowed: allowed === true,
    remaining: allowed === true ? Math.max(0, maxRequests - (current?.count || 0)) : 0,
    resetAt,
  };
}

export async function createIdempotencyKey(
  userId: string,
  response: Record<string, unknown>,
  ttlHours = 24
): Promise<string> {
  const admin = createAdminClient();
  const key = crypto.randomUUID();

  await admin.from('idempotency_keys').insert({
    key,
    user_id: userId,
    response,
    expires_at: new Date(Date.now() + ttlHours * 60 * 60 * 1000).toISOString(),
  });

  return key;
}

export async function checkIdempotencyKey(key: string): Promise<Record<string, unknown> | null> {
  const admin = createAdminClient();

  const { data } = await admin
    .from('idempotency_keys')
    .select('response')
    .eq('key', key)
    .gt('expires_at', new Date().toISOString())
    .single();

  return data?.response ?? null;
}

export async function consumeIdempotencyKey(key: string): Promise<Record<string, unknown> | null> {
  const admin = createAdminClient();

  const { data } = await admin
    .from('idempotency_keys')
    .select('response')
    .eq('key', key)
    .gt('expires_at', new Date().toISOString())
    .single();

  if (data) {
    // Delete after use (one-time use)
    await admin.from('idempotency_keys').delete().eq('key', key);
  }

  return data?.response ?? null;
}

export async function getUserSessions(userId: string) {
  const admin = createAdminClient();

  const { data } = await admin
    .from('user_sessions')
    .select('*')
    .eq('user_id', userId)
    .is('revoked_at', null)
    .order('last_used_at', { ascending: false });

  return data || [];
}

export async function revokeSession(sessionId: string, userId: string): Promise<boolean> {
  const admin = createAdminClient();

  const { error } = await admin
    .from('user_sessions')
    .update({ revoked_at: new Date().toISOString() })
    .eq('id', sessionId)
    .eq('user_id', userId);

  return !error;
}

export async function revokeAllSessions(userId: string): Promise<boolean> {
  const admin = createAdminClient();

  const { error } = await admin
    .from('user_sessions')
    .update({ revoked_at: new Date().toISOString() })
    .eq('user_id', userId)
    .is('revoked_at', null);

  return !error;
}

export async function updateSessionActivity(sessionId: string): Promise<void> {
  const admin = createAdminClient();

  await admin
    .from('user_sessions')
    .update({ last_used_at: new Date().toISOString() })
    .eq('id', sessionId);
}

export async function cleanExpiredDrafts(): Promise<number> {
  const admin = createAdminClient();

  const { count } = await admin
    .from('project_drafts')
    .delete()
    .lt('expires_at', new Date().toISOString());

  return count || 0;
}

export async function cleanExpiredRateLimits(): Promise<number> {
  const admin = createAdminClient();

  const { count } = await admin
    .from('api_rate_limits')
    .delete()
    .lt('blocked_until', new Date().toISOString());

  return count || 0;
}

export async function cleanExpiredIdempotencyKeys(): Promise<number> {
  const admin = createAdminClient();

  const { count } = await admin
    .from('idempotency_keys')
    .delete()
    .lt('expires_at', new Date().toISOString());

  return count || 0;
}