'use client';

import { useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import api from '@/lib/api';
import { formatarDiaMes } from '@/lib/formatar';
import { Button, Modal } from '@/components/ui';

interface Profissional { id: string; nome: string; role: string }
export interface AtribuicaoTurno { utilizador: Profissional; horarioTurno: { tipo: string; data: string } }
interface TurnoAnterior { id: string; tipo: string; data: string; profissionais: Profissional[] }
interface PaginaHistorico { turnos: TurnoAnterior[]; temMais: boolean }

const CATEGORIAS = ['doctors', 'nursing', 'assistants', 'others'] as const;
type Categoria = (typeof CATEGORIAS)[number];
const CATEGORIA_DO_PAPEL: Record<string, Categoria> = {
  medico: 'doctors', chefe_medicos: 'doctors',
  enfermeiro: 'nursing', chefe_enfermeiros: 'nursing', chefe_turno: 'nursing',
  auxiliar: 'assistants',
};
const COR_TURNO: Record<string, string> = {
  manha: 'bg-amber-50 text-amber-700', tarde: 'bg-orange-50 text-orange-700', noite: 'bg-indigo-50 text-indigo-700',
};

function porCategoria<T>(lista: T[], papel: (item: T) => string): { categoria: Categoria; itens: T[] }[] {
  return CATEGORIAS
    .map((categoria) => ({ categoria, itens: lista.filter((x) => (CATEGORIA_DO_PAPEL[papel(x)] ?? 'others') === categoria) }))
    .filter((g) => g.itens.length > 0);
}

function EtiquetaTurno({ tipo, data }: { tipo: string; data?: string }) {
  const t = useTranslations('patientFile.team');
  return (
    <span className={`text-xs font-medium badge-pad py-0.5 rounded-md shrink-0 whitespace-nowrap ${COR_TURNO[tipo] ?? ''}`}>
      {t(`shift.${tipo}`)}{data && ` · ${formatarDiaMes(data)}`}
    </span>
  );
}

/**
 * Equipa do doente: só quem está no turno em curso (e, na passagem, quem está a sair), por
 * categoria. Os turnos anteriores abrem no histórico.
 */
export function EquipaDoente({ doenteId, atribuicoes }: { doenteId: string; atribuicoes: AtribuicaoTurno[] }) {
  const t = useTranslations('patientFile.team');
  const [aberto, setAberto] = useState(false);
  // A API põe o turno em curso primeiro: quem está nos dois turnos da passagem aparece uma vez, no atual.
  const atuais = [...new Map([...atribuicoes].reverse().map((a) => [a.utilizador.id, a])).values()]
    .sort((a, b) => a.utilizador.nome.localeCompare(b.utilizador.nome, 'pt'));

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-500 uppercase tracking-wide">{t('current')}</span>
        <Button variant="secondary" size="sm" onClick={() => setAberto(true)}>{t('history')}</Button>
      </div>
      {atuais.length === 0 && <span className="text-sm text-slate-500">{t('none')}</span>}
      {porCategoria(atuais, (a) => a.utilizador.role).map(({ categoria, itens }) => (
        <section key={categoria} aria-label={t(categoria)} className="flex flex-col gap-1.5">
          <p className="text-xs font-medium text-slate-500">{t(categoria)}</p>
          {itens.map((a) => (
            <div key={a.utilizador.id} className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium text-slate-800 min-w-0">{a.utilizador.nome}</span>
              <EtiquetaTurno tipo={a.horarioTurno.tipo} />
            </div>
          ))}
        </section>
      ))}
      <Modal isOpen={aberto} onClose={() => setAberto(false)} titulo={t('historyTitle')} maxWidth="560px">
        <HistoricoEquipa doenteId={doenteId} />
      </Modal>
    </div>
  );
}

function HistoricoEquipa({ doenteId }: { doenteId: string }) {
  const t = useTranslations('patientFile.team');
  const { data, isPending, isError, refetch, hasNextPage, fetchNextPage, isFetchingNextPage } = useInfiniteQuery({
    queryKey: ['doente', doenteId, 'equipa-historico'],
    queryFn: ({ pageParam }) =>
      api.get<PaginaHistorico>(`/doentes/${doenteId}/equipa/historico`, { params: { pagina: pageParam } }).then((r) => r.data),
    initialPageParam: 1,
    getNextPageParam: (ultima, paginas) => (ultima.temMais ? paginas.length + 1 : undefined),
    staleTime: 0, // um turno pode ter acabado desde a última vez que se abriu
  });

  if (isPending) return <p role="status" className="text-sm text-slate-500">{t('loading')}</p>;
  if (isError && !data) {
    return (
      <div role="alert" className="flex items-center justify-between gap-2">
        <span className="text-sm text-red-700">{t('error')}</span>
        <Button variant="secondary" size="sm" onClick={() => refetch()}>{t('retry')}</Button>
      </div>
    );
  }
  const turnos = data.pages.flatMap((p) => p.turnos);
  if (turnos.length === 0) return <p className="text-sm text-slate-500">{t('historyEmpty')}</p>;

  return (
    <div className="flex flex-col gap-4 overflow-y-auto" style={{ maxHeight: '60vh' }}>
      {turnos.map((turno) => (
        <section key={turno.id} className="flex flex-col gap-1.5 border-b border-slate-100" style={{ paddingBottom: '12px' }}>
          <div><EtiquetaTurno tipo={turno.tipo} data={turno.data} /></div>
          {porCategoria(turno.profissionais, (p) => p.role).map(({ categoria, itens }) => (
            <p key={categoria} className="text-sm text-slate-800">
              <span className="text-slate-500">{t(categoria)}: </span>{itens.map((p) => p.nome).join(', ')}
            </p>
          ))}
        </section>
      ))}
      {isError && <p role="alert" className="text-sm text-red-700">{t('error')}</p>}
      {hasNextPage && (
        <Button variant="secondary" size="sm" onClick={() => fetchNextPage()} disabled={isFetchingNextPage}>
          {isFetchingNextPage ? t('loading') : t('more')}
        </Button>
      )}
    </div>
  );
}
