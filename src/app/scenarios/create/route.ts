import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { logAudit } from '@/lib/db/audit';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';

const CreateScenarioSchema = z.object({
  projectId: z.string().uuid(),
  name: z.string().min(1).max(200),
  description: z.string().max(5000).optional(),
  type: z.enum(['seismic', 'fire', 'flood', 'wind', 'blast', 'custom']),
  config: z.record(z.unknown()).default({}),
  isTemplate: z.boolean().optional(),
});

export async function POST(request: NextRequest) {
  const admin = createAdminClient();
  const body = await request.json();

  const userId = request.headers.get('x-user-id');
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
  await fetch(`${process.env.NEXT_PUBLIC_APP_URL}/api/audit/log`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'scenario.create',
      resource_type: 'scenario',
      resource_id: scenario.id,
      metadata: { project_id: projectId, type },
    }),
  });

  return NextResponse.json({ scenario });
}