import { Injectable, Logger, BadRequestException, ForbiddenException, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AlertasService } from '../alertas/alertas.service';
import { NotificacoesService } from '../notificacoes/notificacoes.service';
import { ProtocolosService } from '../protocolos/protocolos.service';
import { SepsisService } from '../sepsis/sepsis.service';
import { BaselinesService } from '../baselines/baselines.service';
import {
  calcularNEWS2Detalhado,
  NEWS2_LABELS,
  NEWS2_LIMIAR_CRITICO,
  NEWS2_LIMIAR_ESCALADA,
  type News2Parametro,
} from '../common/clinico/news2.helper';
import { calcularPEWS, idadeEmMeses, PEWS_IDADE_MAX_MESES } from '../common/clinico/pews.helper';
import { ESCALAS_DOR, proximaAvaliacaoSinaisVitais } from '../common/clinico/vigilancia';
import { eRegistoDiferido, resolverHoraDoAto } from '../common/clinico/hora-do-ato';
import { avaliarCoerenciaVitais, escalaSpO2DoAlvo } from '@org/shared';
import { ultimoNews2 } from '../common/clinico/ultimos-registos';

const ROLES_PODEM_REGISTAR = [
  'enfermeiro', 'auxiliar', 'medico',
  'chefe_turno', 'chefe_enfermeiros', 'chefe_medicos',
];

export interface CriarSinalVitalDto {
  pressaoSistolica?: number;
  pressaoDiastolica?: number;
  pulso?: number;
  temperatura?: number;
  saturacaoO2?: number;
  frequenciaRespiratoria?: number;
  peso?: number;
  notas?: string;
  avpu?: string;
  o2Suplementar?: boolean;
  glasgow?: number;
  pamMedia?: number;
  vasopressores?: boolean;
  /** Instante da medição (ISO 8601). Ver o tratamento em `_processarVital`. */
  medidoEm?: string;
  /** PROD-09: intensidade da dor e escala usada. */
  dor?: number;
  escalaDor?: string;
  /** QA-16: confirma um valor crítico (pulso < 20, FR < 4, PAS < 50, SpO2 < 50, T < 32 °C). */
  confirmarValorCritico?: boolean;
}

interface CriticoIndividual {
  parametro: News2Parametro | 'pressaoDiastolica';
  mensagem: string;
}

/**
 * Rede paralela de valores individualmente críticos — independente do score composto.
 * Cobre agora também frequência respiratória e AVPU (antes em falta: uma FR de 30 ou um
 * doente que só responde à voz passavam em silêncio se o NEWS2 total ficasse abaixo de 5).
 */
export function detetar(dto: CriarSinalVitalDto): CriticoIndividual[] {
  const alertas: CriticoIndividual[] = [];
  if (dto.saturacaoO2 != null && dto.saturacaoO2 < 90)
    alertas.push({ parametro: 'saturacaoO2', mensagem: `SpO₂ crítica: ${dto.saturacaoO2}%` });
  if (dto.pressaoSistolica != null && (dto.pressaoSistolica >= 160 || dto.pressaoSistolica < 80))
    alertas.push({ parametro: 'pressaoSistolica', mensagem: `TA sistólica crítica: ${dto.pressaoSistolica} mmHg` });
  if (dto.pulso != null && (dto.pulso > 120 || dto.pulso < 50))
    alertas.push({ parametro: 'pulso', mensagem: `Pulso crítico: ${dto.pulso} bpm` });
  if (dto.temperatura != null && (dto.temperatura > 38.5 || dto.temperatura < 35))
    alertas.push({ parametro: 'temperatura', mensagem: `Temperatura crítica: ${dto.temperatura}ºC` });
  // NEWS2: FR ≤8 ou ≥25 vale 3 pontos — banda vermelha do RCP.
  if (dto.frequenciaRespiratoria != null && (dto.frequenciaRespiratoria <= 8 || dto.frequenciaRespiratoria >= 25))
    alertas.push({ parametro: 'frequenciaRespiratoria', mensagem: `Frequência respiratória crítica: ${dto.frequenciaRespiratoria}/min` });
  // Qualquer AVPU diferente de "Alert" é alteração do estado de consciência.
  if (dto.avpu && dto.avpu !== 'A')
    alertas.push({ parametro: 'avpu', mensagem: `Estado de consciência alterado (AVPU: ${dto.avpu})` });
  return alertas;
}

@Injectable()
export class SinaisVitaisService {
  private readonly logger = new Logger(SinaisVitaisService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly alertasService: AlertasService,
    private readonly notificacoesService: NotificacoesService,
    private readonly protocolosService: ProtocolosService,
    private readonly sepsisService: SepsisService,
    private readonly baselinesService: BaselinesService,
  ) {}

  async criar(doenteId: string, utilizadorId: string, role: string, dto: CriarSinalVitalDto) {
    if (!ROLES_PODEM_REGISTAR.includes(role)) {
      throw new ForbiddenException('Sem permissão para registar sinais vitais');
    }
    // QA-16: valores incompatíveis com a vida só com confirmação explícita (erro de digitação ou emergência).
    const { criticos } = avaliarCoerenciaVitais(dto);
    if (criticos.length && dto.confirmarValorCritico !== true) {
      throw new UnprocessableEntityException({
        message: `VALOR_CRITICO: ${criticos.join(', ')} — confirme que o valor está certo (confirmarValorCritico).`,
        errorCode: 'VALOR_CRITICO_POR_CONFIRMAR',
        contexto: { criticos },
      });
    }
    return this._processarVital(doenteId, utilizadorId, dto, 'manual');
  }

  /**
   * Ingestão de um vital a partir de um dispositivo de monitorização contínua.
   * Passa pela MESMA pipeline (NEWS2 + alertas + watchdog de sépsis + baselines) do
   * registo manual — sem verificação de role (a autenticação é por chave de dispositivo).
   */
  async ingerirDeMonitor(doenteId: string, validadoPorId: string, dto: CriarSinalVitalDto, dispositivoId?: string) {
    // PROD-15: só chega aqui uma leitura VALIDADA por enfermeiro — é ele o autor; o dispositivo
    // fica como origem técnica.
    return this._processarVital(doenteId, validadoPorId, dto, 'monitor', dispositivoId);
  }

  /**
   * Emite um alerta clínico + notificação da equipa, sempre com `await` e com as rejeições
   * contidas. Antes estas chamadas eram feitas sem `await` e sem `.catch()`: como a API não
   * regista um handler de `unhandledRejection`, uma falha aqui derrubava o processo.
   * Uma falha a notificar nunca pode impedir o registo do vital — daí o log em vez do throw.
   */
  private async _emitirAlerta(
    doenteId: string,
    tipo: string,
    titulo: string,
    mensagem: string,
    severidade: number,
  ): Promise<void> {
    try {
      await this.alertasService.criarAlerta(doenteId, tipo, mensagem, severidade);
    } catch (err) {
      this.logger.error(`criarAlerta(${tipo}) falhou`, (err as Error)?.message ?? String(err));
    }
    try {
      await this.notificacoesService.enviarParaDoente(doenteId, titulo, mensagem);
    } catch (err) {
      this.logger.error(`enviarParaDoente(${tipo}) falhou`, (err as Error)?.message ?? String(err));
    }
  }

  private async _processarVital(doenteId: string, registadoPorId: string, dto: CriarSinalVitalDto, origem: 'manual' | 'monitor', dispositivoId?: string) {
    const doente = await this.prisma.doente.findUnique({ where: { id: doenteId }, include: { cama: { select: { servico: true } } } });
    if (!doente || !doente.ativo) throw new NotFoundException(`Doente (ID ${doenteId}) não encontrado`);

    // PROD-09: a escala decide o limite (CPOT 0–8); dor sem escala é a escala numérica.
    if (dto.escalaDor && dto.dor == null) throw new BadRequestException('Indique a intensidade da dor para a escala escolhida.');
    // QA-16: `{}` passava a ser "o último registo" e escondia o anterior; PAD ≥ PAS gerava alarmes falsos.
    const { erro } = avaliarCoerenciaVitais(dto);
    if (erro) throw new BadRequestException(erro);
    if (dto.dor != null) {
      const escala = ESCALAS_DOR[dto.escalaDor ?? 'numerica'];
      if (dto.dor < escala.min || dto.dor > escala.max) {
        throw new BadRequestException(`Dor ${dto.dor} fora da ${escala.descricao}.`);
      }
      dto.escalaDor = dto.escalaDor ?? 'numerica';
    }

    // CLI-06 / BE-22: a escala 2 de SpO₂ só com alvo 88–92 % PRESCRITO (nunca por omissão).
    const o2 = await this.prisma.prescricaoOxigenio.findFirst({ where: { doenteId, terminadaEm: null }, select: { alvo: true } });
    const escalaSpO2 = escalaSpO2DoAlvo(o2?.alvo);
    const detalheNews2 = calcularNEWS2Detalhado({ ...dto, escalaSpO2 });
    const news2 = detalheNews2.score;
    // MB-05: a hora da MEDIÇÃO, não a da chegada ao servidor. Um registo feito offline
    // à cabeceira e sincronizado três horas depois ficava datado da sincronização, o que
    // desloca a tendência do NEWS2 e a detecção de deterioração para o momento errado.
    // PROD-16: a hora declarada só é aceite dentro da janela de registo diferido (futuro = relógio
    // errado; mais antiga do que a janela = registo retrospetivo, que se faz como nota).
    // `confirmarValorCritico` é uma confirmação do pedido (QA-16), não uma coluna.
    const { medidoEm, confirmarValorCritico: _confirmado, ...valores } = dto;
    const data: any = { doenteId, registadoPorId, origem, ...valores, ...(dispositivoId && { dispositivoId }) };
    const instante = resolverHoraDoAto(medidoEm);
    if (medidoEm) data.data = instante;

    // PROD-16: um registo diferido não dispara alertas como se fosse de agora. Se já há um registo
    // mais recente, o estado do doente foi reavaliado depois — os alertas deste ficariam desfasados.
    // Se não há, alerta-se, mas a dizer a hora a que foi medido.
    const diferido = eRegistoDiferido(instante, new Date());
    const ultrapassado = diferido && !!(await this.prisma.sinalVital.findFirst({ where: { doenteId, data: { gt: instante } }, select: { id: true } }));
    const prefixo = diferido ? `[Registo diferido — medido às ${instante.toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Lisbon' })}] ` : '';
    const alertar = (tipo: string, titulo: string, mensagem: string, severidade: number) =>
      ultrapassado ? Promise.resolve() : this._emitirAlerta(doenteId, tipo, titulo, prefixo + mensagem, severidade);
    if (news2 != null) {
      data.news2 = news2;
      // "Não medido" ≠ "normal": guarda-se sempre o que faltou e se o score é de confiança.
      data.news2Completo = detalheNews2.completo;
      data.news2ParametrosFalta = detalheNews2.parametrosEmFalta;
      data.news2ParametroIsolado3 = detalheNews2.parametroIsoladoTres;
      data.news2EscalaSpO2 = escalaSpO2 === 2 ? 2 : null;
    }

    // PEWS (pediátrico) — calculado por faixa etária quando o doente tem < 16 anos.
    let pews: number | null = null;
    if (doente.dataNascimento) {
      const meses = idadeEmMeses(doente.dataNascimento);
      if (meses < PEWS_IDADE_MAX_MESES) {
        pews = calcularPEWS(
          { frequenciaRespiratoria: dto.frequenciaRespiratoria, saturacaoO2: dto.saturacaoO2, pulso: dto.pulso, temperatura: dto.temperatura, avpu: dto.avpu },
          meses,
        );
        if (pews != null) data.pews = pews;
      }
    }

    // PROD-10: a próxima observação devida, fixada agora segundo o NEWS2 deste registo.
    data.proximaAvaliacaoEm = proximaAvaliacaoSinaisVitais(
      { data: data.data ?? new Date(), news2, news2Completo: detalheNews2.completo, news2ParametroIsolado3: detalheNews2.parametroIsoladoTres },
      (doente as any).cama?.servico,
    );

    const registo = await this.prisma.sinalVital.create({
      data,
      include: { registadoPor: { select: { id: true, nome: true } } },
    });

    // PROD-09: dor intensa (≥ 7) pede intervenção e reavaliação.
    if (dto.dor != null && dto.dor >= 7 && dto.escalaDor !== 'cpot') {
      await alertar('dor_intensa', `Dor intensa — ${doente.nome}`,
        `Dor ${dto.dor}/10 (${ESCALAS_DOR[dto.escalaDor ?? 'numerica'].descricao}). Intervir e reavaliar.`, 3,
      );
    } else if (dto.dor != null && dto.escalaDor === 'cpot' && dto.dor > 2) {
      await alertar('dor_intensa', `Dor provável (CPOT) — ${doente.nome}`,
        `CPOT ${dto.dor}/8 (> 2 indica dor). Intervir e reavaliar.`, 3,
      );
    }

    // Alertas por valores individuais críticos
    const criticos = detetar(dto);
    for (const critico of criticos) {
      await alertar('sinal_vital_critico',
        `⚠ Sinal Vital Crítico — ${doente.nome}`, critico.mensagem, 3,
      );
    }

    // Alerta NEWS2 (score composto — mais abrangente que alertas individuais)
    if (news2 != null && news2 >= NEWS2_LIMIAR_ESCALADA) {
      const critico = news2 >= NEWS2_LIMIAR_CRITICO;
      const nivel = critico ? 'CRÍTICO' : 'ALTO';
      const resposta = critico ? 'Resposta imediata (≥7)' : 'Resposta urgente (5–6)';
      const msg = `NEWS2 ${nivel} — Score ${news2}. ${resposta} necessária.`;
      await alertar(critico ? 'news2_critico' : 'news2_alto',
        `🔴 NEWS2 ${nivel} — ${doente.nome}`, msg, critico ? 4 : 3,
      );

      if (critico && !ultrapassado) {
        this.protocolosService.ativarSeNaoAtivo(doenteId, 'sepsis').catch((err) => this.logger.warn('Notificação falhou', err?.message ?? String(err)));
      }
    } else if (detalheNews2.parametroIsoladoTres) {
      // Gatilho RCP: 3 pontos NUM PARÂMETRO ISOLADO exige revisão urgente por clínico
      // mesmo com o total abaixo de 5 (ex.: FR de 30 → NEWS2 total 3).
      // Só se reporta o que a rede de valores críticos ainda não cobriu.
      const jaReportados = new Set<string>(criticos.map((c) => c.parametro));
      const novos = detalheNews2.parametrosVermelhos.filter((p) => !jaReportados.has(p));
      if (novos.length > 0) {
        const lista = novos.map((p) => NEWS2_LABELS[p]).join(', ');
        const msg =
          `Parâmetro isolado em vermelho (3 pontos NEWS2): ${lista}. ` +
          `NEWS2 total ${news2 ?? 'não calculável'} — o RCP exige revisão urgente por clínico ` +
          `mesmo quando o score total é baixo.`;
        await alertar('news2_parametro_isolado',
          `🔴 Parâmetro vital isolado em vermelho — ${doente.nome}`, msg, 3,
        );
      }
    }

    // Score calculado sobre dados parciais que, no pior cenário, poderia atingir o limiar
    // de escalada: não é um NEWS2 tranquilizador, é um NEWS2 inconclusivo.
    if (news2 != null && !detalheNews2.conclusivo) {
      const faltam = detalheNews2.parametrosEmFalta.map((p) => NEWS2_LABELS[p]).join(', ');
      const msg =
        `NEWS2 ${news2} calculado com dados INCOMPLETOS — em falta: ${faltam}. ` +
        `Com os parâmetros em falta no pior valor o score seria ${detalheNews2.scoreMaximoPossivel}. ` +
        `Score não conclusivo — completar a avaliação.`;
      await alertar('news2_incompleto',
        `⚠ NEWS2 incompleto — ${doente.nome}`, msg, 2,
      );
    }

    // Alerta PEWS (pediátrico) — a criança deteriora rápido, por isso limiares sensíveis.
    if (pews != null && pews >= 4) {
      const nivel = pews >= 6 ? 'CRÍTICO' : 'ALTO';
      const msg = `PEWS ${nivel} — Score ${pews} (pediátrico). Reavaliação ${pews >= 6 ? 'imediata' : 'urgente'} necessária.`;
      await alertar(pews >= 6 ? 'pews_critico' : 'pews_alto',
        `🔴 PEWS ${nivel} — ${doente.nome}`, msg, pews >= 6 ? 4 : 3,
      );
    }

    // Hooks assíncronos: Sépsis Sentinel + Baselines Individuais
    if (ultrapassado) return registo;
    this.sepsisService.avaliar(doenteId, dto).catch((err) => this.logger.warn('SepsisService.avaliar falhou', err?.message ?? String(err)));
    this.baselinesService.avaliarEAlertar(doenteId, dto as any).catch((err) => this.logger.warn('BaselinesService.avaliarEAlertar falhou', err?.message ?? String(err)));

    return registo;
  }

  async listar(doenteId: string) {
    return this.prisma.sinalVital.findMany({
      where: { doenteId },
      orderBy: { data: 'desc' },
      take: 20,
      include: { registadoPor: { select: { id: true, nome: true } } },
    });
  }

  async ultimo(doenteId: string) {
    const [sv, comScore] = await Promise.all([
      this.prisma.sinalVital.findFirst({
        where: { doenteId },
        orderBy: { data: 'desc' },
        include: { registadoPor: { select: { id: true, nome: true } } },
      }),
      ultimoNews2(this.prisma, doenteId),
    ]);
    if (!sv) return sv;
    // QA-02: os valores são os do último registo; o NEWS2 é o último calculado (com a sua hora).
    return { ...sv, news2: comScore?.news2 ?? null, news2Em: comScore?.data ?? null };
  }

  async calcularScores(doenteId: string) {
    const ontem = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [sv, doente, labs] = await Promise.all([
      this.prisma.sinalVital.findFirst({
        where: { doenteId },
        orderBy: { data: 'desc' },
        select: {
          frequenciaRespiratoria: true, pressaoSistolica: true, pressaoDiastolica: true,
          avpu: true, news2: true, data: true,
          saturacaoO2: true, glasgow: true, pamMedia: true, vasopressores: true,
        },
      }),
      this.prisma.doente.findUnique({ where: { id: doenteId }, select: { dataNascimento: true } }),
      this.prisma.resultadoAnalise.findMany({
        where: { doenteId, registadoEm: { gte: ontem }, valor: { not: null } }, // CLI-01: só os numéricos
        orderBy: { registadoEm: 'desc' },
        select: { parametro: true, valor: true },
      }),
    ]);

    if (!sv) return { qSOFA: null, curb65: null, sofa: null, mensagem: 'Sem registos de sinais vitais' };

    // qSOFA (Seymour 2016 — triagem rápida de sépsis, 3 critérios bedside)
    const qsofaCriterios: { criterio: string; valor: boolean }[] = [
      { criterio: `FR ≥22 (actual: ${sv.frequenciaRespiratoria ?? 'N/A'})`, valor: (sv.frequenciaRespiratoria ?? 0) >= 22 },
      { criterio: `PAS ≤100 (actual: ${sv.pressaoSistolica ?? 'N/A'})`, valor: (sv.pressaoSistolica ?? 999) <= 100 },
      { criterio: `Consciência alterada (AVPU: ${sv.avpu ?? 'N/A'})`, valor: !!(sv.avpu && sv.avpu !== 'A') },
    ];
    const qsofaScore = qsofaCriterios.filter(c => c.valor).length;

    // CURB-65 (British Thoracic Society — gravidade pneumonia)
    const idadeAnos = doente?.dataNascimento
      ? Math.floor((Date.now() - new Date(doente.dataNascimento).getTime()) / (365.25 * 24 * 3600 * 1000))
      : null;

    const curb65Criterios: { criterio: string; valor: boolean | null }[] = [
      { criterio: `Confusão (AVPU: ${sv.avpu ?? 'N/A'})`, valor: !!(sv.avpu && sv.avpu !== 'A') },
      { criterio: 'Ureia >7 mmol/L', valor: null }, // requer lab
      { criterio: `FR ≥30 (actual: ${sv.frequenciaRespiratoria ?? 'N/A'})`, valor: (sv.frequenciaRespiratoria ?? 0) >= 30 },
      { criterio: `PAS <90 ou PAD ≤60 (actual: ${sv.pressaoSistolica ?? 'N/A'}/${sv.pressaoDiastolica ?? 'N/A'})`, valor: (sv.pressaoSistolica ?? 999) < 90 || (sv.pressaoDiastolica ?? 999) <= 60 },
      { criterio: `Idade ≥65 (${idadeAnos != null ? idadeAnos + ' anos' : 'N/A'})`, valor: idadeAnos != null ? idadeAnos >= 65 : null },
    ];
    const curb65Score = curb65Criterios.filter(c => c.valor === true).length;

    // SOFA Score — Sequential Organ Failure Assessment (Vincent 1996)
    // Requer dados clínicos + laboratoriais das últimas 24h
    function getLab(nome: string): number | null {
      const match = labs.find(l => l.parametro.toLowerCase().includes(nome.toLowerCase()));
      return match ? match.valor : null;
    }

    const plaquetas = getLab('plaqueta') ?? getLab('platelet');
    const bilirrubina = getLab('bilirrub');
    const creatinina = getLab('creatinin');

    // Componente 1 — Respiratório (SpO2 proxy para PaO2/FiO2)
    const spo2 = sv.saturacaoO2;
    let sofaResp = 0;
    if (spo2 != null) {
      if (spo2 < 88) sofaResp = 4;
      else if (spo2 <= 90) sofaResp = 3;
      else if (spo2 <= 93) sofaResp = 2;
      else if (spo2 <= 95) sofaResp = 1;
    }

    // Componente 2 — Coagulação (plaquetas ×10³/µL)
    let sofaCoag = 0;
    if (plaquetas != null) {
      if (plaquetas < 20) sofaCoag = 4;
      else if (plaquetas < 50) sofaCoag = 3;
      else if (plaquetas < 100) sofaCoag = 2;
      else if (plaquetas < 150) sofaCoag = 1;
    }

    // Componente 3 — Hepático (bilirrubina mg/dL)
    let sofaHep = 0;
    if (bilirrubina != null) {
      if (bilirrubina >= 12) sofaHep = 4;
      else if (bilirrubina >= 6) sofaHep = 3;
      else if (bilirrubina >= 2) sofaHep = 2;
      else if (bilirrubina >= 1.2) sofaHep = 1;
    }

    // Componente 4 — Cardiovascular (PAM + vasopressores)
    const pam = sv.pamMedia ?? (sv.pressaoSistolica != null && sv.pressaoDiastolica != null
      ? Math.round(sv.pressaoDiastolica + (sv.pressaoSistolica - sv.pressaoDiastolica) / 3)
      : null);
    let sofaCardio = 0;
    if (sv.vasopressores) sofaCardio = 2;
    else if (pam != null && pam < 70) sofaCardio = 1;

    // Componente 5 — SNC (Glasgow Coma Scale)
    const gcs = sv.glasgow;
    let sofaSNC = 0;
    if (gcs != null) {
      if (gcs < 6) sofaSNC = 4;
      else if (gcs < 10) sofaSNC = 3;
      else if (gcs < 13) sofaSNC = 2;
      else if (gcs < 15) sofaSNC = 1;
    }

    // Componente 6 — Renal (creatinina mg/dL)
    let sofaRenal = 0;
    if (creatinina != null) {
      if (creatinina >= 5) sofaRenal = 4;
      else if (creatinina >= 3.5) sofaRenal = 3;
      else if (creatinina >= 2) sofaRenal = 2;
      else if (creatinina >= 1.2) sofaRenal = 1;
    }

    const sofaTotal = sofaResp + sofaCoag + sofaHep + sofaCardio + sofaSNC + sofaRenal;
    const sofaComponentes = [
      { nome: 'Respiratório (SpO₂)', score: sofaResp, disponivel: spo2 != null },
      { nome: 'Coagulação (plaquetas)', score: sofaCoag, disponivel: plaquetas != null },
      { nome: 'Hepático (bilirrubina)', score: sofaHep, disponivel: bilirrubina != null },
      { nome: 'Cardiovascular (PAM/vasopressores)', score: sofaCardio, disponivel: pam != null },
      { nome: 'SNC (Glasgow)', score: sofaSNC, disponivel: gcs != null },
      { nome: 'Renal (creatinina)', score: sofaRenal, disponivel: creatinina != null },
    ];
    const sofaGravidade = sofaTotal >= 12 ? 'muito_grave' : sofaTotal >= 10 ? 'grave' : sofaTotal >= 7 ? 'moderado' : 'leve';
    const componentesDisponiveis = sofaComponentes.filter(c => c.disponivel).length;

    return {
      qSOFA: {
        score: qsofaScore,
        criterios: qsofaCriterios,
        interpretacao: qsofaScore >= 2 ? 'Suspeita de sépsis — avaliar urgentemente' : qsofaScore === 1 ? 'Baixo risco — monitorizar' : 'Sem critérios',
        risco: qsofaScore >= 2 ? 'alto' : qsofaScore === 1 ? 'moderado' : 'baixo',
      },
      curb65: {
        score: curb65Score,
        criterios: curb65Criterios,
        interpretacao: curb65Score >= 3 ? 'Pneumonia grave — considerar UCI' : curb65Score <= 1 ? 'Pneumonia leve — tratamento ambulatório' : 'Pneumonia moderada — internamento',
        risco: curb65Score >= 3 ? 'alto' : curb65Score <= 1 ? 'baixo' : 'moderado',
        nota: 'Ureia não incluída (requer resultado laboratorial)',
      },
      sofa: {
        score: sofaTotal,
        componentes: sofaComponentes,
        gravidade: sofaGravidade,
        interpretacao: sofaGravidade === 'muito_grave' ? 'Disfunção orgânica muito grave — UCI imediata' :
                       sofaGravidade === 'grave' ? 'Disfunção orgânica grave — UCI urgente' :
                       sofaGravidade === 'moderado' ? 'Disfunção orgânica moderada — vigilância intensiva' :
                       'Disfunção orgânica leve — monitorizar',
        componentesDisponiveis,
        nota: componentesDisponiveis < 4 ? `Apenas ${componentesDisponiveis}/6 componentes com dados (registar Glasgow e aguardar labs)` : undefined,
      },
      ultimoRegisto: sv.data,
      // QA-02: o último NEWS2 calculado, não o do último registo (que pode ser parcial).
      news2Atual: (await ultimoNews2(this.prisma, doenteId))?.news2 ?? null,
    };
  }

  async analisarTendencia(doenteId: string) {
    const registos = await this.prisma.sinalVital.findMany({
      where: { doenteId },
      orderBy: { data: 'asc' },
      take: 6,
      select: {
        data: true, pressaoSistolica: true, pulso: true,
        saturacaoO2: true, frequenciaRespiratoria: true, temperatura: true, news2: true,
      },
    });

    if (registos.length < 2) {
      return { risco: 'indeterminado', motivo: 'Registos insuficientes para análise de tendência', tendencias: [] };
    }

    type Campo = 'pressaoSistolica' | 'pulso' | 'saturacaoO2' | 'frequenciaRespiratoria' | 'temperatura';
    type Direcao = 'estavel' | 'melhoria' | 'deterioracao';

    function calcularTendencia(valores: (number | null)[]): { slope: number; direcao: Direcao } {
      const validos = valores.filter((v): v is number => v != null);
      if (validos.length < 2) return { slope: 0, direcao: 'estavel' };
      const n = validos.length;
      const xs = validos.map((_, i) => i);
      const meanX = xs.reduce((a, b) => a + b, 0) / n;
      const meanY = validos.reduce((a, b) => a + b, 0) / n;
      const num = xs.reduce((s, x, i) => s + (x - meanX) * (validos[i] - meanY), 0);
      const den = xs.reduce((s, x) => s + (x - meanX) ** 2, 0);
      const slope = den === 0 ? 0 : num / den;
      const direcao: Direcao = Math.abs(slope) < 0.1 ? 'estavel' : slope > 0 ? 'aumento' as Direcao : 'queda' as Direcao;
      return { slope, direcao };
    }

    const parametros: { campo: Campo; label: string; alarmeQueda?: number; alarmeSubida?: number }[] = [
      { campo: 'saturacaoO2',           label: 'SpO₂ (%)',         alarmeQueda: -1.5 },
      { campo: 'pressaoSistolica',      label: 'TA Sistólica',     alarmeQueda: -8,  alarmeSubida: 12 },
      { campo: 'pulso',                 label: 'Pulso (bpm)',      alarmeSubida: 8 },
      { campo: 'frequenciaRespiratoria',label: 'FR (/min)',        alarmeSubida: 1.5 },
      { campo: 'temperatura',           label: 'Temperatura (°C)', alarmeSubida: 0.3 },
    ];

    const tendencias: { parametro: string; slope: number; direcao: string; alerta: boolean; mensagem?: string }[] = [];
    let alertasCount = 0;

    for (const p of parametros) {
      const valores = registos.map((r) => r[p.campo] as number | null);
      const { slope, direcao } = calcularTendencia(valores);
      let alerta = false;
      let mensagem: string | undefined;

      if (p.alarmeQueda != null && slope < p.alarmeQueda) {
        alerta = true;
        mensagem = `${p.label} em queda progressiva (${slope.toFixed(2)} por registo)`;
        alertasCount++;
      } else if (p.alarmeSubida != null && slope > p.alarmeSubida) {
        alerta = true;
        mensagem = `${p.label} em subida progressiva (${slope.toFixed(2)} por registo)`;
        alertasCount++;
      }

      tendencias.push({ parametro: p.label, slope: parseFloat(slope.toFixed(3)), direcao, alerta, mensagem });
    }

    // Tendência do NEWS2 score
    const scoresNews2 = registos.map((r) => r.news2);
    const { slope: newsSlope } = calcularTendencia(scoresNews2);
    if (newsSlope > 0.8) {
      alertasCount++;
      tendencias.push({
        parametro: 'NEWS2', slope: parseFloat(newsSlope.toFixed(3)),
        direcao: 'aumento', alerta: true,
        mensagem: `Score NEWS2 em agravamento progressivo (+${newsSlope.toFixed(1)} por registo)`,
      });
    }

    // QA-02: o último NEWS2 calculado; um registo parcial no fim não o faz passar a 0.
    const ultimoScore = [...scoresNews2].reverse().find((n): n is number => n != null) ?? null;
    const risco =
      alertasCount >= 2 || (ultimoScore ?? 0) >= 7 ? 'alto' :
      alertasCount === 1 || (ultimoScore ?? 0) >= 5 ? 'moderado' : 'baixo';

    return {
      risco,
      news2Atual: ultimoScore,
      news2Slope: parseFloat(newsSlope.toFixed(3)),
      totalRegistosAnalisados: registos.length,
      alertas: alertasCount,
      tendencias,
      recomendacao:
        risco === 'alto'    ? 'Reavaliação imediata. Considerar escalada de cuidados.' :
        risco === 'moderado'? 'Monitorizar com maior frequência. Alertar médico responsável.' :
                              'Parâmetros estáveis. Manter monitorização habitual.',
    };
  }
}
