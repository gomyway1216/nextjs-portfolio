import type { DocumentData, DocumentReference, Firestore } from 'firebase-admin/firestore';
import { getServerTimestamp } from '@/lib/firebase-admin';
import { isLinkedShareMember, type ShareCaller } from '@/app/api/_lib/shareAccess';
import { SETTLI_USER_HISTORY_COLLECTION } from '../../constants';
import type { Member } from '@/types/settli';

/**
 * Record a signed-in visitor's visit to a group they have access to: add it
 * to their "my groups" history and link them to their member entry.
 *
 * Callers must only call this once access is granted. Member emails can be
 * edited by anyone with access, so linking also requires a verified token
 * email equal to the email of a member that isn't linked yet, and that the
 * visitor isn't linked to another member already. Mutates `data.members`
 * so the caller's response shows the link.
 */
export async function recordShareVisit(
  db: Firestore,
  groupRef: DocumentReference,
  data: DocumentData,
  user: ShareCaller,
): Promise<void> {
  const existingHistory = await db
    .collection(SETTLI_USER_HISTORY_COLLECTION)
    .where('userId', '==', user.uid)
    .where('groupId', '==', groupRef.id)
    .get();

  if (existingHistory.empty) {
    await db.collection(SETTLI_USER_HISTORY_COLLECTION).add({
      userId: user.uid,
      groupId: groupRef.id,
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

  const members: Member[] = data.members || [];
  const matchingMember = user.email && user.emailVerified
    ? members.find((m) => !!m && !m.userId && typeof m.email === 'string' && m.email === user.email)
    : undefined;
  if (matchingMember && !isLinkedShareMember(data, user)) {
    matchingMember.userId = user.uid;
    await groupRef.update({
      members,
      updatedAt: getServerTimestamp(),
    });
  }
}
