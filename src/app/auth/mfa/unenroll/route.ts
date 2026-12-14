import { NextRequest, NextResponse } from 'next/server';
import { unenrollMFA } from '@/lib/auth/actions';

export async function POST(request: NextRequest) {
  const formData = await request.formData();
  const result = await unenrollMFA(formData);

  if (result.error) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }

  return NextResponse.json({ success: true });
}