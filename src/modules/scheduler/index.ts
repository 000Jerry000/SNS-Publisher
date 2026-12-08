// Contract only. Not implemented yet.

export interface Scheduler {
  schedule(postId: number, at: number): void;
  cancel(postId: number): void;
  /** Posts whose time has come. Called from the worker loop. */
  due(now: number): number[];
}
