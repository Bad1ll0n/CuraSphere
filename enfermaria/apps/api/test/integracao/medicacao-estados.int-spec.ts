import { generate } from 'otplib';
import { arrancar, parar, entrar, criarDoenteInternado, idDe, reservarJanela, SEGREDO_TOTP, Contexto, DoenteFixture } from './app-teste';

/**
 * Revisão da equipa (14/12), Tema B — a máquina de estados da validação da prescrição:
 * QA-03 (a proposta de enfermagem passa pela farmácia e pelas alergias; a direção não aprova),
 * QA-04 (transições explícitas, 409 nas outras) e QA-05 (só o prescritor assina).
 */
describe('integração: estados da prescrição (QA-03/04/05)', () => {
  let ctx: Contexto;
  let d: DoenteFixture;
  beforeAll(async () => {
    ctx = await arrancar();
    d = await criarDoenteInternado(ctx, ['00003', '00013']);
    const enf = await entrar(ctx, '00003');
    expect((await enf.pedido('POST', `/alergias/${d.doenteId}`, { alergenio: 'Ibuprofeno', tipo: 'medicamento', severidade: 'grave' })).status).toBe(201);
  });
  afterAll(async () => { await parar(ctx); });

  const proposta = (nome: string, dose = '8 mg') => ({ doenteId: d.doenteId, nome, dose, via: 'oral', frequencia: '2x/dia' });

  it('QA-03: a proposta aprovada pelo médico passa a ser dele e entra na fila da farmácia', async () => {
    const enf = await entrar(ctx, '00003');
    const p = await enf.pedido('POST', '/medicacao/propor', proposta('Ondansetrom'));
    expect(p.status).toBe(201);

    const dir = await entrar(ctx, '00001');
    expect((await dir.pedido('PATCH', `/medicacao/${p.json.id}/aprovar-medico`, {})).status).toBe(403);

    const far = await entrar(ctx, '00006');
    // QA-04: a farmácia não "valida" uma proposta que o médico ainda não aprovou (antes ficava perdida).
    const cedo = await far.pedido('PATCH', `/medicacao/${p.json.id}/validar`, {});
    expect(cedo.status).toBe(409);
    expect(cedo.json.message).toMatch(/pendente_medico/);

    const med = await entrar(ctx, '00013');
    expect((await med.pedido('PATCH', `/medicacao/${p.json.id}/aprovar-medico`, {})).status).toBe(200);
    const { rows: [m] } = await ctx.bd.query(`SELECT "estadoValidacao", ativo, "prescritoPorId", "propostoPorId" FROM medicacoes WHERE id=$1`, [p.json.id]);
    expect(m).toEqual({ estadoValidacao: null, ativo: true, prescritoPorId: await idDe(ctx, '00013'), propostoPorId: await idDe(ctx, '00003') });
    expect((await far.pedido('GET', '/medicacao/pendentes-validacao')).json.map((x: any) => x.id)).toContain(p.json.id);
    // Aprovar duas vezes: a segunda já não se aplica.
    expect((await med.pedido('PATCH', `/medicacao/${p.json.id}/aprovar-medico`, {})).status).toBe(409);
  });

  it('QA-03: proposta de um fármaco a que o doente é alérgico não segue', async () => {
    const enf = await entrar(ctx, '00003');
    const r = await enf.pedido('POST', '/medicacao/propor', proposta('Ibuprofeno', '400 mg'));
    expect(r.status).toBe(409);
    expect(r.json.message).toMatch(/ALERGIA/);
  });

  it('QA-04: a validação é única e a rejeição definitiva', async () => {
    const med = await entrar(ctx, '00013');
    const far = await entrar(ctx, '00006');
    const a = await med.pedido('POST', '/medicacao/prescrever', { doenteId: d.doenteId, nome: 'Amoxicilina', dose: '500 mg', via: 'oral', frequencia: '3x/dia' });
    expect(a.status).toBe(201);
    expect((await far.pedido('PATCH', `/medicacao/${a.json.id}/validar`, {})).status).toBe(200);
    const { rows: [v1] } = await ctx.bd.query(`SELECT "validadaEm" FROM medicacoes WHERE id=$1`, [a.json.id]);
    expect((await far.pedido('PATCH', `/medicacao/${a.json.id}/validar`, {})).status).toBe(409);
    expect((await far.pedido('PATCH', `/medicacao/${a.json.id}/rejeitar`, { motivoRejeicao: 'Afinal não, por engano' })).status).toBe(409);
    const { rows: [v2] } = await ctx.bd.query(`SELECT "validadaEm", "estadoValidacao" FROM medicacoes WHERE id=$1`, [a.json.id]);
    expect(v2).toEqual({ validadaEm: v1.validadaEm, estadoValidacao: 'aprovada' });

    const b = await med.pedido('POST', '/medicacao/prescrever', { doenteId: d.doenteId, nome: 'Omeprazol', dose: '20 mg', via: 'oral', frequencia: '1x/dia' });
    expect(b.status).toBe(201);
    expect((await far.pedido('PATCH', `/medicacao/${b.json.id}/rejeitar`, { motivoRejeicao: 'Dose a rever com o médico' })).status).toBe(200);
    const depois = await far.pedido('PATCH', `/medicacao/${b.json.id}/validar`, {});
    expect(depois.status).toBe(409);
    expect(depois.json.message).toMatch(/rejeitada/);
  });

  it('QA-05: só o médico que prescreveu assina', async () => {
    const med = await entrar(ctx, '00013');
    const p = await med.pedido('POST', '/medicacao/prescrever', { doenteId: d.doenteId, nome: 'Metoclopramida', dose: '10 mg', via: 'oral', frequencia: '3x/dia' });
    expect(p.status).toBe(201);
    const enf = await entrar(ctx, '00003');
    expect((await enf.pedido('POST', `/medicacao/${p.json.id}/assinar`, { totpCode: '000000' })).status).toBe(403);
    const outro = await entrar(ctx, '00002');
    expect((await outro.pedido('POST', `/medicacao/${p.json.id}/assinar`, { totpCode: '000000' })).status).toBe(403);

    await reservarJanela('00013');
    const ok = await med.pedido('POST', `/medicacao/${p.json.id}/assinar`, { totpCode: await generate({ secret: SEGREDO_TOTP }) });
    expect(ok.status).toBe(201);
    expect(ok.json.assinadoPor.id).toBe(await idDe(ctx, '00013'));
  });
});
