'use server';

import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { logAudit } from '@/lib/db/audit';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';
import { headers } from 'next/headers';
import { randomBytes } from 'node:crypto';

// The sign-in/sign-up rate limits below used to key on the literal string
// "unknown" instead of an actual IP, which meant every visitor to the site
// shared one global bucket (3 signups/hour, 5 sign-ins/min, for everyone,
// combined) -- a few people testing the form could lock out real users. This
// reads Vercel's x-forwarded-for header so each limit is scoped per-IP, as
// the key name always implied it should be.
async function getClientIp(): Promise<string> {
  const h = await headers();
  const fwd = h.get('x-forwarded-for');
  if (fwd) return fwd.split(',')[0].trim();
  return h.get('x-real-ip') || 'unknown';
}

const SignInSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(128),
  rememberMe: z.boolean().optional(),
});

const SignUpSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(128),
  username: z.string().min(3).max(30).regex(/^[a-zA-Z0-9_]+$/),
  fullName: z.string().min(1).max(100).optional(),
});

const MFAVerifySchema = z.object({
  factorId: z.string().uuid(),
  code: z.string().length(6),
  challengeId: z.string().uuid(),
});

const MFAEnrollSchema = z.object({
  factorType: z.literal('totp'),
});

const ResetPasswordSchema = z.object({
  email: z.string().email(),
});

const UpdatePasswordSchema = z.object({
  password: z.string().min(8).max(128),
});

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://framework-labs.vercel.app';

export async function signIn(formData: FormData) {
  const supabase = createClient();
  const admin = createAdminClient();

  const parsed = SignInSchema.safeParse({
    email: formData.get('email'),
    password: formData.get('password'),
    rememberMe: formData.get('rememberMe') === 'true',
  });

  if (!parsed.success) {
    return { error: 'Invalid credentials' };
  }

  const { email, password, rememberMe } = parsed.data;

  // Rate limit check
  const ratelimitKey = `auth:ip:${(await getClientIp())}`;
  const { data: rateLimit } = await admin.rpc('increment_rate_limit', {
    p_key: ratelimitKey,
    p_window_seconds: 60,
    p_max_requests: 5,
  });

  if (!rateLimit) {
    return { error: 'Too many attempts. Please try again later.' };
  }

  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (error) {
    // Increment failed login attempts
    const { data: before } = await admin.from('profiles').select('failed_login_attempts').eq('email', email).maybeSingle();
    if (before) {
      await admin
        .from('profiles')
        .update({ failed_login_attempts: (before.failed_login_attempts ?? 0) + 1 })
        .eq('email', email);
    }

    // Lock account after 5 failed attempts
    const { data: profile } = await admin
      .from('profiles')
      .select('failed_login_attempts')
      .eq('email', email)
      .single();

    if (profile && profile.failed_login_attempts >= 5) {
      await admin
        .from('profiles')
        .update({ locked_until: new Date(Date.now() + 15 * 60 * 1000).toISOString() })
        .eq('email', email);
    }

    return { error: 'Invalid credentials' };
  }

  if (data.user) {
    // Reset failed login attempts on successful login
    await admin
      .from('profiles')
      .update({
        failed_login_attempts: 0,
        locked_until: null,
        last_login_at: new Date().toISOString(),
        last_login_ip: 'unknown',
      })
      .eq('id', data.user.id);

    // Create session with device fingerprint
    const expiresAt = new Date(Date.now() + (data.session?.expires_in || 3600) * 1000);

    await admin.from('user_sessions').insert({
      user_id: data.user.id,
      device_fingerprint: 'unknown',
      device_name: 'unknown',
      ip: 'unknown',
      user_agent: 'unknown',
      refresh_token_hash: 'hashed',
      expires_at: expiresAt.toISOString(),
    });

    // Audit log
    await logAudit('auth.signin', 'user', data.user.id, {
      rememberMe: rememberMe || false,
    });

    return { user: data.user, session: data.session };
  }

  return { error: 'Authentication failed' };
}

export async function signUp(formData: FormData) {
  const supabase = createClient();
  const admin = createAdminClient();

  const parsed = SignUpSchema.safeParse({
    email: formData.get('email'),
    password: formData.get('password'),
    username: formData.get('username'),
    fullName: formData.get('fullName'),
  });

  if (!parsed.success) {
    return { error: 'Invalid input' };
  }

  const { email, password, username, fullName } = parsed.data;

  // Rate limit
  const ratelimitKey = `auth:ip:${(await getClientIp())}`;
  const { data: rateLimit } = await admin.rpc('increment_rate_limit', {
    p_key: ratelimitKey,
    p_window_seconds: 3600,
    p_max_requests: 3,
  });

  if (!rateLimit) {
    return { error: 'Too many sign up attempts. Please try again later.' };
  }

  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: { full_name: fullName || username, username },
      emailRedirectTo: `${APP_URL}/auth/callback`,
    },
  });

  if (error) {
    return { error: error.message };
  }

  if (data.user) {
    await logAudit('auth.signup', 'user', data.user.id, {
      email_verified: !!data.session,
      username,
    });
  }

  return { user: data.user, session: data.session };
}

export async function signOut() {
  const supabase = createClient();
  const admin = createAdminClient();

  const { data: { user } } = await supabase.auth.getUser();

  if (user) {
    // Revoke all sessions for this user
    await admin
      .from('user_sessions')
      .update({ revoked_at: new Date().toISOString() })
      .eq('user_id', user.id);

    await logAudit('auth.signout', 'user', user.id);
  }

  const { error } = await supabase.auth.signOut();
  return { error };
}

export async function resetPassword(formData: FormData) {
  const supabase = createClient();
  const admin = createAdminClient();

  const parsed = ResetPasswordSchema.safeParse({
    email: formData.get('email'),
  });

  if (!parsed.success) {
    return { error: 'Invalid email' };
  }

  const { email } = parsed.data;

  // Rate limit
  const ratelimitKey = `auth:reset:${email}`;
  const { data: rateLimit } = await admin.rpc('increment_rate_limit', {
    p_key: ratelimitKey,
    p_window_seconds: 3600,
    p_max_requests: 3,
  });

  if (!rateLimit) {
    return { error: 'Too many reset attempts. Please try again later.' };
  }

  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${APP_URL}/auth/reset-password`,
  });

  if (error) {
    return { error: error.message };
  }

  await logAudit('auth.password_reset_request', 'user', null, { email });
  return { success: true };
}

export async function updatePassword(formData: FormData) {
  const supabase = createClient();
  const admin = createAdminClient();

  const parsed = UpdatePasswordSchema.safeParse({
    password: formData.get('password'),
  });

  if (!parsed.success) {
    return { error: 'Password must be at least 8 characters' };
  }

  const { password } = parsed.data;

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return { error: 'Not authenticated' };
  }

  const { error } = await supabase.auth.updateUser({ password });

  if (error) {
    return { error: error.message };
  }

  // Update password changed timestamp
  await admin
    .from('profiles')
    .update({ password_changed_at: new Date().toISOString() })
    .eq('id', user.id);

  // Revoke all other sessions
  await admin
    .from('user_sessions')
    .update({ revoked_at: new Date().toISOString() })
    .eq('user_id', user.id);

  await logAudit('auth.password_changed', 'user', user.id);

  return { success: true };
}

export async function enableMFA() {
  const supabase = createClient();
  const admin = createAdminClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return { error: 'Not authenticated' };
  }

  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: 'totp',
    issuer: 'framework-labs',
    friendlyName: 'Authenticator App',
  });

  if (error) {
    return { error: error.message };
  }

  await logAudit('auth.mfa.enroll', 'user', user.id, {
    factor_type: 'totp',
    factor_id: data.id,
  });

  return { factor: data };
}

export async function verifyMFA(formData: FormData) {
  const supabase = createClient();
  const admin = createAdminClient();

  const parsed = MFAVerifySchema.safeParse({
    factorId: formData.get('factorId'),
    code: formData.get('code'),
    challengeId: formData.get('challengeId'),
  });

  if (!parsed.success) {
    return { error: 'Invalid input' };
  }

  const { factorId, code, challengeId } = parsed.data;

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return { error: 'Not authenticated' };
  }

  const { data, error } = await supabase.auth.mfa.challengeAndVerify({
    factorId,
    code,
  });

  if (error) {
    return { error: error.message };
  }

  // Update MFA enabled status
  await admin
    .from('profiles')
    .update({ mfa_enabled: true })
    .eq('id', user.id);

  await logAudit('auth.mfa.verify', 'user', user.id, {
    factor_id: factorId,
  });

  return { success: true };
}

export async function unenrollMFA(formData: FormData) {
  const supabase = createClient();
  const admin = createAdminClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return { error: 'Not authenticated' };
  }

  const factorId = formData.get('factorId') as string;
  if (!factorId) {
    return { error: 'Factor ID required' };
  }

  const { error } = await supabase.auth.mfa.unenroll({
    factorId,
  });

  if (error) {
    return { error: error.message };
  }

  // Check if any factors remain
  const { data: factors } = await supabase.auth.mfa.listFactors();
  const hasTotp = factors?.all?.some(f => f.factor_type === 'totp' && f.status === 'verified');

  await admin
    .from('profiles')
    .update({ mfa_enabled: hasTotp || false })
    .eq('id', user.id);

  await logAudit('auth.mfa.unenroll', 'user', user.id, { factor_id: factorId });

  return { success: true };
}

export async function listMFAFactors() {
  const supabase = createClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return { error: 'Not authenticated' };
  }

  const { data, error } = await supabase.auth.mfa.listFactors();

  if (error) {
    return { error: error.message };
  }

  return { factors: data };
}

export async function updateProfile(formData: FormData) {
  const supabase = createClient();
  const admin = createAdminClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return { error: 'Not authenticated' };
  }

  const fullName = formData.get('fullName') as string;
  const preferredLanguage = formData.get('preferredLanguage') as string;
  const timezone = formData.get('timezone') as string;

  const updates: Record<string, unknown> = {};
  if (fullName) updates.full_name = fullName;
  if (preferredLanguage) updates.preferred_language = preferredLanguage;
  if (timezone) updates.timezone = timezone;

  const { error } = await admin
    .from('profiles')
    .update(updates)
    .eq('id', user.id);

  if (error) {
    return { error: error.message };
  }

  await logAudit('profile.update', 'user', user.id, updates);

  return { success: true };
}

export async function acceptTerms() {
  const supabase = createClient();
  const admin = createAdminClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return { error: 'Not authenticated' };
  }

  const { error } = await admin
    .from('profiles')
    .update({
      terms_accepted_at: new Date().toISOString(),
      privacy_policy_accepted_at: new Date().toISOString(),
    })
    .eq('id', user.id);

  if (error) {
    return { error: error.message };
  }

  await logAudit('auth.terms_accepted', 'user', user.id);

  return { success: true };
}

export async function revokeSession(formData: FormData) {
  const supabase = createClient();
  const admin = createAdminClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return { error: 'Not authenticated' };
  }

  const sessionId = formData.get('sessionId') as string;
  if (!sessionId) {
    return { error: 'Session ID required' };
  }

  const { error } = await admin
    .from('user_sessions')
    .update({ revoked_at: new Date().toISOString() })
    .eq('id', sessionId)
    .eq('user_id', user.id);

  if (error) {
    return { error: error.message };
  }

  await logAudit('auth.session_revoked', 'user', user.id, { session_id: sessionId });

  return { success: true };
}

export async function revokeAllSessions() {
  const supabase = createClient();
  const admin = createAdminClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return { error: 'Not authenticated' };
  }

  const { error } = await admin
    .from('user_sessions')
    .update({ revoked_at: new Date().toISOString() })
    .eq('user_id', user.id);

  if (error) {
    return { error: error.message };
  }

  // Also sign out from Supabase auth
  await supabase.auth.signOut();

  await logAudit('auth.all_sessions_revoked', 'user', user.id);

  return { success: true };
}

export async function createAPIKey(formData: FormData) {
  const supabase = createClient();
  const admin = createAdminClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return { error: 'Not authenticated' };
  }

  const name = formData.get('name') as string;
  const scopes = formData.getAll('scopes') as string[];
  const monthlySpendCap = formData.get('monthlySpendCap') ? parseInt(formData.get('monthlySpendCap') as string) : null;
  const expiresAt = formData.get('expiresAt') ? new Date(formData.get('expiresAt') as string).toISOString() : null;

  if (!name) {
    return { error: 'Key name required' };
  }

  // Generate API key
  const key = `fl_${randomBytes(32).toString('hex')}`;
  const keyHash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  const keyHashHex = Array.from(new Uint8Array(keyHash))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
  const keyPrefix = key.slice(0, 8);

  const { data, error } = await admin.from('api_keys').insert({
    user_id: user.id,
    name,
    key_hash: keyHashHex,
    key_prefix: keyPrefix,
    scopes: scopes.length > 0 ? scopes : ['projects:read'],
    monthly_spend_cap_cents: monthlySpendCap,
    expires_at: expiresAt,
  }).select().single();

  if (error) {
    return { error: error.message };
  }

  await logAudit('api_key.create', 'api_key', data.id, { name, scopes });

  // Return the full key only once
  return { key: `${keyPrefix}_${key.slice(8)}`, keyData: data };
}

export async function revokeAPIKey(formData: FormData) {
  const supabase = createClient();
  const admin = createAdminClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return { error: 'Not authenticated' };
  }

  const keyId = formData.get('keyId') as string;
  if (!keyId) {
    return { error: 'Key ID required' };
  }

  const { error } = await admin
    .from('api_keys')
    .update({ revoked_at: new Date().toISOString() })
    .eq('id', keyId)
    .eq('user_id', user.id);

  if (error) {
    return { error: error.message };
  }

  await logAudit('api_key.revoke', 'api_key', keyId);

  return { success: true };
}

export async function listAPIKeys() {
  const supabase = createClient();
  const admin = createAdminClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return { error: 'Not authenticated' };
  }

  const { data, error } = await admin
    .from('api_keys')
    .select('id, name, key_prefix, scopes, monthly_spend_cap_cents, current_month_spend_cents, last_used_at, expires_at, revoked_at, created_at')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false });

  if (error) {
    return { error: error.message };
  }

  return { keys: data };
}