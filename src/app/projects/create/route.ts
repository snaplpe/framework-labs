import { NextRequest, NextResponse } from 'next/server';
import { currentUserId } from '@/lib/auth/require';
import { createAdminClient } from '@/lib/supabase/admin';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';

const CreateProjectSchema = z.object({
  name: z.string().min(1).max(200),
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

export async function POST(request: NextRequest) {
  const admin = createAdminClient();
  const body = await request.json();

  const userId = await currentUserId();
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const parsed = CreateProjectSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid input', details: parsed.error.flatten() }, { status: 400 });
  }

  const { name, description, location, tags, isPublic } = parsed.data;

  const projectId = uuidv4();
  const { data: project, error } = await admin
    .from('projects')
    .insert({
      id: projectId,
      name: parsed.data.name,
      description: parsed.data.description,
      location: parsed.data.location,
      tags: parsed.data.tags || [],
      is_public: parsed.data.isPublic || false,
      owner_id: userId,
    })
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  // Add owner as project member
  await admin
    .from('project_members')
    .insert({
      project_id: projectId,
      user_id: userId,
      role: 'owner',
    });

  // Audit log
  await logAudit('project.create', 'project', projectId, { name: project.name });

  return NextResponse.json({ project });
}