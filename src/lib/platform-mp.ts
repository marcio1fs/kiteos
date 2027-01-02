/**
 * Configuração do Mercado Pago da PLATAFORMA (cobrança das assinaturas KiteOS).
 *
 * Prioridade:
 * 1) Banco de dados (PlatformSetting, editável pelo dono do sistema em
 *    Admin do Sistema → Mercado Pago) — tokens criptografados em repouso;
 * 2) Variáveis de ambiente MP_PLATFORM_* (fallback legado);
 * 3) Não configurado.
 */

import { db } from '@/lib/db';
import { decryptToken } from '@/lib/token-encryption';

export interface PlatformMpConfig {
  accessToken: string | null;
  publicKey: string | null;
  webhookSecret: string | null;
  enabled: boolean;
  sandbox: boolean;
  source: 'database' | 'env' | 'none';
}

export async function getPlatformMpConfig(): Promise<PlatformMpConfig> {
  try {
    const row = await db.platformSetting.findUnique({ where: { id: 1 } });
    const token = decryptToken(row?.mpAccessToken);
    if (row && token) {
      return {
        accessToken: token,
        publicKey: row.mpPublicKey ?? null,
        webhookSecret: decryptToken(row.mpWebhookSecret),
        enabled: row.mpEnabled,
        sandbox: row.mpSandbox,
        source: 'database',
      };
    }
  } catch {
    // Tabela ainda não criada (schema pré-migration) ou banco indisponível:
    // cai para as variáveis de ambiente.
  }

  const envToken = process.env.MP_PLATFORM_ACCESS_TOKEN;
  if (envToken && !envToken.includes('xxxxxxxx')) {
    return {
      accessToken: envToken,
      publicKey: process.env.MP_PLATFORM_PUBLIC_KEY || null,
      webhookSecret: process.env.MP_PLATFORM_WEBHOOK_SECRET || null,
      enabled: true,
      sandbox: envToken.startsWith('TEST-'),
      source: 'env',
    };
  }

  return {
    accessToken: null,
    publicKey: null,
    webhookSecret: null,
    enabled: false,
    sandbox: true,
    source: 'none',
  };
}
