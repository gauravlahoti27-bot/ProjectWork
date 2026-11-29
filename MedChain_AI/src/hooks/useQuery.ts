import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "../services/api";

export interface QueryState<T> { data: T | null; loading: boolean; error: string | null; reload: () => void }

/** Minimal data hook: loads on mount and whenever `deps` change, ignores stale responses. */
export function useQuery<T>(fetcher: () => Promise<T>, deps: unknown[], enabled = true): QueryState<T> {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const seq = useRef(0);
  useEffect(() => {
    if (!enabled) return;
    const mine = ++seq.current;
    setLoading(true);
    setError(null);
    fetcher()
      .then((d) => { if (mine === seq.current) { setData(d); setLoading(false); } })
      .catch((e: unknown) => { if (mine === seq.current) { setError(e instanceof ApiError || e instanceof Error ? e.message : "Something went wrong"); setLoading(false); } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick, enabled]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data, loading, error, reload };
}
