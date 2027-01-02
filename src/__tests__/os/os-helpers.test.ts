/**
 * Testes dos helpers de prazo/parada da OS: dias entre datas, atraso
 * (só OS ativa) e rótulos de badge para lista/detalhe.
 */

import { describe, it, expect } from 'vitest'
import { diasEntre, osAtrasada, diasAtraso, diasParada, rotuloPrazo } from '@/lib/os/os-helpers'

const AGORA = new Date(2027, 0, 15, 12, 0, 0) // 15/01/2027 meio-dia

describe('diasEntre / diasParada', () => {
  it('conta dias inteiros, nunca negativo', () => {
    expect(diasEntre(new Date(2027, 0, 10, 12), AGORA)).toBe(5)
    expect(diasEntre(new Date(2027, 0, 20, 12), AGORA)).toBe(0)
    expect(diasParada(null, AGORA)).toBe(0)
    expect(diasParada('2027-01-15T08:00:00', AGORA)).toBe(0)
  })
})

describe('osAtrasada / diasAtraso', () => {
  it('ativa com prazo vencido está atrasada', () => {
    const os = { status: 'EM_EXECUCAO', predictedDeliveryAt: new Date(2027, 0, 12, 12) }
    expect(osAtrasada(os, AGORA)).toBe(true)
    expect(diasAtraso(os, AGORA)).toBe(3)
  })

  it('finalizada/paga nunca está atrasada, mesmo com prazo vencido', () => {
    const vencida = new Date(2027, 0, 1, 12)
    expect(osAtrasada({ status: 'FINALIZADA', predictedDeliveryAt: vencida }, AGORA)).toBe(false)
    expect(osAtrasada({ status: 'PAGA', predictedDeliveryAt: vencida }, AGORA)).toBe(false)
    expect(diasAtraso({ status: 'PAGA', predictedDeliveryAt: vencida }, AGORA)).toBe(0)
  })

  it('sem prazo não está atrasada', () => {
    expect(osAtrasada({ status: 'ABERTA', predictedDeliveryAt: null }, AGORA)).toBe(false)
  })
})

describe('rotuloPrazo', () => {
  it('prazo hoje / amanhã / em N dias', () => {
    expect(rotuloPrazo({ status: 'ABERTA', predictedDeliveryAt: new Date(2027, 0, 15, 18) }, AGORA)).toBe('entrega hoje')
    expect(rotuloPrazo({ status: 'ABERTA', predictedDeliveryAt: new Date(2027, 0, 16, 12) }, AGORA)).toBe('entrega amanhã')
    expect(rotuloPrazo({ status: 'EM_EXECUCAO', predictedDeliveryAt: new Date(2027, 0, 20, 12) }, AGORA)).toBe('entrega em 5d')
  })

  it('atrasada há N dias', () => {
    expect(rotuloPrazo({ status: 'ABERTA', predictedDeliveryAt: new Date(2027, 0, 13, 12) }, AGORA)).toBe('atrasada há 2d')
  })

  it('sem prazo ou encerrada: sem rótulo', () => {
    expect(rotuloPrazo({ status: 'ABERTA', predictedDeliveryAt: null }, AGORA)).toBe('')
    expect(rotuloPrazo({ status: 'PAGA', predictedDeliveryAt: new Date(2027, 0, 20, 12) }, AGORA)).toBe('')
  })
})
