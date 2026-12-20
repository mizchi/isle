// Runs in the setup, so on the server only. The e2e test checks the browser never counts a run.
export function note(label: string): string {
  const g = globalThis as { __isleSetupRuns?: number };
  g.__isleSetupRuns = (g.__isleSetupRuns ?? 0) + 1;
  return `Toggle labelled ${label}`;
}
