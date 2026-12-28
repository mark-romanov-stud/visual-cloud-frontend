import { Feedback, PendingIndicator } from '../../shared/ui';
import type { Alternative, Forecast, UploadedFile } from '../api';
import { blockingMessage, priorityLabels, type ForecastState } from '../model';
import { ErrorMessage } from './ErrorMessage';
import { useRetryDeadline } from '../../shared/recovery/retry-after';

interface ForecastStatusProps {
  readyFile: UploadedFile | null;
  forecast: ForecastState;
  forecastResult: Forecast | null;
  currentForecast: Forecast | null;
  alternative: Alternative | undefined;
  locked: boolean;
  refreshForecast: (file: UploadedFile) => Promise<void>;
}

export function ForecastStatus({ readyFile, forecast, forecastResult, currentForecast, alternative, locked, refreshForecast }: ForecastStatusProps) {
  const retryBlocked = useRetryDeadline(forecast.kind === 'failed' ? forecast.problem.retryAt : undefined);
  return (
    <>
      {!readyFile && <p className="muted launch-estimate">A complete, checked input file is required.</p>}
      {readyFile && forecast.kind === 'loading' && <Feedback className="muted launch-estimate" kind="status"><span className="launch-pending"><PendingIndicator />Calculating estimates…</span></Feedback>}
      {readyFile && forecast.kind === 'failed' && (
        <>
          <ErrorMessage problem={forecast.problem} />
          <button type="button" className="launch-button" disabled={locked || retryBlocked}
            onClick={() => void refreshForecast(readyFile)}>Retry forecast</button>
        </>
      )}
      {readyFile && forecastResult && !currentForecast && (
        <div className="launch-estimate">
          <span className="muted">Forecast expired. Refresh estimates before running.</span>
          <button type="button" className="launch-button" disabled={locked || retryBlocked}
            onClick={() => void refreshForecast(readyFile)}>Refresh estimates</button>
        </div>
      )}
      {currentForecast && alternative && (
        <div className="launch-estimate" aria-live="polite">
          {currentForecast.recommendedPriority !== null && (
            <p className="launch-recommendation-summary">
              <strong>Recommended: {priorityLabels[currentForecast.recommendedPriority]}</strong>
              <span>{currentForecast.recommendationReason}</span>
            </p>
          )}
          <span className="muted">Approximate whole-workflow estimate</span>
          <span className="muted">Modeled cost is not a guaranteed billing amount.</span>
          {currentForecast.accountingScope && <span className="muted">{currentForecast.accountingScope}</span>}
          {alternative.evidence === 'LIMITED' && (
            <span className="launch-caution">Limited evidence · {alternative.uncertainty || 'Higher uncertainty'}</span>
          )}
          {alternative.evidence === 'MEASURED' && alternative.uncertainty && (
            <span className="muted">{alternative.uncertainty}</span>
          )}
          {alternative.evidence === 'UNAVAILABLE' && (
            <span className="muted">{alternative.uncertainty || 'No numerical estimate available.'}</span>
          )}
          {!alternative.allowed && <span className="launch-caution">{blockingMessage(alternative)}</span>}
        </div>
      )}
    </>
  );
}
