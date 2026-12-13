import { ValidationPipe } from '@nestjs/common';
import { RegistarTransfusaoDto } from './registar-transfusao.dto';

/**
 * O ValidationPipe global usa forbidNonWhitelisted. Sem `segundoVerificadorId` no DTO, o campo que o
 * serviço exige era recusado à entrada — nenhum cliente conseguia administrar uma transfusão.
 */
describe('RegistarTransfusaoDto', () => {
  const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
  const meta = { type: 'body' as const, metatype: RegistarTransfusaoDto };
  const base = { bolsaId: 'b1', verificacaoABO: true, verificacaoUnidade: true, verificacaoValidade: true };

  it('aceita o segundo verificador e a hora do ato', async () => {
    const dto = await pipe.transform({ ...base, segundoVerificadorId: 'enf-2', ocorridoEm: new Date().toISOString() }, meta);
    expect(dto.segundoVerificadorId).toBe('enf-2');
  });

  it('continua a recusar campos que não existem', async () => {
    await expect(pipe.transform({ ...base, outro: 1 }, meta)).rejects.toBeDefined();
  });
});
