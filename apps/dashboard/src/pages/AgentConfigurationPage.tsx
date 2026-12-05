import type { Dispatch, FormEvent, SetStateAction } from 'react'
import {
  Check,
  FileText,
  MessageSquare,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  WandSparkles,
} from 'lucide-react'
import type {
  AgentConfiguration,
  AgentConfigurationRevision,
  AgentCustomTool,
} from '../lib/api'
import { CustomToolEditor } from '../components/CustomToolEditor'

interface AgentConfigurationPageProps {
  configuration: AgentConfiguration | null
  configurationDraft: AgentConfiguration | null
  setConfigurationDraft: Dispatch<SetStateAction<AgentConfiguration | null>>
  history: AgentConfigurationRevision[]
  loadingConfiguration: boolean
  savingConfiguration: boolean
  restoringVersion: number | null
  configurationDirty: boolean
  openAiKeyConfigured: boolean
  customToolEditor: AgentCustomTool | null
  onTestAgent: () => void
  onPublish: (event?: FormEvent<HTMLFormElement>) => Promise<boolean>
  onCreateCustomTool: () => void
  onEditCustomTool: (tool: AgentCustomTool) => void
  onSaveCustomTool: (tool: AgentCustomTool) => void
  onDeleteCustomTool: (id: string) => void
  onCloseCustomTool: () => void
  onRestore: (revision: AgentConfigurationRevision) => void
}

export function AgentConfigurationPage(props: AgentConfigurationPageProps) {
  const {
    configuration,
    configurationDraft,
    setConfigurationDraft,
    history,
    loadingConfiguration,
    savingConfiguration,
    restoringVersion,
    configurationDirty,
    openAiKeyConfigured,
    customToolEditor,
    onTestAgent,
    onPublish,
    onCreateCustomTool,
    onEditCustomTool,
    onSaveCustomTool,
    onDeleteCustomTool,
    onCloseCustomTool,
    onRestore,
  } = props
  return (
    <section className="page-workspace agent-page">
      <header className="page-heading">
        <div>
          <span className="eyebrow">CONFIGURACIÓN Y CONOCIMIENTO</span>
          <h1>Agente</h1>
          <p>
            Actualiza instrucciones y datos de referencia. Cada publicación
            queda en el historial.
          </p>
        </div>
        <div className="agent-heading-actions">
          <button
            type="button"
            className="secondary-button"
            disabled={configurationDraft == null || !openAiKeyConfigured}
            onClick={onTestAgent}
          >
            <MessageSquare size={15} />
            Probar agente
          </button>
          {configuration != null && (
            <div className="version-badge">
              <span>PUBLICADA</span>
              <b>v{configuration.version}</b>
            </div>
          )}
        </div>
      </header>
      {loadingConfiguration ||
      configurationDraft == null ||
      configuration == null ? (
        <div className="page-loading">Cargando configuración…</div>
      ) : (
        <div className="agent-settings-layout">
          <form
            className="agent-settings-form"
            onSubmit={(event) => void onPublish(event)}
          >
            <div className="settings-section">
              <div className="settings-section-title">
                <div className="settings-icon">
                  <Sparkles size={17} />
                </div>
                <div>
                  <h2>Comportamiento</h2>
                  <p>Personaliza el estilo y la forma de atender.</p>
                </div>
              </div>
              <label className="field-label">
                Modelo de OpenAI
                <input
                  maxLength={100}
                  value={configurationDraft.model}
                  onChange={(event) =>
                    setConfigurationDraft({
                      ...configurationDraft,
                      model: event.target.value,
                    })
                  }
                  placeholder="gpt-6-luna"
                />
                <small>
                  Usa un identificador disponible en tu proyecto de OpenAI.
                </small>
              </label>
              <label className="field-label">
                Instrucciones adicionales
                <textarea
                  rows={7}
                  maxLength={20_000}
                  value={configurationDraft.instructions}
                  onChange={(event) =>
                    setConfigurationDraft({
                      ...configurationDraft,
                      instructions: event.target.value,
                    })
                  }
                  placeholder="Tono, preferencias y contexto adicional para el agente…"
                />
                <small>
                  Las protecciones técnicas y validaciones de datos siguen
                  activas automáticamente.
                </small>
              </label>
              <label className="field-label">
                Reglas operativas
                <textarea
                  rows={10}
                  maxLength={30_000}
                  value={configurationDraft.operationalRules}
                  onChange={(event) =>
                    setConfigurationDraft({
                      ...configurationDraft,
                      operationalRules: event.target.value,
                    })
                  }
                  placeholder="Anticipación, urgencias, fotos, pedidos y cuándo transferir al personal…"
                />
                <small>
                  Estas reglas comerciales llegan al agente y también las puede
                  revisar y editar el asistente administrativo.{' '}
                  {configurationDraft.operationalRules.length.toLocaleString(
                    'es-GT',
                  )}{' '}
                  / 30,000 caracteres.
                </small>
              </label>
            </div>
            <div className="settings-section">
              <div className="settings-section-title">
                <div className="settings-icon blue">
                  <FileText size={17} />
                </div>
                <div>
                  <h2>Conocimiento del negocio</h2>
                  <p>
                    Esta información reemplaza el documento usado como
                    referencia inicial.
                  </p>
                </div>
              </div>
              <label className="field-label">
                Documento de referencia
                <textarea
                  className="knowledge-editor"
                  rows={22}
                  maxLength={60_000}
                  value={configurationDraft.knowledge}
                  onChange={(event) =>
                    setConfigurationDraft({
                      ...configurationDraft,
                      knowledge: event.target.value,
                    })
                  }
                />
                <small>
                  {configurationDraft.knowledge.length.toLocaleString('es-GT')}{' '}
                  / 60,000 caracteres
                </small>
              </label>
            </div>
            <div className="settings-section">
              <div className="settings-section-title">
                <div className="settings-icon gold">
                  <WandSparkles size={17} />
                </div>
                <div>
                  <h2>Herramientas</h2>
                  <p>
                    Activa las acciones de negocio disponibles para el agente.
                  </p>
                </div>
              </div>
              <div className="tool-toggle">
                <span>
                  <b>Enviar imagen del menú</b>
                  <small>
                    Envía la imagen de menú cuando el cliente la solicita.
                  </small>
                </span>
                <button
                  type="button"
                  className={`switch ${configurationDraft.tools.send_catalog_image ? 'on' : ''}`}
                  role="switch"
                  aria-checked={configurationDraft.tools.send_catalog_image}
                  onClick={() =>
                    setConfigurationDraft({
                      ...configurationDraft,
                      tools: {
                        ...configurationDraft.tools,
                        send_catalog_image:
                          !configurationDraft.tools.send_catalog_image,
                      },
                    })
                  }
                >
                  <i />
                </button>
              </div>
              <div className="tool-toggle">
                <span>
                  <b>Registrar pedidos</b>
                  <small>
                    Guarda pedidos aceptados y calcula el total desde el
                    catálogo.
                  </small>
                </span>
                <button
                  type="button"
                  className={`switch ${configurationDraft.tools.create_customer_order ? 'on' : ''}`}
                  role="switch"
                  aria-checked={configurationDraft.tools.create_customer_order}
                  onClick={() =>
                    setConfigurationDraft({
                      ...configurationDraft,
                      tools: {
                        ...configurationDraft.tools,
                        create_customer_order:
                          !configurationDraft.tools.create_customer_order,
                      },
                    })
                  }
                >
                  <i />
                </button>
              </div>
              <div className="tool-toggle">
                <span>
                  <b>Transferir al equipo</b>
                  <small>
                    Herramienta esencial para casos que necesitan revisión
                    humana.
                  </small>
                </span>
                <button
                  type="button"
                  className="switch on locked"
                  role="switch"
                  aria-checked="true"
                  disabled
                  title="Siempre activa por seguridad"
                >
                  <i />
                </button>
              </div>
            </div>
            <section className="settings-section custom-tools-section">
              <div className="settings-section-title">
                <div className="settings-icon gold">
                  <WandSparkles size={17} />
                </div>
                <div>
                  <h2>Herramientas personalizadas</h2>
                  <p>
                    Define qué puede hacer el agente y qué datos debe completar.
                  </p>
                </div>
                <button
                  type="button"
                  className="primary-button"
                  disabled={configurationDraft.customTools.length >= 25}
                  onClick={onCreateCustomTool}
                >
                  <Plus size={14} />
                  Agregar herramienta
                </button>
              </div>
              <p className="custom-tools-security">
                Las acciones de WhatsApp se envían mediante Meta. Las
                solicitudes HTTP solo permiten dominios listados en{' '}
                <code>AGENT_HTTP_ALLOWED_HOSTS</code> del API y worker. Para
                credenciales usa referencias{' '}
                <code>{'{{secret:ENV_NAME}}'}</code>; nunca escribas una clave
                directamente.
              </p>
              <div className="custom-tool-list">
                {configurationDraft.customTools.map((tool) => (
                  <button
                    type="button"
                    key={tool.id}
                    className={`custom-tool-card ${tool.enabled ? '' : 'disabled'}`}
                    onClick={() =>
                      onEditCustomTool({
                        ...tool,
                        parameters: tool.parameters.map((parameter) => ({
                          ...parameter,
                          enumValues: [...parameter.enumValues],
                        })),
                        action:
                          tool.action.type === 'http_request'
                            ? {
                                ...tool.action,
                                headers: tool.action.headers.map((header) => ({
                                  ...header,
                                })),
                              }
                            : { ...tool.action },
                      })
                    }
                  >
                    <span className="custom-tool-card-icon">
                      <WandSparkles size={15} />
                    </span>
                    <span className="custom-tool-card-main">
                      <b>{tool.name}</b>
                      <small>{tool.description}</small>
                    </span>
                    <span className="custom-tool-badge">
                      {tool.action.type === 'http_request'
                        ? `${tool.action.method} · HTTP`
                        : tool.action.type === 'send_message'
                          ? 'Meta · texto'
                          : tool.action.type === 'send_image'
                            ? 'Meta · imagen'
                            : 'Meta · texto + imagen'}
                    </span>
                    <span
                      className={`custom-tool-status ${tool.enabled ? 'active' : ''}`}
                    >
                      {tool.enabled ? 'Activa' : 'Pausada'}
                    </span>
                  </button>
                ))}
                {configurationDraft.customTools.length === 0 && (
                  <div className="custom-tools-empty">
                    Todavía no hay herramientas personalizadas. El asistente
                    también puede preparar una propuesta desde el chat flotante.
                  </div>
                )}
              </div>
            </section>
            <div className="publish-bar">
              <span>
                <ShieldCheck size={15} /> Publicar aplica la configuración en el
                siguiente mensaje.
              </span>
              <button
                className="primary-button"
                disabled={savingConfiguration || !configurationDirty}
              >
                {savingConfiguration ? 'Publicando…' : 'Guardar y publicar'}
                <Check size={16} />
              </button>
            </div>
          </form>
          <aside className="version-history">
            <div className="history-heading">
              <div>
                <h2>Historial</h2>
                <p>Publicaciones anteriores</p>
              </div>
              <span>{history.length}</span>
            </div>
            {history.map((revision) => (
              <article
                className={`revision-card ${revision.version === configuration.version ? 'latest' : ''}`}
                key={revision.version}
              >
                <div className="revision-timeline">
                  <i />
                </div>
                <div className="revision-body">
                  <div className="revision-title">
                    <b>Versión {revision.version}</b>
                    {revision.version === configuration.version && (
                      <span>ACTUAL</span>
                    )}
                  </div>
                  <time>
                    {new Date(revision.createdAt).toLocaleString('es-GT', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </time>
                  <small>
                    {revision.updatedBy || 'Sistema'} · {revision.model}
                  </small>
                  {revision.version !== configuration.version && (
                    <button
                      disabled={restoringVersion !== null}
                      onClick={() => void onRestore(revision)}
                    >
                      <RotateCcw size={12} />
                      {restoringVersion === revision.version
                        ? 'Restaurando…'
                        : 'Restaurar versión'}
                    </button>
                  )}
                </div>
              </article>
            ))}
          </aside>
        </div>
      )}
      {customToolEditor != null && (
        <CustomToolEditor
          tool={customToolEditor}
          onSave={onSaveCustomTool}
          onDelete={onDeleteCustomTool}
          onClose={() => onCloseCustomTool()}
        />
      )}
    </section>
  )
}
