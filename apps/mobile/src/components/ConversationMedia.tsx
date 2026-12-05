import { useEffect, useRef, useState } from 'react'
import type { ConversationMessage } from '../lib/api'
import { api } from '../lib/api'
import { mediaDetails } from '../lib/presentation'

interface ConversationMediaProps {
  conversationId: string
  message: ConversationMessage
  onOpenImage: (src: string) => void
}

export function ConversationMedia({
  conversationId,
  message,
  onOpenImage,
}: ConversationMediaProps) {
  const mediaRef = useRef<HTMLDivElement>(null)
  const [src, setSrc] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  const [visible, setVisible] = useState(false)
  const details = mediaDetails(message)

  useEffect(() => {
    if (visible || !mediaRef.current) return
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setVisible(true)
          observer.disconnect()
        }
      },
      { rootMargin: '300px' },
    )
    observer.observe(mediaRef.current)
    return () => observer.disconnect()
  }, [visible])

  useEffect(() => {
    if (!visible) return
    let active = true
    let objectUrl: string | undefined
    setLoading(true)
    setFailed(false)
    setSrc(details.link)
    if (details.link) setLoading(false)
    else if (!details.id) {
      setLoading(false)
      setFailed(true)
    } else {
      void api
        .mediaBlob(conversationId, message.wamid)
        .then((blob) => {
          if (!active) return
          objectUrl = URL.createObjectURL(blob)
          setSrc(objectUrl)
        })
        .catch(() => {
          if (active) setFailed(true)
        })
        .finally(() => {
          if (active) setLoading(false)
        })
    }
    return () => {
      active = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [conversationId, message.wamid, details.id, details.link, retry, visible])

  if (!visible || loading)
    return (
      <div ref={mediaRef} className="media-loading">
        {visible
          ? `Cargando ${message.type === 'audio' ? 'audio' : 'imagen'}…`
          : 'Medio de WhatsApp'}
      </div>
    )
  if (failed || !src)
    return (
      <button
        className="media-failed"
        onClick={() => setRetry((count) => count + 1)}
      >
        No se pudo cargar · Reintentar
      </button>
    )
  if (message.type === 'audio')
    return (
      <div className="media-audio">
        <audio controls preload="metadata" src={src}>
          Tu dispositivo no puede reproducir este audio.
        </audio>
      </div>
    )
  return (
    <div className="media-image-wrap">
      <button
        type="button"
        className="media-image-button"
        onClick={() => onOpenImage(src)}
        aria-label="Ampliar imagen"
      >
        <img
          className="media-image"
          src={src}
          alt={details.caption || 'Imagen de WhatsApp'}
          referrerPolicy="no-referrer"
        />
      </button>
      {details.caption && <p className="media-caption">{details.caption}</p>}
    </div>
  )
}
