import { useEffect, useState } from 'react'
import { FileText } from 'lucide-react'
import { api, type ConversationMessage } from '../lib/api'

export function ConversationMedia({
  conversationId,
  message,
  onOpenImage,
  onImageLoad,
}: {
  conversationId: string
  message: ConversationMessage
  onOpenImage: (url: string) => void
  onImageLoad: () => void
}) {
  const [url, setUrl] = useState('')
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    let objectUrl = ''
    const media = message.payload[message.type]
    const publicLink =
      typeof media === 'object' && media !== null && !Array.isArray(media)
        ? (media as Record<string, unknown>).link
        : undefined
    if (typeof publicLink === 'string' && publicLink.startsWith('https://')) {
      setUrl(publicLink)
      setFailed(false)
      return () => {
        active = false
      }
    }
    void api
      .mediaBlob(conversationId, message.wamid)
      .then((blob) => {
        objectUrl = URL.createObjectURL(blob)
        if (active) setUrl(objectUrl)
      })
      .catch(() => {
        if (active) setFailed(true)
      })
    return () => {
      active = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [conversationId, message.wamid])
  if (failed)
    return <div className="media-fallback">No se pudo cargar el archivo</div>
  if (!url) return <div className="media-fallback">Cargando medio…</div>
  if (message.type === 'audio')
    return (
      <audio className="audio-player" controls preload="metadata" src={url} />
    )
  if (message.type === 'image')
    return (
      <button
        className="image-preview-button"
        type="button"
        onClick={() => onOpenImage(url)}
        aria-label="Ver imagen en grande"
      >
        <img
          className="message-image"
          src={url}
          alt="Imagen enviada por WhatsApp"
          onLoad={onImageLoad}
        />
      </button>
    )
  return (
    <a className="file-link" href={url} target="_blank" rel="noreferrer">
      <FileText size={16} /> Abrir archivo
    </a>
  )
}
