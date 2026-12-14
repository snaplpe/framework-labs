import { NextRequest, NextResponse } from 'next/server';
import { signUp } from '@/lib/auth/actions';

export async function POST(request: NextRequest) {
  const formData = await request.formData();
  const result = await signUp(formData);

  if (result.error) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }

  return NextResponse.json({ user: result.user, session: result.session });
}