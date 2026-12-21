import { NextRequest, NextResponse } from 'next/server';
import { getAuth } from '@/lib/firebase-admin';
import { isAdmin } from '@/lib/auth-utils';

import { withActivityLog } from '@/app/api/_lib/withActivityLog';
const SESSION_COOKIE_NAME = '__session';
// A per-visitor answer (uid, email, admin flag): never kept by a shared cache.
const headers = { 'Cache-Control': 'private, no-store' };

export const GET = withActivityLog('next_api.auth.verify.GET', async (request: NextRequest) => {
  try {
    const sessionCookie = request.cookies.get(SESSION_COOKIE_NAME)?.value;

    if (!sessionCookie) {
      return NextResponse.json({ error: 'No session' }, { status: 401, headers });
    }

    const auth = getAuth();
    const decodedClaims = await auth.verifySessionCookie(sessionCookie, true);

    return NextResponse.json({
      uid: decodedClaims.uid,
      email: decodedClaims.email,
      isAdmin: isAdmin(decodedClaims),
    }, { headers });
  } catch (error) {
    console.error('Session verification error:', error);
    return NextResponse.json({ error: 'Invalid session' }, { status: 401, headers });
  }
});
