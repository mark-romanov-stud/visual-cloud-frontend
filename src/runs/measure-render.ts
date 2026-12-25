import type { RunSnapshot } from './model';

export function measureDisplayedRevision(snapshot: RunSnapshot, element: HTMLElement) {
  let nextFrame = 0;
  const beforePaint = window.requestAnimationFrame(() => {
    nextFrame = window.requestAnimationFrame(() => {
      if (document.visibilityState !== 'visible' || !element.isConnected
        || element.dataset.revision !== String(snapshot.revision)) return;
      const displayedNodes = new Map(Array.from(element.querySelectorAll<HTMLElement>('[data-run-node], [data-mobile-run-node]'))
        .filter(node => node.getClientRects().length > 0)
        .map(node => [node.dataset.runNode ?? node.dataset.mobileRunNode, node.dataset.nodeStatus]));
      if (!snapshot.states.every(node => displayedNodes.get(node.nodeId) === node.status)) return;

      window.dispatchEvent(new CustomEvent('visual-cloud:run-rendered', {
        detail: {
          runId: snapshot.run.id,
          revision: snapshot.revision,
          observedAt: snapshot.observedAt,
          displayedAt: Date.now(),
          nodes: snapshot.states.map(({ nodeId, status }) => ({ nodeId, status })),
        },
      }));
    });
  });
  return () => {
    window.cancelAnimationFrame(beforePaint);
    window.cancelAnimationFrame(nextFrame);
  };
}

