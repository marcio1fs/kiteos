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
