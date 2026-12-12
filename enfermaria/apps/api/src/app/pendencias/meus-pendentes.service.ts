import { Injectable, Logger } from '@nestjs/common';
import { podeVerRota } from '@org/shared';
import { PrismaService } from '../prisma/prisma.service';
import { temPapel } from '../common/seguranca/roles.util';
import { inicioDoDiaClinico, somarDiasClinicos } from '../common/clinico/dia-clinico.helper';
import { filtroHorarioTurnoAtivo } from '../common/clinico/turno-em-curso';
import { TarefasService } from '../tarefas/tarefas.service';
import { ResumoDoenteService } from '../resumo-doente/resumo-doente.service';
import { PassagemIsbarService } from '../passagem-isbar/passagem-isbar.service';
import { TrocasService } from '../trocas/trocas.service';
import { RhService } from '../rh/rh.service';

type Utilizador = { sub: string; role: string; subRole?: string | null };
type Prioridade = 'urgente' | 'alta' | 'media' | 'baixa';

export interface Pendente {
  id: string;
  tipo: string;
  /** Texto do próprio registo (descrição da tarefa, nome do medicamento…). */
  titulo: string | null;
  /** Doente ou pessoa a quem diz respeito. */
  detalhe: string | null;
  quantidade?: number;
  prioridade: Prioridade;
  prazo: Date | null;
  atrasado: boolean;
  /** Ecrã onde se resolve. */
  href: string;
}
type Item = Omit<Pendente, 'tipo' | 'atrasado' | 'href' | 'prazo'> & { prazo?: Date | null; atrasado?: boolean; href?: string };

interface Fonte {
  tipo: string;
  /** Rota onde se resolve: quem não a pode abrir não recebe estes pendentes. */
  rota: string;
  /** Quem pode agir (como no @Roles da ação). */
  para?: (u: Utilizador) => boolean;
  obter: (u: Utilizador, agora: Date) => Promise<Item[]>;
}

/** Acima disto, a resposta diz que há mais desse tipo. */
export const MAXIMO_POR_TIPO = 50;

/** Que pedidos internos cabem a cada função (como no ecrã Operacional e no painel de transporte). */
export const PEDIDOS_DA_FUNCAO: Record<string, 'transporte' | 'esterilizacao' | 'limpeza' | 'equipamento'> = {
  transporte_interno: 'transporte', tae: 'transporte', cssd: 'esterilizacao',
  higiene_hospitalar: 'limpeza', equipamentos_medicos: 'equipamento', facilities: 'equipamento',
};

const papel = (...papeis: string[]) => (u: Utilizador) => temPapel(u, papeis);
const PESO: Record<Prioridade, number> = { urgente: 0, alta: 1, media: 2, baixa: 3 };

/**
 * "Os meus pendentes": tudo o que está à espera desta pessoa, num só sítio (tarefas, pedidos,
 * aprovações, medicação e observações em atraso…). Uma fonte que falhe não esconde as outras e vem
 * em `indisponiveis`: a lista vazia só significa "nada por fazer" se não houver nenhuma.
 */
@Injectable()
export class MeusPendentesService {
  private readonly logger = new Logger(MeusPendentesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tarefas: TarefasService,
    private readonly resumo: ResumoDoenteService,
    private readonly isbar: PassagemIsbarService,
    private readonly trocas: TrocasService,
    private readonly rh: RhService,
  ) {}

  async listar(u: Utilizador, agora = new Date()) {
    const fontes = this.fontes(u).filter((f) => podeVerRota(f.rota, u) && (!f.para || f.para(u)));
    const resultados = await Promise.allSettled(fontes.map(async (f) => f.obter(u, agora)));
    const itens: Pendente[] = [];
    const indisponiveis: string[] = [];
    const haMais: string[] = [];
    resultados.forEach((r, i) => {
      const { tipo, rota } = fontes[i];
      if (r.status === 'rejected') {
        this.logger.error(`Pendentes: falhou a fonte "${tipo}"`, r.reason instanceof Error ? r.reason.stack : String(r.reason));
        indisponiveis.push(tipo);
        return;
      }
      if (r.value.length > MAXIMO_POR_TIPO) haMais.push(tipo);
      for (const item of r.value.slice(0, MAXIMO_POR_TIPO)) {
        const prazo = item.prazo ?? null;
        itens.push({ ...item, tipo, prazo, atrasado: item.atrasado ?? (!!prazo && prazo < agora), href: item.href ?? rota });
      }
    });
    itens.sort((a, b) =>
      Number(b.atrasado) - Number(a.atrasado)
      || PESO[a.prioridade] - PESO[b.prioridade]
      || (a.prazo?.getTime() ?? Infinity) - (b.prazo?.getTime() ?? Infinity) || 0);
    return { itens, indisponiveis, haMais };
  }

  private fontes(u: Utilizador): Fonte[] {
    // Três fontes usam "O meu turno", que é pesado: um só pedido para todas.
    let turno: ReturnType<ResumoDoenteService['meuTurno']> | undefined;
    const meuTurno = () => (turno ??= this.resumo.meuTurno(u.sub));
    const take = MAXIMO_POR_TIPO + 1; // mais um, só para saber se há mais
    const p = this.prisma;
    const doente = { select: { nome: true } } as const;
    const fimDoDia = (agora: Date) => somarDiasClinicos(inicioDoDiaClinico(agora), 1);

    return [
      { tipo: 'tarefa', rota: '/tarefas', obter: async (u) => (await this.tarefas.listarPorResponsavel(u.sub)).map((t) => ({
        id: t.id, titulo: t.descricao, detalhe: t.doente?.nome ?? null, prioridade: t.prioridade, prazo: t.prazo })) },

      // ── Doentes atribuídos ──
      { tipo: 'medicacao', rota: '/mar', para: papel('enfermeiro'), obter: async () => (await meuTurno()).doentes
        .filter((l) => l.medicacao.emAtraso + l.medicacao.devidas > 0)
        .map((l) => ({ id: l.doente.id, titulo: null, detalhe: l.doente.nome, quantidade: l.medicacao.emAtraso + l.medicacao.devidas,
          prioridade: 'alta', atrasado: l.medicacao.emAtraso > 0, href: `/mar?doente=${l.doente.id}` })) },
      { tipo: 'observacao', rota: '/doentes', para: papel('enfermeiro'), obter: async () => (await meuTurno()).doentes
        .filter((l) => l.observacoesEmAtraso.length > 0)
        .map((l) => ({ id: l.doente.id, titulo: null, detalhe: l.doente.nome, quantidade: l.observacoesEmAtraso.length,
          prioridade: 'alta', atrasado: true, href: `/doentes/${l.doente.id}#vitais` })) },
      { tipo: 'cuidado', rota: '/doentes', para: papel('enfermeiro'), obter: async () => (await meuTurno()).doentes
        .filter((l) => l.cuidados.emAtraso + l.cuidados.devidas > 0)
        .map((l) => ({ id: l.doente.id, titulo: null, detalhe: l.doente.nome, quantidade: l.cuidados.emAtraso + l.cuidados.devidas,
          prioridade: 'media', atrasado: l.cuidados.emAtraso > 0, href: `/doentes/${l.doente.id}#cuidados` })) },
      { tipo: 'passagem', rota: '/passagem-turno', para: papel('enfermeiro', 'medico'), obter: async (u) => (await this.isbar.listar(u)).doentes
        // Quem entregou a passagem não a pode receber.
        .flatMap((d) => (d.recebida && d.recebida.autorId !== u.sub ? [{ id: d.recebida.id, titulo: null, detalhe: d.doente.nome, prioridade: 'alta' as const }] : [])) },
      { tipo: 'prescricaoProposta', rota: '/doentes', para: papel('medico'), obter: async (u, agora) => (await p.medicacao.findMany({
        where: { estadoValidacao: 'pendente_medico', ativo: false, deletedAt: null,
          doente: { ativo: true, atribuicoesHorario: { some: { utilizadorId: u.sub, horarioTurno: filtroHorarioTurnoAtivo(agora) } } } },
        select: { id: true, nome: true, dose: true, doenteId: true, doente }, orderBy: { iniciadoEm: 'asc' }, take,
      })).map((m) => ({ id: m.id, titulo: `${m.nome} ${m.dose}`, detalhe: m.doente.nome, prioridade: 'alta', href: `/doentes/${m.doenteId}#medicacao` })) },

      // ── Pedidos a outros profissionais ──
      { tipo: 'interconsulta', rota: '/interconsultas', para: papel('medico'), obter: async (u) => (await p.interconsulta.findMany({
        where: { OR: [...(u.subRole ? [{ estado: 'pendente' as const, especialidadeAlvo: u.subRole }] : []), { estado: 'aceite', medicoRespostaId: u.sub }] },
        select: { id: true, motivo: true, urgente: true, doente }, orderBy: { criadaEm: 'asc' }, take,
      })).map((i) => ({ id: i.id, titulo: i.motivo, detalhe: i.doente.nome, prioridade: i.urgente ? 'urgente' : 'media' })) },
      { tipo: 'exame', rota: '/worklist', para: papel('tec_rad'), obter: async () => (await p.exame.findMany({
        where: { estado: { in: ['solicitado', 'em_progresso'] }, tipo: { in: ['rx', 'eco', 'tc', 'rmn'] } },
        select: { id: true, descricao: true, urgente: true, doente }, orderBy: [{ urgente: 'desc' }, { criadoEm: 'asc' }], take,
      })).map((e) => ({ id: e.id, titulo: e.descricao, detalhe: e.doente.nome, prioridade: e.urgente ? 'urgente' : 'media' })) },
      // Os da função (por aceitar), os que a pessoa aceitou e os que ela pediu e ainda estão em aberto
      // (o enfermeiro pede o transporte e acompanha-o até ser feito).
      { tipo: 'pedidoInterno', rota: '/pedidos-internos', obter: async (u) => {
        const tipo = PEDIDOS_DA_FUNCAO[u.subRole ?? ''];
        return (await p.pedidoInterno.findMany({
          where: { OR: [...(tipo ? [{ estado: 'pendente' as const, tipo }] : []), { estado: 'em_curso', executadoPorId: u.sub },
            { solicitadoPorId: u.sub, estado: { in: ['pendente' as const, 'em_curso' as const] } }] },
          select: { id: true, descricao: true, prioridade: true, localDestino: true, estado: true, solicitadoPorId: true, executadoPorId: true,
            executadoPor: { select: { nome: true } }, doente }, orderBy: [{ prioridade: 'desc' }, { criadoEm: 'asc' }], take,
        })).map((x) => {
          const onde = x.doente?.nome ?? x.localDestino;
          const meuPedido = x.solicitadoPorId === u.sub && x.executadoPorId !== u.sub;
          const estado = x.estado === 'pendente' ? 'o seu pedido, à espera de ser aceite' : `o seu pedido, a cargo de ${x.executadoPor?.nome ?? '—'}`;
          return { id: x.id, titulo: x.descricao, detalhe: meuPedido ? [onde, estado].filter(Boolean).join(' · ') : onde, prioridade: x.prioridade };
        });
      } },
      { tipo: 'pedidoCama', rota: '/camas', para: papel('administrativo', 'chefe_enfermeiros', 'supervisor_enfermagem'), obter: async () => (await p.pedidoCama.findMany({
        where: { estado: 'pedido' },
        select: { id: true, servicoDestino: true, prioridade: true, nomeTemporario: true, doente }, orderBy: [{ prioridade: 'desc' }, { pedidoEm: 'asc' }], take,
      })).map((x) => ({ id: x.id, titulo: x.servicoDestino, detalhe: x.doente?.nome ?? x.nomeTemporario, prioridade: x.prioridade === 'urgente' ? 'urgente' : 'media' })) },
      { tipo: 'prescricaoValidar', rota: '/farmacia', para: papel('farmaceutico'), obter: async () => (await p.medicacao.findMany({
        where: { ativo: true, estadoValidacao: null, deletedAt: null },
        select: { id: true, nome: true, dose: true, doente }, orderBy: { iniciadoEm: 'asc' }, take,
      })).map((m) => ({ id: m.id, titulo: `${m.nome} ${m.dose}`, detalhe: m.doente.nome, prioridade: 'alta' })) },
      // Só os já aprovados: antes disso, a farmácia não os pode dispensar.
      { tipo: 'pedidoFarmacia', rota: '/farmacia', para: papel('farmaceutico'), obter: async () => (await p.pedidoFarmacia.findMany({
        where: { estado: 'aprovado' },
        select: { id: true, servico: true, quantidade: true, stockItem: { select: { nome: true, unidade: true } } }, orderBy: { criadoEm: 'asc' }, take,
      })).map((x) => ({ id: x.id, titulo: `${x.stockItem.nome} (${x.quantidade} ${x.stockItem.unidade})`, detalhe: x.servico, prioridade: 'media' })) },

      // ── Agenda de hoje (o que ainda não foi feito, incluindo sessões de dias anteriores) ──
      { tipo: 'consulta', rota: '/consultas', para: papel('medico'), obter: async (u, agora) => (await p.consulta.findMany({
        where: { medicoId: u.sub, estado: 'agendada', dataHora: { gte: inicioDoDiaClinico(agora), lt: fimDoDia(agora) } },
        select: { id: true, dataHora: true, nomeDoente: true, doente }, orderBy: { dataHora: 'asc' }, take,
      })).map((c) => ({ id: c.id, titulo: null, detalhe: c.doente?.nome ?? c.nomeDoente, prioridade: 'media', prazo: c.dataHora })) },
      { tipo: 'sessao', rota: '/fisioterapia', para: papel('tecnico_saude'), obter: async (u, agora) => (await p.sessaoFisioterapia.findMany({
        where: { fisioterapeutaId: u.sub, estado: 'agendada', data: { lt: fimDoDia(agora) } },
        select: { id: true, data: true, descricao: true, doente }, orderBy: { data: 'asc' }, take,
      })).map((s) => ({ id: s.id, titulo: s.descricao, detalhe: s.doente.nome, prioridade: 'media', prazo: s.data })) },
      { tipo: 'sessaoEspecialidade', rota: '/especialidades', para: papel('tecnico_saude'), obter: async (u, agora) => (await p.sessaoEspecialidade.findMany({
        where: { profissionalId: u.sub, estado: 'agendada', data: { lt: fimDoDia(agora) } },
        select: { id: true, data: true, descricao: true, doente }, orderBy: { data: 'asc' }, take,
      })).map((s) => ({ id: s.id, titulo: s.descricao, detalhe: s.doente.nome, prioridade: 'media', prazo: s.data })) },

      // ── Equipamentos e TI: os meus e os que ainda não têm ninguém ──
      { tipo: 'manutencao', rota: '/equipamentos', para: papel('operacional', 'ti'), obter: async (u) => (await p.manutencao.findMany({
        where: { estado: { in: ['pendente', 'em_curso'] },
          OR: [{ tecnicoId: u.sub }, ...(temPapel(u, ['facilities', 'equipamentos_medicos']) ? [{ tecnicoId: null }] : [])] },
        select: { id: true, descricao: true, prioridade: true, equipamento: { select: { nome: true } } }, orderBy: { dataReporte: 'asc' }, take,
      })).map((m) => ({ id: m.id, titulo: m.descricao, detalhe: m.equipamento.nome,
        prioridade: m.prioridade === 'urgente' || m.prioridade === 'alta' || m.prioridade === 'baixa' ? m.prioridade : 'media' })) },
      { tipo: 'incidenteTI', rota: '/incidentes-ti', para: papel('ti'), obter: async (u) => (await p.incidenteTI.findMany({
        where: { estado: { in: ['aberto', 'em_analise'] }, OR: [{ responsavelId: u.sub }, { responsavelId: null }] },
        select: { id: true, titulo: true, prioridade: true }, orderBy: [{ prioridade: 'desc' }, { criadoEm: 'asc' }], take,
      })).map((i) => ({ id: i.id, titulo: i.titulo, detalhe: null, prioridade: i.prioridade === 'critica' ? 'urgente' : i.prioridade })) },
      { tipo: 'pedidoTI', rota: '/pedidos-ti', para: papel('ti'), obter: async (u) => (await p.pedidoTI.findMany({
        where: { estado: { in: ['pendente', 'em_curso'] }, OR: [{ responsavelId: u.sub }, { responsavelId: null }] },
        select: { id: true, titulo: true, urgente: true }, orderBy: [{ urgente: 'desc' }, { criadoEm: 'asc' }], take,
      })).map((x) => ({ id: x.id, titulo: x.titulo, detalhe: null, prioridade: x.urgente ? 'urgente' : 'media' })) },

      // ── Pessoas, qualidade e segurança ──
      { tipo: 'trocaTurno', rota: '/trocas', obter: async (u) => (await this.trocas.listar(u.sub))
        .filter((t) => (t.estado === 'pendente_destinatario' && t.destinatarioId === u.sub) || t.podeAprovar)
        .map((t) => ({ id: t.id, titulo: null, detalhe: t.solicitante.nome, prioridade: 'media' })) },
      { tipo: 'trocaFolga', rota: '/horarios', obter: async (u) => {
        const [minhas, paraAprovar] = await Promise.all([this.rh.minhasTrocasFolga(u.sub), this.rh.trocasFolgaParaAprovar(u.sub)]);
        const porResponder = minhas.filter((t) => t.estado === 'pendente' && t.destinatarioId === u.sub);
        return [...new Map([...porResponder, ...paraAprovar].map((t) => [t.id, t])).values()]
          .map((t) => ({ id: t.id, titulo: null, detalhe: t.solicitante.nome, prioridade: 'media' }));
      } },
      { tipo: 'ausencia', rota: '/ferias', obter: async (u) => (await this.rh.ausenciasParaAprovar(u.sub))
        .map((a) => ({ id: a.id, titulo: null, detalhe: a.utilizador.nome, prioridade: 'media' })) },
      { tipo: 'acessoEmergencia', rota: '/acessos-emergencia', para: papel('direcao', 'qualidade', 'chefe_enfermeiros'), obter: async () => (await p.breakGlassAccess.findMany({
        where: { revistoEm: null }, select: { id: true, utilizador: { select: { nome: true } } }, orderBy: { criadoEm: 'asc' }, take,
      })).map((a) => ({ id: a.id, titulo: null, detalhe: a.utilizador.nome, prioridade: 'alta' })) },
      { tipo: 'eventoAdverso', rota: '/eventos-adversos', para: papel('qualidade'), obter: async () => (await p.eventoAdverso.findMany({
        where: { estado: { in: ['aberto', 'em_investigacao'] } },
        select: { id: true, descricao: true, gravidade: true }, orderBy: { ocorridoEm: 'asc' }, take,
      })).map((e) => ({ id: e.id, titulo: e.descricao, detalhe: null, prioridade: e.gravidade === 'dano_grave' || e.gravidade === 'obito' ? 'urgente' : 'media' })) },
    ];
  }
}
