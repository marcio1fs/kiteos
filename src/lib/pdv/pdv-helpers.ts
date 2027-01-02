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
  MERCADO_PAGO: 'Pix (Mercado Pago)',
};

/** Rótulo amigável da forma de pagamento (fallback: o próprio código). */
export function rotuloPagamento(metodo?: string | null): string {
  if (!metodo) return 'A prazo';
  return ROTULO_PAGAMENTO[metodo] || metodo;
}

/** Parcelas do cartão: divide em centavos iguais; a última absorve o resto. */
export function calcularParcelas(total: number, n: number): number[] {
  const qtd = Math.min(12, Math.max(1, Math.floor(Number(n) || 1)));
  const t = round2(Math.max(0, total || 0));
  if (qtd === 1) return [t];
  const base = round2(t / qtd);
  const parcelas = Array.from({ length: qtd }, () => base);
  parcelas[qtd - 1] = round2(t - base * (qtd - 1));
  return parcelas;
}

export interface LimiteFiado {
  excede: boolean;
  /** Quanto ainda pode vender a prazo (null = sem limite configurado). */
  disponivel: number | null;
}

/** Valida o limite de fiado: em aberto + nova venda não pode passar do limite. */
export function validarLimiteFiado(
  emAberto: number,
  novaVenda: number,
  limite: number | null | undefined,
): LimiteFiado {
  if (limite === null || limite === undefined) {
    return { excede: false, disponivel: null };
  }
  const aberto = round2(Math.max(0, emAberto || 0));
  const disponivel = round2(Math.max(0, limite - aberto));
  return {
    excede: round2(aberto + Math.max(0, novaVenda || 0)) > limite,
    disponivel,
  };
}

/** Rótulo da venda em espera (nome do cliente ou horário). */
export function montarRotuloEspera(
  nomeCliente: string | null | undefined,
  quando: Date,
): string {
  const nome = (nomeCliente || '').trim();
  if (nome) return nome;
  const hh = String(quando.getHours()).padStart(2, '0');
  const mm = String(quando.getMinutes()).padStart(2, '0');
  return `Venda das ${hh}:${mm}`;
}
