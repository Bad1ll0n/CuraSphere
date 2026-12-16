import { IoAdapter } from '@nestjs/platform-socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import Redis, { type RedisOptions } from 'ioredis';
import { Logger } from '@nestjs/common';
import type { ServerOptions } from 'socket.io';
import { falhaTratada } from '../common/infra/falhas';

// Adaptador socket.io com pub/sub em Redis. Em produção com VÁRIAS instâncias da API, sem isto uma
// mensagem emitida numa instância (ex.: alerta clínico, urgência:update, nota:lock) NÃO chega aos
// clientes ligados a OUTRA instância. O adaptador propaga os broadcasts entre instâncias via Redis.
//
// OPS-01 (revisão da equipa, 14/12) — antes:
//  - o `retryStrategy` desistia ao fim de 3 tentativas (~1,2 s): depois de um reinício do Redis o
//    adaptador ficava desligado PARA SEMPRE, e um SOS emitido numa réplica só chegava aos postos
//    ligados a essa réplica — sem nada o mostrar (o /health dizia ok);
//  - o `publish` do adaptador não tem `catch`: o primeiro broadcast com o Redis em baixo dava
//    "Connection is closed." como rejeição não tratada e derrubava o processo da API.
// Agora: reconexão sem fim (com backoff, como os outros clientes Redis); o adaptador fica sempre
// instalado (o broadcast local nunca depende do Redis); o `publish` nunca rejeita — falha contada
// (uma vez por corte) em `curasphere_falhas_tratadas_total{contexto="socket.io:publish"}`; as subscrições esperam pela
// ligação e são repostas a cada reconexão (autoResubscribe do ioredis).

/** Backoff até 5 s, para sempre. Nunca `null` (= desistir). */
export const esperaReconexaoRedis = (tentativas: number): number => Math.min(tentativas * 200, 5000);

export function opcoesRedisSocket(papel: 'pub' | 'sub'): RedisOptions {
  return {
    connectTimeout: 3000,
    retryStrategy: esperaReconexaoRedis,
    // pub: com o Redis em baixo, publicar falha logo (e é engolido abaixo) — não se acumula nada.
    // sub: o (p)subscribe inicial fica em espera até haver ligação, em vez de rejeitar.
    enableOfflineQueue: papel === 'sub',
    maxRetriesPerRequest: papel === 'sub' ? null : 1,
  };
}

/** O `publish` do cliente passa a resolver sempre: uma falha é contada e registada, nunca rejeita. */
export function publicarSemFalhar<T extends { publish: (...a: never[]) => Promise<unknown> }>(cliente: T): T {
  const original = cliente.publish.bind(cliente);
  let avisado = false;
  cliente.publish = ((...args: never[]) =>
    original(...args).then(
      (r) => { avisado = false; return r; },
      (e: unknown) => {
        // Uma falha registada (log + métrica) por corte, não uma por mensagem.
        if (!avisado) falhaTratada('socket.io:publish', e, 'aviso');
        avisado = true;
        return 0;
      },
    )) as T['publish'];
  return cliente;
}

export class RedisIoAdapter extends IoAdapter {
  private readonly redisLogger = new Logger(RedisIoAdapter.name);
  private adapterConstructor?: ReturnType<typeof createAdapter>;

  async connectToRedis(url: string): Promise<void> {
    const pubClient = publicarSemFalhar(new Redis(url, opcoesRedisSocket('pub')));
    const subClient = new Redis(url, opcoesRedisSocket('sub'));
    let ligado = false;
    const estado = () => pubClient.status === 'ready' && subClient.status === 'ready';
    for (const c of [pubClient, subClient]) {
      c.on('error', () => undefined); // a reconexão trata; o estado é registado abaixo
      c.on('ready', () => {
        if (!ligado && estado()) { ligado = true; this.redisLogger.log('socket.io: adaptador Redis ligado (broadcast entre instâncias)'); }
      });
      c.on('close', () => {
        if (ligado) { ligado = false; this.redisLogger.warn('socket.io: ligação ao Redis perdida — broadcast só local até voltar'); }
      });
    }
    // O adaptador fica sempre instalado: com o Redis em baixo, o broadcast local continua (o
    // publish entre instâncias falha em silêncio contado) e liga-se sozinho quando o Redis volta.
    this.adapterConstructor = createAdapter(pubClient, subClient);
    // Não se pendura o arranque à espera do Redis: espera-se pouco, só para o registo.
    await new Promise<void>((resolve) => {
      if (estado()) return resolve();
      const t = setTimeout(() => {
        if (!estado()) this.redisLogger.warn('socket.io: Redis indisponível no arranque — broadcast só local; liga-se quando o Redis voltar');
        resolve();
      }, 3000);
      t.unref?.();
      subClient.once('ready', () => { clearTimeout(t); resolve(); });
    });
  }

  override createIOServer(port: number, options?: ServerOptions): any {
    const server = super.createIOServer(port, options);
    if (this.adapterConstructor) server.adapter(this.adapterConstructor);
    return server;
  }
}
