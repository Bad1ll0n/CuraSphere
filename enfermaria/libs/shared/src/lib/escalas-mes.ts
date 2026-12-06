/**
 * As escalas de um mês: a geral (`servico` vazio) e uma por serviço (PROD-17). Os ecrãs só pediam a
 * geral: com os turnos numa escala de serviço, o horário aparecia vazio.
 */
export interface EscalaDoMes<T> {
  id: string;
  servico: string;
  turnos: T[];
}

interface TurnoComProfissionais {
  profissionais: { utilizador: { id: string } }[];
}

/**
 * A escala a mostrar a quem gere. Sem escolha, é a geral ou, se não existir, a primeira. Escolher a
 * geral (`''`) quando não existe devolve `null`: é assim que se chega ao ecrã para a criar.
 */
export function escalaEscolhida<T, E extends EscalaDoMes<T>>(escalas: readonly E[], servico: string | null): E | null {
  if (servico === '') return escalas.find((e) => e.servico === '') ?? null;
  return escalas.find((e) => e.servico === servico) ?? escalas.find((e) => e.servico === '') ?? escalas[0] ?? null;
}

/**
 * Os turnos a considerar para um profissional: os da escala geral e os das escalas de serviço em
 * que tem algum turno (as dos outros serviços não lhe dizem respeito). Os dele vêm primeiro: o
 * calendário mostra um turno de cada tipo por dia, e o de um colega não pode tapar o seu.
 */
export function turnosDoProfissional<T extends TurnoComProfissionais>(
  escalas: readonly EscalaDoMes<T>[],
  utilizadorId: string | undefined,
): T[] {
  const meu = (t: T) => t.profissionais.some((p) => p.utilizador.id === utilizadorId);
  const turnos = escalas.filter((e) => e.servico === '' || e.turnos.some(meu)).flatMap((e) => e.turnos);
  return [...turnos.filter(meu), ...turnos.filter((t) => !meu(t))];
}
