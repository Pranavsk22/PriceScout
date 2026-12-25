import { defineUnlistedScript } from 'wxt/utils/define-unlisted-script';
import { registerStoreAgentListener } from '@/content/store-agent';

/**
 * Unlisted on-demand script (`store-agent.js`) injected via `chrome.scripting.executeScript`
 * strictly when the user clicks Compare on an enabled, permitted store (SRS §3.1, NFR-06).
 */
export default defineUnlistedScript(() => {
  registerStoreAgentListener();
});
