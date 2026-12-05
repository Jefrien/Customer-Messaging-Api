import { X } from "lucide-react";
import type { PipelineLostReason } from "../../lib/api";
import { pipelineLostReasons } from "../../lib/pipeline-metadata";

interface PipelineLostDialogProps {
  reason: PipelineLostReason;
  onReasonChange: (reason: PipelineLostReason) => void;
  onConfirm: () => void;
  onClose: () => void;
}

export function PipelineLostDialog({
  reason,
  onReasonChange,
  onConfirm,
  onClose,
}: PipelineLostDialogProps) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <section
        className="contact-modal pipeline-lost-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pipeline-lost-title"
        onClick={(event) => event.stopPropagation()}
      >
        <header>
          <div>
            <span className="eyebrow">PIPELINE</span>
            <h2 id="pipeline-lost-title">Marcar como perdido</h2>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Cerrar">
            <X size={18} />
          </button>
        </header>
        <p>El motivo se guardará como nota interna para el equipo.</p>
        <label className="field-label">
          Motivo
          <select
            value={reason}
            onChange={(event) =>
              onReasonChange(event.target.value as PipelineLostReason)
            }
          >
            {pipelineLostReasons.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <footer>
          <button className="secondary-button" onClick={onClose}>
            Cancelar
          </button>
          <button className="primary-button" onClick={onConfirm}>
            Confirmar
          </button>
        </footer>
      </section>
    </div>
  );
}
