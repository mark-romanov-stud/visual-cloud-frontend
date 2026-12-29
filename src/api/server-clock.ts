/** Server deadline clock: response-header samples are ordered by request
 * generation, and progressed exclusively using a monotonic browser clock.
 * Device wall time is never evidence that a file has expired. */
export class ServerClock {
  private sequence = 0;
  private accepted = 0;
  private generation = 0;
  private sample: { server: number; received: number; estimate: number } | null = null;
  private revision = 0;
  private listeners = new Set<() => void>();

  private readonly monotonic: () => number;
  constructor(monotonic = () => performance.now()) { this.monotonic = monotonic; }

  begin() { return { generation: this.generation, sequence: ++this.sequence }; }

  observe(ticket: ReturnType<ServerClock['begin']>, header: string | null, received = this.monotonic()) {
    if (ticket.generation !== this.generation || ticket.sequence <= this.accepted) return false;
    this.accepted = ticket.sequence;
    if (header === null || !/^\d+$/.test(header)) return false;
    const server = Number(header);
    if (!Number.isSafeInteger(server) || server < 0 || !Number.isFinite(received)) return false;
    // A lower server timestamp must not undo newer evidence, even when the
    // request was dispatched later (server clocks are UTC on both services).
    if (this.sample && (server < this.sample.server || received < this.sample.received)) return false;
    // The header was generated before receipt. A newer raw server timestamp
    // can still trail our existing estimate because of response latency.
    // Carry the elapsed estimate forward, while retaining the raw sample
    // separately for ordering subsequent observations.
    const previousEstimate = this.sample ? this.sample.estimate + received - this.sample.received : server;
    this.sample = { server, received, estimate: Math.max(server, previousEstimate) };
    this.changed();
    return true;
  }

  now() {
    return this.sample ? this.sample.estimate + Math.max(0, this.monotonic() - this.sample.received) : null;
  }

  invalidate() {
    this.generation++;
    this.sample = null;
    this.changed();
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getRevision = () => this.revision;
  getGeneration = () => this.generation;

  private changed() {
    this.revision++;
    for (const listener of this.listeners) listener();
  }
}

export const fileServerClock = new ServerClock();

/** Sleep, resume and tab restoration require a fresh server observation. The
 * wall clock comparison is only a wake detector, never deadline arithmetic. */
export function watchClockRestoration(refresh: () => void) {
  let wall = Date.now(), mono = performance.now(), last = -Infinity;
  function restore() {
    if (document.visibilityState === 'hidden') return;
    if (performance.now() - last < 500) return;
    last = performance.now();
    wall = Date.now(); mono = performance.now();
    fileServerClock.invalidate();
    refresh();
  }
  function checkSleep() {
    const nextWall = Date.now(), nextMono = performance.now();
    const wallElapsed = nextWall - wall, monoElapsed = nextMono - mono;
    wall = nextWall; mono = nextMono;
    if (Math.abs(wallElapsed - monoElapsed) > 2_000 || monoElapsed > 30_000) restore();
  }
  function onPageShow(event: PageTransitionEvent) { if (event.persisted) restore(); }
  document.addEventListener('visibilitychange', restore);
  window.addEventListener('pageshow', onPageShow);
  window.addEventListener('focus', checkSleep);
  const timer = window.setInterval(checkSleep, 15_000);
  return () => {
    document.removeEventListener('visibilitychange', restore);
    window.removeEventListener('pageshow', onPageShow);
    window.removeEventListener('focus', checkSleep);
    window.clearInterval(timer);
  };
}
