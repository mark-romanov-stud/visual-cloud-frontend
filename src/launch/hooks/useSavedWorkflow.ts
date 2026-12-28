import { useEffect, useState } from 'react';
import type { InputCapabilities } from '../../contracts/capabilities';
import { canOpenWorkflow } from '../../workflows/library-model';
import { getWorkflow, getWorkflowVersion, workflowInputKind } from '../../workflows/api';
import { apiProblem, type WorkflowInfo } from '../model';
import { useRetryAfter } from '../../shared/recovery/retry-after';
import { retryAfterSeconds } from '../../auth/mail-validation';

export function useSavedWorkflow(workflowId: string, versionId: string, capabilities: InputCapabilities) {
  const [workflow, setWorkflow] = useState<WorkflowInfo>({ kind: 'loading' });
  const [lookupAttempt, setLookupAttempt] = useState(0);
  const retry = useRetryAfter(retryAfterSeconds);
  const pauseRetry = retry.pause;

  useEffect(() => {
    const controller = new AbortController();
    setWorkflow({ kind: 'loading' });
    getWorkflow(workflowId, controller.signal).then(async process => {
      if (controller.signal.aborted) return;
      if (!canOpenWorkflow(process, workflowId)) {
        setWorkflow({ kind: 'failed', problem: { message: process.id === workflowId
          ? 'Restore this archived workflow before launching.' : 'This saved workflow is unavailable.' } });
        return;
      }
      const version = await getWorkflowVersion(versionId, controller.signal);
      if (controller.signal.aborted) return;
      if (version.id !== versionId || version.workflow_id !== workflowId) {
        setWorkflow({ kind: 'failed', problem: { message: 'This saved workflow is unavailable.' } });
        return;
      }
      const inputKind = workflowInputKind(version);
      if (!inputKind || !capabilities.kinds.includes(inputKind)) {
        setWorkflow({ kind: 'failed', problem: { message: 'This saved workflow requires an input type that is not available in this session.' } });
        return;
      }
      setWorkflow({ kind: 'loaded', name: process.name, version, inputKind });
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) {
        pauseRetry(error);
        setWorkflow({ kind: 'failed', problem: apiProblem(error, 'Could not open the saved workflow.') });
      }
    });
    return () => controller.abort();
  }, [lookupAttempt, versionId, workflowId, capabilities, pauseRetry]);

  function retryWorkflow() {
    if (retry.isBlocked()) return;
    setWorkflow({ kind: 'loading' });
    setLookupAttempt((current) => current + 1);
  }

  return { workflow, retryWorkflow };
}
