/**
 * Testes da Fase 0 da Reforma Tributária (EC 132/2023 / LC 214/2025):
 * - Validadores de CST IBS/CBS e cClassTrib
 * - Alíquotas de referência por competência (transição 2026–2027)
 * - Cálculo IBS/CBS "por fora" (regime normal × Simples dentro/fora do DAS)
 * - Leitura do grupo IBSCBS/IBSCBSTot no parser de XML de NF-e (NT 2025.002-RTC)
 */

import { describe, it, expect } from 'vitest'
import {
  isValidCstIbsCbs,
  validarCClassTrib,
  aliquotasReferencia,
  calcularIbsCbsItem,
  isRegimeTributario,
  regimeTributarioCrt,
} from '@/lib/fiscal/reforma-tributaria'
import { parseNFeXml } from '@/lib/nfe/xml-parser'

// ==================== CST IBS/CBS e cClassTrib ====================

describe('CST IBS/CBS', () => {
  it('aceita códigos de 3 dígitos', () => {
    expect(isValidCstIbsCbs('000')).toBe(true)
    expect(isValidCstIbsCbs('010')).toBe(true)
    expect(isValidCstIbsCbs('400')).toBe(true)
    expect(isValidCstIbsCbs('620')).toBe(true)
  })

  it('rejeita formatos inválidos', () => {
    expect(isValidCstIbsCbs('00')).toBe(false)
    expect(isValidCstIbsCbs('0000')).toBe(false)
    expect(isValidCstIbsCbs('ABC')).toBe(false)
    expect(isValidCstIbsCbs('')).toBe(false)
    expect(isValidCstIbsCbs(null)).toBe(false)
    expect(isValidCstIbsCbs(undefined)).toBe(false)
  })
})

describe('validarCClassTrib', () => {
  it('aceita cClassTrib de 6 dígitos começando com o CST', () => {
    expect(validarCClassTrib('000001', '000')).toBeNull()
    expect(validarCClassTrib('200123', '200')).toBeNull()
    expect(validarCClassTrib('000001')).toBeNull()
  })

  it('aceita ausência de cClassTrib (campo opcional)', () => {
    expect(validarCClassTrib(null, '000')).toBeNull()
    expect(validarCClassTrib(undefined)).toBeNull()
    expect(validarCClassTrib('')).toBeNull()
  })

  it('rejeita cClassTrib sem 6 dígitos', () => {
    expect(validarCClassTrib('00001', '000')).toMatch(/6 dígitos/)
    expect(validarCClassTrib('0000001', '000')).toMatch(/6 dígitos/)
  })

  it('rejeita cClassTrib cujo prefixo difere do CST', () => {
    expect(validarCClassTrib('200001', '000')).toMatch(/começar com o CST/)
  })
})

// ==================== Regime tributário ====================

describe('Regime tributário', () => {
  it('reconhece os três regimes e mapeia o CRT', () => {
    expect(isRegimeTributario('SIMPLES_NACIONAL')).toBe(true)
    expect(isRegimeTributario('SIMPLES_EXCESSO_SUBLIMITE')).toBe(true)
    expect(isRegimeTributario('REGIME_NORMAL')).toBe(true)
    expect(isRegimeTributario('OUTRO')).toBe(false)
    expect(regimeTributarioCrt('SIMPLES_NACIONAL')).toBe('1')
    expect(regimeTributarioCrt('SIMPLES_EXCESSO_SUBLIMITE')).toBe('2')
    expect(regimeTributarioCrt('REGIME_NORMAL')).toBe('3')
  })
})

// ==================== Alíquotas de referência ====================

describe('aliquotasReferencia', () => {
  it('retorna zeros antes de 2026', () => {
    const ref = aliquotasReferencia('2025-06-15')
    expect(ref.cbs).toBe(0)
    expect(ref.ibsUf).toBe(0)
    expect(ref.ibsMun).toBe(0)
  })

  it('aplica o teste de 2026 (CBS 0,9% + IBS-UF 0,1%)', () => {
    const ref = aliquotasReferencia('2026-08-03')
    expect(ref.cbs).toBe(0.9)
    expect(ref.ibsUf).toBe(0.1)
    expect(ref.ibsMun).toBe(0)
  })

  it('mantém o teste em jan–fev/2027 (adiamento STF)', () => {
    const ref = aliquotasReferencia('2027-02-15')
    expect(ref.cbs).toBe(0.9)
    expect(ref.ibsUf).toBe(0.1)
  })

  it('aplica a cobrança a partir de 1º/3/2027 (CBS 10,4% + IBS 0,05/0,05)', () => {
    const ref = aliquotasReferencia('2027-03-01')
    expect(ref.cbs).toBe(10.4)
    expect(ref.ibsUf).toBe(0.05)
    expect(ref.ibsMun).toBe(0.05)
  })
})

// ==================== Cálculo IBS/CBS por item ====================

describe('calcularIbsCbsItem', () => {
  it('calcula "por fora" no regime normal a partir de mar/2027', () => {
    const calc = calcularIbsCbsItem({
      valorOperacao: 1000,
      regimeTributario: 'REGIME_NORMAL',
      competencia: '2027-04-10',
    })
    expect(calc.base).toBe(1000)
    expect(calc.valorCbs).toBe(104) // 10,4% de 1000
    expect(calc.valorIbsUf).toBe(0.5) // 0,05%
    expect(calc.valorIbsMun).toBe(0.5) // 0,05%
    expect(calc.valorIbs).toBe(1)
    expect(calc.dentroDoDas).toBe(false)
  })

  it('usa as alíquotas da regra fiscal quando informadas', () => {
    const calc = calcularIbsCbsItem({
      valorOperacao: 500,
      regimeTributario: 'REGIME_NORMAL',
      competencia: '2027-04-10',
      aliqCbs: 26.5,
      aliqIbsUf: 17.5,
      aliqIbsMun: 0,
      cstIbsCbs: '000',
    })
    expect(calc.valorCbs).toBe(132.5)
    expect(calc.valorIbsUf).toBe(87.5)
    expect(calc.valorIbs).toBe(87.5)
  })

  it('zera os valores para Simples dentro do DAS', () => {
    const calc = calcularIbsCbsItem({
      valorOperacao: 1000,
      regimeTributario: 'SIMPLES_NACIONAL',
      ibsCbsForaDoDas: false,
      competencia: '2027-04-10',
    })
    expect(calc.dentroDoDas).toBe(true)
    expect(calc.valorCbs).toBe(0)
    expect(calc.valorIbs).toBe(0)
  })

  it('calcula pelo regime regular para Simples optante fora do DAS', () => {
    const calc = calcularIbsCbsItem({
      valorOperacao: 1000,
      regimeTributario: 'SIMPLES_NACIONAL',
      ibsCbsForaDoDas: true,
      competencia: '2027-04-10',
    })
    expect(calc.dentroDoDas).toBe(false)
    expect(calc.valorCbs).toBe(104)
  })

  it('zera para CST de isenção (400)', () => {
    const calc = calcularIbsCbsItem({
      valorOperacao: 1000,
      regimeTributario: 'REGIME_NORMAL',
      competencia: '2027-04-10',
      cstIbsCbs: '400',
    })
    expect(calc.valorCbs).toBe(0)
    expect(calc.valorIbs).toBe(0)
  })
})

// ==================== Parser de XML (grupo IBSCBS) ====================

const CHAVE_44 =
  '35' + '2601' + '12345678000195' + '55' + '001' + '000000123' + '1' + '00000123' + '4'

function montarXmlNFe({ comIbsCbs }: { comIbsCbs: boolean }): string {
  const grupoIbsCbs = comIbsCbs
    ? `<IBSCBS><CST>000</CST><cClassTrib>000001</cClassTrib><gIBSCBSBase><vBC>1000.00</vBC></gIBSCBSBase><gIBSUF><pIBSUF>0.05</pIBSUF><vIBSUF>0.50</vIBSUF></gIBSUF><gIBSMun><pIBSMun>0.05</pIBSMun><vIBSMun>0.50</vIBSMun></gIBSMun><gCBS><pCBS>0.90</pCBS><vCBS>9.00</vCBS></gCBS></IBSCBS>`
    : ''
  const totaisIbsCbs = comIbsCbs
    ? `<IBSCBSTot><vBCIBSCBS>1000.00</vBCIBSCBS><vIBSUF>0.50</vIBSUF><vIBSMun>0.50</vIBSMun><vIBS>1.00</vIBS><vCBS>9.00</vCBS><vIS>0.00</vIS></IBSCBSTot>`
    : ''

  return `<?xml version="1.0" encoding="UTF-8"?>
<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00"><NFe xmlns="http://www.portalfiscal.inf.br/nfe">
<infNFe Id="NFe${CHAVE_44}" versao="4.00">
<ide><cUF>35</cUF><natOp>VENDA DE MERCADORIA</natOp><mod>55</mod><serie>1</serie><nNF>123</nNF><dhEmi>2026-01-15T10:00:00-03:00</dhEmi><tpNF>1</tpNF><tpEmis>1</tpEmis></ide>
<emit><CNPJ>12345678000195</CNPJ><xNome>FORNECEDOR TESTE LTDA</xNome><CRT>3</CRT></emit>
<dest><CNPJ>98765432000198</CNPJ><xNome>OFICINA TESTE</xNome></dest>
<det nItem="1"><prod><cProd>SKU1</cProd><xProd>PECA DE TESTE</xProd><NCM>87082999</NCM><CFOP>5102</CFOP><uCom>UN</uCom><qCom>2.0000</qCom><vUnCom>500.0000000000</vUnCom><vProd>1000.00</vProd></prod>
<imposto><ICMS><ICMS00><orig>0</orig><CST>00</CST><modBC>3</modBC><vBC>1000.00</vBC><pICMS>18.00</pICMS><vICMS>180.00</vICMS></ICMS00></ICMS>${grupoIbsCbs}</imposto></det>
<total><ICMSTot><vBC>1000.00</vBC><vICMS>180.00</vICMS><vProd>1000.00</vProd><vPIS>0.00</vPIS><vCOFINS>0.00</vCOFINS><vNF>1000.00</vNF><vNFTot>1010.00</vNFTot></ICMSTot>${totaisIbsCbs}</total>
</infNFe></NFe></nfeProc>`
}

describe('parseNFeXml — grupo IBSCBS (NT 2025.002-RTC)', () => {
  it('extrai CST, cClassTrib e valores de IBS/CBS do item', () => {
    const parsed = parseNFeXml(montarXmlNFe({ comIbsCbs: true }))
    expect(parsed.items).toHaveLength(1)
    const item = parsed.items[0]
    expect(item.cstIbsCbs).toBe('000')
    expect(item.cClassTrib).toBe('000001')
    expect(item.vBcIbsCbs).toBe(1000)
    expect(item.pIbsUf).toBe(0.05)
    expect(item.vIbsUf).toBe(0.5)
    expect(item.pIbsMun).toBe(0.05)
    expect(item.vIbsMun).toBe(0.5)
    expect(item.vIbs).toBe(1)
    expect(item.pCbs).toBe(0.9)
    expect(item.vCbs).toBe(9)
  })

  it('extrai os totais IBSCBSTot e o vNFTot do documento', () => {
    const parsed = parseNFeXml(montarXmlNFe({ comIbsCbs: true }))
    expect(parsed.totals.vBCIBSCBS).toBe(1000)
    expect(parsed.totals.vIBSUF).toBe(0.5)
    expect(parsed.totals.vIBSMun).toBe(0.5)
    // vIBS (1.00) não deve ser confundido com vIBSUF/vIBSMun
    expect(parsed.totals.vIBS).toBe(1)
    expect(parsed.totals.vCBS).toBe(9)
    expect(parsed.totals.vIS).toBe(0)
    expect(parsed.totals.vNFTot).toBe(1010)
  })

  it('retorna zeros quando a nota não tem o grupo IBSCBS (modelo antigo)', () => {
    const parsed = parseNFeXml(montarXmlNFe({ comIbsCbs: false }))
    const item = parsed.items[0]
    expect(item.cstIbsCbs).toBeUndefined()
    expect(item.cClassTrib).toBeUndefined()
    expect(item.vBcIbsCbs).toBe(0)
    expect(item.vIbs).toBe(0)
    expect(item.vCbs).toBe(0)
    expect(parsed.totals.vBCIBSCBS).toBe(0)
    expect(parsed.totals.vIBS).toBe(0)
    expect(parsed.totals.vCBS).toBe(0)
    expect(parsed.totals.vNFTot).toBe(1010)
  })
})
