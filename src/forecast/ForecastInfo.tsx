import type { Forecast } from './types';

const timestamp = (value: string) => new Intl.DateTimeFormat('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Rome' }).format(new Date(value)).replace(',', '');

export function ForecastInfo({ forecast }: { forecast: Forecast }) {
  return <p className="forecast-info">Emissione previsione: <time dateTime={forecast.pointer.issued_at}>{timestamp(forecast.pointer.issued_at)}</time></p>;
}
