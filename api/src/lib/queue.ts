/**
 * Fila em memória por chave: tarefas da mesma chave (o contato) rodam uma de
 * cada vez, na ordem em que chegaram; chaves diferentes rodam em paralelo.
 *
 * Não é durável: quem enfileira deve deixar no banco o que falta fazer
 * (`wa_messages.processed_at` nulo) para retomar depois de reiniciar.
 */
export class KeyedQueue {
  private tails = new Map<string | number, Promise<void>>();
  private pending = 0;
  private idleWaiters: (() => void)[] = [];

  enqueue(key: string | number, task: () => Promise<void>): void {
    this.pending++;
    const prev = this.tails.get(key) ?? Promise.resolve();
    const next = prev
      .then(task)
      .catch((err) => console.error(`[fila] tarefa de ${String(key)} falhou:`, err))
      .finally(() => {
        if (this.tails.get(key) === next) this.tails.delete(key);
        if (--this.pending === 0) for (const resolve of this.idleWaiters.splice(0)) resolve();
      });
    this.tails.set(key, next);
  }

  get size() {
    return this.pending;
  }

  /** Resolve quando não houver mais nada na fila (usado nos testes e no desligamento). */
  onIdle(): Promise<void> {
    if (this.pending === 0) return Promise.resolve();
    return new Promise((resolve) => this.idleWaiters.push(resolve));
  }
}
