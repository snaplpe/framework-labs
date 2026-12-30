import { NextRequest, NextResponse } from 'next/server';
import { currentUserId } from '@/lib/auth/require';
import { createAdminClient } from '@/lib/supabase/admin';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';

const CreateScenarioSchema = z.object({
  projectId: z.string().uuid(),
  name: z.string().min(1).max(200),
  description: z.string().max(5000).optional(),
  type: z.enum(['seismic', 'fire', 'flood', 'wind', 'blast', 'custom']),
  config: z.record(z.string(), z.unknown()).default({}),
  isTemplate: z.boolean().optional(),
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

  const parsed = CreateScenarioSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
  }

  const { projectId, name, description, type, config, isTemplate } = parsed.data;

  // Check user has engineer+ access
  const { data: member } = await admin
    .from('project_members')
    .select('role')
    .eq('project_id', projectId)
    .eq('user_id', userId)
    .single();

  if (!member || !['owner', 'admin', 'engineer'].includes(member.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const { data: scenario, error } = await admin.from('scenarios').insert({
    project_id: projectId,
    name,
    description,
    type,
    config: parsed.data.config,
    is_template: isTemplate || false,
    created_by: userId,
  }).select().single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  // Audit log
  await logAudit('scenario.create', 'scenario', scenario.id, { project_id: projectId, type });

  return NextResponse.json({ scenario });
}