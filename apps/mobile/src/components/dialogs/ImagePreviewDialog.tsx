import { X } from "lucide-react";

interface ImagePreviewDialogProps {
  imageUrl: string;
  onClose: () => void;
}

export function ImagePreviewDialog({
  imageUrl,
  onClose,
}: ImagePreviewDialogProps) {
  return (
    <div
      className="image-preview-backdrop"
      role="presentation"
      onClick={onClose}
    >
      <section
        className="image-preview-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Imagen del mensaje ampliada"
        onClick={(event) => event.stopPropagation()}
      >
        <button
          type="button"
          className="image-preview-close"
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
