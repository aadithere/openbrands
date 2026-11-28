import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, loadDashboard, type DashboardData } from '../lib/api';

export function useWorkspaceData(workspaceId: string | null) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const mounted = useRef(true);

  const reload = useCallback(async () => {
    if (!workspaceId) {
      setData(null);
      return;
    }
    try {
      const next = await loadDashboard(workspaceId);
      if (!mounted.current) return;
      setData(next);
      setError('');
    } catch (loadError) {
      if (!mounted.current) return;
      setError(loadError instanceof ApiError ? loadError.message : 'Could not reach the local API.');
    }
  }, [workspaceId]);

  useEffect(() => {
    mounted.current = true;
    setLoading(true);
    void reload().finally(() => mounted.current && setLoading(false));
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void reload();
    }, 5000);
    return () => {
      mounted.current = false;
      window.clearInterval(timer);
    };
  }, [reload]);

  return { data, loading, error, reload };
}
