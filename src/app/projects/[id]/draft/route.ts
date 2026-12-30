import { NextRequest, NextResponse } from 'next/server';
import { currentUserId } from '@/lib/auth/require';
import { createAdminClient } from '@/lib/supabase/admin';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const admin = createAdminClient();
  const { id } = await params;

  const userId = await currentUserId();
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  // Check access
  const { data: member } = await createAdminClient()
    .from('project_members')
    .select('role')
    .eq('project_id', id)
    .eq('user_id', userId)
    .single();

  if (!member) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  const { data: draft, error } = await createAdminClient()
    .from('project_drafts')
    .select('*')
    .eq('project_id', id)
    .eq('user_id', userId)
    .single();

  if (error || !draft) {
    return NextResponse.json({ draft: null });
  }

  return NextResponse.json({ draft });
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const admin = createAdminClient();
  const { id } = await params;

  const userId = await currentUserId();
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  // Check access
  const { data: member } = await createAdminClient()
    .from('project_members')
    .select('role')
    .eq('project_id', id)
    .eq('user_id', userId)
    .single();

  if (!member) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  const body = await request.json();

  // Validate draft size (max 5MB)
  const draftSize = JSON.stringify(body).length;
  if (draftSize > 5 * 1024 * 1024) {
    return NextResponse.json({ error: 'Draft too large (max 5MB)' }, { status: 400 });
  }

  const { data: draft, error } = await createAdminClient()
    .from('project_drafts')
    .upsert({
      project_id: id,
      user_id: userId,
      data: body,
      updated_at: new Date().toISOString(),
      expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    })
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ draft });
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const admin = createAdminClient();

  const userId = await currentUserId();
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { id } = await params;

  const { error } = await createAdminClient()
    .from('project_drafts')
    .delete()
    .eq('project_id', id)
    .eq('user_id', userId);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ success: true });
}