/**
 * Split payment (Fase 2 — EC 132/2023, art. 36 da LC 214/2025).
 *
 * Recolhimento dos tributos (IBS/CBS/IS) destacado no momento da liquidação
 * financeira da operação B2B via Pix ou boleto: o adquirente/instituição
 * separa o valor dos tributos do valor líquido repassado ao fornecedor.
 *
 * Cronograma oficial (RFB/CGIBS, dez/2026): implantação gradual e
 * **facultativa** a partir de 2027, inicialmente só B2B via Pix/boleto —
 * fora da 1ª etapa: pessoa física, cartões e MEI. A obrigatoriedade B2B
 * depende de ato conjunto (sem data oficial até o fim de 2026).
 *
 * Este módulo calcula apenas a **simulação/registro**: quanto seria
 * separado de tributos e quanto é o líquido — não executa nenhum repasse.
 */

import { parametrosPorCompetencia, round2 } from './reforma-tributaria';

export type MetodoSplit = 'PIX' | 'BOLETO';

export interface SplitPagamentoInput {
  /** Valor total recebido (bruto) */
  valorTotal: number;
  /** IBS + CBS + IS destacados no documento fiscal */
  valorIbsCbsIs: number;
  /** Método de pagamento: PIX, BOLETO, CARTAO, DINHEIRO... */
  metodoPagamento: string | null | undefined;
  /** CPF/CNPJ do pagador (cliente) — B2B exige CNPJ */
  documentoCliente: string | null | undefined;
  competencia: Date | string;
}

export interface SplitPagamentoResultado {
  /** true quando o split se aplica (B2B + Pix/boleto + fase de cobrança) */
  aplicavel: boolean;
  /** true quando não se aplica mas a operação é B2B (motivo não-Pix/cartão etc.) */
  fase: string;
  motivo: string;
  /** Valor separado para tributos (IBS/CBS/IS) */
  valorSplit: number;
  /** Valor líquido recebido pelo fornecedor */
  valorLiquido: number;
}

function metodosSplit(metodo: string | null | undefined): MetodoSplit | null {
  const m = (metodo || '').toUpperCase();
  if (m === 'PIX') return 'PIX';
  if (m === 'BOLETO' || m.includes('BOLETO')) return 'BOLETO';
  return null;
}

/**
 * Calcula o split payment de um recebimento.
 *
 * Regras (1ª etapa, facultativa):
 * - só operações **B2B** (cliente com CNPJ) — PF fora;
 * - só **Pix ou boleto** — cartões/dinheiro fora;
 * - só a partir de **1º/3/2027** (início da cobrança CBS/IBS);
 * - valor separado = IBS+CBS+IS destacados, limitado ao total;
 * - proporcional em parcelas: usar `splitParcela`.
 */
export function calcularSplitPagamento(input: SplitPagamentoInput): SplitPagamentoResultado {
  const total = round2(Number(input.valorTotal) || 0);
  const parametros = parametrosPorCompetencia(input.competencia);
  const base = {
    aplicavel: false,
    fase: parametros.fase,
    valorSplit: 0,
    valorLiquido: total,
  };

  const data = typeof input.competencia === 'string' ? new Date(input.competencia) : input.competencia;
  const inicioCobranca = Date.UTC(2027, 2, 1); // 1º/3/2027
  if (isNaN(data.getTime()) || data.getTime() < inicioCobranca) {
    return { ...base, motivo: 'Split payment começa com a cobrança em 1º/3/2027 — ainda não se aplica.' };
  }

  const metodo = metodosSplit(input.metodoPagamento);
  if (!metodo) {
    return { ...base, motivo: 'Método fora da 1ª etapa do split (apenas Pix e boleto B2B).' };
  }

  const documento = (input.documentoCliente || '').replace(/\D/g, '');
  if (documento.length !== 14) {
    return { ...base, motivo: 'Split payment da 1ª etapa é apenas B2B (cliente com CNPJ).' };
  }

  const tributos = round2(Number(input.valorIbsCbsIs) || 0);
  if (tributos <= 0) {
    return { ...base, motivo: 'Sem IBS/CBS/IS destacados no documento — nada a separar.' };
  }

  const valorSplit = round2(Math.min(tributos, total));
  return {
    aplicavel: true,
    fase: parametros.fase,
    motivo: `Split facultativo B2B via ${metodo}: tributos separados na liquidação.`,
    valorSplit,
    valorLiquido: round2(total - valorSplit),
  };
}

/**
 * Valor de tributos separado em uma parcela proporcional do recebimento
 * (ex.: duplicata/boleto parcial) — rateio pelo valor da parcela.
 */
export function splitParcela(input: {
  valorParcela: number;
  valorTotal: number;
  valorSplitTotal: number;
}): number {
  const total = Number(input.valorTotal) || 0;
  if (total <= 0) return 0;
  return round2((Number(input.valorSplitTotal) || 0) * ((Number(input.valorParcela) || 0) / total));
}
