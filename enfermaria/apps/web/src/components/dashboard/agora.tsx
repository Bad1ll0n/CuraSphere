'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { HORAS_TURNO, type TipoTurno } from '@org/shared';
import api from '@/lib/api';
import { CardContainer } from './partilhado';
import { EmptyState } from '@/components/empty-state';

interface Colega { id: string; nome: string; role: string }
interface Turno { tipo: TipoTurno; dia: string; servico: string; inicio: string; fim: string }
interface OMeuTurno { agora: (Turno & { emPassagem: boolean; chefe: Colega | null; equipa: Colega[] }) | null; proximo: Turno | null }
interface LinhaDoente {
  doente: { id: string; nome: string; cama: { numero: string; quarto: string } | null };
  medicacao: { devidas: number; emAtraso: number };
  observacoesEmAtraso: unknown[];
  news2: { valor: number | null; tendencia: 'sobe' | 'desce' | 'igual' | null } | null;
  tarefas: { pendentes: number; urgentes: number };
}
interface Pendente { id: string; tipo: string; titulo: string | null; detalhe: string | null; quantidade?: number; prioridade: string; atrasado: boolean; href: string }
interface Pendentes { itens: Pendente[]; indisponiveis: string[] }

/** Quem trabalha por turnos e tem doentes atribuídos (como no `@Roles` de /resumo/meu-turno). */
const COM_DOENTES = ['enfermeiro', 'auxiliar', 'medico'];
const MAX_LINHAS = 5;
const hora = (iso: string) => new Date(iso).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Lisbon' });
const primeiroNome = (nome: string) => nome.split(' ')[0];

/** O que precisa de atenção num doente, por ordem de gravidade. Vazio = está tudo em dia. */
export function sinaisDeAtencao(l: LinhaDoente) {
  const s: { chave: string; n?: number; grave: boolean }[] = [];
  const news = l.news2?.valor ?? null;
  if (news !== null && (news >= 5 || (news >= 3 && l.news2?.tendencia === 'sobe'))) s.push({ chave: 'news2', n: news, grave: news >= 7 });
  if (l.medicacao.emAtraso > 0) s.push({ chave: 'medLate', n: l.medicacao.emAtraso, grave: true });
  if (l.observacoesEmAtraso.length > 0) s.push({ chave: 'obsLate', n: l.observacoesEmAtraso.length, grave: false });
  if (l.tarefas.urgentes > 0) s.push({ chave: 'urgentTasks', n: l.tarefas.urgentes, grave: true });
  return s;
}

/**
 * O topo do dashboard, igual para todos: o meu turno, os meus doentes que precisam de atenção e o que
 * tenho pendente. O resto do dashboard é o do papel.
 */
export function AgoraNoTurno({ utilizador }: { utilizador: { role: string } }) {
  const t = useTranslations('shiftNow');
  const comDoentes = COM_DOENTES.includes(utilizador.role);
  const turno = useQuery({
    queryKey: ['o-meu-turno'],
    queryFn: () => api.get<OMeuTurno>('/dashboard/o-meu-turno').then((r) => r.data),
    staleTime: 60_000, refetchInterval: 60_000,
  });
  const doentes = useQuery({
    queryKey: ['meu-turno-resumo'],
    queryFn: () => api.get<{ doentes: LinhaDoente[] }>('/resumo/meu-turno').then((r) => r.data.doentes),
    enabled: comDoentes, staleTime: 60_000, refetchInterval: 60_000,
  });
  const pendentes = useQuery({
    queryKey: ['meus-pendentes'],
    queryFn: () => api.get<Pendentes>('/pendentes/meus').then((r) => r.data),
    staleTime: 30_000, refetchInterval: 60_000,
  });
  // Quem não trabalha por escala (TI, receção…) não vê o cartão do turno se não tiver turnos.
  const mostrarTurno = comDoentes || !!turno.data?.agora || !!turno.data?.proximo || turno.isError;

  return (
    <section aria-label={t('title')} className={`grid gap-5 ${mostrarTurno && comDoentes ? 'lg:grid-cols-3' : mostrarTurno || comDoentes ? 'lg:grid-cols-2' : ''}`} style={{ marginBottom: '28px' }}>
      {mostrarTurno && <CartaoTurno estado={turno} />}
      {comDoentes && <CartaoDoentes estado={doentes} />}
      <CartaoPendentes estado={pendentes} />
    </section>
  );
}

type Estado<T> = { data?: T; isPending: boolean; isError: boolean };

function Cabecalho({ titulo, href, ver }: { titulo: string; href?: string; ver?: string }) {
  return (
    <div className="flex items-center justify-between gap-2" style={{ marginBottom: '12px' }}>
      <h2 className="text-sm font-semibold text-slate-900">{titulo}</h2>
      {href && ver && <Link href={href} className="text-xs font-medium text-blue-600 hover:text-blue-800 shrink-0">{ver}</Link>}
    </div>
  );
}

function Carregar({ estado, children }: { estado: Estado<unknown>; children: React.ReactNode }) {
  const t = useTranslations('shiftNow');
  if (estado.isPending) return <p role="status" className="text-sm text-slate-500">{t('loading')}</p>;
  if (estado.isError && !estado.data) return <p role="alert" className="text-sm text-red-700">{t('error')}</p>;
  return <>{children}</>;
}

function CartaoTurno({ estado }: { estado: Estado<OMeuTurno> }) {
  const t = useTranslations('shiftNow');
  const agora = estado.data?.agora, proximo = estado.data?.proximo;
  const nomeTurno = (x: Turno) => t('shiftName', { tipo: x.tipo, inicio: String(HORAS_TURNO[x.tipo].inicio).padStart(2, '0'), fim: String(HORAS_TURNO[x.tipo].fim).padStart(2, '0') });
  const servico = (x: Turno) => x.servico || t('generalRoster');
  return (
    <CardContainer>
      <div style={{ padding: '20px' }}>
        <Cabecalho titulo={t('shiftTitle')} href="/horarios" ver={t('schedule')} />
        <Carregar estado={estado}>
          {agora ? (
            <>
              <p className="text-lg font-semibold text-slate-900">{nomeTurno(agora)}</p>
              <p className="text-sm text-slate-500">{servico(agora)}</p>
              <Progresso inicio={agora.inicio} fim={agora.fim} />
              {agora.emPassagem ? (
                <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg" style={{ padding: '8px 12px', marginTop: '8px' }}>
                  {t('handover')} <Link href="/passagem-turno" className="font-semibold underline">{t('handoverLink')}</Link>
                </p>
              ) : (
                <p className="text-sm text-slate-700" style={{ marginTop: '8px' }}>{t('endsIn', { hora: hora(agora.fim), falta: falta(agora.fim, t) })}</p>
              )}
              <Equipa agora={agora} />
            </>
          ) : (
            <>
              <p className="text-sm font-medium text-slate-900">{t('offDuty')}</p>
              <p className="text-sm text-slate-500" style={{ marginTop: '4px' }}>
                {proximo
                  ? t('next', { turno: nomeTurno(proximo), dia: new Date(proximo.inicio).toLocaleDateString('pt-PT', { weekday: 'long', day: '2-digit', month: '2-digit', timeZone: 'Europe/Lisbon' }), hora: hora(proximo.inicio), servico: servico(proximo) })
                  : t('noNext')}
              </p>
            </>
          )}
        </Carregar>
      </div>
    </CardContainer>
  );
}

function falta(fim: string, t: ReturnType<typeof useTranslations>) {
  const min = Math.max(0, Math.round((new Date(fim).getTime() - Date.now()) / 60_000));
  return t('duration', { h: Math.floor(min / 60), m: min % 60 });
}

function Progresso({ inicio, fim }: { inicio: string; fim: string }) {
  const a = new Date(inicio).getTime(), b = new Date(fim).getTime();
  const p = Math.min(100, Math.max(0, Math.round(((Date.now() - a) / (b - a)) * 100)));
  return (
    <div role="progressbar" aria-valuenow={p} aria-valuemin={0} aria-valuemax={100} aria-label={`${hora(inicio)}–${hora(fim)}`}
      className="w-full rounded-full bg-slate-100 overflow-hidden" style={{ height: '6px', marginTop: '12px' }}>
      <div className="h-full bg-teal-500 rounded-full" style={{ width: `${p}%` }} />
    </div>
  );
}

function Equipa({ agora }: { agora: NonNullable<OMeuTurno['agora']> }) {
  const t = useTranslations('shiftNow');
  const outros = agora.equipa.length - 1;
  return (
    <div className="text-sm text-slate-700" style={{ marginTop: '12px' }}>
      {agora.chefe && <p>{t('lead')} <strong>{agora.chefe.nome}</strong></p>}
      {outros > 0 && (
        <p className="text-slate-500" style={{ marginTop: '2px' }}>
          {t('team', { n: outros })}: {agora.equipa.slice(0, 6).map((u) => primeiroNome(u.nome)).join(', ')}{agora.equipa.length > 6 ? '…' : ''}
        </p>
      )}
    </div>
  );
}

function CartaoDoentes({ estado }: { estado: Estado<LinhaDoente[]> }) {
  const t = useTranslations('shiftNow');
  const tEnf = useTranslations('dashboard');
  const tv = useTranslations('vazios');
  const linhas = estado.data ?? [];
  const atencao = linhas.map((l) => ({ l, s: sinaisDeAtencao(l) })).filter((x) => x.s.length > 0)
    .sort((a, b) => Number(b.s.some((s) => s.grave)) - Number(a.s.some((s) => s.grave)) || b.s.length - a.s.length);
  return (
    <CardContainer>
      <div style={{ padding: '20px' }}>
        <Cabecalho titulo={t('patientsTitle', { n: linhas.length })} href="/meu-turno" ver={t('myShift')} />
        <Carregar estado={estado}>
          {linhas.length === 0 ? (
            // UX-10: o "sem doentes" diz o que fazer a seguir.
            <EmptyState icon="patients" title={tEnf('noPatientsShift')} description={tv('noPatientsBody')}
              acoes={[{ label: tv('openAssignments'), href: '/atribuicoes' }, { label: tv('openPatients'), href: '/doentes' }]} />
          ) : atencao.length === 0 ? (
            <p className="text-sm text-emerald-700">{t('allFine', { n: linhas.length })}</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {atencao.slice(0, MAX_LINHAS).map(({ l, s }) => (
                <li key={l.doente.id}>
                  <Link href={`/doentes/${l.doente.id}`} className="block rounded-lg hover:bg-slate-50" style={{ padding: '6px 8px', margin: '0 -8px' }}>
                    <span className="text-sm font-medium text-slate-800">{l.doente.nome}</span>
                    {l.doente.cama && <span className="text-xs text-slate-500"> · {t('bed', { n: l.doente.cama.numero })}</span>}
                    <span className="flex flex-wrap gap-1" style={{ marginTop: '3px' }}>
                      {s.map((x) => (
                        <span key={x.chave} className={`text-xs rounded-full badge-pad py-0.5 font-medium ${x.grave ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-700'}`}>
                          {t(`signal.${x.chave}`, { n: x.n ?? 0 })}{x.chave === 'news2' && l.news2?.tendencia === 'sobe' ? ' ↑' : ''}
                        </span>
                      ))}
                    </span>
                  </Link>
                </li>
              ))}
              {atencao.length > MAX_LINHAS && <li className="text-xs text-slate-500">{t('morePatients', { n: atencao.length - MAX_LINHAS })}</li>}
            </ul>
          )}
        </Carregar>
      </div>
    </CardContainer>
  );
}

function CartaoPendentes({ estado }: { estado: Estado<Pendentes> }) {
  const t = useTranslations('shiftNow');
  const tp = useTranslations('pending');
  const itens = estado.data?.itens ?? [];
  const atrasados = itens.filter((i) => i.atrasado).length;
  const urgentes = itens.filter((i) => !i.atrasado && i.prioridade === 'urgente').length;
  return (
    <CardContainer>
      <div style={{ padding: '20px' }}>
        <Cabecalho titulo={t('pendingTitle', { n: itens.length })} href="/pendentes" ver={t('seeAll')} />
        <Carregar estado={estado}>
          {(atrasados > 0 || urgentes > 0) && (
            <p className="text-sm text-red-700 font-medium" style={{ marginBottom: '8px' }}>{[atrasados > 0 && t('pendingLate', { n: atrasados }), urgentes > 0 && t('pendingUrgent', { n: urgentes })].filter(Boolean).join(' · ')}</p>
          )}
          {estado.data && estado.data.indisponiveis.length > 0 && (
            <p role="alert" className="text-xs text-red-700" style={{ marginBottom: '8px' }}>{tp('partial', { tipos: estado.data.indisponiveis.map((x) => tp(`type.${x}`)).join(', ') })}</p>
          )}
          {itens.length === 0 ? (
            <p className="text-sm text-emerald-700">{t('nothingPending')}</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {itens.slice(0, MAX_LINHAS).map((i) => (
                <li key={`${i.tipo}-${i.id}`}>
                  <Link href={i.href} className="flex items-start justify-between gap-2 rounded-lg hover:bg-slate-50" style={{ padding: '6px 8px', margin: '0 -8px' }}>
                    <span className="min-w-0">
                      <span className="block text-sm text-slate-800 truncate">{i.titulo ?? i.detalhe ?? tp(`type.${i.tipo}`)}</span>
                      <span className="block text-xs text-slate-500 truncate">{tp(`type.${i.tipo}`)}{i.titulo && i.detalhe ? ` · ${i.detalhe}` : ''}{i.quantidade ? ` · ${i.quantidade}` : ''}</span>
                    </span>
                    {(i.atrasado || i.prioridade === 'urgente') && (
                      <span className="text-xs rounded-full badge-pad py-0.5 font-medium bg-red-100 text-red-700 shrink-0">{i.atrasado ? tp('late') : tp('priority.urgente')}</span>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Carregar>
      </div>
    </CardContainer>
  );
}
