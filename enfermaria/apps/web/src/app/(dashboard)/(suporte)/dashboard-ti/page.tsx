'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/lib/auth-context';
import api from '@/lib/api';
import { Button } from '@/components/ui';
import { AgoraNoTurno } from '@/components/dashboard/agora';

interface Incidente {
  id: string; titulo: string; tipo: string; prioridade: string; estado: string;
  criadoEm: string; criadoPor: { nome: string } | null;
}

interface DashTI {
  utilizadores: { total: number; porRole: { role: string; total: number }[]; sessoesMobile: number };
  auditoria: {
    acoesHoje: number;
    topAcoes: { acao: string; total: number }[];
    recentes: { id: string; acao: string; entidadeTipo: string | null; utilizador: { nome: string; role: string } | null; createdAt: string; ip: string | null }[];
  };
  incidentes: {
    abertos: number; emAnalise: number; criticos: number; resolvidosHoje: number;
    porSubRole: { subRole: string; total: number }[];
    porTipo: { tipo: string; total: number }[];
    recentes: Incidente[];
  };
}

type FiltroKey = 'abertos' | 'emAnalise' | 'criticos' | 'resolvidos' | null;
interface Filtro { key: FiltroKey; label: string; tipo: 'estado' | 'prioridade'; valor: string }

const FILTROS: Record<Exclude<FiltroKey, null>, Filtro> = {
  abertos:    { key: 'abertos',    label: 'Abertos',       tipo: 'estado',     valor: 'aberto' },
  emAnalise:  { key: 'emAnalise',  label: 'Em Análise',    tipo: 'estado',     valor: 'em_analise' },
  criticos:   { key: 'criticos',   label: 'Críticos',      tipo: 'prioridade', valor: 'critica' },
  resolvidos: { key: 'resolvidos', label: 'Resolvidos',    tipo: 'estado',     valor: 'resolvido' },
};

const ROLE_LABELS: Record<string, string> = {
  medico:        'Médico',
  enfermeiro:    'Enfermeiro',
  auxiliar:      'Auxiliar',
  tecnico_saude: 'Técnico de Saúde',
  farmaceutico:  'Farmacêutico',
  administrativo:'Administrativo',
  operacional:   'Operacional',
  ti:            'TI',
  qualidade:     'Qualidade',
  direcao:       'Direção',
};

const TIPO_LABEL: Record<string, string> = {
  infraestrutura: 'Infraestrutura', rede: 'Rede', his_erp: 'HIS/ERP',
  base_dados: 'Base de Dados', seguranca: 'Segurança', dados_clinicos: 'Dados Clínicos', outro: 'Outro',
};

const SUBROLE_LABEL: Record<string, string> = {
  sysadmin: 'Sysadmin', his_erp: 'HIS/ERP', database_admin: 'DBA',
  security_officer: 'Segurança', dados_clinicos: 'Dados Clínicos',
};

const PRIORIDADE_COR: Record<string, string> = {
  critica: 'bg-red-100 text-red-700', alta: 'bg-orange-100 text-orange-700',
  media: 'bg-yellow-100 text-yellow-700', baixa: 'bg-green-100 text-green-700',
};
const ESTADO_COR: Record<string, string> = {
  aberto: 'bg-red-100 text-red-700', em_analise: 'bg-amber-100 text-amber-700',
  resolvido: 'bg-green-100 text-green-700', fechado: 'bg-slate-100 text-slate-500',
};
const PRIORIDADE_LABEL: Record<string, string> = {
  critica: 'Crítica', alta: 'Alta', media: 'Média', baixa: 'Baixa',
};
const ESTADO_LABEL: Record<string, string> = {
  aberto: 'Aberto', em_analise: 'Em Análise', resolvido: 'Resolvido', fechado: 'Fechado',
};

const ACAO_COR: Record<string, string> = {
  POST: 'bg-green-50 text-green-700', PATCH: 'bg-amber-50 text-amber-700',
  DELETE: 'bg-red-50 text-red-700', GET: 'bg-blue-50 text-blue-600', login: 'bg-purple-50 text-purple-700',
};
function acaoCor(acao: string) {
  for (const [key, val] of Object.entries(ACAO_COR)) {
    if (acao.toUpperCase().startsWith(key)) return val;
  }
  return 'bg-slate-100 text-slate-600';
}

function Badge({ value, map }: { value: string; map: Record<string, string> }) {
  return (
    <span className={`inline-block text-xs font-semibold badge-pad py-0.5 rounded-full ${map[value] ?? 'bg-slate-100 text-slate-500'}`}>
      {value}
    </span>
  );
}

interface IncidenteCardProps {
  label: string; value: number; cor: string; bordaCor: string; ativo: boolean; onClick: () => void;
}
function IncidenteCard({ label, value, cor, bordaCor, ativo, onClick }: IncidenteCardProps) {
  return (
    <button
      onClick={onClick}
      className={`text-left bg-white rounded-2xl border shadow-sm transition-all hover:shadow-md ${ativo ? `ring-2 ${bordaCor}` : 'border-slate-100 hover:border-slate-200'}`}
      style={{ padding: '20px 24px', width: '100%' }}
    >
      <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide" style={{ marginBottom: '8px' }}>{label}</p>
      <p className={`text-4xl font-bold ${cor}`}>{value}</p>
      <p className="text-xs text-slate-500 flex items-center gap-1" style={{ marginTop: '8px' }}>
        <span>Ver listagem</span>
        <span>›</span>
      </p>
    </button>
  );
}

function TabelaIncidentes({ incidentes, titulo }: { incidentes: Incidente[]; titulo: string }) {
  if (incidentes.length === 0) {
    return (
      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm flex items-center justify-center" style={{ padding: '48px' }}>
        <div className="text-center">
          <p className="text-slate-500 text-sm font-medium">Nenhum incidente</p>
          <p className="text-slate-300 text-xs" style={{ marginTop: '4px' }}>Não existem incidentes com este filtro</p>
        </div>
      </div>
    );
  }
  return (
    <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
      <div className="border-b border-slate-100" style={{ padding: '16px 24px' }}>
        <p className="text-sm font-semibold text-slate-700">{titulo} <span className="text-slate-500 font-normal">({incidentes.length})</span></p>
      </div>
      <table className="w-full">
        <thead>
          <tr className="border-b border-slate-50">
            <th className="text-left text-xs font-semibold text-slate-500 uppercase tracking-wide" style={{ padding: '12px 16px 12px 40px' }}>Incidente</th>
            <th className="text-left text-xs font-semibold text-slate-500 uppercase tracking-wide px-4 py-3">Tipo</th>
            <th className="text-left text-xs font-semibold text-slate-500 uppercase tracking-wide px-4 py-3">Prioridade</th>
            <th className="text-left text-xs font-semibold text-slate-500 uppercase tracking-wide px-4 py-3">Estado</th>
            <th className="text-left text-xs font-semibold text-slate-500 uppercase tracking-wide px-4 py-3">Criado por</th>
            <th className="text-left text-xs font-semibold text-slate-500 uppercase tracking-wide px-4 py-3">Data</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-50">
          {incidentes.map(inc => (
            <tr key={inc.id} className="hover:bg-slate-50 transition-colors">
              <td style={{ padding: '12px 16px 12px 40px' }}>
                <p className="text-sm font-medium text-slate-900">{inc.titulo}</p>
              </td>
              <td className="px-4 py-3">
                <span className="text-xs text-slate-600">{TIPO_LABEL[inc.tipo] ?? inc.tipo}</span>
              </td>
              <td className="px-4 py-3">
                <Badge value={PRIORIDADE_LABEL[inc.prioridade] ?? inc.prioridade} map={PRIORIDADE_COR} />
              </td>
              <td className="px-4 py-3">
                <Badge value={ESTADO_LABEL[inc.estado] ?? inc.estado} map={ESTADO_COR} />
              </td>
              <td className="px-4 py-3">
                <span className="text-xs text-slate-600">{inc.criadoPor?.nome ?? '—'}</span>
              </td>
              <td className="px-4 py-3">
                <span className="text-xs text-slate-500">
                  {new Date(inc.criadoEm).toLocaleDateString('pt-PT', { day: '2-digit', month: '2-digit', year: '2-digit' })}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PainelSubRole({ subRole, dados }: { subRole: string | undefined; dados: DashTI }) {
  if (!subRole || subRole === 'it_admin' || subRole === 'cio') return null;

  const acoesAltoRisco = dados.auditoria.recentes.filter(a =>
    a.acao.toUpperCase().startsWith('DELETE') || a.acao.toUpperCase().startsWith('PATCH')
  );
  const incSeg = dados.incidentes.porTipo.find(t => t.tipo === 'seguranca')?.total ?? 0;
  const incDb  = dados.incidentes.porTipo.find(t => t.tipo === 'base_dados')?.total ?? 0;
  const incErp = dados.incidentes.porTipo.find(t => t.tipo === 'his_erp')?.total ?? 0;
  const incDados = dados.incidentes.porTipo.find(t => t.tipo === 'dados_clinicos')?.total ?? 0;

  const paineis: Record<string, React.ReactNode> = {
    security_officer: (
      <div className="bg-red-50 border border-red-200 rounded-2xl" style={{ padding: '20px 24px', marginBottom: '24px' }}>
        <p className="text-xs font-bold text-red-600 uppercase tracking-widest" style={{ marginBottom: '14px' }}>Painel Cibersegurança</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4" style={{ marginBottom: '14px' }}>
          <div className="bg-white rounded-xl border border-red-100" style={{ padding: '14px 18px' }}>
            <p className="text-xs text-slate-500">Incidentes de Segurança</p>
            <p className="text-2xl font-bold text-red-600">{incSeg}</p>
          </div>
          <div className="bg-white rounded-xl border border-red-100" style={{ padding: '14px 18px' }}>
            <p className="text-xs text-slate-500">Ações de Alto Risco (hoje)</p>
            <p className="text-2xl font-bold text-amber-600">{acoesAltoRisco.length}</p>
          </div>
          <div className="bg-white rounded-xl border border-red-100" style={{ padding: '14px 18px' }}>
            <p className="text-xs text-slate-500">IPs Únicos</p>
            <p className="text-2xl font-bold text-slate-700">{new Set(dados.auditoria.recentes.map(a => a.ip).filter(Boolean)).size}</p>
          </div>
        </div>
        {acoesAltoRisco.length > 0 && (
          <div>
            <p className="text-xs font-semibold text-red-500 uppercase tracking-wide" style={{ marginBottom: '8px' }}>Ações críticas recentes</p>
            <div className="flex flex-col gap-1">
              {acoesAltoRisco.slice(0, 5).map(a => (
                <div key={a.id} className="flex items-center justify-between bg-white rounded-xl border border-red-100" style={{ padding: '8px 14px' }}>
                  <span className="text-xs font-semibold text-red-700">{a.acao}</span>
                  <span className="text-xs text-slate-500">{a.utilizador?.nome ?? 'Sistema'} · {a.ip}</span>
                  <span className="text-xs text-slate-500">{new Date(a.createdAt).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' })}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    ),
    database_admin: (
      <div className="bg-blue-50 border border-blue-200 rounded-2xl" style={{ padding: '20px 24px', marginBottom: '24px' }}>
        <p className="text-xs font-bold text-blue-600 uppercase tracking-widest" style={{ marginBottom: '14px' }}>Painel Base de Dados</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-white rounded-xl border border-blue-100" style={{ padding: '14px 18px' }}>
            <p className="text-xs text-slate-500">Incidentes BD</p>
            <p className="text-2xl font-bold text-blue-600">{incDb}</p>
          </div>
          <div className="bg-white rounded-xl border border-blue-100" style={{ padding: '14px 18px' }}>
            <p className="text-xs text-slate-500">Utilizadores Ativos</p>
            <p className="text-2xl font-bold text-slate-700">{dados.utilizadores.total}</p>
          </div>
          <div className="bg-white rounded-xl border border-blue-100" style={{ padding: '14px 18px' }}>
            <p className="text-xs text-slate-500">Operações Hoje</p>
            <p className="text-2xl font-bold text-slate-700">{dados.auditoria.acoesHoje}</p>
          </div>
        </div>
      </div>
    ),
    his_erp: (
      <div className="bg-purple-50 border border-purple-200 rounded-2xl" style={{ padding: '20px 24px', marginBottom: '24px' }}>
        <p className="text-xs font-bold text-purple-600 uppercase tracking-widest" style={{ marginBottom: '14px' }}>Painel HIS/ERP</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-white rounded-xl border border-purple-100" style={{ padding: '14px 18px' }}>
            <p className="text-xs text-slate-500">Incidentes HIS/ERP</p>
            <p className="text-2xl font-bold text-purple-600">{incErp}</p>
          </div>
          <div className="bg-white rounded-xl border border-purple-100" style={{ padding: '14px 18px' }}>
            <p className="text-xs text-slate-500">Críticos Abertos</p>
            <p className="text-2xl font-bold text-red-600">{dados.incidentes.criticos}</p>
          </div>
          <div className="bg-white rounded-xl border border-purple-100" style={{ padding: '14px 18px' }}>
            <p className="text-xs text-slate-500">Resolvidos Hoje</p>
            <p className="text-2xl font-bold text-green-600">{dados.incidentes.resolvidosHoje}</p>
          </div>
        </div>
      </div>
    ),
    dados_clinicos: (
      <div className="bg-teal-50 border border-teal-200 rounded-2xl" style={{ padding: '20px 24px', marginBottom: '24px' }}>
        <p className="text-xs font-bold text-teal-600 uppercase tracking-widest" style={{ marginBottom: '14px' }}>Painel BI / Dados Clínicos</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-white rounded-xl border border-teal-100" style={{ padding: '14px 18px' }}>
            <p className="text-xs text-slate-500">Incidentes Dados</p>
            <p className="text-2xl font-bold text-teal-600">{incDados}</p>
          </div>
          <div className="bg-white rounded-xl border border-teal-100" style={{ padding: '14px 18px' }}>
            <p className="text-xs text-slate-500">Utilizadores Ativos</p>
            <p className="text-2xl font-bold text-slate-700">{dados.utilizadores.total}</p>
          </div>
          <div className="bg-white rounded-xl border border-teal-100" style={{ padding: '14px 18px' }}>
            <p className="text-xs text-slate-500">Queries Hoje</p>
            <p className="text-2xl font-bold text-slate-700">{dados.auditoria.acoesHoje}</p>
          </div>
        </div>
      </div>
    ),
  };

  return <>{paineis[subRole] ?? null}</>;
}

export default function DashboardTIPage() {
  const { utilizador } = useAuth();
  const [filtroAtivo, setFiltroAtivo] = useState<FiltroKey>(null);
  const [listaFiltrada, setListaFiltrada] = useState<Incidente[]>([]);
  const [loadingFiltro, setLoadingFiltro] = useState(false);

  const { data: dados, isLoading: loading, refetch } = useQuery<DashTI>({
    queryKey: ['dashboard-ti'],
    queryFn: () => api.get('/dashboard/ti').then(r => r.data),
    staleTime: 60_000,
  });

  const abrirFiltro = async (key: FiltroKey) => {
    if (key === null || key === filtroAtivo) { setFiltroAtivo(null); return; }
    setFiltroAtivo(key);
    setLoadingFiltro(true);
    try {
      const { data } = await api.get('/incidentes-ti');
      const todos: Incidente[] = Array.isArray(data) ? data : [];
      const f = FILTROS[key];
      setListaFiltrada(todos.filter(i => f.tipo === 'estado' ? i.estado === f.valor : i.prioridade === f.valor));
    } catch { setListaFiltrada([]); }
    finally { setLoadingFiltro(false); }
  };

  return (
    <div style={{ padding: '40px 48px', maxWidth: '1280px', margin: '0 auto' }}>
      <div className="flex items-start justify-between" style={{ marginBottom: '32px' }}>
        <div>
          <h1 className="text-3xl font-bold text-slate-900">Dashboard TI</h1>
          <p className="text-slate-500 text-sm" style={{ marginTop: '6px' }}>Monitorização de incidentes, sistema e atividade de utilizadores</p>
        </div>
        <Button variant="secondary" className="flex gap-2" onClick={() => refetch()}  style={{ padding: '10px 18px' }}>
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
          </svg>
          Atualizar
        </Button>
      </div>
      {/* O resumo comum a todos os papéis: o turno (se estiver na escala) e os pendentes. */}
      {utilizador && <AgoraNoTurno utilizador={utilizador} />}

      {loading ? (
        <div className="flex items-center justify-center gap-3 text-slate-500" style={{ padding: '80px' }}>
          <svg className="animate-spin w-5 h-5" fill="none" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
          </svg>
          <span className="text-sm">A carregar dados do sistema...</span>
        </div>
      ) : dados && (
        <div className="flex flex-col gap-8">

          {/* ── Painel específico por sub-role ── */}
          <PainelSubRole subRole={utilizador?.subRole ?? undefined} dados={dados} />

          {/* ── Incidentes TI ── */}
          <section>
            <h2 className="text-sm font-semibold text-slate-500 uppercase tracking-wide" style={{ marginBottom: '12px' }}>
              Incidentes TI · clique para filtrar
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4" style={{ marginBottom: filtroAtivo ? '20px' : '0' }}>
              <IncidenteCard
                label="Abertos" value={dados.incidentes.abertos} cor="text-red-600"
                bordaCor="ring-red-400" ativo={filtroAtivo === 'abertos'}
                onClick={() => abrirFiltro('abertos')}
              />
              <IncidenteCard
                label="Em Análise" value={dados.incidentes.emAnalise} cor="text-amber-600"
                bordaCor="ring-amber-400" ativo={filtroAtivo === 'emAnalise'}
                onClick={() => abrirFiltro('emAnalise')}
              />
              <IncidenteCard
                label="Críticos" value={dados.incidentes.criticos} cor="text-red-700"
                bordaCor="ring-red-600" ativo={filtroAtivo === 'criticos'}
                onClick={() => abrirFiltro('criticos')}
              />
              <IncidenteCard
                label="Resolvidos Hoje" value={dados.incidentes.resolvidosHoje} cor="text-green-600"
                bordaCor="ring-green-400" ativo={filtroAtivo === 'resolvidos'}
                onClick={() => abrirFiltro('resolvidos')}
              />
            </div>

            {/* Tabela filtrada */}
            {filtroAtivo && (
              loadingFiltro ? (
                <div className="bg-white rounded-2xl border border-slate-100 shadow-sm flex items-center justify-center" style={{ padding: '40px' }}>
                  <svg className="animate-spin w-5 h-5 text-slate-500" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                  </svg>
                </div>
              ) : (
                <TabelaIncidentes incidentes={listaFiltrada} titulo={`Incidentes — ${FILTROS[filtroAtivo].label}`} />
              )
            )}
          </section>

          {/* ── Distribuição ── */}
          <div className="grid grid-cols-2 gap-6">
            <section>
              <h2 className="text-sm font-semibold text-slate-500 uppercase tracking-wide" style={{ marginBottom: '12px' }}>Por Tipo</h2>
              <div className="bg-white rounded-2xl border border-slate-100 shadow-sm" style={{ padding: '20px 24px' }}>
                {dados.incidentes.porTipo.length === 0 ? (
                  <p className="text-sm text-slate-500 text-center" style={{ padding: '20px 0' }}>Sem dados</p>
                ) : (
                  <div className="flex flex-col gap-3">
                    {dados.incidentes.porTipo.map(t => {
                      const max = Math.max(...dados.incidentes.porTipo.map(x => x.total));
                      return (
                        <div key={t.tipo}>
                          <div className="flex items-center justify-between" style={{ marginBottom: '4px' }}>
                            <span className="text-xs text-slate-600">{TIPO_LABEL[t.tipo] ?? t.tipo}</span>
                            <span className="text-xs font-bold text-slate-800">{t.total}</span>
                          </div>
                          <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                            <div className="h-full bg-red-400 rounded-full transition-all" style={{ width: `${(t.total / max) * 100}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>

            <section>
              <h2 className="text-sm font-semibold text-slate-500 uppercase tracking-wide" style={{ marginBottom: '12px' }}>Por Equipa TI</h2>
              <div className="bg-white rounded-2xl border border-slate-100 shadow-sm" style={{ padding: '20px 24px' }}>
                {dados.incidentes.porSubRole.length === 0 ? (
                  <p className="text-sm text-slate-500 text-center" style={{ padding: '20px 0' }}>Sem dados</p>
                ) : (
                  <div className="flex flex-col gap-2">
                    {dados.incidentes.porSubRole.map(r => (
                      <div key={r.subRole} className="flex items-center justify-between bg-slate-50 rounded-xl" style={{ padding: '10px 14px' }}>
                        <span className="text-sm text-slate-700">{SUBROLE_LABEL[r.subRole] ?? r.subRole ?? 'Geral'}</span>
                        <span className="text-sm font-bold text-slate-900">{r.total}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          </div>

          {/* ── Incidentes recentes ── */}
          {dados.incidentes.recentes.length > 0 && (
            <section>
              <h2 className="text-sm font-semibold text-slate-500 uppercase tracking-wide" style={{ marginBottom: '12px' }}>Incidentes Recentes</h2>
              <TabelaIncidentes incidentes={dados.incidentes.recentes} titulo="Recentes" />
            </section>
          )}

          {/* ── Utilizadores ── */}
          <section>
            <h2 className="text-sm font-semibold text-slate-500 uppercase tracking-wide" style={{ marginBottom: '12px' }}>Utilizadores do Sistema</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4" style={{ marginBottom: '16px' }}>
              {[
                { label: 'Utilizadores Ativos', value: dados.utilizadores.total, cor: 'text-blue-600' },
                { label: 'Sessões Mobile', value: dados.utilizadores.sessoesMobile, cor: 'text-violet-600' },
                { label: 'Ações Hoje', value: dados.auditoria.acoesHoje, cor: 'text-slate-900' },
              ].map(c => (
                <div key={c.label} className="bg-white rounded-2xl border border-slate-100 shadow-sm" style={{ padding: '20px 24px' }}>
                  <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">{c.label}</p>
                  <p className={`text-3xl font-bold ${c.cor}`} style={{ marginTop: '6px' }}>{c.value}</p>
                </div>
              ))}
            </div>
            <div className="bg-white rounded-2xl border border-slate-100 shadow-sm" style={{ padding: '20px 24px' }}>
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide" style={{ marginBottom: '14px' }}>Distribuição por Função</p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {dados.utilizadores.porRole.sort((a, b) => b.total - a.total).map(r => (
                  <div key={r.role} className="flex items-center justify-between bg-slate-50 rounded-xl" style={{ padding: '10px 14px' }}>
                    <span className="text-sm text-slate-700">{ROLE_LABELS[r.role] ?? r.role}</span>
                    <span className="text-sm font-bold text-slate-900">{r.total}</span>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* ── Audit Log ── */}
          <div className="grid grid-cols-2 gap-6">
            <section>
              <h2 className="text-sm font-semibold text-slate-500 uppercase tracking-wide" style={{ marginBottom: '12px' }}>Top Operações — Última Semana</h2>
              <div className="bg-white rounded-2xl border border-slate-100 shadow-sm" style={{ padding: '20px 24px' }}>
                {dados.auditoria.topAcoes.length === 0 ? (
                  <p className="text-sm text-slate-500 text-center" style={{ padding: '20px 0' }}>Sem dados</p>
                ) : (
                  <div className="flex flex-col gap-2">
                    {dados.auditoria.topAcoes.map(a => {
                      const max = dados.auditoria.topAcoes[0].total;
                      return (
                        <div key={a.acao}>
                          <div className="flex items-center justify-between" style={{ marginBottom: '4px' }}>
                            <span className={`text-xs font-semibold badge-pad py-0.5 rounded-md ${acaoCor(a.acao)}`}>{a.acao}</span>
                            <span className="text-xs font-bold text-slate-700">{a.total}</span>
                          </div>
                          <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                            <div className="h-full bg-blue-400 rounded-full transition-all" style={{ width: `${(a.total / max) * 100}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>

            <section>
              <h2 className="text-sm font-semibold text-slate-500 uppercase tracking-wide" style={{ marginBottom: '12px' }}>Atividade Recente</h2>
              <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden" style={{ maxHeight: '380px', overflowY: 'auto' }}>
                {dados.auditoria.recentes.length === 0 ? (
                  <p className="text-sm text-slate-500 text-center" style={{ padding: '40px' }}>Sem atividade hoje</p>
                ) : (
                  <div className="divide-y divide-slate-50">
                    {dados.auditoria.recentes.map(a => (
                      <div key={a.id} className="flex items-start gap-3" style={{ padding: '12px 16px' }}>
                        <span className={`text-xs font-semibold badge-pad py-0.5 rounded shrink-0 ${acaoCor(a.acao)}`}>{a.acao.substring(0, 12)}</span>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-medium text-slate-800 truncate">{a.utilizador?.nome ?? 'Sistema'}</p>
                          {a.entidadeTipo && <p className="text-xs text-slate-500">{a.entidadeTipo}</p>}
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-xs text-slate-500">{new Date(a.createdAt).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' })}</p>
                          {a.ip && <p className="text-xs text-slate-300">{a.ip}</p>}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          </div>

        </div>
      )}
    </div>
  );
}
