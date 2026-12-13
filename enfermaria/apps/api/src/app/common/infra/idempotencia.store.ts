import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../../prisma/prisma.service';
import { registarFalha } from './falhas';

/** Tempo durante o qual um reenvio é reconhecido. Cobre com folga uma fila offline. */
export const TTL_RESPOSTA_MS = 24 * 60 * 60_000;

/**
 * Quanto tempo uma chave fica reservada sem resposta. Se a API morrer a meio do pedido, a reserva
 * expira e o reenvio seguinte executa — sem isto, o registo ficava bloqueado (409) durante 24 h.
 * Muito acima do tempo de qualquer pedido.
 */
export const TTL_EM_CURSO_MS = 5 * 60_000;

export type Reserva = 'nova' | 'existe' | 'indisponivel';

/**
 * Armazém das Idempotency-Key, na mesma BD do registo clínico (tabela `chaves_idempotencia`).
 *
 * Antes vivia no Redis, que é uma dependência não-crítica: com o Redis em baixo, os reenvios da
 * fila executavam sem proteção e uma administração podia ficar gravada duas vezes. Aqui só falha
 * quando a própria BD falha — e, nesse caso, o registo clínico também não seria gravado.
 */
@Injectable()
export class IdempotenciaStore {
  private readonly logger = new Logger(IdempotenciaStore.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Reserva a chave numa só instrução: insere-a, ou retoma-a se a anterior já expirou (reserva
   * abandonada ou resposta com mais de 24 h). Dois pedidos simultâneos nunca reservam os dois.
   */
  async reservar(chave: string, agora = new Date()): Promise<Reserva> {
    try {
      const linhas = await this.prisma.$queryRawUnsafe<{ chave: string }[]>(
        `INSERT INTO chaves_idempotencia (chave, "expiraEm") VALUES ($1, $2)
         ON CONFLICT (chave) DO UPDATE SET resposta = NULL, "expiraEm" = EXCLUDED."expiraEm"
         WHERE chaves_idempotencia."expiraEm" <= $3
         RETURNING chave`,
        chave, new Date(agora.getTime() + TTL_EM_CURSO_MS), agora,
      );
      return linhas.length > 0 ? 'nova' : 'existe';
    } catch (e) {
      this.logger.warn(`Reserva de Idempotency-Key falhou: ${(e as Error)?.message ?? String(e)}`);
      return 'indisponivel';
    }
  }

  /** A resposta guardada (`undefined` se o pedido original ainda está a decorrer). */
  async ler(chave: string): Promise<{ corpo: unknown } | undefined> {
    const r = await this.prisma.chaveIdempotencia.findUnique({ where: { chave }, select: { resposta: true } });
    if (!r || r.resposta === null) return undefined;
    return r.resposta as { corpo: unknown };
  }

  async guardar(chave: string, corpo: unknown, agora = new Date()): Promise<void> {
    try {
      // Pelo JSON para guardar exatamente o que o cliente recebeu (datas em ISO, sem undefined).
      const resposta = JSON.parse(JSON.stringify({ corpo: corpo ?? null }));
      await this.prisma.chaveIdempotencia.update({
        where: { chave },
        data: { resposta, expiraEm: new Date(agora.getTime() + TTL_RESPOSTA_MS) },
      });
    } catch (e) {
      // Sem resposta guardada, a reserva expira em TTL_EM_CURSO_MS e um reenvio volta a executar.
      this.logger.warn(`Resposta idempotente não guardada: ${(e as Error)?.message ?? String(e)}`);
    }
  }

  /** Um pedido falhado não fica memorizado: o cliente pode tentar outra vez com a mesma chave. */
  async libertar(chave: string): Promise<void> {
    await this.prisma
      .$executeRawUnsafe('DELETE FROM chaves_idempotencia WHERE chave = $1 AND resposta IS NULL', chave)
      .catch(registarFalha('idempotencia:libertar', 'aviso'));
  }

  /** As respostas guardadas são cópias de registos clínicos: não ficam mais do que o necessário. */
  @Cron('17 * * * *')
  async purgar(): Promise<void> {
    if (!(await this.prisma.tryBecomeLeader('purgar-idempotencia', 3_300_000))) return;
    try {
      const { count } = await this.prisma.chaveIdempotencia.deleteMany({ where: { expiraEm: { lt: new Date() } } });
      if (count) this.logger.log(`Idempotency-Key expiradas apagadas: ${count}`);
    } catch (e) {
      this.logger.warn(`Purga das Idempotency-Key falhou: ${(e as Error)?.message ?? String(e)}`);
    }
  }
}
