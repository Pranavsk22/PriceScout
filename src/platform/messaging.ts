import {
  extensionMessageSchema,
  type ExtensionMessage,
  type RunState,
  type StoreId,
  type Unit,
  type VerifiedQuote,
} from '@/core';

export interface ExtensionResponse<T = unknown> {
  ok: boolean;
  data?: T;
  error?: string;
}

export type RunStateUpdatePayload = {
  type: 'RUN_STATE_UPDATED';
  run: RunState | null;
};

export async function sendExtensionMessage<T = unknown>(
  message: ExtensionMessage,
): Promise<ExtensionResponse<T>> {
  const validated = extensionMessageSchema.parse(message);
  if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
    return {
      ok: false,
      error: 'Extension runtime is not available in this context.',
    };
  }
  const response = (await chrome.runtime.sendMessage(validated)) as
    ExtensionResponse<T> | undefined;
  if (!response || typeof response !== 'object') {
    return { ok: false, error: 'No response from background service worker.' };
  }
  return response;
}

export function broadcastRunState(run: RunState | null): void {
  if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
    return;
  }
  const payload: RunStateUpdatePayload = {
    type: 'RUN_STATE_UPDATED',
    run,
  };
  void chrome.runtime.sendMessage(payload).catch(() => {
    // Expected when no side panel is currently open.
  });
}

export function subscribeRunStateUpdates(
  onUpdate: (run: RunState | null) => void,
): () => void {
  if (typeof chrome === 'undefined' || !chrome.runtime?.onMessage) {
    return () => undefined;
  }
  const handler = (message: unknown): void => {
    if (
      typeof message === 'object' &&
      message !== null &&
      'type' in message &&
      (message as { type?: unknown }).type === 'RUN_STATE_UPDATED'
    ) {
      onUpdate((message as RunStateUpdatePayload).run ?? null);
    }
  };
  chrome.runtime.onMessage.addListener(handler);
  return () => chrome.runtime.onMessage.removeListener(handler);
}

export type VerifyCartResponse =
  | { kind: 'verified'; quote: VerifiedQuote }
  | { kind: 'confirm_existing_cart'; existingCartItemCount: number };

export interface LiveItemOption {
  title: string;
  brand?: string;
  variant?: string;
  packSize?: number;
  unit?: Unit;
  packFormat?: string;
  pricePaise: number;
  mrpPaise?: number;
  imageUrl?: string;
  availability?: 'available' | 'out_of_stock' | 'not_serviceable' | 'could_not_check';
  productUrl: string;
}

export interface CheckItemOptionsResponse {
  storeId: StoreId;
  options: LiveItemOption[];
  note?: string;
}
