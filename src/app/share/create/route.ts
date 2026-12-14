import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { logAudit } from '@/lib/db/audit';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';

const CreateShareLinkSchema = z.object({
  projectId: z.string().uuid(),
  permission: z.enum(['view', 'comment', 'edit']),
  expiresAt: z.string().datetime().optional(),
  maxUses: z.number().int().positive().optional(),
});

export async function POST(request: NextRequest) {
  const admin = createAdminClient();
  const body = await request.json();

  const userId = request.headers.get('x-user-id');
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

  const token = crypto.randomBytes(32).toString('hex');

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
  await fetch(`${process.env.NEXT_PUBLIC_APP_URL}/api/audit/log`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'share.create',
      resource_type: 'share_link',
      resource_id: link.id,
      metadata: { project_id: projectId, permission },
    }),
  });

  const shareUrl = `${process.env.NEXT_PUBLIC_APP_URL}/shared/${token}`;

  return NextResponse.json({ link: { ...link, shareUrl } });
}