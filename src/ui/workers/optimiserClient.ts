import { optimiseBasket, type OptimiserInput, type OptimiserResult } from '@/core';

interface WorkerResponse {
  requestId: number;
  result?: OptimiserResult;
  error?: string;
}

let sharedWorker: Worker | null = null;
let seq = 0;

function getWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null;
  if (!sharedWorker) {
    try {
      sharedWorker = new Worker(new URL('./optimiser.worker.ts', import.meta.url), {
        type: 'module',
      });
    } catch {
      return null;
    }
  }
  return sharedWorker;
}

/**
 * Runs basket optimisation off the main UI thread in a Web Worker (SRS §4.2, §8.4).
 * Falls back cleanly to synchronous execution if Web Workers are unavailable.
 */
export function runOptimiserInWorker(input: OptimiserInput): Promise<OptimiserResult> {
  const worker = getWorker();
  if (!worker) {
    return Promise.resolve(optimiseBasket(input));
  }

  return new Promise<OptimiserResult>((resolve, reject) => {
    const requestId = ++seq;
    const handleMessage = (event: MessageEvent<WorkerResponse>): void => {
      if (event.data.requestId !== requestId) return;
      worker.removeEventListener('message', handleMessage);
      worker.removeEventListener('error', handleError);
      if (event.data.error) {
        reject(new Error(event.data.error));
      } else if (event.data.result) {
        resolve(event.data.result);
      } else {
        reject(new Error('Optimiser worker returned an empty response.'));
      }
    };
    const handleError = (): void => {
      worker.removeEventListener('message', handleMessage);
      worker.removeEventListener('error', handleError);
      // Graceful fallback so results never get stuck.
      try {
        resolve(optimiseBasket(input));
      } catch (err) {
        reject(err instanceof Error ? err : new Error('Optimisation failed.'));
      }
    };

    worker.addEventListener('message', handleMessage);
    worker.addEventListener('error', handleError);
    worker.postMessage({ requestId, input });
  });
}
