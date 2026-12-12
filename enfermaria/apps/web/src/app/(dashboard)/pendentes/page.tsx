'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { moduloDaRotaWeb } from '@org/shared';
import api from '@/lib/api';
import { useModulosDesligados } from '@/lib/hooks/use-modulos';
import { Button, EmptyState } from '@/components/ui';

type Prioridade = 'urgente' | 'alta' | 'media' | 'baixa';
interface Pendente {
  id: string; tipo: string; titulo: string | null; detalhe: string | null; quantidade?: number;
  prioridade: Prioridade; prazo: string | null; atrasado: boolean; href: string;
}
interface Resposta { itens: Pendente[]; indisponiveis: string[]; haMais: string[] }

const COR: Record<Prioridade, string> = {
  urgente: 'bg-red-100 text-red-700', alta: 'bg-orange-100 text-orange-700', media: 'bg-amber-100 text-amber-700', baixa: 'bg-slate-100 text-slate-600',
};

/** Tudo o que está à espera desta pessoa, num só ecrã. Cada linha abre o sítio onde se resolve. */
export default function PendentesPage() {
  const t = useTranslations('pending');
  const desligados = useModulosDesligados();
  const [filtro, setFiltro] = useState<string | null>(null);
  const { data, isPending, isError, refetch, isFetching } = useQuery({
    queryKey: ['meus-pendentes'],
    queryFn: () => api.get<Resposta>('/pendentes/meus').then((r) => r.data),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });

  const ligado = (i: Pendente) => {
    const m = moduloDaRotaWeb(i.href.split(/[?#]/)[0]);
    return !m || !desligados.has(m.id);
  };
  const itens = (data?.itens ?? []).filter(ligado);
  const porTipo = new Map<string, number>();
  for (const i of itens) porTipo.set(i.tipo, (porTipo.get(i.tipo) ?? 0) + 1);
  // Se o tipo escolhido ficou sem pendentes, volta a mostrar todos.
  const ativo = filtro && porTipo.has(filtro) ? filtro : null;
  const visiveis = ativo ? itens.filter((i) => i.tipo === ativo) : itens;
  const primeiro = visiveis.filter((i) => i.atrasado || i.prioridade === 'urgente');
  const depois = visiveis.filter((i) => !i.atrasado && i.prioridade !== 'urgente');
  const indisponiveis = data?.indisponiveis ?? [];
  const haMais = data?.haMais ?? [];
  const tudoFeito = !!data && !isError && itens.length === 0 && indisponiveis.length === 0;
  const nomes = (tipos: string[]) => tipos.map((x) => t(`type.${x}`)).join(', ');

  return (
    <div style={{ padding: '32px 24px', maxWidth: '1000px', margin: '0 auto' }}>
      <div className="flex flex-wrap items-center justify-between gap-3" style={{ marginBottom: '20px' }}>
        <div>
          <h1 className="text-2xl font-bold text-slate-900">{t('title')}</h1>
          <p className="text-sm text-slate-500">{t('subtitle')}</p>
        </div>
        <Button variant="secondary" size="sm" onClick={() => refetch()} disabled={isFetching}>{t('refresh')}</Button>
      </div>

      {isPending && <p role="status" className="text-sm text-slate-500">{t('loading')}</p>}
      {(isError || indisponiveis.length > 0) && (
        <div role="alert" className="rounded-xl bg-red-50 border border-red-200 text-sm text-red-700" style={{ padding: '12px 16px', marginBottom: '16px' }}>
          {isError ? t(data ? 'stale' : 'error') : t('partial', { tipos: nomes(indisponiveis) })}
        </div>
      )}
      {haMais.length > 0 && <p className="text-sm text-slate-500" style={{ marginBottom: '16px' }}>{t('more', { tipos: nomes(haMais) })}</p>}
      {tudoFeito && <EmptyState icon="tasks" title={t('emptyTitle')} description={t('emptyBody')} />}

      {porTipo.size > 1 && (
        <div role="group" aria-label={t('filter')} className="flex flex-wrap gap-2" style={{ marginBottom: '20px' }}>
          {[[null, itens.length] as const, ...porTipo].map(([tipo, n]) => (
            <Button key={tipo ?? 'todos'} size="sm" variant={ativo === tipo ? 'primary' : 'secondary'} aria-pressed={ativo === tipo} onClick={() => setFiltro(tipo)}>
              {tipo ? t(`type.${tipo}`) : t('all')} ({n})
            </Button>
          ))}
        </div>
      )}

      <Seccao titulo={t('first')} itens={primeiro} />
      <Seccao titulo={t('then')} itens={depois} />
    </div>
  );
}

function Seccao({ titulo, itens }: { titulo: string; itens: Pendente[] }) {
  const t = useTranslations('pending');
  if (itens.length === 0) return null;
  return (
    <section aria-label={titulo} style={{ marginBottom: '24px' }}>
      <h2 className="text-sm font-semibold text-slate-700" style={{ marginBottom: '10px' }}>{titulo} ({itens.length})</h2>
      <ul className="flex flex-col gap-2">
        {itens.map((i) => (
          <li key={`${i.tipo}-${i.id}`}>
            <Link href={i.href} className="flex flex-wrap items-center justify-between gap-3 bg-white rounded-xl border border-slate-100 shadow-sm hover:bg-slate-50 transition-colors" style={{ padding: '12px 16px' }}>
              <span className="min-w-0 w-full sm:w-auto sm:flex-1">
                <span className="block text-xs font-medium text-slate-500">{t(`type.${i.tipo}`)}{i.quantidade ? ` (${i.quantidade})` : ''}</span>
                <span className="block text-sm font-semibold text-slate-800 break-words">{i.titulo ?? i.detalhe ?? t(`type.${i.tipo}`)}</span>
                {i.titulo && i.detalhe && <span className="block text-xs text-slate-500 break-words">{i.detalhe}</span>}
              </span>
              <span className="flex flex-wrap items-center gap-2">
                {i.prazo && (
                  <span className="text-xs text-slate-500">
                    {new Date(i.prazo).toLocaleString('pt-PT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                  </span>
                )}
                {i.atrasado && <span className="text-xs font-semibold rounded-full badge-pad py-0.5 bg-red-100 text-red-700">{t('late')}</span>}
                <span className={`text-xs font-semibold rounded-full badge-pad py-0.5 ${COR[i.prioridade]}`}>{t(`priority.${i.prioridade}`)}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
