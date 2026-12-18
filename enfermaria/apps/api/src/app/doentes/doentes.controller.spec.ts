// pdfmake 0.3: API de topo (`setFonts` + `createPdf().getBuffer()`). O mock evita gerar PDFs reais.
jest.mock('pdfmake', () => ({
  setFonts: jest.fn(),
  setUrlAccessPolicy: jest.fn(),
  setLocalAccessPolicy: jest.fn(),
  createPdf: jest.fn(() => ({ getBuffer: jest.fn().mockResolvedValue(Buffer.from('pdf')) })),
}));

import { Test, TestingModule } from '@nestjs/testing';
import { DoenteController } from './doentes.controller';
import { DoenteService } from './doentes.service';
import { ListagemDoentesService } from './listagem-doentes.service';
import { PdfService } from '../common/infra/pdf.service';
import { CartaAltaService } from './carta-alta.service';
import { AcessoLeituraService } from '../common/auditoria/acesso-leitura.service';

const mockLeituras = { registar: jest.fn(), listarPorDoente: jest.fn() };
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { ROLES_KEY } from '../auth/roles.decorator';
import { EpisodiosService } from '../episodios/episodios.service';
import { AltaService } from './alta.service';
import { RegistoUtenteService } from './registo-utente.service';

const mockDoenteService = {
  listar: jest.fn(),
  exportarCsv: jest.fn(),
  buscarPorId: jest.fn(),
  assertAcessoDoente: jest.fn().mockResolvedValue(undefined),
  admitir: jest.fn(),
  editar: jest.fn(),
  atualizarEstado: jest.fn(),
  darAlta: jest.fn(),
  adicionarNota: jest.fn(),
  editarNota: jest.fn(),
  altaEstruturada: jest.fn(),
  historico: jest.fn(),
  listarRegistosAdministrativos: jest.fn(),
  registroRapido: jest.fn(),
  criarTarefa: jest.fn(),
  criarProblema: jest.fn(),
  atualizarProblema: jest.fn(),
  listarProblemas: jest.fn(),
};

const mockListagem = { listar: jest.fn() };

const mockPdfService = {
  gerarRelatorioAlta: jest.fn(),
};

const mockGuard = { canActivate: jest.fn().mockReturnValue(true) };

describe('DoenteController', () => {
  let controller: DoenteController;

  beforeEach(async () => {
    jest.resetAllMocks();
    mockGuard.canActivate.mockReturnValue(true);
    mockDoenteService.assertAcessoDoente.mockResolvedValue(undefined);
    mockListagem.listar.mockResolvedValue({ data: [], total: 0 });

    const module: TestingModule = await Test.createTestingModule({
      controllers: [DoenteController],
      providers: [
        { provide: DoenteService, useValue: mockDoenteService },
        { provide: ListagemDoentesService, useValue: mockListagem },
        { provide: RegistoUtenteService, useValue: { registroRapido: jest.fn(), possiveisDuplicados: jest.fn() } },
        { provide: PdfService, useValue: mockPdfService },
        { provide: AcessoLeituraService, useValue: mockLeituras },
        { provide: CartaAltaService, useValue: { rever: jest.fn(), assinar: jest.fn(), garantirAssinada: jest.fn() } },
        { provide: EpisodiosService, useValue: { listar: jest.fn(), reinternar: jest.fn(), transferir: jest.fn(), marcarAlergiasRevistas: jest.fn() } },
        { provide: AltaService, useValue: { darAlta: jest.fn(), requisitos: jest.fn(), notaEnfermagem: jest.fn(), guardarNotaEnfermagem: jest.fn() } },
      ],
    })
      .overrideGuard(JwtAuthGuard).useValue(mockGuard)
      .overrideGuard(RolesGuard).useValue(mockGuard)
      .compile();

    controller = module.get<DoenteController>(DoenteController);
  });

  // ── GET /doentes ──────────────────────────────────────────────────────────────

  describe('listar()', () => {
    it('role direcao com todos=true passa role=todos ao service', () => {
      const req = { user: { sub: 'u1', role: 'direcao' } };

      controller.listar(req as any, 'true', '1', '25');

      expect(mockListagem.listar).toHaveBeenCalledWith('u1', 'todos', { page: 1, limit: 25, search: undefined });
    });

    it('limita a 100 quando limit=500 é pedido', () => {
      const req = { user: { sub: 'u1', role: 'ti' } };

      controller.listar(req as any, undefined, '1', '500');

      expect(mockListagem.listar).toHaveBeenCalledWith('u1', 'ti', { page: 1, limit: 100, search: undefined });
    });

    it('passa a pesquisa ao servidor (PERF-05)', () => {
      controller.listar({ user: { sub: 'u1', role: 'direcao' } } as any, 'true', '2', '20', 'zulmira');
      expect(mockListagem.listar).toHaveBeenCalledWith('u1', 'todos', { page: 2, limit: 20, search: 'zulmira' });
    });

    it('administrativo com todos=true não passa a "todos" (fica com a visão administrativa)', () => {
      controller.listar({ user: { sub: 'u1', role: 'administrativo' } } as any, 'true', '1', '25');
      expect(mockListagem.listar).toHaveBeenCalledWith('u1', 'administrativo', { page: 1, limit: 25, search: undefined });
    });

    it('role clínico com todos=true NÃO bypassa o filtro', () => {
      const req = { user: { sub: 'u1', role: 'enfermeiro' } };

      controller.listar(req as any, 'true', '1', '25');

      expect(mockListagem.listar).toHaveBeenCalledWith('u1', 'enfermeiro', { page: 1, limit: 25, search: undefined });
    });
  });

  // ── GET /doentes/:id ──────────────────────────────────────────────────────────

  describe('buscarPorId()', () => {
    it('chama assertAcessoDoente antes de buscarPorId', async () => {
      mockDoenteService.buscarPorId.mockResolvedValue({ id: 'doente-1' });
      const callOrder: string[] = [];
      mockDoenteService.assertAcessoDoente.mockImplementation(async () => { callOrder.push('assert'); });
      mockDoenteService.buscarPorId.mockImplementation(async () => { callOrder.push('buscar'); return { id: 'doente-1' }; });

      await controller.buscarPorId('doente-1', { user: { sub: 'u1', role: 'medico' }, headers: {} } as any);

      expect(callOrder).toEqual(['assert', 'buscar']);
    });

    it('diz quais os medicamentos de alto risco (o telemóvel pede a dupla verificação antes de enviar)', async () => {
      mockDoenteService.assertAcessoDoente.mockResolvedValue(undefined);
      mockDoenteService.buscarPorId.mockResolvedValue({ id: 'doente-1', medicacoes: [{ id: 'm1', nome: 'Morfina' }, { id: 'm2', nome: 'Paracetamol' }] });
      const d = await controller.buscarPorId('doente-1', { user: { sub: 'u1', role: 'enfermeiro' }, headers: {} } as any);
      expect((d as { medicacoes: { altoRisco: boolean }[] }).medicacoes.map((m) => m.altoRisco)).toEqual([true, false]);
    });
  });

  // ── POST /doentes/admitir ─────────────────────────────────────────────────────

  describe('admitir()', () => {
    it('chama doenteService.admitir com dto e administrativoAdmissaoId', () => {
      const dto = {
        nome: 'João', dataNascimento: '1990-01-01',
        diagnosticoPrincipal: 'Pneumonia', camaId: 'cama-1',
      };
      mockDoenteService.admitir.mockResolvedValue({ id: 'doente-novo' });

      controller.admitir(dto as any, { user: { sub: 'admin-1' } } as any);

      expect(mockDoenteService.admitir).toHaveBeenCalledWith(
        expect.objectContaining({
          nome: 'João',
          administrativoAdmissaoId: 'admin-1',
        }),
      );
    });
  });

  // ── GET /doentes/export ───────────────────────────────────────────────────────

  describe('exportarCsv()', () => {
    it('chama doenteService.exportarCsv e envia resultado via res.send', async () => {
      const mockRes = { send: jest.fn() };
      mockDoenteService.exportarCsv.mockResolvedValue('Nome,NIF\nJoão,123');

      await controller.exportarCsv(mockRes as any, { user: { sub: 'u1', role: 'direcao' }, headers: {} } as any);

      expect(mockDoenteService.exportarCsv).toHaveBeenCalled();
      // SEC-09: exportar todos os doentes fica no trilho de acessos.
      expect(mockLeituras.registar).toHaveBeenCalledWith(expect.objectContaining({ utilizadorId: 'u1', entidadeTipo: 'doentes', entidadeId: null }));
      expect(mockRes.send).toHaveBeenCalledWith('Nome,NIF\nJoão,123');
    });
  });
});

describe('PATCH /doentes/:id/estado — só o médico', () => {
  it('o estado clínico é avaliação médica: @Roles só tem medico', () => {
    const papeis = Reflect.getMetadata(ROLES_KEY, DoenteController.prototype.atualizarEstado);
    expect(papeis).toEqual(['medico']);
  });
});
