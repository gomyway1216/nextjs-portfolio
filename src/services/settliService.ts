import { auth } from '@/lib/firebaseConnect';
import {
  clearSharePasscode,
  getSharePasscodeGeneration,
  setSharePasscode,
  sharePasscodeHeaders,
  throwForResponse,
} from './sharePasscodeStore';
import type {
  SettliGroup,
  GroupsResponse,
  CreateGroupInput,
  UpdateGroupInput,
  CreateGroupResponse,
  CreateMemberInput,
  UpdateMemberInput,
  Payment,
  PaymentsResponse,
  CreatePaymentInput,
  UpdatePaymentInput,
  MultiCurrencySettlement,
  HistoryResponse,
  QRCodeResponse,
} from '@/types/settli';

const BASE_URL = '/api/settli';

/** Key of a group in the in-memory share passcode store. */
export function groupShareKey(groupId: string): string {
  return `settli:${groupId}`;
}

/** Remember a verified passcode for this session; every group request sends it. */
export function rememberGroupPasscode(groupId: string, passcode: string) {
  setSharePasscode(groupShareKey(groupId), passcode);
}

/** Forget it; with `generation`, only if no passcode was verified since then. */
export function forgetGroupPasscode(groupId: string, generation?: number) {
  clearSharePasscode(groupShareKey(groupId), generation);
}

/** Current credential generation of a group (see sharePasscodeStore). */
export function groupPasscodeGeneration(groupId: string): number {
  return getSharePasscodeGeneration(groupShareKey(groupId));
}

// Helper to get auth headers (returns empty object if not logged in)
async function getAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) return {};
  const token = await user.getIdToken();
  return { Authorization: `Bearer ${token}` };
}

// Helper for API calls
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
// GROUPS
// ============================================================================

export async function getGroups(): Promise<GroupsResponse> {
  return apiCall<GroupsResponse>(`${BASE_URL}/groups`);
}

// The verified passcode (not a boolean claim) is the access proof —
// the server hash-compares it on every request, reads and writes alike.
export async function getGroup(groupId: string): Promise<SettliGroup> {
  return apiCall<SettliGroup>(`${BASE_URL}/groups/${groupId}`, {}, groupShareKey(groupId));
}

export async function verifyPasscode(
  groupId: string,
  passcode: string
): Promise<{ verified: boolean }> {
  return apiCall<{ verified: boolean }>(`${BASE_URL}/groups/${groupId}/verify`, {
    method: 'POST',
    body: JSON.stringify({ passcode }),
  });
}

export async function getGroupByShareCode(shareCode: string): Promise<SettliGroup> {
  return apiCall<SettliGroup>(`${BASE_URL}/groups/share/${shareCode}`);
}

export async function createGroup(input: CreateGroupInput): Promise<CreateGroupResponse> {
  return apiCall<CreateGroupResponse>(`${BASE_URL}/groups`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateGroup(
  groupId: string,
  input: UpdateGroupInput
): Promise<{ message: string }> {
  return apiCall<{ message: string }>(`${BASE_URL}/groups/${groupId}`, {
    method: 'PUT',
    body: JSON.stringify(input),
  }, groupShareKey(groupId));
}

export async function deleteGroup(groupId: string): Promise<{ message: string }> {
  return apiCall<{ message: string }>(`${BASE_URL}/groups/${groupId}`, {
    method: 'DELETE',
  }, groupShareKey(groupId));
}

// ============================================================================
// MEMBERS
// ============================================================================

export async function addMember(
  groupId: string,
  input: CreateMemberInput
): Promise<{ id: string; message: string }> {
  return apiCall<{ id: string; message: string }>(
    `${BASE_URL}/groups/${groupId}/members`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
    groupShareKey(groupId)
  );
}

export async function updateMember(
  groupId: string,
  memberId: string,
  input: UpdateMemberInput
): Promise<{ message: string }> {
  return apiCall<{ message: string }>(
    `${BASE_URL}/groups/${groupId}/members/${memberId}`,
    {
      method: 'PUT',
      body: JSON.stringify(input),
    },
    groupShareKey(groupId)
  );
}

export async function removeMember(
  groupId: string,
  memberId: string
): Promise<{ message: string }> {
  return apiCall<{ message: string }>(
    `${BASE_URL}/groups/${groupId}/members/${memberId}`,
    {
      method: 'DELETE',
    },
    groupShareKey(groupId)
  );
}

// ============================================================================
// PAYMENTS
// ============================================================================

export async function getPayments(groupId: string): Promise<PaymentsResponse> {
  return apiCall<PaymentsResponse>(`${BASE_URL}/groups/${groupId}/payments`, {}, groupShareKey(groupId));
}

export async function getPayment(groupId: string, paymentId: string): Promise<Payment> {
  return apiCall<Payment>(
    `${BASE_URL}/groups/${groupId}/payments/${paymentId}`,
    {},
    groupShareKey(groupId)
  );
}

export async function createPayment(
  input: CreatePaymentInput
): Promise<{ id: string; message: string }> {
  return apiCall<{ id: string; message: string }>(
    `${BASE_URL}/groups/${input.groupId}/payments`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
    groupShareKey(input.groupId)
  );
}

export async function updatePayment(
  groupId: string,
  paymentId: string,
  input: UpdatePaymentInput
): Promise<{ message: string }> {
  return apiCall<{ message: string }>(
    `${BASE_URL}/groups/${groupId}/payments/${paymentId}`,
    {
      method: 'PUT',
      body: JSON.stringify(input),
    },
    groupShareKey(groupId)
  );
}

export async function deletePayment(
  groupId: string,
  paymentId: string
): Promise<{ message: string }> {
  return apiCall<{ message: string }>(
    `${BASE_URL}/groups/${groupId}/payments/${paymentId}`,
    {
      method: 'DELETE',
    },
    groupShareKey(groupId)
  );
}

// ============================================================================
// SETTLEMENTS
// ============================================================================

export async function calculateSettlements(
  groupId: string
): Promise<MultiCurrencySettlement> {
  return apiCall<MultiCurrencySettlement>(
    `${BASE_URL}/groups/${groupId}/settlements`,
    {},
    groupShareKey(groupId)
  );
}

// ============================================================================
// EXCHANGE RATES
// ============================================================================

export interface ExchangeRatesResponse {
  base: string;
  rates: Record<string, number>;
}

export async function getExchangeRates(
  base: string = 'USD'
): Promise<ExchangeRatesResponse> {
  return apiCall<ExchangeRatesResponse>(
    `${BASE_URL}/exchange-rates?base=${base}`
  );
}

// ============================================================================
// HISTORY
// ============================================================================

export async function getUserHistory(): Promise<HistoryResponse> {
  return apiCall<HistoryResponse>(`${BASE_URL}/history`);
}

// ============================================================================
// QR CODE
// ============================================================================

export async function generateQRCode(groupId: string): Promise<QRCodeResponse> {
  return apiCall<QRCodeResponse>(`${BASE_URL}/qrcode`, {
    method: 'POST',
    body: JSON.stringify({ groupId }),
  }, groupShareKey(groupId));
}
