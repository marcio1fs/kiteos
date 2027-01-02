/**
 * Parser de respostas SEFAZ
 * Extrai dados dos envelopes SOAP de retorno
 */

export interface SefazConsultaResult {
  cStat: string         // Código de status
  xMotivo: string       // Descrição do status
  protocolo: string | null  // Número do protocolo
  dhRecbto: string | null   // Data/hora recebimento
  chNFe: string         // Chave de acesso
  cUF: string | null    // Código da UF
  nfeStatus: 'AUTORIZADA' | 'CANCELADA' | 'DENEGADA' | 'INUTILIZADA' | 'NAO_ENCONTRADA' | 'ERRO'
  xmlContent: string | null  // XML da NF-e (se disponível na resposta)
  fornecedorCnpj: string | null  // CNPJ do emitente
}

export interface SefazDownloadResult {
  cStat: string
  xMotivo: string
  chNFe: string
  xmlContent: string | null  // XML autorizado completo
}

/**
 * Extrai valor de tag XML usando regex (mesmo padrão do xml-parser)
 */
function extractValue(xml: string, tag: string): string | null {
  const cleanTag = tag.replace(/[\w]+:/g, '')
  const patterns = [
    new RegExp(`<[\\w]*:?${escapeRegex(cleanTag)}[^>]*>([^<]+)</[\\w]*:?${escapeRegex(cleanTag)}>`, 'i'),
    new RegExp(`<${escapeRegex(cleanTag)}[^>]*>([^<]+)</${escapeRegex(cleanTag)}>`, 'i'),
  ]
  for (const pattern of patterns) {
    const match = xml.match(pattern)
    if (match && match[1]) return match[1].trim()
  }
  return null
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Extrai bloco XML
 */
function extractBlock(xml: string, tag: string): string | null {
  const cleanTag = tag.replace(/[\w]+:/g, '')
  const pattern = new RegExp(
    `<[\\w]*:?${escapeRegex(cleanTag)}[^>]*>([\\s\\S]*?)</[\\w]*:?${escapeRegex(cleanTag)}>`,
    'i'
  )
  const match = xml.match(pattern)
  return match ? match[1] : null
}

/**
 * Mapeia cStat para status interno
 */
function mapCStatToStatus(cStat: string): SefazConsultaResult['nfeStatus'] {
  const authorized = ['100', '150'] // Autorizado o uso da NF-e / Autorizado o uso da NF-e
  const cancelled = ['101', '151', '218'] // Cancelamento / Cancelamento por substituição
  const denied = ['110', '205', '301', '302'] // Uso Denegado
  const unused = ['102', '217', '562'] // Inutilização

  if (authorized.includes(cStat)) return 'AUTORIZADA'
  if (cancelled.includes(cStat)) return 'CANCELADA'
  if (denied.includes(cStat)) return 'DENEGADA'
  if (unused.includes(cStat)) return 'INUTILIZADA'
  if (['516', '517', '518', '563', '564', '565', '567', '568', '578', '579', '580'].includes(cStat)) return 'NAO_ENCONTRADA'

  return 'ERRO'
}

/**
 * Parse da resposta de Consulta Protocolo
 * Extrai dados do envelope SOAP retornado pela SEFAZ
 */
export function parseConsultaProtocoloResponse(soapResponse: string): SefazConsultaResult {
  // Extrair corpo do SOAP
  const body = extractBlock(soapResponse, 'soap:Body') || extractBlock(soapResponse, 'Body') || soapResponse

  // Extrair retConsSitNFe
  const retConsSitNFe = extractBlock(body, 'retConsSitNFe') || body

  const cStat = extractValue(retConsSitNFe, 'cStat') || ''
  const xMotivo = extractValue(retConsSitNFe, 'xMotivo') || 'Resposta não identificada'
  const chNFe = extractValue(retConsSitNFe, 'chNFe') || ''
  const cUF = extractValue(retConsSitNFe, 'cUF')

  // Extrair protocolo de autorização
  let protocolo: string | null = null
  let dhRecbto: string | null = null
  let fornecedorCnpj: string | null = null

  // Buscar protocolo dentro de protNFe
  const protNFeBlock = extractBlock(retConsSitNFe, 'protNFe')
  if (protNFeBlock) {
    protocolo = extractValue(protNFeBlock, 'nProt')
    dhRecbto = extractValue(protNFeBlock, 'dhRecbto')

    // Tentar extrair CNPJ do emitente do XML do protocolo
    const infProtBlock = extractBlock(protNFeBlock, 'infProt')
    if (infProtBlock) {
      // Se houver XML dentro do protocolo, extrair emit/CNPJ
      const emitCnpj = extractValue(infProtBlock, 'CNPJ')
      if (emitCnpj) fornecedorCnpj = emitCnpj
    }
  }

  return {
    cStat,
    xMotivo,
    protocolo,
    dhRecbto,
    chNFe,
    cUF,
    nfeStatus: mapCStatToStatus(cStat),
    xmlContent: null, // Consulta protocolo não retorna XML completo
    fornecedorCnpj,
  }
}

/**
 * Parse da resposta de Download NF-e
 * Extrai XML autorizado da resposta
 */
export function parseDownloadNfeResponse(soapResponse: string): SefazDownloadResult {
  const body = extractBlock(soapResponse, 'soap:Body') || extractBlock(soapResponse, 'Body') || soapResponse

  const retDownloadNFe = extractBlock(body, 'retDownloadNFe') || body

  const cStat = extractValue(retDownloadNFe, 'cStat') || ''
  const xMotivo = extractValue(retDownloadNFe, 'xMotivo') || 'Resposta não identificada'
  const chNFe = extractValue(retDownloadNFe, 'chNFe') || ''

  // Extrair XML da NF-e
  let xmlContent: string | null = null
  const procNFeBlock = extractBlock(retDownloadNFe, 'procNFe')
  if (procNFeBlock) {
    // O procNFe contém o NFe + protNFe completo
    // Precisamos reconstruir o XML com a tag raiz
    xmlContent = `<?xml version="1.0" encoding="UTF-8"?><nfeProc xmlns="http://www.portalfiscal.inf.br/nfe">${procNFeBlock}</nfeProc>`
  }

  // Se não encontrou procNFe, tentar extrair NFe diretamente
  if (!xmlContent) {
    const nfeBlock = extractBlock(retDownloadNFe, 'NFe')
    if (nfeBlock) {
      xmlContent = `<?xml version="1.0" encoding="UTF-8"?><NFe xmlns="http://www.portalfiscal.inf.br/nfe">${nfeBlock}</NFe>`
    }
  }

  return {
    cStat,
    xMotivo,
    chNFe,
    xmlContent,
  }
}

/**
 * Parse da resposta de Status Serviço
 */
export function parseStatusServicoResponse(soapResponse: string): {
  cStat: string
  xMotivo: string
  dhRecbto: string | null
  tMed: string | null
  dhRetorno: string | null
  xObs: string | null
} {
  const body = extractBlock(soapResponse, 'soap:Body') || extractBlock(soapResponse, 'Body') || soapResponse
  const retConsStatServ = extractBlock(body, 'retConsStatServ') || body

  return {
    cStat: extractValue(retConsStatServ, 'cStat') || '',
    xMotivo: extractValue(retConsStatServ, 'xMotivo') || '',
    dhRecbto: extractValue(retConsStatServ, 'dhRecbto'),
    tMed: extractValue(retConsStatServ, 'tMed'),
    dhRetorno: extractValue(retConsStatServ, 'dhRetorno'),
    xObs: extractValue(retConsStatServ, 'xObs'),
  }
}

/**
 * Mapeia código de erro SEFAZ para mensagem amigável
 */
export function mapSefazErrorToFriendly(cStat: string, xMotivo: string): string {
  const errorMap: Record<string, string> = {
    '100': 'NF-e autorizada com sucesso',
    '101': 'NF-e cancelada com sucesso',
    '102': 'Inutilização de número homologada',
    '103': 'Lote recebido com sucesso',
    '104': 'Lote processado',
    '105': 'Lote em processamento',
    '106': 'Lote não localizado',
    '107': 'Serviço em operação',
    '108': 'Serviço paralisado momentaneamente',
    '109': 'Serviço paralisado sem previsão',
    '110': 'Uso denegado',
    '111': 'Consulta cadastro com uma ocorrência',
    '112': 'Consulta cadastro com mais de uma ocorrência',
    '113': 'SCAN desabilitado pela SEFAZ',
    '114': 'SCAN desabilitado pela SEFAZ',
    '128': 'Lote de evento processado',
    '135': 'Evento registrado e vinculado a NF-e',
    '136': 'Evento registrado, mas não vinculado a NF-e',
    '137': 'Nenhum documento localizado para o Destinatário',
    '138': 'Documento localizado para o Destinatário',
    '139': 'Pedido de Download processado',
    '140': 'Download disponibilizado',
    '150': 'Autorizado o uso da NF-e',
    '151': 'Cancelamento de NF-e homologado fora de prazo',
    '155': 'Cancelamento de NF-e homologado fora de prazo',
    '201': 'Rejeição: O numero máximo de numeração a inutilizar ultrapassou o limite',
    '202': 'Rejeição: Falha no reconhecimento da autoria ou integridade do arquivo digital',
    '203': 'Rejeição: Emissor não habilitado para emissão da NF-e',
    '204': 'Rejeição: Duplicidade de NF-e',
    '205': 'Rejeição: NF-e está denegada na base de dados da SEFAZ',
    '206': 'Rejeição: NF-e já está inutilizada na Base de dados da SEFAZ',
    '207': 'Rejeição: CNPJ do emitente inválido',
    '208': 'Rejeição: CNPJ do destinatário inválido',
    '209': 'Rejeição: IE do emitente inválida',
    '210': 'Rejeição: IE do destinatário inválida',
    '212': 'Rejeição: Data de emissão NF-e posterior a data de recebimento',
    '213': 'Rejeição: CNPJ-Base do Emitente difere do CNPJ-Base do Certificado Digital',
    '214': 'Rejeição: Tamanho da mensagem excedeu o limite estabelecido',
    '215': 'Rejeição: Falha no schema XML',
    '216': 'Rejeição: Chave de Acesso difere da cadastrada',
    '217': 'Rejeição: NF-e não consta na base de dados da SEFAZ',
    '218': 'Rejeição: NF-e já está cancelada na base de dados da SEFAZ',
    '219': 'Rejeição: Circulação da NF-e verificada',
    '220': 'Rejeição: NF-e autorizada há mais de 30 dias',
    '221': 'Rejeição: Confirmado o recebimento da NF-e pelo destinatário',
    '222': 'Rejeição: Protocolo de Autorização de Uso difere do cadastrado',
    '223': 'Rejeição: CNPJ do transmissor do lote difere do CNPJ do transmissor da consulta',
    '224': 'Rejeição: A faixa inicial é maior que a faixa final',
    '225': 'Rejeição: Falha no schema XML da NF-e',
    '226': 'Rejeição: Código da UF do Emitente diverge da UF autorizadora',
    '227': 'Rejeição: Erro na composição do Campo ID',
    '228': 'Rejeição: Data de Emissão muito atrasada',
    '229': 'Rejeição: IE do emitente não informada',
    '230': 'Rejeição: IE do emitente não cadastrada',
    '231': 'Rejeição: IE do emitente não vinculada ao CNPJ',
    '232': 'Rejeição: IE do destinatário não informada',
    '233': 'Rejeição: IE do destinatário não cadastrada',
    '234': 'Rejeição: IE do destinatário não vinculada ao CNPJ',
    '235': 'Rejeição: Inscrição SUFRAMA inválida',
    '236': 'Rejeição: Chave de Acesso com dígito verificador inválido',
    '237': 'Rejeição: CPF do destinatário inválido',
    '238': 'Rejeição: Cabeçalho - Versão do arquivo XML superior a Versão vigente',
    '239': 'Rejeição: Cabeçalho - Versão do arquivo XML não suportada',
    '240': 'Rejeição: Cancelamento/Inutilização - Irregularidade Fiscal do Emitente',
    '241': 'Rejeição: Um número da faixa já foi utilizado',
    '242': 'Rejeição: Elemento nfeCabecMsg inexistente no SOAP Header',
    '243': 'Rejeição: XML Mal Formado',
    '244': 'Rejeição: CNPJ do Certificado Digital difere do CNPJ da Matriz e do CNPJ do Emitente',
    '245': 'Rejeição: CNPJ Emitente não cadastrado',
    '246': 'Rejeição: CNPJ Destinatário não cadastrado',
    '247': 'Rejeição: Sigla da UF do Emitente diverge da UF autorizadora',
    '248': 'Rejeição: UF do Recibo diverge da UF autorizadora',
    '249': 'Rejeição: UF da Chave de Acesso diverge da UF autorizadora',
    '250': 'Rejeição: UF diverge da UF autorizadora',
    '251': 'Rejeição: UF/Município destinatário não pertence a SUFRAMA',
    '252': 'Rejeição: Ambiente informado diverge do Ambiente de recebimento',
    '253': 'Rejeição: Digito Verificador da chave de acesso composta inválido',
    '254': 'Rejeição: NF-e complementar não possui NF referenciada',
    '255': 'Rejeição: NF-e complementar possui mais de uma NF referenciada',
    '256': 'Rejeição: Uma NF-e da faixa já está inutilizada na Base de dados da SEFAZ',
    '257': 'Rejeição: Solicitante não habilitado para emissão da NF-e',
    '258': 'Rejeição: CNPJ da consulta inválido',
    '259': 'Rejeição: CNPJ da consulta não cadastrado como contribuinte',
    '260': 'Rejeição: IE da consulta inválida',
    '261': 'Rejeição: IE da consulta não cadastrada como contribuinte',
    '262': 'Rejeição: UF não fornece consulta por CPF',
    '263': 'Rejeição: CPF da consulta inválido',
    '264': 'Rejeição: CPF da consulta não cadastrado como contribuinte',
    '265': 'Rejeição: Sigla da UF da consulta difere da UF do Web Service',
    '266': 'Rejeição: Série utilizada não permitida no Web Service',
    '267': 'Rejeição: NF Complementar referencia uma NF-e inexistente',
    '268': 'Rejeição: NF Complementar referencia uma NF-e cancelada',
    '269': 'Rejeição: CNPJ Emitente da NF Complementar difere do CNPJ da NF Referenciada',
    '270': 'Rejeição: Código Município do Fato Gerador: dígito inválido',
    '271': 'Rejeição: Código Município do Fato Gerador: difere da UF do emitente',
    '272': 'Rejeição: Código Município do Destinatário: dígito inválido',
    '273': 'Rejeição: Código Município do Destinatário: difere da UF do Destinatário',
    '274': 'Rejeição: Código Município do Local de Retirada: dígito inválido',
    '275': 'Rejeição: Código Município do Local de Retirada: difere da UF do Local de Retirada',
    '276': 'Rejeição: Código Município do Local de Entrega: dígito inválido',
    '277': 'Rejeição: Código Município do Local de Entrega: difere da UF do Local de Entrega',
    '278': 'Rejeição: Código Município do Local de Carregamento: dígito inválido',
    '279': 'Rejeição: Código Município do Local de Carregamento: difere da UF do Local de Carregamento',
    '280': 'Rejeição: Certificado Transmissor inválido',
    '281': 'Rejeição: Certificado Transmissor distinto do cadastrado',
    '282': 'Rejeição: Certificado Transmissor revogado',
    '283': 'Rejeição: Certificado Transmissor data validade',
    '284': 'Rejeição: Certificado Transmissor sem CNPJ',
    '285': 'Rejeição: Solicitante de inutilização não tem relação com o CNPJ Emitente',
    '286': 'Rejeição: Certificado Transmissor erro na cadeia',
    '287': 'Rejeição: CNPJ Destinatário não pertence a SUFRAMA',
    '288': 'Rejeição: Solicitante de cancelamento não tem relação com o CNPJ Emitente',
    '289': 'Rejeição: CNPJ emitente não cadastrado',
    '290': 'Rejeição: Certificado Transmissor não cadastrado',
    '291': 'Rejeição: Certificado Transmissor difere do cadastrado',
    '292': 'Rejeição: Certificado Transmissor sem CNPJ/CPF',
    '293': 'Rejeição: Certificado Transmissor não habilitado para consulta',
    '294': 'Rejeição: Certificado Transmissor não habilitado para envio de NF-e',
    '295': 'Rejeição: Certificado Transmissor não habilitado para cancelamento',
    '296': 'Rejeição: Certificado Transmissor não habilitado para inutilização',
    '297': 'Rejeição: Assinatura difere do calculado',
    '298': 'Rejeição: Assinatura difere do padrão do Projeto',
    '299': 'Rejeição: XML da área de dados com codificação diferente de UTF-8',
    '301': 'Rejeição: Irregularidade Fiscal do Emitente',
    '302': 'Rejeição: Irregularidade Fiscal do Destinatário',
    '303': 'Rejeição: Uso Denegado: Destinatário não habilitado a operar na UF',
    '304': 'Rejeição: Pedido de cancelamento para NF-e com evento da SUFRAMA',
    '305': 'Rejeição: Pedido de cancelamento para NF-e com evento de confirmação de recebimento',
    '306': 'Rejeição: Pedido de cancelamento para NF-e com evento de confirmação de entrega',
    '307': 'Rejeição: Pedido de cancelamento para NF-e com evento de compre para entrega',
    '308': 'Rejeição: Pedido de cancelamento para NF-e com evento de desconhecimento da operação',
    '309': 'Rejeição: Pedido de cancelamento para NF-e com evento de operação não realizada',
    '316': 'Rejeição: NF-e referenciada com chave de acesso inexistente',
    '317': 'Rejeição: NF-e referenciada com chave de acesso inválida',
    '318': 'Rejeição: NF-e referenciada com CPF/CNPJ divergente',
    '319': 'Rejeição: NF-e referenciada com UF divergente',
    '320': 'Rejeição: NF-e referenciada com data de emissão divergente',
    '321': 'Rejeição: NF-e referenciada com modelo divergente',
    '322': 'Rejeição: NF-e referenciada com série divergente',
    '323': 'Rejeição: NF-e referenciada com número divergente',
    '324': 'Rejeição: NF-e referenciada com CST incompatível',
    '325': 'Rejeição: NF-e referenciada com CFOP incompatível',
    '326': 'Rejeição: NF-e referenciada com CFOP incompatível com operação de entrada',
    '327': 'Rejeição: CFOP incompatível com operação de entrada',
    '328': 'Rejeição: CFOP incompatível com operação de saída',
    '329': 'Rejeição: CFOP incompatível com operação interestadual',
    '330': 'Rejeição: CFOP incompatível com operação com exterior',
    '331': 'Rejeição: CFOP incompatível com operação interna',
    '332': 'Rejeição: CFOP incompatível com operação interestadual',
    '333': 'Rejeição: CFOP incompatível com operação com exterior',
    '334': 'Rejeição: Número da parcela inválido',
    '335': 'Rejeição: Número da parcela maior que o número de parcelas',
    '336': 'Rejeição: Informado o grupo de exportação no item para CFOP que não é de exportação',
    '337': 'Rejeição: Informado o grupo de exportação sem indicador de exportação',
    '338': 'Rejeição: Grupo de exportação indicado, mas não informado',
    '339': 'Rejeição: Grupo de exportação não informado para CFOP de exportação',
    '340': 'Rejeição: Grupo de exportação não informado para indicador de exportação',
    '341': 'Rejeição: Grupo de exportação informado para CFOP que não é de exportação',
    '342': 'Rejeição: Grupo de exportação informado sem indicador de exportação',
    '402': 'Rejeição: XML da área de dados com codificação diferente de UTF-8',
    '404': 'Rejeição: Uso de prefixo de namespace não permitido',
    '407': 'Rejeição: O CPF só deve ser informado no caso de contribuinte pessoa física',
    '409': 'Rejeição: Campo cUF inexistente no elemento nfeCabecMsg do SOAP Header',
    '410': 'Rejeição: UF informada no campo cUF não é atendida pelo WebService',
    '411': 'Rejeição: Campo versaoDados inexistente no elemento nfeCabecMsg do SOAP Header',
    '413': 'Rejeição: Código de Município inválido',
    '414': 'Rejeição: CNPJ ou CPF inválido',
    '415': 'Rejeição: O grupo de informações do Transporte é obrigatório para a operação',
    '416': 'Rejeição: O grupo de informações do Transporte não deve ser informado',
    '417': 'Rejeição: Total do ICMS superior ao valor do item',
    '418': 'Rejeição: Total do IPI superior ao valor do item',
    '419': 'Rejeição: Total do PIS superior ao valor do item',
    '420': 'Rejeição: Total do COFINS superior ao valor do item',
    '421': 'Rejeição: Total do ICMS-ST superior ao valor do item',
    '422': 'Rejeição: Total do FCP superior ao valor do item',
    '423': 'Rejeição: O grupo de informações do IPI é obrigatório para a operação',
    '424': 'Rejeição: O grupo de informações do IPI não deve ser informado',
    '425': 'Rejeição: O grupo de informações do II é obrigatório para a operação',
    '426': 'Rejeição: O grupo de informações do II não deve ser informado',
    '427': 'Rejeição: O grupo de informações do PIS é obrigatório para a operação',
    '428': 'Rejeição: O grupo de informações do PIS não deve ser informado',
    '429': 'Rejeição: O grupo de informações do COFINS é obrigatório para a operação',
    '430': 'Rejeição: O grupo de informações do COFINS não deve ser informado',
    '431': 'Rejeição: O grupo de informações do ICMS-ST é obrigatório para a operação',
    '432': 'Rejeição: O grupo de informações do ICMS-ST não deve ser informado',
    '433': 'Rejeição: O grupo de informações do FCP é obrigatório para a operação',
    '434': 'Rejeição: O grupo de informações do FCP não deve ser informado',
    '435': 'Rejeição: O grupo de informações do ICMS desonerado é obrigatório',
    '436': 'Rejeição: O grupo de informações do ICMS desonerado não deve ser informado',
    '437': 'Rejeição: O grupo de informações do ICMS-ST desonerado é obrigatório',
    '438': 'Rejeição: O grupo de informações do ICMS-ST desonerado não deve ser informado',
    '439': 'Rejeição: Informado ICMS desonerado sem motivo de desoneração',
    '440': 'Rejeição: Informado ICMS-ST desonerado sem motivo de desoneração',
    '441': 'Rejeição: Informado ICMS desonerado em operação que não permite desoneração',
    '442': 'Rejeição: Informado ICMS-ST desonerado em operação que não permite desoneração',
    '443': 'Rejeição: Valor do ICMS desonerado difere do produto Base de Cálculo e Alíquota',
    '444': 'Rejeição: Valor do ICMS-ST desonerado difere do produto Base de Cálculo e Alíquota',
    '445': 'Rejeição: O grupo de informações do ICMS-UF destino é obrigatório para a operação',
    '446': 'Rejeição: O grupo de informações do ICMS-UF destino não deve ser informado',
    '447': 'Rejeição: O grupo de informações do ICMS partilha é obrigatório para a operação',
    '448': 'Rejeição: O grupo de informações do ICMS partilha não deve ser informado',
    '449': 'Rejeição: O grupo de informações do FCP retido é obrigatório para a operação',
    '450': 'Rejeição: O grupo de informações do FCP retido não deve ser informado',
    '451': 'Rejeição: O grupo de informações do FCP retido é obrigatório para a operação',
    '452': 'Rejeição: O grupo de informações do FCP retido não deve ser informado',
    '453': 'Rejeição: Valor do FCP retido difere do produto Base de Cálculo e Alíquota',
    '454': 'Rejeição: Valor do ICMS retido difere do produto Base de Cálculo e Alíquota',
    '455': 'Rejeição: O grupo de informações do ICMS retido é obrigatório para a operação',
    '456': 'Rejeição: O grupo de informações do ICMS retido não deve ser informado',
    '457': 'Rejeição: O grupo de informações do ICMS retido é obrigatório para a operação',
    '458': 'Rejeição: O grupo de informações do ICMS retido não deve ser informado',
    '459': 'Rejeição: O grupo de informações do ICMS retido é obrigatório para a operação',
    '460': 'Rejeição: O grupo de informações do ICMS retido não deve ser informado',
    '461': 'Rejeição: O grupo de informações do ICMS retido é obrigatório para a operação',
    '462': 'Rejeição: O grupo de informações do ICMS retido não deve ser informado',
    '463': 'Rejeição: O grupo de informações do ICMS retido é obrigatório para a operação',
    '464': 'Rejeição: O grupo de informações do ICMS retido não deve ser informado',
    '465': 'Rejeição: O grupo de informações do ICMS retido é obrigatório para a operação',
    '466': 'Rejeição: O grupo de informações do ICMS retido não deve ser informado',
    '467': 'Rejeição: O grupo de informações do ICMS retido é obrigatório para a operação',
    '468': 'Rejeição: O grupo de informações do ICMS retido não deve ser informado',
    '469': 'Rejeição: O grupo de informações do ICMS retido é obrigatório para a operação',
    '470': 'Rejeição: O grupo de informações do ICMS retido não deve ser informado',
    '471': 'Rejeição: O grupo de informações do ICMS retido é obrigatório para a operação',
    '472': 'Rejeição: O grupo de informações do ICMS retido não deve ser informado',
    '473': 'Rejeição: O grupo de informações do ICMS retido é obrigatório para a operação',
    '474': 'Rejeição: O grupo de informações do ICMS retido não deve ser informado',
    '475': 'Rejeição: O grupo de informações do ICMS retido é obrigatório para a operação',
    '476': 'Rejeição: O grupo de informações do ICMS retido não deve ser informado',
    '477': 'Rejeição: O grupo de informações do ICMS retido é obrigatório para a operação',
    '478': 'Rejeição: O grupo de informações do ICMS retido não deve ser informado',
    '479': 'Rejeição: O grupo de informações do ICMS retido é obrigatório para a operação',
    '480': 'Rejeição: O grupo de informações do ICMS retido não deve ser informado',
    '481': 'Rejeição: O grupo de informações do ICMS retido é obrigatório para a operação',
    '482': 'Rejeição: O grupo de informações do ICMS retido não deve ser informado',
    '483': 'Rejeição: O grupo de informações do ICMS retido é obrigatório para a operação',
    '484': 'Rejeição: O grupo de informações do ICMS retido não deve ser informado',
    '485': 'Rejeição: O grupo de informações do ICMS retido é obrigatório para a operação',
    '486': 'Rejeição: O grupo de informações do ICMS retido não deve ser informado',
    '487': 'Rejeição: O grupo de informações do ICMS retido é obrigatório para a operação',
    '488': 'Rejeição: O grupo de informações do ICMS retido não deve ser informado',
    '489': 'Rejeição: O grupo de informações do ICMS retido é obrigatório para a operação',
    '490': 'Rejeição: O grupo de informações do ICMS retido não deve ser informado',
    '491': 'Rejeição: O grupo de informações do ICMS retido é obrigatório para a operação',
    '492': 'Rejeição: O grupo de informações do ICMS retido não deve ser informado',
    '493': 'Rejeição: O grupo de informações do ICMS retido é obrigatório para a operação',
    '494': 'Rejeição: O grupo de informações do ICMS retido não deve ser informado',
    '495': 'Rejeição: O grupo de informações do ICMS retido é obrigatório para a operação',
    '496': 'Rejeição: O grupo de informações do ICMS retido não deve ser informado',
    '497': 'Rejeição: O grupo de informações do ICMS retido é obrigatório para a operação',
    '498': 'Rejeição: O grupo de informações do ICMS retido não deve ser informado',
    '499': 'Rejeição: O grupo de informações do ICMS retido é obrigatório para a operação',
    '500': 'Rejeição: O grupo de informações do ICMS retido não deve ser informado',
    '501': 'Rejeição: O grupo de informações do ICMS retido é obrigatório para a operação',
    '502': 'Rejeição: O grupo de informações do ICMS retido não deve ser informado',
    '503': 'Rejeição: O grupo de informações do ICMS retido é obrigatório para a operação',
    '504': 'Rejeição: O grupo de informações do ICMS retido não deve ser informado',
    '505': 'Rejeição: O grupo de informações do ICMS retido é obrigatório para a operação',
    '506': 'Rejeição: O grupo de informações do ICMS retido não deve ser informado',
    '507': 'Rejeição: O grupo de informações do ICMS retido é obrigatório para a operação',
    '508': 'Rejeição: O grupo de informações do ICMS retido não deve ser informado',
    '509': 'Rejeição: O grupo de informações do ICMS retido é obrigatório para a operação',
    '510': 'Rejeição: O grupo de informações do ICMS retido não deve ser informado',
    '511': 'Rejeição: O grupo de informações do ICMS retido é obrigatório para a operação',
    '512': 'Rejeição: O grupo de informações do ICMS retido não deve ser informado',
    '513': 'Rejeição: O grupo de informações do ICMS retido é obrigatório para a operação',
    '514': 'Rejeição: O grupo de informações do ICMS retido não deve ser informado',
    '515': 'Rejeição: O grupo de informações do ICMS retido é obrigatório para a operação',
    '516': 'Rejeição: O grupo de informações do ICMS retido não deve ser informado',
    '517': 'Rejeição: NF-e não encontra-se autorizada para uso',
    '518': 'Rejeição: Data de autorização inválida',
    '519': 'Rejeição: CFOP de entrada para NF-e de saída',
    '520': 'Rejeição: CFOP de saída para NF-e de entrada',
    '521': 'Rejeição: CFOP de operação interna para UF diferente',
    '522': 'Rejeição: CFOP de operação externa para UF igual',
    '523': 'Rejeição: CFOP não permitido para operação',
    '524': 'Rejeição: CFOP inválido para operação',
    '525': 'Rejeição: CFOP inválido para operação',
    '526': 'Rejeição: CFOP inválido para operação',
    '527': 'Rejeição: CFOP inválido para operação',
    '528': 'Rejeição: CFOP inválido para operação',
    '529': 'Rejeição: CFOP inválido para operação',
    '530': 'Rejeição: CFOP inválido para operação',
    '531': 'Rejeição: Total da NF-e diverge do calculado',
    '532': 'Rejeição: Diferença de arredondamento',
    '533': 'Rejeição: Total da NF-e superior ao valor limite',
    '534': 'Rejeição: Total da NF-e inferior ao valor limite',
    '535': 'Rejeição: Total do ICMS superior ao limite',
    '536': 'Rejeição: Total do ICMS-ST superior ao limite',
    '537': 'Rejeição: Total do IPI superior ao limite',
    '538': 'Rejeição: Total do PIS superior ao limite',
    '539': 'Rejeição: Total do COFINS superior ao limite',
    '540': 'Rejeição: Total do FCP superior ao limite',
    '541': 'Rejeição: Total do FCP retido superior ao limite',
    '542': 'Rejeição: Total do FCP retido anteriormente por ST superior ao limite',
    '543': 'Rejeição: Total do FCP retido por ST superior ao limite',
    '544': 'Rejeição: Total do FCP retido anteriormente por ST superior ao limite',
    '545': 'Rejeição: Total do FCP retido por ST superior ao limite',
    '546': 'Rejeição: Total do FCP retido anteriormente por ST superior ao limite',
    '547': 'Rejeição: Total do FCP retido por ST superior ao limite',
    '548': 'Rejeição: Total do FCP retido anteriormente por ST superior ao limite',
    '549': 'Rejeição: Total do FCP retido por ST superior ao limite',
    '550': 'Rejeição: Total do FCP retido anteriormente por ST superior ao limite',
    '551': 'Rejeição: Total do FCP retido por ST superior ao limite',
    '552': 'Rejeição: Total do FCP retido anteriormente por ST superior ao limite',
    '553': 'Rejeição: Total do FCP retido por ST superior ao limite',
    '554': 'Rejeição: Total do FCP retido anteriormente por ST superior ao limite',
    '555': 'Rejeição: Total do FCP retido por ST superior ao limite',
    '556': 'Rejeição: Total do FCP retido anteriormente por ST superior ao limite',
    '557': 'Rejeição: Total do FCP retido por ST superior ao limite',
    '558': 'Rejeição: Total do FCP retido anteriormente por ST superior ao limite',
    '559': 'Rejeição: Total do FCP retido por ST superior ao limite',
    '560': 'Rejeição: Total do FCP retido anteriormente por ST superior ao limite',
    '561': 'Rejeição: Total do FCP retido por ST superior ao limite',
    '562': 'Rejeição: Chave de Acesso informada não existe',
    '563': 'Rejeição: Já existe pedido de inutilização com a mesma faixa de número',
    '564': 'Rejeição: A faixa a inutilizar não pertence ao emitente',
    '565': 'Rejeição: Faixa sem utilização',
    '566': 'Rejeição: NF-e já existe com a chave de acesso informada',
    '567': 'Rejeição: Lote não admite NF-e com CPF/CNPJ diferente',
    '568': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '569': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '570': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '571': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '572': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '573': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '574': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '575': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '576': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '577': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '578': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '579': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '580': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '581': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '582': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '583': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '584': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '585': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '586': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '587': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '588': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '589': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '590': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '591': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '592': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '593': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '594': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '595': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '596': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '597': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '598': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '599': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '600': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '601': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '602': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '603': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '604': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '605': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '606': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '607': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '608': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '609': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '610': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '611': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '612': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '613': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '614': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '615': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '616': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '617': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '618': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '619': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '620': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '621': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '622': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '623': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '624': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '625': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '626': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '627': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '628': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '629': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '630': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '631': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '632': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '633': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '634': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '635': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '636': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '637': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '638': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '639': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '640': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '641': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '642': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '643': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '644': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '645': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '646': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '647': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '648': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '649': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '650': 'Rejeição: Emissor não habilitado para emissão de NF-e',
    '651': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '652': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '653': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '654': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '655': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '656': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '657': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '658': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '659': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '660': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '661': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '662': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '663': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '664': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '665': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '666': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '667': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '668': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '669': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '670': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '671': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '672': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '673': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '674': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '675': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '676': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '677': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '678': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '679': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '680': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '681': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '682': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '683': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '684': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '685': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '686': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '687': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '688': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '689': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '690': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '691': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '692': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '693': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '694': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '695': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '696': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '697': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '698': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '699': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '700': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '701': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '702': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '703': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '704': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '705': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '706': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '707': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '708': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '709': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '710': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '711': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '712': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '713': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '714': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '715': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '716': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '717': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '718': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '719': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '720': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '721': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '722': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '723': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '724': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '725': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '726': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '727': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '728': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '729': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '730': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '731': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '732': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '733': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '734': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '735': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '736': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '737': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '738': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '739': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '740': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '741': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '742': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '743': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '744': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '745': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '746': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '747': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '748': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '749': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '750': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '751': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '752': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '753': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '754': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '755': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '756': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '757': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '758': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '759': 'Rejeição: NF-e with CPF/CNPJ diferente do pedido de cancelamento',
    '760': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '761': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '762': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '763': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '764': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '765': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '766': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '767': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '768': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '769': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '770': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '771': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '772': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '773': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '774': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '775': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '776': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '777': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '778': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '779': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '780': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '781': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '782': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '783': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '784': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '785': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '786': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '787': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '788': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '789': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '790': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '791': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '792': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '793': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '794': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '795': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '796': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '797': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '798': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '799': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '800': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '801': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '802': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '803': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '804': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '805': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '806': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '807': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '808': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '809': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '810': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '811': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '812': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '813': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '814': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '815': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '816': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '817': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '818': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '819': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '820': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '821': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '822': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '823': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '824': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '825': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '826': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '827': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '828': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '829': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '830': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '831': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '832': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '833': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '834': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '835': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '836': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '837': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '838': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '839': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '840': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '841': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '842': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '843': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '844': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '845': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '846': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '847': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '848': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '849': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '850': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '851': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '852': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '853': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '854': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '855': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '856': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '857': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '858': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '859': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '860': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '861': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '862': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '863': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '864': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '865': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '866': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '867': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '868': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '869': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '870': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '871': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '872': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '873': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '874': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '875': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '876': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '877': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '878': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '879': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '880': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '881': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '882': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '883': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '884': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '885': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '886': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '887': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '888': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '889': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '890': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '891': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '892': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '893': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '894': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '895': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '896': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '897': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '898': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '899': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '900': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '901': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '902': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '903': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '904': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '905': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '906': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '907': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '908': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '909': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '910': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '911': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '912': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '913': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '914': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '915': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '916': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '917': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '918': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '919': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '920': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '921': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '922': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '923': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '924': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '925': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '926': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '927': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '928': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '929': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '930': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '931': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '932': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '933': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '934': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '935': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '936': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '937': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '938': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '939': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '940': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '941': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '942': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '943': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '944': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '945': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '946': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '947': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '948': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '949': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '950': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '951': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '952': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '953': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '954': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '955': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '956': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '957': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '958': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '959': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '960': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '961': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '962': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '963': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '964': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '965': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '966': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '967': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '968': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '969': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '970': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '971': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '972': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '973': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '974': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '975': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '976': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '977': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '978': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '979': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '980': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '981': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '982': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '983': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '984': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '985': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '986': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '987': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '988': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '989': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '990': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '991': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    '992': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de download',
    '993': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de evento',
    '994': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta cadastro',
    '995': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de status serviço',
    '996': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de inutilização',
    '997': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de cancelamento',
    '998': 'Rejeição: NF-e com CPF/CNPJ diferente do pedido de consulta',
    // Reforma Tributária (NT 2025.002-RTC) — grupo IBSCBS/IS
    '1020': 'Rejeição: Grupo IBSCBS inválido ou divergente (Reforma Tributária)',
    '1021': 'Rejeição: CST IBS/CBS inválida ou divergente da cClassTrib informada',
    '1022': 'Rejeição: cClassTrib IBS/CBS inválida ou inexistente',
    '1023': 'Rejeição: Base de cálculo do IBS/CBS divergente',
    '1024': 'Rejeição: Alíquota/valores do IBS/CBS divergentes',
    '1025': 'Rejeição: Totais IBSCBSTot divergentes (vIBS/vCBS/vIS)',
    '1115': 'Rejeição: Grupo IBSCBS obrigatório não informado (Reforma Tributária)',
    // Note: '999' is intentionally NOT mapped here — it is not a real SEFAZ code.
    // For unknown/unmapped cStats, we fall back to returning the raw xMotivo from SEFAZ.
  }

  // AUD-06 FIX: Return the mapped friendly message if available.
  // For unknown codes, prefer the raw xMotivo provided by SEFAZ (more specific than a generic fallback).
  if (errorMap[cStat]) {
    return errorMap[cStat];
  }
  return xMotivo || `Código SEFAZ ${cStat}: resposta não mapeada`;
}

// =============================================
// AUTORIZAÇÃO DE NF-e (retEnviNFe)
// =============================================

export interface SefazAutorizacaoResult {
  /** cStat do lote (100 autorizada, 103/104 lote processando, demais = rejeição) */
  cStat: string
  xMotivo: string
  /** Número do recibo (cStat 103/104) */
  nRecibo: string | null
  /** Protocolo de autorização (quando cStat 100, dentro do protNFe) */
  protocolo: string | null
  dhRecbto: string | null
  chNFe: string
  autorizada: boolean
  /** Bloco protNFe da resposta (quando presente) */
  protNfeXml: string | null
}

/**
 * Interpreta a resposta do serviço NFeAutorizacao4 (retEnviNFe).
 * Com indSinc=1 e autorização, o protNFe vem aninhado no retorno.
 */
export function parseAutorizacaoResponse(soapResponse: string): SefazAutorizacaoResult {
  const retEnviNFe = extractBlock(soapResponse, 'retEnviNFe') || soapResponse
  const protBlock = extractBlock(retEnviNFe, 'protNFe')
  const infProt = protBlock ? (extractBlock(protBlock, 'infProt') || protBlock) : null

  const cStatLote = extractValue(retEnviNFe, 'cStat') || ''
  const cStatProt = infProt ? extractValue(infProt, 'cStat') : null

  // Autorizada: protNFe com cStat 100/150 — ou o próprio lote com cStat 100
  const autorizada = !!infProt && (cStatProt === '100' || cStatProt === '150')

  return {
    cStat: autorizada ? (cStatProt || '100') : cStatLote,
    xMotivo: (infProt ? extractValue(infProt, 'xMotivo') : null) || extractValue(retEnviNFe, 'xMotivo') || '',
    nRecibo: extractValue(retEnviNFe, 'nRec') || extractValue(retEnviNFe, 'nRecibo'),
    protocolo: infProt ? extractValue(infProt, 'nProt') : null,
    dhRecbto: infProt ? extractValue(infProt, 'dhRecbto') : extractValue(retEnviNFe, 'dhRecbto'),
    chNFe: (infProt ? extractValue(infProt, 'chNFe') : null) || extractValue(retEnviNFe, 'chNFe') || '',
    autorizada,
    protNfeXml: protBlock ? `<protNFe xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00">${protBlock}</protNFe>` : null,
  }
}
