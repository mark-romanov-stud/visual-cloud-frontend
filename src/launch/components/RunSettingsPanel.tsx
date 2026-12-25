import { Panel } from '../../shared/ui';
import type { LaunchController } from '../hooks/useLaunchController';
import { ForecastStatus } from './ForecastStatus';
import { PriorityMenu } from './PriorityMenu';
import { RunFeedback } from './RunFeedback';

type RunSettingsProps = Pick<LaunchController,
  'priority' | 'setPriority' | 'currentForecast' | 'locked' | 'canRun' | 'confirmRun' |
  'readyFile' | 'forecast' | 'forecastResult' | 'alternative' | 'refreshForecast' |
  'notice' | 'run' | 'launch'
> & { version: number };

export function RunSettingsPanel({ version, priority, setPriority, currentForecast, locked, canRun, confirmRun,
  readyFile, forecast, forecastResult, alternative, refreshForecast, notice, run, launch }: RunSettingsProps) {
  return (
    <Panel as="section" className="launch-panel launch-settings" aria-label="Run settings">
      <div>
        <h2>Run settings</h2>
        <p className="muted">The selected priority applies to the whole workflow.</p>
      </div>
      <div>
        <span className="muted launch-label">Workflow version</span>
        <div>v{version} · validated on save</div>
      </div>
      <div>
        <PriorityMenu {...{ priority, setPriority, currentForecast, locked, canRun, confirmRun }} />
        <ForecastStatus {...{ readyFile, forecast, forecastResult, currentForecast, alternative, locked, refreshForecast }} />
      </div>
      <RunFeedback {...{ notice, run, launch }} />
      <p className="muted">The platform selects an eligible environment for each block.</p>
    </Panel>
  );
}
