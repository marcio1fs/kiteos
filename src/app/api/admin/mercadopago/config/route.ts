import { NextRequest, NextResponse } from 'next/server';
import { logger } from '@/lib/logger';
import { db } from '@/lib/db';
import { requirePlatformOwner } from '@/lib/auth';
import { encryptToken } from '@/lib/token-encryption';
import { getPlatformMpConfig } from '@/lib/platform-mp';

// ============================================================================
// Configuração do Mercado Pago da PLATAFORMA (assinaturas KiteOS).
// Acesso restrito ao DONO DO SISTEMA (requirePlatformOwner — e-mail definido
// na variável PLATFORM_OWNER_EMAIL). Nenhum cliente/escritório vê ou altera
// estas credenciais; para os demais, as configurações mostram apenas WhatsApp.
// ============================================================================

// GET /api/admin/mercadopago/config - Status atual (nunca retorna o token completo)
export async function GET(request: NextRequest) {
  try {
    const auth = await requirePlatformOwner(request);
    if (!auth.payload) {
      return NextResponse.json(
        { success: false, error: auth.error.message },
        { status: auth.error.status }
      );
    }

    const cfg = await getPlatformMpConfig();

    return NextResponse.json({
      success: true,
      data: {
        configured: !!cfg.accessToken,
        enabled: cfg.enabled,
        sandbox: cfg.sandbox,
        publicKey: cfg.publicKey,
        accessTokenConfigured: !!cfg.accessToken,
        accessTokenLast4: cfg.accessToken ? cfg.accessToken.slice(-4) : null,
        webhookSecretConfigured: !!cfg.webhookSecret,
        source: cfg.source, // 'database' | 'env' | 'none'
      },
    });
  } catch (error) {
    logger.error('Error getting platform MP config', { reason: 'REDACTED' });
    return NextResponse.json(
      { success: false, error: 'Erro ao buscar configuração do Mercado Pago' },
      { status: 500 }
    );
  }
}

// PUT /api/admin/mercadopago/config - Salvar credenciais da plataforma
export async function PUT(request: NextRequest) {
  try {
    const body = await request.json();
    const { mpAccessToken, mpPublicKey, mpWebhookSecret, mpSandbox, mpEnabled } = body;

    const auth = await requirePlatformOwner(request);
    if (!auth.payload) {
      return NextResponse.json(
        { success: false, error: auth.error.message },
        { status: auth.error.status }
      );
    }

    // SECURITY FIX: Validate format (must start with APP_USR- or TEST-)
    if (mpAccessToken && !mpAccessToken.startsWith('APP_USR-') && !mpAccessToken.startsWith('TEST-')) {
      return NextResponse.json(
        { success: false, error: 'Formato de access token inválido. Deve começar com APP_USR- ou TEST-.' },
        { status: 400 }
      );
    }

    // Try to validate the new token online (stores anyway, like office config)
    let validated = false;
    if (mpAccessToken) {
      try {
        const testResponse = await fetch('https://api.mercadopago.com/users/me', {
          headers: { Authorization: `Bearer ${mpAccessToken}` },
        });
        validated = testResponse.ok;
      } catch {
        logger.warn('Platform MP validation error (saving anyway)', { reason: 'REDACTED' });
      }
    }

    await db.platformSetting.upsert({
      where: { id: 1 },
      create: {
        id: 1,
        mpEnabled: mpEnabled !== undefined ? mpEnabled : true,
        mpSandbox: mpSandbox !== undefined ? mpSandbox : (mpAccessToken ? mpAccessToken.startsWith('TEST-') : true),
        mpAccessToken: mpAccessToken ? encryptToken(mpAccessToken) : null,
        mpPublicKey: mpPublicKey || null,
        mpWebhookSecret: mpWebhookSecret ? encryptToken(mpWebhookSecret) : null,
      },
      update: {
        ...(mpEnabled !== undefined && { mpEnabled }),
        ...(mpSandbox !== undefined && { mpSandbox }),
        ...(mpAccessToken && { mpAccessToken: encryptToken(mpAccessToken) }),
        ...(mpPublicKey !== undefined && { mpPublicKey: mpPublicKey || null }),
        ...(mpWebhookSecret && { mpWebhookSecret: encryptToken(mpWebhookSecret) }),
      },
    });

    // Audit log (officeId do dono — registro de auditoria exige um escritório)
    await db.auditLog.create({
      data: {
        action: 'UPDATE',
        entity: 'PlatformSetting',
        entityId: '1',
        details: JSON.stringify({ type: 'PLATFORM_MP_CONFIG', validated }),
        userId: auth.payload.userId,
        officeId: auth.payload.officeId,
      },
    });

    return NextResponse.json({
      success: true,
      data: {
        validated,
        configured: true,
        message: validated
          ? 'Mercado Pago da plataforma configurado e validado com sucesso!'
          : 'Credenciais salvas! Não foi possível validar o token online — verifique se o token está correto.',
      },
    });
  } catch (error) {
    logger.error('Error updating platform MP config', { reason: 'REDACTED' });
    return NextResponse.json(
      { success: false, error: 'Erro ao salvar configuração do Mercado Pago' },
      { status: 500 }
    );
  }
}

// DELETE /api/admin/mercadopago/config - Remover credenciais da plataforma
export async function DELETE(request: NextRequest) {
  try {
    const auth = await requirePlatformOwner(request);
    if (!auth.payload) {
      return NextResponse.json(
        { success: false, error: auth.error.message },
        { status: auth.error.status }
      );
    }

    await db.platformSetting.upsert({
      where: { id: 1 },
      create: {
        id: 1,
        mpEnabled: false,
        mpSandbox: true,
        mpAccessToken: null,
        mpPublicKey: null,
        mpWebhookSecret: null,
      },
      update: {
        mpEnabled: false,
        mpSandbox: true,
        mpAccessToken: null,
        mpPublicKey: null,
        mpWebhookSecret: null,
      },
    });

    await db.auditLog.create({
      data: {
        action: 'DELETE',
        entity: 'PlatformSetting',
        entityId: '1',
        details: JSON.stringify({ type: 'PLATFORM_MP_CONFIG_REMOVED' }),
        userId: auth.payload.userId,
        officeId: auth.payload.officeId,
      },
    });

    return NextResponse.json({
      success: true,
      data: { message: 'Credenciais do Mercado Pago da plataforma removidas' },
    });
  } catch (error) {
    logger.error('Error removing platform MP config', { reason: 'REDACTED' });
    return NextResponse.json(
      { success: false, error: 'Erro ao remover configuração do Mercado Pago' },
      { status: 500 }
    );
  }
}
