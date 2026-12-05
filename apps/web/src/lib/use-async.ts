import { useEffect, useEffectEvent, useState } from 'react';

interface Settled<T> {
  key: string;
  version: number;
  data: T | undefined;
  error: unknown;
}

export function useAsync<T>(
  load: (signal: AbortSignal) => Promise<T>,
  key: string
): { data: T | undefined; error: unknown; loading: boolean; reload: () => void } {
  const [version, setVersion] = useState(0);
  const [settled, setSettled] = useState<Settled<T> | null>(null);
  const run = useEffectEvent(load);

  useEffect(() => {
    const controller = new AbortController();
    run(controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) setSettled({ key, version, data, error: undefined });
      },
      (error: unknown) => {
        if (!controller.signal.aborted) setSettled({ key, version, data: undefined, error });
      }
    );
    return () => {
      controller.abort();
    };
  }, [key, version]);

  const current = settled?.key === key && settled.version === version ? settled : null;

  return {
    data: current?.data,
    error: current?.error,
    loading: current === null,
    reload: () => {
      setVersion((v) => v + 1);
    }
  };
}
