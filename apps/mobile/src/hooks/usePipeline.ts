import { useCallback, useEffect, useState } from "react";
import {
  api,
  type PipelineCard,
  type PipelineLostReason,
  type PipelineStage,
} from "../lib/api";
import { stages } from "../lib/pipeline-metadata";

interface UsePipelineOptions {
  enabled: boolean;
  selectedId: string | null;
  refreshConversations: () => Promise<void>;
  refreshSelectedConversation: (id: string) => Promise<void>;
  onError: (message: string) => void;
  onNotice: (message: string) => void;
}

export function usePipeline({
  enabled,
  selectedId,
  refreshConversations,
  refreshSelectedConversation,
  onError,
  onNotice,
}: UsePipelineOptions) {
  const [items, setItems] = useState<PipelineCard[]>([]);
  const [loading, setLoading] = useState(false);
  const [hasMore, setHasMore] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const result = await api.pipeline();
      setItems(result.items);
      setHasMore(result.hasMore);
    } catch (reason) {
      onError(
        reason instanceof Error
          ? reason.message
          : "No se pudo cargar el pipeline",
      );
    } finally {
      setLoading(false);
    }
  }, [onError]);

  useEffect(() => {
    if (enabled) void refresh();
  }, [enabled, refresh]);

  const move = useCallback(
    async (
      id: string,
      stage: PipelineStage,
      reason: PipelineLostReason | null = null,
    ) => {
      try {
        await api.movePipeline(id, stage, reason);
        await Promise.all([refresh(), refreshConversations()]);
        if (selectedId === id) await refreshSelectedConversation(id);
        onNotice(
          `Conversación movida a ${stages.find((item) => item.id === stage)?.label ?? stage}`,
        );
      } catch (reason) {
        onError(
          reason instanceof Error
            ? reason.message
            : "No se pudo mover la conversación",
        );
      }
    },
    [
      onError,
      onNotice,
      refresh,
      refreshConversations,
      refreshSelectedConversation,
      selectedId,
    ],
  );

  const remove = useCallback(
    async (card: PipelineCard) => {
      if (
        !window.confirm(
          `¿Quitar a ${card.displayName} del pipeline? La conversación y sus mensajes se conservarán.`,
        )
      )
        return;
      try {
        await api.deletePipeline(card.id);
        await Promise.all([refresh(), refreshConversations()]);
        onNotice("Oportunidad quitada del pipeline");
      } catch (reason) {
        onError(
          reason instanceof Error
            ? reason.message
            : "No se pudo quitar del pipeline",
        );
      }
    },
    [onError, onNotice, refresh, refreshConversations],
  );

  return { items, loading, hasMore, refresh, move, remove };
}
