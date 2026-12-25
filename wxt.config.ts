import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'wxt';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  // Match SRS §4.4: src/ holds core, adapters, background, content, platform, ui.
  // Setting srcDir to 'src' makes WXT's built-in @/* alias resolve to src/* everywhere.
  srcDir: 'src',
  entrypointsDir: '../entrypoints',
  vite: () => ({
    plugins: [tailwindcss()],
    worker: {
      format: 'es',
    },
  }),
  manifest: {
    name: 'PriceScout',
    short_name: 'PriceScout',
    description:
      'Compare grocery prices, offers, fees, and delivery times across Indian stores locally in your browser.',
    // NFR-06: strictly minimal permissions — no cookies, no <all_urls>.
    // 'scripting' injects store-agent.js ONLY on explicit Compare into permitted store tabs.
    // Chrome MV3 disallows 'geolocation' in optional_permissions; it is read only on explicit click.
    permissions: ['sidePanel', 'storage', 'tabs', 'scripting', 'geolocation'],
    host_permissions: ['https://photon.komoot.io/*', 'https://*.tile.openstreetmap.org/*'],
    // FR-20: requested per store only after explicit opt-in & risk notice.
    optional_host_permissions: [
      'https://*.zeptonow.com/*',
      'https://*.zepto.co.in/*',
      'https://*.zepto.com/*',
      'https://*.blinkit.com/*',
      'https://*.swiggy.com/*',
      'https://*.instamart.in/*',
      'https://*.bigbasket.com/*',
      'https://*.amazon.in/*',
      'https://*.flipkart.com/*',
    ],
    action: {
      default_title: 'Open PriceScout',
    },
  },
});
