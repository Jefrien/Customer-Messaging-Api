import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { api, type AdminAssistantMessage, type AgentConfigurationInput } from '../lib/api';

interface UseAdminAssistantOptions {
  userId: string | null;
  onError: (message: string) => void;
}

interface PersistedAssistantSession {
  messages?: unknown;
  proposal?: unknown;
  conversationId?: unknown;
}

function isAssistantMessage(value: unknown): value is AdminAssistantMessage {
  if (typeof value !== 'object' || value === null) return false;
  const message = value as Partial<AdminAssistantMessage>;
  return (message.role === 'user' || message.role === 'assistant') && typeof message.content === 'string';
}

export function useAdminAssistant({ userId, onError }: UseAdminAssistantOptions) {
  const [messages, setMessages] = useState<AdminAssistantMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [proposal, setProposal] = useState<AgentConfigurationInput | null>(null);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const generation = useRef(0);
  const hydratedUser = useRef<string | null>(null);
  const skipPersist = useRef(false);

  useEffect(() => {
    generation.current += 1;
    hydratedUser.current = userId;
    if (!userId) {
      setMessages([]);
      setDraft('');
      setBusy(false);
      setProposal(null);
      setConversationId(null);
      return;
    }

    skipPersist.current = true;
    try {
      const saved = JSON.parse(window.localStorage.getItem(`crm-admin-assistant:${userId}`) ?? '{}') as PersistedAssistantSession;
      setMessages(Array.isArray(saved.messages) ? saved.messages.filter(isAssistantMessage) : []);
      setProposal(saved.proposal && typeof saved.proposal === 'object' ? saved.proposal as AgentConfigurationInput : null);
      setConversationId(typeof saved.conversationId === 'string' ? saved.conversationId : null);
    } catch {
      setMessages([]);
      setProposal(null);
      setConversationId(null);
    }
  }, [userId]);

  useEffect(() => {
    if (!userId || hydratedUser.current !== userId) return;
    if (skipPersist.current) { skipPersist.current = false; return; }
    try {
      window.localStorage.setItem(`crm-admin-assistant:${userId}`, JSON.stringify({ messages, proposal, conversationId }));
    } catch { /* The assistant stays usable if browser storage is full or disabled. */ }
  }, [messages, proposal, conversationId, userId]);

  const send = useCallback(async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const content = draft.trim();
    if (!content || busy) return;
    const nextMessages = [...messages, { role: 'user' as const, content }];
    const requestGeneration = generation.current;
    setMessages(nextMessages);
    setDraft('');
    setBusy(true);
    setProposal(null);
    try {
      const result = await api.agentAssistant(nextMessages, conversationId);
      if (requestGeneration !== generation.current) return;
      const contextMessages = result.summary
        ? [{ role: 'assistant' as const, content: `Resumen del contexto anterior:\n\n${result.summary}` }, ...nextMessages.slice(-12)]
        : nextMessages;
      setMessages([...contextMessages, { role: 'assistant', content: result.reply }]);
      setProposal(result.configuration);
    } catch (reason) {
      if (requestGeneration !== generation.current) return;
      setMessages(nextMessages);
      onError(reason instanceof Error ? reason.message : 'No se pudo consultar al asistente');
    } finally {
      if (requestGeneration === generation.current) setBusy(false);
    }
  }, [busy, conversationId, draft, messages, onError]);

  const startNewChat = useCallback((userIdToClear: string | null) => {
    generation.current += 1;
    setMessages([]);
    setDraft('');
    setBusy(false);
    setProposal(null);
    setConversationId(null);
    if (userIdToClear) window.localStorage.removeItem(`crm-admin-assistant:${userIdToClear}`);
  }, []);

  return { messages, setMessages, draft, setDraft, busy, proposal, setProposal, conversationId, setConversationId, send, startNewChat };
}
