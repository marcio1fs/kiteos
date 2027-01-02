'use client'

import { useState, useEffect, useCallback } from 'react'
import { useAuthStore, apiFetch } from '@/lib/store'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { Crown, CreditCard, Save, Loader2, Shield, CheckCircle, XCircle, AlertTriangle, ExternalLink, Trash2 } from 'lucide-react'

interface PlatformMpStatus {
  configured: boolean
  enabled: boolean
  sandbox: boolean
  publicKey: string | null
  accessTokenLast4: string | null
  webhookSecretConfigured: boolean
  source: 'database' | 'env' | 'none'
}

export function PlatformSettingsModule() {
  const { user } = useAuthStore()
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [validating, setValidating] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null)
  const [status, setStatus] = useState<PlatformMpStatus | null>(null)

  const [enabled, setEnabled] = useState(false)
  const [sandbox, setSandbox] = useState(true)
  const [accessToken, setAccessToken] = useState('')
  const [publicKey, setPublicKey] = useState('')
  const [webhookSecret, setWebhookSecret] = useState('')

  const fetchStatus = useCallback(async () => {
    setLoading(true)
    try {
      const res = await apiFetch('/api/admin/mercadopago/config')
      if (res.success && res.data) {
        setStatus(res.data)
        setEnabled(!!res.data.enabled)
        setSandbox(res.data.sandbox ?? true)
        setPublicKey(res.data.publicKey || '')
      }
    } catch {
      // Silently handle — API retornará 403 para não-donos
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (user?.isPlatformOwner) {
      fetchStatus()
    } else {
      setLoading(false)
    }
  }, [user?.isPlatformOwner, fetchStatus])

  // Apenas o dono do sistema vê esta tela (a API também bloqueia no servidor)
  if (!user?.isPlatformOwner) {
    return (
      <div className="p-6 max-w-4xl mx-auto">
        <Card className="border-zinc-200/60">
          <CardContent className="p-8 text-center space-y-3">
            <Shield className="w-10 h-10 mx-auto text-zinc-300" />
            <p className="font-medium text-zinc-800">Acesso restrito ao dono do sistema</p>
            <p className="text-sm text-zinc-500">
              As configurações da plataforma ficam visíveis apenas para o administrador do KiteOS.
              Para as oficinas clientes, restam apenas as configurações do WhatsApp em Perfil da Oficina.
            </p>
          </CardContent>
        </Card>
      </div>
    )
  }

  const handleValidate = async () => {
    if (!accessToken) {
      setMessage({ type: 'error', text: 'Insira o Access Token para validar' })
      return
    }
    setValidating(true)
    setMessage(null)
    try {
      const mpResponse = await fetch('https://api.mercadopago.com/users/me', {
        headers: { Authorization: `Bearer ${accessToken}` },
      })
      if (mpResponse.ok) {
        const userData = await mpResponse.json()
        setEnabled(true)
        setMessage({ type: 'success', text: `Token válido! Conta: ${userData.nickname || userData.email || userData.id}` })
      } else {
        setMessage({ type: 'error', text: 'Token inválido ou expirado. Verifique o Access Token.' })
      }
    } catch {
      setMessage({ type: 'error', text: 'Erro ao validar token. Verifique sua conexão.' })
    } finally {
      setValidating(false)
    }
  }

  const handleSave = async () => {
    setSaving(true)
    setMessage(null)
    try {
      const payload: Record<string, unknown> = {
        mpEnabled: enabled,
        mpSandbox: sandbox,
      }
      // Only send secrets when the owner typed new values (never returned by the API)
      if (accessToken) payload.mpAccessToken = accessToken
      if (publicKey) payload.mpPublicKey = publicKey
      if (webhookSecret) payload.mpWebhookSecret = webhookSecret

      const res = await apiFetch('/api/admin/mercadopago/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })

      if (res.success) {
        setMessage({ type: 'success', text: res.data?.message || 'Configurações salvas com sucesso!' })
        setAccessToken('')
        setWebhookSecret('')
        await fetchStatus()
      } else {
        setMessage({ type: 'error', text: res.error || 'Erro ao salvar configurações' })
      }
    } catch {
      setMessage({ type: 'error', text: 'Erro de conexão ao salvar' })
    } finally {
      setSaving(false)
      setTimeout(() => setMessage(null), 6000)
    }
  }

  const handleDelete = async () => {
    if (!window.confirm('Remover as credenciais do Mercado Pago da plataforma? As assinaturas deixarão de poder ser pagas até você cadastrar novas credenciais.')) {
      return
    }
    setDeleting(true)
    setMessage(null)
    try {
      const res = await apiFetch('/api/admin/mercadopago/config', { method: 'DELETE' })
      if (res.success) {
        setMessage({ type: 'success', text: res.data?.message || 'Credenciais removidas' })
        setAccessToken('')
        setWebhookSecret('')
        await fetchStatus()
      } else {
        setMessage({ type: 'error', text: res.error || 'Erro ao remover credenciais' })
      }
    } catch {
      setMessage({ type: 'error', text: 'Erro de conexão ao remover' })
    } finally {
      setDeleting(false)
    }
  }

  const sourceLabel =
    status?.source === 'database'
      ? 'Credenciais salvas no banco de dados (esta tela)'
      : status?.source === 'env'
        ? 'Credenciais vindas de variáveis de ambiente no Vercel (fallback) — salve aqui para gerenciar pela tela'
        : 'Nenhuma credencial configurada'

  return (
    <div className="p-6 space-y-6 max-w-4xl mx-auto">
      <div className="flex items-center gap-3">
        <div className="w-11 h-11 rounded-xl bg-zinc-900 flex items-center justify-center">
          <Crown className="w-6 h-6 text-amber-400" />
        </div>
        <div>
          <h2 className="text-xl font-bold text-zinc-900">Admin do Sistema</h2>
          <p className="text-sm text-zinc-500">
            Configurações da plataforma KiteOS — visível apenas para o dono do sistema.
          </p>
        </div>
      </div>

      <Card className="border-zinc-200/60">
        <CardHeader>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-50 flex items-center justify-center">
              <CreditCard className="w-5 h-5 text-blue-600" />
            </div>
            <div className="flex-1">
              <CardTitle className="text-base">Mercado Pago da Plataforma</CardTitle>
              <CardDescription>
                Credenciais usadas para cobrar as assinaturas dos planos KiteOS. Os tokens ficam
                criptografados no banco e nunca são exibidos aqui.
              </CardDescription>
            </div>
            {status?.configured ? (
              <Badge className="bg-emerald-100 text-emerald-700 hover:bg-emerald-100">
                <CheckCircle className="w-3 h-3 mr-1" /> Configurado
              </Badge>
            ) : (
              <Badge className="bg-zinc-100 text-zinc-500 hover:bg-zinc-100">
                <XCircle className="w-3 h-3 mr-1" /> Não configurado
              </Badge>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {loading ? (
            <div className="flex items-center gap-2 text-sm text-zinc-500 p-3">
              <Loader2 className="w-4 h-4 animate-spin" /> Carregando status...
            </div>
          ) : (
            <p className="text-xs text-zinc-500 p-3 rounded-lg bg-zinc-50">
              Status atual: <span className="font-medium text-zinc-700">{sourceLabel}</span>
              {status?.accessTokenLast4 && (
                <> · Token atual termina em <span className="font-mono font-medium text-zinc-700">••••{status.accessTokenLast4}</span></>
              )}
              {status?.webhookSecretConfigured && <> · Webhook secret configurado</>}
            </p>
          )}

          {message && (
            <div className={`p-3 rounded-lg text-sm flex items-center gap-2 ${
              message.type === 'success'
                ? 'bg-emerald-50 border border-emerald-200 text-emerald-700'
                : 'bg-red-50 border border-red-200 text-red-700'
            }`}>
              {message.type === 'success' ? <CheckCircle className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
              {message.text}
            </div>
          )}

          {/* Enable/Disable Toggle */}
          <div className="flex items-center justify-between p-3 rounded-lg bg-zinc-50">
            <div>
              <p className="text-sm font-medium text-zinc-800">Ativar Mercado Pago da Plataforma</p>
              <p className="text-xs text-zinc-500">Habilita a cobrança de assinaturas dos planos</p>
            </div>
            <Switch checked={enabled} onCheckedChange={(checked) => setEnabled(checked)} />
          </div>

          {/* Sandbox Mode Toggle */}
          <div className="flex items-center justify-between p-3 rounded-lg bg-zinc-50">
            <div>
              <p className="text-sm font-medium text-zinc-800">Modo Sandbox (Teste)</p>
              <p className="text-xs text-zinc-500">Use credenciais TEST- para testar sem cobranças reais</p>
            </div>
            <Switch checked={sandbox} onCheckedChange={(checked) => setSandbox(checked)} />
          </div>

          {/* Access Token */}
          <div className="space-y-2">
            <Label className="flex items-center gap-2">
              Access Token
              {accessToken && (
                <Badge variant="outline" className={`text-xs ${accessToken.startsWith('TEST-') ? 'border-yellow-300 text-yellow-700' : accessToken.startsWith('APP_USR-') ? 'border-emerald-300 text-emerald-700' : 'border-zinc-300'}`}>
                  {accessToken.startsWith('TEST-') ? 'Sandbox' : accessToken.startsWith('APP_USR-') ? 'Produção' : 'Custom'}
                </Badge>
              )}
            </Label>
            <Input
              type="password"
              value={accessToken}
              onChange={(e) => setAccessToken(e.target.value)}
              placeholder={status?.accessTokenLast4 ? `••••${status.accessTokenLast4} — digite um novo token para trocar` : 'TEST-xxxx ou APP_USR-xxxx'}
              className="border-zinc-200 font-mono text-sm"
              autoComplete="off"
            />
            <p className="text-xs text-zinc-500">
              Obtenha em: Mercado Pago → Seu Negócio → Configurações → Credenciais
            </p>
          </div>

          {/* Public Key */}
          <div className="space-y-2">
            <Label>Public Key (opcional)</Label>
            <Input
              type="text"
              value={publicKey}
              onChange={(e) => setPublicKey(e.target.value)}
              placeholder="APP_USR-xxxx ou TEST-xxxx"
              className="border-zinc-200 font-mono text-sm"
              autoComplete="off"
            />
          </div>

          {/* Webhook Secret */}
          <div className="space-y-2">
            <Label>Webhook Secret (opcional)</Label>
            <Input
              type="password"
              value={webhookSecret}
              onChange={(e) => setWebhookSecret(e.target.value)}
              placeholder={status?.webhookSecretConfigured ? '•••••• — digite um novo segredo para trocar' : 'Segredo de assinatura do webhook'}
              className="border-zinc-200 font-mono text-sm"
              autoComplete="off"
            />
            <p className="text-xs text-zinc-500">
              URL do webhook de assinaturas: <span className="font-mono">/api/mercadopago/subscription-webhook</span>
            </p>
          </div>

          {/* Actions */}
          <div className="flex flex-col sm:flex-row gap-3 pt-2">
            <Button
              variant="outline"
              onClick={handleValidate}
              disabled={validating || !accessToken}
              className="border-blue-200 text-blue-700 hover:bg-blue-50"
            >
              {validating ? (
                <><Loader2 className="w-4 h-4 animate-spin" /> Validando...</>
              ) : (
                <><Shield className="w-4 h-4" /> Validar Token</>
              )}
            </Button>
            <Button
              onClick={handleSave}
              disabled={saving}
              className="bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              {saving ? (
                <><Loader2 className="w-4 h-4 animate-spin" /> Salvando...</>
              ) : (
                <><Save className="w-4 h-4" /> Salvar Credenciais</>
              )}
            </Button>
            {status?.configured && (
              <Button
                variant="outline"
                onClick={handleDelete}
                disabled={deleting}
                className="border-red-200 text-red-700 hover:bg-red-50"
              >
                {deleting ? (
                  <><Loader2 className="w-4 h-4 animate-spin" /> Removendo...</>
                ) : (
                  <><Trash2 className="w-4 h-4" /> Remover Credenciais</>
                )}
              </Button>
            )}
          </div>

          {/* Help Link */}
          <div className="p-3 rounded-lg bg-blue-50 text-xs text-blue-700 flex items-start gap-2">
            <ExternalLink className="w-4 h-4 mt-0.5 shrink-0" />
            <div>
              <p className="font-semibold mb-1">Como obter as credenciais:</p>
              <ol className="list-decimal list-inside space-y-0.5">
                <li>Acesse <a href="https://www.mercadopago.com.br/settings/account/credentials" target="_blank" rel="noopener noreferrer" className="underline">mercadopago.com.br/settings/account/credentials</a></li>
                <li>Para testes, use as credenciais de Sandbox (começam com TEST-)</li>
                <li>Para produção, use as credenciais de Produção (começam com APP_USR-)</li>
                <li>Configure também o webhook de assinaturas apontando para este sistema</li>
              </ol>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
