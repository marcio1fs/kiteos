import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { requirePlatformOwner } from '@/lib/auth';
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

// GET /api/admin/subscriptions - Admin dashboard scoped to the caller's office
// ACCESS: apenas o DONO DO SISTEMA (requirePlatformOwner — e-mail em
// PLATFORM_OWNER_EMAIL, fail-closed). Nenhum cliente (nem ADMIN/OWNER de
// outra oficina) acessa a tela admin de assinaturas.
// SECURITY FIX (A4): there is no platform-level role (only OWNER/ADMIN/EMPLOYEE
// per office), so this endpoint must never list other offices' subscriptions.
// Results and stats are scoped to the office in the session token.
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

    // SECURITY FIX (A4): scope to the caller's office only (cross-tenant fix).
    // Search filters below therefore cannot be used as an oracle for other
    // offices' CNPJ/e-mail/phone.
    const where: Record<string, unknown> = {
      deleted: false,
      officeId: auth.payload.officeId,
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

    // Only the caller's office is returned (scoped above); the isOwnOffice
    // check is kept as defense-in-depth.
    const userOfficeId = auth.payload.officeId;
    const enrichedSubscriptions = subscriptions.map(sub => {
      const isOwnOffice = sub.officeId === userOfficeId;
      return {
        ...sub,
        monthlyPrice: Number(sub.monthlyPrice),
        planDetails: PLANS[sub.plan] || PLANS.FREE,
        ownerName: isOwnOffice ? (sub.office?.users?.[0]?.name || '—') : '—',
        ownerEmail: isOwnOffice ? (sub.office?.users?.[0]?.email || sub.office?.email || '—') : '—',
        office: isOwnOffice ? sub.office : {
          id: sub.office?.id,
          name: sub.office?.name,
          active: sub.office?.active,
          // CNPJ, email, phone, address hidden for other offices
        },
      };
    });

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
