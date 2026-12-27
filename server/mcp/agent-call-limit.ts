/** Tool calls an agent may make a minute for one user, apart from the browser's own limit. */
export const AGENT_TOOL_CALLS_PER_MINUTE = 30;

const WINDOW_MS = 60 * 1000;

/** How many users' windows are kept before old ones are dropped. */
const SWEEP_AT = 1000;

/**
 * Counts each user's agent tool calls in fixed one-minute windows, keyed
 * `agent:<user id>`. Like the browser's limit it lives in one serverless
 * instance's memory; the composition root makes one per app.
 */
export class AgentCallLimit {
  private readonly windows = new Map<string, { start: number; count: number }>();

  constructor(
    private readonly now: () => number,
    private readonly limit: number = AGENT_TOOL_CALLS_PER_MINUTE
  ) {}

  /** Counts one call; returns null when it is allowed, else the seconds until the window resets. */
  take(userId: string): number | null {
    const now = this.now();
    const key = `agent:${userId}`;
    const current = this.windows.get(key);
    if (current === undefined || now - current.start >= WINDOW_MS) {
      this.sweep(now);
      this.windows.set(key, { start: now, count: 1 });
      return null;
    }
    if (current.count >= this.limit) {
      return Math.max(1, Math.ceil((current.start + WINDOW_MS - now) / 1000));
    }
    current.count += 1;
    return null;
  }

  private sweep(now: number): void {
    if (this.windows.size < SWEEP_AT) {
      return;
    }
    for (const [key, window] of this.windows) {
      if (now - window.start >= WINDOW_MS) {
        this.windows.delete(key);
      }
    }
  }
}
