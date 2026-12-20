// Runs in the setup, so on the server only. The e2e test checks the browser never counts a run.
export function describe(initial: number): string {
  const g = globalThis as { __isleSetupRuns?: number };
  g.__isleSetupRuns = (g.__isleSetupRuns ?? 0) + 1;
  return `Counter from ${initial}`;
}
