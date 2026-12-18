'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import type { ResultadoIndicadores } from '@org/shared';
import api from '@/lib/api';
import { formatarIndicador } from '@/lib/indicadores';

/** CLI-15: os indicadores de gestão do serviço (30 dias) no dashboard da chefia/supervisão (UX-15). */
const CODIGOS = ['taxa_ocupacao', 'demora_media', 'altas_ate_12h', 'escalada_news2', 'contencoes', 'quedas'];

export function IndicadoresGestaoCard() {
  const t = useTranslations('managementKpis');
  const ti = useTranslations('indicators');
  const { data, isLoading, isError } = useQuery<ResultadoIndicadores>({
    queryKey: ['indicadores', 'gestao-30d'],
    queryFn: () => api.get('/indicadores').then((r) => r.data),
    staleTime: 5 * 60_000,
  });
  if (isLoading) return <div className="rounded-2xl bg-slate-100 animate-pulse" style={{ height: '120px', marginBottom: '32px' }} aria-busy="true" />;
  if (isError || !data) return null; // sem permissão ou sem ligação: o resto do dashboard continua útil
  const lista = CODIGOS.map((c) => data.indicadores.find((i) => i.codigo === c)).filter((i): i is NonNullable<typeof i> => !!i);
  return (
    <section aria-labelledby="titulo-kpis" className="bg-white rounded-2xl border border-slate-100 shadow-sm" style={{ padding: '20px', marginBottom: '32px' }}>
      <div className="flex items-center justify-between gap-3" style={{ marginBottom: '12px' }}>
        <h2 id="titulo-kpis" className="text-base font-bold text-slate-900">{t('title', { inicio: data.inicio, fim: data.fim })}</h2>
        <Link href="/dashboard-qualidade/indicadores" className="text-sm font-semibold text-blue-700 hover:underline">{t('details')}</Link>
      </div>
      <dl className="grid grid-cols-2 sm:grid-cols-3 gap-4">
        {lista.map((i) => (
          <div key={i.codigo} className="rounded-xl border border-slate-100" style={{ padding: '12px 14px' }}>
            <dt className="text-xs text-slate-500">{i.nome}</dt>
            <dd className="text-xl font-bold text-slate-900">{formatarIndicador(i, ti)}</dd>
            <dd className="text-[11px] text-slate-400">{t('fraction', { n: i.numeradorValor, d: i.denominadorValor })}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
