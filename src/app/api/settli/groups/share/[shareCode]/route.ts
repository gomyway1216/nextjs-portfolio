import { NextRequest, NextResponse } from 'next/server';
import { getFirestore, getServerTimestamp } from '@/lib/firebase-admin';
import { getOptionalUser } from '@/lib/auth-utils';
import { withActivityLog } from '@/app/api/_lib/withActivityLog';
import {
  SETTLI_GROUPS_COLLECTION,
  SETTLI_USER_HISTORY_COLLECTION,
} from '../../../../constants';
import type { Member, SettliGroup } from '@/types/settli';
import {
  checkShareAccess,
  isLinkedShareMember,
  passcodePromptBody,
} from '@/app/api/_lib/shareAccess';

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

    // If user is logged in and not already in history, add them
    if (user) {
      const existingHistory = await db
        .collection(SETTLI_USER_HISTORY_COLLECTION)
        .where('userId', '==', user.uid)
        .where('groupId', '==', groupDoc.id)
        .get();

      if (existingHistory.empty) {
        await db.collection(SETTLI_USER_HISTORY_COLLECTION).add({
          userId: user.uid,
          groupId: groupDoc.id,
          groupName: data.name,
          role: 'member',
          totalPaid: 0,
          totalOwed: 0,
          currency: data.currency,
          isSettled: data.isSettled || false,
          createdAt: getServerTimestamp(),
          updatedAt: getServerTimestamp(),
        });

      }

      // Link the visitor to an unlinked member entry with the same email.
      // Member emails are editable by anyone with access, so this only
      // happens once access is already granted (above), when the token's
      // email is verified, and when the visitor is not linked to any member
      // yet — an edited email can't attach a stranger to the group.
      const members: Member[] = data.members || [];
      const matchingMember = user.email && user.emailVerified
        ? members.find((m) => !!m && !m.userId && typeof m.email === 'string' && m.email === user.email)
        : undefined;
      if (matchingMember && !isLinkedShareMember(data, user)) {
        matchingMember.userId = user.uid;
        await groupDoc.ref.update({
          members,
          updatedAt: getServerTimestamp(),
        });
      }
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
