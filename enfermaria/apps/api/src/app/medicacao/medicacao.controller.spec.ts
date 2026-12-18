// pdfmake 0.3: API de topo (`setFonts` + `createPdf().getBuffer()`). O mock evita gerar PDFs reais.
jest.mock('pdfmake', () => ({
  setFonts: jest.fn(),
  setUrlAccessPolicy: jest.fn(),
  setLocalAccessPolicy: jest.fn(),
  createPdf: jest.fn(() => ({ getBuffer: jest.fn().mockResolvedValue(Buffer.from('pdf')) })),
}));

import { GlicemiasService } from '../glicemias/glicemias.service';
import { Test, TestingModule } from '@nestjs/testing';
import { MedicacaoController } from './medicacao.controller';
import { MedicacaoService } from './medicacao.service';
import { DoenteService } from '../doentes/doentes.service';
import { PdfService } from '../common/infra/pdf.service';
import { PrismaService } from '../prisma/prisma.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';

const mockMedicacaoService = {
  prescrever: jest.fn(),
  proporPrescricao: jest.fn(),
  aprovarPrescricaoMedico: jest.fn(),
  rejeitarPrescricaoMedico: jest.fn(),
  pendentesAprovacaoMedico: jest.fn(),
  registarAdministracao: jest.fn(),
  naoAdministrar: jest.fn(),
  suspender: jest.fn(),
  listarPorDoente: jest.fn(),
  historicoAdministracao: jest.fn(),
};

const mockDoenteService = {
  assertAcessoDoente: jest.fn().mockResolvedValue(undefined),
};

const mockPdfService = {
  gerarRelatorioAlta: jest.fn(),
};

const mockGuard = { canActivate: jest.fn().mockReturnValue(true) };

describe('MedicacaoController', () => {
  let controller: MedicacaoController;

  beforeEach(async () => {
    jest.resetAllMocks();
    mockGuard.canActivate.mockReturnValue(true);
    mockDoenteService.assertAcessoDoente.mockResolvedValue(undefined);

    const module: TestingModule = await Test.createTestingModule({
      controllers: [MedicacaoController],
      providers: [
        { provide: MedicacaoService, useValue: mockMedicacaoService },
        { provide: DoenteService, useValue: mockDoenteService },
        { provide: PdfService, useValue: mockPdfService },
        { provide: PrismaService, useValue: { medicacao: { findUnique: jest.fn().mockResolvedValue({ id: 'med-1', nome: 'Paracetamol' }) } } },
        { provide: GlicemiasService, useValue: { confirmarDoseInsulina: jest.fn().mockResolvedValue(null) } },
      ],
    })
      .overrideGuard(JwtAuthGuard).useValue(mockGuard)
      .overrideGuard(RolesGuard).useValue(mockGuard)
      .compile();

    controller = module.get<MedicacaoController>(MedicacaoController);
  });

  // ── POST /medicacao/prescrever ────────────────────────────────────────────────

  // Regressão: uma classe declarada entre @UseGuards e @Controller "rouba" os guards e as
  // rotas ficam sem autenticação (aconteceu com o DTO da leitura BCMA).
  it('o controller tem JwtAuthGuard e RolesGuard', () => {
    expect(Reflect.getMetadata('__guards__', MedicacaoController)).toEqual([JwtAuthGuard, RolesGuard]);
  });

  describe('prescrever()', () => {
    it('chama medicacaoService.prescrever com dto e prescritoPorId', () => {
      const dto = { doenteId: 'd1', nome: 'Ibuprofeno', dose: '400mg', via: 'oral', frequencia: '8/8h' };
      mockMedicacaoService.prescrever.mockResolvedValue({ id: 'med-1' });

      controller.prescrever(dto as any, { user: { sub: 'medico-1' } } as any);

      expect(mockMedicacaoService.prescrever).toHaveBeenCalledWith(
        expect.objectContaining({ doenteId: 'd1', prescritoPorId: 'medico-1' }),
      );
    });
  });

  // ── POST /medicacao/:id/administrar ───────────────────────────────────────────

  describe('registarAdministracao()', () => {
    it('chama service.registarAdministracao com id e dto', async () => {
      const dto = { doenteId: 'd1', administradoEm: new Date().toISOString() };
      mockMedicacaoService.registarAdministracao.mockResolvedValue({ id: 'reg-1' });

      await controller.registarAdministracao('med-1', dto as any, { user: { sub: 'enf-1' } } as any);

      expect(mockMedicacaoService.registarAdministracao).toHaveBeenCalledWith(
        expect.objectContaining({ medicacaoId: 'med-1', doenteId: 'd1' }),
      );
    });
  });

  // ── PATCH /medicacao/:id/aprovar-medico ───────────────────────────────────────

  describe('aprovarPrescricaoMedico()', () => {
    it('chama service.aprovarPrescricaoMedico com id e medicoId', () => {
      mockMedicacaoService.aprovarPrescricaoMedico.mockResolvedValue({ id: 'med-1', estado: 'aprovada' });

      controller.aprovarPrescricaoMedico('med-1', { user: { sub: 'medico-1' } } as any);

      expect(mockMedicacaoService.aprovarPrescricaoMedico).toHaveBeenCalledWith('med-1', 'medico-1');
    });
  });
});
