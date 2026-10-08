import React from 'react';
import { DataUnavailableError, OutsideCoverageError } from '../pointDetails/errors';
import type { MapPoint, ResourceState } from '../pointDetails/types';
import { clearForecastCaches, loadCurrentForecast, loadForecastPoint } from './client';
import { isForecastFresh, type Forecast, type ForecastPoint } from './types';

const idle = <T,>(): ResourceState<T> => ({ status: 'idle', data: null, message: null });
function failed<T>(error: unknown): ResourceState<T> {
  return {
    status: error instanceof OutsideCoverageError ? 'outside' : error instanceof DataUnavailableError ? 'unavailable' : 'error',
    data: null,
    message: error instanceof Error ? error.message : 'Previsione non disponibile.',
  };
}

export function useForecast(enabled: boolean, loader = loadCurrentForecast) {
  const [state, setState] = React.useState<ResourceState<Forecast>>(idle);
  const [attempt, setAttempt] = React.useState(0);
  const retry = React.useCallback(() => setAttempt(value => value + 1), []);

  React.useEffect(() => {
    if (!enabled) { setState(idle()); clearForecastCaches(); return; }
    const controller = new AbortController();
    // Revalidate without clearing an unexpired forecast already on screen.
    setState(current => current.status === 'success' && current.data && isForecastFresh(current.data)
      ? current : { status: 'loading', data: null, message: null });
    void loader(controller.signal).then(data => {
      if (controller.signal.aborted) return;
      setState(current => {
        if (!isForecastFresh(data)) return failed(new DataUnavailableError('Previsione scaduta.'));
        // Immutable version/checksum identity also preserves map source and point-series identity.
        if (current.status === 'success' && current.data && current.data.pointer.version === data.pointer.version
          && current.data.pointer.manifest_sha256 === data.pointer.manifest_sha256
          && current.data.pointer.issued_at === data.pointer.issued_at
          && current.data.pointer.valid_until === data.pointer.valid_until) return current;
        return { status: 'success', data, message: null };
      });
    }, error => { if (!controller.signal.aborted) setState(failed(error)); });
    return () => controller.abort();
  }, [enabled, attempt, loader]);

  React.useEffect(() => {
    if (!enabled) return;
    const refresh = () => { if (document.visibilityState === 'visible' && navigator.onLine) retry(); };
    const timer = window.setInterval(refresh, 60_000);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('online', refresh);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', refresh); window.removeEventListener('online', refresh); };
  }, [enabled, retry]);

  const forecast = state.status === 'success' ? state.data : null;
  React.useEffect(() => {
    if (!forecast) return;
    const timer = window.setTimeout(() => {
      clearForecastCaches();
      setState(failed(new DataUnavailableError('Previsione scaduta. Aggiorna per verificare una nuova emissione.')));
    }, Math.max(0, Date.parse(forecast.pointer.valid_until) - Date.now()));
    return () => clearTimeout(timer);
  }, [forecast]);
  return { state: !enabled ? idle<Forecast>() : forecast && !isForecastFresh(forecast) ? failed<Forecast>(new DataUnavailableError('Previsione scaduta.')) : state, retry };
}

export function useForecastPoint(point: MapPoint, forecast: Forecast | null, loader = loadForecastPoint) {
  const [state, setState] = React.useState<ResourceState<ForecastPoint>>(idle);
  const [resolvedKey, setResolvedKey] = React.useState('');
  const [attempt, setAttempt] = React.useState(0);
  const key = `${forecast?.pointer.version}/${point.latitude}/${point.longitude}`;
  React.useEffect(() => {
    if (!forecast) { setState(idle()); return; }
    const controller = new AbortController();
    setResolvedKey(key);
    setState({ status: 'loading', data: null, message: null });
    void loader(point, forecast, controller.signal).then(data => {
      if (!controller.signal.aborted) setState({ status: 'success', data, message: null });
    }, error => { if (!controller.signal.aborted) setState(failed(error)); });
    return () => controller.abort();
  }, [forecast, key, attempt, loader]);
  return {
    state: !forecast ? idle<ForecastPoint>() : resolvedKey !== key ? { status: 'loading' as const, data: null, message: null } : state,
    retry: React.useCallback(() => setAttempt(value => value + 1), []),
  };
}
