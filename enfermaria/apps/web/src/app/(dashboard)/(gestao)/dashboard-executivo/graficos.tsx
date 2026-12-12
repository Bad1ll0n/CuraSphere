'use client';

import {
  AreaChart, Area, BarChart, Bar, XAxis, YAxis, Tooltip,
  ResponsiveContainer, CartesianGrid,
} from 'recharts';
import { formatarDiaMes } from '@/lib/formatar';

/**
 * Gráficos do dashboard executivo. Ficam num módulo à parte, carregado com `next/dynamic` pela página,
 * para o recharts não entrar no primeiro carregamento (orçamento de 400 KB gzip por rota).
 */

function fmtEuros(v: number) {
  return new Intl.NumberFormat('pt-PT', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(v);
}

function fmtK(v: number) {
  if (v >= 1000) return new Intl.NumberFormat('pt-PT', { style: 'currency', currency: 'EUR', notation: 'compact', maximumFractionDigits: 0 }).format(v);
  return fmtEuros(v);
}

function CustomTooltipOcupacao({ active, payload, label }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-white border border-slate-200 rounded-xl shadow-md text-xs" style={{ padding: '10px 14px' }}>
      <p className="font-semibold text-slate-700" style={{ marginBottom: '4px' }}>{label}</p>
      <p className="text-indigo-600">Ocupadas: <strong>{payload[0]?.value}</strong></p>
      <p className="text-slate-500">Taxa: <strong>{payload[0]?.payload?.taxa}%</strong></p>
    </div>
  );
}

function CustomTooltipFaturacao({ active, payload, label }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-white border border-slate-200 rounded-xl shadow-md text-xs" style={{ padding: '10px 14px' }}>
      <p className="font-semibold text-slate-700" style={{ marginBottom: '4px' }}>{label}</p>
      <p className="text-green-600">Total: <strong>{fmtEuros(payload[0]?.value ?? 0)}</strong></p>
    </div>
  );
}

export function GraficoOcupacao({ dados }: { dados: { data: string; ocupadas: number; total: number; taxa: number }[] }) {
  return (
    <ResponsiveContainer width="100%" height={200}>
      <AreaChart data={dados} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
        <defs>
          <linearGradient id="gradOcup" x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor="#6366f1" stopOpacity={0.2} />
            <stop offset="95%" stopColor="#6366f1" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
        <XAxis dataKey="data" tick={{ fontSize: 11, fill: '#94a3b8' }} tickFormatter={formatarDiaMes} />
        <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} />
        <Tooltip content={<CustomTooltipOcupacao />} />
        <Area type="monotone" dataKey="ocupadas" stroke="#6366f1" strokeWidth={2} fill="url(#gradOcup)" dot={false} activeDot={{ r: 4 }} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function GraficoFaturacao({ dados }: { dados: { mes: string; total: number }[] }) {
  return (
    <ResponsiveContainer width="100%" height={200}>
      <BarChart data={dados} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
        <XAxis dataKey="mes" tick={{ fontSize: 11, fill: '#94a3b8' }} />
        <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} tickFormatter={v => fmtK(v)} width={72} />
        <Tooltip content={<CustomTooltipFaturacao />} />
        <Bar dataKey="total" fill="#22c55e" radius={[4, 4, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}
