/**
 * Testes da Fase 2 — Split payment (LC 214/2025, art. 36):
 * facultativo B2B via Pix/boleto a partir de mar/2027; fora PF/cartões.
 * E cálculo IBS/CBS da NFS-e (nfse-service.calculateIssqn).
 */

import { describe, it, expect } from 'vitest'
import { calcularSplitPagamento, splitParcela } from '@/lib/fiscal/split-payment'
import { calculateIssqn, generateDpsXml, type NfseServicoData } from '@/lib/nfse/nfse-service'

describe('split payment — calcularSplitPagamento', () => {
  const base = {
    valorTotal: 1000,
    valorIbsCbsIs: 110,
    metodoPagamento: 'PIX',
    documentoCliente: '12.345.678/0001-90',
    competencia: '2027-03-15',
  }

  it('aplica split Pix B2B a partir de mar/2027: separa tributos e liquida o resto', () => {
    const r = calcularSplitPagamento(base)
    expect(r.aplicavel).toBe(true)
    expect(r.valorSplit).toBe(110)
    expect(r.valorLiquido).toBe(890)
  })

  it('aplica split também via boleto B2B', () => {
    const r = calcularSplitPagamento({ ...base, metodoPagamento: 'BOLETO' })
    expect(r.aplicavel).toBe(true)
    expect(r.valorSplit).toBe(110)
  })

  it('não aplica antes de mar/2027 (pré-cobrança)', () => {
    const r = calcularSplitPagamento({ ...base, competencia: '2027-02-15' })
    expect(r.aplicavel).toBe(false)
    expect(r.valorSplit).toBe(0)
    expect(r.valorLiquido).toBe(1000)
  })

  it('não aplica para cartão (fora da 1ª etapa)', () => {
    const r = calcularSplitPagamento({ ...base, metodoPagamento: 'CARTAO' })
    expect(r.aplicavel).toBe(false)
  })

  it('não aplica para pessoa física (CPF)', () => {
    const r = calcularSplitPagamento({ ...base, documentoCliente: '123.456.789-09' })
    expect(r.aplicavel).toBe(false)
    expect(r.motivo).toContain('B2B')
  })

  it('limita o split ao valor total', () => {
    const r = calcularSplitPagamento({ ...base, valorIbsCbsIs: 5000 })
    expect(r.valorSplit).toBe(1000)
    expect(r.valorLiquido).toBe(0)
  })

  it('splitParcela rateia proporcionalmente', () => {
    expect(splitParcela({ valorParcela: 250, valorTotal: 1000, valorSplitTotal: 110 })).toBe(27.5)
    expect(splitParcela({ valorParcela: 1000, valorTotal: 0, valorSplitTotal: 110 })).toBe(0)
  })
})

describe('NFS-e — IBS/CBS no calculateIssqn (Fase 2)', () => {
  const servico: NfseServicoData = {
    numero: '000001',
    competencia: '2027-03',
    itemListaServico: '14.01',
    discriminacao: 'Manutenção de veículo',
    valorServicos: 1000,
    valorDeducoes: 0,
    aliqIssqn: 5,
    tipoTributacao: 'ISSQN',
    clienteNome: 'Cliente Teste',
    clienteCpfCnpj: '12345678000190',
    regimeTributario: 'REGIME_NORMAL',
    cstIbsCbs: '000',
    cClassTrib: '000001',
  }

  it('2027-03: CBS 10,4% + IBS 0,05/0,05 "por fora"; PIS/COFINS extintos', () => {
    const c = calculateIssqn(servico)
    expect(c.valorCbs).toBe(104)
    expect(c.valorIbsUf).toBe(0.5)
    expect(c.valorIbsMun).toBe(0.5)
    expect(c.valorIbs).toBe(1)
    expect(c.valorPis).toBe(0)
    expect(c.valorCofins).toBe(0)
    expect(c.valorIssqn).toBe(50)
  })

  it('Simples dentro do DAS: IBS/CBS zerados na nota', () => {
    const c = calculateIssqn({ ...servico, regimeTributario: 'SIMPLES_NACIONAL', ibsCbsForaDoDas: false })
    expect(c.valorCbs).toBe(0)
    expect(c.dentroDoDas).toBe(true)
  })

  it('2029: ISS reduzido pelo fator de transição (90%)', () => {
    const c = calculateIssqn({ ...servico, competencia: '2029-05' })
    expect(c.valorIssqn).toBe(45)
  })

  it('DPS padrão nacional 1.02 traz grupo IBSCBS com CST/cClassTrib', () => {
    const c = calculateIssqn(servico)
    const xml = generateDpsXml({
      ...servico,
      ...c,
      numero: '000001',
      cstIbsCbsDps: '000',
      cClassTribDps: '000001',
      officeData: { cnpj: '98.765.432/0001-10', name: 'Oficina Teste', email: 'a@b.com' },
    })
    expect(xml).toContain('versao="1.02"')
    expect(xml).toContain('<finNFSe>0</finNFSe>')
    expect(xml).toContain('<CST>000</CST>')
    expect(xml).toContain('<cClassTrib>000001</cClassTrib>')
    expect(xml).toContain('<IBSCBS>')
  })
})
