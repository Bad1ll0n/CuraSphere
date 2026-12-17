// otplib v13: `verify` assíncrono que devolve `{ valid }` (o `authenticator` já não existe).
jest.mock('otplib', () => ({
  verify: jest.fn(),
}));

import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException, ForbiddenException, BadRequestException } from '@nestjs/common';
const { verify: verifyTotp } = require('otplib') as { verify: jest.Mock };
import { NotasClinicasService } from './notas-clinicas.service';
import { PrismaService } from '../prisma/prisma.service';

const mockPrisma = {
  doente: {
    findUnique: jest.fn(),
  },
  notaClinica: {
    create: jest.fn(),
    findMany: jest.fn(),
    findUnique: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  },
  utilizador: {
    findUnique: jest.fn(),
  },
  // Anti-replay durável do TOTP (tabela totp_consumidos).
  $queryRaw: jest.fn(),
  $executeRaw: jest.fn(),
  notaClinicaAdenda: {
    create: jest.fn(),
    findMany: jest.fn(),
  },
};

describe('NotasClinicasService', () => {
  let service: NotasClinicasService;

  beforeEach(async () => {
    jest.resetAllMocks();
    mockPrisma.$queryRaw.mockResolvedValue([]);
    mockPrisma.$executeRaw.mockResolvedValue(1);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        NotasClinicasService,
        { provide: PrismaService, useValue: mockPrisma },
      ],
    }).compile();

    service = module.get<NotasClinicasService>(NotasClinicasService);
  });

  // ── criar() ──────────────────────────────────────────────────────────────────

  describe('criar()', () => {
    it('lança NotFoundException quando doente não existe', async () => {
      mockPrisma.doente.findUnique.mockResolvedValue(null);

      await expect(
        service.criar('doente-inexistente', { subjetivo: 'S', objetivo: 'O', avaliacao: 'A', plano: 'P' }, 'autor-1'),
      ).rejects.toThrow(NotFoundException);
    });

    it('cria nota clínica com o autorId correto', async () => {
      mockPrisma.doente.findUnique.mockResolvedValue({ id: 'doente-1' });
      const notaCriada = {
        id: 'nota-1',
        doenteId: 'doente-1',
        autorId: 'autor-1',
        subjetivo: 'Doente refere dor',
        objetivo: 'TA normal',
        avaliacao: 'Estável',
        plano: 'Monitorizar',
        autor: { id: 'autor-1', nome: 'Dr. Ana', role: 'medico', subRole: null },
      };
      mockPrisma.notaClinica.create.mockResolvedValue(notaCriada);

      const dto = { subjetivo: 'Doente refere dor', objetivo: 'TA normal', avaliacao: 'Estável', plano: 'Monitorizar' };
      const resultado = await service.criar('doente-1', dto, 'autor-1');

      expect(mockPrisma.notaClinica.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ doenteId: 'doente-1', autorId: 'autor-1' }),
        }),
      );
      expect(resultado).toEqual(notaCriada);
    });
  });

  // ── atualizar() ──────────────────────────────────────────────────────────────

  describe('atualizar()', () => {
    it('lança NotFoundException quando nota não existe', async () => {
      mockPrisma.notaClinica.findUnique.mockResolvedValue(null);

      await expect(
        service.atualizar('nota-inexistente', 'user-1', 'medico', { subjetivo: 'novo' }),
      ).rejects.toThrow(NotFoundException);
    });

    it('o autor pode editar a sua própria nota', async () => {
      mockPrisma.notaClinica.findUnique.mockResolvedValue({ id: 'nota-1', autorId: 'autor-1' });
      mockPrisma.notaClinica.update.mockResolvedValue({ id: 'nota-1', subjetivo: 'atualizado' });

      await expect(
        service.atualizar('nota-1', 'autor-1', 'enfermeiro', { subjetivo: 'atualizado' }),
      ).resolves.not.toThrow();

      expect(mockPrisma.notaClinica.update).toHaveBeenCalled();
    });

    it('lança ForbiddenException quando não é autor e não tem role de supervisão', async () => {
      mockPrisma.notaClinica.findUnique.mockResolvedValue({ id: 'nota-1', autorId: 'autor-diferente' });

      await expect(
        service.atualizar('nota-1', 'outro-user', 'enfermeiro', { subjetivo: 'novo' }),
      ).rejects.toThrow(ForbiddenException);
    });

    // BA-02: `direcao` é gestão, não clínica — não pode editar a nota clínica de um médico.
    it('utilizador com role "direcao" NÃO pode editar nota de outro autor', async () => {
      mockPrisma.notaClinica.findUnique.mockResolvedValue({ id: 'nota-1', autorId: 'autor-diferente' });

      await expect(
        service.atualizar('nota-1', 'diretor-1', 'direcao', { subjetivo: 'editado por direcao' }),
      ).rejects.toThrow(ForbiddenException);

      expect(mockPrisma.notaClinica.update).not.toHaveBeenCalled();
    });

    it('nota ASSINADA é imutável — nem o próprio autor a pode editar', async () => {
      mockPrisma.notaClinica.findUnique.mockResolvedValue({
        id: 'nota-1', autorId: 'autor-1', assinadaEm: new Date(),
      });

      await expect(
        service.atualizar('nota-1', 'autor-1', 'medico', { subjetivo: 'reescrito' }),
      ).rejects.toThrow(ForbiddenException);

      expect(mockPrisma.notaClinica.update).not.toHaveBeenCalled();
    });

    it('utilizador com role "chefe_medicos" pode editar nota de outro autor', async () => {
      mockPrisma.notaClinica.findUnique.mockResolvedValue({ id: 'nota-1', autorId: 'autor-diferente' });
      mockPrisma.notaClinica.update.mockResolvedValue({ id: 'nota-1', subjetivo: 'editado' });

      await expect(
        service.atualizar('nota-1', 'chefe-1', 'chefe_medicos', { subjetivo: 'editado' }),
      ).resolves.not.toThrow();
    });
  });

  // ── apagar() ─────────────────────────────────────────────────────────────────

  describe('apagar()', () => {
    it('lança ForbiddenException quando não é autor e não tem role de supervisão', async () => {
      mockPrisma.notaClinica.findUnique.mockResolvedValue({ id: 'nota-1', autorId: 'autor-diferente' });

      await expect(
        service.apagar('nota-1', 'outro-user', 'enfermeiro'),
      ).rejects.toThrow(ForbiddenException);
    });

    it('o autor pode apagar a sua nota (soft delete — define deletedAt)', async () => {
      mockPrisma.notaClinica.findUnique.mockResolvedValue({ id: 'nota-1', autorId: 'autor-1' });
      mockPrisma.notaClinica.update.mockResolvedValue({ id: 'nota-1', deletedAt: new Date() });

      await service.apagar('nota-1', 'autor-1', 'medico');

      expect(mockPrisma.notaClinica.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'nota-1' },
          data: expect.objectContaining({ deletedAt: expect.any(Date) }),
        }),
      );
    });

    it('nota ASSINADA não pode ser apagada (nem em soft delete)', async () => {
      mockPrisma.notaClinica.findUnique.mockResolvedValue({
        id: 'nota-1', autorId: 'autor-1', assinadaEm: new Date(),
      });

      await expect(service.apagar('nota-1', 'autor-1', 'medico')).rejects.toThrow(ForbiddenException);
      expect(mockPrisma.notaClinica.update).not.toHaveBeenCalled();
    });

    it('role "direcao" NÃO pode apagar nota de outro autor', async () => {
      mockPrisma.notaClinica.findUnique.mockResolvedValue({ id: 'nota-1', autorId: 'autor-diferente' });

      await expect(service.apagar('nota-1', 'diretor-1', 'direcao')).rejects.toThrow(ForbiddenException);
    });
  });

  // ── BA-02: nota assinada é imutável; correcções por adenda ───────────────────

  describe('criarAdenda()', () => {
    const notaAssinada = {
      id: 'nota-1', doenteId: 'doente-1', autorId: 'autor-1',
      assinadaEm: new Date(), deletedAt: null,
    };
    const adendaValida = { texto: 'Corrige a dose registada no plano.', motivo: 'erro de transcrição' };

    it('cria adenda numa nota assinada, com autor e motivo', async () => {
      mockPrisma.notaClinica.findUnique.mockResolvedValue(notaAssinada);
      mockPrisma.notaClinicaAdenda.create.mockResolvedValue({ id: 'adenda-1', ...adendaValida });

      await service.criarAdenda('nota-1', 'autor-2', 'medico', adendaValida);

      expect(mockPrisma.notaClinicaAdenda.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            notaClinicaId: 'nota-1',
            autorId: 'autor-2',
            texto: adendaValida.texto,
            motivo: adendaValida.motivo,
          }),
        }),
      );
    });

    it('rejeita adenda a nota ainda não assinada (editar directamente)', async () => {
      mockPrisma.notaClinica.findUnique.mockResolvedValue({ ...notaAssinada, assinadaEm: null });

      await expect(
        service.criarAdenda('nota-1', 'autor-1', 'medico', adendaValida),
      ).rejects.toThrow(BadRequestException);
    });

    it('exige motivo e texto com conteúdo', async () => {
      mockPrisma.notaClinica.findUnique.mockResolvedValue(notaAssinada);

      await expect(
        service.criarAdenda('nota-1', 'autor-1', 'medico', { texto: 'curto', motivo: 'erro' }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.criarAdenda('nota-1', 'autor-1', 'medico', { texto: adendaValida.texto, motivo: ' ' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejeita role sem competência clínica', async () => {
      await expect(
        service.criarAdenda('nota-1', 'admin-1', 'administrativo', adendaValida),
      ).rejects.toThrow(ForbiddenException);
    });

    it('rejeita adenda a nota apagada', async () => {
      mockPrisma.notaClinica.findUnique.mockResolvedValue({ ...notaAssinada, deletedAt: new Date() });

      await expect(
        service.criarAdenda('nota-1', 'autor-1', 'medico', adendaValida),
      ).rejects.toThrow(NotFoundException);
    });
  });

  // ── assinar() ────────────────────────────────────────────────────────────────

  describe('assinar()', () => {
    // QA-05: a nota (do autor user-1) é lida antes do TOTP — só o autor chega à verificação do código.
    beforeEach(() => {
      mockPrisma.notaClinica.findUnique.mockResolvedValue({ id: 'nota-1', assinadaEm: null, autorId: 'user-1' });
    });

    it('QA-05: recusa quem não é o autor, sem gastar o código TOTP', async () => {
      await expect(service.assinar('nota-1', 'user-2', '123456')).rejects.toThrow(ForbiddenException);
      expect(verifyTotp).not.toHaveBeenCalled();
      expect(mockPrisma.notaClinica.update).not.toHaveBeenCalled();
    });

    it('lança NotFoundException quando utilizador não existe', async () => {
      mockPrisma.notaClinica.findUnique.mockResolvedValue({ id: 'nota-1', assinadaEm: null, autorId: 'user-inexistente' });
      mockPrisma.utilizador.findUnique.mockResolvedValue(null);

      await expect(
        service.assinar('nota-1', 'user-inexistente', '123456'),
      ).rejects.toThrow(NotFoundException);
    });

    it('lança ForbiddenException quando MFA não está configurado', async () => {
      mockPrisma.utilizador.findUnique.mockResolvedValue({
        id: 'user-1', mfaAtivo: false, mfaSecret: null,
      });

      await expect(
        service.assinar('nota-1', 'user-1', '123456'),
      ).rejects.toThrow(ForbiddenException);
    });

    it('lança ForbiddenException quando código TOTP é inválido', async () => {
      mockPrisma.utilizador.findUnique.mockResolvedValue({
        id: 'user-1', mfaAtivo: true, mfaSecret: 'SECRET123',
      });
      verifyTotp.mockResolvedValue({ valid: false });

      await expect(
        service.assinar('nota-1', 'user-1', '000000'),
      ).rejects.toThrow(ForbiddenException);
    });

    it('lança BadRequestException quando nota já foi assinada', async () => {
      mockPrisma.utilizador.findUnique.mockResolvedValue({
        id: 'user-1', mfaAtivo: true, mfaSecret: 'SECRET123',
      });
      verifyTotp.mockResolvedValue({ valid: true });
      mockPrisma.notaClinica.findUnique.mockResolvedValue({
        id: 'nota-1', assinadaEm: new Date(),
      });

      await expect(
        service.assinar('nota-1', 'user-1', '123456'),
      ).rejects.toThrow(BadRequestException);
    });

    it('assina nota com sucesso quando TOTP é válido e nota ainda não assinada', async () => {
      mockPrisma.utilizador.findUnique.mockResolvedValue({
        id: 'user-1', mfaAtivo: true, mfaSecret: 'SECRET123',
      });
      verifyTotp.mockResolvedValue({ valid: true });
      mockPrisma.notaClinica.findUnique.mockResolvedValue({
        id: 'nota-1', assinadaEm: null, autorId: 'user-1',
      });
      mockPrisma.notaClinica.update.mockResolvedValue({
        id: 'nota-1',
        assinadaEm: new Date(),
        assinadaPor: { id: 'user-1', nome: 'Dr. Ana' },
      });

      const resultado = await service.assinar('nota-1', 'user-1', '123456');

      expect(mockPrisma.notaClinica.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'nota-1' },
          data: expect.objectContaining({ assinadaPorId: 'user-1' }),
        }),
      );
      expect(resultado).toHaveProperty('assinadaEm');
    });

    it('recusa reutilizar o mesmo código TOTP (anti-replay durável)', async () => {
      mockPrisma.utilizador.findUnique.mockResolvedValue({ id: 'user-1', mfaAtivo: true, mfaSecret: 'SECRET123' });
      verifyTotp.mockResolvedValue({ valid: true });
      mockPrisma.$queryRaw.mockResolvedValue([{ existe: 1 }]);

      await expect(service.assinar('nota-1', 'user-1', '123456')).rejects.toThrow(/já utilizado/);
      expect(mockPrisma.notaClinica.update).not.toHaveBeenCalled();
    });
  });
});
