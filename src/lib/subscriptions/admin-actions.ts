/**
 * Ações administrativas do dono do sistema sobre assinaturas (Fase admin):
 * estender o período de teste grátis (trial), ativar e desativar planos.
 *
 * Regras puras (sem I/O) — a rota PUT /api/admin/subscriptions aplica o
 * retorno no banco após o gate `requirePlatformOwner`:
 * - ESTENDER_TRIAL: `trialEndDate = max(trialEndDate, agora) + dias` e
 *   volta ao status TRIAL (o check de assinatura só rebaixa para FREE
 *   quando `trialEndDate < agora`, então estender "revive" o trial);
 * - ATIVAR: status ATIVA, limpa trial/fim, abre ciclo de 30 dias;
 * - DESATIVAR: status CANCELADA com `endDate = agora` (a oficina volta
 *   ao plano FREE no próximo check, como já funciona hoje).
 */

export type AdminSubscriptionAction = 'ESTENDER_TRIAL' | 'ATIVAR' | 'DESATIVAR';

export const ACAO_ADMIN_SUBSCRIPTION: AdminSubscriptionAction[] = [
  'ESTENDER_TRIAL',
  'ATIVAR',
  'DESATIVAR',
];

export const DIAS_TRIAL_MIN = 1;
export const DIAS_TRIAL_MAX = 90;
export const DIAS_TRIAL_PADRAO = 7;
export const DIAS_CICLO_ATIVACAO = 30;

const DIA_MS = 24 * 60 * 60 * 1000;

/** Normaliza a quantidade de dias de extensão (1–90, padrão 7). */
export function normalizarDiasTrial(dias?: number | null): number {
  const n = Math.floor(Number(dias) || 0);
  if (!n || isNaN(n)) return DIAS_TRIAL_PADRAO;
  return Math.min(DIAS_TRIAL_MAX, Math.max(DIAS_TRIAL_MIN, n));
}

/** Nova data de fim do trial: a partir do fim atual (se futuro) ou de agora. */
export function calcularFimTrial(
  trialEndDate: Date | null | undefined,
  dias: number | null | undefined,
  agora: Date,
): Date {
  const base = trialEndDate && trialEndDate.getTime() > agora.getTime()
    ? trialEndDate
    : agora;
  return new Date(base.getTime() + normalizarDiasTrial(dias) * DIA_MS);
}

export interface SubscriptionAdminState {
  status: string;
  trialEndDate: Date | null;
  endDate: Date | null;
  currentPeriodStart: Date | null;
  currentPeriodEnd: Date | null;
}

export interface AplicarAcaoAdminInput {
  acao: AdminSubscriptionAction;
  dias?: number | null;
  agora: Date;
}

/** Campos de atualização resultantes da ação (retorna só o que muda). */
export function aplicarAcaoAdmin(
  input: AplicarAcaoAdminInput,
  atual: SubscriptionAdminState,
): Partial<SubscriptionAdminState> {
  switch (input.acao) {
    case 'ESTENDER_TRIAL':
      return {
        status: 'TRIAL',
        trialEndDate: calcularFimTrial(atual.trialEndDate, input.dias, input.agora),
        endDate: null,
      };
    case 'ATIVAR':
      return {
        status: 'ATIVA',
        trialEndDate: null,
        endDate: null,
        currentPeriodStart: input.agora,
        currentPeriodEnd: new Date(input.agora.getTime() + DIAS_CICLO_ATIVACAO * DIA_MS),
      };
    case 'DESATIVAR':
      return {
        status: 'CANCELADA',
        endDate: input.agora,
      };
  }
}
