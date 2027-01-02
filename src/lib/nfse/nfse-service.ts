/**
 * NFS-e (Nota Fiscal de Serviços Eletrônica) - Business Logic
 *
 * Implements NFS-e generation for mechanic workshop services following
 * Brazilian municipal tax rules (ISSQN based on LC 116/2003).
 * XML generation follows the ABRASF standard for compatibility with
 * most Brazilian cities.
 */

import { randomBytes } from 'crypto'
import { calcularIbsCbsItem, parametrosPorCompetencia, round2 } from '../fiscal/reforma-tributaria'

// =============================================
// TYPES
// =============================================

export interface NfseServicoData {
  numero: string
  competencia: string // AAAA-MM
  itemListaServico: string // From LC 116/2003 (e.g., "14.01")
  discriminacao: string
  valorServicos: number
  valorDeducoes: number
  aliqIssqn: number
  tipoTributacao: 'ISSQN' | 'ISENTO' | 'IMUNE' | 'NAO_INCIDENCIA'
  clienteCpfCnpj?: string
  clienteNome?: string
  clienteEndereco?: string
  clienteEmail?: string
  // Reforma Tributária (Fase 2): classificação IBS/CBS do serviço
  nbs?: string | null
  cstIbsCbs?: string | null
  cClassTrib?: string | null
  regimeTributario?: string | null
  ibsCbsForaDoDas?: boolean
  clientId?: string
  serviceOrderId?: string
  saleId?: string
}

export interface IssqnCalculation {
  baseCalculo: number
  valorIssqn: number
  // Reforma Tributária (Fase 2): IBS/CBS "por fora" sobre a base do serviço
  baseIbsCbs: number
  aliqIbsUf: number
  valorIbsUf: number
  aliqIbsMun: number
  valorIbsMun: number
  valorIbs: number
  aliqCbs: number
  valorCbs: number
  dentroDoDas: boolean
  valorPis: number
  valorCofins: number
  valorIr: number
  valorCsll: number
  valorInss: number
  valorTotal: number
}

export interface OfficeData {
  cnpj: string
  name: string
  email: string
  phone?: string | null
  address?: string | null
  city?: string | null
  state?: string | null
  zipCode?: string | null
  inscricaoMunicipal?: string
}

// =============================================
// CONSTANTES - Item Lista Serviços para Oficinas
// =============================================

export const SERVICOS_OFICINA = [
  { codigo: '14.01', descricao: 'Serviços de reparação e manutenção de veículos' },
  { codigo: '14.02', descricao: 'Serviços de lanternagem e funilaria' },
  { codigo: '14.03', descricao: 'Serviços de pintura de veículos' },
  { codigo: '14.04', descricao: 'Serviços de lubrificação e lavagem de veículos' },
  { codigo: '14.06', descricao: 'Instalação e montagem de acessórios em veículos' },
] as const

// Alíquota padrão de ISSQN para serviços (5% é a mais comum no Brasil)
export const ALIQ_ISSQN_PADRAO = 5.0

// Threshold para IR (lucro presumido - adiciona IR quando acima)
export const IR_THRESHOLD = 0

// =============================================
// CÁLCULOS DE IMPOSTOS
// =============================================

/**
 * Calculate ISSQN and other federal taxes for NFS-e.
 *
 * Rules:
 * - Base de cálculo = valorServicos - valorDeducoes
 * - ISSQN = baseCalculo * aliqIssqn / 100 (usually 5%)
 * - PIS = valorServicos * 0.65% (regime lucro presumido)
 * - COFINS = valorServicos * 3% (regime lucro presumido)
 * - IR = valorServicos * 4.8% (lucro presumido, when applicable)
 * - CSLL = valorServicos * 1% (lucro presumido)
 * - INSS = 11% sobre valorServicos (parte patronal, regime simplificado)
 * - Valor Total = valorServicos - valorDeducoes
 */
export function calculateIssqn(data: NfseServicoData): IssqnCalculation {
  const baseCalculo = Math.max(0, data.valorServicos - data.valorDeducoes)

  // Reforma Tributária: parâmetros da competência (transição ICMS/ISS e
  // extinção PIS/COFINS a partir de mar/2027)
  const parametros = parametrosPorCompetencia(`${data.competencia}-01`)

  // ISSQN - só calcula se tributação for ISSQN (fator de transição 2029-2032)
  const valorIssqn = data.tipoTributacao === 'ISSQN'
    ? round2(baseCalculo * ((data.aliqIssqn * parametros.fatorIss) / 100))
    : 0

  // PIS - 0.65% sobre valor dos serviços (regime lucro presumido; extinto mar/2027)
  const valorPis = parametros.pisCofinsAtivos
    ? Math.round(data.valorServicos * 0.0065 * 100) / 100
    : 0

  // COFINS - 3% sobre valor dos serviços (regime lucro presumido; extinto mar/2027)
  const valorCofins = parametros.pisCofinsAtivos
    ? Math.round(data.valorServicos * 0.03 * 100) / 100
    : 0

  // IR - 4.8% sobre valor dos serviços (lucro presumido)
  const valorIr = data.valorServicos > IR_THRESHOLD
    ? Math.round(data.valorServicos * 0.048 * 100) / 100
    : 0

  // CSLL - 1% sobre valor dos serviços
  const valorCsll = Math.round(data.valorServicos * 0.01 * 100) / 100

  // INSS - 11% sobre valor dos serviços (parte patronal, simplificado)
  const valorInss = Math.round(data.valorServicos * 0.11 * 100) / 100

  // Valor total líquido
  const valorTotal = Math.round((data.valorServicos - data.valorDeducoes) * 100) / 100

  // IBS/CBS "por fora" (Fase 2): base = valor do serviço; Simples dentro do
  // DAS zera o destaque; CST isenta (400/410) também zera.
  const ibsCbs = calcularIbsCbsItem({
    valorOperacao: baseCalculo,
    regimeTributario: data.regimeTributario,
    ibsCbsForaDoDas: data.ibsCbsForaDoDas,
    competencia: `${data.competencia}-01`,
    cstIbsCbs: data.cstIbsCbs,
  })

  return {
    baseCalculo,
    valorIssqn,
    baseIbsCbs: ibsCbs.base,
    aliqIbsUf: ibsCbs.aliqIbsUf,
    valorIbsUf: ibsCbs.valorIbsUf,
    aliqIbsMun: ibsCbs.aliqIbsMun,
    valorIbsMun: ibsCbs.valorIbsMun,
    valorIbs: ibsCbs.valorIbs,
    aliqCbs: ibsCbs.aliqCbs,
    valorCbs: ibsCbs.valorCbs,
    dentroDoDas: ibsCbs.dentroDoDas,
    valorPis,
    valorCofins,
    valorIr,
    valorCsll,
    valorInss,
    valorTotal,
  }
}

// =============================================
// VALIDAÇÃO
// =============================================

/**
 * Validate required fields for NFS-e generation.
 * Returns an object with valid flag and array of error messages.
 */
export function validateNfseData(data: Partial<NfseServicoData>): { valid: boolean; errors: string[] } {
  const errors: string[] = []

  if (!data.competencia) {
    errors.push('Competência é obrigatória (formato AAAA-MM)')
  } else if (!/^\d{4}-\d{2}$/.test(data.competencia)) {
    errors.push('Competência inválida. Use o formato AAAA-MM')
  }

  if (!data.itemListaServico) {
    errors.push('Item da lista de serviços é obrigatório')
  } else {
    const codigosValidos = SERVICOS_OFICINA.map(s => s.codigo)
    if (!codigosValidos.includes(data.itemListaServico as typeof codigosValidos[number])) {
      errors.push(`Item de serviço inválido. Códigos válidos: ${codigosValidos.join(', ')}`)
    }
  }

  if (!data.discriminacao || data.discriminacao.trim().length === 0) {
    errors.push('Discriminação do serviço é obrigatória')
  }

  if (data.valorServicos === undefined || data.valorServicos === null) {
    errors.push('Valor dos serviços é obrigatório')
  } else if (data.valorServicos <= 0) {
    // SEC-05 FIX: NFS-e com valor zero não é permitida pela legislação
    errors.push('Valor dos serviços deve ser maior que zero')
  }

  if (data.valorDeducoes !== undefined && data.valorDeducoes < 0) {
    errors.push('Valor das deduções não pode ser negativo')
  }

  if (data.valorDeducoes !== undefined && data.valorServicos !== undefined && data.valorDeducoes > data.valorServicos) {
    errors.push('Valor das deduções não pode ser maior que o valor dos serviços')
  }

  if (data.aliqIssqn === undefined || data.aliqIssqn === null) {
    errors.push('Alíquota do ISSQN é obrigatória')
  } else if (data.aliqIssqn < 0 || data.aliqIssqn > 100) {
    errors.push('Alíquota do ISSQN deve estar entre 0% e 100%')
  }

  if (!data.tipoTributacao) {
    errors.push('Tipo de tributação é obrigatório')
  } else if (!['ISSQN', 'ISENTO', 'IMUNE', 'NAO_INCIDENCIA'].includes(data.tipoTributacao)) {
    errors.push('Tipo de tributação inválido. Use: ISSQN, ISENTO, IMUNE ou NAO_INCIDENCIA')
  }

  // Cliente é obrigatório para NFS-e
  if (!data.clienteNome && !data.clienteCpfCnpj) {
    errors.push('Dados do cliente são obrigatórios (nome ou CPF/CNPJ)')
  }

  // Validar CPF/CNPJ se informado
  if (data.clienteCpfCnpj) {
    const documento = data.clienteCpfCnpj.replace(/\D/g, '')
    if (documento.length !== 11 && documento.length !== 14) {
      errors.push('CPF/CNPJ do cliente inválido')
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  }
}

// =============================================
// GERAÇÃO DE XML (Padrão ABRASF)
// =============================================

/**
 * Generate NFS-e XML in ABRASF standard format.
 * This format is compatible with most Brazilian cities that follow
 * the ABRASF standard for NFS-e web services.
 */
export function generateNfseXml(
  nfse: NfseServicoData & IssqnCalculation & { officeData: OfficeData }
): string {
  const now = new Date()
  const dataEmissao = now.toISOString()
  const codigoVerificacao = generateCodigoVerificacao()

  // Formata CPF/CNPJ
  const clienteDoc = nfse.clienteCpfCnpj
    ? nfse.clienteCpfCnpj.replace(/\D/g, '')
    : ''
  const isCnpj = clienteDoc.length === 14

  // Natureza da operação (1=Tributação no município, 2=Tributação fora, 3=Isenção, 4=Imune, 5=Exigibilidade suspensa)
  let naturezaOperacao = 1
  if (nfse.tipoTributacao === 'ISENTO') naturezaOperacao = 3
  else if (nfse.tipoTributacao === 'IMUNE') naturezaOperacao = 4
  else if (nfse.tipoTributacao === 'NAO_INCIDENCIA') naturezaOperacao = 5

  // Simples Nacional
  const optanteSimplesNacional = 1 // 1=Sim (oficinas geralmente são ME/EPP)
  const incentivoFiscal = 2 // 2=Não

  // Situação tributária PIS/COFINS
  // 01=Operação Tributável, 06=Operação Tributável
  const situacaoTributariaPis = nfse.valorPis > 0 ? '01' : '07' // 07=Isenção
  const situacaoTributariaCofins = nfse.valorCofins > 0 ? '01' : '07'

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<CompNfse xmlns="http://www.abrasf.org.br/nfse.xsd">
  <Nfse versao="2.04">
    <InfNfse>
      <Numero>${escapeXml(nfse.numero)}</Numero>
      <CodigoVerificacao>${escapeXml(codigoVerificacao)}</CodigoVerificacao>
      <DataEmissao>${dataEmissao}</DataEmissao>
      <Competencia>${escapeXml(nfse.competencia)}-01</Competencia>
      <NaturezaOperacao>${naturezaOperacao}</NaturezaOperacao>
      <OptanteSimplesNacional>${optanteSimplesNacional}</OptanteSimplesNacional>
      <IncentivadorCultural>${incentivoFiscal}</IncentivadorCultural>
      <RegimeEspecialTributacao>1</RegimeEspecialTributacao>
      <IdentificacaoPrestador>
        <CpfCnpj>
          <Cnpj>${escapeXml(nfse.officeData.cnpj.replace(/\D/g, ''))}</Cnpj>
        </CpfCnpj>
        ${nfse.officeData.inscricaoMunicipal ? `<InscricaoMunicipal>${escapeXml(nfse.officeData.inscricaoMunicipal)}</InscricaoMunicipal>` : ''}
      </IdentificacaoPrestador>
      ${clienteDoc ? `
      <IdentificacaoTomador>
        <CpfCnpj>
          ${isCnpj ? `<Cnpj>${escapeXml(clienteDoc)}</Cnpj>` : `<Cpf>${escapeXml(clienteDoc)}</Cpf>`}
        </CpfCnpj>
      </IdentificacaoTomador>` : ''}
      <Servico>
        <Valores>
          <ValorServicos>${nfse.valorServicos.toFixed(2)}</ValorServicos>
          <ValorDeducoes>${nfse.valorDeducoes.toFixed(2)}</ValorDeducoes>
          <ValorPis>${nfse.valorPis.toFixed(2)}</ValorPis>
          <ValorCofins>${nfse.valorCofins.toFixed(2)}</ValorCofins>
          <ValorInss>${nfse.valorInss.toFixed(2)}</ValorInss>
          <ValorIr>${nfse.valorIr.toFixed(2)}</ValorIr>
          <ValorCsll>${nfse.valorCsll.toFixed(2)}</ValorCsll>
          <IssRetido>2</IssRetido>
          <BaseCalculo>${nfse.baseCalculo.toFixed(2)}</BaseCalculo>
          <Aliquota>${nfse.aliqIssqn.toFixed(4)}</Aliquota>
          <ValorIssqn>${nfse.valorIssqn.toFixed(2)}</ValorIssqn>
          ${nfse.cstIbsCbs || nfse.valorIbs > 0 || nfse.valorCbs > 0 ? `<IBSCBS>
            <CST>${escapeXml(nfse.cstIbsCbs || '000')}</CST>
            ${nfse.cClassTrib ? `<cClassTrib>${escapeXml(nfse.cClassTrib)}</cClassTrib>` : ''}
            ${nfse.nbs ? `<NBS>${escapeXml(nfse.nbs)}</NBS>` : ''}
            <ValorBC>${nfse.baseIbsCbs.toFixed(2)}</ValorBC>
            <AliqIBSUF>${nfse.aliqIbsUf.toFixed(4)}</AliqIBSUF>
            <ValorIBSUF>${nfse.valorIbsUf.toFixed(2)}</ValorIBSUF>
            <AliqIBSMun>${nfse.aliqIbsMun.toFixed(4)}</AliqIBSMun>
            <ValorIBSMun>${nfse.valorIbsMun.toFixed(2)}</ValorIBSMun>
            <ValorIBS>${nfse.valorIbs.toFixed(2)}</ValorIBS>
            <AliqCBS>${nfse.aliqCbs.toFixed(4)}</AliqCBS>
            <ValorCBS>${nfse.valorCbs.toFixed(2)}</ValorCBS>
          </IBSCBS>` : ''}
        </Valores>
        <ItemListaServico>${escapeXml(nfse.itemListaServico)}</ItemListaServico>
        <Discriminacao>${escapeXml(nfse.discriminacao)}</Discriminacao>
        <CodigoTributacaoMunicipio>${escapeXml(nfse.itemListaServico.replace('.', ''))}</CodigoTributacaoMunicipio>
      </Servico>
      <PrestadorServico>
        <IdentificacaoPrestador>
          <CpfCnpj>
            <Cnpj>${escapeXml(nfse.officeData.cnpj.replace(/\D/g, ''))}</Cnpj>
          </CpfCnpj>
          ${nfse.officeData.inscricaoMunicipal ? `<InscricaoMunicipal>${escapeXml(nfse.officeData.inscricaoMunicipal)}</InscricaoMunicipal>` : ''}
        </IdentificacaoPrestador>
        <RazaoSocial>${escapeXml(nfse.officeData.name)}</RazaoSocial>
        <Endereco>
          ${nfse.officeData.address ? `<Logradouro>${escapeXml(nfse.officeData.address)}</Logradouro>` : ''}
          ${nfse.officeData.city ? `<Municipio>${escapeXml(nfse.officeData.city)}</Municipio>` : ''}
          ${nfse.officeData.state ? `<Uf>${escapeXml(nfse.officeData.state)}</Uf>` : ''}
          ${nfse.officeData.zipCode ? `<Cep>${escapeXml(nfse.officeData.zipCode.replace(/\D/g, ''))}</Cep>` : ''}
        </Endereco>
        ${nfse.officeData.email ? `<Contato><Email>${escapeXml(nfse.officeData.email)}</Email></Contato>` : ''}
        ${nfse.officeData.phone ? `<Contato><Fone>${escapeXml(nfse.officeData.phone.replace(/\D/g, ''))}</Fone></Contato>` : ''}
      </PrestadorServico>
      ${clienteDoc || nfse.clienteNome ? `
      <TomadorServico>
        ${clienteDoc ? `
        <IdentificacaoTomador>
          <CpfCnpj>
            ${isCnpj ? `<Cnpj>${escapeXml(clienteDoc)}</Cnpj>` : `<Cpf>${escapeXml(clienteDoc)}</Cpf>`}
          </CpfCnpj>
        </IdentificacaoTomador>` : ''}
        ${nfse.clienteNome ? `<RazaoSocial>${escapeXml(nfse.clienteNome)}</RazaoSocial>` : ''}
        ${nfse.clienteEndereco ? `
        <Endereco>
          <Logradouro>${escapeXml(nfse.clienteEndereco)}</Logradouro>
        </Endereco>` : ''}
        ${nfse.clienteEmail ? `<Contato><Email>${escapeXml(nfse.clienteEmail)}</Email></Contato>` : ''}
      </TomadorServico>` : ''}
    </InfNfse>
  </Nfse>
</CompNfse>`

  return xml
}

// =============================================
// HELPERS
// =============================================

/**
 * Generate a verification code for NFS-e.
 * Format: 8 alphanumeric characters.
 * BUG-06 FIX: Uses crypto.randomBytes for cryptographically secure randomness.
 */
function generateCodigoVerificacao(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
  const bytes = randomBytes(8)
  let code = ''
  for (let i = 0; i < 8; i++) {
    code += chars.charAt(bytes[i] % chars.length)
  }
  return code
}

/**
 * Escape special characters for XML content.
 */
function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

/**
 * Get the current competencia in AAAA-MM format.
 */
export function getCurrentCompetencia(): string {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  return `${year}-${month}`
}

/**
 * Format currency value for display (Brazilian Real).
 */
export function formatNfseCurrency(value: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(value)
}

/**
 * Get the description for a service item code.
 */
export function getServicoDescricao(codigo: string): string {
  const servico = SERVICOS_OFICINA.find(s => s.codigo === codigo)
  return servico?.descricao || 'Serviço não identificado'
}

// =============================================
// DPS — NFS-e PADRÃO NACIONAL (Sefin Nacional / ADN)
// =============================================

export interface DpsNfseInput extends NfseServicoData, IssqnCalculation {
  officeData: OfficeData
  /** 1=Produção, 2=Homologação (default: 2) */
  tpAmb?: 1 | 2
  /** Código IBGE do município do prestador (7 dígitos) — quando conhecido */
  codigoMunicipioPrestador?: string | null
  /** CST IBS/CBS (3 dígitos) — default '000' (tributação integral) */
  cstIbsCbsDps?: string | null
  /** cClassTrib IBS/CBS (6 dígitos) */
  cClassTribDps?: string | null
}

/**
 * Gera a DPS (Declaração de Prestação de Serviço) no leiaute padrão nacional
 * v1.02 (NT SE/CGNFS-e nº 009/2026), com o grupo IBSCBS no fim do infDPS:
 * CST/cClassTrib direto em IBSCBS/valores/trib e finNFSe na raiz do infDPS.
 *
 * A transmissão à Sefin Nacional/ADN exige homologação e dados cadastrais
 * completos (código IBGE do município, cIndOp do Anexo C, inscrição municipal
 * e assinatura do prestador) — por isso os campos desconhecidos são omitidos
 * e o `Id` usa zeros nesses trechos. O documento gerado serve para revisão
 * e armazenamento; o cálculo IBS/CBS já é persistido na NFS-e ativa.
 */
export function generateDpsXml(input: DpsNfseInput): string {
  const tpAmb = input.tpAmb ?? 2
  const competenciaIso = `${input.competencia}-01`
  const anoMes = input.competencia.replace('-', '')
  const inscFedPrest = (input.officeData.cnpj || '').replace(/\s/g, '')
  const tpInsc = inscFedPrest.length === 14 ? '2' : '1'
  const insc14 = inscFedPrest.padStart(14, '0').slice(-14)
  const cMunPrest = (input.codigoMunicipioPrestador || '0000000').replace(/\D/g, '').padStart(7, '0')
  const nDps = String(parseInt(input.numero, 10) || 1).padStart(13, '0')
  const codNum = randomBytes(5).toString('hex').toUpperCase().slice(0, 9).padStart(9, '0')
  const dpsId = `DPS${cMunPrest}${tpInsc}${insc14}${nDps}${anoMes}${codNum}0`

  const clienteDoc = input.clienteCpfCnpj ? input.clienteCpfCnpj.replace(/\s/g, '') : ''
  const cst = (input.cstIbsCbsDps || input.cstIbsCbs || '000').padStart(3, '0')
  const cClass = input.cClassTribDps || input.cClassTrib

  // Simples Nacional: regime de apuração IBS/CBS (1=dentro do DAS, 3=fora)
  const simples = (input.regimeTributario || '').toUpperCase().includes('SIMPLES') && !input.ibsCbsForaDoDas
  const regTrib = simples
    ? `<regTrib><regApIBSCBSSN>1</regApIBSCBSSN></regTrib>`
    : ''

  return `<?xml version="1.0" encoding="UTF-8"?>
<DPS xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.02">
  <infDPS Id="${escapeXml(dpsId)}">
    <tpAmb>${tpAmb}</tpAmb>
    <finNFSe>0</finNFSe>
    <dCompetencia>${competenciaIso}</dCompetencia>
    <prest>
      <cNPPrest>${escapeXml(inscFedPrest)}</cNPPrest>
      ${input.officeData.inscricaoMunicipal ? `<IM>${escapeXml(input.officeData.inscricaoMunicipal)}</IM>` : ''}
      ${cMunPrest !== '0000000' ? `<cMunPrest>${cMunPrest}</cMunPrest>` : ''}
      <xNome>${escapeXml(input.officeData.name)}</xNome>
      ${regTrib}
    </prest>
    ${clienteDoc || input.clienteNome ? `<toma>
      ${clienteDoc ? `<cNPtoma>${escapeXml(clienteDoc)}</cNPtoma>` : ''}
      ${input.clienteNome ? `<xNome>${escapeXml(input.clienteNome)}</xNome>` : ''}
    </toma>` : ''}
    <indDest>0</indDest>
    <serv>
      <cServ>${escapeXml(input.itemListaServico)}</cServ>
      ${input.nbs ? `<cNBS>${escapeXml(input.nbs)}</cNBS>` : ''}
      <xDescServ>${escapeXml(input.discriminacao)}</xDescServ>
      <vServPrest>
        <vReceb>${input.valorServicos.toFixed(2)}</vReceb>
        ${input.valorDeducoes > 0 ? `<vDed>${input.valorDeducoes.toFixed(2)}</vDed>` : ''}
      </vServPrest>
      <trib>
        <ISSQN>
          <cIndISSQN>${input.tipoTributacao === 'ISSQN' ? 1 : 3}</cIndISSQN>
          <pISSQN>${(input.aliqIssqn).toFixed(4)}</pISSQN>
          <vISSQN>${input.valorIssqn.toFixed(2)}</vISSQN>
        </ISSQN>
      </trib>
    </serv>
    <IBSCBS>
      <valores>
        <trib>
          <CST>${escapeXml(cst)}</CST>
          ${cClass ? `<cClassTrib>${escapeXml(cClass)}</cClassTrib>` : ''}
        </trib>
        <vBC>${input.baseIbsCbs.toFixed(2)}</vBC>
      </valores>
    </IBSCBS>
  </infDPS>
</DPS>`
}
