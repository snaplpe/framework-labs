import { NextResponse } from 'next/server';
import { revokeAllSessions } from '@/lib/auth/actions';

export async function POST() {
  const result = await revokeAllSessions();

  if (result.error) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }

  return NextResponse.json({ success: true });
}