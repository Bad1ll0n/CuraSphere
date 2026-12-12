import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ROLES_KEY } from '../auth/roles.decorator';
import { InstrucoesEquipamentoController } from './instrucoes-equipamento.controller';
import { detetarTipoVideo, InstrucoesEquipamentoService, MAX_VIDEOS } from './instrucoes-equipamento.service';

const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypmp42'), Buffer.alloc(20)]);
const ebml = (tipo: string) => Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x82, 0x84]), Buffer.from(tipo), Buffer.alloc(20)]);

describe('detetarTipoVideo()', () => {
  it('reconhece MP4 e WebM pelo conteúdo', () => {
    expect(detetarTipoVideo(MP4)).toBe('video/mp4');
    expect(detetarTipoVideo(ebml('webm'))).toBe('video/webm');
  });

  it.each([
    ['HTML', Buffer.from('<html><script>alert(1)</script></html>')],
    ['PDF', Buffer.from('%PDF-1.7 ficheiro de teste')],
    ['Matroska que não é WebM', ebml('matroska')],
    ['ficheiro vazio', Buffer.alloc(0)],
  ])('recusa %s', (_nome, conteudo) => {
    expect(detetarTipoVideo(conteudo)).toBeNull();
  });
});

describe('InstrucoesEquipamentoService', () => {
  const criar = () => {
    const prisma = {
      equipamento: { findUnique: jest.fn().mockResolvedValue({ id: 'e1' }), update: jest.fn() },
      videoEquipamento: {
        count: jest.fn().mockResolvedValue(0), create: jest.fn().mockResolvedValue({ id: 'v1' }),
        findUnique: jest.fn().mockResolvedValue({ storageKey: 'k', mimeType: 'video/mp4' }), delete: jest.fn(),
      },
    };
    const storage = { upload: jest.fn(), delete: jest.fn(), getBuffer: jest.fn().mockResolvedValue(MP4) };
    return { prisma, storage, service: new InstrucoesEquipamentoService(prisma as never, storage as never) };
  };

  it('guarda o texto sem espaços a mais e regista quem o alterou; vazio apaga-o', async () => {
    const { prisma, service } = criar();
    await service.guardarTexto('e1', '  Ligar à corrente.  ', 'u1');
    expect(prisma.equipamento.update.mock.calls[0][0].data).toMatchObject({ instrucoes: 'Ligar à corrente.', instrucoesAtualizadasPorId: 'u1' });
    await service.guardarTexto('e1', '   ', 'u1');
    expect(prisma.equipamento.update.mock.calls[1][0].data.instrucoes).toBeNull();
  });

  it('guarda o vídeo com o tipo detetado e um nome gerado, e não devolve a chave do ficheiro', async () => {
    const { prisma, storage, service } = criar();
    await service.adicionarVideo('e1', 'Ligar', MP4, 'u1');
    const { data, select } = prisma.videoEquipamento.create.mock.calls[0][0];
    expect(data).toMatchObject({ equipamentoId: 'e1', titulo: 'Ligar', mimeType: 'video/mp4', tamanhoBytes: MP4.length, criadoPorId: 'u1' });
    expect(data.storageKey).toMatch(/^equipamentos\/e1\/[0-9a-f-]{36}\.mp4$/);
    expect(storage.upload).toHaveBeenCalledWith(MP4, data.storageKey, 'video/mp4');
    expect(select).not.toHaveProperty('storageKey');
  });

  it('recusa um ficheiro que não é vídeo, sem guardar nada', async () => {
    const { storage, service } = criar();
    await expect(service.adicionarVideo('e1', 'x', Buffer.from('<html>isto não é um vídeo</html>'), 'u1')).rejects.toThrow(BadRequestException);
    expect(storage.upload).not.toHaveBeenCalled();
  });

  it('recusa quando o equipamento não existe ou já tem o máximo de vídeos, sem guardar o ficheiro', async () => {
    const { prisma, storage, service } = criar();
    prisma.videoEquipamento.count.mockResolvedValue(MAX_VIDEOS);
    await expect(service.adicionarVideo('e1', 'x', MP4, 'u1')).rejects.toThrow(BadRequestException);
    prisma.equipamento.findUnique.mockResolvedValue(null);
    await expect(service.adicionarVideo('e9', 'x', MP4, 'u1')).rejects.toThrow(NotFoundException);
    expect(storage.upload).not.toHaveBeenCalled();
  });

  it('se o registo falhar, apaga o ficheiro que acabou de guardar', async () => {
    const { prisma, storage, service } = criar();
    prisma.videoEquipamento.create.mockRejectedValue(new Error('bd'));
    await expect(service.adicionarVideo('e1', 'x', MP4, 'u1')).rejects.toThrow('bd');
    expect(storage.delete).toHaveBeenCalledWith(storage.upload.mock.calls[0][1]);
  });

  it('remove o registo e depois o ficheiro', async () => {
    const { prisma, storage, service } = criar();
    await service.removerVideo('v1');
    expect(storage.delete).toHaveBeenCalledWith('k');
    expect(prisma.videoEquipamento.delete.mock.invocationCallOrder[0]).toBeLessThan(storage.delete.mock.invocationCallOrder[0]);
  });

  it('vídeo ou ficheiro em falta: 404', async () => {
    const { prisma, storage, service } = criar();
    storage.getBuffer.mockResolvedValue(null);
    await expect(service.conteudoVideo('v1')).rejects.toThrow(NotFoundException);
    prisma.videoEquipamento.findUnique.mockResolvedValue(null);
    await expect(service.conteudoVideo('v1')).rejects.toThrow(NotFoundException);
    await expect(service.removerVideo('v1')).rejects.toThrow(NotFoundException);
  });
});

describe('permissões das instruções', () => {
  const papeis = (metodo: keyof InstrucoesEquipamentoController) =>
    Reflect.getMetadata(ROLES_KEY, InstrucoesEquipamentoController.prototype[metodo]) as string[];

  it.each(['guardar', 'adicionarVideo', 'removerVideo'] as const)('%s: só operacional e TI', (metodo) => {
    expect(papeis(metodo)).toEqual(['operacional', 'ti']);
  });

  it.each(['obter', 'verVideo'] as const)('%s: quem vê os equipamentos', (metodo) => {
    expect([...papeis(metodo)].sort()).toEqual(['administrativo', 'direcao', 'enfermeiro', 'medico', 'operacional', 'ti']);
  });
});
