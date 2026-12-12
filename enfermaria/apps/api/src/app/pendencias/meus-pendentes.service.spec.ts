import { podeVerRota } from '@org/shared';
import { MAXIMO_POR_TIPO, MeusPendentesService } from './meus-pendentes.service';

const AGORA = new Date('2026-11-30T15:00:00Z');
const MODELOS = ['medicacao', 'interconsulta', 'exame', 'pedidoInterno', 'pedidoCama', 'pedidoFarmacia', 'consulta', 'sessaoFisioterapia',
  'sessaoEspecialidade', 'manutencao', 'incidenteTI', 'pedidoTI', 'breakGlassAccess', 'eventoAdverso'] as const;

describe('MeusPendentesService', () => {
  let prisma: Record<(typeof MODELOS)[number], { findMany: jest.Mock }>;
  let tarefas: { listarPorResponsavel: jest.Mock }, resumo: { meuTurno: jest.Mock }, isbar: { listar: jest.Mock };
  let trocas: { listar: jest.Mock }, rh: Record<'minhasTrocasFolga' | 'trocasFolgaParaAprovar' | 'ausenciasParaAprovar', jest.Mock>;
  let service: MeusPendentesService;

  beforeEach(() => {
    const vazio = () => jest.fn().mockResolvedValue([]);
    prisma = Object.fromEntries(MODELOS.map((m) => [m, { findMany: vazio() }])) as typeof prisma;
    tarefas = { listarPorResponsavel: vazio() };
    resumo = { meuTurno: jest.fn().mockResolvedValue({ doentes: [] }) };
    isbar = { listar: jest.fn().mockResolvedValue({ doentes: [] }) };
    trocas = { listar: vazio() };
    rh = { minhasTrocasFolga: vazio(), trocasFolgaParaAprovar: vazio(), ausenciasParaAprovar: vazio() };
    service = new MeusPendentesService(prisma as never, tarefas as never, resumo as never, isbar as never, trocas as never, rh as never);
    jest.spyOn(service['logger'], 'error').mockImplementation(() => undefined);
  });

  const usadas = () => MODELOS.filter((m) => prisma[m].findMany.mock.calls.length > 0);
  const tipos = async (u: object) => (await service.listar({ sub: 'eu', ...u } as never, AGORA)).itens.map((i) => i.tipo);

  it('põe primeiro o que está em atraso, depois por prioridade e por prazo', async () => {
    const t = (id: string, prioridade: string, prazo: string | null) => ({ id, descricao: id, prioridade, prazo: prazo && new Date(prazo), doente: { nome: 'Ana' } });
    tarefas.listarPorResponsavel.mockResolvedValue([
      t('media', 'media', null), t('urgente', 'urgente', null), t('alta-tarde', 'alta', '2026-11-30T20:00:00Z'),
      t('alta-cedo', 'alta', '2026-11-30T16:00:00Z'), t('atrasada', 'baixa', '2026-11-30T14:00:00Z'),
    ]);
    const { itens } = await service.listar({ sub: 'eu', role: 'medico' }, AGORA);
    expect(itens.map((i) => i.id)).toEqual(['atrasada', 'urgente', 'alta-cedo', 'alta-tarde', 'media']);
    expect(itens[0]).toMatchObject({ tipo: 'tarefa', atrasado: true, href: '/tarefas', detalhe: 'Ana' });
  });

  it('uma fonte que falha não esconde as outras e vem indicada', async () => {
    prisma.interconsulta.findMany.mockRejectedValue(new Error('bd'));
    tarefas.listarPorResponsavel.mockResolvedValue([{ id: 't', descricao: 'x', prioridade: 'alta', prazo: null, doente: null }]);
    const r = await service.listar({ sub: 'eu', role: 'medico', subRole: 'cardiologista' }, AGORA);
    expect(r.itens.map((i) => i.id)).toEqual(['t']);
    expect(r.indisponiveis).toEqual(['interconsulta']);
  });

  it('limita cada tipo e diz que há mais', async () => {
    prisma.eventoAdverso.findMany.mockResolvedValue(Array.from({ length: MAXIMO_POR_TIPO + 1 }, (_, i) => ({ id: `e${i}`, descricao: 'x', gravidade: 'sem_dano' })));
    const r = await service.listar({ sub: 'eu', role: 'qualidade' }, AGORA);
    expect(r.itens).toHaveLength(MAXIMO_POR_TIPO);
    expect(r.haMais).toEqual(['eventoAdverso']);
  });

  it('enfermeiro: medicação, observações e cuidados dos seus doentes, com um só pedido', async () => {
    resumo.meuTurno.mockResolvedValue({ doentes: [
      { doente: { id: 'd1', nome: 'Ana' }, medicacao: { devidas: 1, emAtraso: 2 }, cuidados: { devidas: 1, emAtraso: 0 }, observacoesEmAtraso: [{}, {}] },
      { doente: { id: 'd2', nome: 'Rui' }, medicacao: { devidas: 0, emAtraso: 0 }, cuidados: { devidas: 0, emAtraso: 0 }, observacoesEmAtraso: [] },
    ] });
    const { itens } = await service.listar({ sub: 'eu', role: 'enfermeiro' }, AGORA);
    expect(itens.map((i) => [i.tipo, i.detalhe, i.quantidade, i.atrasado, i.href])).toEqual([
      ['medicacao', 'Ana', 3, true, '/mar?doente=d1'],
      ['observacao', 'Ana', 2, true, '/doentes/d1#vitais'],
      ['cuidado', 'Ana', 1, false, '/doentes/d1#cuidados'],
    ]);
    expect(resumo.meuTurno).toHaveBeenCalledTimes(1);
  });

  it('quem entregou a passagem não a tem por receber', async () => {
    const d = (id: string, autorId: string) => ({ doente: { nome: id }, recebida: { id, autorId } });
    isbar.listar.mockResolvedValue({ doentes: [d('minha', 'eu'), d('de-outro', 'outra'), { doente: { nome: 'x' }, recebida: null }] });
    const { itens } = await service.listar({ sub: 'eu', role: 'enfermeiro' }, AGORA);
    expect(itens.map((i) => i.id)).toEqual(['de-outro']);
  });

  it('trocas: só as que esperam a resposta ou a aprovação desta pessoa', async () => {
    const t = (id: string, estado: string, destinatarioId: string, podeAprovar = false) => ({ id, estado, destinatarioId, podeAprovar, solicitante: { nome: 'Ana' } });
    trocas.listar.mockResolvedValue([
      t('responder', 'pendente_destinatario', 'eu'), t('a-minha', 'pendente_destinatario', 'outra'),
      t('aprovar', 'pendente_chefe', 'outra', true), t('fechada', 'aprovado', 'eu'),
    ]);
    const { itens } = await service.listar({ sub: 'eu', role: 'enfermeiro' }, AGORA);
    expect(itens.map((i) => i.id)).toEqual(['responder', 'aprovar']);
  });

  it('pedidos internos: os da função, os que a pessoa aceitou e os que pediu (em aberto)', async () => {
    const onde = async (u: object) => {
      prisma.pedidoInterno.findMany.mockClear();
      await tipos(u);
      return prisma.pedidoInterno.findMany.mock.calls[0][0].where.OR;
    };
    const meus = { solicitadoPorId: 'eu', estado: { in: ['pendente', 'em_curso'] } };
    expect(await onde({ role: 'operacional', subRole: 'higiene_hospitalar' })).toEqual([{ estado: 'pendente', tipo: 'limpeza' }, { estado: 'em_curso', executadoPorId: 'eu' }, meus]);
    expect(await onde({ role: 'enfermeiro', subRole: 'generalista' })).toEqual([{ estado: 'em_curso', executadoPorId: 'eu' }, meus]);
  });

  it('pedidos internos: o pedido que fiz diz se está à espera ou a cargo de quem', async () => {
    prisma.pedidoInterno.findMany.mockResolvedValueOnce([
      { id: 'p1', descricao: 'Maca para TAC', prioridade: 'alta', localDestino: 'Imagiologia', estado: 'pendente', solicitadoPorId: 'eu', executadoPorId: null, executadoPor: null, doente: { nome: 'Duarte' } },
      { id: 'p2', descricao: 'Bomba', prioridade: 'urgente', localDestino: null, estado: 'em_curso', solicitadoPorId: 'eu', executadoPorId: 'op', executadoPor: { nome: 'Operacional' }, doente: null },
    ]);
    const r = await service.listar({ sub: 'eu', role: 'enfermeiro', subRole: 'generalista' });
    const det = Object.fromEntries(r.itens.filter((i) => i.tipo === 'pedidoInterno').map((i) => [i.id, i.detalhe]));
    expect(det).toEqual({ p1: 'Duarte · o seu pedido, à espera de ser aceite', p2: 'o seu pedido, a cargo de Operacional' });
  });

  it('propostas de prescrição: só dos doentes atribuídos ao médico no turno', async () => {
    await tipos({ role: 'medico', subRole: 'clinico_geral' });
    expect(prisma.medicacao.findMany.mock.calls[0][0].where).toMatchObject({
      estadoValidacao: 'pendente_medico', doente: { atribuicoesHorario: { some: { utilizadorId: 'eu' } } },
    });
  });

  // O menu não pode dar a um perfil dados que os ecrãs dele não mostram.
  it.each([
    [{ role: 'ti', subRole: 'it_admin' }, ['incidenteTI', 'manutencao', 'pedidoTI']],
    [{ role: 'farmaceutico', subRole: 'farmaceutico_hospitalar' }, ['medicacao', 'pedidoFarmacia', 'pedidoInterno']],
    [{ role: 'operacional', subRole: 'facilities' }, ['manutencao', 'pedidoInterno']],
    [{ role: 'auxiliar', subRole: 'apoio_geral' }, ['pedidoInterno']],
    [{ role: 'tecnico_saude', subRole: 'tec_rad' }, ['exame', 'pedidoInterno', 'sessaoEspecialidade', 'sessaoFisioterapia']],
    [{ role: 'qualidade', subRole: 'quality_manager' }, ['breakGlassAccess', 'eventoAdverso']],
    [{ role: 'direcao', subRole: 'ceo_hospitalar' }, ['breakGlassAccess']],
    [{ role: 'administrativo', subRole: 'front_desk' }, ['pedidoCama', 'pedidoInterno']],
  ])('%j só consulta as suas fontes', async (u, esperado) => {
    await tipos(u);
    expect(usadas().sort()).toEqual(esperado);
    expect(resumo.meuTurno).not.toHaveBeenCalled();
  });

  it('cada pendente leva a uma rota que a pessoa pode abrir', async () => {
    const perfis = [
      ['medico', 'cardiologista'], ['enfermeiro', 'chefe_enfermeiros'], ['auxiliar', 'apoio_geral'], ['tecnico_saude', 'tae'], ['farmaceutico', ''],
      ['administrativo', 'front_desk'], ['operacional', 'facilities'], ['ti', 'it_admin'], ['qualidade', ''], ['direcao', ''],
    ];
    const erros: string[] = [];
    for (const [role, subRole] of perfis) {
      const u = { sub: 'eu', role, subRole };
      for (const f of service['fontes'](u)) {
        const aplica = podeVerRota(f.rota, u) && (!f.para || f.para(u));
        if (!aplica && f.para?.(u)) erros.push(`${role}/${subRole}: pode agir em ${f.tipo}, mas não abre ${f.rota}`);
      }
    }
    expect(erros).toEqual([]);
  });
});
