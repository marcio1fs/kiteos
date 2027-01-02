/**
 * Gerador de XML de NF-e (modelo 55, leiaute 4.00) para autorização SEFAZ.
 *
 * Monta o documento a partir dos dados já calculados e persistidos da
 * `ClientInvoice` (saída), incluindo:
 * - grupo `IBSCBS` por item (NT 2025.002-RTC): CST, cClassTrib, gIBSCBSBase
 *   (vBC + créditos presumidos quando houver), gIBSUF, gIBSMun e gCBS;
 * - grupo `IS` por item, quando houver valor/alíquota;
 * - totais `ICMSTot` + `IBSCBSTot` (vBCIBSCBS, vIBSUF, vIBSMun, vIBS, vCBS, vIS);
 * - `vNF` = total da operação + vIPI + IBS + CBS + IS (mesma regra do
 *   `vNFTot` usado na NF-e manual e no SPED — Fase 1).
 *
 * O XML gerado é pré-assinatura: a assinatura digital (tag `infNFe`) é
 * aplicada por `signXml` (lib/sefaz/xml-signer) na rota de autorização.
 * Função pura (sem I/O), testável isoladamente.
 */

import { regimeTributarioCrt, round2 } from '@/lib/fiscal/reforma-tributaria';

// =============================================
// TIPOS
// =============================================

export interface NfeEmitenteInput {
  cnpj: string;
  razaoSocial: string;
  nomeFantasia?: string | null;
  inscricaoEstadual?: string | null;
  regimeTributario?: string | null;
  logradouro?: string | null;
  numero?: string | null;
  bairro?: string | null;
  municipio?: string | null;
  /** Código IBGE do município (7 dígitos) — cMunFG/cMunEnd; omitido se desconhecido */
  codigoIbgeMunicipio?: string | null;
  uf?: string | null;
  cep?: string | null;
  telefone?: string | null;
}

export interface NfeDestinatarioInput {
  cpfCnpj?: string | null;
  nome: string;
  inscricaoEstadual?: string | null;
  logradouro?: string | null;
  numero?: string | null;
  bairro?: string | null;
  municipio?: string | null;
  codigoIbgeMunicipio?: string | null;
  uf?: string | null;
  cep?: string | null;
  telefone?: string | null;
}

export interface NfeItemInput {
  descricao: string;
  ncm?: string | null;
  cfop?: string | null;
  /** CST (regime normal) ou CSOSN (Simples) do ICMS */
  cst?: string | null;
  csosn?: string | null;
  quantidade: number;
  unidade: string;
  valorUnitario: number;
  valorTotal: number;
  baseIcms: number;
  valorIcms: number;
  valorIcmsSt?: number;
  baseIcmsSt?: number;
  valorIpi?: number;
  cstIpi?: string | null;
  valorPis?: number;
  cstPis?: string | null;
  valorCofins?: number;
  cstCofins?: string | null;
  // Reforma Tributária
  cstIbsCbs?: string | null;
  cClassTrib?: string | null;
  baseIbsCbs?: number;
  aliqIbsUf?: number;
  valorIbsUf?: number;
  aliqIbsMun?: number;
  valorIbsMun?: number;
  valorIbs?: number;
  aliqCbs?: number;
  valorCbs?: number;
  cstIs?: string | null;
  aliqIs?: number;
  valorIs?: number;
  cCredPresCbs?: string | null;
  valorCredPresCbs?: number;
  cCredPresIbs?: string | null;
  valorCredPresIbs?: number;
}

export interface NfeTotaisInput {
  subtotal: number;
  desconto: number;
  frete?: number;
  seguro?: number;
  outrasDespesas?: number;
  baseIcms: number;
  valorIcms: number;
  baseIcmsSt?: number;
  valorIcmsSt?: number;
  valorIpi: number;
  valorPis: number;
  valorCofins: number;
  baseIbsCbs: number;
  valorIbsUf: number;
  valorIbsMun: number;
  valorIbs: number;
  valorCbs: number;
  valorIs: number;
}

export interface BuildNfeXmlInput {
  chave: string;
  numero: string;
  serie?: string | null;
  modelo?: string | null;
  naturezaOperacao?: string | null;
  finalidade?: string | null;
  formaPagamento?: string | null;
  consumidorFinal?: string | null;
  /** '1'=Saída (default), '0'=Entrada */
  tipoOperacao?: string | null;
  dhEmissao: Date;
  ambiente: 'HOMOLOGACAO' | 'PRODUCAO';
  emitente: NfeEmitenteInput;
  destinatario: NfeDestinatarioInput;
  items: NfeItemInput[];
  totais: NfeTotaisInput;
  modFrete?: string | null;
  observacao?: string | null;
  /** Código IBGE do município do fato gerador (cMunFG) */
  codigoIbgeFatoGerador?: string | null;
  /** Grupo IBSCBS: montar sempre que houver CST/classificação nos itens ou totais > 0 (default true quando aplicável) */
  incluirIbsCbs?: boolean;
}

// =============================================
// HELPERS
// =============================================

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function fmt2(v: number | undefined | null): string {
  return round2(Number(v) || 0).toFixed(2);
}

function fmt4(v: number | undefined | null): string {
  return (Number(v) || 0).toFixed(4);
}

function digits(v: string | null | undefined): string {
  return (v || '').replace(/\D/g, '');
}

function tag(nome: string, valor: string | number | null | undefined): string {
  if (valor === null || valor === undefined || valor === '') return '';
  return `<${nome}>${escapeXml(String(valor))}</${nome}>`;
}

function enderecoXml(prefixo: string, dados: {
  logradouro?: string | null; numero?: string | null; bairro?: string | null;
  municipio?: string | null; codigoIbgeMunicipio?: string | null;
  uf?: string | null; cep?: string | null; telefone?: string | null;
}): string {
  const partes = [
    tag('xLgr', dados.logradouro),
    tag('nro', dados.numero),
    tag('xBairro', dados.bairro),
    tag('cMun', digits(dados.codigoIbgeMunicipio)),
    tag('xMun', dados.municipio),
    tag('UF', dados.uf),
    tag('CEP', digits(dados.cep)),
    tag('cPais', '1058'),
    tag('xPais', 'BRASIL'),
    dados.telefone ? tag('fone', digits(dados.telefone)) : '',
  ].filter(Boolean);
  return partes.length > 3 ? `<${prefixo}>${partes.join('')}</${prefixo}>` : '';
}

// =============================================
// GRUPOS POR ITEM
// =============================================

function icmsXml(item: NfeItemInput): string {
  // Simples Nacional: CSOSN (sem destaque de ICMS próprio)
  if (item.csosn) {
    return `<ICMS><CSOSN>${tag('orig', '0')}${tag('CSOSN', item.csosn)}</CSOSN></ICMS>`;
  }
  const cst = (item.cst || '00').padStart(2, '0');
  // CST 60 (ICMS já recolhido - ST): sem base/alíquota próprios
  if (cst === '60') {
    const vBcSt = item.baseIcmsSt ? `<vBCST>${fmt2(item.baseIcmsSt)}</vBCST>` : '';
    const vIcmsSt = item.valorIcmsSt ? `<vICMSST>${fmt2(item.valorIcmsSt)}</vICMSST>` : '';
    return `<ICMS><ICMS60>${tag('orig', '0')}${tag('CST', cst)}${vBcSt}${vIcmsSt}</ICMS60></ICMS>`;
  }
  const aliq = item.baseIcms > 0 ? round2((item.valorIcms / item.baseIcms) * 10000) / 100 : 0;
  return `<ICMS><ICMS00>${tag('orig', '0')}${tag('CST', cst)}${tag('modBC', '3')}<vBC>${fmt2(item.baseIcms)}</vBC><pICMS>${fmt2(aliq)}</pICMS><vICMS>${fmt2(item.valorIcms)}</vICMS></ICMS00></ICMS>`;
}

function ipiXml(item: NfeItemInput): string {
  const vIpi = Number(item.valorIpi) || 0;
  if (vIpi <= 0 && !item.cstIpi) return '';
  const aliq = item.valorTotal > 0 ? round2((vIpi / item.valorTotal) * 10000) / 100 : 0;
  return `<IPI>${tag('CST', (item.cstIpi || '50').padStart(2, '0'))}<vBC>${fmt2(item.valorTotal)}</vBC><pIPI>${fmt2(aliq)}</pIPI><vIPI>${fmt2(vIpi)}</vIPI></IPI>`;
}

function pisXml(item: NfeItemInput): string {
  const v = Number(item.valorPis) || 0;
  const aliq = item.valorTotal > 0 ? round2((v / item.valorTotal) * 10000) / 100 : 0;
  return `<PIS><PISAliq>${tag('CST', (item.cstPis || '01').padStart(2, '0'))}<vBC>${fmt2(item.valorTotal)}</vBC><pPIS>${fmt2(aliq)}</pPIS><vPIS>${fmt2(v)}</vPIS></PISAliq></PIS>`;
}

function cofinsXml(item: NfeItemInput): string {
  const v = Number(item.valorCofins) || 0;
  const aliq = item.valorTotal > 0 ? round2((v / item.valorTotal) * 10000) / 100 : 0;
  return `<COFINS><COFINSAliq>${tag('CST', (item.cstCofins || '01').padStart(2, '0'))}<vBC>${fmt2(item.valorTotal)}</vBC><pCOFINS>${fmt2(aliq)}</pCOFINS><vCOFINS>${fmt2(v)}</vCOFINS></COFINSAliq></COFINS>`;
}

/** Grupo IS (Imposto Seletivo) — só quando houver CST/alíquota/valor. */
function isXml(item: NfeItemInput): string {
  const vIs = Number(item.valorIs) || 0;
  const aliqIs = Number(item.aliqIs) || 0;
  if (!item.cstIs && vIs <= 0 && aliqIs <= 0) return '';
  return `<IS>${tag('CST', item.cstIs)}${aliqIs > 0 ? `<pIS>${fmt2(aliqIs)}</pIS>` : ''}<vIS>${fmt2(vIs)}</vIS></IS>`;
}

/**
 * Grupo IBSCBS do item (NT 2025.002-RTC):
 * CST, cClassTrib, gIBSCBSBase (vBC + créditos presumidos),
 * gIBSUF (pIBSUF/vIBSUF), gIBSMun (pIBSMun/vIBSMun), gCBS (pCBS/vCBS).
 */
function ibsCbsXml(item: NfeItemInput): string {
  const cst = item.cstIbsCbs ? String(item.cstIbsCbs).padStart(3, '0') : '000';
  const cClass = item.cClassTrib ? String(item.cClassTrib).padStart(6, '0') : null;

  const credCbs = (Number(item.valorCredPresCbs) || 0) > 0 && item.cCredPresCbs
    ? `<gCBSCredPres>${tag('cCredPres', item.cCredPresCbs)}<vCredPres>${fmt2(item.valorCredPresCbs)}</vCredPres></gCBSCredPres>`
    : '';
  const credIbs = (Number(item.valorCredPresIbs) || 0) > 0 && item.cCredPresIbs
    ? `<gIBSCredPres>${tag('cCredPres', item.cCredPresIbs)}<vCredPres>${fmt2(item.valorCredPresIbs)}</vCredPres></gIBSCredPres>`
    : '';

  const vIbsUf = Number(item.valorIbsUf) || 0;
  const vIbsMun = Number(item.valorIbsMun) || 0;
  const vCbs = Number(item.valorCbs) || 0;
  const aliqIbsUf = Number(item.aliqIbsUf) || 0;
  const aliqIbsMun = Number(item.aliqIbsMun) || 0;
  const aliqCbs = Number(item.aliqCbs) || 0;

  let xml = `<IBSCBS>${tag('CST', cst)}${tag('cClassTrib', cClass)}`;
  xml += `<gIBSCBSBase><vBC>${fmt2(item.baseIbsCbs ?? item.valorTotal)}</vBC>${credCbs}${credIbs}</gIBSCBSBase>`;
  // Grupos de IBS/CBS: incluir quando a classificação indica tributação
  // (valores ou alíquotas > 0) — CSTs de isenção/imunidade não destacam.
  if (aliqIbsUf > 0 || vIbsUf > 0) {
    xml += `<gIBSUF><pIBSUF>${fmt2(aliqIbsUf)}</pIBSUF><vIBSUF>${fmt2(vIbsUf)}</vIBSUF></gIBSUF>`;
  }
  if (aliqIbsMun > 0 || vIbsMun > 0) {
    xml += `<gIBSMun><pIBSMun>${fmt2(aliqIbsMun)}</pIBSMun><vIBSMun>${fmt2(vIbsMun)}</vIBSMun></gIBSMun>`;
  }
  if (aliqCbs > 0 || vCbs > 0) {
    xml += `<gCBS><pCBS>${fmt2(aliqCbs)}</pCBS><vCBS>${fmt2(vCbs)}</vCBS></gCBS>`;
  }
  xml += `</IBSCBS>`;
  return xml;
}

function detXml(item: NfeItemInput, numeroItem: number, incluirIbsCbs: boolean): string {
  const prod = [
    // cProd derivado da descrição quando não há código próprio
    `<cProd>${escapeXml(String(numeroItem))}</cProd>`,
    `<cEAN>SEM GTIN</cEAN>`,
    `<xProd>${escapeXml(item.descricao)}</xProd>`,
    tag('NCM', digits(item.ncm) || null),
    item.cfop ? tag('CFOP', digits(item.cfop)) : '',
    tag('uCom', item.unidade || 'UN'),
    `<qCom>${fmt4(item.quantidade)}</qCom>`,
    `<vUnCom>${fmt4(item.valorUnitario)}</vUnCom>`,
    `<vProd>${fmt2(item.valorTotal)}</vProd>`,
    `<cEANTrib>SEM GTIN</cEANTrib>`,
    tag('uTrib', item.unidade || 'UN'),
    `<qTrib>${fmt4(item.quantidade)}</qTrib>`,
    `<vUnTrib>${fmt4(item.valorUnitario)}</vUnTrib>`,
    `<indTot>1</indTot>`,
  ].filter(Boolean).join('');

  const imposto = `<imposto>${icmsXml(item)}${ipiXml(item)}${pisXml(item)}${cofinsXml(item)}${isXml(item)}${incluirIbsCbs ? ibsCbsXml(item) : ''}</imposto>`;
  return `<det nItem="${numeroItem}"><prod>${prod}</prod>${imposto}</det>`;
}

// =============================================
// DOCUMENTO
// =============================================

/**
 * Monta o XML da NF-e (pré-assinatura). A chave de acesso deve ser a mesma
 * persistida no documento (campo `chave`); o DV da chave é recalculado
 * apenas para o campo `cDV` do ide.
 */
export function buildNfeXml(input: BuildNfeXmlInput): string {
  const t = input.totais;
  const ufEmitente = (input.emitente.uf || '').toUpperCase();
  const cuf = input.chave.slice(0, 2);
  const cDV = input.chave.slice(-1);
  const cNF = input.chave.slice(23, 31);

  const tpAmb = input.ambiente === 'PRODUCAO' ? '1' : '2';
  const tpNF = (input.tipoOperacao || '1') === '0' ? '0' : '1';
  const dhEmi = input.dhEmissao.toISOString().replace(/\.\d{3}Z$/, '-03:00');

  const temIbsCbsNosItens = input.items.some(
    (i) => i.cstIbsCbs || i.cClassTrib || (Number(i.valorIbs) || 0) > 0 || (Number(i.valorCbs) || 0) > 0 || (Number(i.valorIs) || 0) > 0,
  );
  const temIbsCbsNosTotais = (Number(t.valorIbs) || 0) > 0 || (Number(t.valorCbs) || 0) > 0 || (Number(t.valorIs) || 0) > 0;
  const incluirIbsCbs = input.incluirIbsCbs ?? (temIbsCbsNosItens || temIbsCbsNosTotais);

  // vNF = operação (prod - desc + frete + seg + outro + IPI) + IBS + CBS + IS
  const valorOperacao = round2(
    (Number(t.subtotal) || 0) - (Number(t.desconto) || 0) + (Number(t.frete) || 0)
    + (Number(t.seguro) || 0) + (Number(t.outrasDespesas) || 0) + (Number(t.valorIpi) || 0),
  );
  const vNF = incluirIbsCbs
    ? round2(valorOperacao + (Number(t.valorIbs) || 0) + (Number(t.valorCbs) || 0) + (Number(t.valorIs) || 0))
    : valorOperacao;

  const ide = [
    `<cUF>${escapeXml(cuf)}</cUF>`,
    tag('cNF', cNF),
    tag('natOp', input.naturezaOperacao || 'VENDA DE PRODUTO'),
    tag('mod', input.modelo || '55'),
    tag('serie', String(input.serie || '1').replace(/\D/g, '').replace(/^0+(?=\d)/, '')),
    tag('nNF', String(input.numero).replace(/\D/g, '').replace(/^0+(?=\d)/, '')),
    `<dhEmi>${dhEmi}</dhEmi>`,
    tag('tpNF', tpNF),
    tag('idDest', '1'),
    tag('cMunFG', digits(input.codigoIbgeFatoGerador)),
    tag('tpImp', '1'),
    tag('tpEmis', '1'),
    tag('cDV', cDV),
    tag('tpAmb', tpAmb),
    tag('finNFe', input.finalidade || '1'),
    tag('indFinal', input.consumidorFinal || '1'),
    tag('indPres', '1'),
    tag('procEmi', '0'),
    tag('verProc', 'KiteOS'),
  ].filter(Boolean).join('');

  const crt = regimeTributarioCrt(input.emitente.regimeTributario);
  const emitCnpj = digits(input.emitente.cnpj);
  const emit = [
    emitCnpj ? tag('CNPJ', emitCnpj) : tag('CPF', emitCnpj),
    tag('xNome', input.emitente.razaoSocial),
    tag('xFant', input.emitente.nomeFantasia),
    enderecoXml('enderEmit', input.emitente),
    tag('IE', digits(input.emitente.inscricaoEstadual)),
    tag('CRT', crt),
  ].filter(Boolean).join('');

  const destDoc = digits(input.destinatario.cpfCnpj);
  const destIndIe = input.destinatario.inscricaoEstadual ? '1' : '2';
  const dest = [
    destDoc.length === 14 ? tag('CNPJ', destDoc) : destDoc.length === 11 ? tag('CPF', destDoc) : '',
    tag('xNome', input.destinatario.nome),
    enderecoXml('enderDest', input.destinatario),
    tag('indIEDest', destDoc ? destIndIe : null),
    tag('IE', digits(input.destinatario.inscricaoEstadual)),
  ].filter(Boolean).join('');

  const dets = input.items.map((item, idx) => detXml(item, idx + 1, incluirIbsCbs)).join('');

  const icmsTot = [
    `<vBC>${fmt2(t.baseIcms)}</vBC>`,
    `<vICMS>${fmt2(t.valorIcms)}</vICMS>`,
    `<vICMSDeson>0.00</vICMSDeson>`,
    `<vICMSST>${fmt2(t.valorIcmsSt)}</vICMSST>`,
    `<vProd>${fmt2(t.subtotal)}</vProd>`,
    `<vFrete>${fmt2(t.frete)}</vFrete>`,
    `<vSeg>${fmt2(t.seguro)}</vSeg>`,
    `<vDesc>${fmt2(t.desconto)}</vDesc>`,
    `<vII>0.00</vII>`,
    `<vIPI>${fmt2(t.valorIpi)}</vIPI>`,
    `<vPIS>${fmt2(t.valorPis)}</vPIS>`,
    `<vCOFINS>${fmt2(t.valorCofins)}</vCOFINS>`,
    `<vOutro>${fmt2(t.outrasDespesas)}</vOutro>`,
    `<vNF>${fmt2(vNF)}</vNF>`,
  ].join('');

  const ibsCbsTot = incluirIbsCbs
    ? `<IBSCBSTot><vBCIBSCBS>${fmt2(t.baseIbsCbs)}</vBCIBSCBS><vIBSUF>${fmt2(t.valorIbsUf)}</vIBSUF><vIBSMun>${fmt2(t.valorIbsMun)}</vIBSMun><vIBS>${fmt2(t.valorIbs)}</vIBS><vCBS>${fmt2(t.valorCbs)}</vCBS><vIS>${fmt2(t.valorIs)}</vIS></IBSCBSTot>`
    : '';

  const total = `<total><ICMSTot>${icmsTot}</ICMSTot>${ibsCbsTot}</total>`;

  const cobr = vNF > 0
    ? `<cobr><fat>${tag('nFat', input.numero)}<vOrig>${fmt2(valorOperacao)}</vOrig><vDesc>${fmt2(t.desconto)}</vDesc><vLiq>${fmt2(vNF)}</vLiq></fat></cobr>`
    : '';

  const infAdic = input.observacao
    ? `<infAdic>${tag('infCpl', input.observacao)}</infAdic>`
    : '';

  return `<?xml version="1.0" encoding="UTF-8"?><NFe xmlns="http://www.portalfiscal.inf.br/nfe"><infNFe Id="NFe${escapeXml(input.chave)}" versao="4.00"><ide>${ide}</ide><emit>${emit}</emit>${dest ? `<dest>${dest}</dest>` : ''}${dets}${total}<transp>${tag('modFrete', input.modFrete || '9')}</transp>${cobr}${infAdic}</infNFe></NFe>`;
}

/** true quando o documento deve destacar o grupo IBSCBS (competência/com valores) */
export function documentoTemIbsCbs(totais: NfeTotaisInput): boolean {
  return (Number(totais.valorIbs) || 0) > 0 || (Number(totais.valorCbs) || 0) > 0 || (Number(totais.valorIs) || 0) > 0;
}
