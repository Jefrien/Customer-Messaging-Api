import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { X } from "lucide-react";
import { api, type PipelineCard, type PipelineLostReason } from "./lib/api";
import { clearSession, readSession } from "./lib/session";
import { ConversationSidebar } from "./components/ConversationSidebar";
import { AdminDrawer } from "./components/AdminDrawer";
import { MobileNavigation } from "./components/MobileNavigation";
import type { StaffUser } from "./pages/LoginPage";
import { messageText } from "./lib/presentation";
import { useOrders } from "./hooks/useOrders";
import { usePipeline } from "./hooks/usePipeline";
import { useAndroidBackButton } from "./hooks/useAndroidBackButton";
import { usePushNotifications } from "./hooks/usePushNotifications";
import { useMobileInbox } from "./hooks/useMobileInbox";
import { ContactNameDialog } from "./components/dialogs/ContactNameDialog";
import { PipelineLostDialog } from "./components/dialogs/PipelineLostDialog";
import { ImagePreviewDialog } from "./components/dialogs/ImagePreviewDialog";
import {
  ConversationChatPanel,
  InboxWelcome,
} from "./components/ConversationChatPanel";
import type { WorkspaceView } from "./types";

const LoginPage = lazy(() =>
  import("./pages/LoginPage").then((module) => ({ default: module.LoginPage })),
);
const OrdersPage = lazy(() =>
  import("./pages/OrdersPage").then((module) => ({
    default: module.OrdersPage,
  })),
);
const PipelinePage = lazy(() =>
  import("./pages/PipelinePage").then((module) => ({
    default: module.PipelinePage,
  })),
);

export default function AppShell() {
  const location = useLocation();
  const navigate = useNavigate();
  const routeParts = location.pathname.split("/").filter(Boolean);
  const routeSection = routeParts[0];
  const workspaceView: WorkspaceView =
    routeSection === "orders"
      ? "orders"
      : routeSection === "pipeline"
        ? "pipeline"
        : "inbox";
  const selectedId =
    workspaceView === "inbox" && routeParts.length > 1
      ? decodeURIComponent(routeParts[1])
      : null;
  const setWorkspaceView = useCallback(
    (view: WorkspaceView) => navigate(view === "inbox" ? "/inbox" : `/${view}`),
    [navigate],
  );
  const setSelectedId = useCallback(
    (id: string | null) => {
      if (id) navigate(`/inbox/${encodeURIComponent(id)}`);
      else navigate("/inbox");
    },
    [navigate],
  );
  const [user, setUser] = useState<StaffUser | null>(null);
  const [ready, setReady] = useState(false);
  const [lostTarget, setLostTarget] = useState<PipelineCard | null>(null);
  const [lostReason, setLostReason] =
    useState<PipelineLostReason>("NO_RESPONSE");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "agent" | "human">("all");
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const inbox = useMobileInbox({
    authenticated: Boolean(user),
    selectedId,
    onError: setError,
  });
  const {
    conversations,
    setConversations,
    messages,
    activities,
    agentState,
    setAgentState,
    loadingMessages,
    loadingOlderMessages,
    historyRef: messageHistoryRef,
    loadConversations,
    loadDetail,
    loadOlderMessages,
    clearDetail,
    stickToBottom,
  } = inbox;
  const [showAdmin, setShowAdmin] = useState(false);
  const [agentTestMode, setAgentTestMode] = useState({
    enabled: false,
    phoneNumber: "",
  });
  const [savingTestMode, setSavingTestMode] = useState(false);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [nameEditorOpen, setNameEditorOpen] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [savingName, setSavingName] = useState(false);
  const openNotifiedConversation = useCallback(
    async (conversationId: string) => {
      setWorkspaceView("inbox");
      try {
        const result = await api.conversations();
        setConversations(result.items);
        if (result.items.some((item) => item.id === conversationId))
          setSelectedId(conversationId);
      } catch {
        setError("No se pudo abrir la conversación desde la notificación");
      }
    },
    [setConversations, setSelectedId, setWorkspaceView],
  );
  const refreshAfterPush = useCallback(() => {
    void loadConversations();
  }, [loadConversations]);
  const push = usePushNotifications({
    authenticated: Boolean(user),
    onConversationNotification: openNotifiedConversation,
    onReceived: refreshAfterPush,
  });
  const navigateToInbox = useCallback(() => navigate("/inbox"), [navigate]);
  const goBack = useCallback(() => navigate(-1), [navigate]);
  const closeImagePreview = useCallback(() => setImagePreviewUrl(null), []);
  const closeNameEditor = useCallback(() => setNameEditorOpen(false), []);
  const closeLostDialog = useCallback(() => setLostTarget(null), []);
  const closeAdmin = useCallback(() => setShowAdmin(false), []);
  const closeMenu = useCallback(() => setMenuOpen(false), []);

  useAndroidBackButton({
    selectedId,
    workspaceView,
    imagePreviewOpen: Boolean(imagePreviewUrl),
    nameEditorOpen,
    lostDialogOpen: Boolean(lostTarget),
    adminOpen: showAdmin,
    menuOpen,
    closeImagePreview,
    closeNameEditor,
    closeLostDialog,
    closeAdmin,
    closeMenu,
    navigateToInbox,
    goBack,
  });

  useEffect(() => {
    if (!imagePreviewUrl) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setImagePreviewUrl(null);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [imagePreviewUrl]);

  const selected = conversations.find((item) => item.id === selectedId) ?? null;
  const visibleConversations = useMemo(
    () =>
      conversations.filter((item) => {
        const label =
          item.displayName || item.peerPhone || item.peerUserId || "Contacto";
        const matchesSearch = `${label} ${messageText(item.latestMessage)}`
          .toLowerCase()
          .includes(search.toLowerCase());
        const matchesFilter =
          filter === "all" ||
          (filter === "agent"
            ? item.agentStatus?.status === "enabled"
            : item.agentStatus?.status !== "enabled");
        return matchesSearch && matchesFilter;
      }),
    [conversations, search, filter],
  );

  const pipeline = usePipeline({
    enabled: workspaceView === "pipeline" && Boolean(user),
    selectedId,
    refreshConversations: loadConversations,
    refreshSelectedConversation: loadDetail,
    onError: setError,
    onNotice: setNotice,
  });
  const orders = useOrders({
    enabled: workspaceView === "orders" && Boolean(user),
    onError: setError,
    onNotice: setNotice,
    onPipelineChanged: pipeline.refresh,
  });

  useEffect(() => {
    void (async () => {
      try {
        const token = await readSession();
        if (token) setUser(await api.me());
      } catch {
        await clearSession();
      }
      setReady(true);
    })();
  }, []);

  useEffect(() => {
    if (!ready) return;
    if (!user && location.pathname !== "/login")
      navigate("/login", { replace: true });
    else if (user && location.pathname === "/login")
      navigate("/inbox", { replace: true });
    else if (location.pathname === "/")
      navigate(user ? "/inbox" : "/login", { replace: true });
    else if (
      !["/login", "/inbox", "/orders", "/pipeline"].includes(
        location.pathname,
      ) &&
      !/^\/inbox\/[^/]+$/.test(location.pathname)
    )
      navigate(user ? "/inbox" : "/login", { replace: true });
  }, [ready, user, location.pathname, navigate]);

  useEffect(() => {
    if (!showAdmin || !user) return;
    void api
      .agentTestMode()
      .then(setAgentTestMode)
      .catch((reason) =>
        setError(
          reason instanceof Error
            ? reason.message
            : "No se pudo cargar el modo de prueba",
        ),
      );
  }, [showAdmin, user]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 2600);
    return () => window.clearTimeout(timer);
  }, [notice]);

  async function sendMessage(event: FormEvent) {
    event.preventDefault();
    const text = draft.trim();
    if (!selectedId || !text || sending) return;
    setSending(true);
    setError("");
    try {
      await api.send(selectedId, text);
      setDraft("");
      await Promise.all([loadDetail(selectedId), loadConversations()]);
      setNotice("Mensaje enviado · tomaste el control de esta conversación");
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "No se pudo enviar el mensaje",
      );
    } finally {
      setSending(false);
    }
  }

  function openPipelineCard(card: PipelineCard) {
    setConversations((current) => [
      card,
      ...current.filter((item) => item.id !== card.id),
    ]);
    setWorkspaceView("inbox");
    setSelectedId(card.id);
    clearDetail();
    stickToBottom.current = true;
  }

  async function toggleAgent() {
    if (!selectedId) return;
    if (agentState?.status === "disabled") {
      setError("Este contacto tiene el agente bloqueado permanentemente.");
      return;
    }
    try {
      const state =
        agentState?.status === "paused"
          ? await api.resumeAgent(selectedId)
          : await api.pauseAgent(selectedId);
      setAgentState(state);
      setNotice(
        state.status === "paused"
          ? "Agente pausado para este chat"
          : "Agente reactivado para este chat",
      );
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "No se pudo cambiar el agente",
      );
    }
  }

  async function toggleContactAgent() {
    if (!selectedId || !agentState) return;
    const disabled = agentState.status !== "disabled";
    try {
      const state = await api.setContactAgentDisabled(selectedId, disabled);
      setAgentState(state);
      await loadConversations();
      setMenuOpen(false);
      setNotice(
        disabled
          ? "Agente desactivado permanentemente para este contacto"
          : "Agente habilitado para este contacto",
      );
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "No se pudo actualizar el agente del contacto",
      );
    }
  }

  async function resetContext() {
    if (!selectedId) return;
    try {
      const state = await api.resetContext(selectedId);
      setAgentState(state);
      setMenuOpen(false);
      setNotice("Contexto del agente reiniciado");
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "No se pudo reiniciar el contexto",
      );
    }
  }

  function openNameEditor() {
    if (!selected) return;
    setNameDraft(selected.customName ?? "");
    setMenuOpen(false);
    setNameEditorOpen(true);
  }

  async function saveContactName(event: FormEvent) {
    event.preventDefault();
    if (!selected || savingName) return;
    setSavingName(true);
    setError("");
    try {
      const names = await api.setContactName(
        selected.id,
        nameDraft.trim() || null,
      );
      setConversations((current) =>
        current.map((conversation) =>
          conversation.id === selected.id
            ? { ...conversation, ...names }
            : conversation,
        ),
      );
      setNameEditorOpen(false);
      setNotice(
        names.customName
          ? "Nombre del contacto actualizado"
          : "Se restauró el nombre de WhatsApp",
      );
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "No se pudo guardar el nombre",
      );
    } finally {
      setSavingName(false);
    }
  }

  async function logout() {
    await push.unregisterCurrentDevice();
    try {
      await api.logout();
    } catch {
      /* The server session may already have expired. */
    }
    await clearSession();
    setUser(null);
    setConversations([]);
    setSelectedId(null);
  }

  async function saveTestMode(event: FormEvent) {
    event.preventDefault();
    if (savingTestMode) return;
    setSavingTestMode(true);
    try {
      setAgentTestMode(await api.saveAgentTestMode(agentTestMode));
      setNotice(
        agentTestMode.enabled
          ? "Modo de prueba activado para el número configurado"
          : "Modo de prueba desactivado",
      );
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "No se pudo guardar el modo de prueba",
      );
    } finally {
      setSavingTestMode(false);
    }
  }

  if (!ready)
    return (
      <div className="boot-screen">
        <div className="brand-mark">
          <span>dt</span>
          <i />
        </div>
        <span>Preparando tu bandeja</span>
      </div>
    );
  if (!user)
    return (
      <Suspense fallback={<div className="boot-screen">Cargando acceso…</div>}>
        <LoginPage
          onLogin={(nextUser) => {
            setUser(nextUser);
            navigate("/inbox", { replace: true });
          }}
        />
      </Suspense>
    );

  return (
    <>
      <main
        className={`app-shell ${selectedId && workspaceView === "inbox" ? "chat-open" : ""} ${workspaceView === "orders" ? "orders-open" : ""} ${workspaceView === "pipeline" ? "pipeline-open" : ""}`}
      >
        <ConversationSidebar
          user={user}
          conversations={conversations}
          items={visibleConversations}
          selectedId={selectedId}
          workspaceView={workspaceView}
          search={search}
          filter={filter}
          onSearch={setSearch}
          onFilter={setFilter}
          onNavigate={setWorkspaceView}
          onSelect={(id) => {
            setSelectedId(id);
            clearDetail();
            stickToBottom.current = true;
            setError("");
          }}
          onRefresh={() => void loadConversations()}
          onAdmin={() => setShowAdmin((value) => !value)}
          onLogout={() => void logout()}
        />

        <section className="chat-panel">
          {workspaceView === "pipeline" ? (
            <Suspense
              fallback={<div className="orders-empty">Cargando pipeline…</div>}
            >
              <PipelinePage
                items={pipeline.items}
                loading={pipeline.loading}
                hasMore={pipeline.hasMore}
                onOpen={openPipelineCard}
                onMove={(id, stage, reason) =>
                  void pipeline.move(id, stage, reason ?? null)
                }
                onLose={setLostTarget}
                onDelete={(card) => void pipeline.remove(card)}
              />
            </Suspense>
          ) : workspaceView === "orders" ? (
            <Suspense
              fallback={<div className="orders-empty">Cargando pedidos…</div>}
            >
              <OrdersPage
                view={orders.view}
                orders={orders.orders}
                loading={orders.loading}
                registeringOrderId={orders.registeringId}
                onViewChange={orders.setView}
                onRegister={(order) => void orders.register(order)}
              />
            </Suspense>
          ) : !selected ? (
            <InboxWelcome
              conversationCount={conversations.length}
              unreadCount={conversations.filter((item) => item.unread).length}
            />
          ) : (
            <ConversationChatPanel
              conversation={selected}
              agentState={agentState}
              messages={messages}
              activities={activities}
              historyRef={messageHistoryRef}
              loadingMessages={loadingMessages}
              loadingOlderMessages={loadingOlderMessages}
              menuOpen={menuOpen}
              draft={draft}
              sending={sending}
              onBack={() => setSelectedId(null)}
              onLoadOlderMessages={() => void loadOlderMessages()}
              onToggleAgent={() => void toggleAgent()}
              onToggleContactAgent={() => void toggleContactAgent()}
              onOpenNameEditor={openNameEditor}
              onResetContext={() => void resetContext()}
              onOpenSettings={() => {
                setMenuOpen(false);
                setShowAdmin(true);
              }}
              onMenuOpenChange={setMenuOpen}
              onImagePreview={setImagePreviewUrl}
              onDraftChange={setDraft}
              onSendMessage={(event) => void sendMessage(event)}
            />
          )}
        </section>

        {showAdmin && (
          <AdminDrawer
            user={user}
            pushState={push.state}
            testMode={agentTestMode}
            savingTestMode={savingTestMode}
            onTestModeChange={setAgentTestMode}
            onSaveTestMode={(event) => void saveTestMode(event)}
            onEnablePush={() => void push.enable()}
            onLogout={() => void logout()}
            onClose={() => setShowAdmin(false)}
          />
        )}

        {nameEditorOpen && selected && (
          <ContactNameDialog
            conversation={selected}
            value={nameDraft}
            saving={savingName}
            onChange={setNameDraft}
            onSave={(event) => void saveContactName(event)}
            onClose={() => setNameEditorOpen(false)}
          />
        )}

        {imagePreviewUrl && (
          <ImagePreviewDialog
            imageUrl={imagePreviewUrl}
            onClose={() => setImagePreviewUrl(null)}
          />
        )}

        {(error || notice) && (
          <div className={`toast ${error ? "toast-error" : ""}`} role="status">
            <span>{error || notice}</span>
            <button
              onClick={() => {
                setError("");
                setNotice("");
              }}
              aria-label="Cerrar"
            >
              <X size={16} />
            </button>
          </div>
        )}
        {lostTarget && (
          <PipelineLostDialog
            reason={lostReason}
            onReasonChange={setLostReason}
            onClose={() => setLostTarget(null)}
            onConfirm={() => {
              void pipeline.move(lostTarget.id, "LOST", lostReason);
              setLostTarget(null);
            }}
          />
        )}
        <MobileNavigation
          view={workspaceView}
          email={user.email}
          onNavigate={(view) => {
            setSelectedId(null);
            setWorkspaceView(view);
          }}
          onOpenSettings={() => setShowAdmin(true)}
        />
      </main>
      <Outlet />
    </>
  );
}
