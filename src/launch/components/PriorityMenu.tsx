import { useId, useState } from 'react';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import { priorities, type Forecast, type Priority } from '../api';
import { blockingMessage, estimates, priorityLabels } from '../model';

interface PriorityMenuProps {
  priority: Priority;
  setPriority: (priority: Priority) => void;
  currentForecast: Forecast | null;
  locked: boolean;
  canRun: boolean;
  confirmRun: () => void;
}

export function PriorityMenu({ priority, setPriority, currentForecast, locked, canRun, confirmRun }: PriorityMenuProps) {
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const priorityId = useId();
  return (
    <>
      <span className="muted launch-label" id={`${priorityId}-label`}>Priority</span>
      <div className="launch-actions">
        <button type="button" className="launch-button" disabled={locked}
          id={`${priorityId}-button`} aria-labelledby={`${priorityId}-label ${priorityId}-button`}
          aria-haspopup="menu" aria-controls={anchor ? `${priorityId}-menu` : undefined}
          aria-expanded={Boolean(anchor)} onClick={(event) => setAnchor(event.currentTarget)}>
          {priority === 'BALANCED' ? 'Balanced' : priorityLabels[priority]} <span aria-hidden="true">▾</span>
        </button>
        <button type="button" className="launch-button primary" disabled={!canRun} onClick={confirmRun}>
          <span aria-hidden="true">▷</span> Run workflow
        </button>
      </div>
      <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={() => setAnchor(null)}
        slotProps={{ list: { className: 'launch-priority-options', id: `${priorityId}-menu`, 'aria-labelledby': `${priorityId}-label` } }}>
        {priorities.map((option) => {
          const forecastOption = currentForecast?.alternatives.find((item) => item.priority === option);
          return (
            <MenuItem key={option} selected={option === priority} role="menuitemradio" aria-checked={option === priority}
              onClick={() => { setPriority(option); setAnchor(null); }}>
              <div className="launch-menu-item">
                <strong>{priorityLabels[option]}</strong>
                {currentForecast && forecastOption && (
                  <span className="muted">
                    {forecastOption.allowed ? estimates(forecastOption, currentForecast.currency) : blockingMessage(forecastOption)}
                  </span>
                )}
              </div>
            </MenuItem>
          );
        })}
      </Menu>
    </>
  );
}
