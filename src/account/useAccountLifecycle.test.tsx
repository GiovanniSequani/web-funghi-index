/** @vitest-environment jsdom */
import React from 'react';
import type { Session } from '@supabase/supabase-js';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AccountAccess } from './lifecycle';
import { useAccountLifecycle } from './useAccountLifecycle';

const access: AccountAccess = {
  account_state: 'active',
  restriction_reason: null,
  terms_version: '1.0',
  privacy_version: '1.0',
  current_terms_version: '1.0',
  current_privacy_version: '1.0',
  legal_notice_first_seen_at: null,
  legal_notice_privacy_version: null,
  legal_reaccept_deadline_at: null,
  last_meaningful_activity_at: '2026-09-01T08:00:00Z',
  inactivity_delete_after: null,
  full_access: true,
  needs_terms_action: false,
};

const getConfig = vi.fn();
const getAccess = vi.fn();
const recordActivity = vi.fn();

beforeEach(() => {
  getConfig.mockResolvedValue({ api_available: true, lifecycle_enabled: true, current_terms_version: '1.0', current_privacy_version: '1.0', reaccept_days: 30 });
  getAccess.mockResolvedValue(access);
  recordActivity.mockResolvedValue(access);
});

vi.mock('./lifecycleClient', () => ({
  getAccountLifecyclePublicConfig: (...args: unknown[]) => getConfig(...args),
  getMyAccountAccess: (...args: unknown[]) => getAccess(...args),
  recordMyMeaningfulActivity: (...args: unknown[]) => recordActivity(...args),
}));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe('useAccountLifecycle', () => {
  it('keeps same-account verified access during refresh, then applies a restriction', async () => {
    const session = { user: { id: 'user-1' } } as Session;
    const { result } = renderHook(() => useAccountLifecycle(session, false));
    await waitFor(() => expect(result.current.fullAccess).toBe(true));
    let resolve!: (value: AccountAccess) => void;
    getAccess.mockImplementationOnce(() => new Promise<AccountAccess>(done => { resolve = done; }));
    let pending!: Promise<AccountAccess | null>;
    act(() => { pending = result.current.refresh(); });
    await act(async () => {});
    expect(result.current.loading).toBe(false);
    expect(result.current.fullAccess).toBe(true);
    expect(result.current.access).toBe(access);
    await act(async () => { resolve({ ...access, account_state: 'restricted', full_access: false }); await pending; });
    expect(result.current.fullAccess).toBe(false);
    expect(result.current.access?.account_state).toBe('restricted');
  });

  it('fails closed on background network errors', async () => {
    const session = { user: { id: 'user-1' } } as Session;
    const { result } = renderHook(() => useAccountLifecycle(session, false));
    await waitFor(() => expect(result.current.fullAccess).toBe(true));
    getAccess.mockRejectedValueOnce(new Error('rete'));
    await act(async () => { await result.current.refresh(); });
    expect(result.current.fullAccess).toBe(false);
    expect(result.current.access).toBeNull();
    expect(result.current.loading).toBe(false);
    expect(result.current.error).toBeTruthy();
  });

  it('does not reuse verified access for another account or accept its old pending reply', async () => {
    const session = { user: { id: 'user-1' } } as Session;
    const { result, rerender } = renderHook(({ session }) => useAccountLifecycle(session, false), { initialProps: { session } });
    await waitFor(() => expect(result.current.fullAccess).toBe(true));
    let resolveOld!: (value: AccountAccess) => void;
    let resolveNew!: (value: AccountAccess) => void;
    getAccess.mockImplementationOnce(() => new Promise<AccountAccess>(done => { resolveOld = done; }))
      .mockImplementationOnce(() => new Promise<AccountAccess>(done => { resolveNew = done; }));
    act(() => { void result.current.refresh(); });
    await act(async () => {});
    rerender({ session: { user: { id: 'user-2' } } as Session });
    expect(result.current.fullAccess).toBe(false);
    expect(result.current.access).toBeNull();
    expect(result.current.loading).toBe(true);
    await act(async () => {});
    await act(async () => resolveNew({ ...access, account_state: 'restricted', full_access: false }));
    await act(async () => resolveOld(access));
    expect(result.current.access?.account_state).toBe('restricted');
    expect(result.current.fullAccess).toBe(false);
  });

  it('a local terms decision is not overwritten by an older background refresh', async () => {
    const session = { user: { id: 'user-1' } } as Session;
    const { result } = renderHook(() => useAccountLifecycle(session, false));
    await waitFor(() => expect(result.current.fullAccess).toBe(true));
    let resolve!: (value: AccountAccess) => void;
    getAccess.mockImplementationOnce(() => new Promise<AccountAccess>(done => { resolve = done; }));
    act(() => { void result.current.refresh(); });
    await act(async () => {});
    act(() => result.current.applyAccess({ ...access, account_state: 'restricted', full_access: false }));
    await act(async () => resolve(access));
    expect(result.current.fullAccess).toBe(false);
  });

  it('ricontrolla una sessione già aperta al ritorno in foreground senza attività background', async () => {
    getConfig.mockResolvedValue({
      api_available: true,
      lifecycle_enabled: true,
      current_terms_version: '1.0',
      current_privacy_version: '1.0',
      reaccept_days: 30,
    });
    recordActivity.mockResolvedValue(access);
    const session = { user: { id: 'user-1' } } as unknown as Session;

    renderHook(() => useAccountLifecycle(session, false));
    await waitFor(() => expect(recordActivity).toHaveBeenCalledWith('foreground_session'));

    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    act(() => document.dispatchEvent(new Event('visibilitychange')));
    expect(recordActivity).toHaveBeenCalledTimes(1);

    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    act(() => document.dispatchEvent(new Event('visibilitychange')));
    await waitFor(() => expect(recordActivity).toHaveBeenCalledTimes(2));
    expect(recordActivity).toHaveBeenLastCalledWith('foreground_session');
  });
});
