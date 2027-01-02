import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { requirePlatformOwner, auditLog } from '@/lib/auth';
import {
  ACAO_ADMIN_SUBSCRIPTION,
  aplicarAcaoAdmin,
  normalizarDiasTrial,
  type AdminSubscriptionAction,
} from '@/lib/subscriptions/admin-actions';
import { logger } from '@/lib/logger';

// Plan definitions
const PLANS: Record<string, {
  maxOS: number;
  maxClients: number;
  maxParts: number;
  aiAccess: boolean;
  whatsapp: boolean;
  price: number;
  label: string;
}> = {
  FREE: { maxOS: 10, maxClients: 20, maxParts: 50, aiAccess: false, whatsapp: false, price: 0, label: 'Free' },
  PRO: { maxOS: 100, maxClients: 200, maxParts: 500, aiAccess: true, whatsapp: false, price: 99.90, label: 'Pro' },
  PRO_PLUS: { maxOS: 500, maxClients: 1000, maxParts: 2000, aiAccess: true, whatsapp: true, price: 199.90, label: 'Pro+' },
  PREMIUM: { maxOS: -1, maxClients: -1, maxParts: -1, aiAccess: true, whatsapp: true, price: 349.90, label: 'Premium' },
};

// GET /api/admin/subscriptions - Admin dashboard DA PLATAFORMA (todas as oficinas)
// ACCESS: apenas o DONO DO SISTEMA (requirePlatformOwner — e-mail em
// PLATFORM_OWNER_EMAIL, fail-closed). Nenhum cliente (nem ADMIN/OWNER de
// outra oficina) acessa a tela admin de assinaturas.
// NOTA (substitui o antigo escopo A4 por oficina): a proteção cross-tenant
// agora é o próprio gate de dono do sistema — só ele lista/enxerga os dados
// de todas as oficinas clientes; para qualquer outro usuário, 403.
export async function GET(request: NextRequest) {
  try {
    // Apenas o dono do sistema (fail-closed via PLATFORM_OWNER_EMAIL)
    const auth = await requirePlatformOwner(request);
    if (!auth.payload) {
      return NextResponse.json(
        { success: false, error: auth.error.message },
        { status: auth.error.status }
      );
    }

    const { searchParams } = new URL(request.url);
    const plan = searchParams.get('plan');
    const status = searchParams.get('status');
    const search = searchParams.get('search');

    // Visão de plataforma (todas as oficinas) — protegida pelo gate
    // requirePlatformOwner acima; nenhum cliente chega a esta consulta.
    const where: Record<string, unknown> = {
      deleted: false,
    };

    if (plan) {
      where.plan = plan;
    }

    if (status) {
      where.status = status;
    }

    if (search) {
      where.OR = [
        { subscriptionCode: { contains: search } },
        { office: { name: { contains: search } } },
        { office: { email: { contains: search } } },
        { office: { cnpj: { contains: search } } },
        { office: { phone: { contains: search } } },
      ];
    }

    // Get all subscriptions with office and user info
    const subscriptions = await db.subscription.findMany({
      where,
      include: {
        office: {
          select: {
            id: true,
            name: true,
            cnpj: true,
            email: true,
            phone: true,
            address: true,
            city: true,
            state: true,
            active: true,
            createdAt: true,
            users: {
              select: {
                id: true,
                name: true,
                email: true,
                role: true,
              },
              where: { deleted: false },
              take: 1,
              orderBy: { createdAt: 'asc' },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    // Calculate statistics
    const totalSubscribers = subscriptions.length;
    const activeSubscriptions = subscriptions.filter(s => s.status === 'ATIVA' || s.status === 'TRIAL');

    // Convert Decimal to Number for comparisons
    const payingSubscribers = subscriptions.filter(s => Number(s.monthlyPrice) > 0 && (s.status === 'ATIVA' || s.status === 'TRIAL'));
    const overdueSubscriptions = subscriptions.filter(s => s.status === 'INADIMPLENTE');
    const cancelledSubscriptions = subscriptions.filter(s => s.status === 'CANCELADA');
    const trialSubscriptions = subscriptions.filter(s => s.status === 'TRIAL');

    // Convert Decimal to Number in reduce
    const mrr = payingSubscribers.reduce((sum, sub) => sum + Number(sub.monthlyPrice), 0);

    // Revenue by plan
    const revenueByPlan = Object.keys(PLANS).map(planKey => {
      const planSubs = subscriptions.filter(s => s.plan === planKey && Number(s.monthlyPrice) > 0 && (s.status === 'ATIVA' || s.status === 'TRIAL'));
      return {
        plan: planKey,
        label: PLANS[planKey].label,
        count: planSubs.length,
        revenue: planSubs.reduce((sum, s) => sum + Number(s.monthlyPrice), 0),
      };
    });

    // Subscriber count by plan
    const countByPlan = Object.keys(PLANS).map(planKey => ({
      plan: planKey,
      label: PLANS[planKey].label,
      count: subscriptions.filter(s => s.plan === planKey).length,
    }));

    // Status distribution
    const statusDistribution = [
      { status: 'ATIVA', label: 'Ativa', count: subscriptions.filter(s => s.status === 'ATIVA').length },
      { status: 'TRIAL', label: 'Trial', count: subscriptions.filter(s => s.status === 'TRIAL').length },
      { status: 'INADIMPLENTE', label: 'Inadimplente', count: subscriptions.filter(s => s.status === 'INADIMPLENTE').length },
      { status: 'CANCELADA', label: 'Cancelada', count: subscriptions.filter(s => s.status === 'CANCELADA').length },
    ];

    // Dono do sistema: dados completos de todas as oficinas clientes
    // (nome/e-mail do responsável e dados cadastrais da oficina).
    const enrichedSubscriptions = subscriptions.map(sub => ({
      ...sub,
      monthlyPrice: Number(sub.monthlyPrice),
      planDetails: PLANS[sub.plan] || PLANS.FREE,
      ownerName: sub.office?.users?.[0]?.name || '—',
      ownerEmail: sub.office?.users?.[0]?.email || sub.office?.email || '—',
      office: sub.office,
    }));

    return NextResponse.json({
      success: true,
      data: enrichedSubscriptions,
      stats: {
        totalSubscribers,
        activeSubscribers: activeSubscriptions.length,
        payingSubscribers: payingSubscribers.length,
        overdueSubscribers: overdueSubscriptions.length,
        cancelledSubscribers: cancelledSubscriptions.length,
        trialSubscribers: trialSubscriptions.length,
        mrr,
        revenueByPlan,
        countByPlan,
        statusDistribution,
      },
    });
  } catch (error) {
    logger.error('Error listing admin subscriptions:', { error: error instanceof Error ? error.message : String(error) });
    return NextResponse.json(
      { success: false, error: 'Erro ao listar assinaturas' },
      { status: 500 }
    );
  }
}

// PUT /api/admin/subscriptions - Ações do dono sobre uma assinatura:
// { id, acao: 'ESTENDER_TRIAL' | 'ATIVAR' | 'DESATIVAR', dias?: number }
// - ESTENDER_TRIAL: empurra trialEndDate (+dias) e volta para TRIAL
//   (o cliente que testou e gostou continua no teste sem virar FREE);
// - ATIVAR: status ATIVA com ciclo novo de 30 dias (manual/cortesia do dono);
// - DESATIVAR: status CANCELADA (a oficina volta ao FREE no próximo check).
export async function PUT(request: NextRequest) {
  try {
    const auth = await requirePlatformOwner(request);
    if (!auth.payload) {
      return NextResponse.json(
        { success: false, error: auth.error.message },
        { status: auth.error.status }
      );
    }

    const body = await request.json().catch(() => ({}));
    const { id, acao, dias } = body as {
      id?: string;
      acao?: AdminSubscriptionAction;
      dias?: number;
    };

    if (!id || !acao || !ACAO_ADMIN_SUBSCRIPTION.includes(acao)) {
      return NextResponse.json(
        { success: false, error: "id e acao ('ESTENDER_TRIAL', 'ATIVAR' ou 'DESATIVAR') são obrigatórios" },
        { status: 400 }
      );
    }

    const subscription = await db.subscription.findFirst({
      where: { id, deleted: false },
    });
    if (!subscription) {
      return NextResponse.json({ success: false, error: 'Assinatura não encontrada' }, { status: 404 });
    }

    const agora = new Date();
    const update = aplicarAcaoAdmin(
      { acao, dias: normalizarDiasTrial(dias), agora },
      {
        status: subscription.status,
        trialEndDate: subscription.trialEndDate,
        endDate: subscription.endDate,
        currentPeriodStart: subscription.currentPeriodStart,
        currentPeriodEnd: subscription.currentPeriodEnd,
      },
    );

    // Ativação manual: preço volta ao preço de tabela do plano vigente
    const data: Record<string, unknown> = { ...update };
    if (acao === 'ATIVAR' && PLANS[subscription.plan]) {
      data.monthlyPrice = PLANS[subscription.plan].price;
    }

    const updated = await db.subscription.update({
      where: { id: subscription.id },
      data,
    });

    await auditLog({
      action: 'UPDATE',
      entity: 'Subscription',
      entityId: subscription.id,
      details: JSON.stringify({
        acao,
        dias: acao === 'ESTENDER_TRIAL' ? normalizarDiasTrial(dias) : undefined,
        statusAnterior: subscription.status,
        statusNovo: updated.status,
        plano: updated.plan,
        officeId: subscription.officeId,
      }),
      userId: auth.payload.userId,
      officeId: subscription.officeId,
    });

    return NextResponse.json({
      success: true,
      data: {
        id: updated.id,
        plan: updated.plan,
        status: updated.status,
        trialEndDate: updated.trialEndDate,
        startDate: updated.startDate,
        endDate: updated.endDate,
        currentPeriodStart: updated.currentPeriodStart,
        currentPeriodEnd: updated.currentPeriodEnd,
        monthlyPrice: Number(updated.monthlyPrice),
      },
      message:
        acao === 'ESTENDER_TRIAL'
          ? `Teste estendido até ${updated.trialEndDate ? updated.trialEndDate.toLocaleDateString('pt-BR') : '—'}`
          : acao === 'ATIVAR'
            ? 'Assinatura ativada'
            : 'Assinatura desativada (oficina volta ao FREE)',
    });
  } catch (error) {
    logger.error('Error applying admin subscription action:', {
      error: error instanceof Error ? error.message : String(error),
    });
    return NextResponse.json(
      { success: false, error: 'Erro ao executar ação na assinatura' },
      { status: 500 }
    );
  }
}
