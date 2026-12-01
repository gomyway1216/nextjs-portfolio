import { NextRequest, NextResponse } from 'next/server';
import { getFirestore, getServerTimestamp } from '@/lib/firebase-admin';
import { getOptionalUser } from '@/lib/auth-utils';
import { withActivityLog } from '@/app/api/_lib/withActivityLog';
import {
  KAIMONO_LISTS_COLLECTION,
  KAIMONO_USER_HISTORY_COLLECTION,
} from '../../../constants';
import type { ShoppingList, UpdateShoppingListInput } from '@/types/kaimono';
import { hashPasscode } from '@/app/api/_lib/sharePasscode';
import {
  checkShareAccess,
  passcodePromptBody,
  requireShareCreator,
} from '@/app/api/_lib/shareAccess';

interface RouteParams {
  params: Promise<{ listId: string }>;
}

// GET /api/kaimono/lists/[listId]
export const GET = withActivityLog('next_api.kaimono.lists.listId.GET', async (request: NextRequest, { params }: RouteParams) => {
  try {
    const { listId } = await params;
    const db = getFirestore();

    const listDoc = await db.collection(KAIMONO_LISTS_COLLECTION).doc(listId).get();

    if (!listDoc.exists) {
      return NextResponse.json({ error: 'List not found' }, { status: 404 });
    }

    const data = listDoc.data()!;

    // The passcode itself (x-share-passcode) is the proof for visitors,
    // hash-compared server-side on every request; the signed-in creator
    // and linked members need no passcode.
    const hasPasscode = data.hasPasscode || false;
    const access = await checkShareAccess(request, { id: listDoc.id, data });

    if (!access.ok) {
      return NextResponse.json(passcodePromptBody(listDoc.id, data));
    }

    const list: ShoppingList = {
      id: listDoc.id,
      name: data.name,
      date: data.date,
      budget: data.budget,
      currency: data.currency,
      createdBy: data.createdBy,
      shareCode: data.shareCode,
      hasPasscode,
      members: data.members || [],
      items: data.items || [],
      stores: data.stores || [],
      isCompleted: data.isCompleted || false,
      completedAt: data.completedAt?.toDate?.()?.toISOString(),
      totalSpent: data.totalSpent || 0,
      createdAt: data.createdAt?.toDate?.()?.toISOString() || data.createdAt,
      updatedAt: data.updatedAt?.toDate?.()?.toISOString() || data.updatedAt,
    };

    return NextResponse.json(list);
  } catch (error) {
    console.error('Error fetching kaimono list:', error);
    return NextResponse.json(
      { error: 'Failed to fetch shopping list' },
      { status: 500 }
    );
  }
});

// PUT /api/kaimono/lists/[listId]
export const PUT = withActivityLog('next_api.kaimono.lists.listId.PUT', async (request: NextRequest, { params }: RouteParams) => {
  try {
    const { listId } = await params;
    const body: UpdateShoppingListInput = await request.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: 'Request body must be an object' }, { status: 400 });
    }
    const db = getFirestore();

    const listRef = db.collection(KAIMONO_LISTS_COLLECTION).doc(listId);
    const listDoc = await listRef.get();

    if (!listDoc.exists) {
      return NextResponse.json({ error: 'List not found' }, { status: 404 });
    }

    const listData = listDoc.data()!;
    const access = await checkShareAccess(request, { id: listDoc.id, data: listData });
    if (!access.ok) return access.response;

    // Setting, changing or removing the passcode is for the creator only.
    if (body.passcode !== undefined) {
      const denied = requireShareCreator(
        listData,
        access.caller,
        'Only the creator can change the passcode',
      );
      if (denied) return denied;
      if (body.passcode !== null && (typeof body.passcode !== 'string' || body.passcode.length === 0)) {
        return NextResponse.json({ error: 'passcode must be a non-empty string or null' }, { status: 400 });
      }
    }

    const updateData: Record<string, unknown> = {
      updatedAt: getServerTimestamp(),
    };

    if (body.name !== undefined) updateData.name = body.name;
    if (body.date !== undefined) updateData.date = body.date;
    if (body.budget !== undefined) updateData.budget = body.budget;
    if (body.currency !== undefined) updateData.currency = body.currency;
    if (body.stores !== undefined) updateData.stores = body.stores;
    if (body.isCompleted !== undefined) {
      updateData.isCompleted = body.isCompleted;
      if (body.isCompleted) {
        updateData.completedAt = getServerTimestamp();
      }
    }
    if (body.passcode !== undefined) {
      if (body.passcode === null) {
        updateData.hasPasscode = false;
        updateData.passcodeHash = null;
      } else {
        updateData.hasPasscode = true;
        updateData.passcodeHash = hashPasscode(body.passcode);
      }
    }

    await listRef.update(updateData);

    // Update user history if list name changed
    if (body.name) {
      const historySnapshot = await db
        .collection(KAIMONO_USER_HISTORY_COLLECTION)
        .where('listId', '==', listId)
        .get();

      const batch = db.batch();
      historySnapshot.docs.forEach((doc) => {
        batch.update(doc.ref, {
          listName: body.name,
          updatedAt: getServerTimestamp(),
        });
      });
      await batch.commit();
    }

    return NextResponse.json({ message: 'List updated successfully' });
  } catch (error) {
    console.error('Error updating kaimono list:', error);
    return NextResponse.json(
      { error: 'Failed to update shopping list' },
      { status: 500 }
    );
  }
});

// DELETE /api/kaimono/lists/[listId]
export const DELETE = withActivityLog('next_api.kaimono.lists.listId.DELETE', async (request: NextRequest, { params }: RouteParams) => {
  try {
    const { listId } = await params;
    const user = await getOptionalUser(request);
    const db = getFirestore();

    const listRef = db.collection(KAIMONO_LISTS_COLLECTION).doc(listId);
    const listDoc = await listRef.get();

    if (!listDoc.exists) {
      return NextResponse.json({ error: 'List not found' }, { status: 404 });
    }

    const listData = listDoc.data()!;

    // Only the authenticated creator can delete (a list created without
    // signing in has no owner and cannot be deleted through the API).
    const denied = requireShareCreator(listData, user, 'Only the creator can delete this list');
    if (denied) return denied;

    const batch = db.batch();

    // Delete user history entries
    const historySnapshot = await db
      .collection(KAIMONO_USER_HISTORY_COLLECTION)
      .where('listId', '==', listId)
      .get();

    historySnapshot.docs.forEach((doc) => {
      batch.delete(doc.ref);
    });

    // Delete the list
    batch.delete(listRef);
    await batch.commit();

    return NextResponse.json({ message: 'List deleted successfully' });
  } catch (error) {
    console.error('Error deleting kaimono list:', error);
    return NextResponse.json(
      { error: 'Failed to delete shopping list' },
      { status: 500 }
    );
  }
});
