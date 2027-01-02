/**
 * Testes dos helpers da Dashboard: delta, buckets de entregas, OS paradas,
 * vendas do dia, iniciais e saudação.
 */

import { describe, it, expect } from 'vitest'
import {
  deltaPct, formatarDelta, resumoEntregas, osParadas, vendasDeHoje, iniciais, saudacaoPorHora,
  proximosAniversarios, revisoesProximas, progressoMeta, tempoRelativo,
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

describe('proximosAniversarios', () => {
  it('inclui hoje e próximos 14 dias, ordenado', () => {
    const clientes = [
      { name: 'A', birthDate: '1990-01-20T00:00:00' },
      { name: 'B', birthDate: '1990-01-15T00:00:00' },
      { name: 'C', birthDate: '1990-02-10T00:00:00' },
      { name: 'D', birthDate: null },
    ]
    const r = proximosAniversarios(clientes, AGORA)
    expect(r.map((x) => x.cliente.name)).toEqual(['B', 'A'])
    expect(r[0].emDias).toBe(0)
    expect(r[1].emDias).toBe(5)
  })

  it('virada de ano: aniversário em janeiro visto em dezembro', () => {
    const fimAno = new Date(2027, 11, 28, 10) // 28/12/2027
    const r = proximosAniversarios([{ name: 'E', birthDate: '1995-01-02T00:00:00' }], fimAno)
    expect(r).toHaveLength(1)
    expect(r[0].emDias).toBe(5)
  })

  it('aniversário de ontem só volta no ano que vem (fora da janela)', () => {
    expect(proximosAniversarios([{ birthDate: '1990-01-14T00:00:00' }], AGORA)).toHaveLength(0)
  })
})

describe('revisoesProximas', () => {
  it('inclui vencidas primeiro e os próximos 14 dias', () => {
    const veiculos = [
      { plate: 'AAA1', nextReviewAt: '2027-01-25T10:00:00' },
      { plate: 'BBB2', nextReviewAt: '2027-01-12T10:00:00' },
      { plate: 'CCC3', nextReviewAt: '2027-03-01T10:00:00' },
      { plate: 'DDD4', nextReviewAt: null },
    ]
    const r = revisoesProximas(veiculos, AGORA)
    expect(r.map((x) => x.veiculo.plate)).toEqual(['BBB2', 'AAA1'])
    expect(r[0].vencida).toBe(true)
    expect(r[0].emDias).toBe(-3)
    expect(r[1].emDias).toBe(10)
  })
})

describe('progressoMeta', () => {
  it('sem meta retorna null', () => {
    expect(progressoMeta(1000, null)).toBeNull()
    expect(progressoMeta(1000, 0)).toBeNull()
    expect(progressoMeta(1000, '')).toBeNull()
  })

  it('calcula % e falta; atingida ao bater a meta', () => {
    expect(progressoMeta(7500, 10000)).toEqual({ meta: 10000, pct: 75, falta: 2500, atingida: false })
    expect(progressoMeta(12000, 10000)?.atingida).toBe(true)
    expect(progressoMeta(12000, 10000)?.pct).toBe(100)
    expect(progressoMeta(5000, '10000')?.pct).toBe(50)
  })
})

describe('tempoRelativo', () => {
  it('formata minutos, horas, ontem e dias', () => {
    expect(tempoRelativo('2027-01-15T09:55:00', AGORA)).toBe('há 5min')
    expect(tempoRelativo('2027-01-15T08:00:00', AGORA)).toBe('há 2h')
    expect(tempoRelativo('2027-01-14T09:00:00', AGORA)).toBe('ontem')
    expect(tempoRelativo('2027-01-12T09:00:00', AGORA)).toBe('há 3d')
    expect(tempoRelativo('2026-12-01T09:00:00', AGORA)).toMatch(/01\/12\/26/)
  })
})
