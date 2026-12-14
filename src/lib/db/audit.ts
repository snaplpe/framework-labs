import { createAdminClient } from '@/lib/supabase/admin';

export async function logAudit(
  action: string,
  resourceType: string | null = null,
  resourceId: string | null = null,
  metadata: Record<string, unknown> = {}
): Promise<void> {
  try {
    const admin = createAdminClient();

    await admin.from('audit_log').insert({
      action,
      resource_type: resourceType,
      resource_id: resourceId,
      metadata,
      // IP and user_agent will be set by middleware
    });
  } catch (error) {
    // Fail silently - audit logging should never break the main flow
    console.error('Audit log failed:', error);
  }
}

export async function getAuditLog(params: {
  userId?: string;
  action?: string;
  resourceType?: string;
  resourceId?: string;
  startDate?: Date;
  endDate?: Date;
  limit?: number;
  offset?: number;
}) {
  const admin = createAdminClient();

  let query = admin
    .from('audit_log')
    .select('*', { count: 'exact' })
    .order('created_at', { ascending: false });

  if (params.userId) query = query.eq('user_id', params.userId);
  if (params.action) query = query.ilike('action', `%${params.action}%`);
  if (params.resourceType) query = query.eq('resource_type', params.resourceType);
  if (params.resourceId) query = query.eq('resource_id', params.resourceId);
  if (params.startDate) query = query.gte('created_at', params.startDate.toISOString());
  if (params.endDate) query = query.lte('created_at', params.endDate.toISOString());

  if (params.limit) query = query.limit(params.limit);
  if (params.offset) query = query.range(params.offset, params.offset + (params.limit || 50) - 1);

  return query;
}

export async function getAuditStats(userId?: string) {
  const admin = createAdminClient();

  let query = admin.from('audit_log').select('action, created_at', { count: 'exact' });

  if (userId) query = query.eq('user_id', userId);

  const { data, count } = await query;

  // Group by action
  const actionCounts = data?.reduce((acc, row) => {
    acc[row.action] = (acc[row.action] || 0) + 1;
    return acc;
  }, {} as Record<string, number>) || {};

  return { total: count || 0, actionCounts };
}