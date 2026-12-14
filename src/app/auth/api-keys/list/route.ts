import { NextResponse } from 'next/server';
import { listAPIKeys } from '@/lib/auth/actions';

export async function GET() {
  const result = await listAPIKeys();

  if (result.error) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }

  return NextResponse.json({ keys: result.keys });
}