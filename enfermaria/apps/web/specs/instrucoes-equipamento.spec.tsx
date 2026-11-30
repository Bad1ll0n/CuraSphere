import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import pt from '../src/messages/pt.json';

// next-intl é ESM e não carrega no Jest: as mensagens são as reais (pt.json), com {variáveis}.
jest.mock('next-intl', () => ({
  useTranslations: (ns: string) => (chave: string, vars: Record<string, unknown> = {}) =>
    String(`${ns}.${chave}`.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], pt) ?? `${ns}.${chave}`)
      .replace(/\{(\w+)\}/g, (_m, k: string) => String(vars[k] ?? '')),
}));
jest.mock('@/lib/api', () => ({ __esModule: true, default: { get: jest.fn(), put: jest.fn(), post: jest.fn(), delete: jest.fn() } }));
jest.mock('@/components/toast', () => ({ useToast: () => ({ success: jest.fn(), error: jest.fn() }) }));

import api from '@/lib/api';
import { InstrucoesEquipamento } from '../src/components/instrucoes-equipamento';

const http = api as unknown as Record<'get' | 'put' | 'post' | 'delete', jest.Mock>;
const video = { id: 'v1', titulo: 'Ligar a bomba', mimeType: 'video/mp4', tamanhoBytes: 2 * 1024 * 1024 };
const instrucoes = (extra: object = {}) => ({
  id: 'e1', nome: 'Bomba', instrucoes: '1. Ligar\n2. Programar', instrucoesAtualizadasEm: null, instrucoesAtualizadasPor: null, videos: [video], ...extra,
});

function abrir(podeEditar: boolean) {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={cliente}><InstrucoesEquipamento equipamentoId="e1" nome="Bomba" podeEditar={podeEditar} /></QueryClientProvider>);
  expect(http.get).not.toHaveBeenCalled(); // só pede quando se abre
  fireEvent.click(screen.getByRole('button', { name: 'Instruções: Bomba' }));
}

const escolher = (nome: string, type: string, tamanho = 10) => {
  const f = new File(['x'], nome, { type });
  Object.defineProperty(f, 'size', { value: tamanho });
  fireEvent.change(screen.getByLabelText(/Vídeo MP4 ou WebM/), { target: { files: [f] } });
  return f;
};

describe('InstrucoesEquipamento', () => {
  beforeEach(() => {
    Object.values(http).forEach((m) => m.mockReset());
    http.get.mockImplementation((url: string) => Promise.resolve({ data: url.includes('/videos/') ? new Blob(['v']) : instrucoes() }));
    URL.createObjectURL = jest.fn(() => 'blob:video');
    URL.revokeObjectURL = jest.fn();
  });

  it('quem só consulta vê o texto e os vídeos, sem opções para alterar', async () => {
    abrir(false);
    expect(await screen.findByText(/1\. Ligar/)).toBeTruthy();
    expect(screen.getByText('Ligar a bomba')).toBeTruthy();
    for (const nome of [/Editar instruções/, /Apagar/, /Adicionar vídeo/]) expect(screen.queryByRole('button', { name: nome })).toBeNull();
  });

  it('só descarrega o vídeo ao carregar em "Ver" e liberta-o ao fechar', async () => {
    abrir(false);
    fireEvent.click(await screen.findByRole('button', { name: 'Ver: Ligar a bomba' }));
    await waitFor(() => expect(document.querySelector('video')?.getAttribute('src')).toBe('blob:video'));
    expect(http.get).toHaveBeenLastCalledWith('/equipamentos/videos/v1', { responseType: 'blob' });
    fireEvent.click(screen.getByRole('button', { name: 'Fechar vídeo: Ligar a bomba' }));
    expect(document.querySelector('video')).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:video');
  });

  it('guarda o texto editado', async () => {
    http.put.mockResolvedValue({ data: instrucoes({ instrucoes: 'Texto novo' }) });
    abrir(true);
    fireEvent.click(await screen.findByRole('button', { name: 'Editar instruções' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Instruções escritas' }), { target: { value: 'Texto novo' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('Texto novo')).toBeTruthy();
    expect(http.put).toHaveBeenCalledWith('/equipamentos/e1/instrucoes', { texto: 'Texto novo' });
  });

  it('se não conseguir guardar, mantém o texto escrito', async () => {
    http.put.mockRejectedValue(new Error('rede'));
    abrir(true);
    fireEvent.click(await screen.findByRole('button', { name: 'Editar instruções' }));
    const campo = screen.getByRole('textbox', { name: 'Instruções escritas' }) as HTMLTextAreaElement;
    fireEvent.change(campo, { target: { value: 'Não perder' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(http.put).toHaveBeenCalled());
    await waitFor(() => expect((screen.getByRole('button', { name: 'Guardar' }) as HTMLButtonElement).disabled).toBe(false));
    expect(campo.value).toBe('Não perder');
  });

  it('avisa do tipo ou do tamanho errado antes de enviar, e envia um vídeo válido', async () => {
    http.post.mockResolvedValue({ data: video });
    abrir(true);
    fireEvent.change(await screen.findByLabelText('Título do vídeo'), { target: { value: 'Limpeza' } });
    const botao = screen.getByRole('button', { name: 'Adicionar vídeo' }) as HTMLButtonElement;

    escolher('a.pdf', 'application/pdf');
    expect(screen.getByRole('alert').textContent).toBe('Escolha um vídeo MP4 ou WebM.');
    escolher('a.mp4', 'video/mp4', 48 * 1024 * 1024 + 1);
    expect(screen.getByRole('alert').textContent).toBe('O vídeo tem mais de 48 MB.');
    expect(botao.disabled).toBe(true);

    const f = escolher('a.mp4', 'video/mp4', 48 * 1024 * 1024);
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(botao);
    await waitFor(() => expect(http.post).toHaveBeenCalledTimes(1));
    const [url, corpo] = http.post.mock.calls[0];
    expect(url).toBe('/equipamentos/e1/videos');
    expect(corpo.get('titulo')).toBe('Limpeza');
    expect((corpo.get('file') as File).name).toBe(f.name);
  });

  it('apagar um vídeo pede confirmação', async () => {
    http.delete.mockResolvedValue({ data: {} });
    abrir(true);
    fireEvent.click(await screen.findByRole('button', { name: 'Apagar: Ligar a bomba' }));
    expect(http.delete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Apagar vídeo' }));
    await waitFor(() => expect(http.delete).toHaveBeenCalledWith('/equipamentos/videos/v1'));
  });

  it('se não conseguir carregar, mostra o erro em vez de dizer que não há instruções', async () => {
    http.get.mockReset();
    http.get.mockRejectedValue(new Error('rede'));
    abrir(false);
    expect((await screen.findByRole('alert')).textContent).toContain('Não foi possível carregar');
    expect(screen.queryByText('Ainda não há instruções escritas.')).toBeNull();
  });
});
