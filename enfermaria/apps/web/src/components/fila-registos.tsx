'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui';
import { dispensarFalhado, lerFila, ouvirFila, reenviarPendentes } from '@/lib/envio-clinico';

/**
 * Registos clínicos por enviar (lib/envio-clinico): o que ficou em fila com a API em baixo e o
 * que o servidor recusou depois. Fica à vista até tudo estar enviado ou visto.
 */
export function FilaRegistos() {
  const t = useTranslations('pendingRecords');
  const fila = useSyncExternalStore(ouvirFila, lerFila, lerFila);
  const pendentes = fila.pendentes.length;

  // Fechar ou recarregar a página perde o que está em fila (só vive em memória).
  useEffect(() => {
    if (!pendentes) return;
    const avisar = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', avisar);
    return () => window.removeEventListener('beforeunload', avisar);
  }, [pendentes]);

  if (!pendentes && !fila.falhados.length) return null;

  return (
    <div role="alert" data-testid="fila-registos">
      {pendentes > 0 && (
        <div className="flex flex-wrap items-center gap-3 border-b border-amber-300 bg-amber-50 text-amber-900" style={{ padding: '10px 20px' }}>
          <p className="text-sm flex-1" style={{ lineHeight: 1.4, minWidth: '240px' }}>
            <strong>{t('title', { n: pendentes })}</strong> {t('body')}
            <span className="block text-xs text-amber-800">
              {fila.pendentes.map((p) => p.descricao).join(' · ')}
            </span>
          </p>
          <Button variant="secondary" size="sm" onClick={() => void reenviarPendentes()} loading={fila.aEnviar} style={{ minHeight: '44px' }}>
            {fila.aEnviar ? t('sending') : t('retryNow')}
          </Button>
        </div>
      )}
      {fila.falhados.map((f) => (
        <div key={f.chave} className="flex flex-wrap items-center gap-3 border-b border-red-300 bg-red-50 text-red-800" style={{ padding: '10px 20px' }}>
          <p className="text-sm flex-1" style={{ lineHeight: 1.4, minWidth: '240px' }}>
            <strong>{t('refusedTitle', { descricao: f.descricao })}</strong> {f.motivo}
          </p>
          <Button variant="secondary" size="sm" onClick={() => dispensarFalhado(f.chave)} style={{ minHeight: '44px' }}>
            {t('dismiss')}
          </Button>
        </div>
      ))}
    </div>
  );
}
