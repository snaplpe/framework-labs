import { NextResponse } from 'next/server';
import { signOut } from '@/lib/auth/actions';

export async function POST() {
  const result = await signOut();

  if (result.error) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }

  const response = NextResponse.json({ success: true });
  return response;
}