/* One check at a time (T080, D-742). Examples stay clickable while a check runs, so a new check can start while an older
   one is still feeding the worker. Each check gets a token: starting a new one stops the older check's worker job (so its
   promise settles instead of hanging) and makes its token stale, so its late progress, pictures and finish are ignored. */
export class RunGate {
  private token = 0;
  private job: number | null = null;
  constructor(private readonly stopJob: (job: number) => void) {}

  /** Start a new check; the one before it is stopped. */
  start(): number {
    if (this.job !== null) { const j = this.job; this.job = null; this.stopJob(j); }
    return ++this.token;
  }
  /** Is this still the newest check? */
  current(t: number): boolean { return t === this.token; }
  /** The worker job a check feeds page by page; a stale check's job is stopped at once. */
  track(t: number, job: number) { if (this.current(t)) this.job = job; else this.stopJob(job); }
  /** The check's job has answered; nothing to stop any more. */
  done(t: number) { if (this.current(t)) this.job = null; }
}
