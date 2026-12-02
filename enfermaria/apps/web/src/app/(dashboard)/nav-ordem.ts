/**
 * UX-09 — ordem por frequência de uso, por papel (o resto segue a ordem desta lista). Antes
 * cada grupo era ordenado alfabeticamente: o 1.º item de "Trabalho" do enfermeiro era "Banco de
 * Sangue" e o MAR o 8.º; em inglês a ordem mudava.
 */
export const ORDEM_POR_PAPEL: Record<string, string[]> = {
  enfermeiro: ['/meu-turno', '/pendentes', '/mar', '/doentes', '/tarefas', '/passagem-turno', '/atribuicoes', '/camas', '/dashboard'],
  auxiliar: ['/meu-turno', '/pendentes', '/tarefas', '/camas', '/doentes', '/dashboard'],
  medico: ['/meu-turno', '/pendentes', '/doentes', '/worklist', '/interconsultas', '/passagem-turno', '/dashboard'],
  farmaceutico: ['/pendentes', '/farmacia', '/farmacia-clinica', '/catalogo', '/dashboard'],
  administrativo: ['/pendentes', '/recepcao', '/doentes-admin', '/camas', '/dashboard'],
  tecnico_saude: ['/pendentes', '/worklist', '/doentes'],
  operacional: ['/pendentes', '/tarefas', '/operacional'],
  ti: ['/pendentes'],
  qualidade: ['/pendentes'],
  direcao: ['/pendentes'],
};
