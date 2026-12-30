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
  const search = searchParams.get('search') || '';
  const tag = searchParams.get('tag') || '';

  let query = admin
    .from('projects')
    .select(`
      *,
      project_members!inner(user_id, role)
    `, { count: 'exact' })
    .eq('project_members.user_id', userId)
    .order('updated_at', { ascending: false })
    .range((page - 1) * limit, page * limit - 1);

  if (search) {
    query = query.ilike('name', `%${search}%`);
  }

  if (tag) {
    query = query.contains('tags', [tag]);
  }

  const { data, count, error } = await query;

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({
    projects: data,
    pagination: {
      page,
      limit,
      total: count || 0,
      totalPages: Math.ceil((count || 0) / limit),
    },
  });
}