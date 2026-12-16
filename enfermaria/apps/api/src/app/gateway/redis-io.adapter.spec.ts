import { esperaReconexaoRedis, opcoesRedisSocket, publicarSemFalhar } from './redis-io.adapter';
import { falhaTratada } from '../common/infra/falhas';

jest.mock('../common/infra/falhas', () => ({ falhaTratada: jest.fn() }));

// OPS-01 (revisão da equipa, 14/12): depois de um corte do Redis o adaptador desistia de vez, e o
// primeiro broadcast com o Redis em baixo rejeitava sem `catch` e derrubava a API.
describe('adaptador Redis do socket.io (OPS-01)', () => {
  beforeEach(() => (falhaTratada as jest.Mock).mockClear());

  it('reconecta para sempre, com backoff até 5 s (nunca desiste)', () => {
    for (const t of [1, 3, 4, 10, 100, 10_000]) {
      const espera = esperaReconexaoRedis(t);
      expect(espera).not.toBeNull();
      expect(espera).toBeGreaterThan(0);
      expect(espera).toBeLessThanOrEqual(5000);
    }
    expect(opcoesRedisSocket('pub').retryStrategy).toBe(esperaReconexaoRedis);
    expect(opcoesRedisSocket('sub').retryStrategy).toBe(esperaReconexaoRedis);
  });

  it('as subscrições esperam pela ligação; o publish não acumula', () => {
    expect(opcoesRedisSocket('sub')).toMatchObject({ enableOfflineQueue: true, maxRetriesPerRequest: null });
    expect(opcoesRedisSocket('pub')).toMatchObject({ enableOfflineQueue: false });
  });

  it('publish com o Redis em baixo resolve (não rejeita) e a falha é registada uma vez por corte', async () => {
    const registo = falhaTratada as jest.Mock;
    const publish = jest.fn()
      .mockRejectedValueOnce(new Error('Connection is closed.'))
      .mockRejectedValueOnce(new Error('Connection is closed.'))
      .mockResolvedValueOnce(1)
      .mockRejectedValueOnce(new Error('Connection is closed.'));
    const cliente = publicarSemFalhar({ publish });

    await expect(cliente.publish('canal', 'msg')).resolves.toBe(0);
    await expect(cliente.publish('canal', 'msg')).resolves.toBe(0);
    expect(registo).toHaveBeenCalledTimes(1);
    expect(registo).toHaveBeenCalledWith('socket.io:publish', expect.any(Error), 'aviso');

    await expect(cliente.publish('canal', 'msg')).resolves.toBe(1); // voltou
    await expect(cliente.publish('canal', 'msg')).resolves.toBe(0); // novo corte: novo registo
    expect(registo).toHaveBeenCalledTimes(2);
  });
});
