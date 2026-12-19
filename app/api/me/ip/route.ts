import { NextResponse, type NextRequest } from 'next/server';

/** Ағымдағы IP (ақ тізімге өзін қосу үшін) */
export async function GET(req: NextRequest) {
  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || req.headers.get('x-real-ip') || '';
  return NextResponse.json({ ip });
}
