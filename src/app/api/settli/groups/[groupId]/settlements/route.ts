import { NextRequest, NextResponse } from 'next/server';
import { getFirestore } from '@/lib/firebase-admin';
import { withActivityLog } from '@/app/api/_lib/withActivityLog';
import { checkShareAccess } from '@/app/api/_lib/shareAccess';
import {
  SETTLI_GROUPS_COLLECTION,
  SETTLI_PAYMENTS_COLLECTION,
} from '../../../../constants';
import type { Payment, Member } from '@/types/settli';
import { calculateMultiCurrencySettlement } from '@/lib/settliAlgorithm';

interface RouteParams {
  params: Promise<{ groupId: string }>;
}

// GET /api/settli/groups/[groupId]/settlements - Calculate settlements
export const GET = withActivityLog('next_api.settli.groups.groupId.settlements.GET', async (request: NextRequest, { params }: RouteParams) => {
  try {
    const { groupId } = await params;
    const db = getFirestore();

    // Get group
    const groupDoc = await db.collection(SETTLI_GROUPS_COLLECTION).doc(groupId).get();
    if (!groupDoc.exists) {
      return NextResponse.json({ error: 'Group not found' }, { status: 404 });
    }

    const groupData = groupDoc.data()!;
    const access = await checkShareAccess(request, { id: groupDoc.id, data: groupData });
    if (!access.ok) return access.response;

    const members: Member[] = groupData.members || [];

    // Get all payments for this group
    const paymentsSnapshot = await db
      .collection(SETTLI_PAYMENTS_COLLECTION)
      .where('groupId', '==', groupId)
      .get();

    const payments: Payment[] = paymentsSnapshot.docs.map((doc) => {
      const data = doc.data();
      return {
        id: doc.id,
        groupId: data.groupId,
        payerId: data.payerId,
        amount: data.amount,
        currency: data.currency,
        description: data.description,
        category: data.category,
        date: data.date?.toDate?.()?.toISOString() || data.date,
        splitType: data.splitType,
        participants: data.participants || [],
        createdBy: data.createdBy,
        createdAt: data.createdAt?.toDate?.()?.toISOString() || data.createdAt,
        updatedAt: data.updatedAt?.toDate?.()?.toISOString() || data.updatedAt,
      };
    });

    // Calculate settlements grouped by currency
    const calculation = calculateMultiCurrencySettlement(
      payments,
      members,
      groupData.currency
    );

    return NextResponse.json(calculation);
  } catch (error) {
    console.error('Error calculating settlements:', error);
    return NextResponse.json(
      { error: 'Failed to calculate settlements' },
      { status: 500 }
    );
  }
});
