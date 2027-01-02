import { NextRequest, NextResponse } from 'next/server';
import { logger } from '@/lib/logger';
import { db } from '@/lib/db';
import { Prisma } from '@prisma/client';
import { requireAuth } from '@/lib/auth';
import { generateNextNumber } from '@/lib/numbering';
import { calcularSplitPagamento } from '@/lib/fiscal/split-payment';
import { calcularIbsCbsIsItens } from '@/lib/fiscal/venda-fiscal';
import { round2 } from '@/lib/fiscal/reforma-tributaria';
import { calcularParcelas, validarLimiteFiado } from '@/lib/pdv/pdv-helpers';

// GET /api/sales - List sales
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const officeId = searchParams.get('officeId');
    const status = searchParams.get('status');
    const search = searchParams.get('search');
    const page = parseInt(searchParams.get('page') || '1');
    const limit = parseInt(searchParams.get('limit') || '20');

    if (!officeId) {
      return NextResponse.json(
        { success: false, error: 'officeId é obrigatório' },
        { status: 400 }
      );
    }

    const auth = await requireAuth(request, officeId);
    if (!auth.payload) {
      return NextResponse.json({ success: false, error: auth.error.message }, { status: auth.error.status });
    }

    const userIdFilter = searchParams.get('userId');

    const where: Prisma.SaleWhereInput = {
      officeId,
      deleted: false,
    };

    if (status) {
      where.status = status;
    }

    if (userIdFilter) {
      where.userId = userIdFilter;
    }

    if (search) {
      where.OR = [
        { number: { contains: search } },
        { client: { name: { contains: search } } },
        { user: { name: { contains: search } } },
        { obs: { contains: search } },
      ];
    }

    const total = await db.sale.count({ where });

    const sales = await db.sale.findMany({
      where,
      include: {
        client: {
          select: { id: true, name: true, phone: true, cpfCnpj: true },
        },
        user: {
          select: { id: true, name: true, email: true },
        },
        items: {
          where: { deleted: false },
          orderBy: { createdAt: 'asc' },
        },
      },
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    });

    return NextResponse.json({
      success: true,
      data: sales,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    logger.error('Error listing sales:', { error: error instanceof Error ? error.message : String(error) });
    return NextResponse.json(
      { success: false, error: 'Erro ao listar vendas' },
      { status: 500 }
    );
  }
}

// POST /api/sales - Create sale (PDV)
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const {
      officeId,
      clientId,
      sellerId,
      userId: bodyUserId,
      discount = 0,
      paymentMethod,
      installments,
      obs,
      items = [],
    } = body;

    // Validate required fields
    if (!officeId) {
      return NextResponse.json(
        { success: false, error: 'officeId é obrigatório' },
        { status: 400 }
      );
    }

    const auth = await requireAuth(request, officeId);
    if (!auth.payload) {
      return NextResponse.json({ success: false, error: auth.error.message }, { status: auth.error.status });
    }

    const targetUserId = sellerId || bodyUserId || auth.payload.userId;

    if (!items || items.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Pelo menos um item é obrigatório' },
        { status: 400 }
      );
    }

    // Validate client if provided
    if (clientId) {
      const client = await db.client.findFirst({
        where: { id: clientId, officeId, deleted: false },
      });
      if (!client) {
        return NextResponse.json(
          { success: false, error: 'Cliente não encontrado' },
          { status: 404 }
        );
      }
    }

    // Validate PECA items - check parts exist and have stock
    for (const item of items) {
      if (item.partId) {
        const part = await db.part.findFirst({
          where: { id: item.partId, officeId, deleted: false },
        });
        if (!part) {
          return NextResponse.json(
            { success: false, error: `Peça não encontrada: ${item.partId}` },
            { status: 404 }
          );
        }
        // ============================================================================
        // SECURITY FIX: Prevent negative stock — compare Decimal values properly
        // Was using part.quantity < item.quantity which fails for Decimal types
        // ============================================================================
        if (Number(part.quantity) < Number(item.quantity)) {
          return NextResponse.json(
            {
              success: false,
              error: `Estoque insuficiente para "${part.description}". Disponível: ${part.quantity}, Solicitado: ${item.quantity}`,
            },
            { status: 400 }
          );
        }
      }
    }

    // Auto-generate sale number: A001, A002, ..., A999, B001, ... — AUD-02 FIX: scoped to this office
    const finalNumber = await generateNextNumber('sale', officeId);

    // Calculate totals from items
    let subtotal = 0;
    const processedItems = items.map((item: {
      description: string;
      quantity: number;
      unitPrice: number;
      partId?: string;
    }) => {
      const totalPrice = item.quantity * item.unitPrice;
      subtotal += totalPrice;
      return {
        description: item.description,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        totalPrice,
        partId: item.partId || null,
        officeId,
      };
    });

    // ============================================================================
    // SECURITY FIX: Validate discount is not greater than subtotal
    // Prevents negative totalAmount (financial fraud vector)
    // ============================================================================
    if (discount > subtotal) {
      return NextResponse.json(
        { success: false, error: 'Desconto não pode ser maior que o subtotal' },
        { status: 400 }
      );
    }
    const totalAmount = subtotal - discount;

    // Determine status based on payment method
    const status = paymentMethod ? 'PAGA' : 'ABERTA';

    // Parcelas do cartão (1 = à vista); demais formas de pagamento = à vista
    const nParcelas = paymentMethod === 'CARTAO'
      ? Math.min(12, Math.max(1, parseInt(String(installments || 1)) || 1))
      : 1;

    // Limite de fiado: venda a prazo só com crédito disponível do cliente
    if (!paymentMethod && clientId) {
      const clienteFiado = await db.client.findFirst({
        where: { id: clientId, officeId },
        select: { creditLimit: true },
      });
      if (clienteFiado?.creditLimit != null) {
        const agg = await db.sale.aggregate({
          where: { clientId, officeId, status: 'ABERTA', deleted: false },
          _sum: { totalAmount: true },
        });
        const emAberto = Number(agg._sum.totalAmount || 0);
        const limite = Number(clienteFiado.creditLimit);
        if (validarLimiteFiado(emAberto, totalAmount, limite).excede) {
          const fmt = (v: number) => `R$ ${v.toFixed(2).replace('.', ',')}`;
          return NextResponse.json(
            {
              success: false,
              error: `Limite de fiado excedido: cliente já deve ${fmt(emAberto)} e esta venda é ${fmt(totalAmount)} — limite é ${fmt(limite)}`,
            },
            { status: 422 }
          );
        }
      }
    }

    // Split payment (Fase 2): IBS/CBS/IS da venda e líquido na liquidação.
    // A tela do PDV usa esta rota — o cálculo precisa existir aqui também.
    const competenciaVenda = new Date();
    let valorIbsCbsIsVenda = 0;
    if (paymentMethod) {
      valorIbsCbsIsVenda = await calcularIbsCbsIsItens(
        officeId,
        processedItems.map((i: { partId: string | null; totalPrice: number }) => ({ partId: i.partId, valorTotal: i.totalPrice })),
        competenciaVenda,
      );
      if (subtotal > 0 && discount > 0) {
        valorIbsCbsIsVenda = round2(valorIbsCbsIsVenda * (totalAmount / subtotal));
      }
    }
    const clienteVenda = clientId
      ? await db.client.findFirst({ where: { id: clientId, officeId }, select: { cpfCnpj: true } })
      : null;
    const split = calcularSplitPagamento({
      valorTotal: totalAmount,
      valorIbsCbsIs: valorIbsCbsIsVenda,
      metodoPagamento: paymentMethod || null,
      documentoCliente: clienteVenda?.cpfCnpj || null,
      competencia: competenciaVenda,
    });

    // Fetch active cash session for current seller
    const activeCashSession = await db.cashSession.findFirst({
      where: {
        officeId,
        userId: auth.payload.userId,
        status: 'ABERTO',
      },
    });

    // Create sale with items in a transaction
    const sale = await db.$transaction(async (tx) => {
      const newSale = await tx.sale.create({
        data: {
          number: finalNumber,
          status,
          discount,
          totalAmount,
          paymentMethod: paymentMethod || null,
          valorSplit: split.valorSplit,
          valorLiquido: paymentMethod ? split.valorLiquido : null,
          paidAt: paymentMethod ? new Date() : null,
          obs: obs || null,
          clientId: clientId || null,
          userId: targetUserId,
          cashSessionId: activeCashSession?.id || null,
          officeId,
          items: {
            create: processedItems,
          },
        },
        include: {
          client: true,
          user: {
            select: { id: true, name: true, email: true },
          },
          items: true,
        },
      });

      // === DEDUCT STOCK FOR PART ITEMS ===
      // ============================================================================
      // SECURITY FIX: Check stock AGAIN inside transaction + use optimistic locking
      // The check outside the transaction is a TOCTOU (time-of-check-time-of-use) issue
      // Now we verify stock inside the transaction where we actually deduct
      // ============================================================================
      const partItems = items.filter((item: { partId?: string }) => item.partId);
      for (const item of partItems) {
        const part = await tx.part.findFirst({
          where: { id: item.partId, officeId, deleted: false },
        });
        if (!part) continue;

        // SECURITY FIX: Verify stock is sufficient INSIDE the transaction
        if (Number(part.quantity) < Number(item.quantity)) {
          throw new Error(`Estoque insuficiente para "${part.description}". Disponível: ${part.quantity}, Solicitado: ${item.quantity}`);
        }

        // SECURITY FIX: Use optimistic locking (version) for stock deduction
        const newQty = Number(part.quantity) - Number(item.quantity);
        const updateResult = await tx.part.updateMany({
          where: { id: part.id, version: part.version },
          data: {
            quantity: newQty,
            version: { increment: 1 },
          },
        });

        if (updateResult.count === 0) {
          throw new Error(`Conflito de concorrência ao atualizar estoque de "${part.description}". Tente novamente.`);
        }

        // Create SAIDA stock movement
        await tx.stockMovement.create({
          data: {
            type: 'SAIDA',
            quantity: item.quantity,
            unitCost: part.costPrice,
            reason: 'Venda PDV (balcão)',
            reference: finalNumber,
            partId: part.id,
            officeId,
          },
        });
      }

      // === CREATE FINANCIAL ENTRIES IF PAID (parcelado no cartão = 1 lançamento por parcela) ===
      if (paymentMethod) {
        const parcelas = calcularParcelas(totalAmount, nParcelas);
        for (let idx = 0; idx < parcelas.length; idx++) {
          const primeira = idx === 0;
          await tx.financialEntry.create({
            data: {
              type: 'RECEBER',
              category: 'PDV',
              description: nParcelas > 1 ? `Venda ${finalNumber} (${idx + 1}/${nParcelas})` : `Venda ${finalNumber}`,
              amount: parcelas[idx],
              discount: 0,
              interest: 0,
              totalAmount: parcelas[idx],
              status: primeira ? 'PAGO' : 'PENDENTE',
              dueDate: new Date(Date.now() + idx * 30 * 24 * 60 * 60 * 1000),
              paymentDate: primeira ? new Date() : null,
              paymentMethod,
              valorSplit: primeira ? split.valorSplit : 0,
              valorLiquido: primeira ? split.valorLiquido : parcelas[idx],
              reference: finalNumber,
              saleId: newSale.id,
              officeId,
            },
          });
        }
      }

      return newSale;
    });

    return NextResponse.json({ success: true, data: sale }, { status: 201 });
  } catch (error) {
    logger.error('Error creating sale:', { error: error instanceof Error ? error.message : String(error) });
    return NextResponse.json(
      { success: false, error: 'Erro ao criar venda' },
      { status: 500 }
    );
  }
}
