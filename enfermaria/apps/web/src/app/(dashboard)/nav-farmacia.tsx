import { REGRAS_ROTA } from '@org/shared';

/** Entradas do menu da farmácia clínica (fora de nav-data para este não crescer — ARQ-14). */
export const itensFarmaciaClinica = [
  {
    href: '/validar-prescricoes',
    ...REGRAS_ROTA['/validar-prescricoes'],
    label: 'Validar prescrições',
    servicos: null,
    grupo: 'B',
    icon: (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
      </svg>
    ),
  },
  {
    href: '/farmacia-clinica',
    ...REGRAS_ROTA['/farmacia-clinica'],
    label: 'Farmácia Clínica',
    servicos: null,
    grupo: 'B',
    icon: (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
      </svg>
    ),
  },
];
