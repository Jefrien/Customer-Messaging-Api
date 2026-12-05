import { useEffect, useState } from 'react'
import { Plus, X } from 'lucide-react'
import type { AgentCustomTool, AgentToolParameter } from '../lib/api'

export function CustomToolEditor({
  tool,
  onSave,
  onDelete,
  onClose,
}: {
  tool: AgentCustomTool
  onSave: (tool: AgentCustomTool) => void
  onDelete: (id: string) => void
  onClose: () => void
}) {
  const [draft, setDraft] = useState(tool)
  const httpAction = draft.action.type === 'http_request' ? draft.action : null
  const imageAction =
    draft.action.type === 'send_image' ||
    draft.action.type === 'send_message_with_image'
      ? draft.action
      : null
  const updateHttpAction = (
    patch: Partial<
      Extract<AgentCustomTool['action'], { type: 'http_request' }>
    >,
  ) =>
    setDraft((current) =>
      current.action.type === 'http_request'
        ? { ...current, action: { ...current.action, ...patch } }
        : current,
    )
  const updateParameter = (index: number, patch: Partial<AgentToolParameter>) =>
    setDraft((current) => ({
      ...current,
      parameters: current.parameters.map((parameter, i) =>
        i === index ? { ...parameter, ...patch } : parameter,
      ),
    }))
  const setActionType = (type: AgentCustomTool['action']['type']) =>
    setDraft((current) => {
      if (type === 'send_message')
        return {
          ...current,
          action: {
            type,
            textTemplate:
              current.action.type === type ? current.action.textTemplate : '',
          },
        }
      if (type === 'send_image')
        return {
          ...current,
          action: {
            type,
            imageUrlTemplate:
              current.action.type === type
                ? current.action.imageUrlTemplate
                : '',
          },
        }
      if (type === 'send_message_with_image')
        return {
          ...current,
          action: {
            type,
            imageUrlTemplate:
              current.action.type === type
                ? current.action.imageUrlTemplate
                : '',
            captionTemplate:
              current.action.type === type
                ? current.action.captionTemplate
                : '',
          },
        }
      return {
        ...current,
        action:
          current.action.type === type
            ? current.action
            : {
                type,
                method: 'POST',
                url: '',
                headers: [],
                bodyTemplate: '{\n  "example": {{parameter}}\n}',
              },
      }
    })
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [onClose])
  return (
    <div
      className="drawer-backdrop tool-editor-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <aside
        className="product-drawer tool-editor-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="tool-editor-title"
      >
        <header>
          <div>
            <span className="eyebrow">HERRAMIENTA PERSONALIZADA</span>
            <h2 id="tool-editor-title">
              {tool.name ? `Editar ${tool.name}` : 'Nueva herramienta'}
            </h2>
          </div>
          <button
            type="button"
            className="icon-button"
            onClick={onClose}
            aria-label="Cerrar"
          >
            <X size={18} />
          </button>
        </header>
        <div className="drawer-fields tool-editor-fields">
          <div className="tool-form-grid">
            <label className="field-label">
              Nombre para la IA
              <input
                value={draft.name}
                maxLength={64}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    name: event.target.value
                      .toLowerCase()
                      .replace(/[^a-z0-9_]/g, '_')
                      .replace(/^[^a-z]+/, ''),
                  })
                }
                placeholder="consultar_puntos"
              />
              <small>snake_case, empieza con letra.</small>
            </label>
            <label className="field-label">
              ID interno
              <input value={draft.id || 'Se genera al guardar'} readOnly />
            </label>
          </div>
          <label className="field-label">
            Descripción para la IA
            <textarea
              rows={3}
              maxLength={500}
              value={draft.description}
              onChange={(event) =>
                setDraft({ ...draft, description: event.target.value })
              }
              placeholder="Qué hace y en qué casos debe usarla…"
            />
          </label>
          <label className="drawer-check">
            <input
              type="checkbox"
              checked={draft.enabled}
              onChange={(event) =>
                setDraft({ ...draft, enabled: event.target.checked })
              }
            />{' '}
            Activada para el agente
          </label>
          <div className="custom-tool-parameters">
            <div className="custom-tool-heading">
              <div>
                <b>Parámetros</b>
                <small>
                  Datos que la IA debe llenar al llamar esta herramienta.
                </small>
              </div>
              <button
                type="button"
                className="secondary-button"
                disabled={draft.parameters.length >= 16}
                onClick={() =>
                  setDraft({
                    ...draft,
                    parameters: [
                      ...draft.parameters,
                      {
                        name: `param_${draft.parameters.length + 1}`,
                        type: 'string',
                        description: '',
                        required: true,
                        enumValues: [],
                      },
                    ],
                  })
                }
              >
                <Plus size={13} />
                Agregar campo
              </button>
            </div>
            {draft.parameters.map((parameter, index) => (
              <div
                className="custom-tool-param"
                key={`${parameter.name}-${index}`}
              >
                <div className="tool-form-grid">
                  <label className="field-label">
                    Nombre
                    <input
                      value={parameter.name}
                      maxLength={64}
                      onChange={(event) =>
                        updateParameter(index, {
                          name: event.target.value
                            .toLowerCase()
                            .replace(/[^a-z0-9_]/g, '_')
                            .replace(/^[^a-z]+/, ''),
                        })
                      }
                      placeholder="customer_phone"
                    />
                  </label>
                  <label className="field-label">
                    Tipo
                    <select
                      value={parameter.type}
                      onChange={(event) =>
                        updateParameter(index, {
                          type: event.target
                            .value as AgentToolParameter['type'],
                          enumValues:
                            event.target.value === 'enum'
                              ? parameter.enumValues.length > 0
                                ? parameter.enumValues
                                : ['opcion_1']
                              : [],
                        })
                      }
                    >
                      <option value="string">Texto</option>
                      <option value="number">Número</option>
                      <option value="integer">Entero</option>
                      <option value="boolean">Sí / No</option>
                      <option value="enum">Lista de opciones</option>
                    </select>
                  </label>
                </div>
                <label className="field-label">
                  Descripción del parámetro
                  <input
                    value={parameter.description}
                    maxLength={300}
                    onChange={(event) =>
                      updateParameter(index, {
                        description: event.target.value,
                      })
                    }
                    placeholder="Número celular del socio"
                  />
                </label>
                {parameter.type === 'enum' && (
                  <label className="field-label">
                    Opciones separadas por coma
                    <input
                      value={parameter.enumValues.join(', ')}
                      onChange={(event) =>
                        updateParameter(index, {
                          enumValues: event.target.value
                            .split(',')
                            .map((value) => value.trim())
                            .filter(Boolean),
                        })
                      }
                    />
                  </label>
                )}
                <div className="param-controls">
                  <label className="drawer-check">
                    <input
                      type="checkbox"
                      checked={parameter.required}
                      onChange={(event) =>
                        updateParameter(index, {
                          required: event.target.checked,
                        })
                      }
                    />{' '}
                    Obligatorio
                  </label>
                  <button
                    type="button"
                    className="menu-remove"
                    onClick={() =>
                      setDraft({
                        ...draft,
                        parameters: draft.parameters.filter(
                          (_, i) => i !== index,
                        ),
                      })
                    }
                  >
                    Quitar
                  </button>
                </div>
              </div>
            ))}
          </div>
          <label className="field-label">
            Acción
            <select
              value={draft.action.type}
              onChange={(event) =>
                setActionType(
                  event.target.value as AgentCustomTool['action']['type'],
                )
              }
            >
              <option value="send_message">Meta · Enviar mensaje</option>
              <option value="send_image">Meta · Enviar imagen</option>
              <option value="send_message_with_image">
                Meta · Enviar mensaje con imagen
              </option>
              <option value="http_request">Solicitud HTTP</option>
            </select>
          </label>
          {draft.action.type === 'send_message' && (
            <label className="field-label">
              Texto a enviar
              <textarea
                rows={4}
                maxLength={4000}
                value={draft.action.textTemplate}
                onChange={(event) =>
                  setDraft((current) =>
                    current.action.type === 'send_message'
                      ? {
                          ...current,
                          action: {
                            ...current.action,
                            textTemplate: event.target.value,
                          },
                        }
                      : current,
                  )
                }
                placeholder="Tu saldo actual es {{points}} puntos."
              />
              <small>Usa {'{{nombre_parametro}}'} para insertar valores.</small>
            </label>
          )}
          {imageAction != null && (
            <>
              <label className="field-label">
                URL HTTPS de imagen
                <input
                  maxLength={2048}
                  value={imageAction.imageUrlTemplate}
                  onChange={(event) =>
                    setDraft((current) =>
                      current.action.type === 'send_image' ||
                      current.action.type === 'send_message_with_image'
                        ? {
                            ...current,
                            action: {
                              ...current.action,
                              imageUrlTemplate: event.target.value,
                            },
                          }
                        : current,
                    )
                  }
                  placeholder="https://dulcetentaciongt.com/imagen.jpg"
                />
                <small>
                  Meta debe poder acceder públicamente a la imagen. Puedes
                  insertar parámetros con {'{{nombre_parametro}}'}.
                </small>
              </label>
              {draft.action.type === 'send_message_with_image' && (
                <label className="field-label">
                  Texto junto a la imagen
                  <textarea
                    rows={3}
                    maxLength={1000}
                    value={draft.action.captionTemplate}
                    onChange={(event) =>
                      setDraft((current) =>
                        current.action.type === 'send_message_with_image'
                          ? {
                              ...current,
                              action: {
                                ...current.action,
                                captionTemplate: event.target.value,
                              },
                            }
                          : current,
                      )
                    }
                    placeholder="Te comparto la información solicitada 😊"
                  />
                  <small>
                    Este texto se envía como pie de foto de WhatsApp.
                  </small>
                </label>
              )}
            </>
          )}
          {httpAction != null && (
            <>
              <div className="tool-form-grid">
                <label className="field-label">
                  Método
                  <select
                    value={httpAction.method}
                    onChange={(event) =>
                      updateHttpAction({
                        method: event.target.value as
                          | 'GET'
                          | 'POST'
                          | 'PUT'
                          | 'PATCH',
                      })
                    }
                  >
                    <option>GET</option>
                    <option>POST</option>
                    <option>PUT</option>
                    <option>PATCH</option>
                  </select>
                </label>
                <label className="field-label">
                  URL HTTPS
                  <input
                    value={httpAction.url}
                    onChange={(event) =>
                      updateHttpAction({ url: event.target.value })
                    }
                    placeholder="https://api.example.com/customers/{{phone}}"
                  />
                </label>
              </div>
              <div className="custom-tool-parameters">
                <div className="custom-tool-heading">
                  <div>
                    <b>Headers</b>
                    <small>
                      Para Authorization usa {'{{secret:ENV_NAME}}'}.
                    </small>
                  </div>
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={httpAction.headers.length >= 10}
                    onClick={() =>
                      updateHttpAction({
                        headers: [
                          ...httpAction.headers,
                          { name: 'Content-Type', value: 'application/json' },
                        ],
                      })
                    }
                  >
                    <Plus size={13} />
                    Agregar
                  </button>
                </div>
                {httpAction.headers.map((header, index) => (
                  <div className="tool-form-grid" key={index}>
                    <label className="field-label">
                      Nombre
                      <input
                        value={header.name}
                        onChange={(event) =>
                          updateHttpAction({
                            headers: httpAction.headers.map((item, i) =>
                              i === index
                                ? { ...item, name: event.target.value }
                                : item,
                            ),
                          })
                        }
                      />
                    </label>
                    <label className="field-label">
                      Valor
                      <input
                        value={header.value}
                        onChange={(event) =>
                          updateHttpAction({
                            headers: httpAction.headers.map((item, i) =>
                              i === index
                                ? { ...item, value: event.target.value }
                                : item,
                            ),
                          })
                        }
                      />
                    </label>
                  </div>
                ))}
              </div>
              <label className="field-label">
                Body JSON
                <textarea
                  rows={5}
                  maxLength={8000}
                  value={httpAction.bodyTemplate ?? ''}
                  onChange={(event) =>
                    updateHttpAction({
                      bodyTemplate: event.target.value || null,
                    })
                  }
                  placeholder={'{\n  "phone": {{phone}}\n}'}
                />
                <small>
                  Deja el body vacío para GET. Inserta variables como JSON con{' '}
                  {'{{phone}}'} sin comillas.
                </small>
              </label>
            </>
          )}
        </div>
        <footer>
          {tool.id && (
            <button
              type="button"
              className="drawer-delete"
              onClick={() => onDelete(tool.id)}
            >
              Eliminar
            </button>
          )}
          <button type="button" className="secondary-button" onClick={onClose}>
            Cancelar
          </button>
          <button
            type="button"
            className="primary-button"
            onClick={() => onSave(draft)}
          >
            Guardar herramienta
          </button>
        </footer>
      </aside>
    </div>
  )
}
