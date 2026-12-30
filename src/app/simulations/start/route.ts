import { NextRequest, NextResponse } from 'next/server';
import { currentUserId } from '@/lib/auth/require';
import { createAdminClient } from '@/lib/supabase/admin';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';

const StartSimulationSchema = z.object({
  projectId: z.string().uuid(),
  scenarioId: z.string().uuid(),
  idempotencyKey: z.string().uuid(),
  parameters: z.record(z.string(), z.unknown()).optional(),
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

  const parsed = StartSimulationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
  }

  const { projectId, scenarioId, idempotencyKey, parameters } = parsed.data;

  // Idempotency check
  const { data: existing } = await admin
    .from('idempotency_keys')
    .select('response')
    .eq('key', idempotencyKey)
    .gt('expires_at', new Date().toISOString())
    .single();

  if (existing?.response) {
    return NextResponse.json(existing.response);
  }

  // Authorization: user must have Engineer+ access to project
  const { data: member } = await admin
    .from('project_members')
    .select('role')
    .eq('project_id', projectId)
    .eq('user_id', userId)
    .single();

  if (!member || !['owner', 'admin', 'engineer'].includes(member.role)) {
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 });
  }

  // Validate scenario exists and belongs to project
  const { data: scenario } = await admin
    .from('scenarios')
    .select('id, project_id, config')
    .eq('id', scenarioId)
    .eq('project_id', projectId)
    .single();

  if (!scenario) {
    return NextResponse.json({ error: 'Scenario not found' }, { status: 404 });
  }

  // Validate parameters against allowlist
  const allowedParams = ['mesh_density', 'time_step', 'solver_iterations'];
  const safeParams: Record<string, unknown> = {};
  if (parameters) {
    for (const [k, v] of Object.entries(parameters)) {
      if (allowedParams.includes(k)) safeParams[k] = v;
    }
  }

  // Create job record
  const jobId = uuidv4();
  const { error: jobError } = await admin.from('simulation_jobs').insert({
    id: jobId,
    project_id: projectId,
    user_id: userId,
    scenario_id: scenarioId,
    scenario_config: { ...scenario.config, ...safeParams },
    status: 'pending',
    idempotency_key: idempotencyKey,
  });

  if (jobError) {
    return NextResponse.json({ error: 'Failed to queue simulation' }, { status: 400 });
  }

  // Cache idempotency response
  const response = { jobId, status: 'queued' };
  await admin.from('idempotency_keys').insert({
    key: idempotencyKey,
    user_id: userId,
    response,
    expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
  });

  // Audit log
  await logAudit('simulation.start', 'simulation', jobId, { projectId, scenarioId });

  return NextResponse.json({ jobId, status: 'queued' });
}