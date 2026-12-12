'use client';

import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import api from '@/lib/api';
import { useToast } from '@/components/toast';
import { Button, Modal } from '@/components/ui';

interface Video { id: string; titulo: string; mimeType: string; tamanhoBytes: number }
interface Instrucoes {
  id: string; nome: string; instrucoes: string | null; instrucoesAtualizadasEm: string | null;
  instrucoesAtualizadasPor: { nome: string } | null; videos: Video[];
}

/** Os mesmos limites da API (instrucoes-equipamento.service.ts). */
const MAX_MB = 48;
const MAX_VIDEOS = 10;
const TIPOS = ['video/mp4', 'video/webm'];
const emMB = (bytes: number) => Math.max(0.1, bytes / 1024 / 1024).toFixed(1).replace('.', ',');

/** Botão "Instruções" de um equipamento, com o popup do texto e dos vídeos. */
export function InstrucoesEquipamento({ equipamentoId, nome, podeEditar }: { equipamentoId: string; nome: string; podeEditar: boolean }) {
  const t = useTranslations('equipmentInstructions');
  const [aberto, setAberto] = useState(false);
  return (
    <>
      <Button variant="secondary" size="sm" fullWidth style={{ marginTop: '10px' }} onClick={() => setAberto(true)}
        aria-label={t('openFor', { nome })}>
        {t('open')}
      </Button>
      {/* Clicar fora não fecha: perdia-se o texto a meio de ser escrito. */}
      <Modal isOpen={aberto} onClose={() => setAberto(false)} titulo={t('title', { nome })} maxWidth="720px" fecharAoClicarFora={false}>
        <Conteudo equipamentoId={equipamentoId} podeEditar={podeEditar} />
      </Modal>
    </>
  );
}

function Conteudo({ equipamentoId, podeEditar }: { equipamentoId: string; podeEditar: boolean }) {
  const t = useTranslations('equipmentInstructions');
  const toast = useToast();
  const qc = useQueryClient();
  const chave = ['equipamento-instrucoes', equipamentoId];
  const [rascunho, setRascunho] = useState<string | null>(null);
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: chave,
    queryFn: () => api.get<Instrucoes>(`/equipamentos/${equipamentoId}/instrucoes`).then((r) => r.data),
    staleTime: 0,
  });
  const guardar = useMutation({
    mutationFn: (texto: string) => api.put<Instrucoes>(`/equipamentos/${equipamentoId}/instrucoes`, { texto }).then((r) => r.data),
    onSuccess: (novo) => { qc.setQueryData(chave, novo); setRascunho(null); toast.success(t('saved')); },
    onError: () => toast.error(t('saveError')),
  });

  if (isPending) return <p role="status" className="text-sm text-slate-500">{t('loading')}</p>;
  if (isError && !data) {
    return (
      <div role="alert" className="flex items-center justify-between gap-3">
        <span className="text-sm text-red-700">{t('loadError')}</span>
        <Button variant="secondary" size="sm" onClick={() => refetch()}>{t('retry')}</Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6 overflow-y-auto" style={{ maxHeight: '70vh', padding: '2px' }}>
      <section aria-label={t('text')} className="flex flex-col gap-2">
        {rascunho === null ? (
          <>
            {data.instrucoes
              ? <p className="text-sm text-slate-800 whitespace-pre-line break-words">{data.instrucoes}</p>
              : <p className="text-sm text-slate-500">{t('noText')}</p>}
            {data.instrucoesAtualizadasEm && (
              <p className="text-xs text-slate-500">
                {t('updated', { data: new Date(data.instrucoesAtualizadasEm).toLocaleDateString('pt-PT'), nome: data.instrucoesAtualizadasPor?.nome ?? '—' })}
              </p>
            )}
            {podeEditar && (
              <div><Button variant="secondary" size="sm" onClick={() => setRascunho(data.instrucoes ?? '')}>{t(data.instrucoes ? 'editText' : 'writeText')}</Button></div>
            )}
          </>
        ) : (
          <>
            <textarea aria-label={t('text')} value={rascunho} onChange={(e) => setRascunho(e.target.value)} maxLength={10_000} rows={10}
              placeholder={t('placeholder')} className="w-full border border-slate-200 rounded-xl text-sm" style={{ padding: '10px 12px' }} />
            <div className="flex gap-2">
              <Button variant="primary" size="sm" disabled={guardar.isPending} onClick={() => guardar.mutate(rascunho)}>{t(guardar.isPending ? 'saving' : 'save')}</Button>
              <Button variant="secondary" size="sm" disabled={guardar.isPending} onClick={() => setRascunho(null)}>{t('cancel')}</Button>
            </div>
          </>
        )}
      </section>

      <section aria-label={t('videos')} className="flex flex-col gap-3">
        <h3 className="text-sm font-semibold text-slate-700">{t('videos')}</h3>
        {data.videos.length === 0 && <p className="text-sm text-slate-500">{t('noVideos')}</p>}
        {data.videos.map((v) => <LinhaVideo key={v.id} video={v} podeEditar={podeEditar} aoRemover={() => qc.invalidateQueries({ queryKey: chave })} />)}
        {podeEditar && (data.videos.length < MAX_VIDEOS
          ? <NovoVideo equipamentoId={equipamentoId} aoAdicionar={() => qc.invalidateQueries({ queryKey: chave })} />
          : <p className="text-xs text-slate-500">{t('maxVideos', { n: MAX_VIDEOS })}</p>)}
      </section>
    </div>
  );
}

function LinhaVideo({ video, podeEditar, aoRemover }: { video: Video; podeEditar: boolean; aoRemover: () => void }) {
  const t = useTranslations('equipmentInstructions');
  const toast = useToast();
  const [ver, setVer] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  // Só ao carregar em "Ver": um vídeo pode ter 48 MB. Vem pela API, com a sessão.
  const { data: ficheiro, isError, refetch } = useQuery({
    queryKey: ['equipamento-video', video.id],
    queryFn: () => api.get<Blob>(`/equipamentos/videos/${video.id}`, { responseType: 'blob' }).then((r) => r.data),
    enabled: ver,
    staleTime: Infinity,
    gcTime: 0, // ao fechar, liberta a memória do vídeo
  });
  useEffect(() => {
    if (!ver || !ficheiro) { setUrl(null); return; }
    const u = URL.createObjectURL(ficheiro);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [ver, ficheiro]);
  const remover = useMutation({
    mutationFn: () => api.delete(`/equipamentos/videos/${video.id}`),
    onSuccess: () => { toast.success(t('removed')); aoRemover(); },
    onError: () => { toast.error(t('removeError')); setConfirmar(false); },
  });

  return (
    <div className="rounded-xl border border-slate-200 flex flex-col gap-2" style={{ padding: '10px 12px' }}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-medium text-slate-800 min-w-0 break-words">
          {video.titulo} <span className="text-xs text-slate-500">({emMB(video.tamanhoBytes)} MB)</span>
        </span>
        <span className="flex gap-2">
          <Button variant="secondary" size="sm" aria-expanded={ver} aria-label={`${t(ver ? 'hide' : 'watch')}: ${video.titulo}`} onClick={() => setVer(!ver)}>{t(ver ? 'hide' : 'watch')}</Button>
          {podeEditar && !confirmar && (
            <Button variant="ghost" size="sm" aria-label={`${t('remove')}: ${video.titulo}`} onClick={() => setConfirmar(true)}>{t('remove')}</Button>
          )}
        </span>
      </div>
      {confirmar && (
        <div role="alert" className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-red-700">{t('confirmRemove')}</span>
          <Button variant="danger" size="sm" disabled={remover.isPending} onClick={() => remover.mutate()}>{t('removeForever')}</Button>
          <Button variant="secondary" size="sm" disabled={remover.isPending} onClick={() => setConfirmar(false)}>{t('cancel')}</Button>
        </div>
      )}
      {ver && isError && (
        <div role="alert" className="flex items-center gap-2">
          <span className="text-sm text-red-700">{t('videoError')}</span>
          <Button variant="secondary" size="sm" onClick={() => refetch()}>{t('retry')}</Button>
        </div>
      )}
      {ver && !isError && !url && <p role="status" className="text-sm text-slate-500">{t('loadingVideo')}</p>}
      {ver && url && (
        // Os vídeos são enviados sem legendas: a alternativa são as instruções escritas, por cima.
        // eslint-disable-next-line jsx-a11y/media-has-caption
        <video src={url} controls playsInline aria-label={video.titulo} className="w-full rounded-lg bg-black" style={{ maxHeight: '45vh' }} />
      )}
    </div>
  );
}

function NovoVideo({ equipamentoId, aoAdicionar }: { equipamentoId: string; aoAdicionar: () => void }) {
  const t = useTranslations('equipmentInstructions');
  const toast = useToast();
  const campo = useRef<HTMLInputElement>(null);
  const [titulo, setTitulo] = useState('');
  const [ficheiro, setFicheiro] = useState<File | null>(null);
  const [erro, setErro] = useState('');
  const [progresso, setProgresso] = useState(0);

  const escolher = (f: File | null) => {
    const problema = !f ? '' : !TIPOS.includes(f.type) ? t('wrongType') : f.size > MAX_MB * 1024 * 1024 ? t('tooBig', { n: MAX_MB }) : '';
    setErro(problema);
    setFicheiro(problema ? null : f);
  };
  const enviar = useMutation({
    mutationFn: (f: File) => {
      const fd = new FormData();
      fd.append('titulo', titulo.trim());
      fd.append('file', f);
      return api.post(`/equipamentos/${equipamentoId}/videos`, fd, {
        onUploadProgress: (e) => setProgresso(e.total ? Math.round((e.loaded / e.total) * 100) : 0),
      });
    },
    onMutate: () => { setErro(''); setProgresso(0); },
    onSuccess: () => {
      setTitulo('');
      setFicheiro(null);
      if (campo.current) campo.current.value = '';
      toast.success(t('added'));
      aoAdicionar();
    },
    onError: (e: { response?: { data?: { message?: unknown } } }) => {
      const m = e.response?.data?.message;
      setErro(typeof m === 'string' ? m : t('addError'));
    },
  });

  return (
    <form className="rounded-xl bg-slate-50 flex flex-col gap-3" style={{ padding: '12px' }}
      onSubmit={(e) => { e.preventDefault(); if (ficheiro && titulo.trim()) enviar.mutate(ficheiro); }}>
      <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
        {t('videoTitle')}
        <input value={titulo} onChange={(e) => setTitulo(e.target.value)} maxLength={150} required
          className="border border-slate-200 rounded-lg text-sm" style={{ padding: '8px 10px' }} />
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
        {t('videoFile', { n: MAX_MB })}
        <input ref={campo} type="file" accept={TIPOS.join(',')} onChange={(e) => escolher(e.target.files?.[0] ?? null)}
          className="text-sm" style={{ padding: '6px' }} />
      </label>
      {erro && <p role="alert" className="text-sm text-red-700">{erro}</p>}
      <div>
        <Button type="submit" variant="primary" size="sm" disabled={!ficheiro || !titulo.trim() || enviar.isPending}>
          {enviar.isPending ? t('uploading', { n: progresso }) : t('addVideo')}
        </Button>
      </div>
    </form>
  );
}
