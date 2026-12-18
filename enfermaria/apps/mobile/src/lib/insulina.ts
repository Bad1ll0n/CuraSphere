import type { RegimeInsulina } from '@org/shared';

/** O que segue na administração de uma insulina com regime. */
export interface CorpoInsulina { dose: string; semRefeicao?: true }

export interface DoseCalculada {
  /** `undefined`: prescrição sem regime (caminho normal). `null`: sem dose, não se regista. */
  corpo: CorpoInsulina | null | undefined;
  regime?: RegimeInsulina;
  glicemia?: { valor: number; hora: string };
  partes?: { refeicao: number; correcao: number };
  /** Porque não há dose: o texto do servidor, ou a chave de tradução. */
  motivo?: string;
  chave?: 'insulin.zero' | 'insulin.outOfRange' | 'insulin.unavailable';
}

interface RespostaDose {
  unidades: number | null; fixa: number; correcao: number | null; regime: RegimeInsulina;
  glicemia: { valor: number; medidoEm: string } | null;
}

/** Lê a resposta de `GET /glicemias/dose-insulina/:id`. Sem resposta não se adivinha uma dose. */
export function lerDoseInsulina(r: { dados: RespostaDose } | { erro: unknown }, semRefeicao: boolean): DoseCalculada {
  if ('erro' in r) {
    const m = (r.erro as { response?: { data?: { message?: unknown } } })?.response?.data?.message;
    if (typeof m !== 'string') return { corpo: null, chave: 'insulin.unavailable' };
    return /não tem esquema/i.test(m) ? { corpo: undefined } : { corpo: null, motivo: m.replace(/^[A-Z_]+: /, '') };
  }
  const d = r.dados;
  const base = {
    regime: d.regime,
    ...(d.glicemia ? { glicemia: { valor: d.glicemia.valor, hora: new Date(d.glicemia.medidoEm).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' }) } } : {}),
  };
  if (!d.unidades) return { ...base, corpo: null, chave: d.unidades === 0 ? 'insulin.zero' : 'insulin.outOfRange' };
  return {
    ...base,
    corpo: { dose: `${d.unidades} UI`, ...(semRefeicao ? { semRefeicao: true as const } : {}) },
    ...(d.regime === 'prandial' && d.correcao != null ? { partes: { refeicao: d.fixa, correcao: d.correcao } } : {}),
  };
}
