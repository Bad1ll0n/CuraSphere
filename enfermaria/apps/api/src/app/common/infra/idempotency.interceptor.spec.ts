import { ConflictException } from '@nestjs/common';
import { firstValueFrom, of, throwError } from 'rxjs';
import { IdempotencyInterceptor } from './idempotency.interceptor';

/**
 * O cenário que isto protege: a app móvel reenvia uma administração de medicação porque
 * a resposta do primeiro envio se perdeu. Sem memória no servidor, o medicamento fica
 * registado duas vezes.
 */
function contexto(req: Record<string, unknown>) {
  return {
    switchToHttp: () => ({ getRequest: () => req }),
  } as any;
}

function pedido(over: Record<string, unknown> = {}) {
  return {
    method: 'POST',
    url: '/medicacao/registar',
    route: { path: '/medicacao/registar' },
    headers: { 'idempotency-key': 'chave-1' },
    user: { sub: 'enf-1' },
    ...over,
  };
}

/** Comporta-se como a tabela chaves_idempotencia: `undefined` = reservada sem resposta. */
class StoreFalso {
  linhas = new Map<string, { corpo: unknown } | undefined>();
  reservar = jest.fn(async (k: string) => {
    if (this.linhas.has(k)) return 'existe' as const;
    this.linhas.set(k, undefined);
    return 'nova' as const;
  });
  ler = jest.fn(async (k: string) => this.linhas.get(k));
  guardar = jest.fn(async (k: string, corpo: unknown) => {
    this.linhas.set(k, { corpo });
  });
  libertar = jest.fn(async (k: string) => {
    if (this.linhas.get(k) === undefined) this.linhas.delete(k);
  });
}

describe('IdempotencyInterceptor', () => {
  let store: StoreFalso;
  let interceptor: IdempotencyInterceptor;

  beforeEach(() => {
    store = new StoreFalso();
    interceptor = new IdempotencyInterceptor(store as any);
  });

  it('executa normalmente quando não há cabeçalho', async () => {
    const handler = { handle: jest.fn(() => of({ id: 'registo-1' })) };
    const req = pedido({ headers: {} });

    await firstValueFrom(interceptor.intercept(contexto(req), handler as any));

    expect(handler.handle).toHaveBeenCalledTimes(1);
    expect(store.reservar).not.toHaveBeenCalled();
  });

  it('não toca em pedidos de leitura', async () => {
    const handler = { handle: jest.fn(() => of([])) };
    const req = pedido({ method: 'GET' });

    await firstValueFrom(interceptor.intercept(contexto(req), handler as any));

    expect(store.reservar).not.toHaveBeenCalled();
  });

  it('executa uma vez e devolve a resposta guardada no reenvio', async () => {
    const handler = { handle: jest.fn(() => of({ id: 'registo-1' })) };

    const primeira = await firstValueFrom(
      interceptor.intercept(contexto(pedido()), handler as any),
    );
    const segunda = await firstValueFrom(
      interceptor.intercept(contexto(pedido()), handler as any),
    );

    expect(handler.handle).toHaveBeenCalledTimes(1);
    expect(primeira).toEqual({ id: 'registo-1' });
    expect(segunda).toEqual({ id: 'registo-1' });
  });

  it('a resposta só sai depois de guardada: o reenvio imediato recebe-a, não 409', async () => {
    // Visto ao vivo: a fila reenviou logo a seguir e apanhou a chave ainda sem resposta.
    let libertarGuardar!: () => void;
    store.guardar.mockImplementationOnce(async (k: string, corpo: unknown) => {
      await new Promise<void>((ok) => { libertarGuardar = ok; });
      store.linhas.set(k, { corpo });
    });
    const handler = { handle: jest.fn(() => of({ id: 'registo-1' })) };
    let respondeu = false;
    const primeira = firstValueFrom(interceptor.intercept(contexto(pedido()), handler as any)).then((r) => {
      respondeu = true;
      return r;
    });
    await new Promise((ok) => setImmediate(ok));
    expect(respondeu).toBe(false);

    libertarGuardar();
    expect(await primeira).toEqual({ id: 'registo-1' });
    const segunda = await firstValueFrom(interceptor.intercept(contexto(pedido()), handler as any));
    expect(segunda).toEqual({ id: 'registo-1' });
    expect(handler.handle).toHaveBeenCalledTimes(1);
  });

  it('recusa com 409 enquanto o pedido original ainda está a decorrer', async () => {
    // Reserva feita, resposta ainda não guardada — é o estado de dois reenvios em
    // paralelo. Executar o segundo criaria o registo duplicado que queremos evitar.
    const handler = { handle: jest.fn(() => of({ id: 'registo-1' })) };
    await store.reservar('idem:enf-1:POST:/medicacao/registar:chave-1');

    await expect(
      firstValueFrom(interceptor.intercept(contexto(pedido()), handler as any)),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(handler.handle).not.toHaveBeenCalled();
  });

  it('não memoriza um pedido que falhou — o cliente pode repetir com a mesma chave', async () => {
    const falha = { handle: jest.fn(() => throwError(() => new Error('rebentou'))) };

    await expect(
      firstValueFrom(interceptor.intercept(contexto(pedido()), falha as any)),
    ).rejects.toThrow('rebentou');

    expect(store.libertar).toHaveBeenCalled();

    const sucesso = { handle: jest.fn(() => of({ id: 'registo-1' })) };
    const r = await firstValueFrom(interceptor.intercept(contexto(pedido()), sucesso as any));

    expect(sucesso.handle).toHaveBeenCalledTimes(1);
    expect(r).toEqual({ id: 'registo-1' });
  });

  it('sem armazém (BD não respondeu à reserva), executa na mesma em vez de recusar', async () => {
    // A cadeia que isto quebra: sem armazém, devolver 409 → a fila offline da app
    // classificava 409 como definitivo → a administração de medicação era descartada
    // para sempre, em silêncio.
    store.reservar.mockResolvedValueOnce('indisponivel' as any);
    const handler = { handle: jest.fn(() => of({ id: 'registo-1' })) };

    const r = await firstValueFrom(
      interceptor.intercept(contexto(pedido()), handler as any),
    );

    expect(handler.handle).toHaveBeenCalledTimes(1);
    expect(r).toEqual({ id: 'registo-1' });
    expect(store.guardar).not.toHaveBeenCalled();
  });

  it('não usa o Redis: o reenvio é reconhecido mesmo com o Redis em baixo', async () => {
    // Ponto 4: antes, com o Redis em baixo, o reenvio da fila gravava a dose outra vez.
    // O interceptor só recebe o armazém da BD — não há Redis para cair.
    expect(IdempotencyInterceptor.length).toBe(1);
    const handler = { handle: jest.fn(() => of({ id: 'registo-1' })) };

    await firstValueFrom(interceptor.intercept(contexto(pedido()), handler as any));
    await firstValueFrom(interceptor.intercept(contexto(pedido()), handler as any));

    expect(handler.handle).toHaveBeenCalledTimes(1);
  });

  it('a mesma chave de enfermeiros diferentes são operações diferentes', async () => {
    const handler = { handle: jest.fn(() => of({ id: 'registo' })) };

    await firstValueFrom(interceptor.intercept(contexto(pedido()), handler as any));
    await firstValueFrom(
      interceptor.intercept(contexto(pedido({ user: { sub: 'enf-2' } })), handler as any),
    );

    expect(handler.handle).toHaveBeenCalledTimes(2);
  });

  it('a mesma chave em rotas diferentes são operações diferentes', async () => {
    const handler = { handle: jest.fn(() => of({ id: 'registo' })) };

    await firstValueFrom(interceptor.intercept(contexto(pedido()), handler as any));
    await firstValueFrom(
      interceptor.intercept(
        contexto(pedido({ route: { path: '/sinais-vitais' } })),
        handler as any,
      ),
    );

    expect(handler.handle).toHaveBeenCalledTimes(2);
  });
});
