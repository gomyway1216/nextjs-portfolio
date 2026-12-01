import { NextRequest, NextResponse } from 'next/server';
import { getFirestore, getServerTimestamp } from '@/lib/firebase-admin';
import { getOptionalUser } from '@/lib/auth-utils';
import { SETTLI_GROUPS_COLLECTION, SETTLI_USER_HISTORY_COLLECTION } from '../../../../constants';
import type { CreateMemberInput, Member } from '@/types/settli';
import { v4 as uuidv4 } from 'uuid';

import { withActivityLog } from '@/app/api/_lib/withActivityLog';
import { checkShareAccess, isLinkedShareMember } from '@/app/api/_lib/shareAccess';
interface RouteParams {
  params: Promise<{ groupId: string }>;
}

// POST /api/settli/groups/[groupId]/members - Add a new member
export const POST = withActivityLog('next_api.settli.groups.groupId.members.POST', async (request: NextRequest, { params }: RouteParams) => {
  try {
    const { groupId } = await params;
    const body: CreateMemberInput = await request.json();
    const user = await getOptionalUser(request);
    const db = getFirestore();

    // Validate required fields
    if (!body.name) {
      return NextResponse.json(
        { error: 'Member name is required' },
        { status: 400 }
      );
    }

    const groupRef = db.collection(SETTLI_GROUPS_COLLECTION).doc(groupId);
    const groupDoc = await groupRef.get();

    if (!groupDoc.exists) {
      return NextResponse.json({ error: 'Group not found' }, { status: 404 });
    }

    const groupData = groupDoc.data()!;
    const access = await checkShareAccess(request, { id: groupDoc.id, data: groupData }, user);
    if (!access.ok) return access.response;

    const members: Member[] = groupData.members || [];

    // Check if email already exists
    if (body.email) {
      const existingMember = members.find((m) => m.email === body.email);
      if (existingMember) {
        return NextResponse.json(
          { error: 'A member with this email already exists' },
          { status: 400 }
        );
      }
    }

    const newMember: Member = {
      id: uuidv4(),
      name: body.name,
      weight: body.weight ?? 1,
      joinedAt: new Date().toISOString(),
      isActive: true,
    };

    // Only add email if provided (Firestore doesn't accept undefined)
    if (body.email) {
      newMember.email = body.email;
    }

    // A signed-in user adding themselves is linked to the new member, but
    // only with a verified token email and if they aren't linked already.
    const addingSelf = !!user
      && !!user.email
      && user.emailVerified === true
      && body.email === user.email
      && !isLinkedShareMember(groupData, user);
    if (addingSelf && user) {
      newMember.userId = user.uid;
    }

    members.push(newMember);

    await groupRef.update({
      members,
      updatedAt: getServerTimestamp(),
    });

    // If user added themselves and they're logged in, add to history
    if (addingSelf && user) {
      const existingHistory = await db
        .collection(SETTLI_USER_HISTORY_COLLECTION)
        .where('userId', '==', user.uid)
        .where('groupId', '==', groupId)
        .get();

      if (existingHistory.empty) {
        await db.collection(SETTLI_USER_HISTORY_COLLECTION).add({
          userId: user.uid,
          groupId,
          groupName: groupData.name,
          role: 'member',
          totalPaid: 0,
          totalOwed: 0,
          currency: groupData.currency,
          isSettled: groupData.isSettled || false,
          createdAt: getServerTimestamp(),
          updatedAt: getServerTimestamp(),
        });
      }
    }

    return NextResponse.json(
      {
        id: newMember.id,
        message: 'Member added successfully',
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('Error adding member:', error);
    return NextResponse.json(
      { error: 'Failed to add member' },
      { status: 500 }
    );
  }
});
