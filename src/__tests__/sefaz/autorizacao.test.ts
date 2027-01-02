/**
 * Testes da Fase 2 — Autorização de NF-e na SEFAZ:
 * - builder XML da NF-e com grupo IBSCBS/IS e totais IBSCBSTot (vNF com RT)
 * - envelope SOAP NFeAutorizacao4 (enviNFe/indSinc)
 * - parser do retEnviNFe (autorizada 100, lote 103, rejeição RT 1115)
 * - URL de autorização derivada por UF
 */

import { describe, it, expect } from 'vitest'
import { buildNfeXml } from '@/lib/nfe/xml-builder'
import { buildAutorizacaoEnvelope } from '@/lib/sefaz/soap-builder'
import { parseAutorizacaoResponse } from '@/lib/sefaz/response-parser'
import { getAutorizacaoUrl } from '@/lib/sefaz/endpoints'

const CHAVE = '29260398765432000190550010000001231000001238'

function xmlBase() {
  return buildNfeXml({
    chave: CHAVE,
    numero: '123',
    serie: '1',
    dhEmissao: new Date('2027-03-15T12:00:00Z'),
    ambiente: 'HOMOLOGACAO',
    emitente: {
      cnpj: '98.765.432/0001-10',
      razaoSocial: 'Oficina Teste LTDA',
      regimeTributario: 'REGIME_NORMAL',
      logradouro: 'Rua A',
      municipio: 'Salvador',
      uf: 'BA',
      cep: '40000-000',
    },
    destinatario: {
      cpfCnpj: '12.345.678/0001-90',
      nome: 'Cliente PJ',
      logradouro: 'Rua B',
      municipio: 'Salvador',
      uf: 'BA',
    },
    items: [
      {
        descricao: 'Peça <teste> & cia',
        ncm: '87089990',
        cfop: '5102',
        cst: '00',
        quantidade: 2,
        unidade: 'UN',
        valorUnitario: 500,
        valorTotal: 1000,
        baseIcms: 1000,
        valorIcms: 180,
        valorPis: 16.5,
        valorCofins: 76,
        cstIbsCbs: '000',
        cClassTrib: '000001',
        baseIbsCbs: 1000,
        aliqIbsUf: 0.05,
        valorIbsUf: 0.5,
        aliqIbsMun: 0.05,
        valorIbsMun: 0.5,
        valorIbs: 1,
        aliqCbs: 10.4,
        valorCbs: 104,
        valorIs: 0,
      },
    ],
    totais: {
      subtotal: 1000,
      desconto: 0,
      baseIcms: 1000,
      valorIcms: 180,
      valorIpi: 0,
      valorPis: 16.5,
      valorCofins: 76,
      baseIbsCbs: 1000,
      valorIbsUf: 0.5,
      valorIbsMun: 0.5,
      valorIbs: 1,
      valorCbs: 104,
      valorIs: 0,
    },
  })
}

describe('buildNfeXml (Fase 2)', () => {
  it('monta infNFe com a chave, ide e emitente/destinatário', () => {
    const xml = xmlBase()
    expect(xml).toContain(`Id="NFe${CHAVE}"`)
    expect(xml).toContain('<mod>55</mod>')
    expect(xml).toContain('<tpAmb>2</tpAmb>')
    expect(xml).toContain('<CNPJ>12345678000190</CNPJ>')
    expect(xml).toContain('<CRT>3</CRT>')
  })

  it('inclui grupo IBSCBS por item com gIBSUF/gIBSMun/gCBS', () => {
    const xml = xmlBase()
    expect(xml).toContain('<IBSCBS>')
    expect(xml).toContain('<CST>000</CST>')
    expect(xml).toContain('<cClassTrib>000001</cClassTrib>')
    expect(xml).toContain('<gIBSUF><pIBSUF>0.05</pIBSUF><vIBSUF>0.50</vIBSUF></gIBSUF>')
    expect(xml).toContain('<gCBS><pCBS>10.40</pCBS><vCBS>104.00</vCBS></gCBS>')
  })

  it('totais: IBSCBSTot e vNF com IBS/CBS somados (1105.00)', () => {
    const xml = xmlBase()
    expect(xml).toContain('<IBSCBSTot>')
    expect(xml).toContain('<vBCIBSCBS>1000.00</vBCIBSCBS>')
    expect(xml).toContain('<vIBS>1.00</vIBS>')
    expect(xml).toContain('<vNF>1105.00</vNF>')
  })

  it('escapa caracteres especiais da descrição', () => {
    const xml = xmlBase()
    expect(xml).toContain('Peça &lt;teste&gt; &amp; cia')
    expect(xml).not.toContain('<teste>')
  })

  it('sem IBSCBS quando incluirIbsCbs=false e sem valores', () => {
    const xml = buildNfeXml({
      chave: CHAVE,
      numero: '124',
      dhEmissao: new Date('2025-06-01T12:00:00Z'),
      ambiente: 'HOMOLOGACAO',
      incluirIbsCbs: false,
      emitente: { cnpj: '98765432000110', razaoSocial: 'Oficina', regimeTributario: 'SIMPLES_NACIONAL' },
      destinatario: { nome: 'Cliente', cpfCnpj: '12345678909' },
      items: [{
        descricao: 'Serviço', cfop: '5102', csosn: '102', quantidade: 1, unidade: 'UN',
        valorUnitario: 100, valorTotal: 100, baseIcms: 100, valorIcms: 0,
        valorPis: 0, valorCofins: 0,
      }],
      totais: {
        subtotal: 100, desconto: 0, baseIcms: 100, valorIcms: 0, valorIpi: 0,
        valorPis: 0, valorCofins: 0, baseIbsCbs: 0, valorIbsUf: 0, valorIbsMun: 0,
        valorIbs: 0, valorCbs: 0, valorIs: 0,
      },
    })
    expect(xml).not.toContain('<IBSCBS>')
    expect(xml).not.toContain('<IBSCBSTot>')
    expect(xml).toContain('<CSOSN>102</CSOSN>')
  })
})

describe('envelope de autorização + parser', () => {
  it('enviNFe com indSinc=1 e NFe embutida sem declaração XML duplicada', () => {
    const env = buildAutorizacaoEnvelope(xmlBase(), 'HOMOLOGACAO', 'BA', '123', 1)
    expect(env).toContain('NFeAutorizacao4')
    expect(env).toContain('<enviNFe')
    expect(env).toContain('<indSinc>1</indSinc>')
    expect(env).toContain(`<NFe xmlns="http://www.portalfiscal.inf.br/nfe">`)
    // só a declaração do envelope SOAP
    expect(env.match(/<\?xml/g)).toHaveLength(1)
  })

  it('parse: autorizada (protNFe cStat 100) extrai protocolo', () => {
    const resp = `<soap:Envelope><soap:Body><nfeResultMsg><retEnviNFe versao="4.00"><tpAmb>2</tpAmb><cStat>100</cStat><xMotivo>Autorizado o uso da NF-e</xMotivo><protNFe versao="4.00"><infProt Id="ID29260398765432000190550010000001231000001238"><tpAmb>2</tpAmb><chNFe>${CHAVE}</chNFe><dhRecbto>2027-03-15T12:01:00-03:00</dhRecbto><nProt>135270000000001</nProt><cStat>100</cStat><xMotivo>Autorizado o uso da NF-e</xMotivo></infProt></protNFe></retEnviNFe></nfeResultMsg></soap:Body></soap:Envelope>`
    const r = parseAutorizacaoResponse(resp)
    expect(r.autorizada).toBe(true)
    expect(r.protocolo).toBe('135270000000001')
    expect(r.chNFe).toBe(CHAVE)
    expect(r.protNfeXml).toContain('protNFe')
  })

  it('parse: lote recebido (103) traz recibo e não-autorizada', () => {
    const resp = `<retEnviNFe><cStat>103</cStat><xMotivo>Lote recebido com sucesso</xMotivo><nRec>352270000000123</nRec></retEnviNFe>`
    const r = parseAutorizacaoResponse(resp)
    expect(r.autorizada).toBe(false)
    expect(r.cStat).toBe('103')
    expect(r.nRecibo).toBe('352270000000123')
  })

  it('parse: rejeição 1115 (sem grupo IBSCBS) não é autorizada', () => {
    const resp = `<retEnviNFe><cStat>1115</cStat><xMotivo>Rejeicao: grupo IBSCBS obrigatorio nao informado</xMotivo></retEnviNFe>`
    const r = parseAutorizacaoResponse(resp)
    expect(r.autorizada).toBe(false)
    expect(r.cStat).toBe('1115')
    expect(r.protocolo).toBeNull()
  })
})

describe('getAutorizacaoUrl', () => {
  it('deriva NFeAutorizacao4 a partir da consulta (BA)', () => {
    expect(getAutorizacaoUrl('BA', 'PRODUCAO')).toContain('NFeAutorizacao4')
    expect(getAutorizacaoUrl('BA', 'HOMOLOGACAO')).toContain('NFeAutorizacao4')
    expect(getAutorizacaoUrl('SP', 'PRODUCAO')).toContain('Autorizacao4')
    expect(getAutorizacaoUrl('MG', 'PRODUCAO')).toContain('NFeAutorizacao4')
  })
})
