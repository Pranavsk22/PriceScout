import { extensionMessageSchema } from '@/core';
import type { ExtensionResponse } from '@/platform/messaging';
import { clearAllExtensionData } from '@/platform/storage';
import { ComparisonOrchestrator } from './orchestrator';

let singletonOrchestrator: ComparisonOrchestrator | null = null;

export function getOrchestrator(): ComparisonOrchestrator {
  if (!singletonOrchestrator) {
    singletonOrchestrator = new ComparisonOrchestrator();
  }
  return singletonOrchestrator;
}

export async function handleExtensionMessage(rawMessage: unknown): Promise<ExtensionResponse> {
  const parsed = extensionMessageSchema.safeParse(rawMessage);
  if (!parsed.success) {
    return {
      ok: false,
      error: 'Invalid message payload.',
    };
  }

  const orchestrator = getOrchestrator();
  const msg = parsed.data;

  try {
    switch (msg.type) {
      case 'GET_RUN_STATE': {
        const run = await orchestrator.getCurrentRun();
        return { ok: true, data: run };
      }
      case 'START_RUN': {
        // Fire-and-return immediately so UI receives live streaming updates; wait for initial commit briefly.
        const promise = orchestrator.startRun({
          address: msg.address,
          items: msg.items,
          simulationMode: msg.simulationMode,
          simulationScenario: msg.simulationScenario,
        });
        // Avoid unhandled rejections while running asynchronously.
        void promise.catch(() => undefined);
        return { ok: true, data: { started: true } };
      }
      case 'CANCEL_RUN': {
        const run = await orchestrator.cancelRun();
        return { ok: true, data: run };
      }
      case 'RETRY_STORE': {
        const promise = orchestrator.retryStore(msg.storeId, msg.confirmLocationMatches);
        void promise.catch(() => undefined);
        return { ok: true, data: { retrying: msg.storeId } };
      }
      case 'VERIFY_STORE_CART': {
        const result = await orchestrator.verifyStoreCart(
          msg.storeId,
          msg.lines,
          msg.allowExistingCart,
        );
        return { ok: true, data: result };
      }
      case 'OPEN_STORE_URL': {
        await orchestrator.openStoreUrl(msg.url);
        return { ok: true };
      }
      case 'CLEAR_ALL_DATA': {
        await orchestrator.cancelRun();
        await clearAllExtensionData();
        return { ok: true };
      }
      case 'CHECK_ITEM_OPTIONS': {
        const result = await orchestrator.checkItemOptions(msg.item, msg.address);
        return { ok: true, data: result };
      }
    }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Unexpected background error.',
    };
  }
}

export function registerBackgroundHandlers(): void {
  const orchestrator = getOrchestrator();

  // Recover any interrupted run whenever the service worker wakes up (FR-33, AC-12).
  void orchestrator.recoverIncompleteRun().catch(() => undefined);

  if (typeof chrome !== 'undefined' && chrome.sidePanel?.setPanelBehavior) {
    void chrome.sidePanel
      .setPanelBehavior({ openPanelOnActionClick: true })
      .catch(() => undefined);
  }

  if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      // Ignore broadcast payloads sent back to UI listeners.
      if (
        typeof message === 'object' &&
        message !== null &&
        'type' in message &&
        (message as { type?: unknown }).type === 'RUN_STATE_UPDATED'
      ) {
        return false;
      }

      void handleExtensionMessage(message).then(sendResponse);
      return true;
    });
  }
}
