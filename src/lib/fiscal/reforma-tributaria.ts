/**
 * Reforma Tributária do Consumo — EC 132/2023, LC 214/2025 e LC 227/2026.
 *
 * Constantes e helpers de IBS/CBS/IS conforme a NT 2025.002-RTC (NF-e/NFC-e)
 * e o padrão nacional de NFS-e.
 *
 * Fase 0 (esta etapa): cadastro fiscal (CST + cClassTrib + alíquotas),
 * regime tributário da oficina e leitura do grupo IBSCBS na importação de XML.
 * O motor de emissão (autorização SEFAZ) e o split payment são fases seguintes
 * — ver docs/levantamento-fiscal-reforma-tributaria.md.
 */

// ============================================================================
// Regime tributário da oficina (CRT do emitente)
// ============================================================================

export type RegimeTributario =
  | 'SIMPLES_NACIONAL'
  | 'SIMPLES_EXCESSO_SUBLIMITE'
  | 'REGIME_NORMAL';

export interface RegimeTributarioInfo {
  value: RegimeTributario;
  crt: string;
  label: string;
}

export const REGIMES_TRIBUTARIOS: RegimeTributarioInfo[] = [
  { value: 'SIMPLES_NACIONAL', crt: '1', label: 'Simples Nacional' },
  { value: 'SIMPLES_EXCESSO_SUBLIMITE', crt: '2', label: 'Simples Nacional — excesso de sublimite' },
  { value: 'REGIME_NORMAL', crt: '3', label: 'Regime Normal (Lucro Presumido/Real)' },
];

export function isRegimeTributario(valor: unknown): valor is RegimeTributario {
  return valor === 'SIMPLES_NACIONAL' || valor === 'SIMPLES_EXCESSO_SUBLIMITE' || valor === 'REGIME_NORMAL';
}

export function regimeTributarioCrt(regime: string | null | undefined): string {
  const info = REGIMES_TRIBUTARIOS.find((r) => r.value === regime);
  return info ? info.crt : '1';
}

export function isSimplesNacional(regime: string | null | undefined): boolean {
  return regime === 'SIMPLES_NACIONAL' || regime === 'SIMPLES_EXCESSO_SUBLIMITE';
}

// ============================================================================
// CST IBS/CBS (NT 2025.002-RTC) — grupo IBSCBS por item
// ============================================================================

export interface CstIbsCbsInfo {
  codigo: string;
  descricao: string;
}

export const CST_IBS_CBS: CstIbsCbsInfo[] = [
  { codigo: '000', descricao: 'Integral — tributação integral (alíquotas gerais)' },
  { codigo: '010', descricao: 'Integral — alíquotas uniformes' },
  { codigo: '011', descricao: 'Integral — alíquotas uniformes reduzidas' },
  { codigo: '200', descricao: 'Redução de alíquota' },
  { codigo: '220', descricao: 'Alíquota fixa' },
  { codigo: '221', descricao: 'Alíquota fixa proporcional ao valor da operação' },
  { codigo: '222', descricao: 'Redução de base de cálculo' },
  { codigo: '400', descricao: 'Isenção (sem cobrança e sem crédito)' },
  { codigo: '410', descricao: 'Imunidade / não incidência' },
  { codigo: '510', descricao: 'Diferimento IBS' },
  { codigo: '511', descricao: 'Diferimento CBS' },
  { codigo: '512', descricao: 'Diferimento IBS e CBS' },
  { codigo: '515', descricao: 'Diferimento parcial' },
  { codigo: '550', descricao: 'Suspensão da incidência' },
  { codigo: '620', descricao: 'Monofásico' },
  { codigo: '800', descricao: 'Transferência de créditos (resíduos)' },
  { codigo: '810', descricao: 'Créditos presumidos — Zona Franca de Manaus' },
  { codigo: '811', descricao: 'Créditos presumidos — demais hipóteses' },
  { codigo: '820', descricao: 'Crédito presumido IBS/CBS (outras hipóteses)' },
];

const CST_IBS_CBS_ISENTOS = new Set(['400', '410']);

/** CST IBS/CBS válido: 3 dígitos numéricos. */
export function isValidCstIbsCbs(codigo: string | null | undefined): boolean {
  return !!codigo && /^\d{3}$/.test(codigo);
}

export function cstIbsCbsDescricao(codigo: string | null | undefined): string | null {
  if (!codigo) return null;
  const info = CST_IBS_CBS.find((c) => c.codigo === codigo);
  return info ? info.descricao : null;
}

/**
 * Valida o cClassTrib (6 dígitos numéricos; os 3 primeiros devem ser o CST IBS/CBS).
 * Retorna mensagem de erro ou null quando válido/ausente.
 */
export function validarCClassTrib(
  cClassTrib: string | null | undefined,
  cstIbsCbs?: string | null
): string | null {
  if (!cClassTrib) return null;
  const digits = String(cClassTrib).replace(/\D/g, '');
  if (digits.length !== 6) {
    return 'cClassTrib deve ter 6 dígitos numéricos';
  }
  if (cstIbsCbs && !digits.startsWith(cstIbsCbs)) {
    return `cClassTrib (${digits}) deve começar com o CST IBS/CBS (${cstIbsCbs})`;
  }
  return null;
}

/** Normaliza cClassTrib para apenas dígitos (ou null se vazio). */
export function normalizarCClassTrib(valor: string | null | undefined): string | null {
  if (!valor) return null;
  const digits = String(valor).replace(/\D/g, '');
  return digits || null;
}

// ============================================================================
// Alíquotas de referência por competência (transição 2026–2033)
// ============================================================================

export interface AliquotasReferencia {
  /** Alíquota CBS (%) */
  cbs: number;
  /** Alíquota IBS estadual/DF (%) */
  ibsUf: number;
  /** Alíquota IBS municipal (%) */
  ibsMun: number;
  /** Descrição da fase da transição */
  fase: string;
}

/**
 * Alíquotas de referência da Reforma Tributária por data da operação.
 *
 * - Até 31/12/2025: pré-reforma (zeros).
 * - 2026: teste — CBS 0,9% + IBS-UF 0,1% (IBS-Mun 0%), compensáveis/dispensados
 *   para quem cumpre as obrigações acessórias. Não se aplica ao Simples.
 * - Jan–fev/2027: segue o teste de 2026 (adiamento homologado pelo STF em
 *   21/12/2026, pendente de referendo — monitorar).
 * - A partir de 1º/3/2027: CBS 10,4% (referência 10,5% − 0,1 p.p. em 2027/28)
 *   e IBS 0,05% UF + 0,05% Mun. PIS/COFINS extintos e IPI zero (exceto ZFM).
 * - 2029–2032: CBS na referência cheia (10,5%); o IBS sobe na transição com a
 *   redução escalonada de ICMS/ISS (90%→60%) — percentuais exatos a parametrizar
 *   quando o Comitê Gestor publicar as alíquotas (TODO fase 3).
 */
export function aliquotasReferencia(competencia: Date | string): AliquotasReferencia {
  const data = typeof competencia === 'string' ? new Date(competencia) : competencia;
  const ano = data.getUTCFullYear();
  const mes = data.getUTCMonth(); // 0-11

  if (isNaN(data.getTime()) || ano < 2026) {
    return { cbs: 0, ibsUf: 0, ibsMun: 0, fase: 'Pré-reforma' };
  }
  if (ano === 2026 || (ano === 2027 && mes < 2)) {
    return { cbs: 0.9, ibsUf: 0.1, ibsMun: 0, fase: 'Teste (2026–fev/2027)' };
  }
  if (ano <= 2028) {
    return { cbs: 10.4, ibsUf: 0.05, ibsMun: 0.05, fase: 'Cobrança CBS + IBS residual (2027–2028)' };
  }
  if (ano <= 2032) {
    // Transição IBS × ICMS/ISS: IBS crescente, CBS na referência cheia.
    // TODO: parametrizar os percentuais anuais do IBS quando definidos em norma.
    return { cbs: 10.5, ibsUf: 0, ibsMun: 0, fase: 'Transição IBS (2029–2032) — alíquotas a parametrizar' };
  }
  return { cbs: 10.5, ibsUf: 0, ibsMun: 0, fase: 'IBS/CBS integral (2033+) — alíquotas a parametrizar' };
}

// ============================================================================
// Cálculo IBS/CBS por item ("por fora" — base = valor da operação)
// ============================================================================

export interface CalculoIbsCbsInput {
  valorOperacao: number;
  regimeTributario: string | null | undefined;
  /** Simples optante (semestral) por recolher IBS/CBS pelo regime regular, fora do DAS */
  ibsCbsForaDoDas?: boolean;
  competencia: Date | string;
  /** Alíquotas da regra fiscal do item (%). Se ausentes, usa as de referência da competência. */
  aliqIbsUf?: number;
  aliqIbsMun?: number;
  aliqCbs?: number;
  cstIbsCbs?: string | null;
}

export interface CalculoIbsCbs {
  base: number;
  aliqIbsUf: number;
  valorIbsUf: number;
  aliqIbsMun: number;
  valorIbsMun: number;
  valorIbs: number;
  aliqCbs: number;
  valorCbs: number;
  /** true quando o emitente é Simples e o IBS/CBS vai dentro do DAS (valores zerados na nota) */
  dentroDoDas: boolean;
}

function round2(v: number): number {
  return Math.round((v + Number.EPSILON) * 100) / 100;
}

/**
 * Calcula IBS/CBS de um item pelo modelo "por fora" (a base não inclui os
 * próprios tributos). Não trata ainda regimes específicos (reduções, alíquota
 * fixa, diferimento, crédito presumido) — esses virão do cadastro fiscal
 * (TaxRule/Part) e do motor de emissão (Fase 1/2).
 */
export function calcularIbsCbsItem(input: CalculoIbsCbsInput): CalculoIbsCbs {
  const base = round2(input.valorOperacao || 0);

  // Simples Nacional recolhendo IBS/CBS dentro do DAS: a nota não destaca
  // valores próprios (o recolhimento é pela receita do mês, via DAS).
  // O crédito do adquirente fica limitado ao valor informado na nota (Fase 2).
  const dentroDoDas = isSimplesNacional(input.regimeTributario) && !input.ibsCbsForaDoDas;
  if (dentroDoDas) {
    return {
      base,
      aliqIbsUf: 0,
      valorIbsUf: 0,
      aliqIbsMun: 0,
      valorIbsMun: 0,
      valorIbs: 0,
      aliqCbs: 0,
      valorCbs: 0,
      dentroDoDas: true,
    };
  }

  // CST de isenção/imunidade: sem cobrança.
  if (input.cstIbsCbs && CST_IBS_CBS_ISENTOS.has(input.cstIbsCbs)) {
    return {
      base,
      aliqIbsUf: 0,
      valorIbsUf: 0,
      aliqIbsMun: 0,
      valorIbsMun: 0,
      valorIbs: 0,
      aliqCbs: 0,
      valorCbs: 0,
      dentroDoDas: false,
    };
  }

  const ref = aliquotasReferencia(input.competencia);
  const aliqIbsUf = input.aliqIbsUf ?? ref.ibsUf;
  const aliqIbsMun = input.aliqIbsMun ?? ref.ibsMun;
  const aliqCbs = input.aliqCbs ?? ref.cbs;

  const valorIbsUf = round2((base * aliqIbsUf) / 100);
  const valorIbsMun = round2((base * aliqIbsMun) / 100);
  const valorCbs = round2((base * aliqCbs) / 100);

  return {
    base,
    aliqIbsUf,
    valorIbsUf,
    aliqIbsMun,
    valorIbsMun,
    valorIbs: round2(valorIbsUf + valorIbsMun),
    aliqCbs,
    valorCbs,
    dentroDoDas: false,
  };
}
