import { NextResponse } from 'next/server';
import { acceptTerms } from '@/lib/auth/actions';

export async function POST() {
  const result = await acceptTerms();

  if (result.error) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }

  return NextResponse.json({ success: true });
}