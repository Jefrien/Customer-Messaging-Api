const optOutPhrases = [
  'stop',
  'cancelar suscripcion',
  'cancelar promociones',
  'no quiero recibir promociones',
  'no quiero recibir ofertas',
  'no me mandes promociones',
  'no me mandes ofertas',
  'no me envies promociones',
  'no me envies ofertas',
  'deja de mandar promociones',
  'quitarme de la lista',
  'salirme de la lista',
];

export function customerRequestedMarketingOptOut(payload: unknown) {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return false;
  const text = (payload as Record<string, unknown>).text;
  if (typeof text !== 'object' || text === null || Array.isArray(text)) return false;
  const body = (text as Record<string, unknown>).body;
  if (typeof body !== 'string') return false;
  const normalized = body.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase().trim().replace(/\s+/g, ' ');
  return normalized === 'baja' || optOutPhrases.some((phrase) => normalized === phrase || normalized.startsWith(`${phrase} `));
}
