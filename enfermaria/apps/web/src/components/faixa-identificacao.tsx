'use client';

import { useTranslations } from 'next-intl';
import { useDefinirNaoReanimar, useFaixaDoente } from '@/lib/hooks';
import { useToast } from '@/components/toast';
import { horasEmAtraso } from '@/lib/news2-atraso';

/**
 * UX-29 — faixa de identificação, sempre visível (sticky) na ficha: quem é o doente e o que não
 * pode falhar, num relance. Nome completo, idade e processo, cama, alergias, peso, isolamento,
 * decisão de não reanimar, risco de queda, NEWS2 com hora e tendência e sinalizações activas.
 *
 * UX-05: a faixa tem de ser filha direta do contentor da ficha (sem `div` à volta), senão o
 * `sticky` fica preso à altura do pai e sai do ecrã no primeiro scroll. `top` = altura da barra
 * do topo (56 px + 1 px de borda).
 * UX-06: lê a mesma query que o cabeçalho; qualquer registo clínico invalida-a (QueryProvider).
 */
const hora = (d: string) => new Date(d).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });

export function FaixaIdentificacao({ doenteId, podeRegistarDnr = false, className = '' }: { doenteId: string; podeRegistarDnr?: boolean; className?: string }) {
  const toast = useToast();
  const t = useTranslations('idBand');
  const tO2 = useTranslations('oxygen');
  // ARQ-12/13: contrato partilhado (FaixaDoente) e react-query.
  const { data: f, isError: erro } = useFaixaDoente(doenteId);
  const dnr = useDefinirNaoReanimar(doenteId);

  const alternarDnr = async () => {
    if (!f) return;
    const ativo = !f.naoReanimar;
    const notas = ativo ? window.prompt(t('dnrPrompt')) : t('dnrRevokedNote');
    if (ativo && !notas?.trim()) return;
    try {
      await dnr.mutateAsync({ ativo, notas: notas?.trim() });
      toast.success(ativo ? t('dnrRecorded') : t('dnrRevoked'));
    } catch (e: any) { toast.error(e?.response?.data?.message ?? t('recordError')); }
  };

  if (erro) {
    return (
      <div role="alert" className="rounded-xl bg-slate-100 text-slate-700 text-sm" style={{ padding: '8px 12px' }}>
        {t('loadError')}
      </div>
    );
  }
  if (!f) return <div className="rounded-xl bg-slate-100 animate-pulse" style={{ height: '52px' }} aria-busy="true" />;

  const news = f.news2?.valor;
  const atraso = horasEmAtraso(f.news2);
  const alergiasTexto = f.alergias.estado === 'nao_avaliado'
    ? t('allergiesNotAssessed')
    : f.alergias.lista.length ? t('allergiesList', { lista: f.alergias.lista.map((a) => a.alergenio).join(', ') }) : t('noKnownAllergies');
  const corAlergias = f.alergias.estado === 'nao_avaliado' ? 'bg-amber-100 text-amber-900 border-amber-300'
    : f.alergias.lista.length ? 'bg-red-100 text-red-800 border-red-300' : 'bg-green-50 text-green-800 border-green-200';

  return (
    <section aria-label={t('label')}
      className={`faixa-identificacao sticky z-20 bg-white border border-slate-200 rounded-xl shadow-sm flex flex-wrap items-center gap-x-4 gap-y-2 ${className}`}
      style={{ top: '57px', padding: '10px 14px' }}>
      <div className="min-w-0">
        <p className="text-sm font-bold text-slate-900">{f.nome}</p>
        <p className="text-xs text-slate-600">
          {f.idade != null ? t('age', { idade: f.idade }) : t('ageUnknown')}{f.sexo ? ` · ${f.sexo === 'feminino' ? 'F' : f.sexo === 'masculino' ? 'M' : 'I'}` : ''} · {t('record', { n: f.numeroProcesso })}
          {f.cama ? ` · ${t('bed', { cama: `${f.cama.quarto}/${f.cama.numero}` })}` : ''}{f.pesoKg ? ` · ${f.pesoKg} kg` : ''}
        </p>
      </div>
      <span className={`text-xs font-bold border rounded-full ${corAlergias}`} style={{ padding: '3px 10px' }}>{alergiasTexto}</span>
      {f.oxigenio && <span className="text-xs font-semibold border rounded-full bg-sky-100 text-sky-900 border-sky-300" style={{ padding: '3px 10px' }}>{tO2(f.oxigenio.alvo === 'alvo_88_92' ? 'bandHypercapnic' : 'band', { debito: f.oxigenio.debito })}</span>}
      {f.naoReanimar && <span className="text-xs font-bold border rounded-full bg-red-600 text-white border-red-700" style={{ padding: '3px 10px' }}>{t('dnr')}</span>}
      {f.isolamento && <span className="text-xs font-semibold border rounded-full bg-amber-100 text-amber-900 border-amber-300" style={{ padding: '3px 10px' }}>{t('isolation', { motivo: f.isolamento })}</span>}
      {f.contencao && (
        <span className={`text-xs font-bold border rounded-full ${f.contencao.expirada ? 'bg-red-600 text-white border-red-700' : 'bg-violet-100 text-violet-900 border-violet-300'}`} style={{ padding: '3px 10px' }}>
          {f.contencao.expirada ? t('restraintExpired') : t('restraint', { dispositivo: f.contencao.dispositivo })}
        </span>
      )}
      {f.riscoQueda && f.riscoQueda.risco !== 'baixo' && (
        <span className="text-xs font-semibold border rounded-full bg-orange-100 text-orange-900 border-orange-300" style={{ padding: '3px 10px' }}>
          {t('fallRisk', { risco: f.riscoQueda.risco, pontuacao: f.riscoQueda.pontuacao })}
        </span>
      )}
      {f.news2 && news != null && (
        <span className={`text-xs font-bold border rounded-full ${news >= 7 ? 'bg-red-100 text-red-800 border-red-300' : news >= 5 ? 'bg-amber-100 text-amber-900 border-amber-300' : 'bg-slate-100 text-slate-700 border-slate-200'}`}
          style={{ padding: '3px 10px' }} title={t('recordedAt', { hora: hora(f.news2.em) })}>
          NEWS2 {news}{f.news2.tendencia === 'sobe' ? ' ↑' : f.news2.tendencia === 'desce' ? ' ↓' : ''} · {hora(f.news2.em)}
          {atraso != null && <span className="text-amber-800"> · {t('overdue', { h: atraso })}</span>}
        </span>
      )}
      {f.sinalizacoes.map((s, i) => (
        <span key={i} className="text-xs font-semibold border rounded-full bg-amber-50 text-amber-900 border-amber-300" style={{ padding: '3px 10px' }}>
          ⚠ {s.motivo}
        </span>
      ))}
      {podeRegistarDnr && (
        <button onClick={alternarDnr} className="ml-auto text-xs font-semibold text-slate-600 hover:text-slate-900 underline">
          {f.naoReanimar ? t('revokeDnr') : t('recordDnr')}
        </button>
      )}
    </section>
  );
}
