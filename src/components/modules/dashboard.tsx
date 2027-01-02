'use client'

import { useEffect, useState, useCallback, useMemo } from 'react'
import { useAuthStore, useNavStore, apiFetch, type NavPage } from '@/lib/store'
import {
  ClipboardList,
  DollarSign,
  AlertTriangle,
  CreditCard,
  Wrench,
  ArrowUpRight,
  Clock,
  Package,
  TrendingUp,
  TrendingDown,
  Printer,
  Wallet,
  RotateCw,
  ChevronRight,
  CalendarClock,
  ShoppingCart,
  AlarmClock,
  CheckCircle2,
  Store,
  PiggyBank,
  Users,
  Bell,
  Cake,
  Target,
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Button } from '@/components/ui/button'
import { printReport, buildReportHeader, fmtCurrency, escapeHtml } from '@/lib/print-utils'
import {
  PieChart,
  Pie,
  Cell,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts'
import { deltaPct, formatarDelta, resumoEntregas, osParadas, vendasDeHoje, iniciais, saudacaoPorHora, dataExtenso, progressoMeta, tempoRelativo } from '@/lib/dashboard/dashboard-helpers'
import { diasAtraso } from '@/lib/os/os-helpers'

// Types
interface KPIData {
  osAbertas: number
  faturamentoMensal: number
  estoqueCritico: number
  planoAtual: string
}

interface ServiceOrder {
  id: string
  number: string
  status: string
  description: string | null
  totalAmount: number
  totalDiscount?: number
  predictedDeliveryAt?: string | null
  updatedAt: string
  approvedAt?: string | null
  client: { id: string; name: string }
  vehicle: { id: string; plate: string; brand?: string; model?: string }
  createdAt: string
}

interface FinancialDashboard {
  contasReceberPendentes: number
  contasPagarPendentes: number
  totalRecebidoMes: number
  totalPagoMes: number
  totalRecebidoMesAnterior?: number
  totalPagoMesAnterior?: number
  receberVencendoHoje?: { total: number; count: number }
  receberAtrasado?: number
  saldoMes: number
  overdueCount: number
  pendingCount: number
  cashFlowSummary: { date: string; receitas: number; despesas: number; saldo: number }[]
}

interface AgendaItem {
  aniversarios: { clientId: string; name: string; phone: string | null; data: string; emDias: number }[]
  revisoes: { vehicleId: string; plate: string; brand: string | null; model: string | null; clientName: string | null; data: string; emDias: number; vencida: boolean }[]
}

interface NotificacaoFeed {
  id: string
  type: string
  title: string
  message: string | null
  createdAt: string
  serviceOrder?: { id: string; number: string; status: string } | null
}

interface StockAlert {
  id: string
  description: string
  currentQuantity: number
  minQuantity: number
  severity: 'CRITICAL' | 'WARNING'
  sku: string
  unit: string
}

interface Subscription {
  plan: string
  status: string
  monthlyPrice: number
}

// Helpers
function formatCurrency(value: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(value)
}

function formatDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
  })
}

const statusLabels: Record<string, string> = {
  ABERTA: 'Aberta',
  EM_EXECUCAO: 'Em Execução',
  FINALIZADA: 'Finalizada',
  PAGA: 'Paga',
  CANCELADA: 'Cancelada',
}

const statusColors: Record<string, string> = {
  ABERTA: 'bg-emerald-100 text-emerald-700',
  EM_EXECUCAO: 'bg-amber-100 text-amber-700',
  FINALIZADA: 'bg-blue-100 text-blue-700',
  PAGA: 'bg-zinc-100 text-zinc-600',
  CANCELADA: 'bg-red-100 text-red-700',
}

const statusHex: Record<string, string> = {
  ABERTA: '#059669',
  EM_EXECUCAO: '#f59e0b',
  FINALIZADA: '#0ea5e9',
  PAGA: '#a1a1aa',
  CANCELADA: '#ef4444',
}

const STATUS_ORDER = ['ABERTA', 'EM_EXECUCAO', 'FINALIZADA', 'PAGA', 'CANCELADA']

const planLabels: Record<string, string> = {
  FREE: 'Gratuito',
  PRO: 'Profissional',
  PRO_PLUS: 'Pro Plus',
  PREMIUM: 'Premium',
}

const tooltipStyle = {
  backgroundColor: '#fff',
  border: '1px solid #e4e4e7',
  borderRadius: '10px',
  fontSize: '12px',
  boxShadow: '0 8px 16px -6px rgb(0 0 0 / 0.15)',
} as const

type Tone = 'red' | 'amber' | 'sky' | 'emerald' | 'orange' | 'violet'
const toneClasses: Record<Tone, { bg: string; text: string }> = {
  red: { bg: 'bg-red-50', text: 'text-red-600' },
  amber: { bg: 'bg-amber-50', text: 'text-amber-600' },
  sky: { bg: 'bg-sky-50', text: 'text-sky-600' },
  emerald: { bg: 'bg-emerald-50', text: 'text-emerald-600' },
  orange: { bg: 'bg-orange-50', text: 'text-orange-600' },
  violet: { bg: 'bg-violet-50', text: 'text-violet-600' },
}

export function DashboardModule() {
  const { user, office } = useAuthStore()
  const { setPage } = useNavStore()

  // Data states
  const [loading, setLoading] = useState(true)
  const [kpi, setKpi] = useState<KPIData | null>(null)
  const [osByStatus, setOsByStatus] = useState<{ status: string; name: string; count: number; sum: number }[]>([])
  const [cashFlow, setCashFlow] = useState<{ date: string; receitas: number; despesas: number; saldo: number }[]>([])
  const [allOrders, setAllOrders] = useState<ServiceOrder[]>([])
  const [recentOrders, setRecentOrders] = useState<ServiceOrder[]>([])
  const [financialData, setFinancialData] = useState<FinancialDashboard | null>(null)
  const [stockAlerts, setStockAlerts] = useState<StockAlert[]>([])
  const [subscription, setSubscription] = useState<Subscription | null>(null)
  const [sellerSales, setSellerSales] = useState<{ sellerId: string; sellerName: string; totalSales: number; totalAmount: number }[]>([])
  const [salesHoje, setSalesHoje] = useState<{ count: number; total: number }>({ count: 0, total: 0 })
  const [agenda, setAgenda] = useState<AgendaItem>({ aniversarios: [], revisoes: [] })
  const [notifs, setNotifs] = useState<NotificacaoFeed[]>([])

  const fetchDashboard = useCallback(async () => {
    if (!office?.id) return
    setLoading(true)
    try {
      const [osRes, financialRes, alertsRes, subsRes, salesRes, agendaRes, notifsRes] = await Promise.all([
        apiFetch(`/api/service-orders?officeId=${office.id}`).catch(() => ({ success: false, data: [] })),
        apiFetch(`/api/financial/dashboard?officeId=${office.id}`).catch(() => ({ success: false, data: null })),
        apiFetch(`/api/stock-alerts?officeId=${office.id}`).catch(() => ({ success: false, data: { alerts: [], total: 0 } })),
        apiFetch(`/api/subscriptions?officeId=${office.id}`).catch(() => ({ success: false, data: [] })),
        apiFetch(`/api/sales?officeId=${office.id}&limit=100`).catch(() => ({ success: false, data: [] })),
        apiFetch(`/api/dashboard/agenda?officeId=${office.id}`).catch(() => ({ success: false, data: null })),
        apiFetch(`/api/notifications?officeId=${office.id}&limit=6`).catch(() => ({ success: false, data: null })),
      ])

      // Process sales per seller + vendas de hoje
      if (salesRes.success && Array.isArray(salesRes.data)) {
        setSalesHoje(vendasDeHoje(salesRes.data))
        const sellerMap: Record<string, { sellerId: string; sellerName: string; totalSales: number; totalAmount: number }> = {}
        for (const s of salesRes.data) {
          const name = s.user?.name || 'Vendedor Balcão'
          const id = s.userId || 'default'
          if (!sellerMap[id]) {
            sellerMap[id] = { sellerId: id, sellerName: name, totalSales: 0, totalAmount: 0 }
          }
          sellerMap[id].totalSales += 1
          sellerMap[id].totalAmount += Number(s.totalAmount || 0)
        }
        setSellerSales(Object.values(sellerMap).sort((a, b) => b.totalAmount - a.totalAmount))
      }

      // Process service orders
      if (osRes.success && Array.isArray(osRes.data)) {
        const orders: ServiceOrder[] = osRes.data
        const openStatuses = ['ABERTA', 'EM_EXECUCAO']
        const openCount = orders.filter((o) => openStatuses.includes(o.status)).length
        setAllOrders(orders)
        setRecentOrders(orders.slice(0, 5))

        // Group by status for donut chart (ordem fixa + soma em R$)
        setOsByStatus(
          STATUS_ORDER.map((st) => {
            const items = orders.filter((o) => o.status === st)
            return {
              status: st,
              name: statusLabels[st] || st,
              count: items.length,
              sum: items.reduce((acc, o) => acc + Math.max(0, (o.totalAmount || 0) - (o.totalDiscount || 0)), 0),
            }
          }).filter((x) => x.count > 0)
        )

        setKpi((prev) => ({
          osAbertas: openCount,
          faturamentoMensal: prev?.faturamentoMensal || 0,
          estoqueCritico: prev?.estoqueCritico || 0,
          planoAtual: prev?.planoAtual || 'FREE',
        }))
      }

      // Process financial data
      if (financialRes.success && financialRes.data) {
        const fd = financialRes.data as FinancialDashboard
        setFinancialData(fd)
        setCashFlow(fd.cashFlowSummary || [])
        setKpi((prev) => ({
          osAbertas: prev?.osAbertas || 0,
          faturamentoMensal: fd.totalRecebidoMes || 0,
          estoqueCritico: prev?.estoqueCritico || 0,
          planoAtual: prev?.planoAtual || 'FREE',
        }))
      }

      // Process agenda (aniversários + revisões) e feed de notificações
      if (agendaRes.success && agendaRes.data) setAgenda(agendaRes.data as AgendaItem)
      if (notifsRes.success && notifsRes.data) setNotifs((notifsRes.data.notifications as NotificacaoFeed[]) || [])

      // Process stock alerts
      if (alertsRes.success && alertsRes.data) {
        const alertData = alertsRes.data
        const alerts = alertData.alerts || []
        setStockAlerts(alerts.slice(0, 5))
        setKpi((prev) => ({
          osAbertas: prev?.osAbertas || 0,
          faturamentoMensal: prev?.faturamentoMensal || 0,
          estoqueCritico: alertData.total || 0,
          planoAtual: prev?.planoAtual || 'FREE',
        }))
      }

      // Process subscription
      if (subsRes.success && Array.isArray(subsRes.data) && subsRes.data.length > 0) {
        const activeSub = subsRes.data.find(
          (s: Subscription) => s.status === 'ATIVA' || s.status === 'TRIAL'
        ) || subsRes.data[0]
        setSubscription(activeSub)
        setKpi((prev) => ({
          osAbertas: prev?.osAbertas || 0,
          faturamentoMensal: prev?.faturamentoMensal || 0,
          estoqueCritico: prev?.estoqueCritico || 0,
          planoAtual: activeSub.plan || 'FREE',
        }))
      }
    } catch (error) {
      console.error('Error fetching dashboard:', error)
    } finally {
      setLoading(false)
    }
  }, [office?.id])

  useEffect(() => {
    fetchDashboard()
  }, [fetchDashboard])

  // Print dashboard
  const handlePrintDashboard = () => {
    const officeName = office?.name || 'KiteOS'
    const header = buildReportHeader('Dashboard - Resumo Geral', officeName)
    const kpiHtml = `
      <div class="summary-grid">
        <div class="summary-card green"><div class="label">OS Abertas</div><div class="value text-green">${kpi?.osAbertas ?? 0}</div></div>
        <div class="summary-card blue"><div class="label">Faturamento Mensal</div><div class="value text-blue">${fmtCurrency(kpi?.faturamentoMensal ?? 0)}</div></div>
        <div class="summary-card amber"><div class="label">Estoque Crítico</div><div class="value text-amber">${kpi?.estoqueCritico ?? 0} itens</div></div>
        <div class="summary-card green"><div class="label">Plano Atual</div><div class="value text-green">${planLabels[kpi?.planoAtual || 'FREE'] || 'Gratuito'}</div></div>
      </div>
    `
    const finHtml = `
      <div class="section-title">Resumo Financeiro</div>
      <div class="summary-grid">
        <div class="summary-card green"><div class="label">Recebido</div><div class="value text-green">${fmtCurrency(financialData?.totalRecebidoMes || 0)}</div></div>
        <div class="summary-card red"><div class="label">Pago</div><div class="value text-red">${fmtCurrency(financialData?.totalPagoMes || 0)}</div></div>
        <div class="summary-card blue"><div class="label">A Receber</div><div class="value text-blue">${fmtCurrency(financialData?.contasReceberPendentes || 0)}</div></div>
        <div class="summary-card amber"><div class="label">A Pagar</div><div class="value text-amber">${fmtCurrency(financialData?.contasPagarPendentes || 0)}</div></div>
      </div>
    `
    let orderRows = ''
    recentOrders.forEach((o) => {
      orderRows += `<tr>
        <td>${escapeHtml(o.number)}</td>
        <td>${escapeHtml(o.client.name)}</td>
        <td>${escapeHtml(o.vehicle.plate)}</td>
        <td>${escapeHtml(statusLabels[o.status] || o.status)}</td>
        <td class="text-right">${fmtCurrency(o.totalAmount)}</td>
      </tr>`
    })
    const ordersHtml = orderRows ? `
      <div class="section-title">Ordens Recentes</div>
      <table>
        <thead><tr><th>Número</th><th>Cliente</th><th>Veículo</th><th>Status</th><th class="text-right">Valor</th></tr></thead>
        <tbody>${orderRows}</tbody>
      </table>
    ` : ''
    let alertRows = ''
    stockAlerts.forEach((a) => {
      alertRows += `<tr>
        <td>${escapeHtml(a.description)}</td>
        <td class="text-center text-red">${a.currentQuantity}</td>
        <td class="text-center">${a.minQuantity}</td>
        <td>${a.severity === 'CRITICAL' ? 'CRÍTICO' : 'ATENÇÃO'}</td>
      </tr>`
    })
    const alertsHtml = alertRows || financialData?.overdueCount ? `
      <div class="section-title">Alertas</div>
      ${financialData && financialData.overdueCount > 0 ? `<p style="color:#dc2626;font-size:12px;margin-bottom:8px;">${financialData.overdueCount} título(s) em atraso</p>` : ''}
      ${alertRows ? `<table><thead><tr><th>Peça</th><th class="text-center">Atual</th><th class="text-center">Mínimo</th><th>Severidade</th></tr></thead><tbody>${alertRows}</tbody></table>` : ''}
    ` : ''
    printReport({ title: 'Dashboard - Resumo Geral', contentHtml: header + kpiHtml + finHtml + ordersHtml + alertsHtml })
  }

  // ===== Derivações =====
  const agora = useMemo(() => new Date(), [])
  const entregas = useMemo(() => resumoEntregas(allOrders, agora), [allOrders, agora])
  const paradas = useMemo(() => osParadas(allOrders, agora).length, [allOrders, agora])
  const finalizadasAguardando = useMemo(() => allOrders.filter((o) => o.status === 'FINALIZADA').length, [allOrders])
  // Meta mensal de faturamento (Perfil da Oficina)
  const metaProgresso = progressoMeta(financialData?.totalRecebidoMes ?? 0, office?.monthlyGoal)
  const deltaRecebido = financialData ? deltaPct(financialData.totalRecebidoMes, financialData.totalRecebidoMesAnterior) : null
  const totalOs = osByStatus.reduce((acc, x) => acc + x.count, 0)
  const fluxoReceitas = cashFlow.reduce((acc, d) => acc + d.receitas, 0)
  const fluxoDespesas = cashFlow.reduce((acc, d) => acc + d.despesas, 0)
  const listaEntregas = [...entregas.atrasadas.slice(0, 3), ...entregas.hoje, ...entregas.proximas].slice(0, 6)

  const primeiroNome = (user?.name || 'Usuário').trim().split(/\s+/)[0]

  const alertas: { icon: typeof AlarmClock; tone: Tone; title: string; desc: string; page: NavPage }[] = []
  if (entregas.atrasadas.length > 0) {
    alertas.push({
      icon: AlarmClock, tone: 'red',
      title: `${entregas.atrasadas.length} OS atrasada${entregas.atrasadas.length > 1 ? 's' : ''}`,
      desc: 'Previsão de entrega vencida — avise o cliente',
      page: 'service-orders',
    })
  }
  if (paradas > 0) {
    alertas.push({
      icon: Clock, tone: 'amber',
      title: `${paradas} OS parada${paradas > 1 ? 's' : ''} há 3+ dias`,
      desc: 'Sem movimentação — verifique o andamento',
      page: 'service-orders',
    })
  }
  if ((financialData?.overdueCount || 0) > 0) {
    alertas.push({
      icon: AlertTriangle, tone: 'red',
      title: `${financialData!.overdueCount} título${financialData!.overdueCount > 1 ? 's' : ''} em atraso`,
      desc: financialData?.receberAtrasado ? `${formatCurrency(financialData.receberAtrasado)} a receber vencido` : 'Contas vencidas no financeiro',
      page: 'financial',
    })
  }
  if ((financialData?.receberVencendoHoje?.total || 0) > 0) {
    alertas.push({
      icon: Wallet, tone: 'sky',
      title: 'A receber hoje',
      desc: `${formatCurrency(financialData!.receberVencendoHoje!.total)} em ${financialData!.receberVencendoHoje!.count} título(s)`,
      page: 'financial',
    })
  }
  if ((kpi?.estoqueCritico || 0) > 0) {
    alertas.push({
      icon: Package, tone: 'orange',
      title: `${kpi!.estoqueCritico} ${kpi!.estoqueCritico === 1 ? 'item' : 'itens'} em estoque crítico`,
      desc: stockAlerts[0] ? `Ex.: ${stockAlerts[0].description}` : 'Abaixo do estoque mínimo',
      page: 'inventory',
    })
  }

  const kpiCards: {
    title: string
    value: string
    subtitle: string
    icon: typeof ClipboardList
    tone: Tone
    page: NavPage
    trend?: number | null
  }[] = [
    {
      title: 'OS em aberto',
      value: String(kpi?.osAbertas ?? 0),
      subtitle: finalizadasAguardando > 0 ? `${finalizadasAguardando} aguardando pagamento` : 'Abertas + em execução',
      icon: ClipboardList,
      tone: 'emerald',
      page: 'service-orders',
    },
    {
      title: 'Faturamento do mês',
      value: formatCurrency(kpi?.faturamentoMensal ?? 0),
      subtitle: 'valor recebido no mês',
      icon: DollarSign,
      tone: 'emerald',
      page: 'financial',
      trend: deltaRecebido,
    },
    {
      title: 'A receber',
      value: formatCurrency(financialData?.contasReceberPendentes || 0),
      subtitle: (financialData?.overdueCount || 0) > 0
        ? `${financialData!.overdueCount} em atraso`
        : (financialData?.receberVencendoHoje?.total || 0) > 0
          ? `vencendo hoje: ${formatCurrency(financialData!.receberVencendoHoje!.total)}`
          : 'sem atrasos',
      icon: Wallet,
      tone: (financialData?.overdueCount || 0) > 0 ? 'red' : 'sky',
      page: 'financial',
    },
    {
      title: 'Estoque crítico',
      value: String(kpi?.estoqueCritico ?? 0),
      subtitle: 'itens abaixo do mínimo',
      icon: AlertTriangle,
      tone: (kpi?.estoqueCritico || 0) > 0 ? 'orange' : 'emerald',
      page: 'inventory',
    },
  ]

  return (
    <div className="flex-1 overflow-auto">
      <div className="p-4 md:p-6 lg:p-8 max-w-7xl mx-auto space-y-4 md:space-y-5">
        {/* ===== Hero ===== */}
        <div className="relative overflow-hidden rounded-3xl bg-zinc-900 text-white px-6 py-6 md:px-8 md:py-7 shadow-lg">
          <div className="pointer-events-none absolute -right-16 -top-24 w-72 h-72 rounded-full bg-emerald-500/20 blur-3xl" />
          <div className="pointer-events-none absolute right-40 -bottom-32 w-64 h-64 rounded-full bg-emerald-400/10 blur-3xl" />
          <div className="relative flex flex-col lg:flex-row lg:items-start lg:justify-between gap-5">
            <div className="min-w-0">
              <p className="text-sm text-emerald-300 font-medium">{dataExtenso(agora)}</p>
              <h1 className="text-2xl md:text-3xl font-bold tracking-tight mt-1">
                {saudacaoPorHora(agora)}, {primeiroNome}
              </h1>
              <p className="text-zinc-400 text-sm mt-1">
                {office?.name || 'Sua oficina'} · visão geral do negócio hoje
              </p>

              {!loading && (entregas.atrasadas.length > 0 || (financialData?.receberVencendoHoje?.total || 0) > 0 || salesHoje.count > 0) && (
                <div className="flex flex-wrap gap-2 mt-4">
                  {entregas.atrasadas.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setPage('service-orders')}
                      className="inline-flex items-center gap-1.5 rounded-full bg-red-500/15 border border-red-400/30 text-red-200 text-xs font-semibold px-3 py-1.5 hover:bg-red-500/25 transition-colors"
                    >
                      <AlarmClock className="w-3.5 h-3.5" /> {entregas.atrasadas.length} OS atrasada{entregas.atrasadas.length > 1 ? 's' : ''}
                    </button>
                  )}
                  {(financialData?.receberVencendoHoje?.total || 0) > 0 && financialData?.receberVencendoHoje && (
                    <button
                      type="button"
                      onClick={() => setPage('financial')}
                      className="inline-flex items-center gap-1.5 rounded-full bg-sky-500/15 border border-sky-400/30 text-sky-200 text-xs font-semibold px-3 py-1.5 hover:bg-sky-500/25 transition-colors"
                    >
                      <Wallet className="w-3.5 h-3.5" /> {formatCurrency(financialData.receberVencendoHoje.total)} a receber hoje
                    </button>
                  )}
                  {salesHoje.count > 0 && (
                    <button
                      type="button"
                      onClick={() => setPage('pdv')}
                      className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-emerald-200 text-xs font-semibold px-3 py-1.5 hover:bg-emerald-500/25 transition-colors"
                    >
                      <ShoppingCart className="w-3.5 h-3.5" /> {formatCurrency(salesHoje.total)} em vendas hoje ({salesHoje.count})
                    </button>
                  )}
                </div>
              )}

              {!!subscription && (
                <p className="flex items-center gap-1.5 text-xs text-zinc-500 mt-4">
                  <CreditCard className="w-3.5 h-3.5" />
                  Plano {planLabels[subscription.plan] || subscription.plan}
                  {subscription.monthlyPrice != null ? ` · ${formatCurrency(Number(subscription.monthlyPrice))}/mês` : ''}
                  {subscription.status === 'TRIAL' ? ' · em período de teste' : ''}
                </p>
              )}
            </div>

            <div className="flex flex-wrap lg:flex-nowrap items-center gap-2 shrink-0">
              <Button
                onClick={() => setPage('service-orders')}
                className="bg-emerald-500 hover:bg-emerald-400 text-white gap-2 font-semibold"
              >
                <ClipboardList className="w-4 h-4" /> Nova OS
              </Button>
              <Button
                onClick={() => setPage('pdv')}
                variant="outline"
                className="border-white/25 bg-white/5 text-white hover:bg-white/10 hover:text-white gap-2"
              >
                <Store className="w-4 h-4" /> Abrir PDV
              </Button>
              <Button
                onClick={handlePrintDashboard}
                variant="outline"
                className="border-white/25 bg-white/5 text-white hover:bg-white/10 hover:text-white gap-2"
              >
                <Printer className="w-4 h-4" /> Imprimir
              </Button>
              <Button
                onClick={() => void fetchDashboard()}
                variant="ghost"
                size="icon"
                title="Atualizar dados"
                className="text-zinc-300 hover:text-white hover:bg-white/10"
              >
                <RotateCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              </Button>
            </div>
          </div>
        </div>

        {/* ===== KPI Cards ===== */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
          {loading
            ? Array.from({ length: 4 }).map((_, i) => (
                <Card key={i} className="border-zinc-200/60 rounded-2xl">
                  <CardContent className="p-5">
                    <div className="flex items-start justify-between">
                      <div className="space-y-2 flex-1">
                        <Skeleton className="h-4 w-24" />
                        <Skeleton className="h-8 w-32" />
                        <Skeleton className="h-3 w-20" />
                      </div>
                      <Skeleton className="h-11 w-11 rounded-xl" />
                    </div>
                  </CardContent>
                </Card>
              ))
            : kpiCards.map((card) => {
                const Icon = card.icon
                const tone = toneClasses[card.tone]
                return (
                  <Card
                    key={card.title}
                    onClick={() => setPage(card.page)}
                    className="border-zinc-200/60 rounded-2xl cursor-pointer hover:shadow-lg hover:-translate-y-0.5 transition-all"
                  >
                    <CardContent className="p-5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex-1 min-w-0">
                          <p className="text-[11px] md:text-xs text-zinc-500 font-semibold uppercase tracking-wide truncate">{card.title}</p>
                          <p className="text-xl md:text-2xl font-bold text-zinc-900 mt-1 truncate">{card.value}</p>
                          <div className="flex items-center gap-1.5 mt-1 min-h-[18px]">
                            {card.trend != null && (
                              <Badge
                                variant="secondary"
                                className={`text-[10px] px-1.5 py-0 h-[18px] font-bold gap-0.5 ${
                                  card.trend >= 0 ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'
                                }`}
                              >
                                {card.trend >= 0 ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                                {formatarDelta(card.trend)}
                              </Badge>
                            )}
                            <p className="text-[11px] text-zinc-400 truncate">{card.subtitle}</p>
                          </div>
                        </div>
                        <div className={`w-11 h-11 rounded-xl ${tone.bg} flex items-center justify-center shrink-0`}>
                          <Icon className={`w-5 h-5 ${tone.text}`} />
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                )
              })}
        </div>

        {/* ===== Charts ===== */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 md:gap-4">
          {/* Donut - OS por status */}
          <Card className="border-zinc-200/60 rounded-2xl">
            <CardHeader className="pb-1">
              <CardTitle className="text-base font-semibold text-zinc-900">Ordens por Status</CardTitle>
              <CardDescription className="text-xs text-zinc-400">Distribuição atual das OS</CardDescription>
            </CardHeader>
            <CardContent className="pt-1">
              {loading ? (
                <Skeleton className="h-[212px] w-full rounded-xl" />
              ) : osByStatus.length === 0 ? (
                <div className="h-[212px] flex flex-col items-center justify-center text-zinc-400">
                  <ClipboardList className="w-10 h-10 mb-2 opacity-40" />
                  <p className="text-sm">Nenhuma ordem encontrada</p>
                </div>
              ) : (
                <>
                  <div className="relative h-[170px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={osByStatus}
                          dataKey="count"
                          nameKey="name"
                          innerRadius={52}
                          outerRadius={78}
                          paddingAngle={2}
                          strokeWidth={0}
                        >
                          {osByStatus.map((entry) => (
                            <Cell key={entry.status} fill={statusHex[entry.status] || '#a1a1aa'} />
                          ))}
                        </Pie>
                        <Tooltip
                          contentStyle={tooltipStyle}
                          formatter={(value: number, name: string) => [`${value} OS`, name]}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                      <p className="text-2xl font-extrabold text-zinc-900">{totalOs}</p>
                      <p className="text-[10px] text-zinc-400 font-medium uppercase tracking-wide">ordens</p>
                    </div>
                  </div>
                  <div className="space-y-1.5 mt-2">
                    {osByStatus.map((s) => (
                      <div key={s.status} className="flex items-center justify-between text-xs">
                        <span className="flex items-center gap-2 text-zinc-600">
                          <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: statusHex[s.status] || '#a1a1aa' }} />
                          {s.name}
                        </span>
                        <span className="font-semibold text-zinc-800">
                          {s.count} <span className="text-zinc-400 font-normal">· {formatCurrency(s.sum)}</span>
                        </span>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </CardContent>
          </Card>

          {/* Área - Fluxo de caixa */}
          <Card className="border-zinc-200/60 rounded-2xl lg:col-span-2">
            <CardHeader className="pb-1">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <CardTitle className="text-base font-semibold text-zinc-900">Fluxo de Caixa · 30 dias</CardTitle>
                  <CardDescription className="text-xs text-zinc-400">Receitas e despesas dos últimos 30 dias</CardDescription>
                </div>
                {!loading && cashFlow.length > 0 && (
                  <div className="flex items-center gap-3 text-xs font-medium">
                    <span className="flex items-center gap-1.5 text-emerald-700">
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" /> Receitas {formatCurrency(fluxoReceitas)}
                    </span>
                    <span className="flex items-center gap-1.5 text-rose-600">
                      <span className="w-2.5 h-2.5 rounded-full bg-rose-500" /> Despesas {formatCurrency(fluxoDespesas)}
                    </span>
                  </div>
                )}
              </div>
            </CardHeader>
            <CardContent className="pt-1">
              {loading ? (
                <Skeleton className="h-[240px] w-full rounded-xl" />
              ) : cashFlow.length === 0 ? (
                <div className="h-[240px] flex flex-col items-center justify-center text-zinc-400">
                  <TrendingUp className="w-10 h-10 mb-2 opacity-40" />
                  <p className="text-sm">Sem dados financeiros no período</p>
                </div>
              ) : (
                <div className="h-[240px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={cashFlow} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                      <defs>
                        <linearGradient id="gradReceitas" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#059669" stopOpacity={0.35} />
                          <stop offset="100%" stopColor="#059669" stopOpacity={0} />
                        </linearGradient>
                        <linearGradient id="gradDespesas" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#f43f5e" stopOpacity={0.3} />
                          <stop offset="100%" stopColor="#f43f5e" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" vertical={false} />
                      <XAxis
                        dataKey="date"
                        tick={{ fontSize: 10, fill: '#71717a' }}
                        axisLine={{ stroke: '#e4e4e7' }}
                        tickLine={false}
                        minTickGap={24}
                        tickFormatter={(val: string) => {
                          const d = val.split('-')
                          return `${d[2]}/${d[1]}`
                        }}
                      />
                      <YAxis
                        tick={{ fontSize: 11, fill: '#71717a' }}
                        axisLine={false}
                        tickLine={false}
                        tickFormatter={(val: number) => {
                          if (Math.abs(val) >= 1000) return `${(val / 1000).toFixed(0)}k`
                          return String(val)
                        }}
                      />
                      <Tooltip
                        contentStyle={tooltipStyle}
                        formatter={(value: number, name: string) => [
                          formatCurrency(value),
                          name === 'receitas' ? 'Receitas' : name === 'despesas' ? 'Despesas' : 'Saldo',
                        ]}
                      />
                      <Area
                        type="monotone"
                        dataKey="receitas"
                        name="receitas"
                        stroke="#059669"
                        strokeWidth={2}
                        fill="url(#gradReceitas)"
                        dot={false}
                        activeDot={{ r: 4, strokeWidth: 0 }}
                      />
                      <Area
                        type="monotone"
                        dataKey="despesas"
                        name="despesas"
                        stroke="#f43f5e"
                        strokeWidth={2}
                        fill="url(#gradDespesas)"
                        dot={false}
                        activeDot={{ r: 4, strokeWidth: 0 }}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* ===== Recentes + Atenção ===== */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 md:gap-4">
          {/* Ordens recentes */}
          <Card className="border-zinc-200/60 rounded-2xl lg:col-span-2">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-base font-semibold text-zinc-900">Ordens Recentes</CardTitle>
                  <CardDescription className="text-xs text-zinc-400">Últimas ordens de serviço criadas</CardDescription>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 text-xs"
                  onClick={() => setPage('service-orders')}
                >
                  Ver todas
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </Button>
              </div>
            </CardHeader>
            <CardContent className="pt-0">
              {loading ? (
                <div className="space-y-3">
                  {Array.from({ length: 3 }).map((_, i) => (
                    <div key={i} className="flex items-center gap-3 p-3 rounded-xl bg-zinc-50/50">
                      <Skeleton className="h-9 w-9 rounded-lg" />
                      <div className="flex-1 space-y-1.5">
                        <Skeleton className="h-4 w-40" />
                        <Skeleton className="h-3 w-28" />
                      </div>
                      <Skeleton className="h-5 w-16 rounded-full" />
                    </div>
                  ))}
                </div>
              ) : recentOrders.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-8 text-zinc-400">
                  <Wrench className="w-8 h-8 mb-2 opacity-40" />
                  <p className="text-sm">Nenhuma ordem de serviço encontrada</p>
                </div>
              ) : (
                <div className="space-y-1">
                  {recentOrders.map((order) => (
                    <div
                      key={order.id}
                      className="flex items-center gap-3 p-3 rounded-xl hover:bg-zinc-50 transition-colors cursor-pointer"
                      onClick={() => setPage('service-orders')}
                    >
                      <div className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0" style={{ backgroundColor: `${statusHex[order.status] || '#a1a1aa'}1a` }}>
                        <ClipboardList className="w-4 h-4" style={{ color: statusHex[order.status] || '#71717a' }} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-semibold text-zinc-800 truncate">{order.number}</p>
                          {order.approvedAt && (order.status === 'ABERTA' || order.status === 'EM_EXECUCAO') && (
                            <Badge variant="secondary" className="text-[9px] px-1.5 py-0 h-4 bg-emerald-100 text-emerald-700 font-bold">APROVADA</Badge>
                          )}
                        </div>
                        <p className="text-xs text-zinc-400 truncate">
                          {order.client.name} • {order.vehicle.plate}
                        </p>
                      </div>
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <Badge
                          variant="secondary"
                          className={`text-[10px] px-2 py-0 h-5 font-medium ${statusColors[order.status] || 'bg-zinc-100 text-zinc-600'}`}
                        >
                          {statusLabels[order.status] || order.status}
                        </Badge>
                        <span className="text-xs font-medium text-zinc-700">
                          {formatCurrency(Math.max(0, order.totalAmount - (order.totalDiscount || 0)))}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Precisa de atenção */}
          <Card className="border-zinc-200/60 rounded-2xl">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-base font-semibold text-zinc-900">Precisa de atenção</CardTitle>
                  <CardDescription className="text-xs text-zinc-400">O que resolver primeiro</CardDescription>
                </div>
                {!loading && alertas.length > 0 && (
                  <Badge variant="secondary" className="bg-red-100 text-red-700 text-[10px] font-bold">
                    {alertas.length}
                  </Badge>
                )}
              </div>
            </CardHeader>
            <CardContent className="pt-0">
              {loading ? (
                <div className="space-y-3">
                  {Array.from({ length: 3 }).map((_, i) => (
                    <div key={i} className="p-3 rounded-xl bg-zinc-50/50">
                      <div className="flex items-center gap-2">
                        <Skeleton className="h-4 w-4 rounded" />
                        <Skeleton className="h-4 w-24" />
                      </div>
                      <Skeleton className="h-3 w-32 mt-2" />
                    </div>
                  ))}
                </div>
              ) : alertas.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-8 text-center">
                  <div className="w-11 h-11 rounded-full bg-emerald-50 flex items-center justify-center mb-2">
                    <CheckCircle2 className="w-6 h-6 text-emerald-500" />
                  </div>
                  <p className="text-sm font-medium text-zinc-700">Tudo em dia</p>
                  <p className="text-xs text-zinc-400 mt-0.5">Nenhum alerta no momento. Bom trabalho!</p>
                </div>
              ) : (
                <div className="space-y-1.5">
                  {alertas.map((alerta) => {
                    const Icon = alerta.icon
                    const tone = toneClasses[alerta.tone]
                    return (
                      <button
                        key={alerta.title}
                        type="button"
                        onClick={() => setPage(alerta.page)}
                        className="w-full flex items-center gap-3 p-3 rounded-xl border border-zinc-100 hover:border-zinc-200 hover:bg-zinc-50 transition-colors text-left"
                      >
                        <div className={`w-9 h-9 rounded-lg ${tone.bg} flex items-center justify-center shrink-0`}>
                          <Icon className={`w-5 h-5 ${tone.text}`} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-semibold text-zinc-800 truncate">{alerta.title}</p>
                          <p className="text-xs text-zinc-400 truncate">{alerta.desc}</p>
                        </div>
                        <ChevronRight className="w-4 h-4 text-zinc-300 shrink-0" />
                      </button>
                    )
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* ===== Meta mensal + Atividade recente ===== */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 md:gap-4">
          {/* Meta mensal */}
          <Card className="border-zinc-200/60 rounded-2xl">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-base font-semibold text-zinc-900 flex items-center gap-2">
                    <Target className="w-4 h-4 text-emerald-600" /> Meta do mês
                  </CardTitle>
                  <CardDescription className="text-xs text-zinc-400">Faturamento recebido vs. meta</CardDescription>
                </div>
                <Button variant="ghost" size="sm" className="text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 text-xs" onClick={() => setPage('office-profile')}>
                  Definir <ArrowUpRight className="w-3.5 h-3.5" />
                </Button>
              </div>
            </CardHeader>
            <CardContent className="pt-0">
              {metaProgresso ? (
                <div className="space-y-3">
                  <div className="flex items-end justify-between">
                    <div>
                      <p className="text-[11px] uppercase tracking-wide text-zinc-400">Recebido</p>
                      <p className="text-xl font-bold text-zinc-900">{formatCurrency(financialData?.totalRecebidoMes ?? 0)}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-[11px] uppercase tracking-wide text-zinc-400">Meta</p>
                      <p className="text-sm font-semibold text-zinc-700">{formatCurrency(metaProgresso.meta)}</p>
                    </div>
                  </div>
                  <div className="h-3 rounded-full bg-zinc-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${metaProgresso.atingida ? 'bg-emerald-500' : 'bg-gradient-to-r from-emerald-500 to-teal-400'}`}
                      style={{ width: `${metaProgresso.pct}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-emerald-700">{metaProgresso.pct}%</span>
                    <span className="text-zinc-500">
                      {metaProgresso.atingida
                        ? '🎉 Meta atingida!'
                        : `faltam ${formatCurrency(metaProgresso.falta)}`}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl bg-zinc-50 border border-dashed border-zinc-200 p-4 text-center">
                  <Target className="w-6 h-6 mx-auto mb-2 text-zinc-300" />
                  <p className="text-sm text-zinc-500">Nenhuma meta definida</p>
                  <p className="text-xs text-zinc-400 mt-1">Defina uma meta mensal no Perfil da Oficina e acompanhe o progresso aqui.</p>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Atividade recente */}
          <Card className="border-zinc-200/60 rounded-2xl lg:col-span-2">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-base font-semibold text-zinc-900 flex items-center gap-2">
                    <Bell className="w-4 h-4 text-emerald-600" /> Atividade recente
                  </CardTitle>
                  <CardDescription className="text-xs text-zinc-400">Últimas notificações da oficina</CardDescription>
                </div>
                <Button variant="ghost" size="sm" className="text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 text-xs" onClick={() => setPage('notifications')}>
                  Ver todas <ArrowUpRight className="w-3.5 h-3.5" />
                </Button>
              </div>
            </CardHeader>
            <CardContent className="pt-0">
              {notifs.length === 0 ? (
                <div className="rounded-xl bg-zinc-50 border border-dashed border-zinc-200 p-4 text-center">
                  <Bell className="w-6 h-6 mx-auto mb-2 text-zinc-300" />
                  <p className="text-sm text-zinc-500">Sem atividades recentes</p>
                  <p className="text-xs text-zinc-400 mt-1">OS finalizadas, aprovações e pagamentos aparecem aqui.</p>
                </div>
              ) : (
                <div className="space-y-1 max-h-72 overflow-y-auto pr-1">
                  {notifs.map((n) => (
                    <div key={n.id} className="flex items-start gap-3 p-2.5 rounded-xl hover:bg-zinc-50 transition-colors">
                      <div className="w-9 h-9 rounded-lg bg-emerald-50 border border-emerald-100 flex items-center justify-center shrink-0">
                        <Bell className="w-4 h-4 text-emerald-600" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-zinc-800 truncate">{n.title}</p>
                        {n.message && <p className="text-xs text-zinc-500 line-clamp-2">{n.message}</p>}
                        <p className="text-[11px] text-zinc-400 mt-0.5">
                          {tempoRelativo(n.createdAt)}
                          {n.serviceOrder?.number ? ` · OS ${n.serviceOrder.number}` : ''}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* ===== Aniversários + Revisões ===== */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 md:gap-4">
          <Card className="border-zinc-200/60 rounded-2xl">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-base font-semibold text-zinc-900 flex items-center gap-2">
                    <Cake className="w-4 h-4 text-pink-500" /> Aniversários
                  </CardTitle>
                  <CardDescription className="text-xs text-zinc-400">Próximos 14 dias</CardDescription>
                </div>
                <Button variant="ghost" size="sm" className="text-pink-600 hover:text-pink-700 hover:bg-pink-50 text-xs" onClick={() => setPage('clients')}>
                  Clientes <ArrowUpRight className="w-3.5 h-3.5" />
                </Button>
              </div>
            </CardHeader>
            <CardContent className="pt-0">
              {agenda.aniversarios.length === 0 ? (
                <p className="text-sm text-zinc-400 py-4 text-center">Nenhum aniversário nos próximos 14 dias 🎂</p>
              ) : (
                <div className="space-y-1">
                  {agenda.aniversarios.slice(0, 6).map((a) => (
                    <div key={a.clientId} className="flex items-center gap-3 p-2.5 rounded-xl hover:bg-zinc-50 transition-colors">
                      <div className="w-9 h-9 rounded-full bg-pink-50 border border-pink-100 flex items-center justify-center shrink-0">
                        <Cake className="w-4 h-4 text-pink-500" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-zinc-800 truncate">{a.name}</p>
                        <p className="text-xs text-zinc-400">
                          {new Date(a.data).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })}
                          {' · '}
                          {a.emDias === 0 ? 'hoje! 🎉' : a.emDias === 1 ? 'amanhã' : `em ${a.emDias} dias`}
                        </p>
                      </div>
                      {a.phone && (
                        <a
                          href={`https://wa.me/55${a.phone.replace(/\D/g, '')}`}
                          target="_blank"
                          rel="noreferrer"
                          className="text-xs font-medium text-emerald-600 hover:text-emerald-700 shrink-0"
                        >
                          WhatsApp
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="border-zinc-200/60 rounded-2xl">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-base font-semibold text-zinc-900 flex items-center gap-2">
                    <Wrench className="w-4 h-4 text-amber-500" /> Revisões programadas
                  </CardTitle>
                  <CardDescription className="text-xs text-zinc-400">Vencidas e próximas 14 dias</CardDescription>
                </div>
                <Button variant="ghost" size="sm" className="text-amber-600 hover:text-amber-700 hover:bg-amber-50 text-xs" onClick={() => setPage('clients')}>
                  Veículos <ArrowUpRight className="w-3.5 h-3.5" />
                </Button>
              </div>
            </CardHeader>
            <CardContent className="pt-0">
              {agenda.revisoes.length === 0 ? (
                <p className="text-sm text-zinc-400 py-4 text-center">Nenhuma revisão vencida ou nos próximos 14 dias 🔧</p>
              ) : (
                <div className="space-y-1">
                  {agenda.revisoes.slice(0, 6).map((r) => (
                    <div key={r.vehicleId} className="flex items-center gap-3 p-2.5 rounded-xl hover:bg-zinc-50 transition-colors">
                      <div className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 ${r.vencida ? 'bg-red-50 border-red-200' : 'bg-amber-50 border-amber-100'}`}>
                        <Wrench className={`w-4 h-4 ${r.vencida ? 'text-red-500' : 'text-amber-600'}`} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-zinc-800 truncate">
                          {r.plate}{r.brand || r.model ? ` · ${[r.brand, r.model].filter(Boolean).join(' ')}` : ''}
                        </p>
                        <p className="text-xs text-zinc-400 truncate">
                          {r.clientName ? `${r.clientName} · ` : ''}
                          {new Date(r.data).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })}
                        </p>
                      </div>
                      <span className={`text-[11px] font-semibold px-2 py-1 rounded-full shrink-0 ${r.vencida ? 'bg-red-50 text-red-600 border border-red-200' : 'bg-amber-50 text-amber-700 border border-amber-200'}`}>
                        {r.vencida
                          ? `vencida há ${Math.abs(r.emDias)}d`
                          : r.emDias === 0
                            ? 'hoje'
                            : r.emDias === 1
                              ? 'amanhã'
                              : `em ${r.emDias}d`}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* ===== Entregas + Financeiro + Vendedores ===== */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 md:gap-4">
          {/* Próximas entregas */}
          <Card className="border-zinc-200/60 rounded-2xl">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-base font-semibold text-zinc-900 flex items-center gap-2">
                    <CalendarClock className="w-4 h-4 text-emerald-600" /> Próximas entregas
                  </CardTitle>
                  <CardDescription className="text-xs text-zinc-400">Prazos dos próximos 7 dias</CardDescription>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 text-xs"
                  onClick={() => setPage('service-orders')}
                >
                  OS <ArrowUpRight className="w-3.5 h-3.5" />
                </Button>
              </div>
            </CardHeader>
            <CardContent className="pt-0">
              {loading ? (
                <div className="space-y-2">
                  {Array.from({ length: 3 }).map((_, i) => (
                    <div key={i} className="flex items-center gap-3 p-2.5">
                      <Skeleton className="h-9 w-9 rounded-lg" />
                      <div className="flex-1 space-y-1.5">
                        <Skeleton className="h-4 w-36" />
                        <Skeleton className="h-3 w-24" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : listaEntregas.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-8 text-zinc-400">
                  <CalendarClock className="w-8 h-8 mb-2 opacity-40" />
                  <p className="text-sm">Nenhuma entrega próxima</p>
                  <p className="text-xs text-zinc-300 mt-0.5">OS ativas sem prazo nos próximos 7 dias</p>
                </div>
              ) : (
                <div className="space-y-1">
                  {listaEntregas.map((order) => {
                    const atrasada = diasAtraso(order, agora) > 0 || (order.predictedDeliveryAt && new Date(order.predictedDeliveryAt).getTime() < agora.getTime())
                    const d = diasAtraso(order, agora)
                    return (
                      <div
                        key={order.id}
                        className="flex items-center gap-3 p-2.5 rounded-xl hover:bg-zinc-50 transition-colors cursor-pointer"
                        onClick={() => setPage('service-orders')}
                      >
                        <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${atrasada ? 'bg-red-50' : 'bg-emerald-50'}`}>
                          <ClipboardList className={`w-4 h-4 ${atrasada ? 'text-red-500' : 'text-emerald-600'}`} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-semibold text-zinc-800 truncate">{order.number} · {order.client.name}</p>
                          <p className="text-xs text-zinc-400 truncate">
                            {order.vehicle.plate} · {order.predictedDeliveryAt ? formatDate(order.predictedDeliveryAt) : ''}
                          </p>
                        </div>
                        {atrasada ? (
                          <Badge variant="secondary" className="bg-red-100 text-red-700 text-[10px] font-bold shrink-0">
                            atrasada{d > 0 ? ` há ${d}d` : ''}
                          </Badge>
                        ) : (
                          <Badge variant="secondary" className="bg-amber-100 text-amber-700 text-[10px] font-bold shrink-0">
                            {order.predictedDeliveryAt && new Date(order.predictedDeliveryAt).toDateString() === agora.toDateString()
                              ? 'entrega hoje'
                              : 'esta semana'}
                          </Badge>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Resumo financeiro */}
          <Card className="border-zinc-200/60 rounded-2xl">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-base font-semibold text-zinc-900">Resumo Financeiro</CardTitle>
                  <CardDescription className="text-xs text-zinc-400">Visão geral do mês atual</CardDescription>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 text-xs"
                  onClick={() => setPage('financial')}
                >
                  Detalhes <ArrowUpRight className="w-3.5 h-3.5" />
                </Button>
              </div>
            </CardHeader>
            <CardContent className="pt-0">
              {loading ? (
                <div className="space-y-2">
                  {Array.from({ length: 4 }).map((_, i) => (
                    <Skeleton key={i} className="h-9 w-full rounded-lg" />
                  ))}
                </div>
              ) : (
                <div className="space-y-1.5">
                  {[
                    { label: 'Recebido', value: financialData?.totalRecebidoMes || 0, icon: PiggyBank, tone: 'emerald' as Tone },
                    { label: 'Pago', value: financialData?.totalPagoMes || 0, icon: DollarSign, tone: 'red' as Tone },
                    { label: 'A receber', value: financialData?.contasReceberPendentes || 0, icon: Wallet, tone: 'sky' as Tone },
                    { label: 'A pagar', value: financialData?.contasPagarPendentes || 0, icon: Clock, tone: 'amber' as Tone },
                  ].map((row) => {
                    const Icon = row.icon
                    const tone = toneClasses[row.tone]
                    return (
                      <div key={row.label} className="flex items-center gap-3 p-2.5 rounded-xl bg-zinc-50/70">
                        <div className={`w-8 h-8 rounded-lg ${tone.bg} flex items-center justify-center shrink-0`}>
                          <Icon className={`w-4 h-4 ${tone.text}`} />
                        </div>
                        <span className="text-sm text-zinc-600 flex-1">{row.label}</span>
                        <span className="text-sm font-bold text-zinc-900">{formatCurrency(row.value)}</span>
                      </div>
                    )
                  })}
                  <div className={`flex items-center justify-between p-3 rounded-xl mt-2 ${(financialData?.saldoMes || 0) >= 0 ? 'bg-emerald-600' : 'bg-rose-600'} text-white`}>
                    <span className="text-sm font-semibold">Saldo do mês</span>
                    <span className="text-base font-extrabold">{formatCurrency(financialData?.saldoMes || 0)}</span>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Vendedores PDV */}
          {sellerSales.length > 0 ? (
            <Card className="border-zinc-200/60 rounded-2xl">
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between">
                  <div>
                    <CardTitle className="text-base font-semibold text-zinc-900">Vendedores · PDV</CardTitle>
                    <CardDescription className="text-xs text-zinc-400">Últimas 100 vendas por operador</CardDescription>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 text-xs"
                    onClick={() => setPage('pdv')}
                  >
                    PDV <ArrowUpRight className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="pt-0">
                <div className="space-y-2.5">
                  {sellerSales.slice(0, 5).map((seller) => {
                    const max = sellerSales[0]?.totalAmount || 1
                    const pct = Math.min(100, Math.round((seller.totalAmount / max) * 100))
                    return (
                      <div key={seller.sellerId} className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center text-xs font-extrabold shrink-0">
                          {iniciais(seller.sellerName)}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-sm font-semibold text-zinc-800 truncate">{seller.sellerName}</p>
                            <p className="text-sm font-bold text-zinc-900 shrink-0">{formatCurrency(seller.totalAmount)}</p>
                          </div>
                          <div className="flex items-center gap-2 mt-1">
                            <div className="flex-1 h-1.5 rounded-full bg-zinc-100 overflow-hidden">
                              <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${pct}%` }} />
                            </div>
                            <span className="text-[10px] text-zinc-400 shrink-0">{seller.totalSales} venda{seller.totalSales !== 1 ? 's' : ''}</span>
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </CardContent>
            </Card>
          ) : (
            <Card className="border-zinc-200/60 rounded-2xl">
              <CardHeader className="pb-3">
                <CardTitle className="text-base font-semibold text-zinc-900">Atalhos</CardTitle>
                <CardDescription className="text-xs text-zinc-400">Acesse rapidamente os módulos</CardDescription>
              </CardHeader>
              <CardContent className="pt-0">
                <div className="grid grid-cols-2 gap-2">
                  {([
                    { label: 'Clientes', icon: Users, page: 'clients' },
                    { label: 'Estoque', icon: Package, page: 'inventory' },
                    { label: 'Financeiro', icon: Wallet, page: 'financial' },
                    { label: 'PDV', icon: Store, page: 'pdv' },
                  ] as const).map((a) => {
                    const Icon = a.icon
                    return (
                      <button
                        key={a.page}
                        type="button"
                        onClick={() => setPage(a.page)}
                        className="flex flex-col items-center gap-1.5 p-3.5 rounded-xl border border-zinc-100 hover:border-emerald-200 hover:bg-emerald-50/50 transition-colors"
                      >
                        <Icon className="w-5 h-5 text-emerald-600" />
                        <span className="text-xs font-semibold text-zinc-700">{a.label}</span>
                      </button>
                    )
                  })}
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  )
}
