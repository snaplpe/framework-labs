import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';

export async function POST(request: NextRequest) {
  const admin = createAdminClient();
  const body = await request.json();

  // This endpoint is called by other API routes to log audit entries
  // In production, validate the request comes from internal services
  const { action, resourceType, resourceId, metadata } = body;

  if (!action) {
    return NextResponse.json({ error: 'Action required' }, { status: 400 });
  }

  const { error } = await createAdminClient().from('audit_log').insert({
    action,
    resource_type: resourceType,
    resource_id: resourceId,
    metadata: metadata || {},
    // IP and user_agent set by middleware
  });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ success: true });
}

export async function GET(request: NextRequest) {
  const admin = createAdminClient();
  const searchParams = request.nextUrl.searchParams;

  const userId = request.headers.get('x-user-id');
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const page = parseInt(searchParams.get('page') || '1');
  const limit = parseInt(searchParams.get('limit') || '50');
  const action = searchParams.get('action') || '';
  const resourceType = searchParams.get('resourceType') || '';
  const resourceId = searchParams.get('resourceId') || '';

  let query = admin
    .from('audit_log')
    .select('*', { count: 'exact' })
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .range((page - 1) * limit, page * limit - 1);

  if (action) query = query.ilike('action', `%${action}%`);
  if (resourceType) query = query.eq('resource_type', resourceType);
  if (resourceId) query = query.eq('resource_id', resourceId);

  const { data, count, error } = await query;

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({
    logs: data,
    pagination: {
      page,
      limit,
      total: count || 0,
      totalPages: Math.ceil((count || 0) / limit),
    },
  });
}