export interface TimedConsoleError { text: string; at: number }
export interface FailedRequest { url: string; error: string; at: number }

export function isWebKitNavigationCancellation(error: TimedConsoleError, failures: FailedRequest[], navigations: number[]): boolean {
  if (!error.text.endsWith(' due to access control checks.')) return false;
  if (!navigations.some(at => Math.abs(error.at - at) <= 1000)) return false;
  const matching = failures.filter(failure => {
    const url = new URL(failure.url);
    return Math.abs(error.at - failure.at) <= 1000 && error.text.includes(url.host + url.pathname + url.search);
  });
  return matching.length > 0 && matching.every(failure => /^(cancelled|canceled)$/.test(failure.error));
}
