import { NextRequest, NextResponse } from 'next/server';
import { getFirestore } from '@/lib/firebase-admin';
import { KUIZU_CUSTOM_QUIZZES_COLLECTION } from '../../../../constants';
import { withActivityLog } from '@/app/api/_lib/withActivityLog';
import { isPasscodeSatisfied } from '@/app/api/_lib/sharePasscode';

interface RouteParams {
  params: Promise<{ quizId: string }>;
}

// POST /api/kuizu/custom/[quizId]/verify - Verify passcode
export const POST = withActivityLog('next_api.kuizu.custom.quizId.verify.POST', async (request: NextRequest, { params }: RouteParams) => {
  try {
    const { quizId } = await params;
    let passcode: unknown;
    try {
      passcode = (await request.json())?.passcode;
    } catch {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
    }

    if (typeof passcode !== 'string' || !passcode) {
      return NextResponse.json(
        { error: 'Passcode is required' },
        { status: 400 }
      );
    }

    const db = getFirestore();
    const quizDoc = await db.collection(KUIZU_CUSTOM_QUIZZES_COLLECTION).doc(quizId).get();

    if (!quizDoc.exists) {
      return NextResponse.json({ error: 'Quiz not found' }, { status: 404 });
    }

    const data = quizDoc.data()!;

    if (!data.hasPasscode || !data.passcodeHash) {
      return NextResponse.json({ verified: true });
    }

    const verified = isPasscodeSatisfied(true, data.passcodeHash, passcode);

    if (!verified) {
      return NextResponse.json(
        { error: 'Invalid passcode', verified: false },
        { status: 401 }
      );
    }

    return NextResponse.json({ verified: true });
  } catch (error) {
    console.error('Error verifying quiz passcode:', error);
    return NextResponse.json(
      { error: 'Failed to verify passcode' },
      { status: 500 }
    );
  }
});
