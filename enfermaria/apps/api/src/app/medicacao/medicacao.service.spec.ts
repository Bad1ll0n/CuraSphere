import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException, ConflictException, BadRequestException } from '@nestjs/common';
import { MedicacaoService } from './medicacao.service';
import { PrismaService } from '../prisma/prisma.service';
import { NotificacoesService } from '../notificacoes/notificacoes.service';
import { RedisService } from '../redis/redis.service';
import { StewardshipService } from '../stewardship/stewardship.service';
import { TenantContextService } from '../prisma/tenant-context.service';
import { WebhooksService } from '../webhooks/webhooks.service';
import { AlertasService } from '../alertas/alertas.service';
import { CatalogoService } from '../catalogo/catalogo.service';
import { assinarQR } from './qr-assinatura';

const mockPrisma = {
  $transaction: jest.fn(),
  doente: { findUnique: jest.fn() },
  alergia: { findMany: jest.fn() },
  medicacao: {
    findMany: jest.fn(),
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
  },
  registoMedicacao: { create: jest.fn(), findMany: jest.fn(), count: jest.fn() },
  tarefa: { create: jest.fn() },
  perfusao: { findMany: jest.fn() },
  atribuicaoHorarioTurno: { findMany: jest.fn() },
};

const mockNotificacoes = {
  enviarParaUtilizador: jest.fn().mockResolvedValue(undefined),
  enviarParaUtilizadores: jest.fn().mockResolvedValue(undefined),
  enviarParaRole: jest.fn().mockResolvedValue(undefined),
  notificarRole: jest.fn().mockResolvedValue(undefined),
};

const mockAlertas = {
  criarAlerta: jest.fn().mockResolvedValue(undefined),
};

const mockRedis = {
  get: jest.fn().mockResolvedValue(null),
  set: jest.fn().mockResolvedValue('OK'),
  del: jest.fn().mockResolvedValue(1),
  incr: jest.fn().mockResolvedValue(1),
  expire: jest.fn().mockResolvedValue(1),
};

// PROD-05: catálogo com algumas DCIs (o resolvedor real é testado em catalogo-nacional.spec).
const mockCatalogo = {
  resolver: jest.fn(),
  dcis: jest.fn(),
};

const mockStewardship = {
  registarSeAntibiotico: jest.fn().mockResolvedValue(undefined),
};

describe('MedicacaoService', () => {
  let service: MedicacaoService;

  beforeEach(async () => {
    jest.resetAllMocks();
    mockPrisma.perfusao.findMany.mockResolvedValue([]);
    mockStewardship.registarSeAntibiotico.mockResolvedValue(undefined);
    mockCatalogo.resolver.mockResolvedValue(null);
    mockCatalogo.dcis.mockResolvedValue(['Paracetamol', 'Amoxicilina', 'Varfarina', 'Ácido acetilsalicílico', 'Omeprazol']);
    mockNotificacoes.enviarParaUtilizador.mockResolvedValue(undefined);
    mockNotificacoes.enviarParaUtilizadores.mockResolvedValue(undefined);
    mockNotificacoes.notificarRole.mockResolvedValue(undefined);
    mockNotificacoes.enviarParaRole.mockResolvedValue(undefined);
    mockAlertas.criarAlerta.mockResolvedValue(undefined);
    // Defaults para métodos que retornam arrays (usados com .map antes da transação)
    mockPrisma.medicacao.findMany.mockResolvedValue([]);
    mockPrisma.alergia.findMany.mockResolvedValue([]);
    mockPrisma.registoMedicacao.findMany.mockResolvedValue([]);
    mockPrisma.atribuicaoHorarioTurno.findMany.mockResolvedValue([]);
    mockRedis.get.mockResolvedValue(null);
    mockPrisma.$transaction.mockImplementation((arg: any) => {
      if (typeof arg === 'function') return arg(mockPrisma);
      return Promise.all(arg);
    });

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MedicacaoService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: NotificacoesService, useValue: mockNotificacoes },
        { provide: RedisService, useValue: mockRedis },
        { provide: StewardshipService, useValue: mockStewardship },
        { provide: TenantContextService, useValue: { tenantId: 'default', run: (_id: string, fn: () => unknown) => fn() } },
        { provide: WebhooksService, useValue: { dispatcharEvento: jest.fn().mockResolvedValue(undefined) } },
        { provide: AlertasService, useValue: mockAlertas },
        { provide: CatalogoService, useValue: mockCatalogo },
      ],
    }).compile();

    service = module.get<MedicacaoService>(MedicacaoService);
  });

  // ── prescrever() ─────────────────────────────────────────────────────────────

  describe('prescrever()', () => {
    const dadosBase = {
      doenteId: 'doente-1',
      nome: 'Paracetamol 1g',
      dose: '1g',
      via: 'oral',
      frequencia: '8/8h',
      prescritoPorId: 'medico-1',
    };

    it('lança NotFoundException quando doente não existe', async () => {
      mockPrisma.doente.findUnique.mockResolvedValue(null);

      await expect(service.prescrever(dadosBase)).rejects.toThrow(NotFoundException);
    });

    it('PROD-06: recusa prescrever sem avaliação de alergias (lista vazia não é "sem alergias")', async () => {
      mockPrisma.doente.findUnique.mockResolvedValueOnce({ id: 'doente-1', nome: 'João', avaliacaoAlergias: 'nao_avaliado' });
      mockPrisma.alergia.findMany.mockResolvedValue([]);
      mockPrisma.medicacao.findMany.mockResolvedValue([]);
      await expect(service.prescrever(dadosBase)).rejects.toThrow(/ALERGIAS_NAO_AVALIADAS/);
      expect(mockPrisma.medicacao.create).not.toHaveBeenCalled();
    });

    describe('QA-07/QA-08 — plausibilidade', () => {
      it('recusa dose ilegível', async () => {
        await expect(service.prescrever({ ...dadosBase, dose: 'abc' })).rejects.toThrow(/não é legível/);
      });
      it('recusa frequência não reconhecida', async () => {
        await expect(service.prescrever({ ...dadosBase, frequencia: 'quando apetecer' })).rejects.toThrow(/não reconhecida/);
      });
      it('em SOS exige intervalo mínimo', async () => {
        await expect(service.prescrever({ ...dadosBase, frequencia: 'SOS' })).rejects.toThrow(/intervalo mínimo/);
      });
      it('Morfina 1000 mg → 409 a pedir justificação', async () => {
        await expect(service.prescrever({ ...dadosBase, nome: 'Morfina', dose: '1000 mg', via: 'iv', frequencia: '4/4h' }))
          .rejects.toThrow(ConflictException);
      });
      it('override de dose sem justificação suficiente → 400', async () => {
        await expect(service.prescrever({ ...dadosBase, nome: 'Morfina', dose: '1000 mg', frequencia: '4/4h', forcarDoseAcimaMaximo: true, justificativaDose: 'curta' }))
          .rejects.toThrow(/justificação clínica/);
      });
      it('override justificado grava overrideDose e o motivo', async () => {
        mockPrisma.doente.findUnique.mockResolvedValue({ id: 'doente-1', nome: 'João' });
        mockPrisma.alergia.findMany.mockResolvedValue([]);
        mockPrisma.medicacao.findMany.mockResolvedValue([]);
        mockPrisma.medicacao.create.mockImplementation(({ data }: any) => Promise.resolve({ id: 'm1', ...data }));
        await service.prescrever({
          ...dadosBase, nome: 'Paracetamol', dose: '1 g', frequencia: '6x/dia',
          forcarDoseAcimaMaximo: true, justificativaDose: 'doente de 120 kg, protocolo da dor aguda aprovado',
        });
        expect(mockPrisma.medicacao.create).toHaveBeenCalledWith(expect.objectContaining({
          data: expect.objectContaining({ overrideDose: true, overrideDoseMotivo: expect.stringContaining('máximo diário de paracetamol') }),
        }));
      });
    });

    it('lança ConflictException quando medicamento coincide com alergia registada', async () => {
      mockPrisma.doente.findUnique.mockResolvedValue({ id: 'doente-1', nome: 'João' });
      mockPrisma.alergia.findMany.mockResolvedValue([
        { alergenio: 'paracetamol', severidade: 'moderada', doenteId: 'doente-1' },
      ]);

      await expect(service.prescrever(dadosBase)).rejects.toThrow(ConflictException);
    });

    // BA-03: com override as alergias continuam a ser consultadas — sem isso não há como
    // registar O QUE foi ultrapassado. (Antes o teste exigia o contrário.)
    it('consulta sempre as alergias, mesmo com forcarApesarDeAlergia=true', async () => {
      mockPrisma.doente.findUnique.mockResolvedValue({ id: 'doente-1', nome: 'João' });
      mockPrisma.alergia.findMany.mockResolvedValue([]);
      mockPrisma.medicacao.findMany.mockResolvedValue([]);
      mockPrisma.medicacao.create.mockResolvedValue({
        id: 'med-1', nome: 'Paracetamol 1g', prescritoPor: { id: 'medico-1', nome: 'Dr. Silva' },
      });

      const resultado = await service.prescrever({
        ...dadosBase,
        forcarApesarDeAlergia: true,
        justificativaOverride: 'Benefício clínico supera o risco documentado.',
      });

      expect(resultado.id).toBe('med-1');
      expect(mockPrisma.alergia.findMany).toHaveBeenCalled();
    });

    it('sem alergia real, forcar=true não marca override', async () => {
      mockPrisma.doente.findUnique.mockResolvedValue({ id: 'doente-1', nome: 'João' });
      mockPrisma.alergia.findMany.mockResolvedValue([]);
      mockPrisma.medicacao.findMany.mockResolvedValue([]);
      mockPrisma.medicacao.create.mockResolvedValue({ id: 'med-1', prescritoPor: {} });

      await service.prescrever({ ...dadosBase, forcarApesarDeAlergia: true });

      const chamada = mockPrisma.medicacao.create.mock.calls[0][0];
      expect(chamada.data.overrideAlergia).toBe(false);
      expect(mockAlertas.criarAlerta).not.toHaveBeenCalled();
    });

    it('cria medicação e devolve avisoInteracoes vazio quando sem interações', async () => {
      mockPrisma.doente.findUnique.mockResolvedValue({ id: 'doente-1', nome: 'João' });
      mockPrisma.alergia.findMany.mockResolvedValue([]);
      mockPrisma.medicacao.findMany.mockResolvedValue([]);
      mockPrisma.medicacao.create.mockResolvedValue({
        id: 'med-1', nome: 'Paracetamol 1g', prescritoPor: {},
      });

      const resultado = await service.prescrever(dadosBase);

      expect(resultado.id).toBe('med-1');
      expect(resultado.avisoInteracoes).toHaveLength(0);
    });

    it('detecta interação grave warfarina + aspirina', async () => {
      mockPrisma.doente.findUnique.mockResolvedValue({ id: 'doente-1', nome: 'João' });
      mockPrisma.alergia.findMany.mockResolvedValue([]);
      // Doente já tem Warfarina activa
      mockPrisma.medicacao.findMany.mockResolvedValue([{ nome: 'Warfarina 5mg' }]);
      mockPrisma.medicacao.create.mockResolvedValue({
        id: 'med-2', nome: 'Aspirina 100mg', prescritoPor: {},
      });

      // PROD-05: interacção grave da base determinística bloqueia; só passa com justificação.
      await expect(service.prescrever({ ...dadosBase, nome: 'Aspirina 100mg' })).rejects.toThrow(/INTERACAO: .*warfarina.*aspirina.*fonte:/i);
      await expect(service.prescrever({ ...dadosBase, nome: 'Aspirina 100mg', forcarInteracao: true, justificativaInteracao: 'curta' }))
        .rejects.toThrow(BadRequestException);

      const resultado = await service.prescrever({
        ...dadosBase, nome: 'Aspirina 100mg', forcarInteracao: true,
        justificativaInteracao: 'Síndrome coronária aguda — benefício supera o risco, INR vigiado diariamente',
      });
      expect(resultado.avisoInteracoes[0]).toMatchObject({ severidade: 'grave' });
      expect(resultado.fonteInteracoes).toMatchObject({ pares: expect.any(Number) });
      expect(mockPrisma.medicacao.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ overrideInteracao: true, overrideInteracaoMotivo: expect.stringContaining('warfarina+aspirina') }),
      }));
    });

    it('PROD-05: a mesma substância por outro nome é duplicação (Ben-u-ron com Paracetamol activo)', async () => {
      mockPrisma.doente.findUnique.mockResolvedValue({ id: 'doente-1', nome: 'João' });
      mockPrisma.alergia.findMany.mockResolvedValue([]);
      mockPrisma.medicacao.findMany.mockResolvedValue([{ id: 'm0', nome: 'Paracetamol 1 g', dci: null, dose: '1 g', via: 'oral', frequencia: '8/8h' }]);
      mockPrisma.medicacao.create.mockImplementation(({ data }: any) => Promise.resolve({ id: 'm1', ...data }));
      await expect(service.prescrever({ ...dadosBase, nome: 'Ben-u-ron', dose: '1 g' })).rejects.toThrow(/DUPLICACAO: Paracetamol já está prescrito/);
      const r: any = await service.prescrever({
        ...dadosBase, nome: 'Ben-u-ron', dose: '1 g', forcarDuplicacao: true,
        justificativaDuplicacao: 'Transição de via IV para oral, a anterior será suspensa hoje',
      });
      expect(r).toMatchObject({ dci: 'Paracetamol', overrideDuplicacao: true, foraCatalogo: true });
      expect(r.avisoForaCatalogo).toMatch(/não está no catálogo/);
    });

    it('PROD-05: escolhido do catálogo, a prescrição guarda DCI e ATC; texto livre pode exigir justificação', async () => {
      mockPrisma.doente.findUnique.mockResolvedValue({ id: 'doente-1', nome: 'João' });
      mockPrisma.alergia.findMany.mockResolvedValue([]);
      mockPrisma.medicacao.findMany.mockResolvedValue([]);
      mockPrisma.medicacao.create.mockImplementation(({ data }: any) => Promise.resolve({ id: 'm1', ...data }));
      mockCatalogo.resolver.mockResolvedValueOnce({ id: 'cat-1', dci: 'Omeprazol', codigoATC: 'A02BC01' });
      const r: any = await service.prescrever({ ...dadosBase, nome: 'Omeprazol 20 mg', dose: '20 mg', catalogoId: 'cat-1' });
      expect(r).toMatchObject({ catalogoId: 'cat-1', dci: 'Omeprazol', codigoATC: 'A02BC01', foraCatalogo: false, avisoForaCatalogo: null });

      process.env['PRESCRICAO_EXIGIR_CATALOGO'] = 'true';
      try {
        await expect(service.prescrever({ ...dadosBase, nome: 'Xarope caseiro', dose: '10 ml' })).rejects.toThrow(/FORA_CATALOGO/);
        const ok: any = await service.prescrever({ ...dadosBase, nome: 'Xarope caseiro', dose: '10 ml', justificacaoForaCatalogo: 'Manipulado da farmácia hospitalar' });
        expect(ok).toMatchObject({ foraCatalogo: true, justificacaoForaCatalogo: 'Manipulado da farmácia hospitalar' });
      } finally { delete process.env['PRESCRICAO_EXIGIR_CATALOGO']; }
    });

    // ── BA-03: o override de alergia é persistido, não descartado ────────────

    describe('override de alergia', () => {
      const alergiaPenicilina = [
        { id: 'alg-1', alergenio: 'Penicilina', severidade: 'grave', doenteId: 'doente-1' },
      ];
      const dadosAmoxi = { ...dadosBase, nome: 'Amoxicilina 500mg' };
      const justificacaoValida = 'Sem alternativa terapêutica; alergia antiga e ligeira, doente vigiado.';

      beforeEach(() => {
        mockPrisma.doente.findUnique.mockResolvedValue({ id: 'doente-1', nome: 'João' });
        mockPrisma.alergia.findMany.mockResolvedValue(alergiaPenicilina);
        mockPrisma.medicacao.findMany.mockResolvedValue([]);
        mockPrisma.medicacao.create.mockResolvedValue({ id: 'med-1', prescritoPor: {} });
      });

      it('bloqueia por classe farmacológica (penicilina → amoxicilina) sem override', async () => {
        await expect(service.prescrever(dadosAmoxi)).rejects.toThrow(ConflictException);
      });

      it('persiste overrideAlergia, motivo e alergénio nos dados criados', async () => {
        await service.prescrever({
          ...dadosAmoxi,
          forcarApesarDeAlergia: true,
          justificativaOverride: justificacaoValida,
        });

        const chamada = mockPrisma.medicacao.create.mock.calls[0][0];
        expect(chamada.data.overrideAlergia).toBe(true);
        expect(chamada.data.overrideMotivo).toContain(justificacaoValida);
        expect(chamada.data.overrideAlergenioId).toBe('alg-1');
        // Os campos de controlo continuam a não ir para a BD como colunas próprias.
        expect(chamada.data).not.toHaveProperty('forcarApesarDeAlergia');
        expect(chamada.data).not.toHaveProperty('justificativaOverride');
      });

      it('exige justificação com pelo menos 20 caracteres', async () => {
        await expect(
          service.prescrever({ ...dadosAmoxi, forcarApesarDeAlergia: true, justificativaOverride: 'porque sim' }),
        ).rejects.toThrow(BadRequestException);

        await expect(
          service.prescrever({ ...dadosAmoxi, forcarApesarDeAlergia: true }),
        ).rejects.toThrow(BadRequestException);
      });

      it('gera alerta clínico e notifica o farmacêutico', async () => {
        await service.prescrever({
          ...dadosAmoxi,
          forcarApesarDeAlergia: true,
          justificativaOverride: justificacaoValida,
        });

        expect(mockAlertas.criarAlerta).toHaveBeenCalledWith(
          'doente-1',
          'override_alergia',
          expect.stringContaining('Penicilina'),
          3,
        );
        expect(mockNotificacoes.enviarParaRole).toHaveBeenCalledWith(
          'farmaceutico',
          expect.stringContaining('Override de alergia'),
          expect.stringContaining('Amoxicilina'),
          expect.objectContaining({ tipo: 'override_alergia' }),
        );
      });
    });
  });

  // ── registarAdministracao() ──────────────────────────────────────────────────

  describe('registarAdministracao()', () => {
    const medAtiva = {
      id: 'med-1', ativo: true, doenteId: 'doente-1', nome: 'Paracetamol 1g',
      dose: '1g', via: 'oral', frequencia: 'SOS', overrideAlergia: false, registos: [],
      estadoValidacao: 'aprovada', assinadoEm: new Date(), // validada: QA-15 tem testes próprios
    };
    const base = { medicacaoId: 'med-1', doenteId: 'doente-1', administradoPorId: 'enf-1' };

    beforeEach(() => {
      mockPrisma.registoMedicacao.create.mockImplementation(({ data }: any) =>
        Promise.resolve({ id: 'reg-1', ...data, administradoPor: {}, medicacao: {} }),
      );
    });

    describe('QA-08 — SOS', () => {
      const agoraMenos = (min: number) => new Date(Date.now() - min * 60_000);
      it('recusa um SOS dentro do intervalo mínimo sem justificação (3 tomas em 9 s)', async () => {
        mockPrisma.medicacao.findUnique.mockResolvedValue({ ...medAtiva, intervaloMinimoH: 4, registos: [{ administradoEm: agoraMenos(1) }] });
        await expect(service.registarAdministracao({ ...base, atestadoPeloEnfermeiro: true })).rejects.toThrow(/SOS: última toma há 1 min/);
        expect(mockPrisma.registoMedicacao.create).not.toHaveBeenCalled();
      });
      it('SOS antigo sem intervalo definido usa 1 h', async () => {
        mockPrisma.medicacao.findUnique.mockResolvedValue({ ...medAtiva, registos: [{ administradoEm: agoraMenos(5) }] });
        await expect(service.registarAdministracao({ ...base, atestadoPeloEnfermeiro: true })).rejects.toThrow(/intervalo mínimo 1 h/);
      });
      it('com justificação, regista e guarda o porquê', async () => {
        mockPrisma.medicacao.findUnique.mockResolvedValue({ ...medAtiva, intervaloMinimoH: 4, registos: [{ administradoEm: agoraMenos(30) }] });
        await service.registarAdministracao({ ...base, atestadoPeloEnfermeiro: true, justificacaoSOS: 'dor 9/10, médico contactado' });
        expect(mockPrisma.registoMedicacao.create).toHaveBeenCalledWith(expect.objectContaining({
          data: expect.objectContaining({ justificacaoSOS: 'dor 9/10, médico contactado' }),
        }));
      });
      it('recusa acima do máximo de tomas em 24 h', async () => {
        mockPrisma.medicacao.findUnique.mockResolvedValue({ ...medAtiva, intervaloMinimoH: 1, maxDosesDia: 3, registos: [{ administradoEm: agoraMenos(300) }] });
        mockPrisma.registoMedicacao.count.mockResolvedValue(3);
        await expect(service.registarAdministracao({ ...base, atestadoPeloEnfermeiro: true })).rejects.toThrow(/3 tomas nas últimas 24 h \(máximo 3\)/);
      });
      it('fora do intervalo, administra normalmente', async () => {
        mockPrisma.medicacao.findUnique.mockResolvedValue({ ...medAtiva, intervaloMinimoH: 4, registos: [{ administradoEm: agoraMenos(300) }] });
        await expect(service.registarAdministracao({ ...base, atestadoPeloEnfermeiro: true })).resolves.toBeDefined();
      });
    });

    describe('PROD-16 — hora do ato (registo offline)', () => {
      const horasAtras = (h: number) => new Date(Date.now() - h * 3_600_000);
      it('guarda a hora do ATO declarada, não a da sincronização', async () => {
        mockPrisma.medicacao.findUnique.mockResolvedValue({ ...medAtiva, registos: [] });
        const ato = horasAtras(4.5);
        await service.registarAdministracao({ ...base, atestadoPeloEnfermeiro: true, ocorridoEm: ato.toISOString() });
        const { data } = mockPrisma.registoMedicacao.create.mock.calls[0][0];
        expect(data.administradoEm).toEqual(ato);
        expect(data.reavaliarDorAte === null || data.reavaliarDorAte === undefined || data.reavaliarDorAte <= new Date(ato.getTime() + 3_600_000)).toBe(true);
      });
      it('um registo diferido sem os 5 certos confirmados é recusado', async () => {
        mockPrisma.medicacao.findUnique.mockResolvedValue({ ...medAtiva, registos: [] });
        await expect(service.registarAdministracao({ ...base, ocorridoEm: horasAtras(2).toISOString() })).rejects.toThrow(/REGISTO_DIFERIDO/);
        expect(mockPrisma.registoMedicacao.create).not.toHaveBeenCalled();
      });
      it('recusa uma hora fora da janela (mais de 12 h)', async () => {
        await expect(service.registarAdministracao({ ...base, atestadoPeloEnfermeiro: true, ocorridoEm: horasAtras(13).toISOString() })).rejects.toThrow(/nota retrospetiva/);
      });
      it('a hora certa conta-se a partir do ATO — também contra uma toma registada depois dele', async () => {
        // Toma das 8/8h registada há 1,7 h (online); a de há 4,6 h chega depois (offline): 2,9 h entre elas.
        // (Era 1,75 → 2,85 h, na fronteira do arredondamento: os milissegundos entre as duas chamadas
        // a horasAtras decidiam se a mensagem dizia 2,8 ou 2,9 — o teste falhava de vez em quando.)
        mockPrisma.medicacao.findUnique.mockResolvedValue({ ...medAtiva, frequencia: '8/8h', registos: [{ administradoEm: horasAtras(1.7) }] });
        await expect(service.registarAdministracao({ ...base, atestadoPeloEnfermeiro: true, ocorridoEm: horasAtras(4.6).toISOString() }))
          .rejects.toThrow(/administração prematura.*outra administração a 2\.9h/);
      });
      it('SOS: o máximo em 24 h conta-se até à hora do ato', async () => {
        mockPrisma.medicacao.findUnique.mockResolvedValue({ ...medAtiva, maxDosesDia: 4, registos: [] });
        mockPrisma.registoMedicacao.count.mockResolvedValue(0);
        const ato = horasAtras(3);
        await service.registarAdministracao({ ...base, atestadoPeloEnfermeiro: true, ocorridoEm: ato.toISOString() });
        expect(mockPrisma.registoMedicacao.count.mock.calls[0][0].where.administradoEm).toEqual({ gte: new Date(ato.getTime() - 86_400_000), lte: ato });
      });
    });

    // BA-06: doenteId deixa de ser opcional.
    it('rejeita quando doenteId não é indicado', async () => {
      await expect(
        service.registarAdministracao({ medicacaoId: 'med-1', administradoPorId: 'enf-1' }),
      ).rejects.toThrow(BadRequestException);
      expect(mockPrisma.medicacao.findUnique).not.toHaveBeenCalled();
    });

    it('rejeita quando a medicação não pertence ao doente indicado', async () => {
      mockPrisma.medicacao.findUnique.mockResolvedValue(medAtiva);

      await expect(
        service.registarAdministracao({ ...base, doenteId: 'doente-OUTRO' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('lança NotFoundException quando medicação não existe', async () => {
      mockPrisma.medicacao.findUnique.mockResolvedValue(null);

      await expect(
        service.registarAdministracao({ ...base, medicacaoId: 'med-x' }),
      ).rejects.toThrow(NotFoundException);
    });

    it('lança NotFoundException quando medicação está descontinuada', async () => {
      mockPrisma.medicacao.findUnique.mockResolvedValue({ ...medAtiva, ativo: false });

      await expect(service.registarAdministracao(base)).rejects.toThrow(NotFoundException);
    });

    // BA-06: dose e via comparadas com o prescrito.
    it('rejeita dose diferente da prescrita', async () => {
      mockPrisma.medicacao.findUnique.mockResolvedValue(medAtiva);

      await expect(
        service.registarAdministracao({ ...base, dose: '2g' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejeita via diferente da prescrita', async () => {
      mockPrisma.medicacao.findUnique.mockResolvedValue(medAtiva);

      await expect(
        service.registarAdministracao({ ...base, via: 'endovenosa' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('aceita dose/via equivalentes ignorando espaços e acentuação', async () => {
      mockPrisma.medicacao.findUnique.mockResolvedValue(medAtiva);

      const r: any = await service.registarAdministracao({ ...base, dose: ' 1 g ', via: 'Oral' });
      expect(r.verificacao5Certas).toBe(true);
    });

    // BA-06/QA-03: verificacao5Certas passa a ser o resultado real.
    it('grava verificacao5Certas=true SÓ quando dose e via foram confirmadas', async () => {
      mockPrisma.medicacao.findUnique.mockResolvedValue(medAtiva);

      const r: any = await service.registarAdministracao({ ...base, dose: '1g', via: 'oral' });

      expect(r.verificacao5Certas).toBe(true);
      expect(r.certosVerificados).toEqual({
        doente: 'verificado', medicamento: 'verificado', dose: 'verificado',
        via: 'verificado', hora: 'verificado',
      });
    });

    it('grava verificacao5Certas=false quando dose e via não foram declaradas', async () => {
      mockPrisma.medicacao.findUnique.mockResolvedValue(medAtiva);

      const r: any = await service.registarAdministracao(base);

      expect(r.verificacao5Certas).toBe(false);
      expect(r.certosVerificados).toMatchObject({
        dose: 'nao_confirmado', via: 'nao_confirmado', doente: 'verificado',
      });
    });

    // A distinção que impede o registo de mentir: o enfermeiro percorreu a lista à
    // cabeceira, mas o sistema não comparou nada. Isso é uma atestação, e colapsá-la em
    // 'verificado' era exactamente o defeito original por outro caminho.
    it('atestação do enfermeiro NÃO conta como verificação do sistema', async () => {
      mockPrisma.medicacao.findUnique.mockResolvedValue(medAtiva);

      const r: any = await service.registarAdministracao({
        ...base,
        atestadoPeloEnfermeiro: true,
      });

      expect(r.verificacao5Certas).toBe(false);
      expect(r.certosVerificados).toMatchObject({ dose: 'atestado', via: 'atestado' });
    });

    it('a dose comparada vem da etiqueta assinada, não do que o cliente diz ter lido', async () => {
      // Se a etiqueta e a prescrição divergirem, a administração é recusada — é assim que
      // se apanha uma etiqueta impressa antes de uma alteração de dose.
      mockPrisma.medicacao.findUnique.mockResolvedValueOnce({
        id: 'med-1', doenteId: 'doente-1', nome: 'Paracetamol 1g', dose: '1g', via: 'oral',
      });
      const { qrPayload } = await service.gerarPayloadQR('med-1');
      mockPrisma.medicacao.findUnique.mockResolvedValue({ ...medAtiva, dose: '500mg' });

      await expect(
        service.registarAdministracao({ ...base, qrPayload }),
      ).rejects.toThrow(/dose incorrecta/i);
    });

    // BA-06: alergia verificada no momento da administração.
    it('bloqueia administração de fármaco com alergia documentada entretanto', async () => {
      mockPrisma.medicacao.findUnique.mockResolvedValue({ ...medAtiva, nome: 'Amoxicilina 500mg' });
      mockPrisma.alergia.findMany.mockResolvedValue([
        { id: 'alg-1', alergenio: 'Penicilina', severidade: 'grave' },
      ]);

      await expect(service.registarAdministracao(base)).rejects.toThrow(BadRequestException);
    });

    it('permite administrar quando a prescrição tem override de alergia registado', async () => {
      mockPrisma.medicacao.findUnique.mockResolvedValue({
        ...medAtiva, nome: 'Amoxicilina 500mg', overrideAlergia: true,
      });
      mockPrisma.alergia.findMany.mockResolvedValue([
        { id: 'alg-1', alergenio: 'Penicilina', severidade: 'grave' },
      ]);

      await expect(service.registarAdministracao(base)).resolves.toBeDefined();
    });
  });

  // ── descontinuar() ───────────────────────────────────────────────────────────

  describe('descontinuar() — QA-14', () => {
    const enf = { id: 'enf-1', role: 'enfermeiro' };
    const med = { id: 'med-1', nome: 'Metformina', ativo: true, doenteId: 'doente-1', prescritoPorId: 'med-pres' };

    it('lança NotFoundException quando medicação não existe', async () => {
      mockPrisma.medicacao.findUnique.mockResolvedValue(null);
      await expect(service.descontinuar('id-inexistente', enf, 'fim do tratamento')).rejects.toThrow(NotFoundException);
    });

    it('recusa descontinuar duas vezes', async () => {
      mockPrisma.medicacao.findUnique.mockResolvedValue({ ...med, ativo: false });
      await expect(service.descontinuar('med-1', enf, 'fim do tratamento')).rejects.toThrow(/já foi descontinuada/);
    });

    it('guarda quem descontinuou e porquê', async () => {
      mockPrisma.medicacao.findUnique.mockResolvedValue(med);
      mockPrisma.medicacao.update.mockResolvedValue({ id: 'med-1', ativo: false });
      await service.descontinuar('med-1', enf, '  reação adversa  ');
      expect(mockPrisma.medicacao.update).toHaveBeenCalledWith(expect.objectContaining({
        where: { id: 'med-1' },
        data: expect.objectContaining({ ativo: false, descontinuadoPorId: 'enf-1', motivoDescontinuacao: 'reação adversa' }),
      }));
    });

    it('enfermeiro descontinua → o prescritor recebe tarefa para confirmar', async () => {
      mockPrisma.medicacao.findUnique.mockResolvedValue(med);
      mockPrisma.medicacao.update.mockResolvedValue({ id: 'med-1', ativo: false });
      await service.descontinuar('med-1', enf, 'reação adversa');
      expect(mockPrisma.tarefa.create).toHaveBeenCalledWith({ data: expect.objectContaining({ responsavelId: 'med-pres', criadoPorId: 'enf-1', prioridade: 'alta' }) });
    });

    it('médico descontinua → sem tarefa', async () => {
      mockPrisma.medicacao.findUnique.mockResolvedValue(med);
      mockPrisma.medicacao.update.mockResolvedValue({ id: 'med-1', ativo: false });
      await service.descontinuar('med-1', { id: 'med-2', role: 'medico' }, 'fim do tratamento');
      expect(mockPrisma.tarefa.create).not.toHaveBeenCalled();
    });
  });

  // ── verificarInteracoes() ────────────────────────────────────────────────────

  describe('verificarInteracoes()', () => {
    it('devolve array vazio quando não há medicações ativas', async () => {
      mockPrisma.medicacao.findMany.mockResolvedValue([]);

      const resultado = await service.verificarInteracoes('doente-1', 'Aspirina 100mg');

      expect(resultado).toHaveLength(0);
    });

    it('detecta interação tramadol + sertralina (síndrome serotonérgica)', async () => {
      mockPrisma.medicacao.findMany.mockResolvedValue([{ nome: 'Sertralina 50mg' }]);

      const resultado = await service.verificarInteracoes('doente-1', 'Tramadol 50mg');

      expect(resultado.length).toBeGreaterThan(0);
      expect(resultado[0]).toMatchObject({ severidade: 'grave' });
    });
  });

  // ── verificar5Certos() ────────────────────────────────────────────────────────

  describe('verificar5Certos()', () => {
    const medAtiva = {
      id: 'med-1', doenteId: 'doente-1', nome: 'Paracetamol 1g', dose: '1g', via: 'oral',
      frequencia: '8/8h', ativo: true, overrideAlergia: false,
      registos: [],
    };

    /** Payload assinado pelo servidor, como o cliente o receberia de `gerarPayloadQR`. */
    const payloadAssinado = async (medicacaoId = 'med-1', doenteId = 'doente-1') => {
      mockPrisma.medicacao.findUnique.mockResolvedValueOnce({
        id: medicacaoId, doenteId, nome: 'Paracetamol 1g', dose: '1g', via: 'oral',
      });
      const { qrPayload } = await service.gerarPayloadQR(medicacaoId);
      return qrPayload;
    };

    it('devolve valido=true quando os CINCO certos são confirmados', async () => {
      const qr = await payloadAssinado();
      // Uma administração anterior há 9h torna a janela de 8/8h verificável. Sem ela, a
      // hora certa não é confirmável e o resultado não pode ser 'válido'.
      mockPrisma.medicacao.findUnique.mockResolvedValue({
        ...medAtiva,
        registos: [{ administradoEm: new Date(Date.now() - 9 * 3_600_000) }],
      });

      const r = await service.verificar5Certos(qr, 'doente-1');

      expect(r.valido).toBe(true);
      expect(r.falhas).toHaveLength(0);
      expect(r.porVerificar).toHaveLength(0);
      expect(r.certos.map(c => c.estado)).toEqual(['ok', 'ok', 'ok', 'ok', 'ok']);
      expect(r.medicacao!.nome).toBe('Paracetamol 1g');
    });

    // MB-04: o defeito central. Dose e via nunca eram avaliadas e o ecrã pintava-as a
    // verde na mesma, porque só recebia a lista de falhas.
    it('os cinco certos vêm SEMPRE com estado explícito, nunca por omissão', async () => {
      const qr = await payloadAssinado();
      mockPrisma.medicacao.findUnique.mockResolvedValue(medAtiva);

      const r = await service.verificar5Certos(qr, 'doente-1');

      expect(r.certos).toHaveLength(5);
      expect(r.certos.map(c => c.certo)).toEqual([
        'Doente certo', 'Medicamento certo', 'Dose certa', 'Via certa', 'Hora certa',
      ]);
      expect(r.certos.every(c => ['ok', 'falha', 'nao_verificado'].includes(c.estado))).toBe(true);
    });

    it('não dá por válido quando um certo fica por verificar', async () => {
      const qr = await payloadAssinado();
      mockPrisma.medicacao.findUnique.mockResolvedValue(medAtiva); // sem administração anterior

      const r = await service.verificar5Certos(qr, 'doente-1');

      expect(r.valido).toBe(false);
      expect(r.falhas).toHaveLength(0); // nada falhou — apenas não foi tudo confirmado
      expect(r.porVerificar).toContain('Hora certa');
    });

    it('apanha uma etiqueta impressa antes de uma alteração de dose', async () => {
      const qr = await payloadAssinado(); // etiqueta emitida com dose '1g'
      mockPrisma.medicacao.findUnique.mockResolvedValue({
        ...medAtiva,
        dose: '500mg', // a prescrição mudou depois de a etiqueta ser impressa
        registos: [{ administradoEm: new Date(Date.now() - 9 * 3_600_000) }],
      });

      const r = await service.verificar5Certos(qr, 'doente-1');

      expect(r.valido).toBe(false);
      const dose = r.certos.find(c => c.certo === 'Dose certa')!;
      expect(dose.estado).toBe('falha');
      expect(dose.motivo).toContain('500mg');
    });

    it('uma etiqueta antiga sem dose/via fica por verificar, não confirmada', async () => {
      // Etiqueta do formato anterior, sem dose nem via impressas.
      const corpo = Buffer.from(
        JSON.stringify({ medicacaoId: 'med-1', doenteId: 'doente-1' }),
      ).toString('base64url');
      const assinatura = assinarQR(corpo);
      mockPrisma.medicacao.findUnique.mockResolvedValue(medAtiva);

      const r = await service.verificar5Certos(`${corpo}.${assinatura}`, 'doente-1');

      expect(r.certos.find(c => c.certo === 'Dose certa')!.estado).toBe('nao_verificado');
      expect(r.certos.find(c => c.certo === 'Via certa')!.estado).toBe('nao_verificado');
      expect(r.valido).toBe(false);
    });

    it('etiqueta ilegível deixa os CINCO por verificar, não um deles em falha', async () => {
      const r = await service.verificar5Certos('não é json', 'doente-1');

      expect(r.erroEtiqueta).toBeTruthy();
      expect(r.certos.every(c => c.estado === 'nao_verificado')).toBe(true);
      expect(r.valido).toBe(false);
    });

    // QA-03: o doente certo passa a ser conferido contra a BD, não contra o próprio QR.
    it('falha no Certo 1 quando a medicação não é do doente à cabeceira', async () => {
      const qr = await payloadAssinado();
      mockPrisma.medicacao.findUnique.mockResolvedValue(medAtiva);

      const r = await service.verificar5Certos(qr, 'doente-OUTRO');

      expect(r.valido).toBe(false);
      expect(r.falhas.some(f => f.certo === 'Doente certo')).toBe(true);
    });

    it('rejeita QR não assinado (JSON simples fabricado pelo cliente)', async () => {
      const r = await service.verificar5Certos(
        JSON.stringify({ medicacaoId: 'med-1', doenteId: 'doente-1' }),
        'doente-1',
      );

      expect(r.valido).toBe(false);
      expect(r.medicacao).toBeNull();
      expect(r.falhas[0].certo).toBe('QR');
    });

    it('rejeita QR com assinatura adulterada', async () => {
      const qr = await payloadAssinado();
      const [corpo] = qr.split('.');
      const adulterado = `${corpo}.assinaturaFalsa`;

      const r = await service.verificar5Certos(adulterado, 'doente-1');

      expect(r.valido).toBe(false);
      expect(r.falhas[0].certo).toBe('QR');
    });

    it('rejeita QR cujo corpo foi trocado mantendo a assinatura antiga', async () => {
      const qr = await payloadAssinado();
      const [, assinatura] = qr.split('.');
      const outroCorpo = Buffer.from(
        JSON.stringify({ medicacaoId: 'med-FALSA', doenteId: 'doente-1' }),
      ).toString('base64url');

      const r = await service.verificar5Certos(`${outroCorpo}.${assinatura}`, 'doente-1');

      expect(r.valido).toBe(false);
      expect(r.falhas[0].certo).toBe('QR');
    });

    it('falha no Certo 2 quando medicação está inactiva', async () => {
      const qr = await payloadAssinado();
      mockPrisma.medicacao.findUnique.mockResolvedValue({ ...medAtiva, ativo: false });

      const r = await service.verificar5Certos(qr, 'doente-1');

      expect(r.valido).toBe(false);
      expect(r.falhas.some(f => f.certo === 'Medicamento certo')).toBe(true);
    });

    it('assinala alergia documentada como falha do Certo 2', async () => {
      const qr = await payloadAssinado();
      mockPrisma.medicacao.findUnique.mockResolvedValue({ ...medAtiva, nome: 'Amoxicilina 500mg' });
      mockPrisma.alergia.findMany.mockResolvedValue([
        { id: 'alg-1', alergenio: 'Penicilina', severidade: 'grave' },
      ]);

      const r = await service.verificar5Certos(qr, 'doente-1');

      expect(r.valido).toBe(false);
      expect(r.falhas.some(f => f.motivo.includes('Alergia'))).toBe(true);
    });

    it('falha no Certo 5 quando administração é prematura', async () => {
      const qr = await payloadAssinado();
      const ultimaAdm = new Date(Date.now() - 2 * 3_600_000); // há 2h (cedo para 8/8h com 1h tolerância)
      mockPrisma.medicacao.findUnique.mockResolvedValue({
        ...medAtiva,
        registos: [{ administradoEm: ultimaAdm }],
      });

      const r = await service.verificar5Certos(qr, 'doente-1');

      expect(r.valido).toBe(false);
      expect(r.falhas.some(f => f.certo === 'Hora certa')).toBe(true);
    });

    it('devolve valido=false e medicacao=null quando o QR é lixo', async () => {
      const r = await service.verificar5Certos('não é json', 'doente-1');

      expect(r.valido).toBe(false);
      expect(r.medicacao).toBeNull();
    });

    it('devolve valido=false quando medicação não existe na BD', async () => {
      const qr = await payloadAssinado();
      mockPrisma.medicacao.findUnique.mockResolvedValue(null);

      const r = await service.verificar5Certos(qr, 'doente-1');

      expect(r.valido).toBe(false);
      expect(r.falhas.some(f => f.certo === 'Medicamento certo')).toBe(true);
    });
  });
  // BE-04 (revisão da equipa, 14/12): a cópia antiga da regra de turno usava a hora do servidor
  // (UTC) e fronteiras às 16:30/23:30 — às 08:10 de Lisboa, em julho, o MAR devolvia a noite.
  describe('mar() — turno pela regra única, na hora de Lisboa (BE-04)', () => {
    afterEach(() => jest.useRealTimers());
    const filtroDoPedido = () => mockPrisma.atribuicaoHorarioTurno.findMany.mock.calls[0][0].where.horarioTurno.OR;

    it('08:10 de Lisboa em julho (07:10 UTC): manhã do dia, mais a noite que está a sair', async () => {
      jest.useFakeTimers({ now: new Date('2026-07-15T07:10:00Z'), doNotFake: ['nextTick', 'setImmediate'] });
      await service.mar('enf-1');
      const janelas = filtroDoPedido();
      expect(janelas.map((j: any) => j.tipo)).toEqual(['manha', 'noite']);
      expect(janelas[0].data.gte.toISOString().slice(0, 10)).toBe('2026-07-15');
      expect(janelas[1].data.gte.toISOString().slice(0, 10)).toBe('2026-07-14');
    });

    it('23:40 de Lisboa em janeiro: ainda a tarde (acaba às 24:00), não a noite', async () => {
      jest.useFakeTimers({ now: new Date('2026-01-15T23:40:00Z'), doNotFake: ['nextTick', 'setImmediate'] });
      await service.mar('enf-1');
      expect(filtroDoPedido().map((j: any) => j.tipo)).toEqual(['tarde']);
    });
  });

  // UX-07: o MAR diz a que horas — tomas planeadas com o estado, não só "2x/dia".
  describe('mar() — tomas planeadas com estado (UX-07)', () => {
    afterEach(() => jest.useRealTimers());

    it('q12h às 16:30 de Lisboa (inverno): a das 08:00 dada, a das 20:00 devida; SOS sem tomas', async () => {
      jest.useFakeTimers({ now: new Date('2026-12-17T16:30:00Z'), doNotFake: ['nextTick', 'setImmediate'] });
      mockPrisma.atribuicaoHorarioTurno.findMany.mockResolvedValue([{ doenteId: 'd1' }]);
      mockPrisma.medicacao.findMany.mockResolvedValue([
        { id: 'm1', nome: 'Furosemida', frequencia: '12/12h', iniciadoEm: new Date('2026-12-10T08:00:00Z'), registos: [] },
        { id: 'm2', nome: 'Paracetamol', frequencia: 'SOS', iniciadoEm: new Date('2026-12-10T08:00:00Z'), registos: [] },
      ]);
      mockPrisma.registoMedicacao.findMany.mockResolvedValue([{ medicacaoId: 'm1', administradoEm: new Date('2026-12-17T08:10:00Z') }]);

      const r: any[] = await service.mar('enf-1');

      // janela 12:30–00:30: as 08:00 ficam fora, as 20:00 dentro (devida)
      expect(r[0].tomas).toEqual([{ hora: new Date('2026-12-17T20:00:00Z'), estado: 'devida' }]);
      expect(r[1].tomas).toEqual([]);
      const filtro = mockPrisma.registoMedicacao.findMany.mock.calls.at(-1)[0].where;
      expect(filtro).toMatchObject({ medicacaoId: { in: ['m1', 'm2'] }, naoAdministrada: false });
    });

    it('q6h às 16:30: a das 14:00 sem registo fica em atraso', async () => {
      jest.useFakeTimers({ now: new Date('2026-12-17T16:30:00Z'), doNotFake: ['nextTick', 'setImmediate'] });
      mockPrisma.atribuicaoHorarioTurno.findMany.mockResolvedValue([{ doenteId: 'd1' }]);
      mockPrisma.medicacao.findMany.mockResolvedValue([
        { id: 'm1', nome: 'Amoxicilina', frequencia: '6/6h', iniciadoEm: new Date('2026-12-10T08:00:00Z'), registos: [] },
      ]);
      mockPrisma.registoMedicacao.findMany.mockResolvedValue([]);

      const r: any[] = await service.mar('enf-1');

      expect(r[0].tomas.map((t: any) => [t.hora.toISOString().slice(11, 16), t.estado]))
        .toEqual([['14:00', 'em_atraso'], ['20:00', 'devida']]);
    });
  });

  // UX-08: a fila do farmacêutico por prioridade e antiguidade, e o contexto para validar.
  describe('validação farmacêutica (UX-08)', () => {
    const h = (iso: string) => new Date(iso);

    it('ordena: antimicrobiano > alto risco > 1.ª dose por dar; depois a mais antiga primeiro', async () => {
      jest.useFakeTimers({ now: h('2026-12-17T16:00:00Z'), doNotFake: ['nextTick', 'setImmediate'] });
      mockPrisma.medicacao.findMany.mockResolvedValue([
        { id: 'para-velho', nome: 'Paracetamol 1 g', iniciadoEm: h('2026-12-16T08:00:00Z'), _count: { registos: 2 } },
        { id: 'para-novo', nome: 'Paracetamol 1 g', iniciadoEm: h('2026-12-17T15:00:00Z'), _count: { registos: 0 } },
        { id: 'mero', nome: 'Meropenem 1 g', iniciadoEm: h('2026-12-16T08:00:00Z'), _count: { registos: 1 } },
        { id: 'hep', nome: 'Heparina 5000 UI', iniciadoEm: h('2026-12-17T10:00:00Z'), _count: { registos: 0 } },
      ]);
      const r = await service.pendentesValidacao();
      jest.useRealTimers();
      expect(r.map((x) => x.id)).toEqual(['mero', 'hep', 'para-novo', 'para-velho']);
      expect(r[0]).toMatchObject({ esperaMin: 32 * 60, prioridade: { antimicrobiano: true, altoRisco: false, primeiraDosePorDar: false } });
      expect(r[0]).not.toHaveProperty('_count');
    });

    it('contexto: conflito de alergia, interação, duplicação e TFG sem creatinina = null', async () => {
      mockPrisma.medicacao.findFirst.mockResolvedValue({
        id: 'm1', nome: 'Ibuprofeno 400 mg', dose: '400 mg', via: 'oral', frequencia: '8/8h', indicacao: 'dor', duracaoDias: 5,
        dataFimPrevista: null, iniciadoEm: h('2026-12-17T08:00:00Z'), maxDosesDia: null, estadoValidacao: null,
        prescritoPor: { nome: 'Dr. X' },
        doente: { id: 'd1', nome: 'Ana', numeroProcesso: 'CEN-01', dataNascimento: h('1944-03-12T00:00:00Z'), sexo: 'feminino', pesoReferenciaKg: 60,
          alergias: [{ alergenio: 'Ibuprofeno', severidade: 'grave' }] },
      });
      mockPrisma.medicacao.findMany.mockResolvedValue([
        { id: 'm2', nome: 'Varfarina 5 mg', dose: '5 mg', via: 'oral', frequencia: '1x/dia', estadoValidacao: 'aprovada' },
        { id: 'm3', nome: 'Ibuprofeno 600 mg', dose: '600 mg', via: 'oral', frequencia: '12/12h', estadoValidacao: 'aprovada' },
      ]);
      mockPrisma.doente.findUnique.mockResolvedValue(null); // sem creatinina (resultadoAnalise ausente) → TFG null
      const c = await service.contextoValidacao('m1');
      expect(c.conflitoAlergia).toBe('Ibuprofeno');
      expect(c.duplicacoes).toEqual(['Ibuprofeno 600 mg']);
      expect(c.interacoes.length).toBeGreaterThan(0);
      expect(c.renal).toBeNull();
      expect(c.doente).toMatchObject({ idade: 82, pesoKg: 60, numeroProcesso: 'CEN-01' });
    });

    it('validar com nota guarda a nota', async () => {
      mockPrisma.medicacao.updateMany.mockResolvedValue({ count: 1 });
      mockPrisma.medicacao.findUnique.mockResolvedValue({ id: 'm1' });
      await service.validarPrescricao('m1', 'farm-1', '  ajustar à TFG amanhã  ');
      expect(mockPrisma.medicacao.updateMany.mock.calls.at(-1)[0].data).toMatchObject({ estadoValidacao: 'aprovada', notaValidacao: 'ajustar à TFG amanhã' });
    });
  });
});
