/**
 * Testes dos helpers de prazo/parada da OS: dias entre datas, atraso
 * (só OS ativa) e rótulos de badge para lista/detalhe.
 */

import { describe, it, expect } from 'vitest'
import { diasEntre, osAtrasada, diasAtraso, diasParada, rotuloPrazo, parsePhotos, calcularTroco, vencimentoParcela, MAX_FOTOS_OS } from '@/lib/os/os-helpers'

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

describe('parsePhotos', () => {
  it('converte JSON e filtra apenas data URLs de imagem', () => {
    const fotos = parsePhotos(JSON.stringify(['data:image/jpeg;base64,AAA', 'texto', 42, 'data:image/png;base64,BBB']))
    expect(fotos).toHaveLength(2)
    expect(fotos[0]).toContain('data:image/jpeg')
  })

  it('aceita array direto e trata lixo como vazio', () => {
    expect(parsePhotos(['data:image/jpeg;base64,AAA'])).toHaveLength(1)
    expect(parsePhotos('não é json')).toEqual([])
    expect(parsePhotos(null)).toEqual([])
    expect(parsePhotos(undefined)).toEqual([])
    expect(MAX_FOTOS_OS).toBe(8)
  })
})

describe('calcularTroco', () => {
  it('recebido maior: troco positivo; menor: negativo (falta)', () => {
    expect(calcularTroco(150, 200)).toBe(50)
    expect(calcularTroco(150, 150)).toBe(0)
    expect(calcularTroco(150, 100)).toBe(-50)
    expect(calcularTroco(99.9, 100)).toBe(0.1)
  })
})

describe('vencimentoParcela', () => {
  it('1ª parcela hoje; seguintes a cada 30 dias', () => {
    const base = new Date(2027, 0, 15, 12)
    expect(vencimentoParcela(base, 0).getTime()).toBe(base.getTime())
    expect(vencimentoParcela(base, 2).getTime() - base.getTime()).toBe(60 * 24 * 60 * 60 * 1000)
  })
})
