import { ConflictException, BadRequestException } from '@nestjs/common';
import { classificarGlicemia, doseDoEsquema, lerEsquemaTexto, validarEsquemaInsulina } from '@org/shared';
import { GlicemiasService, exigirEsquemaInsulinaValido } from './glicemias.service';

const ESQUEMA = { faixas: [{ min: 70, max: 149, unidades: 0 }, { min: 150, max: 199, unidades: 2 }, { min: 200, max: 249, unidades: 4 }, { min: 250, max: 349, unidades: 6 }] };

describe('CLI-02 — regras da glicemia e do esquema de insulina (@org/shared)', () => {
  it('classifica pelos limites da ADA (< 54 nível 2, < 70 nível 1, > 300 grave)', () => {
    expect([40, 60, 110, 220, 350].map(classificarGlicemia)).toEqual(['hipoglicemia_grave', 'hipoglicemia', 'normal', 'hiperglicemia', 'hiperglicemia_grave']);
  });

  it('dose pela faixa; fora das faixas não há dose (nunca se adivinha)', () => {
    expect(doseDoEsquema(ESQUEMA, 180)?.unidades).toBe(2);
    expect(doseDoEsquema(ESQUEMA, 249)?.unidades).toBe(4);
    expect(doseDoEsquema(ESQUEMA, 400)).toBeNull();
  });

  it('valida: faixas contíguas, unidades a crescer e no máximo 30 U', () => {
    expect(validarEsquemaInsulina(ESQUEMA)).toEqual([]);
    expect(validarEsquemaInsulina({ faixas: [{ min: 150, max: 199, unidades: 2 }, { min: 210, max: 249, unidades: 4 }] })).toEqual([expect.stringMatching(/contígua/)]);
    expect(validarEsquemaInsulina({ faixas: [{ min: 150, max: 199, unidades: 6 }, { min: 200, max: 249, unidades: 4 }] })).toEqual([expect.stringMatching(/não podem descer/)]);
    expect(validarEsquemaInsulina({ faixas: [{ min: 150, max: 199, unidades: 40 }] })).toEqual([expect.stringMatching(/máximo 30/)]);
    expect(validarEsquemaInsulina({})).toEqual(['o esquema não tem faixas']);
  });

  it('lê o formato de texto do formulário', () => {
    expect(lerEsquemaTexto('150-199:2; 200-249 : 4 UI')).toEqual({ faixas: [{ min: 150, max: 199, unidades: 2 }, { min: 200, max: 249, unidades: 4 }] });
    expect(lerEsquemaTexto('muito alto: 10')).toBeNull();
  });

  it('só as insulinas se prescrevem por esquema', () => {
    expect(() => exigirEsquemaInsulinaValido('Paracetamol', ESQUEMA)).toThrow(BadRequestException);
    expect(exigirEsquemaInsulinaValido('Insulina rápida (Actrapid)', ESQUEMA)).toBe(ESQUEMA);
  });
});

describe('GlicemiasService', () => {
  let prisma: any;
  let alertas: any;
  let service: GlicemiasService;
  beforeEach(() => {
    prisma = {
      doente: { findUnique: jest.fn().mockResolvedValue({ id: 'd1' }) },
      glicemiaCapilar: { create: jest.fn(({ data }: any) => Promise.resolve({ id: 'g1', ...data })), findFirst: jest.fn() },
      tarefa: { create: jest.fn().mockResolvedValue({}) },
      medicacao: { findUnique: jest.fn() },
    };
    alertas = { criarAlerta: jest.fn().mockResolvedValue('a1') };
    service = new GlicemiasService(prisma, alertas);
  });

  it('hipoglicemia grave: alerta crítico, protocolo 15/15 e tarefa de reavaliação aos 15 min', async () => {
    const r = await service.registar({ doenteId: 'd1', valor: 48, momento: 'madrugada' }, 'enf1');
    expect(alertas.criarAlerta).toHaveBeenCalledWith('d1', 'hipoglicemia', expect.stringMatching(/grave.*48 mg\/dL/), 4);
    expect(r.protocolo).toHaveLength(4);
    const tarefa = prisma.tarefa.create.mock.calls[0][0].data;
    expect(tarefa).toMatchObject({ prioridade: 'urgente', responsavelId: 'enf1', doenteId: 'd1' });
    expect(tarefa.prazo.getTime() - prisma.glicemiaCapilar.create.mock.calls[0][0].data.medidoEm.getTime()).toBe(15 * 60_000);
  });

  it('hiperglicemia > 300: com cetonemia ≥ 1,5 é crítica; sem cetonemia pede-a; com cetonemia baixa não alerta', async () => {
    await service.registar({ doenteId: 'd1', valor: 420, momento: 'sos', cetonemia: 2.4 }, 'enf1');
    expect(alertas.criarAlerta).toHaveBeenLastCalledWith('d1', 'hiperglicemia', expect.stringMatching(/cetoacidose/), 4);
    await service.registar({ doenteId: 'd1', valor: 420, momento: 'sos' }, 'enf1');
    expect(alertas.criarAlerta).toHaveBeenLastCalledWith('d1', 'hiperglicemia', expect.stringMatching(/medir a cetonemia/), 3);
    alertas.criarAlerta.mockClear();
    await service.registar({ doenteId: 'd1', valor: 320, momento: 'sos', cetonemia: 0.3 }, 'enf1');
    expect(alertas.criarAlerta).not.toHaveBeenCalled();
  });

  it('glicemia no futuro → 400', async () => {
    await expect(service.registar({ doenteId: 'd1', valor: 100, momento: 'jejum', medidoEm: new Date(Date.now() + 3_600_000).toISOString() }, 'e')).rejects.toThrow(BadRequestException);
  });

  it('administração por esquema: só a dose do esquema para a glicemia recente passa', async () => {
    prisma.medicacao.findUnique.mockResolvedValue({ id: 'm1', doenteId: 'd1', nome: 'Insulina', esquemaInsulina: ESQUEMA, ativo: true });
    prisma.glicemiaCapilar.findFirst.mockResolvedValue({ id: 'g', valor: 230, medidoEm: new Date() });
    await expect(service.confirmarDoseInsulina('m1', '4 UI')).resolves.toMatch(/glicemia 230 mg\/dL.*→ 4 UI/);
    await expect(service.confirmarDoseInsulina('m1', '6 UI')).rejects.toThrow(/DOSE_ESQUEMA/);
    prisma.glicemiaCapilar.findFirst.mockResolvedValue({ id: 'g', valor: 120, medidoEm: new Date() });
    await expect(service.confirmarDoseInsulina('m1', '0')).rejects.toThrow(/não leva insulina/);
    prisma.glicemiaCapilar.findFirst.mockResolvedValue(null);
    await expect(service.confirmarDoseInsulina('m1', '4 UI')).rejects.toThrow(ConflictException);
  });

  it('sem esquema, a administração segue o caminho normal', async () => {
    prisma.medicacao.findUnique.mockResolvedValue({ esquemaInsulina: null });
    await expect(service.confirmarDoseInsulina('m1', '1 g')).resolves.toBeNull();
  });

  describe('basal e prandial', () => {
    const glicemia = (valor: number | null) => prisma.glicemiaCapilar.findFirst.mockResolvedValue(valor == null ? null : { id: 'g', valor, medidoEm: new Date() });
    const prescrita = (regimeInsulina: string, unidadesInsulina: number, esquemaInsulina: unknown = null) =>
      prisma.medicacao.findUnique.mockResolvedValue({ id: 'm1', doenteId: 'd1', nome: 'Insulina', ativo: true, regimeInsulina, unidadesInsulina, esquemaInsulina });

    it('basal: dose fixa, sem esperar por glicemia; em hipoglicemia trata-se primeiro', async () => {
      prescrita('basal', 20);
      glicemia(null);
      await expect(service.confirmarDoseInsulina('m1', '20 UI')).resolves.toBe('Insulina basal: 20 UI');
      await expect(service.confirmarDoseInsulina('m1')).resolves.toMatch(/20 UI/);
      await expect(service.confirmarDoseInsulina('m1', '2 UI')).rejects.toThrow(/DOSE_ESQUEMA.*20 UI/);
      glicemia(62);
      await expect(service.confirmarDoseInsulina('m1', '20 UI')).rejects.toThrow(/HIPOGLICEMIA/);
    });

    it('prandial: refeição + correção; sem refeição só a correção', async () => {
      prescrita('prandial', 6, ESQUEMA);
      glicemia(230);
      await expect(service.confirmarDoseInsulina('m1', '10 UI')).resolves.toMatch(/refeição 6 UI \+ correção 4 UI → 10 UI/);
      await expect(service.confirmarDoseInsulina('m1', '6 UI')).rejects.toThrow(/DOSE_ESQUEMA.*10 UI/);
      await expect(service.confirmarDoseInsulina('m1', '4 UI', true)).resolves.toMatch(/sem refeição \+ correção 4 UI → 4 UI/);
      await expect(service.confirmarDoseInsulina('m1')).rejects.toThrow(/DOSE_ESQUEMA/);
      glicemia(null);
      await expect(service.confirmarDoseInsulina('m1', '6 UI')).rejects.toThrow(/SEM_GLICEMIA/);
      glicemia(500);
      await expect(service.confirmarDoseInsulina('m1', '12 UI')).rejects.toThrow(/FORA_DO_ESQUEMA/);
    });
  });
});
