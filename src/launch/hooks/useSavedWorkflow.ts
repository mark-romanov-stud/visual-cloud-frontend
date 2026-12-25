import { useEffect, useState } from 'react';
import type { InputCapabilities } from '../../contracts/capabilities';
import { getWorkflow, getWorkflowVersion, workflowInputKind } from '../../workflows/api';
import { apiProblem, type WorkflowInfo } from '../model';

export function useSavedWorkflow(workflowId: string, versionId: string, capabilities: InputCapabilities) {
  const [workflow, setWorkflow] = useState<WorkflowInfo>({ kind: 'loading' });
  const [lookupAttempt, setLookupAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      getWorkflow(workflowId, controller.signal),
      getWorkflowVersion(versionId, controller.signal),
    ]).then(([process, version]) => {
      if (controller.signal.aborted) return;
      if (process.id !== workflowId || version.id !== versionId || version.workflow_id !== workflowId) {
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
        setWorkflow({ kind: 'failed', problem: apiProblem(error, 'Could not open the saved workflow.') });
      }
    });
    return () => controller.abort();
  }, [lookupAttempt, versionId, workflowId, capabilities]);

  function retryWorkflow() {
    setWorkflow({ kind: 'loading' });
    setLookupAttempt((current) => current + 1);
  }

  return { workflow, retryWorkflow };
}
