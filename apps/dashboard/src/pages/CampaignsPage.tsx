import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { CalendarClock, RefreshCw, Trash2, UsersRound } from 'lucide-react'
import {
  api,
  type CampaignSegment,
  type CampaignCapacity,
  type CampaignSegmentContact,
  type MetaMessageTemplate,
  type WhatsAppCampaign,
} from '../lib/api'

function variableCount(
  template: MetaMessageTemplate | undefined,
): number | undefined {
  if (!template || !Array.isArray(template.components)) return undefined
  const body = template.components.find(
    (item) =>
      typeof item === 'object' &&
      item !== null &&
      (item as { type?: unknown }).type === 'BODY',
  ) as { text?: unknown } | undefined
  const header = template.components.find(
    (item) =>
      typeof item === 'object' &&
      item !== null &&
      (item as { type?: unknown }).type === 'HEADER',
  ) as { format?: unknown; text?: unknown } | undefined
  if (
    typeof body?.text !== 'string' ||
    (header &&
      (header.format === 'IMAGE'
        ? false
        : header.format !== 'TEXT' ||
          typeof header.text !== 'string' ||
          /\{\{\d+\}\}/.test(header.text)))
  )
    return undefined
  const matches = [...body.text.matchAll(/\{\{(\d+)\}\}/g)].map((match) =>
    Number(match[1]),
  )
  const count = matches.length ? Math.max(...matches) : 0
  if (
    matches.length !== count ||
    JSON.stringify(template.components)
      .replace(JSON.stringify(body.text), '')
      .includes('{{')
  )
    return undefined
  return count
}

function hasImageHeader(template: MetaMessageTemplate) {
  return (
    Array.isArray(template.components) &&
    template.components.some(
      (item) =>
        typeof item === 'object' &&
        item !== null &&
        (item as { type?: unknown }).type === 'HEADER' &&
        (item as { format?: unknown }).format === 'IMAGE',
    )
  )
}

function defaultSchedule() {
  const date = new Date(Date.now() + 86_400_000)
  date.setHours(10, 0, 0, 0)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16)
}

function statusLabel(status: string) {
  return (
    (
      {
        DRAFT: 'Borrador',
        SCHEDULED: 'Programada',
        RUNNING: 'Enviando',
        PAUSED: 'Pausada',
        COMPLETED: 'Completada',
        CANCELLED: 'Cancelada',
      } as Record<string, string>
    )[status] ?? status
  )
}

function estimatedCampaignCost(campaign: WhatsAppCampaign) {
  return (campaign.deliveredCount * campaign.costPerMessageCents) / 100
}

function campaignSalesCostRatio(campaign: WhatsAppCampaign) {
  const cost = estimatedCampaignCost(campaign)
  return cost > 0 ? `${(campaign.attributedRevenue / cost).toFixed(2)}x` : '—'
}

export function CampaignsPage() {
  const [templates, setTemplates] = useState<MetaMessageTemplate[]>([])
  const [segments, setSegments] = useState<CampaignSegment[]>([])
  const [campaigns, setCampaigns] = useState<WhatsAppCampaign[]>([])
  const [capacity, setCapacity] = useState<CampaignCapacity | null>(null)
  const [terms, setTerms] = useState('')
  const [listMode, setListMode] = useState<'DYNAMIC' | 'MANUAL'>('DYNAMIC')
  const [segmentDescription, setSegmentDescription] = useState('')
  const [match, setMatch] = useState<'ANY' | 'ALL'>('ANY')
  const [segmentName, setSegmentName] = useState('')
  const [manualName, setManualName] = useState('')
  const [manualContactName, setManualContactName] = useState('')
  const [manualPhone, setManualPhone] = useState('')
  const [manualOptedIn, setManualOptedIn] = useState(false)
  const [manualConsentSource, setManualConsentSource] = useState('')
  const [manualMembers, setManualMembers] = useState<CampaignSegmentContact[]>(
    [],
  )
  const [periodDays, setPeriodDays] = useState(90)
  const [preview, setPreview] = useState<{
    count: number
    items: Array<{
      threadKey: string
      displayName: string
      peerPhone: string | null
    }>
  } | null>(null)
  const [selectedSegment, setSelectedSegment] = useState('')
  const selectedManualSegment = segments.find(
    (segment) => segment.id === selectedSegment && segment.mode === 'MANUAL',
  )
  const [selectedTemplate, setSelectedTemplate] = useState('')
  const [campaignName, setCampaignName] = useState('')
  const [variables, setVariables] = useState('')
  const [headerImageUrl, setHeaderImageUrl] = useState('')
  const [costPerMessageQ, setCostPerMessageQ] = useState('0.00')
  const [scheduledAt, setScheduledAt] = useState(defaultSchedule())
  const [draftCampaignId, setDraftCampaignId] = useState('')
  const [campaignPreview, setCampaignPreview] = useState<{
    count: number
    suppressedByFrequencyCap: number
    suppressedWithoutPhone: number
    items: Array<{
      threadKey: string
      displayName: string
      peerPhone: string | null
    }>
  } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const approvedTemplates = useMemo(
    () =>
      templates.filter(
        (template) =>
          template.status === 'APPROVED' &&
          template.category === 'MARKETING' &&
          variableCount(template) !== undefined,
      ),
    [templates],
  )
  const activeTemplate = templates.find(
    (template) => template.id === selectedTemplate,
  )
  const parameterCount = variableCount(activeTemplate) ?? 0
  const criteria = useMemo(
    () => ({
      terms: terms
        .split(',')
        .map((term) => term.trim())
        .filter(Boolean),
      match,
      periodDays,
    }),
    [terms, match, periodDays],
  )

  async function refresh() {
    const [templateResult, segmentResult, campaignResult, capacityResult] =
      await Promise.allSettled([
        api.campaignTemplates(),
        api.campaignSegments(),
        api.campaigns(),
        api.campaignCapacity(),
      ])
    if (templateResult.status === 'rejected') throw templateResult.reason
    if (segmentResult.status === 'rejected') throw segmentResult.reason
    if (campaignResult.status === 'rejected') throw campaignResult.reason
    setTemplates(templateResult.value.items)
    setSegments(segmentResult.value.items)
    setCampaigns(campaignResult.value.items)
    if (capacityResult.status === 'fulfilled') setCapacity(capacityResult.value)
    else {
      setCapacity(null)
      setError(
        capacityResult.reason instanceof Error
          ? capacityResult.reason.message
          : 'No se pudo verificar el límite de Meta.',
      )
    }
    if (!selectedTemplate && templateResult.value.items.length)
      setSelectedTemplate(
        templateResult.value.items.find(
          (item) => item.status === 'APPROVED' && item.category === 'MARKETING',
        )?.id ?? '',
      )
    if (!selectedSegment && segmentResult.value.items.length)
      setSelectedSegment(segmentResult.value.items[0].id)
  }

  useEffect(() => {
    void refresh().catch((reason) =>
      setError(
        reason instanceof Error
          ? reason.message
          : 'No se pudo cargar campañas.',
      ),
    )
  }, [])

  useEffect(() => {
    if (!selectedManualSegment) {
      setManualMembers([])
      return
    }
    void api
      .campaignSegmentContacts(selectedManualSegment.id)
      .then((result) => setManualMembers(result.items))
      .catch((reason) =>
        setError(
          reason instanceof Error
            ? reason.message
            : 'No se pudieron cargar los contactos de la lista.',
        ),
      )
  }, [selectedManualSegment?.id])

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await action()
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : 'No se pudo completar la acción.',
      )
    } finally {
      setBusy(false)
    }
  }

  async function previewSegment(event: FormEvent) {
    event.preventDefault()
    await run(async () => {
      setPreview(await api.previewCampaignSegment(criteria))
    })
  }

  async function saveSegment() {
    if (!preview?.count) return
    await run(async () => {
      const saved = await api.createCampaignSegment(segmentName, criteria)
      setSelectedSegment(saved.id)
      setSegmentName('')
      setNotice(
        `Lista guardada con ${saved.previewCount} contactos que aceptaron promociones.`,
      )
      setPreview(null)
      await refresh()
    })
  }

  async function createManualSegment(event: FormEvent) {
    event.preventDefault()
    await run(async () => {
      const segment = await api.createManualCampaignSegment(manualName)
      setManualName('')
      setSelectedSegment(segment.id)
      setNotice(
        `Lista manual «${segment.name}» creada. Ahora puedes agregar contactos.`,
      )
      await refresh()
    })
  }

  async function addManualContact(event: FormEvent) {
    event.preventDefault()
    if (!selectedManualSegment) return
    await run(async () => {
      const contact = await api.addCampaignSegmentContact(
        selectedManualSegment.id,
        {
          name: manualContactName,
          phone: manualPhone,
          optedIn: manualOptedIn,
          ...(manualOptedIn ? { consentSource: manualConsentSource } : {}),
        },
      )
      setManualContactName('')
      setManualPhone('')
      setManualOptedIn(false)
      setManualConsentSource('')
      setNotice(
        contact.optedIn
          ? 'Contacto agregado con consentimiento registrado.'
          : 'Contacto agregado. No se incluirá en campañas hasta registrar su consentimiento.',
      )
      const result = await api.campaignSegmentContacts(selectedManualSegment.id)
      setManualMembers(result.items)
      await refresh()
    })
  }

  async function removeManualContact(threadKey: string) {
    if (!selectedManualSegment) return
    await run(async () => {
      await api.removeCampaignSegmentContact(
        selectedManualSegment.id,
        threadKey,
      )
      setManualMembers((members) =>
        members.filter((member) => member.threadKey !== threadKey),
      )
      await refresh()
    })
  }

  async function suggestSegment() {
    await run(async () => {
      const result = await api.suggestCampaignSegment(segmentDescription)
      setTerms(result.criteria.terms.join(', '))
      setMatch(result.criteria.match)
      setPeriodDays(result.criteria.periodDays)
      setNotice(
        'El asistente sugirió criterios. Previsualiza la lista y revísala antes de guardarla.',
      )
      setPreview(null)
    })
  }

  async function createDraft(event: FormEvent) {
    event.preventDefault()
    const values = parameterCount
      ? variables.split('\n').map((value) => value.trim())
      : []
    if (values.length !== parameterCount || values.some((value) => !value)) {
      setError(
        `La plantilla necesita ${parameterCount} variable(s) de cuerpo, una por línea.`,
      )
      return
    }
    await run(async () => {
      const draft = await api.createCampaign({
        name: campaignName,
        templateId: selectedTemplate,
        segmentId: selectedSegment,
        variables: values,
        ...(activeTemplate && hasImageHeader(activeTemplate)
          ? { headerImageUrl }
          : {}),
        costPerMessageQ: Number(costPerMessageQ),
      })
      setDraftCampaignId(draft.id)
      setCampaignPreview(await api.previewCampaign(draft.id))
      setNotice(
        'Borrador creado. Revisa los destinatarios antes de programar el envío.',
      )
      await refresh()
    })
  }

  async function scheduleDraft() {
    if (!draftCampaignId) return
    await run(async () => {
      const result = await api.scheduleCampaign(
        draftCampaignId,
        new Date(scheduledAt).toISOString(),
      )
      setDraftCampaignId('')
      setCampaignPreview(null)
      setNotice(
        `Campaña programada para ${result.recipients} contactos. ${result.suppressedByFrequencyCap} se excluyeron por frecuencia y ${result.suppressedWithoutPhone} por no tener número de teléfono.`,
      )
      await refresh()
    })
  }

  async function updateCampaign(
    campaign: WhatsAppCampaign,
    action: 'pause' | 'resume' | 'cancel',
  ) {
    await run(async () => {
      await api.updateCampaign(campaign.id, action)
      await refresh()
    })
  }

  return (
    <section className="campaigns-page page-workspace">
      <header className="page-heading">
        <div>
          <span className="eyebrow">WHATSAPP</span>
          <h1>Campañas</h1>
          <p>
            Plantillas aprobadas, listas con permiso y envíos programados con
            límites preventivos.
          </p>
        </div>
        <button
          className="secondary-button"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              const result = await api.syncCampaignTemplates()
              setNotice(`${result.synced} plantillas sincronizadas desde Meta.`)
              await refresh()
            })
          }
        >
          <RefreshCw size={16} /> Sincronizar plantillas
        </button>
      </header>
      {error && (
        <div className="campaign-alert error" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className="campaign-alert" role="status">
          {notice}
        </div>
      )}
      {capacity && (
        <div className="campaign-capacity" role="status">
          <strong>Capacidad Meta confirmada · {capacity.tier}</strong>
          <span>
            {capacity.available.toLocaleString()} destinatarios estimados
            disponibles en la ventana móvil de 24 h, después de reservar{' '}
            {capacity.reserve.toLocaleString()} espacios.
          </span>
          <small>
            La consulta cuenta de forma conservadora todos los mensajes
            salientes del número; Meta aplica su límite al portafolio comercial.
          </small>
        </div>
      )}

      <div className="campaigns-layout">
        <section className="settings-section campaign-segment-section">
          <div className="settings-section-title">
            <span className="settings-icon">
              <UsersRound size={17} />
            </span>
            <div>
              <span className="eyebrow">AUDIENCIAS</span>
              <h2>Listas desde conversaciones</h2>
            </div>
          </div>
          <p>
            Crea listas manuales o encuentra clientes por lo que mencionaron en
            sus conversaciones. La IA solo ayuda a sugerir criterios.
          </p>
          <label className="field-label">
            Cómo crear la lista
            <select
              value={listMode}
              onChange={(event) =>
                setListMode(event.target.value as 'DYNAMIC' | 'MANUAL')
              }
            >
              <option value="MANUAL">Manual: yo agrego los contactos</option>
              <option value="DYNAMIC">Desde conversaciones</option>
            </select>
          </label>
          {listMode === 'DYNAMIC' ? (
            <>
              <div className="campaign-assistant-suggest">
                <label className="field-label">
                  Describe la audiencia para que la IA sugiera términos
                  (opcional)
                  <textarea
                    rows={2}
                    value={segmentDescription}
                    onChange={(event) =>
                      setSegmentDescription(event.target.value)
                    }
                    placeholder="Clientes que preguntaron por fresas con crema"
                    maxLength={500}
                  />
                </label>
                <button
                  className="secondary-button"
                  disabled={busy || segmentDescription.trim().length < 5}
                  onClick={() => void suggestSegment()}
                >
                  Sugerir con IA
                </button>
              </div>
              <form
                className="campaign-form"
                onSubmit={(event) => void previewSegment(event)}
              >
                <label className="field-label">
                  Nombre de la lista
                  <input
                    value={segmentName}
                    onChange={(event) => setSegmentName(event.target.value)}
                    placeholder="Clientes interesados en fresas"
                    maxLength={120}
                    required
                  />
                </label>
                <label className="field-label">
                  Palabras o frases, separadas por coma
                  <input
                    value={terms}
                    onChange={(event) => setTerms(event.target.value)}
                    placeholder="fresas, fresas con crema"
                    required
                  />
                </label>
                <label className="field-label">
                  Cómo combinar los términos
                  <select
                    value={match}
                    onChange={(event) =>
                      setMatch(event.target.value as 'ANY' | 'ALL')
                    }
                  >
                    <option value="ANY">Cualquiera de los términos</option>
                    <option value="ALL">Todos los términos</option>
                  </select>
                </label>
                <label className="field-label">
                  Buscar mensajes de los últimos días
                  <input
                    type="number"
                    min={1}
                    max={365}
                    value={periodDays}
                    onChange={(event) =>
                      setPeriodDays(Number(event.target.value))
                    }
                  />
                </label>
                <button
                  className="primary-button"
                  disabled={busy || !criteria.terms.length}
                >
                  Previsualizar lista
                </button>
              </form>
            </>
          ) : (
            <form
              className="campaign-form"
              onSubmit={(event) => void createManualSegment(event)}
            >
              <label className="field-label">
                Nombre de la lista
                <input
                  value={manualName}
                  onChange={(event) => setManualName(event.target.value)}
                  placeholder="Clientes invitados a la degustación"
                  maxLength={120}
                  required
                />
              </label>
              <button
                className="primary-button"
                disabled={busy || !manualName.trim()}
              >
                Crear lista manual
              </button>
            </form>
          )}
          {preview && (
            <div className="segment-preview">
              <strong>{preview.count} contactos elegibles</strong>
              <small>
                Vista previa de hasta 100 contactos. El permiso se vuelve a
                verificar justo antes de cada envío.
              </small>
              <ul>
                {preview.items.slice(0, 8).map((item) => (
                  <li key={item.threadKey}>
                    {item.displayName}
                    <span>{item.peerPhone}</span>
                  </li>
                ))}
              </ul>
              <button
                className="secondary-button"
                disabled={busy || !preview.count || !segmentName.trim()}
                onClick={() => void saveSegment()}
              >
                Guardar lista
              </button>
            </div>
          )}
          <div className="campaign-list-block">
            <h3>Listas guardadas</h3>
            {segments.length ? (
              segments.map((segment) => (
                <div className="campaign-segment-row" key={segment.id}>
                  <span>
                    <strong>{segment.name}</strong>
                    <small>
                      {segment.mode === 'MANUAL'
                        ? `Manual · ${segment.memberCount} contactos`
                        : 'terms' in segment.criteria
                          ? `${segment.criteria.terms.join(' · ')} · ${segment.criteria.periodDays} días`
                          : 'Lista dinámica'}
                    </small>
                  </span>
                  <button
                    className="text-button"
                    onClick={() => setSelectedSegment(segment.id)}
                  >
                    {selectedSegment === segment.id
                      ? 'Seleccionada'
                      : segment.mode === 'MANUAL'
                        ? 'Administrar'
                        : 'Usar'}
                  </button>
                </div>
              ))
            ) : (
              <p className="muted-copy">Todavía no hay listas.</p>
            )}
          </div>
          {selectedManualSegment && (
            <div className="campaign-list-block">
              <h3>Agregar a «{selectedManualSegment.name}»</h3>
              <form
                className="campaign-form"
                onSubmit={(event) => void addManualContact(event)}
              >
                <label className="field-label">
                  Nombre
                  <input
                    value={manualContactName}
                    onChange={(event) =>
                      setManualContactName(event.target.value)
                    }
                    placeholder="Nombre del cliente"
                    maxLength={160}
                  />
                </label>
                <label className="field-label">
                  WhatsApp
                  <input
                    value={manualPhone}
                    onChange={(event) => setManualPhone(event.target.value)}
                    placeholder="50255551234"
                    inputMode="tel"
                    required
                  />
                </label>
                <label className="contact-consent-actions">
                  <input
                    type="checkbox"
                    checked={manualOptedIn}
                    onChange={(event) => setManualOptedIn(event.target.checked)}
                  />
                  Ya dio permiso para recibir promociones
                </label>
                {manualOptedIn && (
                  <label className="field-label">
                    Fuente del permiso
                    <input
                      value={manualConsentSource}
                      onChange={(event) =>
                        setManualConsentSource(event.target.value)
                      }
                      placeholder="Formulario en tienda · 08/12/2026"
                      required
                      maxLength={240}
                    />
                  </label>
                )}
                <small>
                  Sin consentimiento registrado, el contacto queda en la lista
                  pero no se incluirá en campañas.
                </small>
                <button className="primary-button" disabled={busy}>
                  Agregar contacto
                </button>
              </form>
              {manualMembers.map((member) => (
                <div className="campaign-segment-row" key={member.threadKey}>
                  <span>
                    <strong>{member.displayName}</strong>
                    <small>
                      {member.peerPhone} ·{' '}
                      {member.optedIn
                        ? 'Con permiso'
                        : 'Sin permiso para promociones'}
                    </small>
                  </span>
                  <button
                    className="text-button"
                    aria-label={`Quitar ${member.displayName} de la lista`}
                    onClick={() => void removeManualContact(member.threadKey)}
                  >
                    <Trash2 size={15} /> Quitar
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="settings-section campaign-create-section">
          <div className="settings-section-title">
            <span className="settings-icon blue">
              <CalendarClock size={17} />
            </span>
            <div>
              <span className="eyebrow">PROGRAMACIÓN</span>
              <h2>Nueva campaña</h2>
            </div>
          </div>
          <p>
            Solo se muestran plantillas de marketing con estado aprobado. Las
            plantillas de otro estado no se pueden enviar.
          </p>
          <form
            className="campaign-form"
            onSubmit={(event) => void createDraft(event)}
          >
            <label className="field-label">
              Nombre interno
              <input
                value={campaignName}
                onChange={(event) => setCampaignName(event.target.value)}
                placeholder="Promoción de fresas"
                required
                maxLength={160}
              />
            </label>
            <label className="field-label">
              Plantilla de Meta
              <select
                value={selectedTemplate}
                onChange={(event) => {
                  setSelectedTemplate(event.target.value)
                  setVariables('')
                  setHeaderImageUrl('')
                }}
                required
              >
                <option value="">Selecciona una plantilla aprobada</option>
                {approvedTemplates.map((template) => (
                  <option key={template.id} value={template.id}>
                    {template.name} · {template.language} ·{' '}
                    {template.quality ?? 'calidad sin dato'}
                  </option>
                ))}
              </select>
            </label>
            {parameterCount > 0 && (
              <label className="field-label">
                Variables del cuerpo, una por línea. Usa{' '}
                <code>{'{{name}}'}</code> para el nombre del contacto.
                <textarea
                  rows={parameterCount}
                  value={variables}
                  onChange={(event) => setVariables(event.target.value)}
                  placeholder={'Hola {{1}}\nla promoción especial'}
                  required
                />
              </label>
            )}
            {activeTemplate && hasImageHeader(activeTemplate) && (
              <label className="field-label">
                Imagen del encabezado (URL HTTPS pública)
                <input
                  value={headerImageUrl}
                  onChange={(event) => setHeaderImageUrl(event.target.value)}
                  placeholder="https://.../imagen.jpg"
                  type="url"
                  required
                />
              </label>
            )}
            <label className="field-label">
              Costo estimado por mensaje entregado (Q)
              <input
                type="number"
                min="0"
                max="1000"
                step="0.01"
                value={costPerMessageQ}
                onChange={(event) => setCostPerMessageQ(event.target.value)}
              />
            </label>
            <small>
              Registra la tarifa aplicable a tus mensajes de marketing. El costo
              se calcula con las entregas confirmadas por Meta.
            </small>
            <label className="field-label">
              Lista de clientes
              <select
                value={selectedSegment}
                onChange={(event) => setSelectedSegment(event.target.value)}
                required
              >
                <option value="">Selecciona una lista</option>
                {segments.map((segment) => (
                  <option key={segment.id} value={segment.id}>
                    {segment.name}
                  </option>
                ))}
              </select>
            </label>
            <button
              className="primary-button"
              disabled={busy || !approvedTemplates.length || !segments.length}
            >
              Crear borrador
            </button>
          </form>
          {draftCampaignId && campaignPreview && (
            <div className="schedule-box">
              <strong>
                Revisión final: {campaignPreview.count} destinatarios
              </strong>
              <small>
                {campaignPreview.suppressedByFrequencyCap} se excluirán por
                límite preventivo de frecuencia y{' '}
                {campaignPreview.suppressedWithoutPhone} por no tener teléfono.
                La autorización de cada contacto se revisará de nuevo al enviar.
              </small>
              <ul>
                {campaignPreview.items.slice(0, 8).map((item) => (
                  <li key={item.threadKey}>
                    {item.displayName}
                    <span>{item.peerPhone}</span>
                  </li>
                ))}
              </ul>
              <label className="field-label">
                Fecha y hora de inicio (tu zona local)
                <input
                  type="datetime-local"
                  value={scheduledAt}
                  onChange={(event) => setScheduledAt(event.target.value)}
                />
              </label>
              <button
                className="primary-button"
                disabled={busy || !campaignPreview.count}
                onClick={() => void scheduleDraft()}
              >
                Aprobar audiencia y programar
              </button>
            </div>
          )}
          <div className="campaign-safety-note">
            Envío máximo: 1,000 contactos por campaña, 1 mensaje cada 2
            segundos, solo de 9:00 a 19:00 en Guatemala. El CRM limita campañas
            repetidas a un mensaje por contacto cada 7 días. Si Meta rechaza por
            calidad o velocidad, la campaña se pausa automáticamente. La
            atribución asigna respuestas dentro de 7 días a la campaña más
            reciente; solo los pedidos marcados como registrados cuentan como
            compras.
          </div>
        </section>
      </div>

      <section className="settings-section campaign-history-section">
        <div className="settings-section-title">
          <div>
            <span className="eyebrow">META</span>
            <h2>Plantillas sincronizadas</h2>
          </div>
        </div>
        {templates.length ? (
          <div className="campaign-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Nombre</th>
                  <th>Idioma</th>
                  <th>Categoría</th>
                  <th>Estado</th>
                  <th>Calidad</th>
                </tr>
              </thead>
              <tbody>
                {templates.map((template) => (
                  <tr key={template.id}>
                    <td>{template.name}</td>
                    <td>{template.language}</td>
                    <td>{template.category}</td>
                    <td>
                      <span
                        className={`campaign-status ${template.status.toLowerCase()}`}
                      >
                        {template.status}
                      </span>
                    </td>
                    <td>{template.quality ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted-copy">
            Sin plantillas sincronizadas. Pulsa «Sincronizar plantillas» para
            consultar Meta.
          </p>
        )}
      </section>

      <section className="settings-section campaign-history-section">
        <div className="settings-section-title">
          <div>
            <span className="eyebrow">ACTIVIDAD</span>
            <h2>Campañas recientes</h2>
          </div>
        </div>
        {campaigns.length ? (
          <div className="campaign-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Campaña</th>
                  <th>Plantilla</th>
                  <th>Lista</th>
                  <th>Estado</th>
                  <th>Entregados</th>
                  <th>Fallidos</th>
                  <th>Respondió</th>
                  <th>Pedidos</th>
                  <th>Ingresos</th>
                  <th>Costo estimado</th>
                  <th>Ventas / costo</th>
                  <th>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {campaigns.map((campaign) => (
                  <tr key={campaign.id}>
                    <td>{campaign.name}</td>
                    <td>{campaign.template.name}</td>
                    <td>{campaign.segment.name}</td>
                    <td>
                      <span
                        className={`campaign-status ${campaign.status.toLowerCase()}`}
                      >
                        {statusLabel(campaign.status)}
                      </span>
                    </td>
                    <td>
                      {campaign.deliveredCount} / {campaign.sentCount} enviados
                    </td>
                    <td>{campaign.failedCount}</td>
                    <td>{campaign.respondedCount}</td>
                    <td>{campaign.convertedCount}</td>
                    <td>Q{campaign.attributedRevenue.toLocaleString()}</td>
                    <td>
                      {campaign.costPerMessageCents > 0
                        ? `Q${estimatedCampaignCost(campaign).toFixed(2)}`
                        : 'Configura tarifa'}
                    </td>
                    <td>{campaignSalesCostRatio(campaign)}</td>
                    <td>
                      {campaign.status === 'SCHEDULED' ||
                      campaign.status === 'RUNNING' ? (
                        <button
                          className="text-button"
                          onClick={() => void updateCampaign(campaign, 'pause')}
                        >
                          Pausar
                        </button>
                      ) : campaign.status === 'PAUSED' ? (
                        <button
                          className="text-button"
                          onClick={() =>
                            void updateCampaign(campaign, 'resume')
                          }
                        >
                          Reanudar
                        </button>
                      ) : null}
                      {!['COMPLETED', 'CANCELLED'].includes(
                        campaign.status,
                      ) && (
                        <button
                          className="text-button danger"
                          onClick={() =>
                            void updateCampaign(campaign, 'cancel')
                          }
                        >
                          Cancelar
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted-copy">Todavía no hay campañas.</p>
        )}
      </section>
    </section>
  )
}
