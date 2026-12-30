import { NextRequest, NextResponse } from 'next/server';
import { randomBytes } from 'node:crypto';
import { currentUserId } from '@/lib/auth/require';
import { createAdminClient } from '@/lib/supabase/admin';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';

const CreateShareLinkSchema = z.object({
  projectId: z.string().uuid(),
  permission: z.enum(['view', 'comment', 'edit']),
  expiresAt: z.string().datetime().optional(),
  maxUses: z.number().int().positive().optional(),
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

  const parsed = CreateShareLinkSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
  }

  const { projectId, permission, expiresAt, maxUses } = parsed.data;

  // Check user has permission to create share links
  const { data: member } = await admin
    .from('project_members')
    .select('role')
    .eq('project_id', projectId)
    .eq('user_id', userId)
    .single();

  if (!member || !['owner', 'admin', 'engineer'].includes(member.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const token = randomBytes(32).toString('hex');

  const { data: link, error } = await admin.from('share_links').insert({
    project_id: projectId,
    created_by: userId,
    permission: parsed.data.permission,
    token,
    expires_at: expiresAt ? new Date(expiresAt).toISOString() : null,
    max_uses: parsed.data.maxUses,
  }).select().single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  // Audit log
  await logAudit('share.create', 'share_link', link.id, { project_id: projectId, permission });

  const shareUrl = `${APP_URL}/shared/${token}`;

  return NextResponse.json({ link: { ...link, shareUrl } });
}