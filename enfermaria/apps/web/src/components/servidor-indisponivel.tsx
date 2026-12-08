'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useLigacaoServidor, verificarServidor } from '@/lib/estado-ligacao';
import { Button } from '@/components/ui';

function horaDe(ms: number | null): string {
  const d = ms ? new Date(ms) : new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function IconeAviso({ className }: { className: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
        d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
    </svg>
  );
}

/**
 * Barra no topo de todas as páginas quando o servidor deixa de responder: os dados no ecrã
 * ficam como estavam, mas o profissional tem de saber que são de antes da falha e que o que
 * registar não fica gravado. Desaparece sozinha quando o servidor volta.
 */
export function ServidorIndisponivelBanner() {
  const t = useTranslations('ligacao');
  const { emBaixo, desde } = useLigacaoServidor();
  const [aVerificar, setAVerificar] = useState(false);
  if (!emBaixo) return null;
  const verificar = async () => {
    setAVerificar(true);
    try { await verificarServidor(); } finally { setAVerificar(false); }
  };
  return (
    <div role="alert" data-testid="servidor-em-baixo"
      className="flex items-center gap-3 border-b border-red-400 bg-red-600 text-white" style={{ padding: '10px 20px' }}>
      <IconeAviso className="w-5 h-5 flex-shrink-0" />
      <p className="text-sm flex-1" style={{ lineHeight: 1.4 }}>
        <strong>{t('bannerTitle', { hora: horaDe(desde) })}</strong> {t('bannerBody')}
      </p>
      <Button variant="secondary" type="button" onClick={verificar} disabled={aVerificar} className="flex-shrink-0"
        style={{ padding: '8px 16px', minHeight: '44px' }}>
        {aVerificar ? t('checking') : t('retry')}
      </Button>
    </div>
  );
}

/**
 * Ecrã quando nem se consegue confirmar a sessão porque o servidor não responde. Antes era um
 * "A carregar..." infinito, sem dizer o que se passava nem o que fazer.
 */
export function EcraServidorIndisponivel() {
  const t = useTranslations('ligacao');
  const [aVerificar, setAVerificar] = useState(false);
  const verificar = async () => {
    setAVerificar(true);
    const ok = await verificarServidor().catch(() => false);
    if (ok) window.location.reload();
    else setAVerificar(false);
  };
  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50" style={{ padding: '24px' }}>
      <div role="alert" data-testid="ecra-servidor-em-baixo"
        className="bg-white rounded-2xl border border-red-200 shadow-sm" style={{ padding: '32px', maxWidth: '560px', width: '100%' }}>
        <div className="flex items-center gap-3" style={{ marginBottom: '12px' }}>
          <div className="w-10 h-10 rounded-full bg-red-50 flex items-center justify-center flex-shrink-0">
            <IconeAviso className="w-5 h-5 text-red-600" />
          </div>
          <h1 className="text-xl font-bold text-slate-900">{t('screenTitle')}</h1>
        </div>
        <p className="text-sm text-slate-600" style={{ marginBottom: '16px' }}>{t('screenBody')}</p>
        <p className="text-sm font-semibold text-slate-800" style={{ marginBottom: '6px' }}>{t('screenWhat')}</p>
        <ol className="list-decimal text-sm text-slate-700 flex flex-col gap-1" style={{ paddingLeft: '20px', marginBottom: '16px' }}>
          <li>{t('screenStep1')}</li>
          <li>{t('screenStep2')}</li>
          <li>{t('screenStep3')}</li>
        </ol>
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <p className="text-xs text-slate-500">{t('screenAuto')}</p>
          <Button variant="danger" type="button" onClick={verificar} disabled={aVerificar}
            style={{ padding: '8px 16px', minHeight: '44px' }}>
            {aVerificar ? t('checking') : t('retry')}
          </Button>
        </div>
      </div>
    </div>
  );
}

/** "Em directo" só quando está mesmo: sem servidor passa a "Sem ligação", a vermelho. */
export function IndicadorDirecto({ conectado }: { conectado: boolean }) {
  const t = useTranslations('ligacao');
  const { emBaixo } = useLigacaoServidor();
  if (emBaixo) {
    return (
      <span role="status" className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 bg-red-50 border border-red-300 rounded-full" style={{ padding: '2px 10px' }}>
        <span className="w-1.5 h-1.5 rounded-full bg-red-600" />
        {t('offline')}
      </span>
    );
  }
  if (!conectado) return null;
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600 bg-emerald-50 border border-emerald-200 rounded-full" style={{ padding: '2px 10px' }}>
      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
      {t('live')}
    </span>
  );
}
