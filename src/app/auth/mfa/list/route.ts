import { NextResponse } from 'next/server';
import { listMFAFactors } from '@/lib/auth/actions';

export async function GET() {
  const result = await listMFAFactors();

  if (result.error) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }

  return NextResponse.json({ factors: result.factors });
}