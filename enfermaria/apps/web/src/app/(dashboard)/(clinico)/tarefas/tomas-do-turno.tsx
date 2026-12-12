'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useQuery } from '@tanstack/react-query';
import api from '@/lib/api';
import { chavesClinicas } from '@/lib/hooks';
import { Badge } from '@/components/ui';

interface Toma {
  doenteId: string; doenteNome: string; cama: string | null; medicacaoId: string;
  nome: string; dose: string; via: string; hora: string; estado: 'administrada' | 'em_atraso' | 'devida'; altoRisco: boolean;
}

/**
 * A medicação a administrar neste turno, no topo das Tarefas: os enfermeiros guiam-se pelas
 * tarefas e a medicação não aparecia lá. Não são tarefas guardadas — saem das prescrições
 * (GET /medicacao/minhas-tomas) — e administra-se no MAR, com a leitura da pulseira e os
 * 5 certos; quando fica registada, sai daqui sozinha (a chave fica debaixo da do MAR, que é
 * invalidada ao administrar).
 */
export function TomasDoTurno() {
  const t = useTranslations('dueMedication');
  const { data: tomas = [], isError } = useQuery<Toma[]>({
    queryKey: [...chavesClinicas.mar, 'tomas-do-turno'],
    queryFn: () => api.get('/medicacao/minhas-tomas').then((r) => r.data),
    refetchInterval: 60_000,
  });
  if (isError) return null;
  const porFazer = tomas.filter((x) => x.estado !== 'administrada');
  const feitas = tomas.length - porFazer.length;
  const atrasadas = porFazer.filter((x) => x.estado === 'em_atraso').length;
  if (tomas.length === 0) return null;

  return (
    <section aria-labelledby="tomas-turno" className="bg-white border border-slate-100 rounded-2xl shadow-sm" style={{ padding: '18px 20px', marginBottom: '24px' }}>
      <div className="flex flex-wrap items-center gap-2" style={{ marginBottom: porFazer.length ? '12px' : 0 }}>
        <h2 id="tomas-turno" className="text-base font-bold text-slate-900">{t('title')}</h2>
        {atrasadas > 0 && <Badge tone="danger" dot>{t('late', { n: atrasadas })}</Badge>}
        <span className="text-xs text-slate-500">{t('summary', { porFazer: porFazer.length, feitas })}</span>
        <Link href="/mar" className="ml-auto text-sm font-semibold text-blue-700 hover:underline">{t('openMar')}</Link>
      </div>
      {porFazer.length === 0 ? (
        <p className="text-sm text-slate-500">{t('allDone')}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-slate-100">
          {porFazer.map((x) => (
            <li key={x.medicacaoId + x.hora} className="flex flex-wrap items-center gap-3" style={{ padding: '10px 0' }}>
              <span className={`text-sm font-bold tabular-nums ${x.estado === 'em_atraso' ? 'text-red-600' : 'text-slate-700'}`} style={{ minWidth: '48px' }}>
                {new Date(x.hora).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' })}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-slate-900">
                  {x.nome} <span className="font-normal text-slate-600">{x.dose} · {x.via}</span>
                  {x.altoRisco && <span className="text-xs font-bold text-red-600"> · {t('highRisk')}</span>}
                </p>
                <p className="text-xs text-slate-500">{x.doenteNome}{x.cama ? ` · ${t('bed', { cama: x.cama })}` : ''}</p>
              </div>
              {x.estado === 'em_atraso' ? <Badge tone="danger">{t('stateLate')}</Badge> : <Badge tone="warning">{t('stateDue')}</Badge>}
              <Link href={`/mar?doente=${x.doenteId}`} className="text-sm font-semibold text-blue-700 hover:underline">{t('administer')}</Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
