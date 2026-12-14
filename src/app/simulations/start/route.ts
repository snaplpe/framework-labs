import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { logAudit } from '@/lib/db/audit';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';

const StartSimulationSchema = z.object({
  projectId: z.string().uuid(),
  scenarioId: z.string().uuid(),
  idempotencyKey: z.string().uuid(),
  parameters: z.record(z.unknown()).optional(),
});

export async function POST(request: NextRequest) {
  const admin = createAdminClient();
  const body = await request.json();

  const userId = request.headers.get('x-user-id');
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const parsed = z.object({
    projectId: z.string().uuid(),
    scenarioId: z.string().uuid(),
    idempotencyKey: z.string().uuid(),
    parameters: z.record(z.unknown()).optional(),
  }).safeParse(body);

  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
  }

  const { projectId, scenarioId, idempotencyKey, parameters } = parsed.data;

  // Idempotency check
  const { data: existing } = await createAdminClient()
    .from('idempotency_keys')
    .select('response')
    .eq('key', idempotencyKey)
    .gt('expires_at', new Date().toISOString())
    .single();

  if (existing?.response) {
    return NextResponse.json(existing.response);
  }

  // Authorization: user must have Engineer+ access to project
  const { data: member } = await createAdminClient()
    .from('project_members')
    .select('role')
    .eq('project_id', projectId)
    .eq('user_id', userId)
    .single();

  if (!member || !['owner', 'admin', 'engineer'].includes(member.role)) {
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 });
  }

  // Rate limit per user
  // (Rate limiting is handled by middleware)

  // Validate scenario exists and belongs to project
  const { data: scenario } = await createAdminClient()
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
  const jobId = crypto.randomUUID();
  const { error: jobError } = await createAdminClient().from('simulation_jobs').insert({
    id: crypto.randomUUID(),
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

  // Queue to Redis (Modal worker picks up)
  // This would integrate with your queue system
  // await queue.add('run', { jobId });

  // Cache idempotency response
  const response = { jobId, status: 'queued' };
  await createAdminClient().from('idempotency_keys').insert({
    key: idempotencyKey,
    user_id: userId,
    response,
    expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
  });

  // Audit log
  await fetch(`${process.env.NEXT_PUBLIC_APP_URL}/api/audit/log`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'simulation.start',
      resource_type: 'simulation',
      resource_id: jobId,
      metadata: { projectId, scenarioId },
    }),
  );

  return NextResponse.json({ jobId, status: 'queued' });
}