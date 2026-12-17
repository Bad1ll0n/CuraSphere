'use client';

import { ReactNode } from 'react';
import { useDialogoAcessivel } from './use-dialogo-acessivel';

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  titulo: string;
  children: ReactNode;
  /** Largura máxima do painel (ex.: '480px'). */
  maxWidth?: string;
  /**
   * Fechar ao clicar no fundo (backdrop). Default: false (UX-04) — um toque acidental no fundo,
   * frequente em tablet, apagava as leituras e os certos já marcados. O Escape e o ✕ fecham.
   */
  fecharAoClicarFora?: boolean;
  /** Ações (botões) fixas no fundo do painel, sempre visíveis mesmo com o corpo a deslizar. */
  rodape?: ReactNode;
}

/**
 * Modal acessível reutilizável (WCAG 2.1.2 / 2.4.3 / 4.1.2): `role="dialog"` + `aria-modal`,
 * nome acessível, Escape fecha, armadilha de foco, foco inicial e devolução do foco ao gatilho.
 *
 * A mecânica vive em `useDialogoAcessivel` — o mesmo hook que torna acessíveis os painéis já
 * desenhados que não passam por este componente. Uma implementação só.
 */
export function Modal({ isOpen, onClose, titulo, children, maxWidth = '480px', fecharAoClicarFora = false, rodape }: ModalProps) {
  const { propsPainel } = useDialogoAcessivel({ aberto: isOpen, onFechar: onClose, titulo });

  if (!isOpen) return null;

  return (
    <div
      role="presentation"
      className="fixed inset-0 z-[9999] flex items-center justify-center"
      style={{ backgroundColor: 'rgba(0,0,0,0.5)' }}
      onClick={fecharAoClicarFora ? (e) => { if (e.target === e.currentTarget) onClose(); } : undefined}
    >
      {/* UX-04: o painel nunca passa da altura do ecrã (1366×768 nos carrinhos, 1024×768 nos
          tablets). Cabeçalho e rodapé ficam fixos; só o corpo desliza — o ✕ e a ação principal
          estão sempre à vista (WCAG 2.4.11, foco não ocultado). */}
      <div
        {...propsPainel}
        className="bg-white rounded-2xl shadow-2xl w-full flex flex-col"
        style={{ maxWidth, margin: '0 16px', maxHeight: 'calc(100dvh - 32px)' }}
      >
        <div className="flex items-center justify-between shrink-0" style={{ padding: '24px 28px 12px' }}>
          <h2 className="text-lg font-bold text-slate-900">{titulo}</h2>
          <button onClick={onClose} aria-label="Fechar" className="text-slate-500 hover:text-slate-600 text-xl font-bold">✕</button>
        </div>
        <div className="overflow-y-auto min-h-0 flex-1" style={{ padding: rodape ? '4px 28px 12px' : '4px 28px 24px' }}>
          {children}
        </div>
        {rodape && (
          <div className="shrink-0 border-t border-slate-100" style={{ padding: '12px 28px 20px' }}>{rodape}</div>
        )}
      </div>
    </div>
  );
}
