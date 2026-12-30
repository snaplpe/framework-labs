import { NextRequest, NextResponse } from 'next/server';
import { randomBytes } from 'node:crypto';
import { currentUserId } from '@/lib/auth/require';
import { createAdminClient } from '@/lib/supabase/admin';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';

const InviteSchema = z.object({
  teamId: z.string().uuid(),
  email: z.string().email(),
  role: z.enum(['admin', 'engineer', 'viewer']),
});

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://framework-labs.vercel.app';

async function logAudit(action: string, resourceType: string | null, resourceId: string | null, metadata: Record<string, unknown>) {
  try {
    const admin = (await import('@/lib/supabase/admin')).createAdminClient();
    await admin.from('audit_log').insert({
      action,
      resource_type: resourceType,
      resource_id: resourceId,
      metadata,
    });
  } catch (error) {
    console.error('Audit log failed:', error);
  }
}

export async function POST(request: NextRequest) {
  const admin = createAdminClient();
  const body = await request.json();

  const userId = await currentUserId();
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const parsed = InviteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
  }

  const { teamId, email, role } = parsed.data;

  // Check user is admin/owner of team
  const { data: membership } = await admin
    .from('team_members')
    .select('role')
    .eq('team_id', parsed.data.teamId)
    .eq('user_id', userId)
    .single();

  if (!membership || !['owner', 'admin'].includes(membership.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  // Check if already a member
  const { data: invitee } = await admin.from('profiles').select('id').eq('email', email).maybeSingle();
  const { data: existingMember } = invitee
    ? await admin.from('team_members').select('id').eq('team_id', teamId).eq('user_id', invitee.id).maybeSingle()
    : { data: null };

  if (existingMember) {
    return NextResponse.json({ error: 'User already a member' }, { status: 400 });
  }

  // Check for existing pending invite
  const { data: existingInvite } = await admin
    .from('team_invites')
    .select('id')
    .eq('team_id', teamId)
    .eq('email', email)
    .eq('status', 'pending')
    .single();

  if (existingInvite) {
    return NextResponse.json({ error: 'Invite already pending' }, { status: 400 });
  }

  const token = randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  const { data: invite, error } = await admin.from('team_invites').insert({
    team_id: teamId,
    email,
    role: parsed.data.role,
    invited_by: userId,
    token,
    expires_at: expiresAt.toISOString(),
  }).select().single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  // TODO: Send invitation email

  // Audit log
  await logAudit('team.invite', 'team_invite', invite.id, { team_id: teamId, email, role });

  return NextResponse.json({ invite });
}