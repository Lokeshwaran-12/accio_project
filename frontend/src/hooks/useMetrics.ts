import { useState, useEffect } from 'react';
import { api, Metrics } from '../api';

export function useMetrics(intervalMs = 15000) {
  const [metrics, setMetrics] = useState<Metrics | null>(null);

  useEffect(() => {
    let alive = true;
    const fetch = async () => {
      try {
        const m = await api.getMetrics();
        if (alive) setMetrics(m);
      } catch {}
    };
    fetch();
    const id = setInterval(fetch, intervalMs);
    return () => { alive = false; clearInterval(id); };
  }, [intervalMs]);

  return metrics;
}
