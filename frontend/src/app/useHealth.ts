import { useQuery } from '@tanstack/react-query';
import { getReadiness, type ReadinessResponse } from '../api/health';

/**
 * Shell status states (DR-40):
 * - `checking` / `down`: as before — no answer yet / the probe failed (backend
 *   unreachable from the shell's perspective).
 * - `ok`: backend reachable AND the truthful database verdict is "up".
 * - `dbDown`: backend reachable but the database probe failed — the old UI
 *   lied here with a plain "متصل" while every data request was failing.
 * - `dbUnknown`: backend reachable, database verdict intentionally unknown
 *   (probe skipped or guard-timed out).
 */
export type HealthDisplayState = 'checking' | 'ok' | 'dbDown' | 'dbUnknown' | 'down';

export function useHealth(): HealthDisplayState {
  const query = useQuery<ReadinessResponse>({
    queryKey: ['health'],
    queryFn: getReadiness,
    retry: false,
    staleTime: 30_000,
  });

  if (query.isPending) {
    return 'checking';
  }
  if (query.isError) {
    return 'down';
  }
  switch (query.data?.database) {
    case 'up':
      return 'ok';
    case 'down':
      return 'dbDown';
    default:
      return 'dbUnknown';
  }
}
