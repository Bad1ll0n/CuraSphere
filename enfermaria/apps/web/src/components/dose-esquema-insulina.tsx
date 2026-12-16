'use client';

import { useEffect } from 'react';
import { useTranslations } from 'next-intl';
import { useDoseInsulina } from '@/lib/hooks/use-glicemias';

/**
 * CLI-02 — na administração de uma insulina por esquema de correção, a dose vem da glicemia
 * registada (até 60 min) e não da memória: mostra-a e devolve-a a quem administra. Sem glicemia
 * recente, ou fora das faixas, não há dose (`null`) e a administração fica bloqueada.
 * `undefined` = não é uma prescrição por esquema (o diálogo segue o caminho normal).
 */
export function DoseEsquemaInsulina({ medicacaoId, nome, onDose }: {
  medicacaoId: string;
  nome: string;
  onDose: (unidades: number | null | undefined) => void;
}) {
  const t = useTranslations('glycemia');
  const insulina = /insulin/i.test(nome);
  const { data, error, isLoading } = useDoseInsulina(medicacaoId, insulina);
  const mensagem = error?.response?.data?.message ?? '';
  const semEsquema = !insulina || /não tem esquema/i.test(mensagem);
  const unidades = semEsquema ? undefined : data?.unidades === 0 ? null : (data?.unidades ?? null);

  useEffect(() => { if (!isLoading) onDose(unidades); }, [unidades, isLoading, onDose]);

  if (semEsquema || isLoading) return null;
  if (error || !data || unidades == null) {
    return (
      <div role="alert" className="rounded-lg border border-red-300 bg-red-50 text-red-900 text-sm" style={{ padding: '8px 12px' }}>
        <strong>{t('schemeBlocked')}</strong>{' '}
        {mensagem || (data?.unidades === 0 ? t('schemeZero', { valor: data.glicemia.valor }) : t('schemeOutOfRange', { valor: data?.glicemia.valor ?? '—' }))}
      </div>
    );
  }
  const hora = new Date(data.glicemia.medidoEm).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });
  return (
    <div className="rounded-lg border border-blue-300 bg-blue-50 text-blue-900 text-sm" style={{ padding: '8px 12px' }}>
      {t.rich('schemeDose', { unidades, valor: data.glicemia.valor, hora, b: (c) => <strong>{c}</strong> })}
    </div>
  );
}
