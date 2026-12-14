import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { logAudit } from '@/lib/db/audit';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ jobId: string }> }
) {
  const admin = createAdminClient();
  const { jobId } = await params;

  const userId = request.headers.get('x-user-id');
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { data: job, error: fetchError } = await admin
    .from('simulation_jobs')
    .select('status, user_id')
    .eq('id', jobId)
    .single();

  if (fetchError || !job) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  if (job.user_id !== userId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  if (!['pending', 'queued'].includes(job.status)) {
    return NextResponse.json({ error: 'Cannot cancel running or completed simulation' }, { status: 400 });
  }

  const { error } = await admin
    .from('simulation_jobs')
    .update({ status: 'cancelled' })
    .eq('id', jobId);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  // Audit log
  await fetch(`${process.env.NEXT_PUBLIC_APP_URL}/api/audit/log`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'simulation.cancel',
      resource_type: 'simulation',
      resource_id: jobId,
    }),
  });

  return NextResponse.json({ success: true });
}