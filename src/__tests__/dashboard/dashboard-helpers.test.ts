/**
 * Testes dos helpers da Dashboard: delta, buckets de entregas, OS paradas,
 * vendas do dia, iniciais e saudação.
 */

import { describe, it, expect } from 'vitest'
import {
  deltaPct, formatarDelta, resumoEntregas, osParadas, vendasDeHoje, iniciais, saudacaoPorHora,
} from '@/lib/dashboard/dashboard-helpers'

const AGORA = new Date(2027, 0, 15, 10, 0, 0) // 15/01/2027 10h

describe('deltaPct / formatarDelta', () => {
  it('calcula variação com 1 casa', () => {
    expect(deltaPct(1125, 1000)).toBe(12.5)
    expect(deltaPct(900, 1000)).toBe(-10)
    expect(formatarDelta(12.5)).toBe('+12,5%')
    expect(formatarDelta(-3)).toBe('-3,0%')
    expect(formatarDelta(0)).toBe('0,0%')
  })

  it('sem base de comparação retorna null', () => {
    expect(deltaPct(100, 0)).toBeNull()
    expect(deltaPct(100, undefined)).toBeNull()
    expect(deltaPct(100, null)).toBeNull()
  })
})

describe('resumoEntregas', () => {
  const orders = [
    { id: '1', status: 'EM_EXECUCAO', predictedDeliveryAt: '2027-01-13T12:00:00', updatedAt: '2027-01-15T09:00:00' },
    { id: '2', status: 'ABERTA', predictedDeliveryAt: '2027-01-15T18:00:00', updatedAt: '2027-01-15T09:00:00' },
    { id: '3', status: 'ABERTA', predictedDeliveryAt: '2027-01-18T18:00:00', updatedAt: '2027-01-15T09:00:00' },
    { id: '4', status: 'ABERTA', predictedDeliveryAt: '2027-02-10T18:00:00', updatedAt: '2027-01-15T09:00:00' },
    { id: '5', status: 'PAGA', predictedDeliveryAt: '2027-01-10T18:00:00', updatedAt: '2027-01-15T09:00:00' },
    { id: '6', status: 'ABERTA', predictedDeliveryAt: null, updatedAt: '2027-01-15T09:00:00' },
  ]

  it('separa atrasadas, hoje e próximas 7d (ignora encerradas/sem prazo)', () => {
    const r = resumoEntregas(orders, AGORA)
    expect(r.atrasadas.map((o) => o.id)).toEqual(['1'])
    expect(r.hoje.map((o) => o.id)).toEqual(['2'])
    expect(r.proximas.map((o) => o.id)).toEqual(['3'])
  })
})

describe('osParadas / vendasDeHoje', () => {
  it('paradas há 3+ dias só entre ativas', () => {
    const orders = [
      { status: 'ABERTA', updatedAt: '2027-01-10T09:00:00' },
      { status: 'EM_EXECUCAO', updatedAt: '2027-01-14T09:00:00' },
      { status: 'PAGA', updatedAt: '2027-01-01T09:00:00' },
    ]
    expect(osParadas(orders, AGORA)).toHaveLength(1)
  })

  it('soma só as vendas de hoje (sem canceladas)', () => {
    const sales = [
      { createdAt: '2027-01-15T08:00:00', totalAmount: 100, status: 'PAGA' },
      { createdAt: '2027-01-15T09:30:00', totalAmount: 50.5, status: 'ABERTA' },
      { createdAt: '2027-01-14T09:30:00', totalAmount: 999, status: 'PAGA' },
      { createdAt: '2027-01-15T09:30:00', totalAmount: 777, status: 'CANCELADA' },
    ]
    expect(vendasDeHoje(sales, AGORA)).toEqual({ count: 2, total: 150.5 })
  })
})

describe('iniciais / saudacaoPorHora', () => {
  it('iniciais de 1 ou 2 nomes', () => {
    expect(iniciais('Márcio Silva')).toBe('MS')
    expect(iniciais('Ana Maria Souza')).toBe('AS')
    expect(iniciais('Carlos')).toBe('CA')
    expect(iniciais('')).toBe('?')
  })

  it('saudação por faixa de horário', () => {
    expect(saudacaoPorHora(new Date(2027, 0, 15, 8))).toBe('Bom dia')
    expect(saudacaoPorHora(new Date(2027, 0, 15, 13))).toBe('Boa tarde')
    expect(saudacaoPorHora(new Date(2027, 0, 15, 20))).toBe('Boa noite')
  })
})
