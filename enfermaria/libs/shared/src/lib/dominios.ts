/**
 * ARQ-22 — valores permitidos dos campos de estado/tipo guardados como texto.
 *
 * Estes campos são `String` no schema (um `enum` do Prisma mudaria os tipos de centenas de
 * linhas), e os valores só existiam num comentário — que já divergia do código (o quiosque
 * enviava "faturacao", "geral" e "senior", que o DTO recusava; a dieta "diabetica" estava
 * documentada como "diab"; "pendente_medico" não constava). A fonte única passa a ser esta:
 *
 * - os DTOs validam com estas listas (`@IsIn`);
 * - a base de dados tem um CHECK com os mesmos valores (migração `..._dominios_dinheiro`);
 * - um teste estrutural compara esta lista com o CHECK e com o comentário do schema.
 *
 * Acrescentar um valor: aqui, numa nova migração (DROP/ADD do CHECK) e no comentário do schema.
 */
import { LETRA_SENHA } from './senhas.js';
import { MOMENTOS_GLICEMIA } from './glicemia.js';
import { DECISOES_MEDICACAO_HABITUAL, FONTES_MEDICACAO_HABITUAL } from './reconciliacao.js';
import { TIPOS_CONTENCAO } from './contencao.js';
import { ACESSOS_PERFUSAO, ESTADOS_PERFUSAO, ORIGENS_VOLUME_PERFUSAO, TIPOS_EVENTO_PERFUSAO, TIPOS_PERFUSAO } from './perfusoes.js';
import { ALVOS_SPO2, DISPOSITIVOS_OXIGENIO } from './oxigenio.js';

export const TIPOS_SENHA = Object.keys(LETRA_SENHA) as readonly string[];
export const PRIORIDADES_SENHA = ['normal', 'prioritario', 'senior'] as const;
export const ESTADOS_SENHA = ['aguarda', 'chamado', 'em_atendimento', 'concluido', 'desistiu'] as const;

export const TIPOS_CONSENTIMENTO_INFORMADO = ['cirurgia', 'procedimento_invasivo', 'anestesia', 'transfusao', 'outro'] as const;
export const TIPOS_PROTOCOLO_CLINICO = ['sepsis', 'avc', 'iamcst', 'outro'] as const;
/** UX-17: unidades de dose (as formas canónicas do parser de dose da API). */
export const UNIDADES_DOSE = ['mg', 'g', 'mcg', 'UI', 'ml', 'mEq', 'mmol', 'comp', 'cáps', 'gotas', 'puff', 'inalação', 'saqueta', 'ampola', 'un', 'aplicação'] as const;

export const TIPOS_DIETA = ['normal', 'hipocalorica', 'diabetica', 'renal', 'hepatica', 'liquida', 'jejum', 'outra'] as const;

/** `Modelo.campo` → valores permitidos. Cada entrada tem um CHECK na base de dados. */
export const DOMINIOS: Record<string, readonly string[]> = {
  'PassagemTurno.estadoDesafio': ['pendente', 'aceite', 'expirado'],
  'Medicacao.estadoValidacao': ['pendente', 'pendente_medico', 'aprovada', 'rejeitada'],
  'Medicacao.doseUnidade': UNIDADES_DOSE,
  'RegistoDotacao.turno': ['manha', 'tarde', 'noite'],
  'RegistoDotacao.semaforo': ['verde', 'amarelo', 'vermelho', 'sem_doentes'],
  'LaudoRadiologico.estado': ['rascunho', 'assinado'],
  'TransferenciaStock.estado': ['pendente', 'confirmada', 'cancelada'],
  'EncomendaFornecedor.estado': ['pendente', 'recebida', 'parcial', 'cancelada'],
  'Ticket.tipo': TIPOS_SENHA,
  'Ticket.estado': ESTADOS_SENHA,
  'Ticket.prioridade': PRIORIDADES_SENHA,
  'TrocaFolga.estado': ['pendente', 'aceite', 'recusado', 'aprovado', 'cancelado'],
  'SessaoEspecialidade.estado': ['agendada', 'realizada', 'cancelada', 'faltou'],
  'AvaliacaoDesempenho.estado': ['rascunho', 'finalizada', 'assinada'],
  'ConsentimentoInformado.tipo': TIPOS_CONSENTIMENTO_INFORMADO,
  'ProtocoloClinico.tipo': TIPOS_PROTOCOLO_CLINICO,
  'ProtocoloClinico.estadoGeral': ['ativo', 'concluido', 'cancelado'],
  'PrescricaoDieta.tipo': TIPOS_DIETA,
  'ReferenciacaoContinuidade.estado': ['proposta', 'enviada', 'aceite', 'vaga_atribuida', 'recusada', 'cancelada'],
  'Gravidez.estado': ['ativa', 'concluida', 'interrompida'],
  'Parto.tipo': ['eutocico', 'cesariana', 'ventosa', 'forceps'],
  'PlanoQuimioterapia.estado': ['ativo', 'concluido', 'suspenso'],
  'CicloQuimioterapia.estado': ['agendado', 'administrado', 'adiado', 'cancelado'],
  'SessaoDialise.modalidade': ['hemodialise', 'dialise_peritoneal'],
  'SessaoDialise.acessoVascular': ['fistula', 'cateter', 'protese'],
  'GlicemiaCapilar.momento': MOMENTOS_GLICEMIA,
  'MedicacaoHabitual.fonte': FONTES_MEDICACAO_HABITUAL,
  'MedicacaoHabitual.decisao': DECISOES_MEDICACAO_HABITUAL,
  'Contencao.tipo': TIPOS_CONTENCAO,
  'PrescricaoOxigenio.dispositivo': DISPOSITIVOS_OXIGENIO,
  'PrescricaoOxigenio.alvo': ALVOS_SPO2,
  'Perfusao.tipo': TIPOS_PERFUSAO,
  'Perfusao.acesso': ACESSOS_PERFUSAO,
  'Perfusao.estado': ESTADOS_PERFUSAO,
  'EventoPerfusao.tipo': TIPOS_EVENTO_PERFUSAO,
  'EventoPerfusao.origemVolume': ORIGENS_VOLUME_PERFUSAO,
};
