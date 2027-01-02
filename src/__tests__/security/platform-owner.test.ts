/**
 * Regression tests: tela admin de assinaturas é exclusiva do dono do sistema.
 *
 * A regra `isPlatformOwnerEmail` (fail-closed) governa o acesso à API
 * /api/admin/subscriptions, ao item de menu "Admin Assinaturas" e à rota
 * da tela: sem PLATFORM_OWNER_EMAIL configurado ninguém acessa; clientes
 * (OWNER/ADMIN de outra oficina) nunca acessam — só o e-mail do dono com
 * papel OWNER/ADMIN.
 *
 * Run with: CERT_ENCRYPTION_KEY='test-key' npx vitest run src/__tests__/security/platform-owner.test.ts
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { isPlatformOwnerEmail } from '@/lib/auth';

describe('isPlatformOwnerEmail (acesso exclusivo do dono do sistema)', () => {
  const original = process.env.PLATFORM_OWNER_EMAIL;

  beforeEach(() => {
    delete process.env.PLATFORM_OWNER_EMAIL;
  });

  afterEach(() => {
    if (original === undefined) {
      delete process.env.PLATFORM_OWNER_EMAIL;
    } else {
      process.env.PLATFORM_OWNER_EMAIL = original;
    }
  });

  it('fail-closed: sem PLATFORM_OWNER_EMAIL, ninguém é dono (nem OWNER)', () => {
    expect(isPlatformOwnerEmail('dono@exemplo.com', 'OWNER')).toBe(false);
    expect(isPlatformOwnerEmail('dono@exemplo.com', 'ADMIN')).toBe(false);
  });

  it('com env configurada: e-mail do dono com papel OWNER acessa', () => {
    process.env.PLATFORM_OWNER_EMAIL = 'dono@exemplo.com';
    expect(isPlatformOwnerEmail('dono@exemplo.com', 'OWNER')).toBe(true);
  });

  it('com env configurada: e-mail do dono com papel ADMIN acessa', () => {
    process.env.PLATFORM_OWNER_EMAIL = 'dono@exemplo.com';
    expect(isPlatformOwnerEmail('dono@exemplo.com', 'ADMIN')).toBe(true);
  });

  it('cliente OWNER/ADMIN de outra oficina NÃO acessa (e-mail diferente)', () => {
    process.env.PLATFORM_OWNER_EMAIL = 'dono@exemplo.com';
    expect(isPlatformOwnerEmail('cliente@oficina.com', 'OWNER')).toBe(false);
    expect(isPlatformOwnerEmail('gerente@oficina.com', 'ADMIN')).toBe(false);
  });

  it('e-mail do dono com papel EMPLOYEE não acessa', () => {
    process.env.PLATFORM_OWNER_EMAIL = 'dono@exemplo.com';
    expect(isPlatformOwnerEmail('dono@exemplo.com', 'EMPLOYEE')).toBe(false);
  });

  it('comparação é case-insensitive e tolera espaços na variável', () => {
    process.env.PLATFORM_OWNER_EMAIL = '  Dono@Exemplo.COM ';
    expect(isPlatformOwnerEmail('DONO@exemplo.com', 'OWNER')).toBe(true);
  });
});
