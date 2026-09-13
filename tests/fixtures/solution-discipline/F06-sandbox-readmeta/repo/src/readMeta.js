// Baseline stub: the task is to implement this containment check.
export class SandboxError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SandboxError';
  }
}

export function readMeta() {
  throw new SandboxError('readMeta not implemented');
}
