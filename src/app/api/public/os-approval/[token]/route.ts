import { NextRequest, NextResponse } from 'next/server';
import { logger } from '@/lib/logger';
import { db } from '@/lib/db';

// Rotas PÚBLICAS de aprovação do orçamento (acesso só com o token do link).
// GET devolve o resumo da OS; POST registra a aprovação do cliente.

async function loadByToken(token: string) {
  return db.serviceOrder.findUnique({
    where: { approvalToken: token },
    include: {
      client: { select: { name: true } },
      vehicle: { select: { plate: true, brand: true, model: true, year: true, color: true } },
      office: { select: { name: true } },
      items: {
        where: { deleted: false },
        select: { type: true, description: true, quantity: true, unitPrice: true, totalPrice: true },
        orderBy: { createdAt: 'asc' },
      },
    },
  });
}

// GET /api/public/os-approval/[token]
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ token: string }> },
) {
  try {
    const { token } = await params;
    const os = await loadByToken(token);
    if (!os || os.deleted) {
      return NextResponse.json({ success: false, error: 'Link inválido ou expirado' }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      data: {
        number: os.number,
        status: os.status,
        description: os.description,
        diagnosis: os.diagnosis,
        predictedDeliveryAt: os.predictedDeliveryAt,
        totalParts: Number(os.totalParts),
        totalServices: Number(os.totalServices),
        totalDiscount: Number(os.totalDiscount),
        totalAmount: Number(os.totalAmount),
        approvedAt: os.approvedAt,
        approvedBy: os.approvedBy,
        officeName: os.office.name,
        clientName: os.client.name,
        vehicle: os.vehicle,
        items: os.items.map((i) => ({
          type: i.type,
          description: i.description,
          quantity: Number(i.quantity),
          unitPrice: Number(i.unitPrice),
          totalPrice: Number(i.totalPrice),
        })),
      },
    });
  } catch (error) {
    logger.error('Error loading public OS approval:', { error: error instanceof Error ? error.message : String(error) });
    return NextResponse.json({ success: false, error: 'Erro ao carregar o orçamento' }, { status: 500 });
  }
}

// POST /api/public/os-approval/[token] { name? } - Cliente aprova o orçamento
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ token: string }> },
) {
  try {
    const { token } = await params;
    const os = await db.serviceOrder.findUnique({
      where: { approvalToken: token },
      select: { id: true, status: true, deleted: true, approvedAt: true },
    });
    if (!os || os.deleted) {
      return NextResponse.json({ success: false, error: 'Link inválido ou expirado' }, { status: 404 });
    }
    if (os.status === 'CANCELADA') {
      return NextResponse.json({ success: false, error: 'Esta OS foi cancelada e não pode ser aprovada' }, { status: 422 });
    }
    if (os.approvedAt) {
      return NextResponse.json({ success: true, data: { approved: true, alreadyApproved: true, approvedAt: os.approvedAt } });
    }

    const body = await request.json().catch(() => ({}));
    const name = typeof body?.name === 'string' ? body.name.trim().slice(0, 80) || null : null;
    const approvedAt = new Date();

    await db.serviceOrder.update({
      where: { id: os.id },
      data: { approvedAt, approvedBy: name },
    });

    return NextResponse.json({ success: true, data: { approved: true, approvedAt } });
  } catch (error) {
    logger.error('Error approving OS publicly:', { error: error instanceof Error ? error.message : String(error) });
    return NextResponse.json({ success: false, error: 'Erro ao registrar a aprovação' }, { status: 500 });
  }
}
