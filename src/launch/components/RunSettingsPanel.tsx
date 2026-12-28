import type { LaunchController } from '../hooks/useLaunchController';
import { ForecastStatus } from './ForecastStatus';
import { PriorityMenu } from './PriorityMenu';
import { RunFeedback } from './RunFeedback';

type RunSettingsProps = Pick<LaunchController,
  'priority' | 'setPriority' | 'currentForecast' | 'locked' | 'canRun' | 'confirmRun' |
  'readyFile' | 'forecast' | 'forecastResult' | 'alternative' | 'refreshForecast' |
  'notice' | 'run' | 'launch'
>;

export function RunSettingsPanel({ priority, setPriority, currentForecast, locked, canRun, confirmRun,
  readyFile, forecast, forecastResult, alternative, refreshForecast, notice, run, launch }: RunSettingsProps) {
  return (
    <section className="launch-settings" aria-label="Run settings">
      <div>
        <PriorityMenu {...{ priority, setPriority, currentForecast, locked, canRun, confirmRun }} pending={run.kind === 'claiming' || run.kind === 'sending' || run.kind === 'looking-up'} />
        <ForecastStatus {...{ readyFile, forecast, forecastResult, currentForecast, alternative, locked, refreshForecast }} />
      </div>
      <RunFeedback {...{ notice, run, launch }} />
    </section>
  );
}
