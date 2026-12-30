import { NextRequest, NextResponse } from 'next/server';
import { currentUserId } from '@/lib/auth/require';
import { createAdminClient } from '@/lib/supabase/admin';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ jobId: string }> }
) {
  const admin = createAdminClient();
  const { jobId } = await params;

  const userId = await currentUserId();
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { data: job, error } = await createAdminClient()
    .from('simulation_jobs')
    .select('id, status, result, error, completed_at, actual_cost_credits')
    .eq('id', jobId)
    .eq('user_id', userId)
    .single();

  if (error || !job) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  if (job.status !== 'completed') {
    return NextResponse.json({ error: 'Simulation not completed' }, { status: 400 });
  }

  return NextResponse.json({ result: job.result });
}