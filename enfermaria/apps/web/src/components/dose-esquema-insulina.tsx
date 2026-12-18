'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { eInsulina } from '@org/shared';
import { useDoseInsulina } from '@/lib/hooks/use-glicemias';

/**
 * CLI-02 — na administração de uma insulina com regime (basal, prandial, correção), a dose vem do
 * servidor, pela glicemia registada (até 60 min), e não da memória: mostra-a e devolve-a a quem
 * administra. Na prandial pergunta se o doente vai comer. Enquanto não há dose (`null`) a
 * administração fica bloqueada. `undefined` = não é uma insulina com regime (caminho normal).
 */
export function DoseEsquemaInsulina({ medicacaoId, nome, onDose }: {
  medicacaoId: string;
  nome: string;
  onDose: (unidades: number | null | undefined, semRefeicao: boolean) => void;
}) {
  const t = useTranslations('glycemia');
  const insulina = eInsulina(nome);
  const [semRefeicao, setSemRefeicao] = useState(false);
  useEffect(() => { setSemRefeicao(false); }, [medicacaoId]);
  const { data, error, isLoading } = useDoseInsulina(medicacaoId, insulina, semRefeicao);
  const mensagem = error?.response?.data?.message ?? '';
  const semRegime = !insulina || /não tem esquema/i.test(mensagem);
  const unidades = semRegime ? undefined : isLoading || error || !data?.unidades ? null : data.unidades;

  useEffect(() => { onDose(unidades, semRefeicao); }, [unidades, semRefeicao, onDose]);

  if (semRegime) return null;
  const refeicao = (data?.regime === 'prandial' || semRefeicao) && (
    <label className="flex items-center gap-2 font-semibold" style={{ marginTop: '6px', minHeight: '28px' }}>
      <input type="checkbox" checked={semRefeicao} onChange={(e) => setSemRefeicao(e.target.checked)} />
      {t('noMeal')}
    </label>
  );
  if (isLoading || error || !data || unidades == null) {
    if (isLoading && !semRefeicao) return null;
    return (
      <div role="alert" className="rounded-lg border border-red-300 bg-red-50 text-red-900 text-sm" style={{ padding: '8px 12px' }}>
        {!isLoading && <><strong>{t('schemeBlocked')}</strong>{' '}
          {mensagem.replace(/^[A-Z_]+: /, '') || (data?.unidades === 0 ? t('schemeZero', { valor: data.glicemia?.valor ?? '—' }) : t('schemeOutOfRange', { valor: data?.glicemia?.valor ?? '—' }))}</>}
        {refeicao}
      </div>
    );
  }
  const g = data.glicemia;
  const hora = g && new Date(g.medidoEm).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });
  const b = (c: React.ReactNode) => <strong>{c}</strong>;
  return (
    <div className="rounded-lg border border-blue-300 bg-blue-50 text-blue-900 text-sm" style={{ padding: '8px 12px' }}>
      {g ? t.rich('schemeDose', { unidades, valor: g.valor, hora: hora ?? '', b }) : t.rich('basalDose', { unidades, b })}
      {data.regime === 'prandial' && data.correcao != null && <div className="text-xs">{t('doseParts', { refeicao: data.fixa, correcao: data.correcao })}</div>}
      {refeicao}
    </div>
  );
}
