'use client';

import { motivoPrescricao } from '@/lib/motivo-prescricao';
import { useState } from 'react';
import { useTranslations } from 'next-intl';
import {
  ACESSOS_PERFUSAO, SOLUCOES_PERFUSAO, TIPOS_PERFUSAO, UNIDADES_FARMACO_PERFUSAO, UNIDADES_RITMO_PERFUSAO,
  avaliarPerfusao, calcularRitmoMlH, entradaBiblioteca, unidadeRitmoPorKg,
  type AcessoPerfusao, type TipoPerfusao, type UnidadeFarmacoPerfusao, type UnidadeRitmoPerfusao,
} from '@org/shared';
import { Badge, Button } from '@/components/ui';
import { useToast } from '@/components/toast';
import { pedirTexto } from '@/components/motivo-remocao';
import { EstadoPerfusaoBadges, PerfusaoAcoes } from '@/components/perfusao-acoes';
import { useAcoesPerfusao, usePerfusoes, type CorpoPerfusao, type Perfusao } from '@/lib/hooks/use-perfusoes';
import { lerNumero, numeroPt } from '@/lib/perfusoes';

interface DoenteFicha { id: string; nome: string; numeroProcesso: string; dataNascimento: string; pesoReferenciaKg?: number | null; cama: { numero: string; quarto: string } | null }
interface Props { doente: DoenteFicha; utilizador: { id: string; role: string } | null }

const quando = (d: string) => new Date(d).toLocaleString('pt-PT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const msgErro = (e: unknown) => (e as { response?: { data?: { message?: string | string[] } } })?.response?.data?.message;
const CAMPO = 'rounded-lg border border-slate-200 text-sm bg-white';
const PAD = { padding: '7px 10px' };

/**
 * CLI-06 (revisão da equipa, 14/12) — perfusões e fluidoterapia. O médico prescreve solução,
 * volume, fármaco e ritmo (mL/h ou pela dose) com os limites à vista; o enfermeiro inicia, responde
 * "corre?", aplica o ritmo, muda o saco e termina, e o volume entra sozinho no balanço hídrico.
 */
export function PerfusoesPanel({ doente, utilizador }: Props) {
  const t = useTranslations('infusion');
  const { data: lista = [], isLoading, isError } = usePerfusoes(doente.id);
  const [aPrescrever, setAPrescrever] = useState(false);
  const papel = utilizador?.role ?? '';
  const eMedico = papel === 'medico';
  if (!['medico', 'enfermeiro', 'farmaceutico'].includes(papel)) return null;
  if (isLoading) return <div className="rounded-2xl bg-slate-100 animate-pulse" style={{ height: '64px', marginTop: '20px' }} aria-busy="true" />;
  if (isError) return <p role="alert" className="text-sm text-red-700" style={{ marginTop: '20px' }}>{t('loadError')}</p>;
  const ativas = lista.filter((p) => p.estado !== 'terminada');
  const anteriores = lista.filter((p) => p.estado === 'terminada').slice(0, 5);

  return (
    <section aria-labelledby="titulo-perfusoes" className="bg-white rounded-2xl border border-slate-100 shadow-sm" style={{ padding: '20px', marginTop: '20px' }}>
      <div className="flex items-center gap-3" style={{ marginBottom: '12px' }}>
        <h2 id="titulo-perfusoes" className="text-base font-bold text-slate-900 flex-1">{t('title')}</h2>
        {eMedico && <Button size="sm" variant="secondary" onClick={() => setAPrescrever((v) => !v)} aria-expanded={aPrescrever}>{aPrescrever ? t('closeForm') : t('new')}</Button>}
      </div>
      {aPrescrever && <Prescrever doente={doente} onFeito={() => setAPrescrever(false)} />}
      {ativas.length === 0 && !aPrescrever && <p className="text-sm text-slate-500">{t('none')}</p>}
      <div className="flex flex-col gap-3">
        {ativas.map((p) => <Linha key={p.id} p={p} doente={doente} papel={papel} />)}
      </div>
      {anteriores.length > 0 && (
        <ul className="text-xs text-slate-500 flex flex-col gap-0.5" style={{ marginTop: '12px' }}>
          {anteriores.map((p) => (
            <li key={p.id}>{t('past', { nome: p.medicacao.nome, volume: Math.round(p.totalInfundidoMl) })}{p.medicacao.motivoDescontinuacao ? ` · ${p.medicacao.motivoDescontinuacao}` : ''}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Linha({ p, doente, papel }: { p: Perfusao; doente: DoenteFicha; papel: string }) {
  const t = useTranslations('infusion');
  const toast = useToast();
  const acoes = useAcoesPerfusao(doente.id);
  const [ritmoNovo, setRitmoNovo] = useState<string | null>(null);

  const mudarRitmo = async (justificacaoLimite?: string) => {
    const ritmo = lerNumero(ritmoNovo ?? '');
    if (!ritmo) return;
    try {
      const r = await acoes.ritmoPrescrito.mutateAsync({ id: p.id, ritmo, ...(justificacaoLimite ? { justificacaoLimite } : {}) });
      toast.success(t('ratePrescribedOk', { ritmo: numeroPt(r.ritmoMlH) }));
      r.avisos.forEach((a) => toast.warning(a));
      setRitmoNovo(null);
    } catch (e) {
      const msg = String(msgErro(e) ?? t('error'));
      if (/^LIMITE_PERFUSAO/.test(msg) && !justificacaoLimite) {
        const j = await pedirTexto({ titulo: t('limitTitle'), descricao: motivoPrescricao(msg), rotulo: t('justification'), botao: t('prescribeAnyway'), minimo: 20 });
        if (j) await mudarRitmo(j);
      } else toast.error(motivoPrescricao(msg));
    }
  };

  return (
    <article className="rounded-xl border border-slate-200 flex flex-col gap-2" style={{ padding: '12px 14px' }}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold text-slate-900">{p.medicacao.nome}</span>
        {p.altoRisco && <Badge tone="danger">{t('highRisk')}</Badge>}
        <EstadoPerfusaoBadges p={p} />
        {!p.medicacao.estadoValidacao && <span className="text-xs font-medium text-amber-700">{t('notValidated')}</span>}
        {p.medicacao.estadoValidacao === 'rejeitada' && <Badge tone="danger">{t('rejected')}</Badge>}
      </div>
      <p className="text-xs text-slate-700">
        {p.medicacao.dose}
        {p.concentracao ? ` · ${numeroPt(p.concentracao.valor)} ${p.concentracao.base}/mL` : ''}
        {p.doseAtual != null && p.doseRitmoUnidade !== 'mL/h' ? ` · ${t('doseNow', { dose: numeroPt(Math.round(p.doseAtual * 100) / 100), unidade: p.doseRitmoUnidade })}` : ''}
        {` · ${t(`access.${p.acesso}`)}`}{p.duracaoH ? ` · ${t('forHours', { h: p.duracaoH })}` : ''}
      </p>
      {p.alvoTitulacao && p.ritmoMinMlH != null && p.ritmoMaxMlH != null && (
        <p className="text-xs text-slate-700">{t('titrate', { min: numeroPt(p.ritmoMinMlH), max: numeroPt(p.ritmoMaxMlH), alvo: p.alvoTitulacao })}</p>
      )}
      <p className="text-xs text-slate-500">
        {t('prescribedBy', { nome: p.medicacao.prescritoPor?.nome ?? '—' })}{p.medicacao.indicacao ? ` · ${p.medicacao.indicacao}` : ''} · {t('infused', { volume: Math.round(p.totalInfundidoMl) })}
        {p.justificacaoLimite ? ` · ${t('limitNote', { texto: p.justificacaoLimite })}` : ''}
      </p>
      {papel === 'enfermeiro' && (
        <PerfusaoAcoes p={p} medicacao={{ ...p.medicacao }} doente={{ ...doente, cama: doente.cama ? `${doente.cama.quarto}-${doente.cama.numero}` : null }} />
      )}
      {papel === 'medico' && (ritmoNovo === null ? (
        <div><Button size="sm" variant="secondary" onClick={() => setRitmoNovo('')}>{t('changeRate')}</Button></div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <input value={ritmoNovo} onChange={(e) => setRitmoNovo(e.target.value.replace(/[^0-9.,]/g, ''))} inputMode="decimal" aria-label={t('newRate', { unidade: p.doseRitmoUnidade })}
            placeholder={p.doseRitmoUnidade} className={CAMPO} style={{ ...PAD, width: 130 }} />
          <Button size="sm" disabled={!lerNumero(ritmoNovo) || acoes.ritmoPrescrito.isPending} onClick={() => void mudarRitmo()}>{t('prescribe')}</Button>
          <Button size="sm" variant="ghost" onClick={() => setRitmoNovo(null)}>{t('closeForm')}</Button>
        </div>
      ))}
      {p.eventos.length > 0 && (
        <details className="text-xs text-slate-600">
          <summary className="cursor-pointer font-semibold">{t('history', { n: p.eventos.length })}</summary>
          <ul className="flex flex-col gap-0.5" style={{ marginTop: '4px' }}>
            {p.eventos.map((e) => (
              <li key={e.id}>
                {quando(e.ocorridoEm)} · {t(`event.${e.tipo}`)}{e.ritmoMlH ? ` · ${numeroPt(e.ritmoMlH)} mL/h` : ''}
                {e.volumeMl > 0 ? ` · +${Math.round(e.volumeMl)} mL (${t(`source.${e.origemVolume}`)})` : ''} · {e.registadoPor?.nome ?? '—'}
                {e.segundoVerificador ? ` + ${e.segundoVerificador.nome}` : ''}{e.observacoes ? ` · ${e.observacoes}` : ''}
              </li>
            ))}
          </ul>
        </details>
      )}
    </article>
  );
}

/** Recusa do servidor (409) → o campo onde vai a justificação. */
const OVERRIDES: [RegExp, (j: string) => Partial<CorpoPerfusao>][] = [
  [/^LIMITE_PERFUSAO:/, (j) => ({ justificacaoLimite: j })],
  [/^ALERGIA:/, (j) => ({ forcarApesarDeAlergia: true, justificativaOverride: j })],
  [/^DUPLICACAO:/, (j) => ({ forcarDuplicacao: true, justificativaDuplicacao: j })],
  [/^INTERACAO:/, (j) => ({ forcarInteracao: true, justificativaInteracao: j })],
  [/^FORA_CATALOGO:/, (j) => ({ justificacaoForaCatalogo: j })],
];

function Prescrever({ doente, onFeito }: { doente: DoenteFicha; onFeito: () => void }) {
  const t = useTranslations('infusion');
  const toast = useToast();
  const { prescrever } = useAcoesPerfusao(doente.id);
  const [tipo, setTipo] = useState<TipoPerfusao>('fluidoterapia');
  const [nome, setNome] = useState('');
  const [solucao, setSolucao] = useState<string>(SOLUCOES_PERFUSAO[0]);
  const [volume, setVolume] = useState('1000');
  const [quantidade, setQuantidade] = useState('');
  const [unidade, setUnidade] = useState<UnidadeFarmacoPerfusao>('mg');
  const [potassio, setPotassio] = useState('');
  const [acesso, setAcesso] = useState<AcessoPerfusao>('periferico');
  const [peso, setPeso] = useState(doente.pesoReferenciaKg ? numeroPt(doente.pesoReferenciaKg) : '');
  const [ritmo, setRitmo] = useState('');
  const [ritmoUnidade, setRitmoUnidade] = useState<UnidadeRitmoPerfusao>('mL/h');
  const [titulavel, setTitulavel] = useState(false);
  const [minimo, setMinimo] = useState('');
  const [maximo, setMaximo] = useState('');
  const [alvo, setAlvo] = useState('');
  const [duracao, setDuracao] = useState('');
  const [indicacao, setIndicacao] = useState('');

  const medicamento = tipo === 'medicamento';
  const entrada = medicamento ? entradaBiblioteca(nome) : null;
  const composicao = {
    volumeMl: lerNumero(volume) ?? 0, pesoKg: lerNumero(peso),
    farmacoQuantidade: medicamento ? lerNumero(quantidade) : null, farmacoUnidade: medicamento ? unidade : null,
  };
  const r = calcularRitmoMlH(composicao, lerNumero(ritmo) ?? 0, ritmoUnidade);
  const topo = titulavel && lerNumero(maximo) ? calcularRitmoMlH(composicao, lerNumero(maximo) ?? 0, ritmoUnidade) : r;
  const avaliacao = composicao.volumeMl > 0 && 'mlH' in topo
    ? avaliarPerfusao({ ...composicao, nome, tipo, solucao, acesso, ritmoMlH: topo.mlH, potassioMmol: medicamento ? null : lerNumero(potassio) })
    : null;
  const pronto = 'mlH' in r && composicao.volumeMl >= 10 && !avaliacao?.recusas.length && !prescrever.isPending
    && (!medicamento || (nome.trim().length >= 3 && !!composicao.farmacoQuantidade))
    && (!titulavel || (!!lerNumero(minimo) && !!lerNumero(maximo) && alvo.trim().length >= 2));

  const mudarTipo = (novo: TipoPerfusao) => {
    setTipo(novo);
    setRitmoUnidade('mL/h');
    if (novo === 'fluidoterapia') setTitulavel(false);
  };
  const usarBiblioteca = () => {
    if (!entrada) return;
    setQuantidade(numeroPt(entrada.diluicao.quantidade)); setUnidade(entrada.diluicao.unidade); setVolume(String(entrada.diluicao.volumeMl));
    setSolucao(entrada.diluicao.solucao); setRitmoUnidade(entrada.unidadeRitmo);
    if (entrada.soCentral) setAcesso('central');
  };

  const submeter = async (extra: Partial<CorpoPerfusao> = {}): Promise<void> => {
    const corpo: CorpoPerfusao = {
      tipo, solucao, acesso, volumeMl: Math.round(composicao.volumeMl), ritmo: lerNumero(ritmo) ?? 0, ritmoUnidade,
      ...(medicamento ? { nome: nome.trim(), farmacoQuantidade: composicao.farmacoQuantidade ?? undefined, farmacoUnidade: unidade } : {}),
      ...(!medicamento && lerNumero(potassio) ? { potassioMmol: lerNumero(potassio) ?? undefined } : {}),
      ...(composicao.pesoKg ? { pesoKg: composicao.pesoKg } : {}),
      ...(titulavel ? { ritmoMin: lerNumero(minimo) ?? undefined, ritmoMax: lerNumero(maximo) ?? undefined, alvoTitulacao: alvo.trim() } : {}),
      ...(lerNumero(duracao) ? { duracaoH: Math.round(lerNumero(duracao) ?? 0) } : {}),
      ...(indicacao.trim() ? { indicacao: indicacao.trim() } : {}),
      ...extra,
    };
    try {
      const feita = await prescrever.mutateAsync(corpo);
      toast.success(t('prescribed', { ritmo: numeroPt(feita.ritmoMlH) }));
      feita.avisos.forEach((a) => toast.warning(a));
      onFeito();
    } catch (e) {
      const msg = String(msgErro(e) ?? t('error'));
      const campos = OVERRIDES.find(([re]) => re.test(msg))?.[1];
      // Cada motivo pede-se uma vez; se voltar o mesmo, mostra-se o erro.
      if (campos && !Object.keys(campos('')).every((k) => k in extra)) {
        const j = await pedirTexto({ titulo: t('limitTitle'), descricao: motivoPrescricao(msg), rotulo: t('justification'), botao: t('prescribeAnyway'), minimo: 20 });
        if (j) await submeter({ ...extra, ...campos(j) });
      } else toast.error(motivoPrescricao(msg));
    }
  };

  const numero = (rotulo: string, valor: string, mudar: (v: string) => void, largura = 110) => (
    <label className="flex flex-col gap-1 text-xs text-slate-600">{rotulo}
      <input value={valor} onChange={(e) => mudar(e.target.value.replace(/[^0-9.,]/g, ''))} inputMode="decimal" className={CAMPO} style={{ ...PAD, width: largura }} />
    </label>
  );
  return (
    <div className="rounded-xl border border-blue-200 bg-blue-50/40 flex flex-col gap-3" style={{ padding: '14px', marginBottom: '12px' }}>
      <div className="flex gap-2" role="group" aria-label={t('typeLabel')}>
        {TIPOS_PERFUSAO.map((x) => (
          <button key={x} type="button" aria-pressed={tipo === x} onClick={() => mudarTipo(x)}
            className={`text-sm font-semibold rounded-xl border ${tipo === x ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'}`} style={{ padding: '6px 14px', minHeight: '36px' }}>
            {t(`type.${x}`)}
          </button>
        ))}
      </div>
      {medicamento && (
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-xs text-slate-600 flex-1 min-w-[200px]">{t('drug')}
            <input value={nome} onChange={(e) => setNome(e.target.value)} maxLength={200} className={CAMPO} style={PAD} />
          </label>
          {numero(t('drugAmount'), quantidade, setQuantidade)}
          <select value={unidade} onChange={(e) => setUnidade(e.target.value as UnidadeFarmacoPerfusao)} aria-label={t('drugUnit')} className={CAMPO} style={PAD}>
            {UNIDADES_FARMACO_PERFUSAO.map((u) => <option key={u} value={u}>{u}</option>)}
          </select>
          {entrada && (
            <Button size="sm" variant="secondary" onClick={usarBiblioteca}>
              {t('useLibrary', { q: numeroPt(entrada.diluicao.quantidade), u: entrada.diluicao.unidade, v: entrada.diluicao.volumeMl })}
            </Button>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs text-slate-600">{t('solution')}
          <select value={solucao} onChange={(e) => setSolucao(e.target.value)} className={CAMPO} style={PAD}>
            {SOLUCOES_PERFUSAO.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        {numero(t('volume'), volume, setVolume)}
        {!medicamento && numero(t('potassium'), potassio, setPotassio, 130)}
        <label className="flex flex-col gap-1 text-xs text-slate-600">{t('accessLabel')}
          <select value={acesso} onChange={(e) => setAcesso(e.target.value as AcessoPerfusao)} className={CAMPO} style={PAD}>
            {ACESSOS_PERFUSAO.map((a) => <option key={a} value={a}>{t(`access.${a}`)}</option>)}
          </select>
        </label>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        {numero(t('rate'), ritmo, setRitmo)}
        <select value={ritmoUnidade} onChange={(e) => setRitmoUnidade(e.target.value as UnidadeRitmoPerfusao)} aria-label={t('rateUnit')} className={CAMPO} style={PAD}>
          {(medicamento ? UNIDADES_RITMO_PERFUSAO : UNIDADES_RITMO_PERFUSAO.slice(0, 1)).map((u) => <option key={u} value={u}>{u}</option>)}
        </select>
        {(unidadeRitmoPorKg(ritmoUnidade) || !medicamento) && numero(t('weight'), peso, setPeso, 90)}
        {numero(t('durationH'), duracao, setDuracao, 90)}
        <label className="flex flex-col gap-1 text-xs text-slate-600 flex-1 min-w-[160px]">{t('indication')}
          <input value={indicacao} onChange={(e) => setIndicacao(e.target.value)} maxLength={300} className={CAMPO} style={PAD} />
        </label>
      </div>
      {medicamento && (
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex items-center gap-1.5 text-xs text-slate-700" style={{ minHeight: '36px' }}>
            <input type="checkbox" checked={titulavel} onChange={(e) => setTitulavel(e.target.checked)} />{t('titratable')}
          </label>
          {titulavel && <>{numero(t('min', { u: ritmoUnidade }), minimo, setMinimo)}{numero(t('max', { u: ritmoUnidade }), maximo, setMaximo)}
            <label className="flex flex-col gap-1 text-xs text-slate-600 flex-1 min-w-[160px]">{t('target')}
              <input value={alvo} onChange={(e) => setAlvo(e.target.value)} maxLength={200} placeholder={t('targetPlaceholder')} className={CAMPO} style={PAD} />
            </label></>}
        </div>
      )}
      <div aria-live="polite" className="text-sm flex flex-col gap-1">
        {'mlH' in r && composicao.volumeMl > 0 && (
          <p className="font-bold text-slate-900">{t('computed', { ritmo: numeroPt(r.mlH), horas: numeroPt(Math.round((composicao.volumeMl / r.mlH) * 10) / 10) })}</p>
        )}
        {'erro' in r && ritmo && <p className="text-amber-800">{r.erro}</p>}
        {avaliacao?.recusas.map((x) => <p key={x} role="alert" className="font-bold text-red-700">{x}</p>)}
        {!!avaliacao?.limites.length && <p role="alert" className="font-semibold text-red-700">{t('aboveLimit', { limites: avaliacao.limites.join('; ') })}</p>}
        {avaliacao?.avisos.map((x) => <p key={x} className="text-xs text-amber-800">{x}</p>)}
      </div>
      <div><Button disabled={!pronto} loading={prescrever.isPending} onClick={() => void submeter()}>{t('prescribe')}</Button></div>
    </div>
  );
}
