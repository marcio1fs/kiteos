'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { CheckCircle2, Loader2, Wrench, Car } from 'lucide-react';

interface ApprovalData {
  number: string;
  status: string;
  description: string | null;
  diagnosis: string | null;
  predictedDeliveryAt: string | null;
  totalParts: number;
  totalServices: number;
  totalDiscount: number;
  totalAmount: number;
  approvedAt: string | null;
  approvedBy: string | null;
  officeName: string;
  clientName: string;
  vehicle: { plate: string; brand: string | null; model: string | null; year: number | null; color: string | null } | null;
  items: { type: string; description: string; quantity: number; unitPrice: number; totalPrice: number }[];
}

const fmtBRL = (v: number) =>
  v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const fmtDate = (iso: string | null) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return isNaN(d.getTime()) ? '—' : d.toLocaleDateString('pt-BR');
};

export default function AprovarOSPage() {
  const params = useParams();
  const token = String(params?.token || '');
  const [data, setData] = useState<ApprovalData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [approving, setApproving] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/public/os-approval/${token}`);
        const json = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (res.ok && json.success) {
          setData(json.data);
          if (json.data.approvedAt) setDone(true);
        } else {
          setError(json.error || 'Não foi possível carregar o orçamento.');
        }
      } catch {
        if (!cancelled) setError('Erro de conexão. Tente novamente.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [token]);

  const handleApprove = async () => {
    if (approving || done) return;
    setApproving(true);
    try {
      const res = await fetch(`/api/public/os-approval/${token}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim() || undefined }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.success) {
        setDone(true);
        setData((d) => (d ? { ...d, approvedAt: json.data.approvedAt, approvedBy: name.trim() || d.approvedBy } : d));
      } else {
        setError(json.error || 'Erro ao registrar a aprovação.');
      }
    } catch {
      setError('Erro de conexão ao aprovar. Tente novamente.');
    } finally {
      setApproving(false);
    }
  };

  return (
    <div className="min-h-screen bg-zinc-100 flex items-start sm:items-center justify-center p-4">
      <div className="w-full max-w-lg bg-white rounded-2xl shadow-lg overflow-hidden">
        <div className="bg-zinc-900 text-white px-6 py-5">
          <p className="text-sm text-zinc-400">Orçamento da oficina</p>
          <h1 className="text-xl font-bold">{data?.officeName || 'KiteOS'}</h1>
        </div>

        <div className="px-6 py-5">
          {loading && (
            <div className="flex items-center justify-center gap-2 py-10 text-zinc-500">
              <Loader2 className="w-5 h-5 animate-spin" /> Carregando orçamento...
            </div>
          )}

          {!loading && error && !data && (
            <div className="py-8 text-center">
              <p className="text-red-600 font-medium">{error}</p>
              <p className="text-sm text-zinc-500 mt-2">Confira se o link está correto ou peça um novo à oficina.</p>
            </div>
          )}

          {data && (
            <>
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold text-zinc-900">OS {data.number}</h2>
                <span className="text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200 rounded-full px-2.5 py-1">
                  {data.status === 'PAGA' ? 'Paga' : data.status === 'FINALIZADA' ? 'Finalizada' : data.status === 'CANCELADA' ? 'Cancelada' : data.status === 'EM_EXECUCAO' ? 'Em execução' : 'Aberta'}
                </span>
              </div>

              <p className="text-sm text-zinc-600 mt-1 flex items-center gap-1.5">
                <Car className="w-4 h-4 text-zinc-400" />
                {data.vehicle
                  ? `${[data.vehicle.brand, data.vehicle.model].filter(Boolean).join(' ') || 'Veículo'} · ${data.vehicle.plate}${data.vehicle.year ? ` · ${data.vehicle.year}` : ''}${data.vehicle.color ? ` · ${data.vehicle.color}` : ''}`
                  : 'Veículo não informado'}
              </p>

              {data.description && <p className="text-sm text-zinc-700 mt-3 whitespace-pre-wrap">{data.description}</p>}
              {data.diagnosis && (
                <p className="text-sm text-zinc-600 mt-1 whitespace-pre-wrap">
                  <span className="font-semibold">Diagnóstico:</span> {data.diagnosis}
                </p>
              )}
              {data.predictedDeliveryAt && (
                <p className="text-sm text-zinc-600 mt-1">
                  <span className="font-semibold">Previsão de entrega:</span> {fmtDate(data.predictedDeliveryAt)}
                </p>
              )}

              <div className="mt-4 border-t border-zinc-100 pt-3 space-y-2">
                {data.items.map((item, idx) => (
                  <div key={idx} className="flex items-start justify-between gap-3 text-sm">
                    <span className="text-zinc-700">
                      <span className="text-zinc-400 mr-1">{item.type === 'SERVICO' ? <Wrench className="w-3.5 h-3.5 inline" /> : '🔩'}</span>
                      {item.description}
                      <span className="text-zinc-400"> · {item.quantity}x {fmtBRL(item.unitPrice)}</span>
                    </span>
                    <span className="font-medium text-zinc-900 whitespace-nowrap">{fmtBRL(item.totalPrice)}</span>
                  </div>
                ))}
              </div>

              <div className="mt-4 border-t border-zinc-100 pt-3 space-y-1 text-sm">
                <div className="flex justify-between text-zinc-600"><span>Serviços</span><span>{fmtBRL(data.totalServices)}</span></div>
                <div className="flex justify-between text-zinc-600"><span>Peças</span><span>{fmtBRL(data.totalParts)}</span></div>
                {data.totalDiscount > 0 && (
                  <div className="flex justify-between text-emerald-600"><span>Desconto</span><span>-{fmtBRL(data.totalDiscount)}</span></div>
                )}
                <div className="flex justify-between text-base font-bold text-zinc-900 pt-1">
                  <span>Total</span><span>{fmtBRL(Math.max(0, data.totalAmount - data.totalDiscount))}</span>
                </div>
              </div>

              {done || data.approvedAt ? (
                <div className="mt-5 bg-emerald-50 border border-emerald-200 rounded-xl p-4 text-center">
                  <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
                  <p className="font-bold text-emerald-800 mt-1">Orçamento aprovado!</p>
                  <p className="text-sm text-emerald-700">
                    {data.approvedBy ? `Aprovado por ${data.approvedBy} em ` : 'Aprovado em '}
                    {fmtDate(data.approvedAt)}
                  </p>
                  <p className="text-xs text-emerald-600 mt-1">A oficina foi notificada. Obrigado!</p>
                </div>
              ) : data.status === 'CANCELADA' ? (
                <div className="mt-5 bg-red-50 border border-red-200 rounded-xl p-4 text-center text-sm text-red-700 font-medium">
                  Esta ordem de serviço foi cancelada.
                </div>
              ) : (
                <div className="mt-5 space-y-2">
                  <label className="block text-xs font-semibold text-zinc-600">Seu nome (opcional)</label>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Nome de quem está aprovando"
                    className="w-full border border-zinc-300 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  <button
                    onClick={handleApprove}
                    disabled={approving}
                    className="w-full bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-bold rounded-lg py-3 flex items-center justify-center gap-2"
                  >
                    {approving ? <Loader2 className="w-5 h-5 animate-spin" /> : <CheckCircle2 className="w-5 h-5" />}
                    Aprovar orçamento
                  </button>
                  <p className="text-[11px] text-zinc-400 text-center">Ao aprovar, você autoriza a oficina a executar os serviços acima.</p>
                </div>
              )}

              {error && data && <p className="mt-3 text-sm text-center text-red-600">{error}</p>}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
