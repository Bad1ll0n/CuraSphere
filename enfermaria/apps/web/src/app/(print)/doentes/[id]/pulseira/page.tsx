'use client';

import { useEffect } from 'react';
import { useParams } from 'next/navigation';
import QRCode from 'react-qr-code';
import { usePulseira } from '@/lib/hooks';

/**
 * UX-08 — pulseira do doente para impressão. O QR leva o n.º de processo e a data de
 * nascimento (dois identificadores, como pede a norma); o leitor à cabeceira confirma-os
 * no servidor contra o doente da prescrição.
 */
export default function PulseiraPage() {
  const { id } = useParams<{ id: string }>();
  const { data: p, error } = usePulseira(id);
  const erro = error ? ((error as any)?.response?.data?.message ?? 'Não foi possível obter os dados da pulseira.') : null;
  useEffect(() => {
    if (!p) return undefined;
    const t = setTimeout(() => window.print(), 600);
    return () => clearTimeout(t);
  }, [p]);

  if (erro) return <p role="alert" style={{ padding: 24, color: '#b91c1c' }}>{erro}</p>;
  if (!p) return <p style={{ padding: 24 }}>A preparar a pulseira…</p>;

  const nasc = p.dataNascimento ? new Date(p.dataNascimento).toLocaleDateString('pt-PT', { timeZone: 'UTC' }) : '—';
  return (
    <div className="pulseira-pagina" style={{ padding: 24, fontFamily: 'Arial, sans-serif' }}>
      {/* A pulseira saía partida em duas páginas: os 24px de margem e o QR de 88px não cabiam nos
          30mm da etiqueta, e o browser punha o cabeçalho/rodapé (data, URL) na margem. O texto vinha
          da cor do tema escuro (cinzento claro). Agora tudo em mm, sem margem de página, a preto. */}
      <style>{`
        .pulseira { display: flex; align-items: center; gap: 4mm; height: 26mm; box-sizing: border-box; padding: 2mm 4mm;
          border: 1px dashed #94a3b8; border-radius: 6px; width: fit-content; max-width: 240mm;
          background: white; color: black; break-inside: avoid; page-break-inside: avoid; overflow: hidden; }
        .pulseira svg { width: 22mm; height: 22mm; flex-shrink: 0; }
        .pulseira-texto { line-height: 1.25; min-width: 0; }
        .pulseira-nome { font-size: 15pt; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .pulseira-dados { font-size: 11pt; }
        .pulseira-aviso { font-size: 10pt; font-weight: 700; color: #b91c1c; }
        .pulseira-pendente { font-size: 10pt; color: #92400e; }
        @media print {
          @page { size: 250mm 30mm; margin: 0; }
          html, html.dark, html.high-contrast { background: white !important; color-scheme: light; }
          html body, html.dark body, html.high-contrast body { margin: 0 !important; padding: 0 !important; background: white !important; color: black !important; }
          .no-print { display: none !important; }
          .pulseira-pagina { padding: 0 !important; }
          .pulseira { margin: 2mm; border: none; border-radius: 0;
            -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        }
      `}</style>
      <div className="no-print" style={{ marginBottom: 16, display: 'flex', gap: 10 }}>
        <button onClick={() => window.print()} style={{ background: '#2563eb', color: '#fff', border: 'none', borderRadius: 8, padding: '8px 18px', cursor: 'pointer', fontSize: 13, fontWeight: 600 }}>
          Imprimir pulseira
        </button>
        <button onClick={() => window.close()} style={{ border: '1px solid #cbd5e1', background: '#fff', borderRadius: 8, padding: '8px 18px', cursor: 'pointer', fontSize: 13 }}>Fechar</button>
      </div>
      <div data-testid="pulseira" className="pulseira">
        <QRCode value={p.conteudo} size={88} bgColor="white" fgColor="black" />
        <div className="pulseira-texto">
          <div className="pulseira-nome">{p.nome}</div>
          <div className="pulseira-dados">Processo <strong>{p.numeroProcesso}</strong> · Nasc. <strong>{nasc}</strong>{p.sexo ? ` · ${p.sexo}` : ''}</div>
          {p.temAlergias && <div className="pulseira-aviso">⚠ ALERGIAS — confirmar na ficha</div>}
          {!p.alergiasAvaliadas && <div className="pulseira-pendente">Alergias por avaliar</div>}
        </div>
      </div>
    </div>
  );
}
