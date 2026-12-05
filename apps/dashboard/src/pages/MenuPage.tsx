import type { Dispatch, FormEvent, SetStateAction } from 'react'
import {
  BookOpen,
  Check,
  Image as ImageIcon,
  Package,
  Pencil,
  Plus,
  ShieldCheck,
} from 'lucide-react'
import type { AgentConfiguration, AgentMenuProduct } from '../lib/api'
import { EmptyState } from '../components/EmptyState'
import { MenuProductDrawer } from '../components/MenuProductDrawer'

interface MenuPageProps {
  configuration: AgentConfiguration | null
  configurationDraft: AgentConfiguration | null
  setConfigurationDraft: Dispatch<SetStateAction<AgentConfiguration | null>>
  loading: boolean
  saving: boolean
  dirty: boolean
  categoryFilter: string
  onCategoryFilterChange: (category: string) => void
  newCategoryName: string
  onNewCategoryNameChange: (name: string) => void
  productEditor: AgentMenuProduct | null
  onProductEditorChange: (product: AgentMenuProduct | null) => void
  onAddCategory: (event: FormEvent) => void
  onRenameCategory: (currentName: string, nextName: string) => boolean
  onDeleteCategory: (category: string) => void
  onCreateProduct: () => void
  onSaveProduct: (product: AgentMenuProduct, originalCode: string) => void
  onDeleteProduct: (code: string) => void
  onPublish: () => void
  onUpload: (file: File) => Promise<string>
}

export function MenuPage(props: MenuPageProps) {
  const {
    configuration,
    configurationDraft,
    setConfigurationDraft,
    loading,
    saving,
    dirty,
    categoryFilter,
    onCategoryFilterChange,
    newCategoryName,
    onNewCategoryNameChange,
    productEditor,
    onProductEditorChange,
    onAddCategory,
    onRenameCategory,
    onDeleteCategory,
    onCreateProduct,
    onSaveProduct,
    onDeleteProduct,
    onPublish,
    onUpload,
  } = props
  return (
    <section className="page-workspace menu-page">
      <header className="page-heading">
        <div>
          <span className="eyebrow">CATÁLOGO DEL NEGOCIO</span>
          <h1>Productos</h1>
          <p>
            Organiza productos, precios y categorías para el agente y los
            pedidos.
          </p>
        </div>
        {configuration != null && (
          <div className="version-badge">
            <span>PUBLICADO</span>
            <b>v{configuration.version}</b>
          </div>
        )}
      </header>
      {loading || configurationDraft == null || configuration == null ? (
        <div className="page-loading">Cargando productos…</div>
      ) : (
        <div className="menu-layout">
          <div className="menu-main">
            <section className="settings-section">
              <div className="settings-section-title">
                <div className="settings-icon violet">
                  <ImageIcon size={17} />
                </div>
                <div>
                  <h2>Imagen del menú</h2>
                  <p>
                    Se envía por WhatsApp cuando el cliente solicita el menú.
                  </p>
                </div>
              </div>
              <label className="field-label">
                URL HTTPS
                <input
                  type="url"
                  value={configurationDraft.menuImageUrl ?? ''}
                  onChange={(event) =>
                    setConfigurationDraft({
                      ...configurationDraft,
                      menuImageUrl: event.target.value || null,
                    })
                  }
                  placeholder="https://…"
                />
              </label>
              {configurationDraft.menuImageUrl && (
                <img
                  className="menu-cover-preview"
                  src={configurationDraft.menuImageUrl}
                  alt="Vista previa del menú oficial"
                />
              )}
            </section>
            <section className="settings-section category-management">
              <div className="settings-section-title">
                <div className="settings-icon gold">
                  <BookOpen size={17} />
                </div>
                <div>
                  <h2>Categorías</h2>
                  <p>
                    Edita el nombre aquí; se actualizará en los productos
                    asignados.
                  </p>
                </div>
                <span className="menu-count">
                  {configurationDraft.menuCategories.length}
                </span>
              </div>
              <form
                className="category-add-form"
                onSubmit={(event) => void onAddCategory(event)}
              >
                <input
                  aria-label="Nueva categoría"
                  maxLength={80}
                  value={newCategoryName}
                  onChange={(event) =>
                    onNewCategoryNameChange(event.target.value)
                  }
                  placeholder="Ej. Temporada"
                  required
                />
                <button className="secondary-button" type="submit">
                  <Plus size={14} /> Agregar categoría
                </button>
              </form>
              <div className="category-list">
                {configurationDraft.menuCategories.map((category) => {
                  const count = configurationDraft.menuItems.filter(
                    (product) => product.category === category,
                  ).length
                  return (
                    <div className="category-row" key={category}>
                      <input
                        aria-label={`Nombre de categoría ${category}`}
                        defaultValue={category}
                        maxLength={80}
                        onBlur={(event) => {
                          const input = event.currentTarget
                          if (!onRenameCategory(category, input.value)) {
                            input.value = category
                          }
                        }}
                      />
                      <span>{count} productos</span>
                      <button
                        type="button"
                        className="menu-remove"
                        disabled={
                          count > 0 ||
                          configurationDraft.menuCategories.length <= 1
                        }
                        title={
                          count > 0
                            ? 'Mueve primero los productos a otra categoría'
                            : 'Eliminar categoría'
                        }
                        onClick={() => onDeleteCategory(category)}
                      >
                        Eliminar
                      </button>
                    </div>
                  )
                })}
              </div>
            </section>
            <section className="settings-section products-section">
              <div className="settings-section-title">
                <div className="settings-icon">
                  <Package size={17} />
                </div>
                <div>
                  <h2>Lista de productos</h2>
                  <p>
                    Abre un producto para cambiar sus datos y disponibilidad.
                  </p>
                </div>
                <span className="menu-count">
                  {configurationDraft.menuItems.length}
                </span>
              </div>
              <div className="product-toolbar">
                <label className="field-label">
                  Categoría
                  <select
                    value={categoryFilter}
                    onChange={(event) =>
                      onCategoryFilterChange(event.target.value)
                    }
                  >
                    <option value="all">Todas las categorías</option>
                    {configurationDraft.menuCategories.map((category) => (
                      <option key={category}>{category}</option>
                    ))}
                  </select>
                </label>
                <button
                  className="primary-button"
                  type="button"
                  disabled={configurationDraft.menuItems.length >= 200}
                  onClick={onCreateProduct}
                >
                  <Plus size={15} />
                  Agregar producto
                </button>
              </div>
              <div className="product-grid">
                {configurationDraft.menuItems
                  .filter(
                    (product) =>
                      categoryFilter === 'all' ||
                      product.category === categoryFilter,
                  )
                  .map((product) => (
                    <button
                      type="button"
                      className={`product-card ${product.enabled ? '' : 'disabled'}`}
                      key={product.code}
                      onClick={() => onProductEditorChange({ ...product })}
                    >
                      <span className="product-card-category">
                        {product.category}
                      </span>
                      <strong>{product.name}</strong>
                      <b>Q{product.price}</b>
                      <span className="product-card-meta">
                        {product.kind === 'cake'
                          ? 'Pastel'
                          : product.kind === 'instant'
                            ? 'Preparación inmediata'
                            : 'Producto'}{' '}
                        · {product.enabled ? 'Disponible' : 'Desactivado'} ·{' '}
                        {product.metaProductRetailerId
                          ? 'Vinculado a Meta'
                          : 'Sin vínculo Meta'}
                      </span>
                      <span className="product-card-edit">
                        <Pencil size={13} /> Editar
                      </span>
                    </button>
                  ))}
                {configurationDraft.menuItems.length === 0 && (
                  <EmptyState
                    icon={Package}
                    title="Sin productos"
                    detail="Agrega un producto para empezar a organizar el catálogo."
                  />
                )}
              </div>
            </section>
            <div className="publish-bar menu-publish">
              <span>
                <ShieldCheck size={15} /> Publicar aplica los cambios al agente
                y a los pedidos.
              </span>
              <button
                type="button"
                className="primary-button"
                disabled={saving || !dirty}
                onClick={() => void onPublish()}
              >
                {saving ? 'Publicando…' : 'Guardar y publicar'}
                <Check size={16} />
              </button>
            </div>
          </div>
        </div>
      )}
      {productEditor != null && configurationDraft != null && (
        <MenuProductDrawer
          key={productEditor.code || 'new-product'}
          product={productEditor}
          categories={configurationDraft.menuCategories}
          onSave={onSaveProduct}
          onDelete={onDeleteProduct}
          onClose={() => onProductEditorChange(null)}
          onUpload={onUpload}
        />
      )}
    </section>
  )
}
