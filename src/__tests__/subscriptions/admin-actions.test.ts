/**
 * Testes das ações admin do dono do sistema sobre assinaturas:
 * estender trial (clamp de dias + base na data futura), ativar (ciclo novo)
 * e desativar (cancelada + endDate).
 */

import { describe, it, expect } from 'vitest'
import {
  normalizarDiasTrial,
  calcularFimTrial,
  aplicarAcaoAdmin,
  type SubscriptionAdminState,
} from '@/lib/subscriptions/admin-actions'

const AGORA = new Date('2027-01-15T12:00:00Z')
const estadoBase: SubscriptionAdminState = {
  status: 'TRIAL',
  trialEndDate: new Date('2027-01-20T12:00:00Z'),
  endDate: null,
  currentPeriodStart: new Date('2027-01-01T12:00:00Z'),
  currentPeriodEnd: new Date('2027-02-01T12:00:00Z'),
}

describe('normalizarDiasTrial', () => {
  it('usa 7 dias como padrão quando ausente/inválido', () => {
    expect(normalizarDiasTrial()).toBe(7)
    expect(normalizarDiasTrial(null)).toBe(7)
    expect(normalizarDiasTrial(0)).toBe(7)
  })

  it('respeita o valor informado dentro de 1–90', () => {
    expect(normalizarDiasTrial(15)).toBe(15)
    expect(normalizarDiasTrial(30)).toBe(30)
  })

  it('limita ao máximo de 90 dias', () => {
    expect(normalizarDiasTrial(365)).toBe(90)
  })
})

describe('calcularFimTrial', () => {
  it('trial ainda vigente: estende a partir do fim atual', () => {
    const fim = calcularFimTrial(new Date('2027-01-20T12:00:00Z'), 7, AGORA)
    expect(fim.toISOString()).toBe('2027-01-27T12:00:00.000Z')
  })

  it('trial expirado: estende a partir de agora', () => {
    const fim = calcularFimTrial(new Date('2027-01-05T12:00:00Z'), 15, AGORA)
    expect(fim.toISOString()).toBe('2027-01-30T12:00:00.000Z')
  })

  it('sem trial prévio: conta a partir de agora', () => {
    const fim = calcularFimTrial(null, 30, AGORA)
    expect(fim.toISOString()).toBe('2027-02-14T12:00:00.000Z')
  })
})

describe('aplicarAcaoAdmin', () => {
  it('ESTENDER_TRIAL volta para TRIAL e empurra o fim', () => {
    const upd = aplicarAcaoAdmin({ acao: 'ESTENDER_TRIAL', dias: 7, agora: AGORA }, estadoBase)
    expect(upd.status).toBe('TRIAL')
    expect(upd.trialEndDate?.toISOString()).toBe('2027-01-27T12:00:00.000Z')
    expect(upd.endDate).toBeNull()
  })

  it('ATIVAR limpa o trial e abre ciclo de 30 dias', () => {
    const upd = aplicarAcaoAdmin({ acao: 'ATIVAR', agora: AGORA }, estadoBase)
    expect(upd.status).toBe('ATIVA')
    expect(upd.trialEndDate).toBeNull()
    expect(upd.currentPeriodStart?.toISOString()).toBe('2027-01-15T12:00:00.000Z')
    expect(upd.currentPeriodEnd?.toISOString()).toBe('2027-02-14T12:00:00.000Z')
  })

  it('DESATIVAR cancela com endDate=agora', () => {
    const upd = aplicarAcaoAdmin({ acao: 'DESATIVAR', agora: AGORA }, estadoBase)
    expect(upd.status).toBe('CANCELADA')
    expect(upd.endDate?.toISOString()).toBe('2027-01-15T12:00:00.000Z')
  })
})
