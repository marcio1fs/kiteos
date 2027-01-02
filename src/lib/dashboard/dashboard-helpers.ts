/**
 * Helpers puros da Dashboard: delta vs mês anterior, entregas (OS com prazo),
 * vendas do dia e formatações de saudação/avatar.
 */

import { osAtrasada, diasParada } from '@/lib/os/os-helpers';

const DIA_MS = 24 * 60 * 60 * 1000;

export interface OsResumoPrazo {
  status: string;
  predictedDeliveryAt?: string | Date | null;
  updatedAt?: string | Date | null;
}

/** Variação % entre atual e anterior (null quando não dá para comparar). */
export function deltaPct(atual: number, anterior?: number | null): number | null {
  if (anterior == null || !isFinite(anterior) || anterior === 0) return null;
  return Math.round((((atual || 0) - anterior) / anterior) * 1000) / 10;
}

/** Texto do delta: "+12,5%" / "-3,0%" / "0%" */
export function formatarDelta(d: number): string {
  const sinal = d > 0 ? '+' : '';
  return `${sinal}${d.toFixed(1).replace('.', ',')}%`;
}

export interface ResumoEntregas<T extends OsResumoPrazo> {
  atrasadas: T[];
  hoje: T[];
  proximas: T[]; // amanhã até +7 dias
}

/** OS ativas agrupadas por urgência de entrega, ordenadas por prazo. */
export function resumoEntregas<T extends OsResumoPrazo>(orders: T[], agora: Date = new Date()): ResumoEntregas<T> {
  const porPrazo = (a: T, b: T) =>
    new Date(a.predictedDeliveryAt!).getTime() - new Date(b.predictedDeliveryAt!).getTime();

  const ativas = orders.filter((o) => (o.status === 'ABERTA' || o.status === 'EM_EXECUCAO') && o.predictedDeliveryAt);
  const fimHoje = new Date(agora); fimHoje.setHours(23, 59, 59, 999);
  const fimSemana = new Date(agora.getTime() + 7 * DIA_MS);

  const atrasadas = ativas.filter((o) => osAtrasada(o, agora)).sort(porPrazo);
  const hoje = ativas
    .filter((o) => !osAtrasada(o, agora) && new Date(o.predictedDeliveryAt!).getTime() <= fimHoje.getTime())
    .sort(porPrazo);
  const proximas = ativas
    .filter((o) => {
      const t = new Date(o.predictedDeliveryAt!).getTime();
      return t > fimHoje.getTime() && t <= fimSemana.getTime();
    })
    .sort(porPrazo);

  return { atrasadas, hoje, proximas };
}

/** OS ativas sem movimentação há 3+ dias. */
export function osParadas<T extends OsResumoPrazo>(orders: T[], agora: Date = new Date()): T[] {
  return orders.filter(
    (o) => (o.status === 'ABERTA' || o.status === 'EM_EXECUCAO') && diasParada(o.updatedAt, agora) >= 3,
  );
}

export interface VendaResumo {
  createdAt?: string | Date | null;
  totalAmount?: number | string | null;
  status?: string | null;
}

/** Vendas de hoje (ignora canceladas se o campo existir). */
export function vendasDeHoje(sales: VendaResumo[], agora: Date = new Date()): { count: number; total: number } {
  const inicio = new Date(agora); inicio.setHours(0, 0, 0, 0);
  let count = 0;
  let total = 0;
  for (const s of sales) {
    if (!s.createdAt) continue;
    if (s.status && s.status.toUpperCase() === 'CANCELADA') continue;
    const t = new Date(s.createdAt).getTime();
    if (isNaN(t) || t < inicio.getTime()) continue;
    count += 1;
    total += Number(s.totalAmount || 0);
  }
  return { count, total: Math.round(total * 100) / 100 };
}

/** Iniciais do avatar (máx. 2 letras). */
export function iniciais(nome: string): string {
  const partes = (nome || '').trim().split(/\s+/).filter(Boolean);
  if (partes.length === 0) return '?';
  if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase();
  return (partes[0][0] + partes[partes.length - 1][0]).toUpperCase();
}

/** Saudação por horário do dia. */
export function saudacaoPorHora(agora: Date = new Date()): string {
  const h = agora.getHours();
  if (h < 12) return 'Bom dia';
  if (h < 18) return 'Boa tarde';
  return 'Boa noite';
}

/** "sexta-feira, 2 de janeiro de 2027" (primeira letra maiúscula). */
export function dataExtenso(agora: Date = new Date()): string {
  const s = agora.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export interface AniversarioProximo<T> {
  cliente: T;
  data: Date;
  emDias: number;
}

/** Aniversários dos próximos `dias` dias (inclui virada de ano). */
export function proximosAniversarios<T extends { birthDate?: string | Date | null }>(
  clientes: T[],
  agora: Date = new Date(),
  dias = 14,
): AniversarioProximo<T>[] {
  const hoje = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate());
  const resultado: AniversarioProximo<T>[] = [];

  for (const cliente of clientes) {
    if (!cliente.birthDate) continue;
    const nasc = new Date(cliente.birthDate);
    if (isNaN(nasc.getTime())) continue;
    let data = new Date(hoje.getFullYear(), nasc.getMonth(), nasc.getDate());
    if (data.getTime() < hoje.getTime()) {
      data = new Date(hoje.getFullYear() + 1, nasc.getMonth(), nasc.getDate());
    }
    const emDias = Math.round((data.getTime() - hoje.getTime()) / DIA_MS);
    if (emDias >= 0 && emDias <= dias) resultado.push({ cliente, data, emDias });
  }

  return resultado.sort((a, b) => a.emDias - b.emDias);
}

export interface RevisaoProxima<T> {
  veiculo: T;
  data: Date;
  emDias: number;
  vencida: boolean;
}

/** Revisões vencidas ou nos próximos `dias` dias (ordenado por urgência). */
export function revisoesProximas<T extends { nextReviewAt?: string | Date | null }>(
  veiculos: T[],
  agora: Date = new Date(),
  dias = 14,
): RevisaoProxima<T>[] {
  const hoje = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate());
  const resultado: RevisaoProxima<T>[] = [];

  for (const veiculo of veiculos) {
    if (!veiculo.nextReviewAt) continue;
    const data = new Date(veiculo.nextReviewAt);
    if (isNaN(data.getTime())) continue;
    const emDias = Math.round((new Date(data.getFullYear(), data.getMonth(), data.getDate()).getTime() - hoje.getTime()) / DIA_MS);
    if (emDias <= dias) resultado.push({ veiculo, data, emDias, vencida: emDias < 0 });
  }

  return resultado.sort((a, b) => a.emDias - b.emDias);
}

export interface ProgressoMeta {
  meta: number;
  pct: number; // 0-100
  falta: number;
  atingida: boolean;
}

/** Progresso da meta mensal (null quando não há meta). */
export function progressoMeta(recebido: number, meta?: number | string | null): ProgressoMeta | null {
  const m = Number(meta);
  if (!meta || !isFinite(m) || m <= 0) return null;
  const r = Math.max(0, Number(recebido) || 0);
  return {
    meta: m,
    pct: Math.min(100, Math.round((r / m) * 100)),
    falta: Math.round(Math.max(0, m - r) * 100) / 100,
    atingida: r >= m,
  };
}

/** Tempo relativo curto: "agora há pouco", "há 5min", "há 2h", "ontem", "há 3d" ou dd/mm/aa. */
export function tempoRelativo(iso: string | Date, agora: Date = new Date()): string {
  const t = new Date(iso).getTime();
  if (isNaN(t)) return '';
  const diffMin = Math.floor((agora.getTime() - t) / 60000);
  if (diffMin < 1) return 'agora há pouco';
  if (diffMin < 60) return `há ${diffMin}min`;
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return `há ${diffH}h`;
  const diffD = Math.floor(diffH / 24);
  if (diffD === 1) return 'ontem';
  if (diffD < 7) return `há ${diffD}d`;
  return new Date(t).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' });
}
