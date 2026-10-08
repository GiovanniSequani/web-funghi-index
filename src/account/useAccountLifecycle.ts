import React from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  getAccountLifecyclePublicConfig,
  getMyAccountAccess,
  recordMyMeaningfulActivity,
} from './lifecycleClient';
import {
  hasLifecycleFullAccess,
  type AccountAccess,
  type AccountLifecyclePublicConfig,
  type MeaningfulActivityKind,
} from './lifecycle';
import { toAccountError } from './validation';

export type AccountLifecycleState = {
  config: AccountLifecyclePublicConfig | null;
  access: AccountAccess | null;
  loading: boolean;
  error: string | null;
  fullAccess: boolean;
  refresh: (activityKind?: MeaningfulActivityKind) => Promise<AccountAccess | null>;
  applyAccess: (access: AccountAccess) => void;
};

export function useAccountLifecycle(
  session: Session | null,
  sessionLoading: boolean,
): AccountLifecycleState {
  const [config, setConfig] = React.useState<AccountLifecyclePublicConfig | null>(null);
  const [access, setAccess] = React.useState<AccountAccess | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const sequenceRef = React.useRef(0);
  const initialSessionResolvedRef = React.useRef(false);
  const sessionRef = React.useRef(session);
  const verifiedSessionIdRef = React.useRef<string | null | undefined>(undefined);
  sessionRef.current = session;

  const applyAccess = React.useCallback((nextAccess: AccountAccess) => {
    sequenceRef.current += 1;
    verifiedSessionIdRef.current = sessionRef.current?.user.id ?? null;
    setAccess(nextAccess);
    setError(null);
    setLoading(false);
  }, []);

  const refresh = React.useCallback(async (
    activityKind?: MeaningfulActivityKind,
  ): Promise<AccountAccess | null> => {
    const sequence = ++sequenceRef.current;
    const sessionId = sessionRef.current?.user.id ?? null;
    // A same-account refresh is not a new, unverified session. Keep the
    // last verified state while the server check runs; failures still close access.
    setLoading(verifiedSessionIdRef.current !== sessionId);
    try {
      const nextConfig = await getAccountLifecyclePublicConfig();
      if (sequence !== sequenceRef.current || sessionId !== (sessionRef.current?.user.id ?? null)) return null;
      setConfig(nextConfig);

      const currentSession = sessionRef.current;
      if (!currentSession || !nextConfig.api_available || !nextConfig.lifecycle_enabled) {
        setAccess(null);
        verifiedSessionIdRef.current = sessionId;
        setError(null);
        setLoading(false);
        return null;
      }

      const nextAccess = activityKind
        ? await recordMyMeaningfulActivity(activityKind)
        : await getMyAccountAccess();
      if (sequence !== sequenceRef.current || sessionId !== (sessionRef.current?.user.id ?? null)) return null;
      setAccess(nextAccess);
      verifiedSessionIdRef.current = sessionId;
      setError(null);
      setLoading(false);
      return nextAccess;
    } catch (cause) {
      if (sequence !== sequenceRef.current || sessionId !== (sessionRef.current?.user.id ?? null)) return null;
      verifiedSessionIdRef.current = undefined;
      setConfig(null);
      setAccess(null);
      setError(toAccountError(cause).message);
      setLoading(false);
      return null;
    }
  }, []);

  React.useEffect(() => {
    if (sessionLoading) return;
    const firstResolution = !initialSessionResolvedRef.current;
    initialSessionResolvedRef.current = true;
    void refresh(firstResolution && session ? 'foreground_session' : undefined);
  }, [refresh, session?.user.id, sessionLoading]);

  React.useEffect(() => {
    if (!session) return;
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') void refresh('foreground_session');
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [refresh, session?.user.id]);

  React.useEffect(() => () => {
    sequenceRef.current += 1;
  }, []);

  const sameSession = verifiedSessionIdRef.current === (session?.user.id ?? null);
  return {
    config,
    access: sameSession ? access : null,
    loading: sessionLoading || loading || (!sameSession && !error),
    error,
    fullAccess: sameSession && !sessionLoading && !error && hasLifecycleFullAccess(Boolean(session), config, access),
    refresh,
    applyAccess,
  };
}
