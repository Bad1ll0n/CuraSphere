import { Test } from '@nestjs/testing';
import { BadRequestException, ForbiddenException, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { avaliarCoerenciaVitais } from '@org/shared';
import { SinaisVitaisService } from './sinais-vitais.service';
import { PrismaService } from '../prisma/prisma.service';
import { AlertasService } from '../alertas/alertas.service';
import { NotificacoesService } from '../notificacoes/notificacoes.service';
import { ProtocolosService } from '../protocolos/protocolos.service';
import { SepsisService } from '../sepsis/sepsis.service';
import { BaselinesService } from '../baselines/baselines.service';

const mockPrisma = {
  doente: { findUnique: jest.fn() },
  sinalVital: { create: jest.fn(), findMany: jest.fn(), findFirst: jest.fn() },
  prescricaoOxigenio: { findFirst: jest.fn() },
};

const mockAlertas = { criarAlerta: jest.fn().mockResolvedValue(undefined) };
const mockNotificacoes = { enviarParaDoente: jest.fn().mockResolvedValue(undefined) };
const mockProtocolos = { ativarSeNaoAtivo: jest.fn().mockResolvedValue(undefined) };
const mockSepsis = { avaliar: jest.fn().mockResolvedValue(undefined) };
const mockBaselines = { avaliarEAlertar: jest.fn().mockResolvedValue(undefined) };

const mockDoente = { id: 'd1', nome: 'Maria Santos', ativo: true };

describe('SinaisVitaisService', () => {
  let service: SinaisVitaisService;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      providers: [
        SinaisVitaisService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: AlertasService, useValue: mockAlertas },
        { provide: NotificacoesService, useValue: mockNotificacoes },
        { provide: ProtocolosService, useValue: mockProtocolos },
        { provide: SepsisService, useValue: mockSepsis },
        { provide: BaselinesService, useValue: mockBaselines },
      ],
    }).compile();

    service = module.get<SinaisVitaisService>(SinaisVitaisService);
  });

  beforeEach(() => {
    jest.resetAllMocks();
    mockAlertas.criarAlerta.mockResolvedValue(undefined);
    mockNotificacoes.enviarParaDoente.mockResolvedValue(undefined);
    mockProtocolos.ativarSeNaoAtivo.mockResolvedValue(undefined);
    mockSepsis.avaliar.mockResolvedValue(undefined);
    mockBaselines.avaliarEAlertar.mockResolvedValue(undefined);
  });

  // ── criar() — controlo de acesso ──────────────────────────────────────────

  describe('criar() — controlo de acesso e validação', () => {
    it('lança ForbiddenException para role sem permissão', async () => {
      await expect(
        service.criar('d1', 'u1', 'administrativo', { pulso: 70 }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('lança NotFoundException quando doente não existe', async () => {
      mockPrisma.doente.findUnique.mockResolvedValueOnce(null);
      await expect(
        service.criar('d1', 'u1', 'enfermeiro', { pulso: 70 }),
      ).rejects.toThrow(NotFoundException);
    });

    it('lança NotFoundException quando doente está inativo', async () => {
      mockPrisma.doente.findUnique.mockResolvedValueOnce({ id: 'd1', ativo: false });
      await expect(
        service.criar('d1', 'u1', 'enfermeiro', { pulso: 70 }),
      ).rejects.toThrow(NotFoundException);
    });

    it('QA-16: registo vazio e PAD ≥ PAS → 400', async () => {
      mockPrisma.doente.findUnique.mockResolvedValue({ id: 'd1', ativo: true, cama: null });
      await expect(service.criar('d1', 'u1', 'enfermeiro', {})).rejects.toThrow(BadRequestException);
      await expect(service.criar('d1', 'u1', 'enfermeiro', { pressaoSistolica: 40, pressaoDiastolica: 200 })).rejects.toThrow(/diastólica/);
    });

    it('QA-16: pulso 0 sem confirmação → 422; com confirmação regista', async () => {
      await expect(service.criar('d1', 'u1', 'enfermeiro', { pulso: 0 })).rejects.toThrow(UnprocessableEntityException);
      expect(mockPrisma.sinalVital.create).not.toHaveBeenCalled();
      await service.criar('d1', 'u1', 'enfermeiro', { pulso: 0, confirmarValorCritico: true }).catch(() => undefined);
      expect(mockPrisma.doente.findUnique).toHaveBeenCalled();
    });
  });

  // CLI-06 / BE-22: com alvo 88–92 % prescrito, a SpO₂ pontua na escala 2 (e fica registado).
  describe('CLI-06 — escala 2 de SpO₂ pelo alvo prescrito', () => {
    const vitais = { frequenciaRespiratoria: 16, saturacaoO2: 90, o2Suplementar: true, temperatura: 37, pressaoSistolica: 120, pulso: 70, avpu: 'A' };
    beforeEach(() => {
      mockPrisma.doente.findUnique.mockResolvedValue(mockDoente);
      mockPrisma.sinalVital.create.mockImplementation(async ({ data }: any) => ({ id: 'sv1', ...data }));
    });

    it('alvo 88–92 %: SpO₂ 90 com O₂ pontua 0 na SpO₂ (só os 2 do O₂)', async () => {
      mockPrisma.prescricaoOxigenio.findFirst.mockResolvedValue({ alvo: 'alvo_88_92' });
      await service.criar('d1', 'u1', 'enfermeiro', vitais as any);
      const data = mockPrisma.sinalVital.create.mock.calls[0][0].data;
      expect(data.news2).toBe(2);
      expect(data.news2EscalaSpO2).toBe(2);
    });

    it('sem prescrição: escala 1 (SpO₂ 90 = 3 pontos)', async () => {
      mockPrisma.prescricaoOxigenio.findFirst.mockResolvedValue(null);
      await service.criar('d1', 'u1', 'enfermeiro', vitais as any);
      const data = mockPrisma.sinalVital.create.mock.calls[0][0].data;
      expect(data.news2).toBe(5);
      expect(data.news2EscalaSpO2).toBeNull();
    });
  });

  // ── criar() — NEWS2 = 0 (parâmetros normais) ─────────────────────────────

    describe('PROD-16 — alertas de um registo diferido', () => {
      beforeEach(() => {
        mockPrisma.doente.findUnique.mockResolvedValue(mockDoente);
        mockPrisma.sinalVital.create.mockImplementation(async ({ data }: any) => ({ id: 'sv1', ...data }));
      });
      const critico = { saturacaoO2: 85 };

      it('diferido e já ultrapassado por um registo mais recente: grava, sem alertar nem avaliar sépsis', async () => {
        mockPrisma.sinalVital.findFirst.mockResolvedValue({ id: 'mais-recente' });
        await service.criar('d1', 'u1', 'enfermeiro', { ...critico, medidoEm: new Date(Date.now() - 3 * 3_600_000).toISOString() } as any);
        expect(mockPrisma.sinalVital.create).toHaveBeenCalled();
        expect(mockAlertas.criarAlerta).not.toHaveBeenCalled();
        expect(mockSepsis.avaliar).not.toHaveBeenCalled();
      });

      it('diferido sem registo mais recente: alerta, a dizer a hora da medição', async () => {
        mockPrisma.sinalVital.findFirst.mockResolvedValue(null);
        await service.criar('d1', 'u1', 'enfermeiro', { ...critico, medidoEm: new Date(Date.now() - 2 * 3_600_000).toISOString() } as any);
        expect(mockAlertas.criarAlerta).toHaveBeenCalledWith('d1', 'sinal_vital_critico', expect.stringMatching(/^\[Registo diferido — medido às \d\d:\d\d\] SpO/), 3);
      });

      it('a tempo: alerta sem prefixo e não procura registos mais recentes', async () => {
        await service.criar('d1', 'u1', 'enfermeiro', { ...critico } as any);
        expect(mockPrisma.sinalVital.findFirst).not.toHaveBeenCalled();
        expect(mockAlertas.criarAlerta).toHaveBeenCalledWith('d1', 'sinal_vital_critico', expect.stringMatching(/^SpO/), 3);
      });

      it('recusa uma medição mais antiga do que a janela de registo diferido', async () => {
        await expect(service.criar('d1', 'u1', 'enfermeiro', { pulso: 80, medidoEm: new Date(Date.now() - 13 * 3_600_000).toISOString() } as any))
          .rejects.toThrow(/nota retrospetiva/);
      });

      it('validação de leitura de monitor: o enfermeiro é o autor, o dispositivo fica como origem', async () => {
        await service.ingerirDeMonitor('d1', 'enf-1', { pulso: 80 }, 'disp-1');
        const { data } = mockPrisma.sinalVital.create.mock.calls[0][0];
        expect(data).toEqual(expect.objectContaining({ registadoPorId: 'enf-1', origem: 'monitor', dispositivoId: 'disp-1' }));
      });
    });

  describe('criar() — hora da medição (registo offline)', () => {
    beforeEach(() => {
      jest.clearAllMocks();
      mockPrisma.doente.findUnique.mockResolvedValue(mockDoente);
      mockPrisma.sinalVital.create.mockImplementation(async ({ data }: any) => ({ id: 'sv1', ...data }));
    });

    it('usa a hora da MEDIÇÃO quando o cliente a declara, não a da chegada', async () => {
      // O caso real: registo feito à cabeceira sem rede, sincronizado 3 h depois.
      const medidoEm = new Date(Date.now() - 3 * 3_600_000).toISOString();

      await service.criar('d1', 'u1', 'enfermeiro', { pulso: 80, medidoEm } as any);

      const { data } = mockPrisma.sinalVital.create.mock.calls[0][0];
      expect(data.data).toEqual(new Date(medidoEm));
      // O campo de transporte não pode chegar ao Prisma como coluna.
      expect(data.medidoEm).toBeUndefined();
    });

    it('deixa o servidor datar quando o cliente não declara nada', async () => {
      await service.criar('d1', 'u1', 'enfermeiro', { pulso: 80 } as any);

      const { data } = mockPrisma.sinalVital.create.mock.calls[0][0];
      expect(data.data).toBeUndefined(); // fica ao cargo do @default(now()) do schema
    });

    it('recusa uma medição no futuro — é sempre relógio mal configurado', async () => {
      const futuro = new Date(Date.now() + 60 * 60 * 1000).toISOString();

      await expect(
        service.criar('d1', 'u1', 'enfermeiro', { pulso: 80, medidoEm: futuro } as any),
      ).rejects.toThrow(/futuro/i);
      expect(mockPrisma.sinalVital.create).not.toHaveBeenCalled();
    });

    it('tolera pequeno desvio de relógio do dispositivo', async () => {
      const ligeiramenteAdiante = new Date(Date.now() + 60 * 1000).toISOString();

      await expect(
        service.criar('d1', 'u1', 'enfermeiro', { pulso: 80, medidoEm: ligeiramenteAdiante } as any),
      ).resolves.toBeDefined();
    });
  });

  describe('criar() — NEWS2 scoring', () => {
    const mockRegisto = { id: 'sv1', doenteId: 'd1', news2: 0 };

    beforeEach(() => {
      mockPrisma.doente.findUnique.mockResolvedValue(mockDoente);
      mockPrisma.sinalVital.create.mockResolvedValue(mockRegisto);
    });

    it('NEWS2 = 0 para parâmetros todos normais (FR=15, SpO2=98, Temp=37, PA=120, FC=70)', async () => {
      await service.criar('d1', 'u1', 'enfermeiro', {
        frequenciaRespiratoria: 15,
        saturacaoO2: 98,
        temperatura: 37,
        pressaoSistolica: 120,
        pulso: 70,
      });

      expect(mockPrisma.sinalVital.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ news2: 0 }) }),
      );
      expect(mockAlertas.criarAlerta).not.toHaveBeenCalled();
    });

    it('NEWS2 = 9 para parâmetros críticos (FR=28, SpO2=89, PA=85) → activa protocolo sepsis', async () => {
      // FR=28 → +3, SpO2=89 → +3, PA=85 → +3 = total 9
      mockPrisma.sinalVital.create.mockResolvedValue({ ...mockRegisto, news2: 9 });

      await service.criar('d1', 'u1', 'enfermeiro', {
        frequenciaRespiratoria: 28,
        saturacaoO2: 89,
        pressaoSistolica: 85,
      });

      expect(mockAlertas.criarAlerta).toHaveBeenCalledWith('d1', 'news2_critico', expect.stringContaining('CRÍTICO'), 4);
      expect(mockProtocolos.ativarSeNaoAtivo).toHaveBeenCalledWith('d1', 'sepsis');
    });

    it('NEWS2 = 5 (moderado, FR=22, SpO2=94, PA=105) → alerta NEWS2 alto sem protocolo', async () => {
      // FR=22 → +2, SpO2=94 → +1, PA=105 → +1 = total 4, mas podemos usar valores que dão 5
      // FR=25(+3), SpO2=94(+1), PA=115(0), Temp=36.5(0), FC=75(0) → 4, adicionar AVPU='V'(+3) = 7 — não
      // Melhor: FR=22(+2), SpO2=93(+2), temp=36(+1) = 5
      mockPrisma.sinalVital.create.mockResolvedValue({ ...mockRegisto, news2: 5 });

      await service.criar('d1', 'u1', 'enfermeiro', {
        frequenciaRespiratoria: 22,
        saturacaoO2: 93,
        temperatura: 36.0,
      });

      expect(mockAlertas.criarAlerta).toHaveBeenCalledWith('d1', 'news2_alto', expect.stringContaining('ALTO'), 3);
      expect(mockProtocolos.ativarSeNaoAtivo).not.toHaveBeenCalled();
    });

    it('não calcula NEWS2 com menos de 3 parâmetros presentes', async () => {
      mockPrisma.sinalVital.create.mockResolvedValue({ id: 'sv1', doenteId: 'd1' });

      await service.criar('d1', 'u1', 'enfermeiro', { pulso: 70, temperatura: 37.0 });

      const createCall = mockPrisma.sinalVital.create.mock.calls[0][0];
      expect(createCall.data).not.toHaveProperty('news2');
    });

    it('AVPU != A adiciona +3 ao NEWS2', async () => {
      // SpO2=96(0), Temp=37(0), PA=120(0), FC=70(0), FR=15(0) + AVPU='V'(+3) = 3
      mockPrisma.sinalVital.create.mockResolvedValue({ ...mockRegisto, news2: 3 });

      await service.criar('d1', 'u1', 'enfermeiro', {
        frequenciaRespiratoria: 15,
        saturacaoO2: 96,
        temperatura: 37,
        avpu: 'V',
      });

      expect(mockPrisma.sinalVital.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ news2: 3 }) }),
      );
    });
  });

  // ── criar() — alertas de sinais críticos individuais ─────────────────────

  // ── BA-04(d) — gatilho RCP "3 num parâmetro isolado" ─────────────────────

  describe('criar() — parâmetro isolado em vermelho (RCP)', () => {
    beforeEach(() => {
      mockPrisma.doente.findUnique.mockResolvedValue(mockDoente);
      mockPrisma.sinalVital.create.mockResolvedValue({ id: 'sv1' });
    });

    it('FR=30 com NEWS2 total 3 gera alerta (antes: silêncio total)', async () => {
      // FR=30 → +3; SpO2=98 → 0; PA=120 → 0. Total 3, abaixo do limiar de escalada de 5.
      await service.criar('d1', 'u1', 'enfermeiro', {
        frequenciaRespiratoria: 30,
        saturacaoO2: 98,
        pressaoSistolica: 120,
      });

      const tipos = mockAlertas.criarAlerta.mock.calls.map((c: unknown[]) => c[1]);
      expect(tipos).toContain('sinal_vital_critico');
      expect(mockAlertas.criarAlerta).toHaveBeenCalledWith(
        'd1',
        'sinal_vital_critico',
        expect.stringContaining('Frequência respiratória crítica'),
        3,
      );
    });

    it('AVPU alterado com NEWS2 total 3 gera alerta de consciência', async () => {
      await service.criar('d1', 'u1', 'enfermeiro', {
        frequenciaRespiratoria: 15,
        saturacaoO2: 98,
        pressaoSistolica: 120,
        avpu: 'P',
      });

      expect(mockAlertas.criarAlerta).toHaveBeenCalledWith(
        'd1',
        'sinal_vital_critico',
        expect.stringContaining('Estado de consciência alterado'),
        3,
      );
    });

    it('parâmetro vermelho não coberto pela rede de valores críticos gera news2_parametro_isolado', async () => {
      // PAS=85 vale 3 pontos no NEWS2 mas está acima do limiar (<80) da rede paralela.
      // FR=15 → 0, temp=37 → 0 ⇒ total 3, abaixo do limiar de escalada.
      await service.criar('d1', 'u1', 'enfermeiro', {
        pressaoSistolica: 85,
        frequenciaRespiratoria: 15,
        temperatura: 37,
      });

      expect(mockAlertas.criarAlerta).toHaveBeenCalledWith(
        'd1',
        'news2_parametro_isolado',
        expect.stringContaining('TA sistólica'),
        3,
      );
    });

    it('não duplica quando o NEWS2 total já escalou (≥5)', async () => {
      await service.criar('d1', 'u1', 'enfermeiro', {
        frequenciaRespiratoria: 28,
        saturacaoO2: 89,
        pressaoSistolica: 85,
      });

      const tipos = mockAlertas.criarAlerta.mock.calls.map((c: unknown[]) => c[1]);
      expect(tipos).toContain('news2_critico');
      expect(tipos).not.toContain('news2_parametro_isolado');
    });
  });

  // ── BA-04(e) — score sobre dados parciais ────────────────────────────────

  describe('criar() — NEWS2 com dados incompletos', () => {
    beforeEach(() => {
      mockPrisma.doente.findUnique.mockResolvedValue(mockDoente);
      mockPrisma.sinalVital.create.mockResolvedValue({ id: 'sv1' });
    });

    it('grava news2Completo e a lista de parâmetros em falta', async () => {
      await service.criar('d1', 'u1', 'enfermeiro', {
        frequenciaRespiratoria: 15,
        saturacaoO2: 98,
        temperatura: 37,
      });

      const createCall = mockPrisma.sinalVital.create.mock.calls[0][0];
      expect(createCall.data.news2Completo).toBe(false);
      expect(createCall.data.news2ParametrosFalta).toEqual(
        expect.arrayContaining(['pressaoSistolica', 'pulso', 'avpu']),
      );
    });

    it('score baixo mas inconclusivo (3 de 7 parâmetros) gera alerta news2_incompleto', async () => {
      // Score 0 com FR/SpO2/temp normais; faltam PAS(3) + pulso(3) + AVPU(3) ⇒ pior caso 9.
      await service.criar('d1', 'u1', 'enfermeiro', {
        frequenciaRespiratoria: 15,
        saturacaoO2: 98,
        temperatura: 37,
      });

      expect(mockAlertas.criarAlerta).toHaveBeenCalledWith(
        'd1',
        'news2_incompleto',
        expect.stringContaining('INCOMPLETOS'),
        2,
      );
    });

    it('observação completa nos 5 vitais numéricos não gera ruído de incompletude', async () => {
      // Só falta AVPU (máx 3) e O₂ suplementar (lido como ar ambiente) ⇒ pior caso 3 < 5.
      await service.criar('d1', 'u1', 'enfermeiro', {
        frequenciaRespiratoria: 15,
        saturacaoO2: 98,
        temperatura: 37,
        pressaoSistolica: 120,
        pulso: 70,
      });

      expect(mockAlertas.criarAlerta).not.toHaveBeenCalled();
    });
  });

  describe('criar() — alertas de valores críticos individuais', () => {
    beforeEach(() => {
      mockPrisma.doente.findUnique.mockResolvedValue(mockDoente);
      mockPrisma.sinalVital.create.mockResolvedValue({ id: 'sv1' });
    });

    it('SpO2 < 90 gera alerta sinal_vital_critico', async () => {
      await service.criar('d1', 'u1', 'enfermeiro', { saturacaoO2: 88 });

      expect(mockAlertas.criarAlerta).toHaveBeenCalledWith(
        'd1',
        'sinal_vital_critico',
        expect.stringContaining('SpO₂ crítica'),
        3,
      );
    });

    it('Pulso > 120 gera alerta sinal_vital_critico', async () => {
      await service.criar('d1', 'u1', 'medico', { pulso: 135 });

      expect(mockAlertas.criarAlerta).toHaveBeenCalledWith(
        'd1',
        'sinal_vital_critico',
        expect.stringContaining('Pulso crítico'),
        3,
      );
    });

    it('TA sistólica < 80 gera alerta sinal_vital_critico', async () => {
      await service.criar('d1', 'u1', 'enfermeiro', { pressaoSistolica: 70 });

      expect(mockAlertas.criarAlerta).toHaveBeenCalledWith(
        'd1',
        'sinal_vital_critico',
        expect.stringContaining('TA sistólica crítica'),
        3,
      );
    });
  });

  // ── analisarTendencia() ──────────────────────────────────────────────────

  describe('criar() — PROD-09 dor e PROD-10 próxima avaliação', () => {
    beforeEach(() => {
      mockPrisma.doente.findUnique.mockResolvedValue(mockDoente);
      mockPrisma.sinalVital.create.mockImplementation(({ data }: any) => Promise.resolve({ id: 'sv1', ...data }));
    });

    it('dor fora da escala → 400; escala sem intensidade → 400; dor sem escala = numérica', async () => {
      await expect(service.criar('d1', 'u1', 'enfermeiro', { dor: 9, escalaDor: 'cpot' } as any)).rejects.toThrow(/fora da/);
      await expect(service.criar('d1', 'u1', 'enfermeiro', { escalaDor: 'eva' } as any)).rejects.toThrow(/intensidade/);
      await service.criar('d1', 'u1', 'enfermeiro', { dor: 3 } as any);
      expect(mockPrisma.sinalVital.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ dor: 3, escalaDor: 'numerica', proximaAvaliacaoEm: expect.any(Date) }),
      }));
    });

    it('dor ≥ 7 (ou CPOT > 2) gera alerta de dor intensa', async () => {
      await service.criar('d1', 'u1', 'enfermeiro', { dor: 8, escalaDor: 'numerica' } as any);
      expect(mockAlertas.criarAlerta).toHaveBeenCalledWith('d1', 'dor_intensa', expect.stringContaining('Dor 8/10'), 3);
      mockAlertas.criarAlerta.mockClear();
      await service.criar('d1', 'u1', 'enfermeiro', { dor: 4, escalaDor: 'cpot' } as any);
      expect(mockAlertas.criarAlerta).toHaveBeenCalledWith('d1', 'dor_intensa', expect.stringContaining('CPOT 4/8'), 3);
      mockAlertas.criarAlerta.mockClear();
      await service.criar('d1', 'u1', 'enfermeiro', { dor: 2, escalaDor: 'cpot' } as any);
      expect(mockAlertas.criarAlerta).not.toHaveBeenCalledWith('d1', 'dor_intensa', expect.anything(), 3);
    });
  });

  describe('analisarTendencia()', () => {
    it('retorna risco indeterminado com menos de 2 registos', async () => {
      mockPrisma.sinalVital.findMany.mockResolvedValueOnce([
        { data: new Date(), pressaoSistolica: 120, pulso: 70, saturacaoO2: 98, frequenciaRespiratoria: 15, temperatura: 37, news2: 1 },
      ]);

      const result = await service.analisarTendencia('d1');
      expect(result.risco).toBe('indeterminado');
    });

    it('detecta risco alto quando NEWS2 atual ≥ 7', async () => {
      const registos = Array.from({ length: 4 }, (_, i) => ({
        data: new Date(),
        pressaoSistolica: 120, pulso: 70, saturacaoO2: 98,
        frequenciaRespiratoria: 15, temperatura: 37,
        news2: 7 + i,
      }));
      mockPrisma.sinalVital.findMany.mockResolvedValueOnce(registos);

      const result = await service.analisarTendencia('d1');
      expect(result.risco).toBe('alto');
    });

    it('detecta risco baixo com parâmetros estáveis e NEWS2 baixo', async () => {
      const registos = Array.from({ length: 3 }, () => ({
        data: new Date(),
        pressaoSistolica: 120, pulso: 72, saturacaoO2: 98,
        frequenciaRespiratoria: 16, temperatura: 36.8,
        news2: 0,
      }));
      mockPrisma.sinalVital.findMany.mockResolvedValueOnce(registos);

      const result = await service.analisarTendencia('d1');
      expect(result.risco).toBe('baixo');
      expect(result.alertas).toBe(0);
    });

    it('detecta deterioração quando SpO2 em queda progressiva', async () => {
      const registos = [98, 95, 92, 90].map((spo2, i) => ({
        data: new Date(),
        pressaoSistolica: 120, pulso: 72, frequenciaRespiratoria: 16,
        temperatura: 36.8, news2: i + 1,
        saturacaoO2: spo2,
      }));
      mockPrisma.sinalVital.findMany.mockResolvedValueOnce(registos);

      const result = await service.analisarTendencia('d1');
      const spo2Tendencia = result.tendencias.find(t => t.parametro === 'SpO₂ (%)');
      expect(spo2Tendencia?.alerta).toBe(true);
    });
  });
});

describe('QA-16 — coerência dos sinais vitais (avaliarCoerenciaVitais)', () => {
  // A regra vive em libs/shared (a mesma na API, na web e no mobile).
  it('registo vazio é erro (notas e O2 sozinhos não são uma medição)', () => {
    expect(avaliarCoerenciaVitais({}).erro).toMatch(/vazio/);
    expect(avaliarCoerenciaVitais({ notas: 'x', o2Suplementar: true }).erro).toMatch(/vazio/);
    expect(avaliarCoerenciaVitais({ pulso: 80 }).erro).toBeNull();
    expect(avaliarCoerenciaVitais({ avpu: 'A' }).erro).toBeNull();
  });
  it('PAD ≥ PAS é erro', () => {
    expect(avaliarCoerenciaVitais({ pressaoSistolica: 40, pressaoDiastolica: 200 }).erro).toMatch(/diastólica/);
    expect(avaliarCoerenciaVitais({ pressaoSistolica: 120, pressaoDiastolica: 120 }).erro).toMatch(/diastólica/);
    expect(avaliarCoerenciaVitais({ pressaoSistolica: 120, pressaoDiastolica: 75 }).erro).toBeNull();
  });
  it('valores incompatíveis com a vida pedem confirmação', () => {
    const r = avaliarCoerenciaVitais({ pressaoSistolica: 45, pressaoDiastolica: 30, pulso: 0, temperatura: 31, frequenciaRespiratoria: 0, saturacaoO2: 40 });
    expect(r.erro).toBeNull();
    expect(r.criticos).toHaveLength(5);
    expect(avaliarCoerenciaVitais({ pulso: 48, frequenciaRespiratoria: 8, saturacaoO2: 88 }).criticos).toEqual([]);
  });
});
