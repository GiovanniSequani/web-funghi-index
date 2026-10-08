import React from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { RefreshCw } from 'lucide-react';
import { formatLongDate, formatShortDate } from '../pointDetails/formatters';
import { indexFromClientX, moveSelectedIndex } from '../pointDetails/geo';
import type { ResourceState } from '../pointDetails/types';
import type { IndexHistoryDay, IndexHistoryPointData } from './historyTypes';
import { buildIndexTimeline } from '../forecast/chartData';
import type { Forecast, ForecastPoint } from '../forecast/types';
import { ForecastInfo } from '../forecast/ForecastInfo';
import type { IndexPointData } from './types';

const COLORS = {
  porcini: '#d69b52',
  forecast: '#86d1ec',
  finferli: '#55bfc2',
  current: '#edf4e5',
  selection: 'rgba(237, 244, 229, .48)',
  grid: 'rgba(204, 221, 196, .13)',
};

export type IndexHistoryChartDatum = IndexHistoryDay & {
  porciniForecast?: number | null;
};

type TooltipItem = {
  name?: string;
  value?: number | string;
  color?: string;
  payload?: { predicted?: boolean };
};

function HistoryTooltip(props: {
  active?: boolean;
  label?: string;
  payload?: TooltipItem[];
}) {
  if (!props.active || !props.label) return null;
  const values = (props.payload ?? []).filter((item) => typeof item.value === 'number' && (item.name !== 'Porcini previsti' || item.payload?.predicted));
  return (
    <div className="weather-tooltip index-history-tooltip" role="tooltip">
      <strong>{formatLongDate(props.label)}</strong>
      {values.length === 0 ? (
        <span>Nessun dato disponibile</span>
      ) : values.map((item) => (
        <span key={item.name} style={{ color: item.color }}>
          {item.name}: {Number(item.value).toLocaleString('it-IT', { maximumFractionDigits: 1 })}/100
        </span>
      ))}
    </div>
  );
}

export function currentHistoryIndex(data: IndexHistoryPointData): number {
  const current = data.days.findIndex((day) => day.date === data.indexDate);
  return current >= 0 ? current : Math.max(0, data.days.length - 1);
}

function scoreLabel(value: number | null): string {
  return value === null
    ? 'n/d'
    : value.toLocaleString('it-IT', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '/100';
}

export function IndexHistoryChart(props: {
  state: ResourceState<IndexHistoryPointData>;
  onRetry: () => void;
  forecastState?: ResourceState<Forecast>;
  forecastPointState?: ResourceState<ForecastPoint>;
  onRetryForecast?: () => void;
  currentPoint?: IndexPointData | null;
}) {
  const { state, onRetry } = props;
  const [selectedIndex, setSelectedIndex] = React.useState(0);
  const frameRef = React.useRef<HTMLDivElement | null>(null);
  const data = state.status === 'success' ? state.data : null;
  const forecast = props.forecastState?.status === 'success' ? props.forecastState.data : null;
  const forecastPoint = forecast && props.forecastPointState?.status === 'success' ? props.forecastPointState.data : null;
  const days = React.useMemo(() => buildIndexTimeline(data, forecastPoint, props.currentPoint ?? undefined), [data, forecastPoint, props.currentPoint]);
  const selectedDay = days[Math.min(selectedIndex, days.length - 1)];
  const boundary = days.filter(day => !day.predicted).at(-1)?.date;
  const predictedDays = days.filter(day => day.predicted);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date());

  React.useEffect(() => {
    setSelectedIndex(boundary ? Math.max(0, days.findIndex(day => day.date === boundary)) : 0);
  }, [data?.version, data?.row, data?.col, forecastPoint?.version, forecastPoint?.row, forecastPoint?.col, props.currentPoint?.indexDate, props.currentPoint?.row, props.currentPoint?.col]);

  const selectFromClientX = (clientX: number) => {
    const bounds = frameRef.current?.getBoundingClientRect();
    if (!bounds || !days.length) return;
    setSelectedIndex(indexFromClientX(clientX, bounds.left, bounds.width, days.length));
  };
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!days.length) return;
    const next = moveSelectedIndex(selectedIndex, event.key, days.length);
    if (next === selectedIndex) return;
    event.preventDefault();
    setSelectedIndex(next);
  };
  const selectFromChart = (chartState: unknown) => {
    if (!chartState || typeof chartState !== 'object' || !('activeTooltipIndex' in chartState)) return;
    const raw = (chartState as { activeTooltipIndex?: number | string }).activeTooltipIndex;
    const index = typeof raw === 'string' ? Number(raw) : raw;
    if (typeof index === 'number' && Number.isInteger(index)) setSelectedIndex(index);
  };

  return (
    <section className="index-history-section" aria-labelledby="index-history-title">
      <div className="index-history-heading">
        <div>
          <h2 id="index-history-title">Andamento recente</h2>
          <span>{predictedDays.length ? 'Storico ufficiale e previsione · score 0–100' : 'Storico ufficiale · score 0–100'}</span>
        </div>
        <div className="index-history-legend" aria-label="Legenda">
          <span data-species="porcini">Porcini</span>
          <span data-species="finferli">Finferli</span>
          {predictedDays.length > 0 && <span data-species="forecast">Porcini previsti</span>}
        </div>
      </div>

      {(state.status === 'loading' || state.status === 'idle') && (
        <div className="index-history-state" data-status="loading" role="status">
          <span className="details-spinner" aria-hidden="true" />
          Caricamento storico…
        </div>
      )}

      {!['idle', 'loading', 'success'].includes(state.status) && (
        <div className="index-history-state" data-status={state.status}>
          <span>{state.message ?? 'Storico non disponibile.'}</span>
          {(state.status === 'error' || state.status === 'unavailable') && (
            <button type="button" onClick={onRetry}>
              <RefreshCw size={13} aria-hidden="true" />
              Riprova
            </button>
          )}
        </div>
      )}

      {days.length > 0 && (
        <>
          <div
            ref={frameRef}
            className="index-history-chart"
            tabIndex={0}
            role="group"
            aria-label={`${predictedDays.length ? 'Andamento indice ufficiale e previsto' : 'Storico indice'}. Usa freccia sinistra e destra per cambiare giorno.`}
            onKeyDown={onKeyDown}
            onTouchStart={(event) => selectFromClientX(event.touches[0].clientX)}
            onTouchMove={(event) => selectFromClientX(event.touches[0].clientX)}
          >
            <ResponsiveContainer width="100%" height={190}>
              <LineChart
                data={days}
                margin={{ top: 12, right: 10, bottom: 0, left: -18 }}
                onMouseMove={selectFromChart}
                onClick={selectFromChart}
                accessibilityLayer
              >
                <CartesianGrid stroke={COLORS.grid} vertical={false} />
                <XAxis
                  dataKey="date"
                  ticks={days.filter((_, index) => index % 5 === 0 || index === days.length - 1).map((day) => day.date)}
                  tickFormatter={formatShortDate}
                  axisLine={false}
                  tickLine={false}
                  minTickGap={14}
                  tick={{ fill: '#82917d', fontSize: 9 }}
                />
                <YAxis
                  width={38}
                  domain={[0, 100]}
                  ticks={[0, 25, 50, 75, 100]}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: '#82917d', fontSize: 9 }}
                />
                {predictedDays.length > 0 && <ReferenceArea x1={boundary ?? predictedDays[0].date} x2={predictedDays.at(-1)?.date} fill={COLORS.forecast} fillOpacity={.09} label={{ value: 'Previsto', position: 'insideTopRight', fill: '#a8d7e5', fontSize: 9 }} />}
                {boundary && <ReferenceLine
                  x={boundary}
                  stroke={COLORS.current}
                  strokeWidth={1.5}
                  label={({ viewBox }) => viewBox && 'x' in viewBox && 'y' in viewBox ? <text x={Number(viewBox.x) - 6} y={Number(viewBox.y) + 12} textAnchor="end" fill="#b9c7b4" fontSize={9}>{predictedDays.length ? 'Ufficiale' : 'Ultimo indice'}</text> : null}
                  ifOverflow="extendDomain"
                />}
                {today !== boundary && days.some(day => day.date === today) && <ReferenceLine x={today} stroke={COLORS.selection} strokeDasharray="2 3" label={{ value: 'oggi', position: 'insideBottomRight', fill: '#b9c7b4', fontSize: 9 }} />}
                {selectedDay?.date !== boundary && (
                  <ReferenceLine
                    x={selectedDay?.date}
                    stroke={COLORS.selection}
                    strokeDasharray="3 3"
                    ifOverflow="extendDomain"
                  />
                )}
                <Tooltip
                  content={<HistoryTooltip />}
                  cursor={{ stroke: COLORS.selection, strokeWidth: 1 }}
                  isAnimationActive={false}
                />
                <Line
                  dataKey="porciniScore"
                  name="Porcini"
                  stroke={COLORS.porcini}
                  strokeWidth={2}
                  dot={false}
                  activeDot={{ r: 3.5 }}
                  connectNulls={false}
                  isAnimationActive={false}
                />
                {predictedDays.length > 0 && <Line dataKey="porciniForecast" name="Porcini previsti" stroke={COLORS.forecast} strokeWidth={2} strokeDasharray="5 4" dot={{ r: 2 }} activeDot={{ r: 3.5 }} connectNulls={false} isAnimationActive={false} />}
                <Line
                  dataKey="finferliScore"
                  name="Finferli"
                  stroke={COLORS.finferli}
                  strokeWidth={2}
                  dot={false}
                  activeDot={{ r: 3.5 }}
                  connectNulls={false}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <p className="index-history-readout" aria-live="polite">
            <strong>{selectedDay ? formatLongDate(selectedDay.date) : ''}{selectedDay?.predicted ? ' · previsto' : ' · ufficiale'}</strong>
            <span>{selectedDay?.predicted ? 'Porcini previsti' : 'Porcini'} {scoreLabel(selectedDay?.predicted ? selectedDay.porciniForecast : selectedDay?.porciniScore ?? null)}</span>
            {!selectedDay?.predicted && <span>Finferli{selectedDay && data && selectedDay.date > data.days.at(-1)!.date ? ' storico' : ''} {scoreLabel(selectedDay?.finferliScore ?? null)}</span>}
          </p>
        </>
      )}
      {props.forecastState && <>
        {forecast ? <ForecastInfo forecast={forecast} /> : <p className="forecast-state" role="status">{props.forecastState.status === 'loading' ? 'Verifica previsione…' : props.forecastState.message ?? 'Previsione non disponibile.'}{props.forecastState.status !== 'loading' && <button type="button" onClick={props.onRetryForecast}>Riprova</button>}</p>}
        {forecast && props.forecastPointState?.status !== 'success' && <p className="forecast-state" role="status">{props.forecastPointState?.status === 'loading' ? 'Caricamento previsione del punto…' : props.forecastPointState?.message ?? 'Previsione del punto non disponibile.'}{['error', 'unavailable'].includes(props.forecastPointState?.status ?? '') && <button type="button" onClick={props.onRetryForecast}>Riprova</button>}</p>}
      </>}
    </section>
  );
}
