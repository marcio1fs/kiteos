/**
 * A6 regression tests: WhatsApp API URL validation (SSRF / token exfiltration)
 * and A7 print HTML escaping.
 */
import { describe, it, expect } from 'vitest';
import { validateWaApiUrl, isPrivateOrReservedIp } from '@/lib/wa-api-url';
import { escapeHtml } from '@/lib/print-utils';

describe('A6: validateWaApiUrl', () => {
  it('aceita URL https pública (Z-API) e normaliza para a origem', () => {
    expect(validateWaApiUrl('https://api.z-api.io')).toEqual({
      ok: true,
      url: 'https://api.z-api.io',
    });
    expect(validateWaApiUrl('https://evo.example.com/message/sendText/x').url).toBe(
      'https://evo.example.com'
    );
    expect(validateWaApiUrl('https://evo.example.com/v1/instance').url).toBe(
      'https://evo.example.com/v1'
    );
  });

  it('rejeita http', () => {
    expect(validateWaApiUrl('http://api.z-api.io').ok).toBe(false);
  });

  it('rejeita localhost e domínios internos', () => {
    expect(validateWaApiUrl('https://localhost:8080').ok).toBe(false);
    expect(validateWaApiUrl('https://foo.localhost').ok).toBe(false);
    expect(validateWaApiUrl('https://printer.local').ok).toBe(false);
    expect(validateWaApiUrl('https://metadata.google.internal').ok).toBe(false);
  });

  it('rejeita IPs privados/reservados/metadata', () => {
    for (const url of [
      'https://127.0.0.1',
      'https://10.0.0.5',
      'https://172.16.0.1',
      'https://192.168.1.10',
      'https://169.254.169.254',
      'https://[::1]',
      'https://[fe80::1]',
      'https://[fd00::1]',
      'https://[::ffff:127.0.0.1]',
    ]) {
      expect(validateWaApiUrl(url).ok, url).toBe(false);
    }
  });

  it('rejeita credenciais embutidas e lixo', () => {
    expect(validateWaApiUrl('https://user:pass@api.z-api.io').ok).toBe(false);
    expect(validateWaApiUrl('not a url').ok).toBe(false);
    expect(validateWaApiUrl('').ok).toBe(false);
    expect(validateWaApiUrl(undefined).ok).toBe(false);
  });

  it('isPrivateOrReservedIp classifica endereços públicos como públicos', () => {
    expect(isPrivateOrReservedIp('8.8.8.8')).toBe(false);
    expect(isPrivateOrReservedIp('1.1.1.1')).toBe(false);
    expect(isPrivateOrReservedIp('2606:4700:4700::1111')).toBe(false);
  });
});

describe('A7: escapeHtml (impressão)', () => {
  it('escapa tags, aspas e &', () => {
    expect(escapeHtml('<script>alert(1)</script>')).toBe(
      '&lt;script&gt;alert(1)&lt;/script&gt;'
    );
    expect(escapeHtml('a & "b" \'c\'')).toBe('a &amp; &quot;b&quot; &#39;c&#39;');
    expect(escapeHtml('</title><img src=x onerror=alert(1)>')).not.toContain('<img');
  });

  it('preserva texto legítimo e trata null/undefined/número', () => {
    expect(escapeHtml('João Silva — ABC-1234')).toBe('João Silva — ABC-1234');
    expect(escapeHtml(null)).toBe('');
    expect(escapeHtml(undefined)).toBe('');
    expect(escapeHtml(42)).toBe('42');
  });
});
