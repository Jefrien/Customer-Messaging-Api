import type { PipelineLostReason, PipelineStage } from './api';

export const pipelineStages: Array<{ id: PipelineStage; label: string }> = [
  { id: 'IN_PROGRESS', label: 'En conversación' },
  { id: 'QUOTED', label: 'Cotización enviada' },
  { id: 'WAITING_CUSTOMER', label: 'Esperando respuesta' },
  { id: 'ORDER_DRAFT', label: 'Pedido en borrador' },
  { id: 'WON', label: 'Ganado / registrado' },
  { id: 'LOST', label: 'Perdido' },
  { id: 'PERSONAL', label: 'Personal / Familiar' },
];

export const pipelineLostReasons: Array<{ id: PipelineLostReason; label: string }> = [
  { id: 'NO_RESPONSE', label: 'Dejó de responder' },
  { id: 'PRICE', label: 'Precio' },
  { id: 'DATE_UNAVAILABLE', label: 'Fecha no disponible' },
  { id: 'BOUGHT_ELSEWHERE', label: 'Compró en otro lugar' },
  { id: 'NOT_INTERESTED', label: 'Ya no le interesa' },
  { id: 'OTHER', label: 'Otro motivo' },
];
