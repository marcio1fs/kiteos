/**
 * Testes dos helpers do PDV repaginado: desconto com travas (%), troco
 * em dinheiro e rótulos de forma de pagamento.
 */

import { describe, it, expect } from 'vitest'
import {
  calcularDescontoPDV,
  calcularTroco,
  rotuloPagamento,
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
