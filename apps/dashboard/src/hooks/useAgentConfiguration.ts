import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { api, type AgentConfiguration, type AgentConfigurationInput, type AgentConfigurationRevision } from '../lib/api';

interface UseAgentConfigurationOptions {
  enabled: boolean;
  onError: (message: string) => void;
  onNotice: (message: string) => void;
}

export function useAgentConfiguration({ enabled, onError, onNotice }: UseAgentConfigurationOptions) {
  const [configuration, setConfiguration] = useState<AgentConfiguration | null>(null);
  const [draft, setDraft] = useState<AgentConfiguration | null>(null);
  const [history, setHistory] = useState<AgentConfigurationRevision[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [restoringVersion, setRestoringVersion] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const result = await api.agentConfiguration();
      setConfiguration(result.current);
      setDraft(result.current);
      setHistory(result.history);
    } catch (reason) { onError(reason instanceof Error ? reason.message : 'No se pudo cargar la configuración'); }
    finally { setLoading(false); }
  }, [onError]);

  useEffect(() => { if (enabled) void load(); }, [enabled, load]);

  const dirty = useMemo(() => Boolean(configuration && draft && (
    configuration.version !== draft.version ||
    configuration.model !== draft.model ||
    configuration.instructions !== draft.instructions ||
    configuration.operationalRules !== draft.operationalRules ||
    configuration.knowledge !== draft.knowledge ||
    configuration.menuImageUrl !== draft.menuImageUrl ||
    JSON.stringify(configuration.menuItems) !== JSON.stringify(draft.menuItems) ||
    JSON.stringify(configuration.menuCategories) !== JSON.stringify(draft.menuCategories) ||
    JSON.stringify(configuration.tools) !== JSON.stringify(draft.tools) ||
    JSON.stringify(configuration.customTools) !== JSON.stringify(draft.customTools)
  )), [configuration, draft]);

  const publish = useCallback(async (event?: FormEvent<HTMLFormElement>, override?: AgentConfigurationInput) => {
    event?.preventDefault();
    const source = override ?? draft;
    if (!configuration || !source || saving) return false;
    setSaving(true);
    try {
      const input: AgentConfigurationInput = {
        model: source.model.trim(),
        instructions: source.instructions,
        operationalRules: source.operationalRules,
        knowledge: source.knowledge,
        menuImageUrl: source.menuImageUrl?.trim() || null,
        menuItems: source.menuItems,
        menuCategories: source.menuCategories,
        tools: source.tools,
        customTools: source.customTools,
      };
      const result = await api.publishAgentConfiguration(configuration.version, input);
      setConfiguration(result.current);
      setDraft(result.current);
      setHistory(result.history);
      onNotice(`Configuración publicada · versión ${result.current.version}`);
      return true;
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : 'No se pudo publicar la configuración');
      return false;
    }
    finally { setSaving(false); }
  }, [configuration, draft, onError, onNotice, saving]);

  const restore = useCallback(async (revision: AgentConfigurationRevision) => {
    if (!configuration || restoringVersion !== null) return;
    setRestoringVersion(revision.version);
    try {
      const result = await api.restoreAgentConfiguration(revision.version, configuration.version);
      setConfiguration(result.current);
      setDraft(result.current);
      setHistory(result.history);
      onNotice(`Se restauró la versión ${revision.version} como versión ${result.current.version}`);
    } catch (reason) { onError(reason instanceof Error ? reason.message : 'No se pudo restaurar la versión'); }
    finally { setRestoringVersion(null); }
  }, [configuration, onError, onNotice, restoringVersion]);

  return { configuration, draft, setDraft, history, loading, saving, restoringVersion, dirty, load, publish, restore };
}
