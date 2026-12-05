import { useEffect, useState } from 'react'
import { Image as ImageIcon, X } from 'lucide-react'
import { api, type AgentMenuProduct, type MetaCatalogProduct } from '../lib/api'

export function MenuProductDrawer({
  product,
  categories,
  onSave,
  onDelete,
  onClose,
  onUpload,
}: {
  product: AgentMenuProduct
  categories: string[]
  onSave: (product: AgentMenuProduct, originalCode: string) => void
  onDelete: (code: string) => void
  onClose: () => void
  onUpload: (file: File) => Promise<string>
}) {
  const [draft, setDraft] = useState(product)
  const [uploadingMedia, setUploadingMedia] = useState(false)
  const [mediaError, setMediaError] = useState('')
  const [metaProducts, setMetaProducts] = useState<MetaCatalogProduct[]>([])
  const [metaLoading, setMetaLoading] = useState(false)
  const [metaError, setMetaError] = useState('')
  const isNew = !product.code
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [onClose])
  useEffect(() => {
    let active = true
    setMetaLoading(true)
    api
      .metaCatalogProducts()
      .then((result) => {
        if (active) setMetaProducts(result.products)
      })
      .catch((reason) => {
        if (active)
          setMetaError(
            reason instanceof Error
              ? reason.message
              : 'No se pudo cargar el catálogo de Meta.',
          )
      })
      .finally(() => {
        if (active) setMetaLoading(false)
      })
    return () => {
      active = false
    }
  }, [])
  async function uploadMedia(files: FileList | null) {
    if (!files?.length || uploadingMedia) return
    setUploadingMedia(true)
    setMediaError('')
    const urls = [...(draft.mediaUrls ?? [])]
    try {
      for (const file of Array.from(files)) {
        if (urls.length >= 8) {
          setMediaError('Cada producto admite hasta 8 imágenes.')
          break
        }
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
          setMediaError('Usa archivos JPG, PNG o WebP.')
          continue
        }
        urls.push(await onUpload(file))
      }
      setDraft((current) => ({ ...current, mediaUrls: urls }))
    } catch (reason) {
      setMediaError(
        reason instanceof Error
          ? reason.message
          : 'No se pudo subir la imagen.',
      )
    } finally {
      setUploadingMedia(false)
    }
  }
  return (
    <div
      className="drawer-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <aside
        className="product-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="product-drawer-title"
      >
        <header>
          <div>
            <span className="eyebrow">
              {isNew ? 'NUEVO PRODUCTO' : 'EDITAR PRODUCTO'}
            </span>
            <h2 id="product-drawer-title">
              {isNew ? 'Agregar producto' : draft.name}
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
        <div className="drawer-fields">
          <label className="field-label">
            Nombre
            <input
              maxLength={160}
              value={draft.name}
              onChange={(event) =>
                setDraft({ ...draft, name: event.target.value })
              }
              autoFocus
            />
          </label>
          <label className="field-label">
            Código del producto
            <input
              maxLength={64}
              value={draft.code}
              onChange={(event) =>
                setDraft({
                  ...draft,
                  code: event.target.value
                    .toLowerCase()
                    .replace(/[^a-z0-9_]/g, '_')
                    .replace(/_+/g, '_')
                    .slice(0, 64),
                })
              }
              placeholder="pastel_chocolate_8_porciones"
            />
            <small>
              Identificador único para el agente y los pedidos. Si lo cambias,
              los nuevos pedidos usarán el nuevo código.
            </small>
          </label>
          <label className="field-label">
            Categoría
            <select
              value={draft.category}
              onChange={(event) =>
                setDraft({ ...draft, category: event.target.value })
              }
            >
              {categories.map((category) => (
                <option key={category}>{category}</option>
              ))}
            </select>
          </label>
          <label className="field-label">
            Precio base
            <input
              type="number"
              min="0"
              max="1000000"
              step="1"
              value={draft.price}
              onChange={(event) =>
                setDraft({ ...draft, price: Number(event.target.value) })
              }
            />
            <small>En quetzales. Los extras de pastel se aplican aparte.</small>
          </label>
          <label className="field-label">
            Producto en Meta
            <select
              value={draft.metaProductRetailerId ?? ''}
              onChange={(event) =>
                setDraft({
                  ...draft,
                  metaProductRetailerId: event.target.value || null,
                })
              }
            >
              <option value="">Sin vincular</option>
              {metaProducts.map((item) => (
                <option key={item.retailer_id} value={item.retailer_id}>
                  {item.name} · {item.retailer_id}
                  {item.price ? ` · ${item.price} ${item.currency ?? ''}` : ''}
                </option>
              ))}
            </select>
            <small>
              {metaLoading
                ? 'Cargando productos del catálogo…'
                : metaError
                  ? `${metaError} Verifica META_CATALOG_ID y permisos en el servidor.`
                  : 'Vincula el artículo de Meta que corresponde a este producto. La sincronización del catálogo sigue siendo manual. La tarjeta de WhatsApp muestra el precio e imagen guardados en Meta; verifica que coincidan.'}
            </small>
            {draft.metaProductRetailerId &&
              !metaProducts.some(
                (item) => item.retailer_id === draft.metaProductRetailerId,
              ) && (
                <small>
                  El vínculo guardado no aparece en la lista actual de Meta.
                </small>
              )}
          </label>
          <label className="field-label">
            Tipo
            <select
              value={draft.kind}
              onChange={(event) =>
                setDraft({
                  ...draft,
                  kind: event.target.value as AgentMenuProduct['kind'],
                })
              }
            >
              <option value="regular">Producto</option>
              <option value="instant">Preparación inmediata</option>
              <option value="cake">Pastel</option>
            </select>
          </label>
          <div className="product-media-field">
            <div>
              <b>Fotos del producto</b>
              <small>
                Se enviará la primera foto cuando el cliente pida verla.
              </small>
            </div>
            <div className="product-media-grid">
              {(draft.mediaUrls ?? []).map((url, index) => (
                <div className="product-media-thumb" key={url}>
                  <img
                    src={url}
                    alt={`Foto ${index + 1} de ${draft.name || 'producto'}`}
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setDraft({
                        ...draft,
                        mediaUrls: (draft.mediaUrls ?? []).filter(
                          (_, itemIndex) => itemIndex !== index,
                        ),
                      })
                    }
                    aria-label={`Quitar foto ${index + 1}`}
                  >
                    <X size={13} />
                  </button>
                </div>
              ))}
              <label
                className={`product-media-add ${uploadingMedia ? 'uploading' : ''}`}
              >
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  disabled={
                    uploadingMedia || (draft.mediaUrls ?? []).length >= 8
                  }
                  onChange={(event) => {
                    void uploadMedia(event.currentTarget.files)
                    event.currentTarget.value = ''
                  }}
                />
                <ImageIcon size={19} />
                <span>{uploadingMedia ? 'Subiendo…' : 'Agregar foto'}</span>
              </label>
            </div>
            {mediaError && (
              <small className="product-media-error">{mediaError}</small>
            )}
          </div>
          {draft.kind === 'cake' && (
            <label className="drawer-check">
              <input
                type="checkbox"
                checked={draft.chocolateBreadAllowed}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    chocolateBreadAllowed: event.target.checked,
                  })
                }
              />{' '}
              Permitir pan de chocolate
            </label>
          )}
          <label className="drawer-check">
            <input
              type="checkbox"
              checked={draft.enabled}
              onChange={(event) =>
                setDraft({ ...draft, enabled: event.target.checked })
              }
            />{' '}
            Disponible para el agente
          </label>
        </div>
        <footer>
          {!isNew && (
            <button
              type="button"
              className="drawer-delete"
              onClick={() => onDelete(product.code)}
            >
              Eliminar producto
            </button>
          )}
          <button type="button" className="secondary-button" onClick={onClose}>
            Cancelar
          </button>
          <button
            type="button"
            className="primary-button"
            onClick={() => onSave(draft, product.code)}
          >
            Guardar producto
          </button>
        </footer>
      </aside>
    </div>
  )
}
