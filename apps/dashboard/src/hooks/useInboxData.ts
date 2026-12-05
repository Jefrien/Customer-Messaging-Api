import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api, type AgentState, type Conversation, type ConversationActivity, type ConversationMessage } from '../lib/api';

interface UseInboxDataOptions {
  enabled: boolean;
  selectedId: string | null;
  onError: (message: string) => void;
}

export function useInboxData({ enabled, selectedId, onError }: UseInboxDataOptions) {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [messages, setMessages] = useState<ConversationMessage[]>([]);
  const [activities, setActivities] = useState<ConversationActivity[]>([]);
  const [agentState, setAgentState] = useState<AgentState | null>(null);
  const [messageCursor, setMessageCursor] = useState<string | null>(null);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [loadingOlderMessages, setLoadingOlderMessages] = useState(false);
  const historyRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const preservedScroll = useRef<{ height: number; top: number } | null>(null);
  const lastReadByConversation = useRef(new Map<string, string>());

  const refreshConversations = useCallback(async () => {
    setConversations((await api.conversations()).items);
  }, []);

  const refreshMessages = useCallback(async (id: string, spinner = false) => {
    if (spinner) setLoadingMessages(true);
    try {
      const [page, state, activityPage] = await Promise.all([
        api.messages(id),
        api.agent(id).catch(() => null),
        api.activities(id).catch(() => ({ items: [], nextCursor: null })),
      ]);
      const latestFirst = page.items;
      const ordered = latestFirst.slice().reverse();
      if (spinner) {
        stickToBottom.current = true;
        preservedScroll.current = null;
        setMessages(ordered);
      } else {
        const history = historyRef.current;
        if (history) stickToBottom.current = history.scrollHeight - history.scrollTop - history.clientHeight < 100;
        setMessages((current) => {
          const latestIds = new Set(ordered.map((message) => message.wamid));
          return [...current.filter((message) => !latestIds.has(message.wamid)), ...ordered];
        });
      }
      setMessageCursor(page.nextCursor);
      setAgentState(state);
      setActivities(activityPage.items.slice().reverse());
      const latestIncoming = latestFirst.find((message) => message.origin === 'CUSTOMER');
      if (latestIncoming && lastReadByConversation.current.get(id) !== latestIncoming.wamid) {
        void api.markRead(id, latestIncoming.wamid).then(() => {
          lastReadByConversation.current.set(id, latestIncoming.wamid);
          return refreshConversations();
        }).catch(() => undefined);
      }
    } catch (reason) { onError(reason instanceof Error ? reason.message : 'No se pudo cargar la conversación'); }
    finally { if (spinner) setLoadingMessages(false); }
  }, [onError, refreshConversations]);

  const loadOlderMessages = useCallback(async () => {
    if (!selectedId || !messageCursor || loadingOlderMessages) return;
    const history = historyRef.current;
    if (history) preservedScroll.current = { height: history.scrollHeight, top: history.scrollTop };
    setLoadingOlderMessages(true);
    try {
      const page = await api.messages(selectedId, messageCursor);
      setMessages((current) => {
        const existing = new Set(current.map((message) => message.wamid));
        const older = page.items.slice().reverse().filter((message) => !existing.has(message.wamid));
        return [...older, ...current];
      });
      setMessageCursor(page.nextCursor);
      stickToBottom.current = false;
    } catch (reason) {
      preservedScroll.current = null;
      onError(reason instanceof Error ? reason.message : 'No se pudo cargar el historial anterior');
    } finally { setLoadingOlderMessages(false); }
  }, [loadingOlderMessages, messageCursor, onError, selectedId]);

  const resetForConversation = useCallback(() => {
    setMessages([]);
    setActivities([]);
    setMessageCursor(null);
    stickToBottom.current = true;
    preservedScroll.current = null;
  }, []);

  const patchConversation = useCallback((id: string, patch: Partial<Conversation>) => {
    setConversations((current) => current.map((conversation) => conversation.id === id ? { ...conversation, ...patch } : conversation));
  }, []);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const refresh = async () => {
      try { await refreshConversations(); }
      catch (reason) { if (active) onError(reason instanceof Error ? reason.message : 'No se pudo actualizar la bandeja'); }
    };
    void refresh();
    const interval = window.setInterval(() => { void refresh(); }, 7000);
    return () => { active = false; window.clearInterval(interval); };
  }, [enabled, onError, refreshConversations]);

  useEffect(() => {
    if (!enabled || !selectedId) return;
    void refreshMessages(selectedId, true);
    const interval = window.setInterval(() => { void refreshMessages(selectedId); }, 5000);
    return () => window.clearInterval(interval);
  }, [enabled, refreshMessages, selectedId]);

  useLayoutEffect(() => {
    const history = historyRef.current;
    if (!history) return;
    const previous = preservedScroll.current;
    if (previous) {
      history.scrollTop = previous.top + history.scrollHeight - previous.height;
      preservedScroll.current = null;
    } else if (stickToBottom.current) {
      history.scrollTop = history.scrollHeight;
      stickToBottom.current = false;
    }
  }, [messages, activities, selectedId]);

  return {
    conversations,
    setConversations,
    patchConversation,
    messages,
    setMessages,
    activities,
    agentState,
    setAgentState,
    messageCursor,
    loadingMessages,
    loadingOlderMessages,
    historyRef,
    refreshConversations,
    refreshMessages,
    loadOlderMessages,
    resetForConversation,
  };
}
