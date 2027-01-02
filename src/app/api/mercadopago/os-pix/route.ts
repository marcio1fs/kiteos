import { NextRequest, NextResponse } from 'next/server';
import { logger } from '@/lib/logger';
import { db } from '@/lib/db';
import { requireAuth, auditLog } from '@/lib/auth';
import { decryptToken } from '@/lib/token-encryption';
import MercadoPagoConfig, { Payment } from 'mercadopago';

// PIX do pagamento de OS via Mercado Pago DA OFICINA (mesmo padrão do PDV):
// POST cria o pagamento Pix (QR + copia e cola); GET com refresh=true
// consulta o status e, se aprovado, baixa a OS para PAGA com lançamento
// financeiro — mesma regra da rota de status.

function externalRef(number: string): string {
  return `OS-${number}`;
}

async function loadOs(officeId: string, serviceOrderId: string) {
  return db.serviceOrder.findFirst({
    where: { id: serviceOrderId, officeId, deleted: false },
    include: { client: true },
  });
}

// POST /api/mercadopago/os-pix - Gera Pix (QR) para receber uma OS FINALIZADA
export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const { officeId, serviceOrderId } = body as { officeId?: string; serviceOrderId?: string };

    if (!officeId || !serviceOrderId) {
      return NextResponse.json({ success: false, error: 'officeId e serviceOrderId são obrigatórios' }, { status: 400 });
    }

    const auth = await requireAuth(request, officeId);
    if (!auth.payload) {
      return NextResponse.json({ success: false, error: auth.error.message }, { status: auth.error.status });
    }

    const office = await db.office.findUnique({ where: { id: officeId } });
    if (!office) {
      return NextResponse.json({ success: false, error: 'Oficina não encontrada' }, { status: 404 });
    }

    const accessToken = decryptToken(office.mpAccessToken);
    if (!accessToken || !office.mpEnabled) {
      return NextResponse.json(
        { success: false, error: 'Mercado Pago não configurado. Configure em Perfil da Oficina → Mercado Pago.' },
        { status: 400 }
      );
    }

    const os = await loadOs(officeId, serviceOrderId);
    if (!os) {
      return NextResponse.json({ success: false, error: 'Ordem de serviço não encontrada' }, { status: 404 });
    }
    if (os.status === 'PAGA') {
      return NextResponse.json({ success: false, error: 'Esta OS já está paga' }, { status: 422 });
    }
    if (os.status !== 'FINALIZADA') {
      return NextResponse.json(
        { success: false, error: 'Finalize a OS antes de receber o pagamento via PIX' },
        { status: 422 }
      );
    }

    const netAmount = Math.max(0, Number(os.totalAmount) - Number(os.totalDiscount));
    if (netAmount <= 0) {
      return NextResponse.json({ success: false, error: 'Valor da OS é zero — nada a receber via PIX' }, { status: 422 });
    }

    const client = new MercadoPagoConfig({ accessToken });
    const paymentApi = new Payment(client);
    const partsName = (os.client?.name || 'Cliente').trim().split(/\s+/);
    const pix = await paymentApi.create({
      body: {
        transaction_amount: netAmount,
        description: `OS ${os.number}`,
        payment_method_id: 'pix',
        payer: {
          email: os.client?.email || office.email || '',
          first_name: partsName[0] || 'Cliente',
          last_name: partsName.slice(1).join(' ') || 'N/A',
          identification: os.client?.cpfCnpj
            ? {
                type: os.client.cpfCnpj.length > 14 ? 'CNPJ' : 'CPF',
                number: os.client.cpfCnpj.replace(/\D/g, ''),
              }
            : undefined,
        },
        external_reference: externalRef(os.number),
      },
    });

    const qrCode = pix.point_of_interaction?.transaction_data?.qr_code || null;
    const qrCodeBase64 = pix.point_of_interaction?.transaction_data?.qr_code_base64 || null;
    if (!qrCode) {
      return NextResponse.json({ success: false, error: 'O Mercado Pago não retornou o QR do PIX' }, { status: 502 });
    }

    return NextResponse.json({
      success: true,
      data: {
        mpPaymentId: String(pix.id),
        number: os.number,
        amount: netAmount,
        qrCode,
        qrCodeBase64,
        status: pix.status,
      },
    });
  } catch (error) {
    logger.error('Error creating OS Pix payment:', { error: error instanceof Error ? error.message : String(error) });
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Erro ao gerar PIX da OS' },
      { status: 500 }
    );
  }
}

// GET /api/mercadopago/os-pix?officeId=&serviceOrderId=&refresh=true - Polling/baixa
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const officeId = searchParams.get('officeId');
    const serviceOrderId = searchParams.get('serviceOrderId');
    const refresh = searchParams.get('refresh') === 'true';

    if (!officeId || !serviceOrderId) {
      return NextResponse.json({ success: false, error: 'officeId e serviceOrderId são obrigatórios' }, { status: 400 });
    }

    const auth = await requireAuth(request, officeId);
    if (!auth.payload) {
      return NextResponse.json({ success: false, error: auth.error.message }, { status: auth.error.status });
    }

    let os = await loadOs(officeId, serviceOrderId);
    if (!os) {
      return NextResponse.json({ success: false, error: 'Ordem de serviço não encontrada' }, { status: 404 });
    }

    if (refresh && os.status !== 'PAGA') {
      const office = await db.office.findUnique({ where: { id: officeId } });
      const accessToken = office ? decryptToken(office.mpAccessToken) : null;
      if (accessToken) {
        try {
          const mpResponse = await fetch(
            `https://api.mercadopago.com/v1/payments/search?external_reference=${encodeURIComponent(externalRef(os.number))}`,
            { headers: { Authorization: `Bearer ${accessToken}` } }
          );
          if (mpResponse.ok) {
            const mpData = await mpResponse.json();
            const mpPayment = mpData.results?.[0];
            if (mpPayment?.status === 'approved') {
              const paidAt = mpPayment.date_approved ? new Date(mpPayment.date_approved) : new Date();
              const netAmount = Math.max(0, Number(os.totalAmount) - Number(os.totalDiscount));

              await db.$transaction(async (tx) => {
                const current = await tx.serviceOrder.findUnique({
                  where: { id: os!.id },
                  select: { status: true },
                });
                if (!current || current.status === 'PAGA') return;

                await tx.serviceOrder.update({
                  where: { id: os!.id },
                  data: { status: 'PAGA', paymentMethod: 'PIX', paidAt },
                });
                await tx.financialEntry.create({
                  data: {
                    type: 'RECEBER',
                    category: 'OS',
                    description: `Recebimento OS ${os!.number} - ${os!.client?.name || ''} (PIX MP)`,
                    amount: Number(os!.totalAmount),
                    discount: Number(os!.totalDiscount),
                    totalAmount: netAmount,
                    status: 'PAGO',
                    dueDate: paidAt,
                    paymentDate: paidAt,
                    paymentMethod: 'PIX',
                    reference: os!.number,
                    officeId,
                  },
                });
              });

              await auditLog({
                action: 'STATUS_CHANGE',
                entity: 'ServiceOrder',
                entityId: os.id,
                details: JSON.stringify({ number: os.number, fromStatus: os.status, toStatus: 'PAGA', via: 'MP_PIX' }),
                userId: auth.payload!.userId,
                officeId,
              });

              const updated = await loadOs(officeId, serviceOrderId);
              if (updated) os = updated;
            }
          }
        } catch (e) {
          logger.error('Error refreshing OS Pix status:', { error: e instanceof Error ? e.message : String(e) });
        }
      }
    }

    return NextResponse.json({
      success: true,
      data: {
        id: os.id,
        number: os.number,
        status: os.status,
        paymentMethod: os.paymentMethod,
        paidAt: os.paidAt,
      },
    });
  } catch (error) {
    logger.error('Error checking OS Pix status:', { error: error instanceof Error ? error.message : String(error) });
    return NextResponse.json({ success: false, error: 'Erro ao consultar pagamento PIX da OS' }, { status: 500 });
  }
}
