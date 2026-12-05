import { X } from "lucide-react";

export function ImagePreviewDialog({
  imageUrl,
  onClose,
}: {
  imageUrl: string;
  onClose: () => void;
}) {
  return (
    <div className="image-dialog-backdrop" onClick={onClose}>
      <section
        className="image-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Vista previa de imagen"
        onClick={(event) => event.stopPropagation()}
      >
        <button
          type="button"
          className="image-dialog-close"
          onClick={onClose}
          aria-label="Cerrar imagen"
        >
          <X size={20} />
        </button>
        <img src={imageUrl} alt="Imagen del mensaje ampliada" />
      </section>
    </div>
  );
}
