import { nanoid } from 'nanoid';
// Build-time rollback only. Never switch modes within a running wallet session.
export const allowConcurrentReviews = () => true;
// Object identity is private to the background. Neither handle crosses the UI bridge.
export class SigningNotStarted extends Error {}
export class SigningBusy extends Error {
  constructor() {
    super('Another signing request is already active');
  }
}
export type Batch = { readonly batchId: string; readonly steps: number };
export class SigningScheduler {
  private batch?: Batch;
  private cursor = 0;
  private running?: symbol;
  get busy() {
    return !!this.batch || !!this.running;
  }

  reserve(steps: number): Batch {
    if (this.busy) throw new SigningBusy();
    if (!Number.isSafeInteger(steps) || steps < 1)
      throw new Error('Invalid batch');
    this.cursor = 0;
    return (this.batch = Object.freeze({ steps, batchId: nanoid() }));
  }
  enter(batch?: Batch, index?: number) {
    if (this.running || this.batch !== batch) throw new SigningBusy();
    if (batch) {
      if (index !== this.cursor || index >= batch.steps)
        throw new Error('Invalid step');
      this.cursor++;
    }
    const token = Symbol();
    this.running = token;
    return () => {
      if (this.running === token) this.running = undefined;
    };
  }
  release(batch: Batch) {
    // A sealed caller may return before its device finishes. Keep running until drained.
    if (this.batch === batch) this.batch = undefined;
  }
}

const instances = new WeakMap<object, SigningScheduler>();
export function schedulerFor(service: object) {
  let scheduler = instances.get(service);
  if (!scheduler) {
    scheduler = new SigningScheduler();
    instances.set(service, scheduler);
  }
  return scheduler;
}
