import { ConflictException, Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import {
  CETONEMIA_ALERTA, HIPERGLICEMIA_GRAVE, HIPOGLICEMIA, HIPOGLICEMIA_GRAVE, MINUTOS_GLICEMIA_VALIDA,
  calcularDoseInsulina, doseDoEsquema, eInsulina, insulinaDe, validarEsquemaInsulina, type EsquemaInsulina,
} from '@org/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AlertasService } from '../alertas/alertas.service';
import { RegistarGlicemiaDto } from './dto/registar-glicemia.dto';

/** Regra 15/15 (JBDS-IP): o que fazer já, com o doente à frente. */
const PROTOCOLO_HIPOGLICEMIA = [
  'Se consciente e capaz de engolir: 15–20 g de hidratos de carbono de absorção rápida (p. ex. 150–200 mL de sumo).',
  'Se não colabora ou sem via oral: glicose a 30% EV (ou glucagina 1 mg IM) e chamar o médico.',
  'Repetir a glicemia aos 15 minutos; se ainda < 70 mg/dL, repetir o passo 1 (até 3 vezes) e chamar o médico.',
  'Recuperada: refeição ou lanche com hidratos de carbono de absorção lenta; rever a insulina/antidiabéticos da próxima toma.',
];

/**
 * CLI-02 (revisão da equipa, 14/12) — glicemia capilar, alertas de hipo/hiperglicemia, dose de
 * insulina por esquema e o indicador de hipoglicemias. Regras determinísticas (sem IA).
 */
@Injectable()
export class GlicemiasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly alertas: AlertasService,
  ) {}

  async registar(dto: RegistarGlicemiaDto, registadoPorId: string) {
    const medidoEm = dto.medidoEm ? new Date(dto.medidoEm) : new Date();
    if (medidoEm.getTime() > Date.now() + 5 * 60_000) throw new BadRequestException('A hora da medição não pode ser no futuro');
    const doente = await this.prisma.doente.findUnique({ where: { id: dto.doenteId }, select: { id: true } });
    if (!doente) throw new NotFoundException('Doente não encontrado');

    const glicemia = await this.prisma.glicemiaCapilar.create({
      data: { doenteId: dto.doenteId, valor: dto.valor, momento: dto.momento, cetonemia: dto.cetonemia ?? null, medidoEm, observacoes: dto.observacoes ?? null, registadoPorId },
    });

    if (dto.valor < HIPOGLICEMIA) {
      const grave = dto.valor < HIPOGLICEMIA_GRAVE;
      const alertaId = await this.alertas.criarAlerta(dto.doenteId, 'hipoglicemia',
        `${grave ? 'Hipoglicemia grave (nível 2)' : 'Hipoglicemia'}: ${dto.valor} mg/dL. Aplicar a regra 15/15 e reavaliar aos 15 min.`,
        grave ? 4 : 3);
      // A reavaliação aos 15 min não pode depender da memória de ninguém: fica como tarefa urgente.
      await this.prisma.tarefa.create({
        data: {
          descricao: `Reavaliar glicemia capilar (hipoglicemia de ${dto.valor} mg/dL às ${horaLocal(medidoEm)}) — regra 15/15`,
          tipo: 'clinica', prioridade: 'urgente', prazo: new Date(medidoEm.getTime() + 15 * 60_000),
          doenteId: dto.doenteId, responsavelId: registadoPorId, criadoPorId: registadoPorId,
        },
      });
      return { glicemia, alerta: { id: alertaId, tipo: 'hipoglicemia', grave }, protocolo: PROTOCOLO_HIPOGLICEMIA };
    }

    if (dto.valor > HIPERGLICEMIA_GRAVE) {
      const cetose = dto.cetonemia != null && dto.cetonemia >= CETONEMIA_ALERTA;
      const semCetonemia = dto.cetonemia == null;
      if (cetose || semCetonemia) {
        const alertaId = await this.alertas.criarAlerta(dto.doenteId, 'hiperglicemia',
          cetose
            ? `Hiperglicemia ${dto.valor} mg/dL com cetonemia ${dto.cetonemia} mmol/L — suspeita de cetoacidose: avisar o médico já.`
            : `Hiperglicemia ${dto.valor} mg/dL — medir a cetonemia capilar e avisar o médico.`,
          cetose ? 4 : 3);
        return { glicemia, alerta: { id: alertaId, tipo: 'hiperglicemia', grave: cetose } };
      }
    }
    return { glicemia };
  }

  async listarPorDoente(doenteId: string, dias = 7) {
    return this.prisma.glicemiaCapilar.findMany({
      where: { doenteId, medidoEm: { gte: new Date(Date.now() - dias * 86_400_000) } },
      orderBy: { medidoEm: 'desc' },
      take: 200,
      include: { registadoPor: { select: { nome: true } } },
    });
  }

  /**
   * Dose de uma insulina (basal, prandial ou de correção) a partir da glicemia mais recente do
   * doente (até 60 min). Sem glicemia recente, ou fora das faixas, não há dose — nunca se adivinha.
   * Com hipoglicemia também não: trata-se primeiro. A basal não espera por uma glicemia.
   */
  async doseInsulina(medicacaoId: string, semRefeicao = false) {
    const med = await this.prisma.medicacao.findUnique({
      where: { id: medicacaoId },
      select: { id: true, doenteId: true, nome: true, ativo: true, esquemaInsulina: true, regimeInsulina: true, unidadesInsulina: true },
    });
    if (!med) throw new NotFoundException('Medicação não encontrada');
    const insulina = insulinaDe(med);
    if (!insulina) throw new ConflictException('Esta prescrição não tem esquema de insulina');
    const glicemia = await this.prisma.glicemiaCapilar.findFirst({
      where: { doenteId: med.doenteId, medidoEm: { gte: new Date(Date.now() - MINUTOS_GLICEMIA_VALIDA * 60_000) } },
      orderBy: { medidoEm: 'desc' },
      select: { id: true, valor: true, medidoEm: true },
    });
    const dose = calcularDoseInsulina(insulina, glicemia?.valor ?? null, semRefeicao);
    if (dose.impedimento === 'sem_glicemia') {
      throw new ConflictException(`SEM_GLICEMIA: registe a glicemia capilar (nenhuma nos últimos ${MINUTOS_GLICEMIA_VALIDA} min) antes de calcular a dose.`);
    }
    if (dose.impedimento === 'hipoglicemia') {
      throw new ConflictException(`HIPOGLICEMIA: glicemia de ${glicemia?.valor} mg/dL — trate a hipoglicemia (regra 15/15) e repita a glicemia antes de dar a insulina.`);
    }
    return {
      medicacaoId, doenteId: med.doenteId, glicemia, unidades: dose.unidades, fixa: dose.fixa, correcao: dose.correcao,
      regime: insulina.regime, semRefeicao, esquema: insulina.esquema,
      faixa: glicemia && insulina.esquema ? doseDoEsquema(insulina.esquema, glicemia.valor) : null,
    };
  }

  /**
   * Na administração de uma insulina com regime: a dose tem de ser a calculada. Devolve a nota a
   * juntar ao registo (de onde vieram as unidades) — a dose escrita na prescrição não é a da toma,
   * por isso não pode ser comparada pelo 5.º certo genérico.
   */
  async confirmarDoseInsulina(medicacaoId: string, doseDeclarada?: string, semRefeicao = false): Promise<string | null> {
    const med = await this.prisma.medicacao.findUnique({ where: { id: medicacaoId }, select: { esquemaInsulina: true, regimeInsulina: true, unidadesInsulina: true } });
    const insulina = med && insulinaDe(med);
    if (!insulina) return null;
    const { glicemia, unidades, fixa, correcao } = await this.doseInsulina(medicacaoId, semRefeicao);
    const pela = glicemia ? `a glicemia de ${glicemia.valor} mg/dL` : 'a prescrição';
    if (unidades == null) throw new ConflictException(`FORA_DO_ESQUEMA: glicemia de ${glicemia?.valor} mg/dL fora das faixas do esquema — contacte o médico.`);
    if (unidades === 0) throw new ConflictException(`Pelo esquema, ${pela} não leva insulina — registe como não administrada.`);
    const declaradas = doseDeclarada ? parseFloat(doseDeclarada.replace(',', '.')) : NaN;
    // A basal é fixa: sem dose declarada (leitor, versão antiga da app) vale a prescrita.
    if (!(insulina.regime === 'basal' && doseDeclarada === undefined) && declaradas !== unidades) {
      throw new ConflictException(`DOSE_ESQUEMA: pelo esquema, ${pela} corresponde a ${unidades} UI (declarado: "${doseDeclarada ?? '—'}").`);
    }
    const medida = glicemia ? `glicemia ${glicemia.valor} mg/dL às ${horaLocal(glicemia.medidoEm)}` : null;
    if (insulina.regime === 'correcao') return `Esquema de insulina: ${medida} → ${unidades} UI`;
    if (insulina.regime === 'basal') return [`Insulina basal: ${unidades} UI`, medida].filter(Boolean).join(', ');
    const partes = [semRefeicao ? 'sem refeição' : `refeição ${fixa} UI`, correcao == null ? null : `correção ${correcao} UI`].filter(Boolean);
    return `Insulina prandial: ${medida}; ${partes.join(' + ')} → ${unidades} UI`;
  }

  /** Indicador (ADA): hipoglicemias < 54 mg/dL por 1000 dias de internamento. */
  async indicador(dias = 30) {
    const desde = new Date(Date.now() - dias * 86_400_000);
    const [hipos, doentesDia] = await Promise.all([
      this.prisma.glicemiaCapilar.count({ where: { valor: { lt: HIPOGLICEMIA_GRAVE }, medidoEm: { gte: desde } } }),
      this.prisma.$queryRaw<{ dias: number | null }[]>`
        SELECT SUM(EXTRACT(EPOCH FROM (LEAST(COALESCE("dataAlta", now()), now()) - GREATEST("dataAdmissao", ${desde}))) / 86400)::float AS dias
        FROM episodios_internamento WHERE "dataAdmissao" <= now() AND ("dataAlta" IS NULL OR "dataAlta" >= ${desde})`,
    ]);
    const diasInternamento = Math.round((doentesDia[0]?.dias ?? 0) * 10) / 10;
    const nivel1 = await this.prisma.glicemiaCapilar.count({ where: { valor: { lt: HIPOGLICEMIA, gte: HIPOGLICEMIA_GRAVE }, medidoEm: { gte: desde } } });
    return {
      dias,
      hipoglicemiasGraves: hipos,
      hipoglicemiasNivel1: nivel1,
      diasInternamento,
      porMilDiasInternamento: diasInternamento > 0 ? Math.round((hipos / diasInternamento) * 1000 * 10) / 10 : null,
    };
  }
}

/** Valida o esquema de uma prescrição (só insulinas). Lança 400 com os problemas. */
export function exigirEsquemaInsulinaValido(nome: string, esquema: unknown): EsquemaInsulina {
  if (!eInsulina(nome)) throw new BadRequestException('Só uma insulina pode ser prescrita por esquema de correção');
  const erros = validarEsquemaInsulina(esquema);
  if (erros.length) throw new BadRequestException(`Esquema de insulina inválido: ${erros.join('; ')}`);
  return esquema as EsquemaInsulina;
}

const horaLocal = (d: Date) => d.toLocaleTimeString('pt-PT', { timeZone: 'Europe/Lisbon', hour: '2-digit', minute: '2-digit' });
