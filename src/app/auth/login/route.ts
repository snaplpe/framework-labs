import { NextRequest, NextResponse } from 'next/server';
import { signIn } from '@/lib/auth/actions';

export async function POST(request: NextRequest) {
  const formData = await request.formData();
  const result = await signIn(formData);

  if (result.error) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }

  // Set auth cookies via response
  const response = NextResponse.json({ user: result.user, session: result.session });
  return response;
}