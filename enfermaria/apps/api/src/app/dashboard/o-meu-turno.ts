import { HORAS_TURNO, MINUTOS_PASSAGEM, type TipoTurno } from '@org/shared';
import type { PrismaService } from '../prisma/prisma.service';
import { chaveDiaClinico, inicioDoDiaClinico, somarDiasClinicos } from '../common/clinico/dia-clinico.helper';

/** Quantos dias à frente se procura o próximo turno. */
const DIAS_A_FRENTE = 14;

interface Colega { id: string; nome: string; role: string }
export interface TurnoDoProfissional {
  tipo: TipoTurno;
  /** Dia da escala (YYYY-MM-DD). A noite de D vai das 00:00 às 08:00 de D+1. */
  dia: string;
  /** '' = escala geral. */
  servico: string;
  inicio: Date;
  fim: Date;
}
export interface OMeuTurno {
  agora: (TurnoDoProfissional & {
    /** Já acabou, mas ainda está nos 30 min de passagem. */
    emPassagem: boolean;
    /** Do mesmo grupo (enfermagem, médicos…): o mais experiente, como no ecrã Atribuições. */
    chefe: Colega | null;
    equipa: Colega[];
  }) | null;
  proximo: TurnoDoProfissional | null;
}

/** Início e fim de um turno de escala, na hora do hospital. */
export function horasDoTurno(tipo: TipoTurno, dia: string): { inicio: Date; fim: Date } {
  const base = inicioDoDiaClinico(new Date(`${dia}T12:00:00.000Z`));
  const doDia = tipo === 'noite' ? somarDiasClinicos(base, 1) : base;
  const { inicio, fim } = HORAS_TURNO[tipo];
  return { inicio: new Date(doDia.getTime() + inicio * 3_600_000), fim: new Date(doDia.getTime() + fim * 3_600_000) };
}

/**
 * Resumo do turno de quem pede, pela escala: o turno em que está agora (ou de que está a sair) com a
 * equipa e o chefe, e o próximo. Antes, o dashboard só via os turnos abertos à mão (`turnos`), que
 * com a escala ficam vazios: o "turno em curso" nunca aparecia.
 */
export async function oMeuTurno(prisma: PrismaService, utilizadorId: string, agora = new Date()): Promise<OMeuTurno> {
  const ontem = chaveDiaClinico(new Date(agora.getTime() - 86_400_000)); // a noite em curso é de ontem
  const desde = new Date(`${ontem}T00:00:00.000Z`);
  const ate = new Date(desde.getTime() + (DIAS_A_FRENTE + 1) * 86_400_000);
  const meus = await prisma.horarioTurnoProfissional.findMany({
    where: { utilizadorId, horarioTurno: { data: { gte: desde, lt: ate } } },
    select: { utilizador: { select: { role: true } }, horarioTurno: { select: { id: true, tipo: true, data: true, escalId: true, escala: { select: { servico: true } } } } },
  });
  const turnos = meus.map((m) => {
    const t = m.horarioTurno, dia = t.data.toISOString().slice(0, 10);
    return { id: t.id, escalId: t.escalId, tipo: t.tipo as TipoTurno, dia, servico: t.escala.servico, role: m.utilizador.role, ...horasDoTurno(t.tipo as TipoTurno, dia) };
  }).sort((a, b) => a.inicio.getTime() - b.inicio.getTime());

  const passagem = MINUTOS_PASSAGEM * 60_000;
  const atual = turnos.find((t) => t.inicio <= agora && agora < t.fim)
    ?? turnos.find((t) => t.fim <= agora && agora.getTime() < t.fim.getTime() + passagem);
  const seguinte = turnos.find((t) => t.inicio > agora);
  const proximo = seguinte ? { tipo: seguinte.tipo, dia: seguinte.dia, servico: seguinte.servico, inicio: seguinte.inicio, fim: seguinte.fim } : null;
  if (!atual) return { agora: null, proximo };

  // A equipa é a da mesma escala, no mesmo turno (os médicos e a enfermagem podem estar em turnos separados).
  const colegas = await prisma.horarioTurnoProfissional.findMany({
    where: { horarioTurno: { escalId: atual.escalId, tipo: atual.tipo, data: { gte: new Date(`${atual.dia}T00:00:00.000Z`), lte: new Date(`${atual.dia}T23:59:59.999Z`) } } },
    select: { utilizador: { select: { id: true, nome: true, role: true, ordemExperiencia: true } } },
  });
  const vistos = new Set<string>();
  const equipa = colegas.map((c) => c.utilizador)
    .filter((u) => !vistos.has(u.id) && !!vistos.add(u.id))
    .sort((a, b) => a.role.localeCompare(b.role) || (a.ordemExperiencia ?? 999) - (b.ordemExperiencia ?? 999) || a.nome.localeCompare(b.nome));
  const chefe = equipa.find((u) => u.role === atual.role) ?? null;
  const semOrdem = ({ id, nome, role }: Colega) => ({ id, nome, role });
  return {
    agora: {
      tipo: atual.tipo, dia: atual.dia, servico: atual.servico, inicio: atual.inicio, fim: atual.fim,
      emPassagem: atual.fim <= agora, chefe: chefe && semOrdem(chefe), equipa: equipa.map(semOrdem),
    },
    proximo,
  };
}
