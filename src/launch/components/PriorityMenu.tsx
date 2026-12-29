import { useId, useState } from 'react';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import { ChevronDown, Check, Play } from 'lucide-react';
import { priorities, forecastCost, type Forecast, type Priority } from '../api';
import { blockingMessage, estimates, priorityLabels } from '../model';
import { PendingIndicator } from '../../shared/ui';

interface PriorityMenuProps {
  priority: Priority;
  setPriority: (priority: Priority) => void;
  currentForecast: Forecast | null;
  locked: boolean;
  canRun: boolean;
  confirmRun: () => void;
  pending?: boolean;
}

export function PriorityMenu({ priority, setPriority, currentForecast, locked, canRun, confirmRun, pending = false }: PriorityMenuProps) {
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const priorityId = useId();
  const selected = currentForecast?.alternatives.find(option => option.priority === priority);
  const summary = currentForecast && selected ? estimates(selected, currentForecast.currency) : null;
  const selectedIsRecommended = currentForecast?.recommendedPriority === priority;

  return (
    <div className="launch-actions">
      <button type="button" className="launch-button launch-priority-button" disabled={locked}
        id={`${priorityId}-button`} aria-label={`Priority ${priorityLabels[priority]}${selectedIsRecommended ? ' · Recommended' : ''}${summary ? ` · ${summary}` : ''}`}
        aria-haspopup="menu" aria-controls={anchor ? `${priorityId}-menu` : undefined}
        aria-expanded={Boolean(anchor)} onClick={(event) => setAnchor(event.currentTarget)}>
        <span className="launch-priority-copy">
          <span className="launch-mode-name">{priorityLabels[priority]}</span>
          {selectedIsRecommended && <span className="launch-recommendation-badge" aria-hidden="true">Recommended</span>}
          {summary && <span className="launch-mode-estimate">{summary}</span>}
        </span>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      <button type="button" className="launch-button primary launch-play" disabled={!canRun}
        aria-label="Run workflow" aria-busy={pending} title="Run workflow" onClick={confirmRun}>
        {pending ? <PendingIndicator /> : <Play size={20} fill="currentColor" aria-hidden="true" />}
        <span className="launch-sr-only">Run workflow</span>
      </button>

      <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }} transformOrigin={{ vertical: 'top', horizontal: 'left' }}
        slotProps={{
          paper: { className: 'launch-priority-paper' },
          list: { className: 'launch-priority-options', id: `${priorityId}-menu`, 'aria-label': 'Run mode' },
        }}>
        <li className="launch-priority-heading" role="presentation" aria-hidden="true"><span>Mode</span><span>Est. cost</span><span>Est. time</span><span /></li>
        {priorities.map((option) => {
          const predicted = currentForecast?.alternatives.find((item) => item.priority === option);
          const blocked = Boolean(predicted && !predicted.allowed);
          return (
            <MenuItem key={option} selected={option === priority} role="menuitemradio" aria-checked={option === priority}
              disabled={locked || blocked} onClick={() => { setPriority(option); setAnchor(null); }}>
              <span className="launch-menu-item">
                <span className="launch-option-heading">
                  <strong>{priorityLabels[option]}</strong>
                  {currentForecast?.recommendedPriority === option && (
                    <span className="launch-recommendation-badge">Recommended</span>
                  )}
                </span>
                <span className="launch-option-estimate">{!predicted || !currentForecast || predicted.cost === null ? 'Cost unavailable' : `≈ ${forecastCost(predicted.cost, currentForecast.currency)}`}</span>
                <span className="launch-option-estimate">{!predicted || predicted.duration === null ? 'Time unavailable' : `≈ ${predicted.duration / 1000} s`}</span>
                <span className="launch-option-indicator" aria-hidden="true">
                  {option === priority && <Check size={16} />}
                </span>
                {blocked && predicted && <span className="launch-caution launch-option-reason">{blockingMessage(predicted)}</span>}
              </span>
            </MenuItem>
          );
        })}
      </Menu>
    </div>
  );
}
