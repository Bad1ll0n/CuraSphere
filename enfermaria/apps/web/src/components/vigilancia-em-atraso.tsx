'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import api from '@/lib/api';
import { Button } from '@/components/ui';

/**
 * PROD-10 — observações em atraso (sinais vitais segundo o NEWS2, Braden/Morse, reavaliação da
 * dor depois de analgesia). Para o enfermeiro: os doentes atribuídos no turno; para chefias: o
 * serviço todo (decidido no servidor).
 *
 * "Está tudo em dia" só aparece quando há doentes e o último pedido correu bem. Antes, sem
 * doentes encontrados dizia o mesmo, e com o pedido a falhar o cartão desaparecia.
 */
interface Observacao { doenteId: string; doente: string; cama: string | null; tipo: string; motivo: string; atrasoMinutos: number }
interface Resposta { ambito: 'meus' | 'servico'; totalDoentes: number; observacoes: Observacao[] }

const MAXIMO = 12;

function formatarAtraso(min: number): string {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  return h < 48 ? `${h} h ${min % 60} min` : `${Math.floor(h / 24)} d`;
}

export function VigilanciaEmAtraso() {
  const t = useTranslations('overdueObservations');
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['vigilancia-em-atraso'],
    queryFn: () => api.get<Resposta>('/vigilancia/em-atraso').then((r) => r.data),
    staleTime: 60_000,
    refetchInterval: 60_000,
  });

  if (isLoading) return null;

  const observacoes = data?.observacoes ?? [];
  const emDia = !isError && !!data && data.totalDoentes > 0 && observacoes.length === 0;

  return (
    <section aria-label={t('title')} className="bg-white rounded-2xl border border-slate-100 shadow-sm" style={{ padding: '20px 24px', marginBottom: '24px' }}>
      <div className="flex items-center justify-between" style={{ marginBottom: '12px' }}>
        <p className="text-sm font-semibold text-slate-700">{t('title')}</p>
        {(emDia || observacoes.length > 0) && (
          <span className={`text-xs font-bold rounded-full badge-pad py-0.5 ${emDia ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
            {observacoes.length}
          </span>
        )}
      </div>

      {isError && (
        <div role="alert" className="flex items-center justify-between gap-3" style={{ marginBottom: observacoes.length ? '12px' : 0 }}>
          <p className="text-sm text-red-700">{t(observacoes.length ? 'stale' : 'error')}</p>
          <Button variant="secondary" size="sm" onClick={() => refetch()}>{t('retry')}</Button>
        </div>
      )}
      {emDia && <p className="text-sm text-slate-500">{t('upToDate')}</p>}
      {!isError && data?.totalDoentes === 0 && (
        <p className="text-sm text-slate-500">{t(data.ambito === 'meus' ? 'noneAssigned' : 'noneAdmitted')}</p>
      )}

      {observacoes.length > 0 && (
        <ul className="flex flex-col gap-2">
          {observacoes.slice(0, MAXIMO).map((o) => (
            <li key={`${o.doenteId}-${o.tipo}`}>
              <Link href={`/doentes/${o.doenteId}`} className="flex items-center gap-3 rounded-lg bg-slate-50 hover:bg-slate-100 transition-colors" style={{ padding: '8px 12px' }}>
                <span className="text-xs font-semibold text-slate-500 w-16 shrink-0">{o.cama ?? '—'}</span>
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-semibold text-slate-800 truncate">{o.doente}</span>
                  <span className="block text-xs text-slate-500 truncate">{t(`type.${o.tipo}`)} · {o.motivo}</span>
                </span>
                <span className="text-xs font-bold text-red-600 shrink-0">+{formatarAtraso(o.atrasoMinutos)}</span>
              </Link>
            </li>
          ))}
          {observacoes.length > MAXIMO && <li className="text-xs text-slate-500">{t('more', { n: observacoes.length - MAXIMO })}</li>}
        </ul>
      )}
    </section>
  );
}
