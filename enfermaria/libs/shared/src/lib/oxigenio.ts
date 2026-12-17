/**
 * CLI-06 — oxigenoterapia com alvo de SpO₂ (BTS 2017). ARQ-22: mesmas listas no DTO, no CHECK da
 * BD e no schema. O alvo 88–92 % (risco de hipercapnia) põe o NEWS2 na escala 2.
 */
export const DISPOSITIVOS_OXIGENIO = ['oculos_nasais', 'mascara_simples', 'venturi', 'mascara_reservatorio', 'alto_fluxo', 'vni'] as const;
export type DispositivoOxigenio = (typeof DISPOSITIVOS_OXIGENIO)[number];

export const ALVOS_SPO2 = ['alvo_88_92', 'alvo_94_98'] as const;
export type AlvoSpO2 = (typeof ALVOS_SPO2)[number];

/** Escala de SpO₂ do NEWS2 que o alvo prescrito impõe (sem prescrição = escala 1). */
export function escalaSpO2DoAlvo(alvo: AlvoSpO2 | string | null | undefined): 1 | 2 {
  return alvo === 'alvo_88_92' ? 2 : 1;
}

/** A SpO₂ medida está dentro do alvo? */
export function dentroDoAlvo(spo2: number, alvo: AlvoSpO2): boolean {
  return alvo === 'alvo_88_92' ? spo2 >= 88 && spo2 <= 92 : spo2 >= 94 && spo2 <= 98;
}
