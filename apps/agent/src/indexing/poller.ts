import type { CorgiStore } from '@/indexing/store.ts';

export interface PollerOptions {
  store: CorgiStore;
  process: (indexingJobId: string) => Promise<unknown>;
  intervalMs: number;
  // A job younger than this is left for the conversation that submitted it.
  graceMs?: number;
  log?: (message: string) => void;
}

export interface Poller {
  start(): void;
  stop(): Promise<void>;
}

// Ticks never overlap: the next one is scheduled only after the current one has finished, so a
// slow document cannot stack up work. A refused claim is processIndexingJob's normal answer and
// needs no handling here.
export function createPoller({
  store,
  process,
  intervalMs,
  graceMs = 0,
  log = () => undefined
}: PollerOptions): Poller {
  let timer: NodeJS.Timeout | undefined;
  let running: Promise<void> | undefined;
  let stopped = true;

  async function tick() {
    const pending = await store.listPendingIndexingJobs();
    if (!pending.ok) {
      log(`Indexing poll skipped: job store ${pending.failure}`);
      return;
    }
    for (const job of pending.value) {
      if (stopped) return;
      if (Date.now() - Date.parse(job.createdAt) < graceMs) continue;
      try {
        await process(job.id);
      } catch {
        log(`Indexing job ${job.id} threw; it stays with its lease and will be retried`);
      }
    }
  }

  function schedule() {
    if (stopped) return;
    timer = setTimeout(() => {
      running = tick()
        .catch(() => {
          log('Indexing poll failed unexpectedly');
        })
        .finally(() => {
          running = undefined;
          schedule();
        });
    }, intervalMs);
    timer.unref();
  }

  return {
    start() {
      if (!stopped) return;
      stopped = false;
      schedule();
    },
    async stop() {
      stopped = true;
      clearTimeout(timer);
      await running;
    }
  };
}
