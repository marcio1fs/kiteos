import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireAuth } from '@/lib/auth'
import { proximosAniversarios, revisoesProximas } from '@/lib/dashboard/dashboard-helpers'

export const dynamic = 'force-dynamic'

/** GET /api/dashboard/agenda?officeId=... — aniversários (14d) e revisões vencidas/próximas (14d). */
export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (!auth.payload) {
      return NextResponse.json({ success: false, error: 'Não autenticado' }, { status: 401 })
    }

    const { searchParams } = new URL(request.url)
    const officeId = searchParams.get('officeId')
    if (!officeId) {
      return NextResponse.json({ success: false, error: 'officeId é obrigatório' }, { status: 400 })
    }

    const agora = new Date()
    const [clientes, veiculos] = await Promise.all([
      db.client.findMany({
        where: { officeId, deleted: false, birthDate: { not: null } },
        select: { id: true, name: true, phone: true, birthDate: true },
        take: 500,
      }),
      db.vehicle.findMany({
        where: { officeId, deleted: false, nextReviewAt: { not: null } },
        select: {
          id: true, plate: true, brand: true, model: true, nextReviewAt: true, lastReviewAt: true,
          client: { select: { id: true, name: true } },
        },
        orderBy: { nextReviewAt: 'asc' },
        take: 200,
      }),
    ])

    return NextResponse.json({
      success: true,
      data: {
        aniversarios: proximosAniversarios(clientes, agora).map((a) => ({
          clientId: a.cliente.id,
          name: a.cliente.name,
          phone: a.cliente.phone,
          data: a.data.toISOString(),
          emDias: a.emDias,
        })),
        revisoes: revisoesProximas(veiculos, agora).map((r) => ({
          vehicleId: r.veiculo.id,
          plate: r.veiculo.plate,
          brand: r.veiculo.brand,
          model: r.veiculo.model,
          clientName: r.veiculo.client?.name ?? null,
          data: r.data.toISOString(),
          emDias: r.emDias,
          vencida: r.vencida,
        })),
      },
    })
  } catch (error) {
    console.error('Erro ao buscar agenda da dashboard:', error)
    return NextResponse.json({ success: false, error: 'Erro interno do servidor' }, { status: 500 })
  }
}
