import { optimiseBasket, type OptimiserInput, type OptimiserResult } from '@/core';

interface WorkerRequest {
  requestId: number;
  input: OptimiserInput;
}

interface WorkerResponse {
  requestId: number;
  result?: OptimiserResult;
  error?: string;
}

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const { requestId, input } = event.data;
  try {
    const result = optimiseBasket(input);
    const response: WorkerResponse = { requestId, result };
    self.postMessage(response);
  } catch (error) {
    const response: WorkerResponse = {
      requestId,
      error: error instanceof Error ? error.message : 'Optimisation failed.',
    };
    self.postMessage(response);
  }
};
