import { NextRequest, NextResponse } from 'next/server';
import { currentUserId } from '@/lib/auth/require';
import { createAdminClient } from '@/lib/supabase/admin';

export async function GET(request: NextRequest) {
  const admin = createAdminClient();

  const userId = await currentUserId();
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const searchParams = request.nextUrl.searchParams;
  const page = parseInt(searchParams.get('page') || '1');
  const limit = parseInt(searchParams.get('limit') || '20');

  // Get teams where user is a member
  const { data: memberships, error: memberError } = await admin
    .from('team_members')
    .select('team_id, role')
    .eq('user_id', userId);

  if (memberError) {
    return NextResponse.json({ error: memberError.message }, { status: 400 });
  }

  const teamIds = memberships?.map(m => m.team_id) || [];

  if (teamIds.length === 0) {
    return NextResponse.json({ teams: [], pagination: { page, limit, total: 0, totalPages: 0 } });
  }

  const { data: teams, count, error } = await createAdminClient()
    .from('teams')
    .select('*', { count: 'exact' })
    .in('id', teamIds)
    .order('created_at', { ascending: false })
    .range((page - 1) * limit, page * limit - 1);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({
    teams,
    pagination: {
      page,
      limit,
      total: count || 0,
      totalPages: Math.ceil((count || 0) / limit),
    },
  });
}