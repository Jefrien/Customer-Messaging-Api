import type { HandleConversationEvent } from '../conversations/conversation-event.ts';
import { resolveConversationIdentity } from '../conversations/conversation-scope.ts';
import type { WhatsAppMediaLibrary } from './media-library.ts';

function mediaIdFromPayload(payload: unknown, type: 'image' | 'audio'): string | undefined {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return;
  const media = (payload as Record<string, unknown>)[type];
  if (typeof media !== 'object' || media === null || Array.isArray(media)) return;
  const id = (media as Record<string, unknown>).id;
  return typeof id === 'string' ? id : undefined;
}

export function createMediaCachingEventHandler(
  save: HandleConversationEvent,
  media: WhatsAppMediaLibrary,
  onCacheFailure: (context: { wamid: string; type: 'image' | 'audio' }) => void,
): HandleConversationEvent {
  return async (event) => {
    await save(event);
    if (event.kind !== 'message' || (event.message.type !== 'image' && event.message.type !== 'audio')) return;
    const identity = resolveConversationIdentity(event.message);
    const mediaId = mediaIdFromPayload(event.message.payload, event.message.type);
    if (!identity || !mediaId) return;

    void media.get(identity, mediaId, event.message.type)
      .then((cached) => { if (!cached) onCacheFailure({ wamid: event.message.id, type: event.message.type as 'image' | 'audio' }); })
      .catch(() => onCacheFailure({ wamid: event.message.id, type: event.message.type as 'image' | 'audio' }));
  };
}
