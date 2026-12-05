import type { PipelineLostReason } from "../../lib/api";
import { lostReasons } from "../../lib/pipeline-metadata";
import { Button } from "../ui/button";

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
    <div className="drawer-backdrop" onClick={onClose}>
      <section
        className="pipeline-reason-dialog"
        role="dialog"
        aria-modal="true"
        onClick={(event) => event.stopPropagation()}
      >
        <h2>Marcar como perdido</h2>
        <p>Este motivo solo lo verá el equipo.</p>
        <label>
          Motivo
          <select
            value={reason}
            onChange={(event) =>
              onReasonChange(event.target.value as PipelineLostReason)
            }
          >
            {lostReasons.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <footer>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={onConfirm}>Confirmar</Button>
        </footer>
      </section>
    </div>
  );
}
