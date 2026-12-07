import {
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { X } from 'lucide-react'
import {
  api,
  clearSession,
  readSession,
  type AdminAssistantMessage,
  type AgentMenuProduct,
  type AgentCustomTool,
  type Conversation,
  type PipelineCard,
  type PipelineLostReason,
} from './lib/api'
import { InboxPage } from './components/InboxPage'
import { SettingsPage } from './pages/SettingsPage'
import { MenuPage } from './pages/MenuPage'
import { AgentConfigurationPage } from './pages/AgentConfigurationPage'
import type { PipelineBoard as PipelineBoardType } from './pages/PipelinePage'
import type { AdminUser } from './pages/LoginPage'
import {
  DashboardNavigation,
  type DashboardSection,
} from './components/DashboardNavigation'
import { agentTestStorageKey, messageText } from './lib/presentation'
import { useOrders } from './hooks/useOrders'
import { usePipeline } from './hooks/usePipeline'
import { useAgentConfiguration } from './hooks/useAgentConfiguration'
import { useAdminAssistant } from './hooks/useAdminAssistant'
import { useAgentTrace } from './hooks/useAgentTrace'
import { useInboxData } from './hooks/useInboxData'
import { AdminAssistantWidget } from './components/AdminAssistantWidget'
import { AgentTestDialog } from './components/dialogs/AgentTestDialog'
import { AgentTraceDialog } from './components/dialogs/AgentTraceDialog'
import { ProposalReviewDialog } from './components/dialogs/ProposalReviewDialog'
import { ContactEditDialog } from './components/dialogs/ContactEditDialog'
import { PipelineLostDialog } from './components/dialogs/PipelineLostDialog'
import { ImagePreviewDialog } from './components/dialogs/ImagePreviewDialog'

const DashboardPage = lazy(async () => await import('./pages/DashboardPage'))
const LoginPage = lazy(
  async () =>
    await import('./pages/LoginPage').then((module) => ({
      default: module.LoginPage,
    })),
)
const ContactsPage = lazy(
  async () =>
    await import('./pages/ContactsPage').then((module) => ({
      default: module.ContactsPage,
    })),
)
const OrdersPage = lazy(
  async () =>
    await import('./pages/OrdersPage').then((module) => ({
      default: module.OrdersPage,
    })),
)
const PipelineBoard = lazy(
  async () =>
    await import('./pages/PipelinePage').then((module) => ({
      default: module.PipelineBoard,
    })),
) as typeof PipelineBoardType

const CampaignsPage = lazy(
  async () =>
    await import('./pages/CampaignsPage').then((module) => ({
      default: module.CampaignsPage,
    })),
)

type Page = DashboardSection

export function DashboardShell() {
  const [user, setUser] = useState<AdminUser | null>(null)
  const [ready, setReady] = useState(false)
  const route = useParams<{ section: string; conversationId?: string }>()
  const location = useLocation()
  const navigate = useNavigate()
  const pages: Page[] = [
    'dashboard',
    'inbox',
    'contacts',
    'orders',
    'pipeline',
    'campaigns',
    'menu',
    'agent',
    'settings',
  ]
  const page: Page = pages.includes(route.section as Page)
    ? (route.section as Page)
    : 'dashboard'
  function setPage(nextPage: Page) {
    navigate(`/${nextPage}`)
  }
  const [selectedId, setSelectedIdState] = useState<string | null>(
    route.conversationId ?? null,
  )
  function setSelectedId(id: string | null) {
    setSelectedIdState(id)
    if (id) navigate(`/inbox/${encodeURIComponent(id)}`)
    else if (page === 'inbox' && route.conversationId) navigate('/inbox')
  }
  const [lostTarget, setLostTarget] = useState<PipelineCard | null>(null)
  const [lostReason, setLostReason] =
    useState<PipelineLostReason>('NO_RESPONSE')
  const [agentTraceOpen, setAgentTraceOpen] = useState(false)
  const agentTrace = useAgentTrace(selectedId, agentTraceOpen)
  const {
    events: agentTraceEvents,
    cursor: agentTraceCursor,
    loading: agentTraceLoading,
    error: agentTraceError,
    errorsOnly: agentTraceErrorsOnly,
    setErrorsOnly: setAgentTraceErrorsOnly,
    refresh: refreshAgentTrace,
    loadOlder: loadOlderAgentTrace,
  } = agentTrace
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<'all' | 'unread' | 'agent' | 'team'>(
    'all',
  )
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const inbox = useInboxData({
    enabled: Boolean(user),
    selectedId,
    onError: setError,
  })
  const {
    conversations,
    setConversations,
    messages,
    activities: conversationActivities,
    agentState,
    setAgentState,
    loadingMessages,
    loadingOlderMessages,
    historyRef,
    refreshConversations,
    refreshMessages,
    loadOlderMessages,
    resetForConversation,
  } = inbox
  const adminAssistant = useAdminAssistant({
    userId: user?.id ?? null,
    onError: setError,
  })
  const {
    messages: adminMessages,
    draft: adminMessageDraft,
    setDraft: setAdminMessageDraft,
    busy: adminAssistantBusy,
    proposal: adminProposal,
    setProposal: setAdminProposal,
    conversationId: adminConversationContextId,
    setConversationId: setAdminConversationContextId,
    send: sendAdminAssistantMessage,
  } = adminAssistant
  const startNewAdminChat = () => adminAssistant.startNewChat(user?.id ?? null)
  const agentConfiguration = useAgentConfiguration({
    enabled: Boolean(
      user != null && ['agent', 'menu', 'settings'].includes(page),
    ),
    onError: setError,
    onNotice: setNotice,
  })
  const {
    configuration,
    draft: configurationDraft,
    setDraft: setConfigurationDraft,
    history,
    loading: loadingConfiguration,
    saving: savingConfiguration,
    restoringVersion,
    dirty: configurationDirty,
    load: loadConfiguration,
    publish: publishConfiguration,
    restore: restoreConfiguration,
  } = agentConfiguration
  const [contactEdit, setContactEdit] = useState<Conversation | null>(null)
  const [contactName, setContactName] = useState('')
  const [savingContact, setSavingContact] = useState(false)
  const [menuProductEditor, setMenuProductEditor] =
    useState<AgentMenuProduct | null>(null)
  const [customToolEditor, setCustomToolEditor] =
    useState<AgentCustomTool | null>(null)
  const [menuCategoryFilter, setMenuCategoryFilter] = useState('all')
  const [newMenuCategoryName, setNewMenuCategoryName] = useState('')
  const [openAiKey, setOpenAiKey] = useState('')
  const [openAiKeyConfigured, setOpenAiKeyConfigured] = useState(false)
  const [openAiKeySavedInDashboard, setOpenAiKeySavedInDashboard] =
    useState(false)
  const [savingOpenAiKey, setSavingOpenAiKey] = useState(false)
  const [agentTestMode, setAgentTestMode] = useState({
    enabled: false,
    phoneNumber: '',
  })
  const [savingAgentTestMode, setSavingAgentTestMode] = useState(false)
  const [agentTestOpen, setAgentTestOpen] = useState(false)
  const [agentTestMessages, setAgentTestMessages] = useState<
    AdminAssistantMessage[]
  >([])
  const [agentTestDraft, setAgentTestDraft] = useState('')
  const [agentTestBusy, setAgentTestBusy] = useState(false)
  const [agentTestError, setAgentTestError] = useState('')
  const [adminChatOpen, setAdminChatOpen] = useState(false)
  const [proposalReviewOpen, setProposalReviewOpen] = useState(false)
  const [mobileChatOpen, setMobileChatOpen] = useState(false)
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null)
  const agentTestMessagesRef = useRef<HTMLDivElement>(null)
  const skipAgentTestPersist = useRef(false)

  useEffect(() => {
    if (!pages.includes(route.section as Page)) {
      navigate('/dashboard', { replace: true })
      return
    }
    const routedConversationId =
      page === 'inbox' ? (route.conversationId ?? null) : null
    setSelectedIdState(routedConversationId)
    setMobileChatOpen(Boolean(routedConversationId))
  }, [location.pathname])

  useEffect(() => {
    if (!imagePreviewUrl) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setImagePreviewUrl(null)
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [imagePreviewUrl])

  useEffect(() => {
    if (agentTestOpen && agentTestMessagesRef.current != null) {
      agentTestMessagesRef.current.scrollTop =
        agentTestMessagesRef.current.scrollHeight
    }
  }, [agentTestMessages, agentTestBusy, agentTestOpen])

  useEffect(() => {
    if (user == null) return
    let restored: AdminAssistantMessage[] = []
    try {
      const saved = window.sessionStorage.getItem(agentTestStorageKey(user.id))
      const value: unknown = saved ? JSON.parse(saved) : []
      if (Array.isArray(value)) {
        restored = value
          .filter(
            (item): item is AdminAssistantMessage =>
              typeof item === 'object' &&
              item !== null &&
              ((item as AdminAssistantMessage).role === 'user' ||
                (item as AdminAssistantMessage).role === 'assistant') &&
              typeof (item as AdminAssistantMessage).content === 'string' &&
              (item as AdminAssistantMessage).content.length <= 3000,
          )
          .slice(-20)
      }
    } catch {
      /* Ignore an invalid local test transcript. */
    }
    skipAgentTestPersist.current = true
    setAgentTestMessages(restored)
  }, [user?.id])

  useEffect(() => {
    if (user == null) return
    if (skipAgentTestPersist.current) {
      skipAgentTestPersist.current = false
      return
    }
    window.sessionStorage.setItem(
      agentTestStorageKey(user.id),
      JSON.stringify(agentTestMessages),
    )
  }, [agentTestMessages, user?.id])

  const selected =
    conversations.find((conversation) => conversation.id === selectedId) ?? null
  const unreadCount = conversations.filter(
    (conversation) => conversation.unread,
  ).length
  const filteredConversations = useMemo(
    () =>
      conversations.filter((conversation) => {
        const query = search.trim().toLocaleLowerCase()
        const matchesQuery =
          !query ||
          `${conversation.displayName} ${conversation.peerPhone ?? ''} ${conversation.peerUserId ?? ''} ${messageText(conversation.latestMessage)}`
            .toLocaleLowerCase()
            .includes(query)
        const matchesFilter =
          filter === 'all' ||
          (filter === 'unread'
            ? conversation.unread
            : filter === 'agent'
              ? conversation.agentStatus?.status === 'enabled'
              : conversation.agentStatus?.status !== 'enabled')
        return matchesQuery && matchesFilter
      }),
    [conversations, filter, search],
  )

  const pipeline = usePipeline({
    selectedId,
    refreshConversations,
    refreshSelectedConversation: refreshMessages,
    onError: setError,
    onNotice: setNotice,
  })

  useEffect(() => {
    void (async () => {
      try {
        if (readSession()) setUser(await api.me())
      } catch {
        clearSession()
      }
      setReady(true)
    })()
  }, [])

  useEffect(() => {
    if (!notice && !error) return
    const timeout = window.setTimeout(() => {
      setNotice('')
      setError('')
    }, 3200)
    return () => window.clearTimeout(timeout)
  }, [notice, error])

  const orders = useOrders({
    enabled: page === 'orders' && Boolean(user),
    onError: setError,
    onNotice: setNotice,
    onPipelineChanged: pipeline.refresh,
  })

  useEffect(() => {
    if (page === 'pipeline' && user != null) void pipeline.refresh()
  }, [page, user, pipeline.refresh])

  useEffect(() => {
    if (user == null || page !== 'settings') return
    void api
      .agentTestMode()
      .then(setAgentTestMode)
      .catch((reason) =>
        setError(
          reason instanceof Error
            ? reason.message
            : 'No se pudo cargar el modo de prueba',
        ),
      )
  }, [page, user])
  useEffect(() => {
    if (user == null) return
    void api
      .openAiKeyStatus()
      .then((status) => {
        setOpenAiKeyConfigured(status.configured)
        setOpenAiKeySavedInDashboard(status.savedInDashboard)
      })
      .catch((reason) =>
        setError(
          reason instanceof Error
            ? reason.message
            : 'No se pudo consultar la API key',
        ),
      )
  }, [user])

  function openConversation(conversation: Conversation) {
    setPage('inbox')
    setSelectedId(conversation.id)
    setMobileChatOpen(true)
    resetForConversation()
    setImagePreviewUrl(null)
    setError('')
  }

  async function sendMessage(event: FormEvent) {
    event.preventDefault()
    const text = draft.trim()
    if (!selectedId || !text || sending) return
    setSending(true)
    try {
      await api.send(selectedId, text)
      setDraft('')
      await Promise.all([refreshMessages(selectedId), refreshConversations()])
      setNotice('Mensaje enviado · el equipo tomó el control de este chat')
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : 'No se pudo enviar el mensaje',
      )
    } finally {
      setSending(false)
    }
  }

  async function toggleAgent() {
    if (!selectedId) return
    if (agentState?.status === 'disabled') {
      setError('Quita primero el bloqueo permanente desde Contactos.')
      return
    }
    try {
      const state =
        agentState?.status === 'paused'
          ? await api.resumeAgent(selectedId)
          : await api.pauseAgent(selectedId)
      setAgentState(state)
      await refreshConversations()
      setNotice(
        state.status === 'paused'
          ? 'Agente pausado en esta conversación'
          : 'Agente reactivado en esta conversación',
      )
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : 'No se pudo cambiar el agente',
      )
    }
  }

  async function toggleContactAgent(conversation: Conversation) {
    const disabled = conversation.agentStatus?.status !== 'disabled'
    try {
      const state = await api.setContactAgentDisabled(conversation.id, disabled)
      setConversations((current) =>
        current.map((item) =>
          item.id === conversation.id ? { ...item, agentStatus: state } : item,
        ),
      )
      if (selectedId === conversation.id) setAgentState(state)
      setNotice(
        disabled
          ? 'Agente desactivado permanentemente para este contacto'
          : 'Agente habilitado para este contacto',
      )
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : 'No se pudo actualizar el agente del contacto',
      )
    }
  }

  async function resetContext() {
    if (!selectedId) return
    try {
      setAgentState(await api.resetContext(selectedId))
      setNotice('Contexto del agente reiniciado')
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : 'No se pudo reiniciar el contexto',
      )
    }
  }

  function beginContactEdit(conversation: Conversation) {
    setContactEdit(conversation)
    setContactName(conversation.customName ?? '')
  }

  async function saveContact(event: FormEvent) {
    event.preventDefault()
    if (contactEdit == null || savingContact) return
    setSavingContact(true)
    try {
      const result = await api.setContactName(
        contactEdit.id,
        contactName.trim() || null,
      )
      setConversations((current) =>
        current.map((conversation) =>
          conversation.id === contactEdit.id
            ? { ...conversation, ...result }
            : conversation,
        ),
      )
      setContactEdit(null)
      setNotice(
        result.customName
          ? 'Nombre de contacto actualizado'
          : 'Se restauró el nombre de WhatsApp',
      )
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : 'No se pudo guardar el contacto',
      )
    } finally {
      setSavingContact(false)
    }
  }

  async function sendAgentTestMessage(event: FormEvent) {
    event.preventDefault()
    if (configurationDraft == null || agentTestBusy || !agentTestDraft.trim())
      return
    const messages = [
      ...agentTestMessages,
      { role: 'user' as const, content: agentTestDraft.trim() },
    ].slice(-20)
    setAgentTestMessages(messages)
    setAgentTestDraft('')
    setAgentTestError('')
    setAgentTestBusy(true)
    try {
      const result = await api.agentTestChat(
        {
          model: configurationDraft.model.trim(),
          instructions: configurationDraft.instructions,
          operationalRules: configurationDraft.operationalRules,
          knowledge: configurationDraft.knowledge,
          menuImageUrl: configurationDraft.menuImageUrl,
          menuItems: configurationDraft.menuItems,
          menuCategories: configurationDraft.menuCategories,
          tools: configurationDraft.tools,
          customTools: configurationDraft.customTools,
        },
        messages,
      )
      setAgentTestMessages((current) =>
        [
          ...current,
          { role: 'assistant' as const, content: result.reply },
        ].slice(-20),
      )
    } catch (reason) {
      setAgentTestError(
        reason instanceof Error
          ? reason.message
          : 'No se pudo probar el agente.',
      )
    } finally {
      setAgentTestBusy(false)
    }
  }

  async function saveOpenAiKey(event: FormEvent) {
    event.preventDefault()
    if (!openAiKey.trim() || savingOpenAiKey) return
    setSavingOpenAiKey(true)
    try {
      const status = await api.saveOpenAiKey(openAiKey.trim())
      setOpenAiKey('')
      setOpenAiKeyConfigured(status.configured)
      setOpenAiKeySavedInDashboard(status.savedInDashboard)
      setNotice(
        'API key guardada de forma cifrada. El worker la usará sin reiniciarse.',
      )
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : 'No se pudo guardar la API key',
      )
    } finally {
      setSavingOpenAiKey(false)
    }
  }

  async function clearOpenAiKey() {
    if (!openAiKeySavedInDashboard) return
    setSavingOpenAiKey(true)
    try {
      const status = await api.clearOpenAiKey()
      setOpenAiKeyConfigured(status.configured)
      setOpenAiKeySavedInDashboard(status.savedInDashboard)
      setNotice(
        status.configured
          ? 'Se quitó la clave guardada; sigue activa la clave del servidor.'
          : 'Se quitó la API key.',
      )
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : 'No se pudo quitar la API key',
      )
    } finally {
      setSavingOpenAiKey(false)
    }
  }

  async function saveAgentTestMode(event: FormEvent) {
    event.preventDefault()
    if (savingAgentTestMode) return
    setSavingAgentTestMode(true)
    try {
      const saved = await api.saveAgentTestMode(agentTestMode)
      setAgentTestMode(saved)
      setNotice(
        saved.enabled
          ? 'Modo de prueba activado para el número configurado.'
          : 'Modo de prueba desactivado. El agente puede atender todos los números.',
      )
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : 'No se pudo guardar el modo de prueba',
      )
    } finally {
      setSavingAgentTestMode(false)
    }
  }

  async function applyAdminProposal() {
    if (adminProposal == null || savingConfiguration) return
    const saved = await publishConfiguration(undefined, adminProposal)
    if (!saved) return
    setAdminProposal(null)
    setProposalReviewOpen(false)
  }

  function saveMenuProduct(
    productDraft: AgentMenuProduct,
    originalCode: string,
  ) {
    if (
      configurationDraft == null ||
      !productDraft.name.trim() ||
      !productDraft.category ||
      !Number.isSafeInteger(productDraft.price) ||
      productDraft.price < 0 ||
      productDraft.price > 1_000_000
    ) {
      setError('Revisa el nombre, categoría y precio del producto.')
      return
    }
    let code = productDraft.code.trim()
    if (!code && !originalCode) {
      const base =
        productDraft.name
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '_')
          .replace(/^_|_$/g, '')
          .slice(0, 48) || 'producto'
      code = `custom_${base}`
      let suffix = 2
      while (
        configurationDraft.menuItems.some((product) => product.code === code)
      ) {
        code = `custom_${base}_${suffix++}`
      }
    }
    if (!/^[a-z0-9_]{2,64}$/.test(code)) {
      setError(
        'El código debe tener entre 2 y 64 caracteres: minúsculas, números y guion bajo.',
      )
      return
    }
    if (
      configurationDraft.menuItems.some(
        (product) => product.code === code && product.code !== originalCode,
      )
    ) {
      setError('Ya existe otro producto con ese código.')
      return
    }
    const product = { ...productDraft, code, name: productDraft.name.trim() }
    if (
      originalCode &&
      !configurationDraft.menuItems.some((item) => item.code === originalCode)
    ) {
      setError(
        'El producto cambió en otra sesión. Recarga el catálogo antes de guardar.',
      )
      return
    }
    if (!originalCode && configurationDraft.menuItems.length >= 200) {
      setError('El menú alcanzó el límite de 200 productos.')
      return
    }
    setConfigurationDraft({
      ...configurationDraft,
      menuItems: originalCode
        ? configurationDraft.menuItems.map((item) =>
            item.code === originalCode ? product : item,
          )
        : [...configurationDraft.menuItems, product],
    })
    setMenuProductEditor(null)
    setNotice('Producto actualizado. Publica los cambios para aplicarlos.')
  }

  function removeMenuProduct(code: string) {
    if (configurationDraft == null) return
    const menuItems = configurationDraft.menuItems.filter(
      (item) => item.code !== code,
    )
    if (menuItems.length === 0) {
      setError(
        'Debe quedar al menos un producto en el catálogo. Puedes desactivarlo en lugar de eliminarlo.',
      )
      return
    }
    setConfigurationDraft({ ...configurationDraft, menuItems })
    setMenuProductEditor(null)
    setNotice(
      'Producto eliminado del borrador. Publica los cambios para aplicarlos.',
    )
  }

  function addMenuCategory(event: FormEvent) {
    event.preventDefault()
    if (configurationDraft == null || !newMenuCategoryName.trim()) return
    const name = newMenuCategoryName.trim()
    if (
      configurationDraft.menuCategories.some(
        (category) => category.toLocaleLowerCase() === name.toLocaleLowerCase(),
      )
    ) {
      setError('Ya existe una categoría con ese nombre.')
      return
    }
    if (configurationDraft.menuCategories.length >= 50) {
      setError('El máximo es de 50 categorías.')
      return
    }
    setConfigurationDraft({
      ...configurationDraft,
      menuCategories: [...configurationDraft.menuCategories, name],
    })
    setNewMenuCategoryName('')
    setNotice('Categoría agregada. Publica los cambios para aplicarla.')
  }

  function renameMenuCategory(currentName: string, nextName: string) {
    if (configurationDraft == null || !nextName.trim()) return false
    const name = nextName.trim()
    if (
      configurationDraft.menuCategories.some(
        (category) =>
          category !== currentName &&
          category.toLocaleLowerCase() === name.toLocaleLowerCase(),
      )
    ) {
      setError('Ya existe una categoría con ese nombre.')
      return false
    }
    setConfigurationDraft({
      ...configurationDraft,
      menuCategories: configurationDraft.menuCategories.map((category) =>
        category === currentName ? name : category,
      ),
      menuItems: configurationDraft.menuItems.map((product) =>
        product.category === currentName
          ? { ...product, category: name }
          : product,
      ),
    })
    if (menuCategoryFilter === currentName) setMenuCategoryFilter(name)
    return true
  }

  function deleteMenuCategory(category: string) {
    if (configurationDraft == null) return
    if (
      configurationDraft.menuItems.some(
        (product) => product.category === category,
      )
    ) {
      setError(
        'Primero asigna los productos de esta categoría a otra categoría.',
      )
      return
    }
    if (configurationDraft.menuCategories.length <= 1) {
      setError('Debe quedar al menos una categoría.')
      return
    }
    setConfigurationDraft({
      ...configurationDraft,
      menuCategories: configurationDraft.menuCategories.filter(
        (item) => item !== category,
      ),
    })
    if (menuCategoryFilter === category) setMenuCategoryFilter('all')
  }

  function createNewMenuProduct() {
    if (configurationDraft == null) return
    setMenuProductEditor({
      code: '',
      category: configurationDraft.menuCategories[0] ?? '',
      name: '',
      price: 0,
      kind: 'regular',
      enabled: true,
      chocolateBreadAllowed: false,
      mediaUrls: [],
      metaProductRetailerId: null,
    })
  }

  function createNewCustomTool() {
    if (
      configurationDraft == null ||
      configurationDraft.customTools.length >= 25
    ) {
      return
    }
    setCustomToolEditor({
      id: '',
      name: '',
      description: '',
      enabled: true,
      parameters: [],
      action: { type: 'send_message', textTemplate: '' },
    })
  }

  function saveCustomTool(toolDraft: AgentCustomTool) {
    if (
      configurationDraft == null ||
      !toolDraft.name.trim() ||
      toolDraft.description.trim().length < 8
    ) {
      setError('Completa el nombre y una descripción clara para la IA.')
      return
    }
    const id =
      toolDraft.id ||
      `tool_${crypto.randomUUID().replaceAll('-', '').slice(0, 24)}`
    const tool = {
      ...toolDraft,
      id,
      name: toolDraft.name.trim(),
      description: toolDraft.description.trim(),
    }
    const duplicate = configurationDraft.customTools.some(
      (item) => item.name === tool.name && item.id !== id,
    )
    if (duplicate) {
      setError('Ya existe una herramienta con ese nombre.')
      return
    }
    const customTools = configurationDraft.customTools.some(
      (item) => item.id === id,
    )
      ? configurationDraft.customTools.map((item) =>
          item.id === id ? tool : item,
        )
      : [...configurationDraft.customTools, tool]
    setConfigurationDraft({ ...configurationDraft, customTools })
    setCustomToolEditor(null)
    setNotice(
      'Herramienta guardada en el borrador. Publícala para que el agente pueda usarla.',
    )
  }

  function removeCustomTool(id: string) {
    if (configurationDraft == null) return
    setConfigurationDraft({
      ...configurationDraft,
      customTools: configurationDraft.customTools.filter(
        (tool) => tool.id !== id,
      ),
    })
    setCustomToolEditor(null)
    setNotice(
      'Herramienta eliminada del borrador. Publica los cambios para aplicarlos.',
    )
  }

  async function logout() {
    try {
      await api.logout()
    } catch {
      /* The session can already have expired. */
    }
    clearSession()
    setUser(null)
    setSelectedId(null)
    setConversations([])
  }

  if (!ready) {
    return (
      <div className="loading-screen">
        <div className="brand-symbol">
          dt
          <span />
        </div>
        <span>Cargando CRM…</span>
      </div>
    )
  }
  if (user == null) {
    return (
      <LoginPage
        onLogin={(next) => {
          setUser(next)
          navigate('/dashboard', { replace: true })
        }}
      />
    )
  }

  return (
    <main
      className={`dashboard ${page === 'inbox' && mobileChatOpen ? 'mobile-chat-open' : ''}`}
    >
      <DashboardNavigation
        page={page}
        userEmail={user.email}
        unreadCount={unreadCount}
        contactCount={conversations.length}
        onNavigate={(target) => {
          setPage(target)
          setMobileChatOpen(false)
          if (target === 'contacts') setFilter('all')
        }}
        onLogout={() => void logout()}
      />

      {page === 'dashboard' && (
        <Suspense
          fallback={<div className="page-loading">Cargando inicio…</div>}
        >
          <DashboardPage />
        </Suspense>
      )}

      {page === 'inbox' && (
        <InboxPage
          conversations={conversations}
          filteredConversations={filteredConversations}
          selected={selected}
          selectedId={selectedId}
          unreadCount={unreadCount}
          search={search}
          filter={filter}
          messages={messages}
          activities={conversationActivities}
          agentState={agentState}
          historyRef={historyRef}
          loadingMessages={loadingMessages}
          loadingOlderMessages={loadingOlderMessages}
          draft={draft}
          sending={sending}
          onSearch={setSearch}
          onFilter={setFilter}
          onRefresh={() => void refreshConversations()}
          onOpenConversation={openConversation}
          onBack={() => setMobileChatOpen(false)}
          onOpenAgentTrace={() => setAgentTraceOpen(true)}
          onLoadOlderMessages={() => void loadOlderMessages()}
          onSendMessage={(event) => void sendMessage(event)}
          onDraftChange={setDraft}
          onImagePreview={setImagePreviewUrl}
          onToggleAgent={() => void toggleAgent()}
          onResetContext={() => void resetContext()}
          onEditContact={beginContactEdit}
        />
      )}

      {page === 'contacts' && (
        <ContactsPage
          conversations={conversations}
          items={filteredConversations}
          search={search}
          onSearch={setSearch}
          onEdit={beginContactEdit}
          onToggleAgent={(conversation) =>
            void toggleContactAgent(conversation)
          }
        />
      )}

      {page === 'pipeline' && (
        <PipelineBoard
          items={pipeline.items}
          loading={pipeline.loading}
          hasMore={pipeline.hasMore}
          onOpen={openConversation}
          onMove={(id, stage) => void pipeline.move(id, stage)}
          onLose={setLostTarget}
          onDelete={(item) => void pipeline.remove(item)}
        />
      )}

      {page === 'campaigns' && (
        <Suspense
          fallback={<div className="page-loading">Cargando campañas…</div>}
        >
          <CampaignsPage />
        </Suspense>
      )}

      {page === 'orders' && (
        <OrdersPage
          view={orders.view}
          orders={orders.orders}
          loading={orders.loading}
          registeringId={orders.registeringId}
          onChangeView={orders.setView}
          onRegister={(order) => void orders.registerOrder(order)}
        />
      )}

      {page === 'menu' && (
        <MenuPage
          configuration={configuration}
          configurationDraft={configurationDraft}
          setConfigurationDraft={setConfigurationDraft}
          loading={loadingConfiguration}
          saving={savingConfiguration}
          dirty={configurationDirty}
          categoryFilter={menuCategoryFilter}
          onCategoryFilterChange={setMenuCategoryFilter}
          newCategoryName={newMenuCategoryName}
          onNewCategoryNameChange={setNewMenuCategoryName}
          productEditor={menuProductEditor}
          onProductEditorChange={setMenuProductEditor}
          onAddCategory={addMenuCategory}
          onRenameCategory={renameMenuCategory}
          onDeleteCategory={deleteMenuCategory}
          onCreateProduct={createNewMenuProduct}
          onSaveProduct={saveMenuProduct}
          onDeleteProduct={removeMenuProduct}
          onPublish={() => void publishConfiguration()}
          onUpload={async (file) => (await api.uploadProductMedia(file)).url}
        />
      )}

      {page === 'settings' && (
        <SettingsPage
          configuration={configuration}
          loading={loadingConfiguration || configurationDraft == null}
          testMode={agentTestMode}
          savingTestMode={savingAgentTestMode}
          onTestModeChange={setAgentTestMode}
          onSaveTestMode={(event) => void saveAgentTestMode(event)}
          openAiKey={openAiKey}
          openAiKeyConfigured={openAiKeyConfigured}
          openAiKeySavedInDashboard={openAiKeySavedInDashboard}
          savingOpenAiKey={savingOpenAiKey}
          onOpenAiKeyChange={setOpenAiKey}
          onSaveOpenAiKey={(event) => void saveOpenAiKey(event)}
          onClearOpenAiKey={() => void clearOpenAiKey()}
        />
      )}

      {page === 'agent' && (
        <AgentConfigurationPage
          configuration={configuration}
          configurationDraft={configurationDraft}
          setConfigurationDraft={setConfigurationDraft}
          history={history}
          loadingConfiguration={loadingConfiguration}
          savingConfiguration={savingConfiguration}
          restoringVersion={restoringVersion}
          configurationDirty={configurationDirty}
          openAiKeyConfigured={openAiKeyConfigured}
          customToolEditor={customToolEditor}
          onTestAgent={() => {
            setAgentTestError('')
            setAgentTestOpen(true)
          }}
          onPublish={publishConfiguration}
          onCreateCustomTool={createNewCustomTool}
          onEditCustomTool={setCustomToolEditor}
          onSaveCustomTool={saveCustomTool}
          onDeleteCustomTool={removeCustomTool}
          onCloseCustomTool={() => setCustomToolEditor(null)}
          onRestore={(revision) => void restoreConfiguration(revision)}
        />
      )}

      <AdminAssistantWidget
        open={adminChatOpen}
        messages={adminMessages}
        draft={adminMessageDraft}
        busy={adminAssistantBusy}
        proposal={adminProposal}
        conversationContextId={adminConversationContextId}
        conversations={conversations}
        configuration={configuration}
        apiKeyConfigured={openAiKeyConfigured}
        onToggle={() => {
          const opening = !adminChatOpen
          setAdminChatOpen(opening)
          if (opening && configuration == null) void loadConfiguration()
        }}
        onNewChat={startNewAdminChat}
        onClose={() => setAdminChatOpen(false)}
        onConversationContextChange={setAdminConversationContextId}
        onDraftChange={setAdminMessageDraft}
        onSend={(event) => void sendAdminAssistantMessage(event)}
        onDiscardProposal={() => setAdminProposal(null)}
        onReviewProposal={() => setProposalReviewOpen(true)}
      />
      {agentTestOpen && (
        <AgentTestDialog
          messages={agentTestMessages}
          messagesRef={agentTestMessagesRef}
          draft={agentTestDraft}
          busy={agentTestBusy}
          error={agentTestError}
          onDraftChange={setAgentTestDraft}
          onSend={(event) => void sendAgentTestMessage(event)}
          onNewChat={() => {
            setAgentTestMessages([])
            setAgentTestDraft('')
            setAgentTestError('')
          }}
          onClose={() => setAgentTestOpen(false)}
        />
      )}
      {agentTraceOpen && selected != null && (
        <AgentTraceDialog
          contactName={selected.displayName}
          conversationId={selected.id}
          events={agentTraceEvents}
          cursor={agentTraceCursor}
          loading={agentTraceLoading}
          error={agentTraceError}
          errorsOnly={agentTraceErrorsOnly}
          onErrorsOnlyChange={setAgentTraceErrorsOnly}
          onRefresh={refreshAgentTrace}
          onLoadOlder={() => void loadOlderAgentTrace()}
          onClose={() => setAgentTraceOpen(false)}
        />
      )}
      {proposalReviewOpen && adminProposal != null && configuration != null && (
        <ProposalReviewDialog
          current={configuration}
          proposal={adminProposal}
          saving={savingConfiguration}
          onClose={() => setProposalReviewOpen(false)}
          onDiscard={() => {
            setAdminProposal(null)
            setProposalReviewOpen(false)
          }}
          onApprove={() => void applyAdminProposal()}
        />
      )}
      {contactEdit != null && (
        <ContactEditDialog
          conversation={contactEdit}
          name={contactName}
          saving={savingContact}
          onNameChange={setContactName}
          onSave={(event) => void saveContact(event)}
          onClose={() => setContactEdit(null)}
        />
      )}
      {lostTarget != null && (
        <PipelineLostDialog
          reason={lostReason}
          onReasonChange={setLostReason}
          onClose={() => setLostTarget(null)}
          onConfirm={() => {
            void pipeline.move(lostTarget.id, 'LOST', lostReason)
            setLostTarget(null)
          }}
        />
      )}
      {imagePreviewUrl && (
        <ImagePreviewDialog
          imageUrl={imagePreviewUrl}
          onClose={() => setImagePreviewUrl(null)}
        />
      )}

      {(notice || error) && (
        <div className={`toast ${error ? 'error' : ''}`} role="status">
          <span>{error || notice}</span>
          <button
            onClick={() => {
              setError('')
              setNotice('')
            }}
            aria-label="Cerrar"
          >
            <X size={15} />
          </button>
        </div>
      )}
    </main>
  )
}
