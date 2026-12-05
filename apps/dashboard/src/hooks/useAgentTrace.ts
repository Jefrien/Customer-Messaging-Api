import { useCallback, useEffect, useState } from 'react';
import { api, type AgentTraceEvent } from '../lib/api';

export function useAgentTrace(selectedId: string | null, open: boolean) {
  const [events, setEvents] = useState<AgentTraceEvent[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [errorsOnly, setErrorsOnly] = useState(false);

  const refresh = useCallback(async (id: string, initial = false) => {
    if (initial) setLoading(true);
    try {
      const page = await api.agentTrace(id);
      if (selectedId !== id) return;
      setEvents(page.items);
      setCursor(page.nextCursor);
      setError('');
    } catch (reason) {
      if (selectedId === id) setError(reason instanceof Error ? reason.message : 'No se pudo cargar la actividad del agente');
    } finally {
      if (initial && selectedId === id) setLoading(false);
    }
  }, [selectedId]);

  const loadOlder = useCallback(async () => {
    if (!selectedId || !cursor || loading) return;
    setLoading(true);
    try {
      const page = await api.agentTrace(selectedId, cursor);
      if (selectedId !== null) {
        setEvents((current) => [...page.items, ...current]);
        setCursor(page.nextCursor);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'No se pudo cargar actividad anterior');
    } finally { setLoading(false); }
  }, [cursor, loading, selectedId]);

  useEffect(() => {
    if (!open || !selectedId) return;
    setEvents([]);
    setCursor(null);
    setError('');
    void refresh(selectedId, true);
    const interval = window.setInterval(() => { void refresh(selectedId); }, 5000);
    return () => window.clearInterval(interval);
  }, [open, refresh, selectedId]);

  return { events, cursor, loading, error, errorsOnly, setErrorsOnly, refresh, loadOlder };
}
