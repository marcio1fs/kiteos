import { NextRequest, NextResponse } from 'next/server';
import { logger } from '@/lib/logger';
import { db } from '@/lib/db';
import { requireAuth } from '@/lib/auth';
import { validarLimiteFiado } from '@/lib/pdv/pdv-helpers';

// GET /api/clients/[id]/credit - Situação de fiado do cliente (PDV)
// Retorna limite configurado, total em vendas ABERTAS e disponível.
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuth(request);
    if (!auth.payload) {
      return NextResponse.json({ success: false, error: auth.error.message }, { status: auth.error.status });
    }

    const { id } = await params;

    const client = await db.client.findUnique({
      where: { id },
      select: { id: true, name: true, creditLimit: true, officeId: true, deleted: true },
    });

    if (!client || client.deleted) {
      return NextResponse.json({ success: false, error: 'Cliente não encontrado' }, { status: 404 });
    }
    if (auth.payload.officeId !== client.officeId) {
      return NextResponse.json({ success: false, error: 'Acesso negado' }, { status: 403 });
    }

    const openSales = await db.sale.findMany({
      where: { clientId: id, officeId: client.officeId, status: 'ABERTA', deleted: false },
      select: { id: true, number: true, totalAmount: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
    });

    const emAberto = openSales.reduce((sum, s) => sum + Number(s.totalAmount), 0);
    const limite = client.creditLimit != null ? Number(client.creditLimit) : null;
    const { disponivel } = validarLimiteFiado(emAberto, 0, limite);

    return NextResponse.json({
      success: true,
      data: {
        clientId: id,
        clientName: client.name,
        creditLimit: limite,
        emAberto,
        vendasAbertas: openSales.length,
        disponivel,
        abertas: openSales.map((s) => ({
          id: s.id,
          number: s.number,
          totalAmount: Number(s.totalAmount),
          createdAt: s.createdAt,
        })),
      },
    });
  } catch (error) {
    logger.error('Get client credit error:', { error: error instanceof Error ? error.message : String(error) });
    return NextResponse.json({ success: false, error: 'Erro ao consultar fiado do cliente' }, { status: 500 });
  }
}
