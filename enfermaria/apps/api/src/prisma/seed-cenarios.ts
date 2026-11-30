/**
 * Seed de CENÁRIOS DE TESTE — dados fictícios para experimentar a aplicação com cada conta de
 * `seed-test-users` (00001 a 00017).
 *
 * - Só acrescenta: não apaga nem altera registos existentes.
 * - Tudo numa transacção: se falhar a meio, nada fica gravado.
 * - Se já houver doentes `CEN-`, não faz nada (não duplica).
 * - Recusa correr em produção ou numa base de dados que não seja local.
 *
 * Os clínicos ficam atribuídos em todos os turnos de ontem até daqui a 14 dias, para haver
 * doentes a qualquer hora a que se teste.
 *
 * Executar: cd apps/api && npx ts-node --transpile-only src/prisma/seed-cenarios.ts
 */
import './carregar-env'; // QA-27: antes de tudo — a cifragem lê a chave ao ser importada
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { calcularNEWS2Detalhado } from '@org/shared';
import { PrismaClient } from '../generated/prisma';
import { criarClienteComEncriptacao } from '../app/prisma/encryption.middleware';
import { turnoActual } from '../app/doentes/listagem-doentes.service';
import { inicioDoDiaClinico } from '../app/common/clinico/dia-clinico.helper';
import { abrirEpisodiosEmFalta } from './episodios-seed';

const PREFIXO = 'CEN-';
const SERVICO = 'internamento';
const H = 3600_000;
const DIA = 24 * H;
const DIAS_DE_ESCALA = 14;

type Perfil = 'normal' | 'vigiar' | 'critico';
interface DoenteCenario {
  nome: string; nasc: string; sexo: 'masculino' | 'feminino'; diag: string; peso: number;
  estado: 'estavel' | 'grave' | 'critico' | 'alta_prevista'; perfil: Perfil; isolamento?: string;
}

const INTERNADOS: DoenteCenario[] = [
  { nome: 'Amélia Teste Nogueira', nasc: '1944-03-12', sexo: 'feminino', diag: 'Pneumonia adquirida na comunidade', peso: 61, estado: 'grave', perfil: 'vigiar' },
  { nome: 'Bernardo Teste Lopes', nasc: '1951-07-02', sexo: 'masculino', diag: 'Insuficiência cardíaca descompensada', peso: 84, estado: 'grave', perfil: 'vigiar' },
  { nome: 'Celeste Teste Ramos', nasc: '1938-11-23', sexo: 'feminino', diag: 'Sépsis com ponto de partida urinário', peso: 58, estado: 'critico', perfil: 'critico' },
  { nome: 'Duarte Teste Pinto', nasc: '1967-01-30', sexo: 'masculino', diag: 'AVC isquémico', peso: 79, estado: 'grave', perfil: 'vigiar' },
  { nome: 'Elvira Teste Moura', nasc: '1972-05-18', sexo: 'feminino', diag: 'Colecistite aguda', peso: 70, estado: 'estavel', perfil: 'normal' },
  { nome: 'Fausto Teste Neves', nasc: '1959-09-09', sexo: 'masculino', diag: 'DPOC agudizada', peso: 73, estado: 'estavel', perfil: 'normal' },
  { nome: 'Glória Teste Antunes', nasc: '1947-12-01', sexo: 'feminino', diag: 'Fratura do colo do fémur', peso: 55, estado: 'estavel', perfil: 'normal' },
  { nome: 'Horácio Teste Vaz', nasc: '1955-04-14', sexo: 'masculino', diag: 'Enfarte agudo do miocárdio', peso: 88, estado: 'estavel', perfil: 'normal' },
  { nome: 'Irene Teste Brito', nasc: '1980-08-27', sexo: 'feminino', diag: 'Epilepsia, em estudo', peso: 64, estado: 'estavel', perfil: 'normal' },
  { nome: 'Jacinto Teste Melo', nasc: '1949-02-05', sexo: 'masculino', diag: 'Infeção por MRSA em ferida', peso: 77, estado: 'estavel', perfil: 'normal', isolamento: 'Contacto (MRSA)' },
  { nome: 'Laura Teste Simões', nasc: '1990-06-16', sexo: 'feminino', diag: 'Pielonefrite aguda', peso: 60, estado: 'alta_prevista', perfil: 'normal' },
  { nome: 'Matias Teste Faria', nasc: '1963-10-21', sexo: 'masculino', diag: 'Diabetes descompensada', peso: 92, estado: 'alta_prevista', perfil: 'normal' },
];

/** Que internados (posição na lista) vê cada conta clínica. */
const TODOS = INTERNADOS.map((_, i) => i);
const ATRIBUICOES: Record<string, number[]> = {
  '00002': [0, 1, 2, 3, 4, 5],
  '00003': [0, 1, 2, 3, 4, 5],
  '00004': TODOS,
  '00011': TODOS,
  '00012': [1, 2, 7],
  '00013': [3, 8],
  '00014': TODOS,
  '00015': TODOS,
};

const VITAIS: Record<Perfil, { pressaoSistolica: number; pressaoDiastolica: number; pulso: number; temperatura: number; saturacaoO2: number; frequenciaRespiratoria: number; avpu: string; o2Suplementar: boolean }> = {
  normal: { pressaoSistolica: 126, pressaoDiastolica: 74, pulso: 76, temperatura: 36.7, saturacaoO2: 97, frequenciaRespiratoria: 16, avpu: 'A', o2Suplementar: false },
  vigiar: { pressaoSistolica: 108, pressaoDiastolica: 64, pulso: 98, temperatura: 38.2, saturacaoO2: 94, frequenciaRespiratoria: 21, avpu: 'A', o2Suplementar: false },
  critico: { pressaoSistolica: 88, pressaoDiastolica: 50, pulso: 124, temperatura: 39.2, saturacaoO2: 91, frequenciaRespiratoria: 26, avpu: 'A', o2Suplementar: true },
};

interface Prescricao { d: number; dci: string; valor: number; un: string; via: string; freq: string; indicacao: string; validada: boolean }
const PRESCRICOES: Prescricao[] = [
  { d: 0, dci: 'Ceftriaxona', valor: 1, un: 'g', via: 'iv', freq: '1x/dia', indicacao: 'Pneumonia', validada: true },
  { d: 0, dci: 'Paracetamol', valor: 1, un: 'g', via: 'oral', freq: '8/8h', indicacao: 'Febre', validada: true },
  { d: 1, dci: 'Furosemida', valor: 40, un: 'mg', via: 'iv', freq: '2x/dia', indicacao: 'Insuficiência cardíaca', validada: true },
  { d: 1, dci: 'Bisoprolol', valor: 2.5, un: 'mg', via: 'oral', freq: '1x/dia', indicacao: 'Insuficiência cardíaca', validada: false },
  { d: 2, dci: 'Meropenem', valor: 1, un: 'g', via: 'iv', freq: '8/8h', indicacao: 'Sépsis', validada: false },
  { d: 3, dci: 'Ácido acetilsalicílico', valor: 100, un: 'mg', via: 'oral', freq: '1x/dia', indicacao: 'AVC isquémico', validada: true },
  { d: 4, dci: 'Metronidazol', valor: 500, un: 'mg', via: 'iv', freq: '8/8h', indicacao: 'Colecistite', validada: true },
  { d: 4, dci: 'Paracetamol', valor: 1, un: 'g', via: 'iv', freq: 'SOS', indicacao: 'Dor', validada: true },
  { d: 5, dci: 'Prednisolona', valor: 40, un: 'mg', via: 'oral', freq: '1x/dia', indicacao: 'DPOC agudizada', validada: false },
  { d: 6, dci: 'Enoxaparina sódica', valor: 40, un: 'mg', via: 'sc', freq: '1x/dia', indicacao: 'Prevenção de trombose', validada: true },
  { d: 7, dci: 'Atorvastatina', valor: 40, un: 'mg', via: 'oral', freq: '1x/dia', indicacao: 'Após enfarte', validada: true },
  { d: 9, dci: 'Vancomicina', valor: 1, un: 'g', via: 'iv', freq: '12/12h', indicacao: 'MRSA', validada: false },
];

const STOCK = [
  { nome: 'Paracetamol 1 g comprimido', tipo: 'medicamento', quantidade: 420, quantidadeMinima: 100, unidade: 'comp', preco: '0.04' },
  { nome: 'Meropenem 1 g frasco', tipo: 'medicamento', quantidade: 6, quantidadeMinima: 20, unidade: 'frasco', preco: '7.90' },
  { nome: 'Vancomicina 1 g frasco', tipo: 'medicamento', quantidade: 14, quantidadeMinima: 15, unidade: 'frasco', preco: '4.20', validadeDias: 20 },
  { nome: 'Compressas esterilizadas', tipo: 'material', quantidade: 800, quantidadeMinima: 200, unidade: 'un', preco: '0.06' },
  { nome: 'Luvas de nitrilo M', tipo: 'consumivel', quantidade: 90, quantidadeMinima: 150, unidade: 'par', preco: '0.08' },
] as const;

function exigirBaseLocal(url: string) {
  if (process.env['NODE_ENV'] === 'production') throw new Error('seed-cenarios: recusado em produção.');
  const host = new URL(url).hostname;
  if (!['localhost', '127.0.0.1', '[::1]'].includes(host)) throw new Error('seed-cenarios: só corre numa base de dados local.');
}

async function main() {
  const url = process.env['DATABASE_URL'] ?? '';
  if (!url) throw new Error('seed-cenarios: falta a DATABASE_URL.');
  exigirBaseLocal(url);

  const pool = new Pool({ connectionString: url });
  const base = new PrismaClient({ adapter: new PrismaPg(pool) });
  // Com o cliente que cifra, como a API (nome do doente cifrado e pesquisável).
  const prisma = criarClienteComEncriptacao(base) as unknown as PrismaClient;
  try {
    const ja = await base.doente.count({ where: { numeroProcesso: { startsWith: PREFIXO } } });
    if (ja > 0) { console.log(`seed-cenarios: já existem ${ja} doentes ${PREFIXO} — nada a fazer`); return; }

    const contas = await base.utilizador.findMany({ where: { numeroFuncionario: { gte: '00001', lte: '00017' } }, select: { id: true, numeroFuncionario: true } });
    const ids = new Map(contas.map((c) => [c.numeroFuncionario, c.id]));
    const u = (num: string): string => {
      const id = ids.get(num);
      if (!id) throw new Error(`seed-cenarios: falta o utilizador ${num} — correr seed-test-users primeiro`);
      return id;
    };

    await prisma.$transaction(async (tx) => { await semear(tx as unknown as PrismaClient, u); }, { timeout: 120_000, maxWait: 10_000 });
    console.log('seed-cenarios: cenários criados.');
  } finally {
    await base.$disconnect();
    await pool.end();
  }
}

async function semear(tx: PrismaClient, u: (num: string) => string) {
  const agora = Date.now();
  const em = (horas: number) => new Date(agora + horas * H);
  const hoje = inicioDoDiaClinico();
  const hojeAs = (hora: number, dias = 0) => new Date(hoje.getTime() + dias * DIA + hora * H);

  // ── Camas e doentes ───────────────────────────────────────────────────────
  const doentes: string[] = [];
  for (const [i, d] of INTERNADOS.entries()) {
    const n = String(i + 1).padStart(2, '0');
    const cama = await tx.cama.create({ data: { numero: `${PREFIXO}${n}`, quarto: `T${Math.floor(i / 2) + 1}`, servico: SERVICO, piso: 2, estado: 'ocupada', isolamento: !!d.isolamento } });
    const doente = await tx.doente.create({
      data: {
        nome: d.nome, numeroProcesso: `${PREFIXO}${n}`, dataNascimento: new Date(d.nasc), sexo: d.sexo, estado: d.estado,
        diagnosticoPrincipal: d.diag, estadoRegisto: 'internado', tipoVisita: 'internamento', camaId: cama.id,
        administrativoAdmissaoId: u('00007'), dataAdmissao: new Date(agora - (1 + (i % 5)) * DIA),
        dataAltaPrevista: new Date(agora + (d.estado === 'alta_prevista' ? 1 : 5) * DIA),
        emIsolamento: !!d.isolamento, motivoIsolamento: d.isolamento,
        pesoReferenciaKg: d.peso, pesoReferenciaEm: em(-20), pesoReferenciaFonte: 'medido',
        avaliacaoAlergias: i === 0 || i === 4 ? 'com_alergias' : 'sem_alergias_conhecidas',
        avaliacaoAlergiasEm: em(-20), avaliacaoAlergiasPorId: u('00003'),
      },
    });
    doentes.push(doente.id);
  }
  for (const [numero, estado] of [['L1', 'livre'], ['L2', 'livre'], ['L3', 'em_limpeza']] as const) {
    await tx.cama.create({ data: { numero: `${PREFIXO}${numero}`, quarto: 'T7', servico: SERVICO, piso: 2, estado } });
  }
  const ambulatorio: string[] = [];
  for (const [i, nome] of ['Norberto Teste Cruz', 'Olinda Teste Reis', 'Paulo Teste Serra'].entries()) {
    const d = await tx.doente.create({ data: { nome, numeroProcesso: `${PREFIXO}A${i + 1}`, dataNascimento: new Date(1960 + i * 9, i, 10), estadoRegisto: 'ambulatorio', tipoVisita: i === 2 ? 'urgencia' : 'consulta', administrativoAdmissaoId: u('00007') } });
    ambulatorio.push(d.id);
  }
  const aguardaCama = await tx.doente.create({ data: { nome: 'Quitéria Teste Dias', numeroProcesso: `${PREFIXO}P1`, dataNascimento: new Date('1958-02-11'), sexo: 'feminino', estadoRegisto: 'pendente_cama', diagnosticoPrincipal: 'Celulite', administrativoAdmissaoId: u('00007') } });
  await tx.pedidoCama.create({ data: { doenteId: aguardaCama.id, origem: 'admissao', servicoDestino: SERVICO, sexo: 'feminino', prioridade: 'urgente', diagnostico: 'Celulite', pedidoPorId: u('00007'), pedidoEm: em(-2) } });
  await abrirEpisodiosEmFalta(tx);

  // ── Escala: todos os turnos, de ontem a daqui a 14 dias ───────────────────
  const diaDaEscala = turnoActual(new Date(agora)).data.gte.getTime();
  for (let k = -1; k <= DIAS_DE_ESCALA; k++) {
    const data = new Date(diaDaEscala + k * DIA);
    const chave = { mes: data.getUTCMonth() + 1, ano: data.getUTCFullYear(), servico: SERVICO };
    const escala = await tx.escala.upsert({ where: { mes_ano_servico: chave }, update: {}, create: { ...chave, criadaPorId: u('00015') } });
    for (const tipo of ['manha', 'tarde', 'noite'] as const) {
      const turno = await tx.horarioTurno.create({ data: { tipo, data, escalId: escala.id } });
      await tx.horarioTurnoProfissional.createMany({ data: Object.keys(ATRIBUICOES).map((num) => ({ horarioTurnoId: turno.id, utilizadorId: u(num) })) });
      await tx.atribuicaoHorarioTurno.createMany({
        data: Object.entries(ATRIBUICOES).flatMap(([num, lista]) => lista.map((i) => ({ horarioTurnoId: turno.id, doenteId: doentes[i], utilizadorId: u(num), atribuidoPorId: u('00015') }))),
      });
    }
  }

  // ── Clínica ───────────────────────────────────────────────────────────────
  for (const [i, d] of INTERNADOS.entries()) {
    const v = VITAIS[d.perfil];
    // Evolução nas últimas 24 h: quem está pior começou melhor. O doente 6 fica com a avaliação em atraso.
    for (let k = 0; k < 6; k++) {
      const medidos = d.perfil === 'normal' || k < 3 ? { ...v, pulso: v.pulso + k } : { ...VITAIS.normal, pulso: 80 + k };
      const s = calcularNEWS2Detalhado(medidos);
      const data = em(-(i === 5 ? 14 : 1) - k * 4);
      await tx.sinalVital.create({
        data: {
          ...medidos, doenteId: doentes[i], registadoPorId: u('00003'), data, registadoEm: data,
          news2: s.score, news2Completo: s.completo, news2ParametroIsolado3: s.parametroIsoladoTres,
          dor: i % 4, escalaDor: 'numerica',
        },
      });
    }
  }

  for (const p of PRESCRICOES) {
    const cat = await tx.catalogoMedicamento.findFirst({ where: { dci: p.dci, ativo: true }, select: { id: true, codigoATC: true } });
    const med = await tx.medicacao.create({
      data: {
        nome: p.dci, dose: `${String(p.valor).replace('.', ',')} ${p.un}`, doseValor: p.valor, doseUnidade: p.un, via: p.via, frequencia: p.freq,
        indicacao: p.indicacao, doenteId: doentes[p.d], prescritoPorId: u('00002'), iniciadoEm: em(-10), assinadoEm: em(-10), assinadoPorId: u('00002'),
        dci: p.dci, catalogoId: cat?.id, codigoATC: cat?.codigoATC,
        // Sem estado = por validar: é a lista de trabalho da farmácia (00006).
        ...(p.validada ? { estadoValidacao: 'aprovada', validadoPorId: u('00006'), validadaEm: em(-9) } : {}),
      },
    });
    if (p.freq === 'SOS') {
      await tx.registoMedicacao.create({ data: { medicacaoId: med.id, doenteId: doentes[p.d], administradoPorId: u('00003'), administradoEm: em(-7), registadoEm: em(-7), justificacaoSOS: 'Dor 6/10 após mobilização' } });
    }
  }

  await tx.alergia.createMany({ data: [
    { doenteId: doentes[0], alergenio: 'Ibuprofeno', tipo: 'medicamento', severidade: 'moderada', reacao: 'Urticária', certeza: 'confirmada', fonte: 'doente' },
    { doenteId: doentes[4], alergenio: 'Penicilina', tipo: 'medicamento', severidade: 'anafilaxia', reacao: 'Anafilaxia', certeza: 'confirmada', fonte: 'processo' },
  ] });
  await tx.alertaClinico.createMany({ data: [
    { doenteId: doentes[2], tipo: 'news2', mensagem: 'Cenário de teste: NEWS2 elevado — reavaliação médica imediata', severidade: 3, urgencia: true },
    { doenteId: doentes[0], tipo: 'news2', mensagem: 'Cenário de teste: agravamento dos sinais vitais', severidade: 2 },
  ] });

  const tarefa = (d: number, descricao: string, prioridade: 'baixa' | 'media' | 'alta' | 'urgente', prazoH: number, quem: { grupoResponsavel?: string; responsavelId?: string }, tipo: 'clinica' | 'logistica' = 'clinica') =>
    ({ doenteId: doentes[d], descricao, prioridade, prazo: em(prazoH), tipo, criadoPorId: u('00002'), ...quem });
  await tx.tarefa.createMany({ data: [
    tarefa(2, 'Colher hemoculturas', 'urgente', -1, { grupoResponsavel: 'enfermeiro' }),
    tarefa(1, 'Registar balanço hídrico', 'alta', 3, { grupoResponsavel: 'enfermeiro' }),
    tarefa(3, 'Reavaliar défice neurológico', 'alta', 2, { grupoResponsavel: 'medico' }),
    tarefa(4, 'Apoio na higiene e levante', 'media', 2, { grupoResponsavel: 'auxiliar' }, 'logistica'),
    tarefa(6, 'Treino de marcha com andarilho', 'media', 4, { responsavelId: u('00005') }),
    tarefa(3, 'Acompanhar a TAC', 'alta', 2, { responsavelId: u('00017') }),
    tarefa(10, 'Preparar transporte para a alta', 'media', 20, { responsavelId: u('00016') }, 'logistica'),
    tarefa(11, 'Levar cadeira de rodas ao quarto', 'media', 3, { responsavelId: u('00008') }, 'logistica'),
    tarefa(7, 'Rever ecocardiograma', 'alta', 5, { responsavelId: u('00012') }),
    tarefa(8, 'Rever EEG', 'alta', 5, { responsavelId: u('00013') }),
    tarefa(10, 'Rever critérios de alta', 'media', 6, { responsavelId: u('00011') }),
    tarefa(2, 'Confirmar dotação para doente crítico', 'alta', 2, { responsavelId: u('00014') }),
    tarefa(9, 'Verificar medidas de isolamento', 'alta', 4, { responsavelId: u('00015') }),
  ] });

  for (const [d, plano] of [[0, 'Manter antibiótico e reavaliar em 24 h'], [1, 'Diurético e controlo do peso'], [3, 'Vigilância neurológica e reabilitação']] as const) {
    await tx.notaClinica.create({ data: { doenteId: doentes[d], autorId: u('00002'), subjetivo: 'Refere ligeira melhoria.', objetivo: 'Sinais vitais registados no processo.', avaliacao: INTERNADOS[d].diag, plano } });
    await tx.notaTurno.create({ data: { doenteId: doentes[d], autorId: u('00003'), texto: 'Cenário de teste: noite sem intercorrências. Manter vigilância.' } });
  }
  await tx.prescricaoDieta.createMany({ data: [
    { doenteId: doentes[1], tipo: 'outra', restricoes: ['sem sal'], observacoes: 'Restrição hídrica de 1,5 L', criadaPorId: u('00002') },
    { doenteId: doentes[4], tipo: 'jejum', restricoes: [], criadaPorId: u('00002') },
    { doenteId: doentes[11], tipo: 'diabetica', restricoes: [], criadaPorId: u('00002') },
  ] });
  await tx.dispositivoInvasivo.createMany({ data: [
    { doenteId: doentes[2], tipo: 'sonda_vesical', dataInsercao: em(-50), inseridoPorId: u('00003') },
    { doenteId: doentes[0], tipo: 'cateter_venoso_periferico', localizacao: 'Antebraço esquerdo', dataInsercao: em(-30), inseridoPorId: u('00003') },
  ] });
  await tx.culturaMicrobiologica.createMany({ data: [
    { doenteId: doentes[9], dataColheita: em(-48), tipoAmostra: 'Exsudado de ferida', agente: 'Staphylococcus aureus (MRSA)', resultado: 'positivo', servico: SERVICO, registadoPorId: u('00002') },
    { doenteId: doentes[2], dataColheita: em(-3), tipoAmostra: 'Urina', resultado: 'pendente', servico: SERVICO, registadoPorId: u('00002') },
  ] });

  // ── Exames, interconsultas, bloco, consultas e urgência ───────────────────
  await tx.exame.createMany({ data: [
    { doenteId: doentes[3], solicitadoPorId: u('00013'), tipo: 'tc', descricao: 'TC crânio-encefálica de controlo', urgente: true },
    { doenteId: doentes[0], solicitadoPorId: u('00002'), tipo: 'rx', descricao: 'Radiografia do tórax' },
    { doenteId: doentes[6], solicitadoPorId: u('00002'), tipo: 'rx', descricao: 'Radiografia da anca', estado: 'em_progresso' },
    { doenteId: doentes[7], solicitadoPorId: u('00012'), tipo: 'eco', descricao: 'Ecocardiograma', estado: 'resultado_disponivel', resultado: 'Função ventricular ligeiramente reduzida.', dataResultado: em(-4) },
  ] });
  await tx.resultadoAnalise.createMany({ data: [
    { doenteId: doentes[2], parametro: 'PCR', valor: 248, unidade: 'mg/L', refMin: 0, refMax: 5, alterado: true, painel: 'bioquimica', registadoEm: em(-3) },
    { doenteId: doentes[2], parametro: 'Lactato', valor: 4.1, unidade: 'mmol/L', refMin: 0.5, refMax: 2, alterado: true, critico: true, painel: 'bioquimica', registadoEm: em(-3) },
    { doenteId: doentes[0], parametro: 'Hemoglobina', valor: 12.4, unidade: 'g/dL', refMin: 12, refMax: 16, painel: 'hemograma', registadoEm: em(-6) },
  ] });
  await tx.interconsulta.createMany({ data: [
    { doenteId: doentes[1], requisitanteId: u('00002'), especialidadeAlvo: 'cardiologista', motivo: 'Ajuste terapêutico na insuficiência cardíaca', urgente: true },
    { doenteId: doentes[3], requisitanteId: u('00002'), especialidadeAlvo: 'neurologista', motivo: 'Orientação após AVC isquémico' },
    { doenteId: doentes[7], requisitanteId: u('00012'), especialidadeAlvo: 'clinico_geral', motivo: 'Controlo dos fatores de risco' },
    { doenteId: doentes[11], requisitanteId: u('00002'), especialidadeAlvo: 'medico_gestor', motivo: 'Planeamento da alta' },
  ] });
  await tx.cirurgiaProgramada.createMany({ data: [
    { doenteId: doentes[4], designacao: 'Colecistectomia laparoscópica', dataHora: hojeAs(15), duracaoPrevista: 90, sala: 'Sala 1', cirurgiaoId: u('00002') },
    { doenteId: doentes[6], designacao: 'Osteossíntese do fémur', dataHora: hojeAs(9, 1), duracaoPrevista: 120, sala: 'Sala 2', cirurgiaoId: u('00011') },
  ] });

  const medicos = [['00002', 'clinico_geral'], ['00011', 'medico_gestor'], ['00012', 'cardiologista'], ['00013', 'neurologista']] as const;
  for (const [k, [num, especialidade]] of medicos.entries()) {
    const comAgenda = await tx.agendaMedico.count({ where: { medicoId: u(num) } });
    if (!comAgenda) await tx.agendaMedico.createMany({ data: [1, 2, 3, 4, 5].map((diaSemana) => ({ medicoId: u(num), diaSemana, horaInicio: '09:00', horaFim: '17:00' })) });
    await tx.consulta.createMany({ data: [
      { doenteId: ambulatorio[0], medicoId: u(num), especialidade, dataHora: hojeAs(10 + k) },
      { doenteId: ambulatorio[1], medicoId: u(num), especialidade, dataHora: hojeAs(10 + k, 1), tipo: k === 2 ? 'teleconsulta' : 'presencial' },
    ] });
  }
  const passada = await tx.consulta.create({ data: { doenteId: ambulatorio[0], medicoId: u('00002'), especialidade: 'clinico_geral', dataHora: hojeAs(10, -7), estado: 'realizada', diagnostico: 'Hipertensão arterial controlada' } });
  const portal = await tx.doente.findUnique({ where: { numeroProcesso: 'TESTE-PORTAL-001' }, select: { id: true } });
  if (portal) {
    await tx.consulta.create({ data: { doenteId: portal.id, medicoId: u('00012'), especialidade: 'cardiologista', dataHora: hojeAs(11, 3) } });
    await tx.resultadoAnalise.create({ data: { doenteId: portal.id, parametro: 'Colesterol total', valor: 182, unidade: 'mg/dL', refMax: 190, painel: 'bioquimica', registadoEm: em(-30) } });
  }

  await tx.episodioUrgencia.createMany({ data: [
    { doenteId: ambulatorio[2], queixaPrincipal: 'Dor torácica', triagem: 'laranja', triadoPorId: u('00003'), dataEntrada: em(-0.5) },
    { nomeTemporario: 'Teste Urgência 1', queixaPrincipal: 'Entorse do tornozelo', triagem: 'verde', triadoPorId: u('00003'), dataEntrada: em(-1.5) },
    { nomeTemporario: 'Teste Urgência 2', queixaPrincipal: 'Dispneia', triagem: 'amarelo', triadoPorId: u('00003'), dataEntrada: em(-1), estadoEpisodio: 'em_atendimento', medicoResponsavelId: u('00002'), iniciadoAtendimentoEm: em(-0.3) },
  ] });
  await tx.checkinSalaEspera.createMany({ data: [
    { nomeDoente: 'Norberto Teste Cruz', motivo: 'Consulta', prioridade: 3, rececionistadoPorId: u('00007') },
    { nomeDoente: 'Olinda Teste Reis', motivo: 'Consulta', prioridade: 2, rececionistadoPorId: u('00007') },
  ] });

  // ── Reabilitação e especialidades ─────────────────────────────────────────
  for (const [k, d] of [6, 3].entries()) {
    const plano = await tx.planoReabilitacao.create({ data: { doenteId: doentes[d], fisioterapeutaId: u('00005'), objetivos: 'Recuperar a marcha e a autonomia', dataInicio: em(-48), dataFimPrevista: em(24 * 14) } });
    await tx.sessaoFisioterapia.createMany({ data: [
      { planoId: plano.id, doenteId: doentes[d], fisioterapeutaId: u('00005'), data: hojeAs(11 + k * 4), duracao: 45, descricao: 'Treino de marcha' },
      { planoId: plano.id, doenteId: doentes[d], fisioterapeutaId: u('00005'), data: hojeAs(11 + k * 4, 1), duracao: 45, descricao: 'Fortalecimento muscular' },
    ] });
  }
  await tx.sessaoEspecialidade.createMany({ data: [
    { tipo: 'tae', doenteId: doentes[10], profissionalId: u('00016'), data: hojeAs(16), duracao: 60, descricao: 'Transporte acompanhado' },
    { tipo: 'tae', doenteId: doentes[11], profissionalId: u('00016'), data: hojeAs(10, 1), duracao: 60, descricao: 'Transporte na alta' },
  ] });

  // ── Farmácia e fornecedores ───────────────────────────────────────────────
  const stock: string[] = [];
  for (const s of STOCK) {
    const item = await tx.stockItem.create({ data: { nome: `${s.nome} (teste)`, tipo: s.tipo, quantidade: s.quantidade, quantidadeMinima: s.quantidadeMinima, unidade: s.unidade, precoUnitario: s.preco, servico: 'farmacia', validade: new Date(agora + ('validadeDias' in s ? s.validadeDias : 400) * DIA) } });
    stock.push(item.id);
  }
  await tx.pedidoFarmacia.createMany({ data: [
    { stockItemId: stock[0], quantidade: 40, servico: SERVICO, solicitadoPorId: u('00003') },
    { stockItemId: stock[1], quantidade: 3, servico: SERVICO, solicitadoPorId: u('00014'), observacoes: 'Doente com sépsis' },
  ] });
  const fornecedor = await tx.fornecedor.create({ data: { nome: 'Fornecedor de Teste', email: 'fornecedor.teste@curasphere.local' } });
  await tx.encomendaFornecedor.create({ data: { fornecedorId: fornecedor.id, stockItemId: stock[1], quantidadeEncomendada: 50, precoUnitario: '7.90', dataEntregaPrevista: em(48) } });

  // ── Operacional, TI, qualidade, administrativo e RH ───────────────────────
  await tx.pedidoInterno.createMany({ data: [
    { tipo: 'transporte', doenteId: doentes[3], localOrigem: 'Internamento', localDestino: 'Imagiologia', descricao: 'Transporte em maca para TAC', prioridade: 'alta', solicitadoPorId: u('00003'), servicoOrigem: SERVICO },
    { tipo: 'limpeza', localOrigem: `Cama ${PREFIXO}L3`, descricao: 'Limpeza da cama após alta', prioridade: 'media', solicitadoPorId: u('00004'), servicoOrigem: SERVICO },
    { tipo: 'equipamento', descricao: 'Bomba de perfusão para o internamento', prioridade: 'urgente', estado: 'em_curso', executadoPorId: u('00008'), solicitadoPorId: u('00014'), servicoOrigem: SERVICO },
  ] });
  await tx.equipamento.create({ data: { nome: 'Monitor multiparamétrico (teste)', tipo: 'monitor', numeroSerie: 'CEN-MON-1', localizacao: 'Internamento', proximaManutencao: em(24 * 5) } });
  const bomba = await tx.equipamento.create({ data: { nome: 'Bomba de perfusão (teste)', tipo: 'bomba_perfusao', numeroSerie: 'CEN-BOM-1', localizacao: 'Internamento', estado: 'avariado' } });
  await tx.manutencao.create({ data: { equipamentoId: bomba.id, tipo: 'corretiva', descricao: 'Alarme de oclusão permanente', prioridade: 'alta', reportadoPorId: u('00003') } });

  await tx.incidenteTI.createMany({ data: [
    { titulo: 'Impressora de pulseiras sem ligação (teste)', descricao: 'Não imprime desde a manhã.', tipo: 'rede', prioridade: 'alta', criadoPorId: u('00007') },
    { titulo: 'Lentidão na ficha do doente (teste)', descricao: 'Demora a abrir.', tipo: 'his_erp', estado: 'em_analise', criadoPorId: u('00003'), responsavelId: u('00009') },
  ] });
  await tx.pedidoTI.create({ data: { titulo: 'Relatório de ocupação mensal (teste)', descricao: 'Para a reunião de direção.', tipo: 'relatorio', urgente: true, criadoPorId: u('00001') } });

  await tx.eventoAdverso.createMany({ data: [
    { tipo: 'queda', gravidade: 'dano_leve', descricao: 'Cenário de teste: queda ao levantar da cama', servicoId: SERVICO, doenteId: doentes[6], registadoPorId: u('00003'), ocorridoEm: em(-26) },
    { tipo: 'near_miss', gravidade: 'sem_dano', descricao: 'Cenário de teste: troca de medicamento detetada antes da toma', servicoId: SERVICO, estado: 'em_investigacao', registadoPorId: u('00014'), ocorridoEm: em(-50) },
  ] });

  const fatura = await tx.episodioFaturacao.create({ data: { doenteId: ambulatorio[0], consultaId: passada.id, totalBase: '45.00', totalCobrado: '45.00', criadoPorId: u('00007'), notas: 'Cenário de teste' } });
  await tx.itemFatura.create({ data: { episodioFaturacaoId: fatura.id, descricao: 'Consulta de clínica geral', categoria: 'outro', precoUnitario: '45.00', total: '45.00' } });

  await tx.ausencia.createMany({ data: ['00003', '00002', '00008'].map((num, k) => ({ utilizadorId: u(num), tipo: 'ferias', dataInicio: new Date(diaDaEscala + (30 + k * 7) * DIA), dataFim: new Date(diaDaEscala + (34 + k * 7) * DIA) })) });
  await tx.anuncio.createMany({ data: [
    { autorId: u('00001'), titulo: 'Dados de teste carregados', texto: 'Os doentes com "Teste" no nome são fictícios.' },
    { autorId: u('00010'), titulo: 'Semana da higiene das mãos (teste)', texto: 'Lembre-se dos 5 momentos.' },
  ] });
}

main().catch((e) => { console.error(e); process.exit(1); });
