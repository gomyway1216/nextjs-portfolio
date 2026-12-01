import { NextRequest, NextResponse } from 'next/server';
import { getFirestore } from '@/lib/firebase-admin';
import { getOptionalUser } from '@/lib/auth-utils';
import { withActivityLog } from '@/app/api/_lib/withActivityLog';
import { SETTLI_GROUPS_COLLECTION } from '../../../../constants';
import type { SettliGroup } from '@/types/settli';
import { checkShareAccess, passcodePromptBody } from '@/app/api/_lib/shareAccess';
import { recordShareVisit } from '../../../_lib/shareVisit';

interface RouteParams {
  params: Promise<{ shareCode: string }>;
}

// GET /api/settli/groups/share/[shareCode] - Get group by share code
export const GET = withActivityLog('next_api.settli.groups.share.shareCode.GET', async (request: NextRequest, { params }: RouteParams) => {
  try {
    const { shareCode } = await params;
    const user = await getOptionalUser(request);
    const db = getFirestore();

    const snapshot = await db
      .collection(SETTLI_GROUPS_COLLECTION)
      .where('shareCode', '==', shareCode)
      .limit(1)
      .get();

    if (snapshot.empty) {
      return NextResponse.json({ error: 'Group not found' }, { status: 404 });
    }

    const groupDoc = snapshot.docs[0];
    const data = groupDoc.data();

    // A protected group without access only reveals what the passcode
    // prompt needs — no members, emails or payments — and the visit is
    // not recorded in the visitor's history.
    const access = await checkShareAccess(request, { id: groupDoc.id, data }, user);
    if (!access.ok) {
      return NextResponse.json(passcodePromptBody(groupDoc.id, data));
    }

    const group: SettliGroup = {
      id: groupDoc.id,
      name: data.name,
      description: data.description,
      currency: data.currency,
      exchangeRates: data.exchangeRates,
      createdBy: data.createdBy,
      shareCode: data.shareCode,
      hasPasscode: data.hasPasscode || false,
      members: data.members || [],
      isSettled: data.isSettled || false,
      settledAt: data.settledAt?.toDate?.()?.toISOString(),
      createdAt: data.createdAt?.toDate?.()?.toISOString() || data.createdAt,
      updatedAt: data.updatedAt?.toDate?.()?.toISOString() || data.updatedAt,
    };

    // Signed in with access: record the visit in "my groups" and link the
    // visitor's member entry (rules in recordShareVisit).
    if (user) {
      await recordShareVisit(db, groupDoc.ref, data, user);
    }

    return NextResponse.json(group);
  } catch (error) {
    console.error('Error fetching settli group by share code:', error);
    return NextResponse.json(
      { error: 'Failed to fetch settli group' },
      { status: 500 }
    );
  }
});
