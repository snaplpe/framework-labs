import { NextRequest, NextResponse } from 'next/server';
import { currentUserId } from '@/lib/auth/require';
import { createAdminClient } from '@/lib/supabase/admin';
import { logAudit } from '@/lib/db/audit';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';

const CreateTeamSchema = z.object({
  name: z.string().min(1).max(100),
  slug: z.string().min(1).max(50).regex(/^[a-z0-9-]+$/),
  billingEmail: z.string().email().optional(),
});

export async function POST(request: NextRequest) {
  const admin = createAdminClient();
  const body = await request.json();

  const userId = await currentUserId();
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const parsed = CreateTeamSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
  }

  const { name, slug, billingEmail } = parsed.data;

  // Check if slug is taken
  const { data: existing } = await admin
    .from('teams')
    .select('id')
    .eq('slug', slug)
    .single();

  if (existing) {
    return NextResponse.json({ error: 'Slug already taken' }, { status: 400 });
  }

  const teamId = uuidv4();
  const { data: team, error } = await admin
    .from('teams')
    .insert({
      id: teamId,
      name,
      slug,
      owner_id: userId,
      billing_email: billingEmail,
    })
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  // Add owner as team member
  await admin.from('team_members').insert({
    team_id: teamId,
    user_id: userId,
    role: 'owner',
  });

  // Audit log
  await logAudit('team.create', 'team', teamId, { name, slug }, userId);

  return NextResponse.json({ team });
}