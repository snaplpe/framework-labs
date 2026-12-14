import { NextRequest, NextResponse } from 'next/server';
import { enableMFA } from '@/lib/auth/actions';

export async function POST() {
  const result = await enableMFA();

  if (result.error) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }

  return NextResponse.json({ factor: result.factor });
}