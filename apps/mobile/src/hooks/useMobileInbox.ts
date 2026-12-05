import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  api,
  type AgentState,
  type Conversation,
  type ConversationActivity,
  type ConversationMessage,
} from "../lib/api";

interface UseMobileInboxOptions {
  authenticated: boolean;
  selectedId: string | null;
  onError: (message: string) => void;
}

export function useMobileInbox({
  authenticated,
  selectedId,
  onError,
}: UseMobileInboxOptions) {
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

  const loadConversations = useCallback(async () => {
    setConversations((await api.conversations()).items);
  }, []);

  const loadDetail = useCallback(
    async (id: string, showSpinner = false) => {
      if (showSpinner) setLoadingMessages(true);
      try {
        const [page, state, activityPage] = await Promise.all([
          api.messages(id),
          api.agent(id).catch(() => null),
          api.activities(id).catch(() => ({ items: [], nextCursor: null })),
        ]);
        const latest = page.items.slice().reverse();
        const history = historyRef.current;
        if (showSpinner) {
          stickToBottom.current = true;
          preservedScroll.current = null;
        } else if (history) {
          stickToBottom.current =
            history.scrollHeight - history.scrollTop - history.clientHeight <
            100;
        }
        setMessages((current) => {
          const latestIds = new Set(latest.map((message) => message.wamid));
          return [
            ...current.filter((message) => !latestIds.has(message.wamid)),
            ...latest,
          ];
        });
        setMessageCursor(page.nextCursor);
        setAgentState(state);
        setActivities(activityPage.items.slice().reverse());
        const latestIncoming = page.items.find(
          (message) => message.origin === "CUSTOMER",
        );
        if (
          latestIncoming &&
          lastReadByConversation.current.get(id) !== latestIncoming.wamid
        ) {
          void api
            .markRead(id, latestIncoming.wamid)
            .then(() => {
              lastReadByConversation.current.set(id, latestIncoming.wamid);
              return loadConversations();
            })
            .catch(() => undefined);
        }
      } catch (reason) {
        onError(
          reason instanceof Error
            ? reason.message
            : "No se pudo cargar el chat",
        );
      } finally {
        if (showSpinner) setLoadingMessages(false);
      }
    },
    [loadConversations, onError],
  );

  const loadOlderMessages = useCallback(async () => {
    if (!selectedId || !messageCursor || loadingOlderMessages) return;
    const history = historyRef.current;
    if (history)
      preservedScroll.current = {
        height: history.scrollHeight,
        top: history.scrollTop,
      };
    setLoadingOlderMessages(true);
    try {
      const page = await api.messages(selectedId, messageCursor);
      setMessages((current) => {
        const existing = new Set(current.map((message) => message.wamid));
        const older = page.items
          .slice()
          .reverse()
          .filter((message) => !existing.has(message.wamid));
        return [...older, ...current];
      });
      setMessageCursor(page.nextCursor);
      stickToBottom.current = false;
    } catch (reason) {
      preservedScroll.current = null;
      onError(
        reason instanceof Error
          ? reason.message
          : "No se pudo cargar el historial anterior",
      );
    } finally {
      setLoadingOlderMessages(false);
    }
  }, [loadingOlderMessages, messageCursor, onError, selectedId]);

  const clearDetail = useCallback(() => {
    setMessages([]);
    setActivities([]);
    setMessageCursor(null);
    stickToBottom.current = true;
    preservedScroll.current = null;
  }, []);

  useEffect(() => {
    if (!authenticated) return;
    let active = true;
    const refresh = async () => {
      try {
        await loadConversations();
      } catch (reason) {
        if (active)
          onError(
            reason instanceof Error
              ? reason.message
              : "No se pudo actualizar la bandeja",
          );
      }
    };
    void refresh();
    const timer = window.setInterval(() => {
      void refresh();
    }, 7000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [authenticated, loadConversations, onError]);

  useEffect(() => {
    if (!authenticated || !selectedId) return;
    void loadDetail(selectedId, true);
    const timer = window.setInterval(() => {
      void loadDetail(selectedId);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [authenticated, loadDetail, selectedId]);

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
    messages,
    setMessages,
    activities,
    setActivities,
    agentState,
    setAgentState,
    messageCursor,
    loadingMessages,
    loadingOlderMessages,
    historyRef,
    loadConversations,
    loadDetail,
    loadOlderMessages,
    clearDetail,
    stickToBottom,
  };
}
