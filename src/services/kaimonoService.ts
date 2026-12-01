import { auth } from '@/lib/firebaseConnect';
import {
  clearSharePasscode,
  getSharePasscodeGeneration,
  setSharePasscode,
  sharePasscodeHeaders,
  throwForResponse,
} from './sharePasscodeStore';
import type {
  ShoppingList,
  ShoppingListsResponse,
  CreateShoppingListInput,
  UpdateShoppingListInput,
  CreateShoppingListResponse,
  CreateShoppingItemInput,
  UpdateShoppingItemInput,
  HistoryResponse,
  FrequentItemsResponse,
  RecurringItemsResponse,
  CreateRecurringItemInput,
  UpdateRecurringItemInput,
  QRCodeResponse,
} from '@/types/kaimono';

const BASE_URL = '/api/kaimono';

/** Key of a list in the in-memory share passcode store. */
export function listShareKey(listId: string): string {
  return `kaimono:${listId}`;
}

/** Remember a verified passcode for this session; every list request sends it. */
export function rememberListPasscode(listId: string, passcode: string) {
  setSharePasscode(listShareKey(listId), passcode);
}

/** Forget it; with `generation`, only if no passcode was verified since then. */
export function forgetListPasscode(listId: string, generation?: number) {
  clearSharePasscode(listShareKey(listId), generation);
}

/** Current credential generation of a list (see sharePasscodeStore). */
export function listPasscodeGeneration(listId: string): number {
  return getSharePasscodeGeneration(listShareKey(listId));
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) return {};
  const token = await user.getIdToken();
  return { Authorization: `Bearer ${token}` };
}

async function apiCall<T>(
  url: string,
  options: RequestInit = {},
  shareKey?: string
): Promise<T> {
  const headers = await getAuthHeaders();
  const generation = shareKey ? getSharePasscodeGeneration(shareKey) : undefined;
  const response = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...headers,
      ...sharePasscodeHeaders(shareKey),
      ...options.headers,
    },
  });
  const data = await response.json();
  if (!response.ok) {
    throwForResponse(shareKey, response.status, data, generation);
  }
  return data;
}

// ============================================================================
// LISTS
// ============================================================================

export async function getLists(): Promise<ShoppingListsResponse> {
  return apiCall<ShoppingListsResponse>(`${BASE_URL}/lists`);
}

// The verified passcode (not a boolean claim) is the access proof —
// the server hash-compares it on every request, reads and writes alike.
export async function getList(listId: string): Promise<ShoppingList> {
  return apiCall<ShoppingList>(`${BASE_URL}/lists/${listId}`, {}, listShareKey(listId));
}

export async function getListByShareCode(shareCode: string): Promise<ShoppingList> {
  return apiCall<ShoppingList>(`${BASE_URL}/share/${shareCode}`);
}

export async function createList(input: CreateShoppingListInput): Promise<CreateShoppingListResponse> {
  return apiCall<CreateShoppingListResponse>(`${BASE_URL}/lists`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateList(
  listId: string,
  input: UpdateShoppingListInput
): Promise<{ message: string }> {
  return apiCall<{ message: string }>(`${BASE_URL}/lists/${listId}`, {
    method: 'PUT',
    body: JSON.stringify(input),
  }, listShareKey(listId));
}

export async function deleteList(listId: string): Promise<{ message: string }> {
  return apiCall<{ message: string }>(`${BASE_URL}/lists/${listId}`, {
    method: 'DELETE',
  }, listShareKey(listId));
}

export async function verifyPasscode(
  listId: string,
  passcode: string
): Promise<{ verified: boolean }> {
  return apiCall<{ verified: boolean }>(`${BASE_URL}/lists/${listId}/verify`, {
    method: 'POST',
    body: JSON.stringify({ passcode }),
  });
}

// ============================================================================
// ITEMS
// ============================================================================

export async function addItems(
  listId: string,
  items: CreateShoppingItemInput[]
): Promise<{ ids: string[]; message: string }> {
  return apiCall<{ ids: string[]; message: string }>(
    `${BASE_URL}/lists/${listId}/items`,
    {
      method: 'POST',
      body: JSON.stringify({ items }),
    },
    listShareKey(listId)
  );
}

export async function updateItem(
  listId: string,
  itemId: string,
  input: UpdateShoppingItemInput
): Promise<{ message: string }> {
  return apiCall<{ message: string }>(
    `${BASE_URL}/lists/${listId}/items/${itemId}`,
    {
      method: 'PUT',
      body: JSON.stringify(input),
    },
    listShareKey(listId)
  );
}

export async function deleteItem(
  listId: string,
  itemId: string
): Promise<{ message: string }> {
  return apiCall<{ message: string }>(
    `${BASE_URL}/lists/${listId}/items/${itemId}`,
    {
      method: 'DELETE',
    },
    listShareKey(listId)
  );
}

export async function toggleItem(
  listId: string,
  itemId: string
): Promise<{ isPurchased: boolean; message: string }> {
  return apiCall<{ isPurchased: boolean; message: string }>(
    `${BASE_URL}/lists/${listId}/items/${itemId}/toggle`,
    {
      method: 'PATCH',
    },
    listShareKey(listId)
  );
}

// ============================================================================
// HISTORY
// ============================================================================

export async function getHistory(): Promise<HistoryResponse> {
  return apiCall<HistoryResponse>(`${BASE_URL}/history`);
}

// ============================================================================
// FREQUENT ITEMS
// ============================================================================

export async function getFrequentItems(): Promise<FrequentItemsResponse> {
  return apiCall<FrequentItemsResponse>(`${BASE_URL}/frequent-items`);
}

// ============================================================================
// RECURRING ITEMS
// ============================================================================

export async function getRecurringItems(): Promise<RecurringItemsResponse> {
  return apiCall<RecurringItemsResponse>(`${BASE_URL}/recurring`);
}

export async function getDueRecurringItems(): Promise<RecurringItemsResponse> {
  return apiCall<RecurringItemsResponse>(`${BASE_URL}/recurring/due`);
}

export async function createRecurringItem(
  input: CreateRecurringItemInput
): Promise<{ id: string; message: string }> {
  return apiCall<{ id: string; message: string }>(`${BASE_URL}/recurring`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateRecurringItem(
  itemId: string,
  input: UpdateRecurringItemInput
): Promise<{ message: string }> {
  return apiCall<{ message: string }>(`${BASE_URL}/recurring/${itemId}`, {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

export async function deleteRecurringItem(
  itemId: string
): Promise<{ message: string }> {
  return apiCall<{ message: string }>(`${BASE_URL}/recurring/${itemId}`, {
    method: 'DELETE',
  });
}

// ============================================================================
// QR CODE
// ============================================================================

export async function generateQRCode(listId: string): Promise<QRCodeResponse> {
  return apiCall<QRCodeResponse>(`${BASE_URL}/qrcode`, {
    method: 'POST',
    body: JSON.stringify({ groupId: listId }),
  }, listShareKey(listId));
}
