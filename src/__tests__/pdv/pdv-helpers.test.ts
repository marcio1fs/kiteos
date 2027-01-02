/**
 * Testes dos helpers do PDV repaginado: desconto com travas (%), troco
 * em dinheiro e rótulos de forma de pagamento.
 */

import { describe, it, expect } from 'vitest'
import {
  calcularDescontoPDV,
  calcularTroco,
  rotuloPagamento,
  calcularParcelas,
  validarLimiteFiado,
  montarRotuloEspera,
} from '@/lib/pdv/pdv-helpers'

describe('calcularDescontoPDV', () => {
  it('percentual: 10% de R$ 100 = R$ 10', () => {
    expect(calcularDescontoPDV(100, 10, 'PERCENT')).toBe(10)
  })

  it('percentual acima de 100% é preso ao subtotal', () => {
    expect(calcularDescontoPDV(100, 150, 'PERCENT')).toBe(100)
  })

  it('valor em R$ acima do subtotal é preso ao subtotal', () => {
    expect(calcularDescontoPDV(80, 200, 'VALUE')).toBe(80)
  })

  it('negativos viram zero e centavos são arredondados', () => {
    expect(calcularDescontoPDV(100, -5, 'VALUE')).toBe(0)
    expect(calcularDescontoPDV(99.99, 33, 'PERCENT')).toBe(33)
  })
})

describe('calcularTroco', () => {
  it('recebido maior: devolve a diferença', () => {
    expect(calcularTroco(80, 100)).toEqual({ troco: 20, falta: 0 })
  })

  it('recebido menor: aponta quanto falta', () => {
    expect(calcularTroco(80, 50)).toEqual({ troco: 0, falta: 30 })
  })

  it('recebido exato ou vazio: sem troco', () => {
    expect(calcularTroco(80, 80)).toEqual({ troco: 0, falta: 0 })
    expect(calcularTroco(80, 0)).toEqual({ troco: 0, falta: 80 })
  })
})

describe('rotuloPagamento', () => {
  it('traduz os códigos conhecidos', () => {
    expect(rotuloPagamento('DINHEIRO')).toBe('Dinheiro')
    expect(rotuloPagamento('PIX')).toBe('PIX')
    expect(rotuloPagamento('CARTAO')).toBe('Cartão')
  })

  it('sem método é venda a prazo; desconhecido volta o código', () => {
    expect(rotuloPagamento(null)).toBe('A prazo')
    expect(rotuloPagamento('CHEQUE')).toBe('CHEQUE')
  })
})

describe('calcularParcelas', () => {
  it('à vista devolve o total', () => {
    expect(calcularParcelas(100, 1)).toEqual([100])
  })

  it('divide em partes iguais e a última absorve centavos', () => {
    expect(calcularParcelas(100, 3)).toEqual([33.33, 33.33, 33.34])
    const p = calcularParcelas(99.99, 4)
    expect(p.reduce((a, b) => a + b, 0)).toBeCloseTo(99.99, 2)
  })

  it('prende a quantidade entre 1 e 12', () => {
    expect(calcularParcelas(50, 0)).toEqual([50])
    expect(calcularParcelas(120, 99)).toHaveLength(12)
  })
})

describe('validarLimiteFiado', () => {
  it('sem limite configurado nunca excede', () => {
    expect(validarLimiteFiado(9999, 500, null).excede).toBe(false)
    expect(validarLimiteFiado(0, 500, undefined).disponivel).toBeNull()
  })

  it('em aberto + nova venda dentro do limite passa', () => {
    const r = validarLimiteFiado(800, 150, 1000)
    expect(r.excede).toBe(false)
    expect(r.disponivel).toBe(200)
  })

  it('estourando o limite bloqueia e mostra o disponível', () => {
    const r = validarLimiteFiado(800, 250, 1000)
    expect(r.excede).toBe(true)
    expect(r.disponivel).toBe(200)
  })
})

describe('montarRotuloEspera', () => {
  it('usa o nome do cliente quando há cliente', () => {
    expect(montarRotuloEspera('Maria Silva', new Date(2027, 0, 2, 10, 30))).toBe('Maria Silva')
  })

  it('sem cliente, usa o horário', () => {
    expect(montarRotuloEspera('  ', new Date(2027, 0, 2, 9, 5))).toBe('Venda das 09:05')
  })
})
