/**
 * Helpers puros do PDV (repassada da tela de venda):
 * desconto com travas, cálculo de troco e rótulos de pagamento.
 */

export function round2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

/** Desconto efetivo: PERCENT preso a 0–100% e VALUE preso ao subtotal. */
export function calcularDescontoPDV(
  subtotal: number,
  desconto: number,
  tipo: 'VALUE' | 'PERCENT',
): number {
  const base = Math.max(0, subtotal || 0);
  const bruto = Math.max(0, desconto || 0);
  if (tipo === 'PERCENT') {
    return round2((base * Math.min(100, bruto)) / 100);
  }
  return round2(Math.min(base, bruto));
}

export interface TrocoPDV {
  /** Valor a devolver ao cliente (recebido > total). */
  troco: number;
  /** Quanto falta para completar o total (recebido < total). */
  falta: number;
}

/** Troco para pagamento em dinheiro; recebido inválido/0 conta como falta total. */
export function calcularTroco(total: number, recebido: number): TrocoPDV {
  const t = round2(Math.max(0, total || 0));
  const r = round2(Math.max(0, Number.isFinite(recebido) ? recebido : 0));
  return {
    troco: round2(Math.max(0, r - t)),
    falta: round2(Math.max(0, t - r)),
  };
}

export const ROTULO_PAGAMENTO: Record<string, string> = {
  DINHEIRO: 'Dinheiro',
  PIX: 'PIX',
  CARTAO: 'Cartão',
  BOLETO: 'Boleto',
};

/** Rótulo amigável da forma de pagamento (fallback: o próprio código). */
export function rotuloPagamento(metodo?: string | null): string {
  if (!metodo) return 'A prazo';
  return ROTULO_PAGAMENTO[metodo] || metodo;
}
