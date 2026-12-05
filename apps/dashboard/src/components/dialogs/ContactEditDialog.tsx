import type { FormEvent } from "react";
import { X } from "lucide-react";
import type { Conversation } from "../../lib/api";

interface ContactEditDialogProps {
  conversation: Conversation;
  name: string;
  saving: boolean;
  onNameChange: (name: string) => void;
  onSave: (event: FormEvent) => void;
  onClose: () => void;
}

export function ContactEditDialog({
  conversation,
  name,
  saving,
  onNameChange,
  onSave,
  onClose,
}: ContactEditDialogProps) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <section
        className="contact-modal"
        role="dialog"
        aria-modal="true"
        onClick={(event) => event.stopPropagation()}
      >
        <header>
          <div>
            <span className="eyebrow">CONTACTO</span>
            <h2>Editar nombre</h2>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Cerrar">
            <X size={18} />
          </button>
        </header>
        <p>
          El nombre personalizado será visible para todos los administradores.
        </p>
        <form onSubmit={onSave}>
          <label className="field-label">
            Nombre visible
            <input
              autoFocus
              maxLength={160}
              value={name}
              onChange={(event) => onNameChange(event.target.value)}
              placeholder={
                conversation.metaName ||
                conversation.peerPhone ||
                "Nombre del contacto"
              }
            />
          </label>
          <small>
            {conversation.metaName
              ? `Nombre de WhatsApp: ${conversation.metaName}`
              : "No hay nombre de perfil de WhatsApp."}{" "}
            Vacía el campo para volver al nombre o número original.
          </small>
          <footer>
            <button
              type="button"
              className="secondary-button"
              onClick={onClose}
            >
              Cancelar
            </button>
            <button className="primary-button" disabled={saving}>
              {saving ? "Guardando…" : "Guardar nombre"}
            </button>
          </footer>
        </form>
      </section>
    </div>
  );
}
