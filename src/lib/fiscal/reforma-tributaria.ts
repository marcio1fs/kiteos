/**
 * Reforma Tributária do Consumo — EC 132/2023, LC 214/2025 e LC 227/2026.
 *
 * Constantes e helpers de IBS/CBS/IS conforme a NT 2025.002-RTC (NF-e/NFC-e)
 * e o padrão nacional de NFS-e.
 *
 * Fase 0: cadastro fiscal (CST + cClassTrib + alíquotas), regime tributário
 * da oficina e leitura do grupo IBSCBS na importação de XML.
 * Fase 1 (esta etapa): parâmetros por competência (transição 2026–2033),
 * cálculo completo de tributos do item, motor do simulador fiscal e regras
 * do SPED (leiautes 020/021). A autorização de emissão na SEFAZ e o split
 * payment são fases seguintes — ver docs/levantamento-fiscal-reforma-tributaria.md.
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
  const p = parametrosPorCompetencia(competencia);
  return { cbs: p.cbsRef, ibsUf: p.ibsUfRef, ibsMun: p.ibsMunRef, fase: p.fase };
}

// ============================================================================
// Parâmetros por competência (transição 2026–2033)
// ============================================================================

export interface ParametrosCompetencia {
  /** Descrição da fase da transição */
  fase: string;
  /** Alíquota de referência CBS (%) */
  cbsRef: number;
  /** Alíquota de referência IBS-UF (%) */
  ibsUfRef: number;
  /** Alíquota de referência IBS-Mun (%) */
  ibsMunRef: number;
  /** PIS/COFINS vigentes (extintos a partir de 1º/3/2027) */
  pisCofinsAtivos: boolean;
  /** IPI zerado (a partir de 1º/3/2027, exceto Zona Franca de Manaus) */
  ipiZerado: boolean;
  /**
   * Fator remanescente do ICMS na transição (EC 132/2023, ADCT):
   * 100% até 2028; 90/80/70/60% em 2029–2032; 0% a partir de 2033.
   * Aplicar sobre a alíquota de ICMS da operação/simulação.
   */
  fatorIcms: number;
  /** Fator remanescente do ISS na transição (mesma escada do ICMS) */
  fatorIss: number;
}

/**
 * Parâmetros da transição da reforma tributária para uma data de operação.
 * As alíquotas de referência do IBS a partir de 2029 dependem de lei ainda
 * não publicada (Comitê Gestor/Senado) — ficam zeradas e sinalizadas na fase
 * até serem parametrizadas (Fase 3).
 */
export function parametrosPorCompetencia(competencia: Date | string): ParametrosCompetencia {
  const data = typeof competencia === 'string' ? new Date(competencia) : competencia;
  const ano = data.getUTCFullYear();
  const mes = data.getUTCMonth(); // 0-11

  const fatorTransicao =
    ano <= 2028 ? 1 :
    ano === 2029 ? 0.9 :
    ano === 2030 ? 0.8 :
    ano === 2031 ? 0.7 :
    ano === 2032 ? 0.6 : 0;

  if (isNaN(data.getTime()) || ano < 2026) {
    return { fase: 'Pré-reforma', cbsRef: 0, ibsUfRef: 0, ibsMunRef: 0, pisCofinsAtivos: true, ipiZerado: false, fatorIcms: 1, fatorIss: 1 };
  }
  if (ano === 2026 || (ano === 2027 && mes < 2)) {
    return { fase: 'Teste (2026–fev/2027)', cbsRef: 0.9, ibsUfRef: 0.1, ibsMunRef: 0, pisCofinsAtivos: true, ipiZerado: false, fatorIcms: 1, fatorIss: 1 };
  }
  if (ano <= 2028) {
    return { fase: 'Cobrança CBS + IBS residual (2027–2028)', cbsRef: 10.4, ibsUfRef: 0.05, ibsMunRef: 0.05, pisCofinsAtivos: false, ipiZerado: true, fatorIcms: 1, fatorIss: 1 };
  }
  if (ano <= 2032) {
    return { fase: 'Transição IBS (2029–2032) — alíquotas a parametrizar', cbsRef: 10.5, ibsUfRef: 0, ibsMunRef: 0, pisCofinsAtivos: false, ipiZerado: true, fatorIcms: fatorTransicao, fatorIss: fatorTransicao };
  }
  return { fase: 'IBS/CBS integral (2033+) — alíquotas a parametrizar', cbsRef: 10.5, ibsUfRef: 0, ibsMunRef: 0, pisCofinsAtivos: false, ipiZerado: true, fatorIcms: 0, fatorIss: 0 };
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

export function round2(v: number): number {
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

// ============================================================================
// Cálculo completo de tributos do item por competência (Fase 1)
// ============================================================================

export interface CalculoTributosItemInput {
  tipo: 'PRODUTO' | 'SERVICO';
  valor: number;
  competencia: Date | string;
  regimeTributario?: string | null;
  ibsCbsForaDoDas?: boolean;
  /** Operação com Zona Franca de Manaus (mantém IPI após a reforma) */
  zonaFrancaManaus?: boolean;
  aliqIcms?: number;
  aliqIpi?: number;
  aliqPis?: number;
  aliqCofins?: number;
  aliqIssqn?: number;
  aliqIbsUf?: number;
  aliqIbsMun?: number;
  aliqCbs?: number;
  aliqIs?: number;
  cstIbsCbs?: string | null;
}

export interface CalculoTributosItem {
  icms: number;
  ipi: number;
  pis: number;
  cofins: number;
  issqn: number;
  ibsUf: number;
  ibsMun: number;
  ibs: number;
  cbs: number;
  is: number;
  /** Tributos "por dentro" (ICMS/IPI/PIS/COFINS/ISSQN) — reduzem o líquido */
  totalPorDentro: number;
  /** IBS/CBS/IS "por fora" — destacados, não reduzem o valor da operação */
  totalIbsCbsIs: number;
  dentroDoDas: boolean;
  parametros: ParametrosCompetencia;
  aliquotasAplicadas: {
    icms: number;
    ipi: number;
    pis: number;
    cofins: number;
    issqn: number;
    ibsUf: number;
    ibsMun: number;
    cbs: number;
    is: number;
  };
}

/**
 * Motor de cálculo por competência (Fase 1): aplica a transição da reforma
 * sobre as alíquotas do item — PIS/COFINS extintos e IPI zerado a partir de
 * 1º/3/2027 (exceto ZFM), redução escalonada de ICMS/ISS em 2029–2032 e
 * IBS/CBS calculados "por fora" (valores de referência ou da regra fiscal).
 *
 * Simplificação herdada do simulador atual: ICMS/IPI/PIS/COFINS/ISSQN são
 * calculados como valor × alíquota (sem base reduzida/ST). O motor de
 * emissão (Fase 2) refinará bases por CST/cClassTrib.
 */
export function calcularTributosItem(input: CalculoTributosItemInput): CalculoTributosItem {
  const valor = round2(input.valor || 0);
  const parametros = parametrosPorCompetencia(input.competencia);

  const aliqIcms = (input.aliqIcms ?? 0) * parametros.fatorIcms;
  const aliqIssqn = (input.aliqIssqn ?? 0) * parametros.fatorIss;
  const aliqIpi = parametros.ipiZerado && !input.zonaFrancaManaus ? 0 : (input.aliqIpi ?? 0);
  const aliqPis = parametros.pisCofinsAtivos ? (input.aliqPis ?? 0) : 0;
  const aliqCofins = parametros.pisCofinsAtivos ? (input.aliqCofins ?? 0) : 0;

  const icms = input.tipo === 'PRODUTO' ? round2((valor * aliqIcms) / 100) : 0;
  const issqn = input.tipo === 'SERVICO' ? round2((valor * aliqIssqn) / 100) : 0;
  const ipi = input.tipo === 'PRODUTO' ? round2((valor * aliqIpi) / 100) : 0;
  const pis = round2((valor * aliqPis) / 100);
  const cofins = round2((valor * aliqCofins) / 100);

  const ibsCbs = calcularIbsCbsItem({
    valorOperacao: valor,
    regimeTributario: input.regimeTributario,
    ibsCbsForaDoDas: input.ibsCbsForaDoDas,
    competencia: input.competencia,
    aliqIbsUf: input.aliqIbsUf,
    aliqIbsMun: input.aliqIbsMun,
    aliqCbs: input.aliqCbs,
    cstIbsCbs: input.cstIbsCbs,
  });

  const aliqIs = input.aliqIs ?? 0;
  const is = round2((valor * aliqIs) / 100);

  return {
    icms,
    ipi,
    pis,
    cofins,
    issqn,
    ibsUf: ibsCbs.valorIbsUf,
    ibsMun: ibsCbs.valorIbsMun,
    ibs: ibsCbs.valorIbs,
    cbs: ibsCbs.valorCbs,
    is,
    totalPorDentro: round2(icms + ipi + pis + cofins + issqn),
    totalIbsCbsIs: round2(ibsCbs.valorIbs + ibsCbs.valorCbs + is),
    dentroDoDas: ibsCbs.dentroDoDas,
    parametros,
    aliquotasAplicadas: {
      icms: aliqIcms,
      ipi: aliqIpi,
      pis: aliqPis,
      cofins: aliqCofins,
      issqn: aliqIssqn,
      ibsUf: ibsCbs.aliqIbsUf,
      ibsMun: ibsCbs.aliqIbsMun,
      cbs: ibsCbs.aliqCbs,
      is: aliqIs,
    },
  };
}

// ============================================================================
// SPED Fiscal (EFD ICMS/IPI) — leiautes 020 (2026) e 021 (2027+)
// ============================================================================

/**
 * COD_VER do registro 0000 da EFD ICMS/IPI por competência:
 * 018 (2024), 019 (2025), 020 (2026 — NT 2025.001), 021 (2027+ — NT 2026.001).
 */
export function codVerEfdPorCompetencia(competencia: Date | string): string {
  const data = typeof competencia === 'string' ? new Date(competencia) : competencia;
  const ano = data.getUTCFullYear();
  if (isNaN(data.getTime())) return '019';
  if (ano >= 2027) return '021';
  if (ano === 2026) return '020';
  if (ano === 2025) return '019';
  if (ano === 2024) return '018';
  return '019';
}

/**
 * Valor do documento (VL_DOC dos registros C100/D100) na EFD.
 *
 * A EFD não apura IBS/CBS/IS, mas a partir de 2027 os valores desses
 * tributos entram no VL_DOC e ficam fora do valor da operação (VL_OPR).
 * Em 2026 (leiaute 020) o VL_DOC permanece sem os novos tributos.
 * Quando o documento traz vNFTot (XML com IBSCBSTot), ele é usado direto.
 */
export function valorDocumentoEfd(input: {
  competencia: Date | string;
  valorDocumento: number;
  vNFTot?: number | null;
  valorIbs?: number;
  valorCbs?: number;
  valorIs?: number;
}): number {
  const data = typeof input.competencia === 'string' ? new Date(input.competencia) : input.competencia;
  if (isNaN(data.getTime()) || data.getUTCFullYear() < 2027) {
    return round2(input.valorDocumento || 0);
  }
  if (input.vNFTot && input.vNFTot > 0) {
    return round2(input.vNFTot);
  }
  return round2(
    (input.valorDocumento || 0) + (input.valorIbs || 0) + (input.valorCbs || 0) + (input.valorIs || 0)
  );
}
