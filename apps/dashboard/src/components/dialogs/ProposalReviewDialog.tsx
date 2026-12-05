import { Check, X } from "lucide-react";
import type {
  AgentConfiguration,
  AgentConfigurationInput,
} from "../../lib/api";
import { configurationProposalChanges } from "../../lib/configuration-diff";

interface ProposalReviewDialogProps {
  current: AgentConfiguration;
  proposal: AgentConfigurationInput;
  saving: boolean;
  onClose: () => void;
  onDiscard: () => void;
  onApprove: () => void;
}

export function ProposalReviewDialog({
  current,
  proposal,
  saving,
  onClose,
  onDiscard,
  onApprove,
}: ProposalReviewDialogProps) {
  const changes = configurationProposalChanges(current, proposal);
  return (
    <div className="modal-backdrop proposal-review-backdrop" onClick={onClose}>
      <section
        className="proposal-review-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="proposal-review-title"
        onClick={(event) => event.stopPropagation()}
      >
        <header>
          <div>
            <span className="eyebrow">REVISIÓN DE CAMBIOS</span>
            <h2 id="proposal-review-title">Propuesta del asistente</h2>
            <p>
              Revisa lo que cambiará en la versión {current.version + 1} antes
              de publicarla.
            </p>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Cerrar">
            <X size={18} />
          </button>
        </header>
        <div className="proposal-change-list">
          {changes.map((change, index) => (
            <article
              className="proposal-change"
              key={`${change.label}-${index}`}
            >
              <b>{change.label}</b>
              <div>
                <span>Actual</span>
                <pre>{change.before}</pre>
              </div>
              <div>
                <span>Propuesto</span>
                <pre>{change.after}</pre>
              </div>
            </article>
          ))}
          {changes.length === 0 && <p>No hay cambios para publicar.</p>}
        </div>
        <footer>
          <button type="button" className="secondary-button" onClick={onClose}>
            Seguir editando
          </button>
          <button
            type="button"
            className="secondary-button"
            onClick={onDiscard}
          >
            Descartar propuesta
          </button>
          <button
            type="button"
            className="primary-button"
            disabled={saving || changes.length === 0}
            onClick={onApprove}
          >
            {saving ? "Publicando…" : "Aprobar y publicar"}
            <Check size={15} />
          </button>
        </footer>
      </section>
    </div>
  );
}
