import type { Forecast } from './types';

const timestamp = (value: string) => new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Rome' }).format(new Date(value));

export function ForecastInfo({ forecast }: { forecast: Forecast }) {
  const m = forecast.manifest;
  return <details className="forecast-info">
    <summary>Emissione e fonti</summary>
    <div>
      <dl><div><dt>Emessa</dt><dd>{timestamp(forecast.pointer.issued_at)} (Italia)</dd></div><div><dt>Valida fino a</dt><dd>{timestamp(forecast.pointer.valid_until)} (Italia)</dd></div></dl>
      {Object.entries(m.models).filter(([, model]) => model?.run).map(([name, model]) => <p key={name}>{name.startsWith('icon2i') ? 'ICON-2I' : name === 'iconeu' ? 'ICON-EU' : name} · corsa {model.run}</p>)}
      {m.attribution.map(text => <p key={text}>{text}</p>)}
      <p>Elaborazione FunghiTracker. Score del modello, non probabilità di ritrovamento.</p>
      <p><a href="https://dati.agenziaitaliameteo.it/dataset/previsioni-meteorologiche-modello-icon-2i" target="_blank" rel="noreferrer">ItaliaMeteo / Arpae · ICON-2I (CC BY)</a> · <a href="https://opendata.dwd.de/weather/nwp/icon-eu/grib/" target="_blank" rel="noreferrer">DWD · ICON-EU</a></p>
      {m.quality.some(q => q.gust_partial) && <p>Raffiche parzialmente coperte in alcuni giorni: possibile sottostima dell’asciugamento e sovrastima dell’indice.</p>}
      {m.quality.some(q => q.quality_flags?.includes('historical_gaps_skipna_bias')) && <p>Alcuni giorni meteo storici sono mancanti e possono influenzare lo score.</p>}
    </div>
  </details>;
}
