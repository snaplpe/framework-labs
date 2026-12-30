import { NextRequest, NextResponse } from 'next/server';
import { currentUserId } from '@/lib/auth/require';
import { createAdminClient } from '@/lib/supabase/admin';
import { z } from 'zod';

const UpdateProjectSchema = z.object({
  name: z.string().min(1).max(200).optional(),
  description: z.string().max(5000).optional(),
  location: z.string().max(500).optional(),
  tags: z.array(z.string()).optional(),
  isPublic: z.boolean().optional(),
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

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const admin = (await import('@/lib/supabase/admin')).createAdminClient();
  const { id } = await params;

  const userId = await currentUserId();
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  // Check access
  const { data: member } = await admin
    .from('project_members')
    .select('role')
    .eq('project_id', id)
    .eq('user_id', userId)
    .single();

  if (!member) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  const { data: project, error } = await admin
    .from('projects')
    .select('*')
    .eq('id', id)
    .single();

  if (error || !project) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  return NextResponse.json({ project });
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const admin = (await import('@/lib/supabase/admin')).createAdminClient();
  const { id } = await params;

  const userId = await currentUserId();
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  // Check admin/owner access
  const { data: member } = await admin
    .from('project_members')
    .select('role')
    .eq('project_id', id)
    .eq('user_id', userId)
    .single();

  if (!member || !['owner', 'admin'].includes(member.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const body = await request.json();
  const parsed = z.object({
    name: z.string().min(1).max(200).optional(),
    description: z.string().max(5000).optional(),
    location: z.string().max(500).optional(),
    tags: z.array(z.string()).optional(),
    isPublic: z.boolean().optional(),
  }).safeParse(body);

  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
  }

  const { data: project, error } = await admin
    .from('projects')
    .update(parsed.data)
    .eq('id', id)
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  // Audit log
  await logAudit('project.update', 'project', id, parsed.data);

  return NextResponse.json({ project });
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const admin = (await import('@/lib/supabase/admin')).createAdminClient();
  const { id } = await params;

  const userId = await currentUserId();
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  // Check owner access
  const { data: member } = await admin
    .from('project_members')
    .select('role')
    .eq('project_id', id)
    .eq('user_id', userId)
    .single();

  if (!member || member.role !== 'owner') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const { error } = await admin
    .from('projects')
    .delete()
    .eq('id', id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  // Audit log
  await logAudit('project.delete', 'project', id, {});

  return NextResponse.json({ success: true });
}