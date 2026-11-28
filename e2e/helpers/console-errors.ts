export interface TimedConsoleError { text: string; at: number }
export interface FailedRequest { url: string; error: string; at: number; prefetch?: boolean }

export function isWebKitNavigationCancellation(error: TimedConsoleError, failures: FailedRequest[], navigations: number[]): boolean {
  const rsc = error.text.match(/^Failed to fetch RSC payload for (https?:\/\/\S+)\. Falling back to browser navigation\. TypeError: Load failed$/);
  if (!rsc && !error.text.endsWith(' due to access control checks.')) return false;
  if (!navigations.some(at => Math.abs(error.at - at) <= 1000)) return false;
  const matching = failures.filter(failure => {
    const url = new URL(failure.url);
    if (Math.abs(error.at - failure.at) > 1000) return false;
    if (rsc) {
      url.searchParams.delete('_rsc');
      return url.href === rsc[1];
    }
    return error.text.includes(url.host + url.pathname + url.search);
  });
  return matching.length > 0 && matching.every(failure => /^(cancelled|canceled)$/.test(failure.error) && (!rsc || failure.prefetch === true));
}
