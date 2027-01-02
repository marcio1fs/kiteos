/**
 * Helpers puros de Ordens de Serviço: prazo de entrega e tempo parada.
 */

const DIA_MS = 24 * 60 * 60 * 1000;
const STATUS_ATIVOS = ['ABERTA', 'EM_EXECUCAO'];

function toDate(v: Date | string | null | undefined): Date | null {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(v);
  return isNaN(d.getTime()) ? null : d;
}

/** Dias inteiros entre duas datas (nunca negativo). */
export function diasEntre(
  desde: Date | string | null | undefined,
  ate: Date = new Date(),
): number {
  const d0 = toDate(desde);
  if (!d0) return 0;
  return Math.max(0, Math.floor((ate.getTime() - d0.getTime()) / DIA_MS));
}

export interface OsPrazoInput {
  predictedDeliveryAt?: Date | string | null;
  status: string;
}

/** OS ativa cuja previsão de entrega já passou. */
export function osAtrasada(os: OsPrazoInput, agora: Date = new Date()): boolean {
  if (!STATUS_ATIVOS.includes(os.status)) return false;
  const prazo = toDate(os.predictedDeliveryAt);
  return !!prazo && prazo.getTime() < agora.getTime();
}

/** Dias de atraso (0 quando não está atrasada). */
export function diasAtraso(os: OsPrazoInput, agora: Date = new Date()): number {
  if (!osAtrasada(os, agora)) return 0;
  return diasEntre(os.predictedDeliveryAt, agora);
}

/** Dias parada desde a última atualização (0 = movimentada hoje). */
export function diasParada(
  updatedAt: Date | string | null | undefined,
  agora: Date = new Date(),
): number {
  return diasEntre(updatedAt, agora);
}

/** Rótulo curto do prazo para badges da lista/detalhe. */
export function rotuloPrazo(os: OsPrazoInput, agora: Date = new Date()): string {
  const prazo = toDate(os.predictedDeliveryAt);
  if (!prazo) return '';
  if (osAtrasada(os, agora)) {
    const d = diasAtraso(os, agora);
    return d === 0 ? 'atrasada hoje' : `atrasada há ${d}d`;
  }
  if (!STATUS_ATIVOS.includes(os.status)) return '';
  const d = diasEntre(agora, prazo);
  if (prazo.getTime() < agora.getTime() + DIA_MS && prazo.getTime() >= agora.getTime()) {
    return 'entrega hoje';
  }
  return d <= 0 ? 'entrega hoje' : d === 1 ? 'entrega amanhã' : `entrega em ${d}d`;
}

/** Limites das fotos da OS (data URLs comprimidas no cliente). */
export const MAX_FOTOS_OS = 8;
export const MAX_FOTO_CHARS = 600_000;

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

/** Converte o campo `photos` (JSON) em lista de data URLs válidas. */
export function parsePhotos(v: string | string[] | null | undefined): string[] {
  if (!v) return [];
  let arr: unknown = v;
  if (typeof v === 'string') {
    try { arr = JSON.parse(v); } catch { return []; }
  }
  if (!Array.isArray(arr)) return [];
  return arr.filter((x): x is string => typeof x === 'string' && x.startsWith('data:image/'));
}

/** Troco em dinheiro: recebido - devido (negativo = falta receber). */
export function calcularTroco(valorDevido: number, valorRecebido: number): number {
  return round2((Number(valorRecebido) || 0) - (Number(valorDevido) || 0));
}

/** Vencimento da parcela `idx` (0-based): hoje + idx*30 dias, como no PDV. */
export function vencimentoParcela(base: Date, idx: number): Date {
  return new Date(base.getTime() + Math.max(0, idx) * 30 * 24 * 60 * 60 * 1000);
}
