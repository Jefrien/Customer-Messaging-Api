import type { FormEvent } from "react";
import { X } from "lucide-react";
import type { Conversation } from "../../lib/api";
import { Button } from "../ui/button";

interface ContactNameDialogProps {
  conversation: Conversation;
  value: string;
  saving: boolean;
  onChange: (value: string) => void;
  onSave: (event: FormEvent) => void;
  onClose: () => void;
}

export function ContactNameDialog({
  conversation,
  value,
  saving,
  onChange,
  onSave,
  onClose,
}: ContactNameDialogProps) {
  const placeholder =
    conversation.metaName ||
    conversation.peerPhone ||
    conversation.peerUserId ||
    "Nombre del contacto";

  return (
    <div className="drawer-backdrop name-editor-backdrop" onClick={onClose}>
      <section
        className="name-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="name-dialog-title"
        onClick={(event) => event.stopPropagation()}
      >
        <header>
          <div>
            <span className="eyebrow">CONTACTO</span>
            <h2 id="name-dialog-title">Editar nombre</h2>
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={onClose}
            aria-label="Cerrar"
          >
            <X size={19} />
          </Button>
        </header>
        <p>El cambio será visible para todos tus administradores.</p>
        <form onSubmit={onSave}>
          <label>
            Nombre visible
            <input
              autoFocus
              maxLength={160}
              value={value}
              onChange={(event) => onChange(event.target.value)}
              placeholder={placeholder}
            />
          </label>
          <small>
            {conversation.metaName
              ? `Nombre de WhatsApp: ${conversation.metaName}`
              : "Meta no envió un nombre de perfil."}{" "}
            Deja el campo vacío para volver al nombre de WhatsApp o número.
          </small>
          <div className="name-dialog-actions">
            <Button variant="ghost" type="button" onClick={onClose}>
              Cancelar
            </Button>
            <Button disabled={saving}>
              {saving ? "Guardando…" : "Guardar nombre"}
            </Button>
          </div>
        </form>
      </section>
    </div>
  );
}
