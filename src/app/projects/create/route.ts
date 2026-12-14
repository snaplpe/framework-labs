import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { logAudit } from '@/lib/db/audit';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';

const CreateProjectSchema = z.object({
  name: z.string().min(1).max(200),
  description: z.string().max(5000).optional(),
  location: z.string().max(500).optional(),
  tags: z.array(z.string()).optional(),
  isPublic: z.boolean().optional(),
});

export async function POST(request: NextRequest) {
  const admin = createAdminClient();
  const body = await request.json();

  // Get user from auth header or session
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  // In production, validate the JWT token here
  // For now, we'll extract user from a custom header set by middleware
  const userId = request.headers.get('x-user-id');
  if (!userId) {
    return NextResponse.json({ error: 'User not found' }, { status: 401 });
  }

  const parsed = CreateProjectSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid input', details: parsed.error.flatten() }, { status: 400 });
  }

  const { name, description, location, tags, isPublic } = parsed.data;

  const projectId = uuidv4();
  const { data: project, error } = await createAdminClient()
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
  await createAdminClient()
    .from('project_members')
    .insert({
      project_id: projectId,
      user_id: userId,
      role: 'owner',
    });

  // Audit log
  await fetch(`${process.env.NEXT_PUBLIC_APP_URL}/api/audit/log`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'project.create',
      resource_type: 'project',
      resource_id: projectId,
      metadata: { name: project.name },
    }),
  });

  return NextResponse.json({ project });
}