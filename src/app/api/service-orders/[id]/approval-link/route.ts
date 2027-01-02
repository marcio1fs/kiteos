import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { logger } from '@/lib/logger';
import { db } from '@/lib/db';
import { requireAuth } from '@/lib/auth';

// POST /api/service-orders/[id]/approval-link - Gera (ou reaproveita) o link
// público de aprovação do orçamento para enviar ao cliente.

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requireAuth(request);
    if (!auth.payload) {
      return NextResponse.json({ success: false, error: auth.error.message }, { status: auth.error.status });
    }

    const { id } = await params;
    const os = await db.serviceOrder.findFirst({
      where: { id, deleted: false },
      select: { id: true, officeId: true, status: true, approvalToken: true, approvedAt: true },
    });
    if (!os) {
      return NextResponse.json({ success: false, error: 'Ordem de serviço não encontrada' }, { status: 404 });
    }
    if (os.officeId !== auth.payload.officeId) {
      return NextResponse.json({ success: false, error: 'Acesso negado' }, { status: 403 });
    }
    if (os.status === 'CANCELADA') {
      return NextResponse.json({ success: false, error: 'OS cancelada não pode ser aprovada' }, { status: 422 });
    }

    let token = os.approvalToken;
    if (!token) {
      token = randomUUID();
      await db.serviceOrder.update({ where: { id: os.id }, data: { approvalToken: token } });
    }

    const url = `${new URL(request.url).origin}/aprovar/${token}`;
    return NextResponse.json({
      success: true,
      data: { token, url, alreadyApproved: !!os.approvedAt, approvedAt: os.approvedAt },
    });
  } catch (error) {
    logger.error('Error generating OS approval link:', { error: error instanceof Error ? error.message : String(error) });
    return NextResponse.json({ success: false, error: 'Erro ao gerar o link de aprovação' }, { status: 500 });
  }
}
