import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';

test('MV3 extension build produces minimal-permission manifest and UI bundles', () => {
  const manifestPath = path.resolve(process.cwd(), '.output/chrome-mv3/manifest.json');
  test.skip(!existsSync(manifestPath), 'Run npm run build before Playwright smoke test');

  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
    manifest_version: number;
    permissions?: string[];
    optional_permissions?: string[];
    host_permissions?: string[];
    optional_host_permissions?: string[];
    side_panel?: { default_path?: string };
    options_ui?: { page?: string; open_in_tab?: boolean };
  };

  expect(manifest.manifest_version).toBe(3);
  // NFR-06: strictly no cookie permission and no <all_urls>.
  expect(manifest.permissions ?? []).not.toContain('cookies');
  expect(manifest.permissions ?? []).toContain('geolocation');
  expect(manifest.permissions ?? []).toContain('scripting');
  expect(manifest.optional_permissions ?? []).not.toContain('geolocation');
  expect(manifest.host_permissions ?? []).not.toContain('<all_urls>');
  expect(manifest.optional_host_permissions?.length).toBeGreaterThan(0);
  expect(manifest.side_panel?.default_path).toBeTruthy();
  expect(manifest.options_ui?.page).toBeTruthy();
  expect(manifest.options_ui?.open_in_tab).toBe(true);
  expect(existsSync(path.resolve(process.cwd(), '.output/chrome-mv3/workspace.html'))).toBe(
    true,
  );
  expect(existsSync(path.resolve(process.cwd(), '.output/chrome-mv3/store-agent.js'))).toBe(
    true,
  );
});
