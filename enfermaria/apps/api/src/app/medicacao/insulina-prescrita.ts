import { BadRequestException } from '@nestjs/common';
import {
  insulinaDe, insulinasDuplicadas, textoDoseInsulina, validarInsulina,
  type EsquemaInsulina, type InsulinaPrescrita, type RegimeInsulina,
} from '@org/shared';
import { exigirEsquemaInsulinaValido } from '../glicemias/glicemias.service';

interface Entrada {
  nome: string; via: string; frequencia: string; doseValor?: number; doseUnidade?: string;
  regimeInsulina?: RegimeInsulina; esquemaInsulina?: EsquemaInsulina;
}

/** Os campos a gravar de uma insulina com regime. Sem regime (clientes antigos), o esquema é só de correção. */
export function prepararInsulina(d: Entrada): { regimeInsulina: RegimeInsulina; unidadesInsulina: number | null; esquemaInsulina?: EsquemaInsulina; dose: string } {
  const esquema = d.esquemaInsulina ? exigirEsquemaInsulinaValido(d.nome, d.esquemaInsulina) : null;
  const regime = d.regimeInsulina ?? 'correcao';
  const unidades = regime === 'correcao' ? null : (d.doseValor ?? null);
  const p: InsulinaPrescrita = { regime, unidades, esquema };
  if (d.regimeInsulina) {
    if (unidades != null && d.doseUnidade !== 'UI') throw new BadRequestException('A dose de insulina prescreve-se em UI.');
    const erros = validarInsulina(p, d);
    if (erros.length) throw new BadRequestException(`Insulina: ${erros.join('; ')}.`);
  }
  return { regimeInsulina: regime, unidadesInsulina: unidades, ...(esquema ? { esquemaInsulina: esquema } : {}), dose: textoDoseInsulina(p) };
}

type ComInsulina = Parameters<typeof insulinaDe>[0];

/**
 * Duplicação terapêutica. Entre insulinas com regime conta o regime, não a substância: basal e
 * prandial convivem, duas basais de marcas diferentes não. No resto, a mesma substância.
 */
export function procurarDuplicada<M extends ComInsulina>(ativas: M[], nova: ComInsulina, mesmaSubstancia: (m: M) => boolean): M | undefined {
  const n = insulinaDe(nova);
  return ativas.find((m) => {
    const i = n && insulinaDe(m);
    return n && i ? insulinasDuplicadas(n, i) : mesmaSubstancia(m);
  });
}
