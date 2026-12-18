import { estadoHoraDoAto, instanteDoAto, juntarNota, lerNumero, type HoraDoAto, type ResumoPerfusao } from '@org/shared';

export type AtoPerfusao = 'iniciar' | 'mudar-saco' | 'verificar' | 'ritmo' | 'retomar' | 'terminar';
/** Começar e mudar de saco são administrações: passam pelos 5 certos. */
export const eAtoDeSaco = (a: AtoPerfusao): boolean => a === 'iniciar' || a === 'mudar-saco';
/** Só estes pedem o segundo profissional em alto risco (a mesma regra da api). */
export const pedeDupla = (a: AtoPerfusao, p: Pick<ResumoPerfusao, 'altoRisco'>): boolean => p.altoRisco && (eAtoDeSaco(a) || a === 'ritmo');

/** Os botões de uma perfusão, conforme o estado e quem a vê (a mesma ordem da web). */
export function atosPossiveis(p: ResumoPerfusao, papel: string, rejeitada = false): { ato: AtoPerfusao; destaque: boolean; desativado: boolean }[] {
  const b = (ato: AtoPerfusao, destaque = false) => ({ ato, destaque, desativado: rejeitada && eAtoDeSaco(ato) });
  if (p.estado === 'terminada') return [];
  if (papel === 'medico') return p.estado === 'prescrita' ? [] : [b('terminar')];
  if (papel !== 'enfermeiro') return [];
  if (p.estado === 'prescrita') return [b('iniciar', true)];
  return [
    ...(p.estado === 'a_correr'
      ? [b('verificar', p.verificacaoEmFalta), ...(p.ritmoPorAplicar || p.ritmoMinMlH != null ? [b('ritmo', p.ritmoPorAplicar)] : [])]
      : [b('retomar', true)]),
    b('mudar-saco'),
    b('terminar'),
  ];
}

export interface FormularioAto { corre: boolean | null; ritmo: string; volume: string; texto: string; hora: HoraDoAto }

export const titulavel = (p: ResumoPerfusao): boolean => p.ritmoMinMlH != null && p.ritmoMaxMlH != null;

/** A api aceita uma casa decimal; mais do que isso era recusado — sem rede, só na sincronização. */
export const umaCasaDecimal = (texto: string): boolean => texto.trim() === '' || /^\d+([.,]\d)?$/.test(texto.trim());

/** O ritmo tem de ser o prescrito ou, numa perfusão titulável, caber no intervalo. */
export function ritmoAceite(texto: string, p: ResumoPerfusao): boolean {
  const v = lerNumero(texto);
  if (v == null) return false;
  if (v === p.ritmoPrescritoMlH) return true;
  return umaCasaDecimal(texto) && titulavel(p) && v >= (p.ritmoMinMlH ?? 0) && v <= (p.ritmoMaxMlH ?? 0);
}

export const textoObrigatorio = (ato: AtoPerfusao, f: Pick<FormularioAto, 'corre'>): boolean => ato === 'terminar' || (ato === 'verificar' && f.corre === false);

export function podeGravar(ato: AtoPerfusao, p: ResumoPerfusao, f: FormularioAto): boolean {
  return estadoHoraDoAto(f.hora) === 'ok'
    && umaCasaDecimal(f.volume)
    && (!textoObrigatorio(ato, f) || f.texto.trim().length >= 3)
    && (ato !== 'verificar' || f.corre !== null)
    && (ato !== 'ritmo' || ritmoAceite(f.ritmo, p));
}

/** O corpo de um ato que não é de saco. O volume só conta se a perfusão estava a correr. */
export function corpoDoAto(ato: AtoPerfusao, p: ResumoPerfusao, f: FormularioAto, agora: Date = new Date()): Record<string, unknown> {
  const volume = p.estado === 'a_correr' ? lerNumero(f.volume) : null;
  const observacoes = juntarNota(f.texto, f.hora, agora);
  return {
    ocorridoEm: instanteDoAto(f.hora, agora),
    ...(volume != null ? { volumeBombaMl: volume } : {}),
    ...(observacoes ? { observacoes } : {}),
    ...(ato === 'verificar' ? { corre: f.corre } : {}),
    ...(ato === 'ritmo' ? { ritmoMlH: lerNumero(f.ritmo) } : {}),
    ...(ato === 'terminar' ? { motivo: f.texto.trim() } : {}),
  };
}
