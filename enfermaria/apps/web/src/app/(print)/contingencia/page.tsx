'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import api from '@/lib/api';
import { Button } from '@/components/ui';

interface Toma { hora: string; estado: 'administrada' | 'em_atraso' | 'devida' }
interface Med {
  id: string; nome: string; dose: string; via: string; frequencia: string; indicacao: string | null;
  altoRisco: boolean; ultimaAdministracao: string | null; tomas: Toma[];
}
interface DoenteFolha {
  id: string; nome: string; numeroProcesso: string; dataNascimento: string | null;
  cama: string | null; quarto: string | null; isolamento: boolean; diagnostico: string | null;
  avaliacaoAlergias: string; alergias: Array<{ alergenio: string; severidade: string; reacao: string | null }>;
  news2: { valor: number; em: string } | null; medicacao: Med[];
}
interface Folha {
  geradaEm: string; validaAte: string; ambito: 'meus-doentes' | 'servico'; servico: string | null;
  geradaPor: string | null; doentes: DoenteFolha[];
}

const dd = (n: number) => String(n).padStart(2, '0');
const hora = (iso: string) => { const d = new Date(iso); return `${dd(d.getHours())}:${dd(d.getMinutes())}`; };
const dia = (iso: string) => { const d = new Date(iso); return `${dd(d.getDate())}/${dd(d.getMonth() + 1)}`; };
const diaHora = (iso: string) => `${dia(iso)} ${hora(iso)}`;
const diaAno = (iso: string) => { const d = new Date(iso); return `${dd(d.getDate())}/${dd(d.getMonth() + 1)}/${d.getFullYear()}`; };
function idade(iso: string): number {
  const n = new Date(iso), h = new Date();
  return h.getFullYear() - n.getFullYear() - (h < new Date(h.getFullYear(), n.getMonth(), n.getDate()) ? 1 : 0);
}

/**
 * Folha de contingência do turno — para imprimir no início de cada turno. Se o sistema cair, é por
 * ela que se identifica o doente, se confirmam as alergias e se administra e regista em papel
 * (docs/CONTINGENCIA-CLINICA.md). Página de impressão: sem o menu da aplicação.
 */
export default function FolhaContingenciaPage() {
  const t = useTranslations('contingencia');
  const [servico, setServico] = useState('');
  // Só as chefias podem escolher um serviço inteiro: a API recusa os outros (403) e o seletor não aparece.
  const { data: servicos } = useQuery<string[]>({
    queryKey: ['contingencia', 'servicos'],
    queryFn: () => api.get('/contingencia/servicos').then((r) => r.data),
    retry: false,
  });
  // Uma folha é uma fotografia: não se actualiza sozinha enquanto está aberta para imprimir.
  const { data: folha, isLoading: aCarregar, isError, error } = useQuery<Folha>({
    queryKey: ['contingencia', 'folha', servico],
    queryFn: () => api.get('/contingencia/folha', { params: servico ? { servico } : {} }).then((r) => r.data),
    refetchOnWindowFocus: false,
    staleTime: Infinity,
  });
  const erro = isError ? ((error as { response?: { data?: { message?: string } } })?.response?.data?.message ?? t('error')) : null;

  return (
    <div className="bg-white text-black min-h-screen" style={{ padding: '24px', maxWidth: '1100px', margin: '0 auto', fontSize: '13px' }}>
      <div className="print:hidden flex items-center gap-3 flex-wrap" style={{ marginBottom: '16px' }}>
        <Link href="/dashboard" className="text-sm text-blue-700 underline">{t('back')}</Link>
        <h1 className="text-xl font-bold flex-1">{t('title')}</h1>
        {servicos && servicos.length > 0 && (
          <label className="text-sm flex items-center gap-2">
            {t('scopeLabel')}
            <select value={servico} onChange={(e) => setServico(e.target.value)} className="border border-slate-300 rounded" style={{ padding: '4px 8px' }}>
              <option value="">{t('mine')}</option>
              {servicos.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
        )}
        <Button variant="primary" type="button" onClick={() => window.print()} disabled={!folha || folha.doentes.length === 0}
          style={{ padding: '8px 16px', minHeight: '40px' }}>
          {t('print')}
        </Button>
      </div>
      <p className="print:hidden text-sm text-slate-600" style={{ marginBottom: '16px' }}>{t('intro')}</p>

      {aCarregar && <p role="status">{t('loading')}</p>}
      {erro && <p role="alert" className="text-red-700 font-semibold">{erro}</p>}

      {folha && !aCarregar && (
        <>
          <header style={{ borderBottom: '2px solid black', paddingBottom: '6px', marginBottom: '12px' }}>
            <div className="flex justify-between gap-4 flex-wrap">
              <strong style={{ fontSize: '16px' }}>
                {t('title')} — {folha.ambito === 'servico' ? t('scopeService', { servico: folha.servico ?? '' }) : t('scopeMine')}
              </strong>
              <span>{t('generated', { quando: diaHora(folha.geradaEm), por: folha.geradaPor ?? '—' })} · {t('validUntil', { quando: diaHora(folha.validaAte) })}</span>
            </div>
            <div style={{ fontSize: '11px', marginTop: '4px' }}>{t('confidential')}</div>
          </header>

          {folha.doentes.length === 0 && <p role="status">{folha.ambito === 'servico' ? t('emptyService') : t('empty')}</p>}

          {folha.doentes.map((d) => (
            <section key={d.id} data-testid="doente-folha" style={{ border: '1px solid black', padding: '8px 10px', marginBottom: '10px', breakInside: 'avoid' }}>
              <div className="flex justify-between gap-3 flex-wrap" style={{ marginBottom: '4px' }}>
                <div>
                  <strong style={{ fontSize: '15px' }}>{t('bed')} {d.cama ?? '—'}{d.quarto ? ` (${t('room')} ${d.quarto})` : ''} · {d.nome}</strong>
                  {d.isolamento && <span style={{ marginLeft: '8px', border: '1px solid black', padding: '0 4px', fontWeight: 700 }}>{t('isolation')}</span>}
                </div>
                <span>
                  {t('process')} {d.numeroProcesso}
                  {d.dataNascimento && <> · {t('born')} {diaAno(d.dataNascimento)} ({t('age', { anos: idade(d.dataNascimento) })})</>}
                </span>
              </div>
              {d.diagnostico && <div>{t('diagnosis')}: {d.diagnostico}</div>}

              <div data-testid="alergias-folha" style={{ margin: '4px 0', padding: '4px 6px', fontWeight: 700, border: d.alergias.length || d.avaliacaoAlergias !== 'sem_alergias_conhecidas' ? '2px solid black' : '1px solid black' }}>
                {d.alergias.length > 0
                  ? <>⛔ {t('allergies')}: {d.alergias.map((a) => `${a.alergenio} (${a.severidade}${a.reacao ? ` — ${a.reacao}` : ''})`).join('; ')}</>
                  : d.avaliacaoAlergias === 'sem_alergias_conhecidas' ? t('allergiesNone') : `⚠️ ${t('allergiesNotAssessed')}`}
              </div>

              <div style={{ marginBottom: '4px' }}>
                {d.news2 ? t('news2', { valor: d.news2.valor, quando: diaHora(d.news2.em) }) : t('news2None')}
              </div>

              {d.medicacao.length === 0 ? <div>{t('noMeds')}</div> : (
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr>
                      {[t('med'), t('dose'), t('route'), t('freq'), t('last'), t('doses')].map((h) => (
                        <th key={h} style={{ textAlign: 'left', borderBottom: '1px solid black', padding: '2px 4px' }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {d.medicacao.map((m) => (
                      <tr key={m.id} style={{ verticalAlign: 'top' }}>
                        <td style={{ padding: '3px 4px', fontWeight: m.altoRisco ? 700 : 400 }}>
                          {m.altoRisco && '⚠️ '}{m.nome}{m.altoRisco && ` (${t('highRisk')})`}
                          {m.indicacao && <div style={{ fontSize: '11px' }}>{m.indicacao}</div>}
                        </td>
                        <td style={{ padding: '3px 4px' }}>{m.dose}</td>
                        <td style={{ padding: '3px 4px' }}>{m.via}</td>
                        <td style={{ padding: '3px 4px' }}>{m.frequencia}</td>
                        <td style={{ padding: '3px 4px' }}>{m.ultimaAdministracao ? diaHora(m.ultimaAdministracao) : '—'}</td>
                        <td style={{ padding: '3px 4px' }}>
                          {m.tomas.length === 0 ? t('noDoses') : (
                            <div className="flex flex-wrap" style={{ gap: '4px 10px' }}>
                              {m.tomas.map((x) => (
                                <span key={x.hora} data-estado={x.estado} style={{ whiteSpace: 'nowrap', fontWeight: x.estado === 'em_atraso' ? 700 : 400, textDecoration: x.estado === 'administrada' ? 'line-through' : 'none' }}>
                                  {dia(x.hora) !== dia(folha.geradaEm) ? `${dia(x.hora)} ` : ''}{hora(x.hora)}
                                  {x.estado === 'administrada' ? ` ✓ ${t('doseGiven')}` : (
                                    <>{x.estado === 'em_atraso' && ` ⚠️ ${t('doseLate')}`} ☐ <span style={{ display: 'inline-block', width: '48px', borderBottom: '1px solid black' }} /></>
                                  )}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          ))}
          {folha.doentes.length > 0 && <footer style={{ fontSize: '11px', marginTop: '8px' }}>{t('signature')}</footer>}
        </>
      )}
    </div>
  );
}
