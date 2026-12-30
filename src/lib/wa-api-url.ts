/**
 * Validation for user-supplied WhatsApp API base URLs (Z-API / Evolution API).
 *
 * SECURITY FIX (A6): the config route previously accepted any URL (including
 * http:// and private addresses) and the server fetched it with the stored
 * token — SSRF + token exfiltration. Evolution API is commonly self-hosted on
 * arbitrary public domains, so a strict host allowlist would break it; instead
 * we require https, reject credentials in the URL, and reject localhost /
 * private / reserved / metadata addresses, both literally and after DNS
 * resolution.
 */

import { lookup } from 'dns/promises';
import { isIP } from 'net';

export interface WaApiUrlValidation {
  ok: boolean;
  error?: string;
  /** Normalized URL (origin + optional /vN or /api base path). */
  url?: string;
}

function isPrivateOrReservedIPv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true; // malformed — fail closed
  }
  const [a, b] = parts;
  return (
    a === 0 || // 0.0.0.0/8 "this host"
    a === 10 || // private
    a === 127 || // loopback
    (a === 169 && b === 254) || // link-local (incl. cloud metadata 169.254.169.254)
    (a === 172 && b >= 16 && b <= 31) || // private
    (a === 192 && b === 168) || // private
    (a === 192 && b === 0) || // 192.0.0.0/24 + 192.0.2.0/24 documentation/reserved
    (a === 198 && (b === 18 || b === 19)) || // benchmarking
    (a === 198 && b === 51) || // TEST-NET-2
    (a === 203 && b === 0) || // TEST-NET-3
    (a === 100 && b >= 64 && b <= 127) || // CGNAT shared address space
    a >= 224 // multicast + reserved (incl. 255.255.255.255)
  );
}

function isPrivateOrReservedIPv6(ip: string): boolean {
  const lower = ip.toLowerCase().replace(/^\[|\]$/g, '');
  // IPv4-mapped / compatible forms: check the embedded IPv4.
  const mapped = lower.match(/(?:^|:)(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (mapped) return isPrivateOrReservedIPv4(mapped[1]);
  // URL parsing normalizes ::ffff:127.0.0.1 to the hex form ::ffff:7f00:1.
  const mappedHex = lower.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (mappedHex) {
    const hi = parseInt(mappedHex[1], 16);
    const lo = parseInt(mappedHex[2], 16);
    return isPrivateOrReservedIPv4(`${hi >> 8}.${hi & 0xff}.${lo >> 8}.${lo & 0xff}`);
  }
  if (lower === '::' || lower === '::1') return true; // unspecified / loopback
  const firstHextet = parseInt(lower.split(':')[0] || '0', 16);
  if ((firstHextet & 0xfe00) === 0xfc00) return true; // fc00::/7 unique-local
  if ((firstHextet & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((firstHextet & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  if (lower.startsWith('2001:db8')) return true; // documentation
  return false;
}

export function isPrivateOrReservedIp(ip: string): boolean {
  const version = isIP(ip);
  if (version === 4) return isPrivateOrReservedIPv4(ip);
  if (version === 6) return isPrivateOrReservedIPv6(ip);
  return true; // not an IP literal — fail closed when used as one
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'metadata.google.internal',
  'metadata',
]);

/**
 * Pure (no DNS) validation + normalization of a WhatsApp API base URL.
 * Keeps only the origin plus an optional /vN or /api base path, matching the
 * sanitization the config route already applied.
 */
export function validateWaApiUrl(raw: unknown): WaApiUrlValidation {
  if (typeof raw !== 'string' || !raw.trim()) {
    return { ok: false, error: 'URL da API do WhatsApp é obrigatória.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    return { ok: false, error: 'URL da API do WhatsApp inválida.' };
  }

  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'A URL da API do WhatsApp deve usar HTTPS.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'A URL da API do WhatsApp não deve conter usuário/senha.' };
  }

  // URL.hostname keeps the brackets on IPv6 literals ("[::1]").
  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    return { ok: false, error: 'A URL da API do WhatsApp aponta para um endereço interno não permitido.' };
  }
  if (isIP(hostname) && isPrivateOrReservedIp(hostname)) {
    return { ok: false, error: 'A URL da API do WhatsApp aponta para um IP privado/reservado não permitido.' };
  }

  let normalized = parsed.origin;
  const apiBaseMatch = parsed.pathname.match(/^(\/(v\d+|api))(\/|$)/);
  if (apiBaseMatch) normalized += apiBaseMatch[1];

  return { ok: true, url: normalized };
}

/**
 * DNS check: every resolved address must be public. This blocks hostnames
 * that resolve into private space (basic DNS-rebinding defense; the fetch
 * itself still re-resolves, so treat this as defense-in-depth, not a proof).
 * IP literals are already covered by validateWaApiUrl.
 */
export async function assertWaApiUrlResolvesPublic(
  url: string
): Promise<WaApiUrlValidation> {
  const validation = validateWaApiUrl(url);
  if (!validation.ok || !validation.url) return validation;

  const hostname = new URL(validation.url).hostname.replace(/^\[|\]$/g, '');
  if (isIP(hostname)) return validation;

  let addresses: { address: string }[];
  try {
    addresses = await lookup(hostname, { all: true });
  } catch {
    return { ok: false, error: 'Não foi possível resolver o host da URL da API do WhatsApp.' };
  }
  if (addresses.length === 0 || addresses.some(({ address }) => isPrivateOrReservedIp(address))) {
    return { ok: false, error: 'A URL da API do WhatsApp resolve para um endereço interno não permitido.' };
  }
  return validation;
}
