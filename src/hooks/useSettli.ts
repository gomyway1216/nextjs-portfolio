'use client';

import { useState, useEffect, useCallback } from 'react';
import * as settliService from '@/services/settliService';
import { subscribeSharePasscode } from '@/services/sharePasscodeStore';
import type {
  SettliGroup,
  Payment,
  MultiCurrencySettlement,
  UserHistory,
  CreateGroupInput,
  UpdateGroupInput,
  CreateMemberInput,
  UpdateMemberInput,
  CreatePaymentInput,
  UpdatePaymentInput,
  QRCodeResponse,
} from '@/types/settli';

type PasscodeRequiredGroup = Pick<SettliGroup, 'id' | 'name'> & {
  requiresPasscode?: boolean;
};

// ============================================================================
// useSettliGroup - Single group management
// ============================================================================

interface UseSettliGroupResult {
  group: SettliGroup | null;
  loading: boolean;
  error: string | null;
  requiresPasscode: boolean;
  verifyPasscode: (passcode: string) => Promise<boolean>;
  refetch: () => Promise<void>;
}

export function useSettliGroup(groupId: string | null): UseSettliGroupResult {
  const [group, setGroup] = useState<SettliGroup | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [requiresPasscode, setRequiresPasscode] = useState(false);

  // The verified passcode itself is the access proof the server checks on
  // every request (reads and writes); the service keeps it in memory and
  // sends it with each call for this group.
  const fetchGroup = useCallback(async () => {
    if (!groupId) {
      setGroup(null);
      return;
    }

    setLoading(true);
    setError(null);
    // A response to a request sent before a passcode was verified is stale:
    // the fetch started by that verification wins.
    const generation = settliService.groupPasscodeGeneration(groupId);
    const stale = () => settliService.groupPasscodeGeneration(groupId) !== generation;

    try {
      const data = await settliService.getGroup(groupId);
      if (stale()) return;

      // Check if passcode verification is required
      const passcodeData = data as SettliGroup | PasscodeRequiredGroup;
      if ('requiresPasscode' in passcodeData && passcodeData.requiresPasscode) {
        setRequiresPasscode(true);
        // Drop a passcode the server just rejected so we stop resending a
        // known-bad secret on every request.
        settliService.forgetGroupPasscode(groupId, generation);
        setGroup({
          id: passcodeData.id,
          name: passcodeData.name,
          hasPasscode: true,
        } as SettliGroup);
      } else {
        setRequiresPasscode(false);
        setGroup(data);
      }
    } catch (err) {
      if (stale()) return;
      setError(err instanceof Error ? err.message : 'Failed to fetch group');
      setGroup(null);
    } finally {
      if (!stale()) setLoading(false);
    }
  }, [groupId]);

  const handleVerifyPasscode = useCallback(async (passcode: string): Promise<boolean> => {
    if (!groupId) return false;

    try {
      const result = await settliService.verifyPasscode(groupId, passcode);
      if (result.verified) {
        // Storing it notifies the subscriptions (this group, its payments
        // and settlements), which re-fetch with it.
        settliService.rememberGroupPasscode(groupId, passcode);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }, [groupId]);

  useEffect(() => {
    fetchGroup();
  }, [fetchGroup]);

  // A refused request (for example a mutation after the passcode changed)
  // brings the passcode prompt back; a newly verified passcode re-fetches.
  useEffect(() => {
    if (!groupId) return undefined;
    const key = settliService.groupShareKey(groupId);
    return subscribeSharePasscode((changedKey, event) => {
      if (changedKey !== key) return;
      if (event === 'required') {
        setRequiresPasscode(true);
      } else {
        setRequiresPasscode(false);
        fetchGroup();
      }
    });
  }, [groupId, fetchGroup]);

  return {
    group,
    loading,
    error,
    requiresPasscode,
    verifyPasscode: handleVerifyPasscode,
    refetch: fetchGroup
  };
}

/** Re-run `refetch` once a passcode for this group has been verified. */
function useRefetchOnGroupPasscode(groupId: string | null, refetch: () => void) {
  useEffect(() => {
    if (!groupId) return undefined;
    const key = settliService.groupShareKey(groupId);
    return subscribeSharePasscode((changedKey, event) => {
      if (changedKey === key && event === 'set') refetch();
    });
  }, [groupId, refetch]);
}

// ============================================================================
// useSettliGroupByShareCode - Get group by share code
// ============================================================================

export function useSettliGroupByShareCode(
  shareCode: string | null
): UseSettliGroupResult {
  const [group, setGroup] = useState<SettliGroup | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchGroup = useCallback(async () => {
    if (!shareCode) {
      setGroup(null);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const data = await settliService.getGroupByShareCode(shareCode);
      setGroup(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch group');
      setGroup(null);
    } finally {
      setLoading(false);
    }
  }, [shareCode]);

  useEffect(() => {
    fetchGroup();
  }, [fetchGroup]);

  // A protected group comes back as a name-only stub here; the group page
  // (which the join page redirects to) asks for the passcode.
  const noOpVerify = useCallback(async (): Promise<boolean> => true, []);

  return {
    group,
    loading,
    error,
    requiresPasscode: false,
    verifyPasscode: noOpVerify,
    refetch: fetchGroup,
  };
}

// ============================================================================
// useSettliPayments - Payments for a group
// ============================================================================

interface UseSettliPaymentsResult {
  payments: Payment[];
  loading: boolean;
  error: string | null;
  refetch: () => Promise<void>;
}

export function useSettliPayments(groupId: string | null): UseSettliPaymentsResult {
  const [payments, setPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchPayments = useCallback(async () => {
    if (!groupId) {
      setPayments([]);
      return;
    }

    setLoading(true);
    setError(null);
    const generation = settliService.groupPasscodeGeneration(groupId);
    const stale = () => settliService.groupPasscodeGeneration(groupId) !== generation;

    try {
      const data = await settliService.getPayments(groupId);
      if (stale()) return;
      setPayments(data.payments);
    } catch (err) {
      if (stale()) return;
      setError(err instanceof Error ? err.message : 'Failed to fetch payments');
      setPayments([]);
    } finally {
      if (!stale()) setLoading(false);
    }
  }, [groupId]);

  useEffect(() => {
    fetchPayments();
  }, [fetchPayments]);

  useRefetchOnGroupPasscode(groupId, fetchPayments);

  return { payments, loading, error, refetch: fetchPayments };
}

// ============================================================================
// useSettliSettlements - Settlement calculation
// ============================================================================

interface UseSettliSettlementsResult {
  settlements: MultiCurrencySettlement | null;
  loading: boolean;
  error: string | null;
  refetch: () => Promise<void>;
}

export function useSettliSettlements(
  groupId: string | null
): UseSettliSettlementsResult {
  const [settlements, setSettlements] = useState<MultiCurrencySettlement | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchSettlements = useCallback(async () => {
    if (!groupId) {
      setSettlements(null);
      return;
    }

    setLoading(true);
    setError(null);
    const generation = settliService.groupPasscodeGeneration(groupId);
    const stale = () => settliService.groupPasscodeGeneration(groupId) !== generation;

    try {
      const data = await settliService.calculateSettlements(groupId);
      if (stale()) return;
      setSettlements(data);
    } catch (err) {
      if (stale()) return;
      setError(err instanceof Error ? err.message : 'Failed to calculate settlements');
      setSettlements(null);
    } finally {
      if (!stale()) setLoading(false);
    }
  }, [groupId]);

  useEffect(() => {
    fetchSettlements();
  }, [fetchSettlements]);

  useRefetchOnGroupPasscode(groupId, fetchSettlements);

  return { settlements, loading, error, refetch: fetchSettlements };
}

// ============================================================================
// useSettliHistory - User history (logged in)
// ============================================================================

interface UseSettliHistoryResult {
  history: UserHistory[];
  loading: boolean;
  error: string | null;
  refetch: () => Promise<void>;
}

export function useSettliHistory(): UseSettliHistoryResult {
  const [history, setHistory] = useState<UserHistory[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchHistory = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const data = await settliService.getUserHistory();
      setHistory(data.history);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch history');
      setHistory([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchHistory();
  }, [fetchHistory]);

  return { history, loading, error, refetch: fetchHistory };
}

// ============================================================================
// useSettliMutations - CRUD operations
// ============================================================================

interface UseSettliMutationsResult {
  // Groups
  createGroup: (input: CreateGroupInput) => Promise<{ id: string; shareCode: string }>;
  updateGroup: (groupId: string, input: UpdateGroupInput) => Promise<void>;
  deleteGroup: (groupId: string) => Promise<void>;

  // Members
  addMember: (groupId: string, input: CreateMemberInput) => Promise<{ id: string }>;
  updateMember: (groupId: string, memberId: string, input: UpdateMemberInput) => Promise<void>;
  removeMember: (groupId: string, memberId: string) => Promise<void>;

  // Payments
  createPayment: (input: CreatePaymentInput) => Promise<{ id: string }>;
  updatePayment: (groupId: string, paymentId: string, input: UpdatePaymentInput) => Promise<void>;
  deletePayment: (groupId: string, paymentId: string) => Promise<void>;

  // QR Code
  generateQRCode: (groupId: string) => Promise<QRCodeResponse>;

  // State
  loading: boolean;
  error: string | null;
}

export function useSettliMutations(): UseSettliMutationsResult {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const wrapMutation = useCallback(
    async <T>(fn: () => Promise<T>): Promise<T> => {
      setLoading(true);
      setError(null);
      try {
        const result = await fn();
        return result;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Operation failed';
        setError(message);
        throw err;
      } finally {
        setLoading(false);
      }
    },
    []
  );

  // Groups
  const createGroup = useCallback(
    async (input: CreateGroupInput) => {
      const result = await wrapMutation(() => settliService.createGroup(input));
      return { id: result.id, shareCode: result.shareCode };
    },
    [wrapMutation]
  );

  const updateGroup = useCallback(
    async (groupId: string, input: UpdateGroupInput) => {
      await wrapMutation(() => settliService.updateGroup(groupId, input));
    },
    [wrapMutation]
  );

  const deleteGroup = useCallback(
    async (groupId: string) => {
      await wrapMutation(() => settliService.deleteGroup(groupId));
    },
    [wrapMutation]
  );

  // Members
  const addMember = useCallback(
    async (groupId: string, input: CreateMemberInput) => {
      const result = await wrapMutation(() =>
        settliService.addMember(groupId, input)
      );
      return { id: result.id };
    },
    [wrapMutation]
  );

  const updateMember = useCallback(
    async (groupId: string, memberId: string, input: UpdateMemberInput) => {
      await wrapMutation(() =>
        settliService.updateMember(groupId, memberId, input)
      );
    },
    [wrapMutation]
  );

  const removeMember = useCallback(
    async (groupId: string, memberId: string) => {
      await wrapMutation(() => settliService.removeMember(groupId, memberId));
    },
    [wrapMutation]
  );

  // Payments
  const createPayment = useCallback(
    async (input: CreatePaymentInput) => {
      const result = await wrapMutation(() =>
        settliService.createPayment(input)
      );
      return { id: result.id };
    },
    [wrapMutation]
  );

  const updatePayment = useCallback(
    async (groupId: string, paymentId: string, input: UpdatePaymentInput) => {
      await wrapMutation(() =>
        settliService.updatePayment(groupId, paymentId, input)
      );
    },
    [wrapMutation]
  );

  const deletePayment = useCallback(
    async (groupId: string, paymentId: string) => {
      await wrapMutation(() => settliService.deletePayment(groupId, paymentId));
    },
    [wrapMutation]
  );

  // QR Code
  const generateQRCode = useCallback(
    async (groupId: string) => {
      return await wrapMutation(() => settliService.generateQRCode(groupId));
    },
    [wrapMutation]
  );

  return {
    createGroup,
    updateGroup,
    deleteGroup,
    addMember,
    updateMember,
    removeMember,
    createPayment,
    updatePayment,
    deletePayment,
    generateQRCode,
    loading,
    error,
  };
}
