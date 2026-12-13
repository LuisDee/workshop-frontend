// The table of browser profiles: one desktop and the phone matrix from scripts/phones.mjs.
import {
  chromium,
  devices,
  webkit,
} from '@playwright/test';
import {
  ANDROIDS,
  IN_APP_HEIGHT_CUT,
  IPHONES,
  slugOf,
} from '../../../scripts/phones.mjs';

export const ENGINES = { chromium, webkit };
const DESKTOP_VIEWPORT = { width: 1440, height: 900 };
export const TARGETS = ['desktop', 'phones', 'all'];

/**
 * @typedef {{ slug: string, group: 'desktop' | 'phones', engine: 'chromium' | 'webkit', options: Record<string, unknown>, width: number }} Profile
 */

/** @param {string} key */
function deviceOf(key) {
  const device = devices[key];
  if (!device) throw new Error(`Playwright has no device named ${key}`);
  return device;
}

/** @param {ReturnType<typeof deviceOf>} device */
function withoutEngine(device) {
  const copy = { ...device };
  Reflect.deleteProperty(copy, 'defaultBrowserType');
  return copy;
}

/** @returns {Profile[]} */
export function buildProfiles() {
  /** @type {Profile[]} */
  const profiles = [
    {
      slug: 'desktop-chromium-1440',
      group: 'desktop',
      engine: 'chromium',
      options: { viewport: DESKTOP_VIEWPORT },
      width: DESKTOP_VIEWPORT.width,
    },
  ];
  for (const key of IPHONES) {
    const device = withoutEngine(deviceOf(key));
    profiles.push(
      {
        slug: `phone-${slugOf(key)}`,
        group: 'phones',
        engine: 'webkit',
        options: device,
        width: device.viewport.width,
      },
      {
        slug: `phone-${slugOf(key)}-in-app`,
        group: 'phones',
        engine: 'webkit',
        options: {
          ...device,
          viewport: {
            width: device.viewport.width,
            height: device.viewport.height - IN_APP_HEIGHT_CUT,
          },
        },
        width: device.viewport.width,
      },
    );
  }
  for (const key of ANDROIDS) {
    const device = withoutEngine(deviceOf(key));
    profiles.push({
      slug: `phone-${slugOf(key)}`,
      group: 'phones',
      engine: 'chromium',
      options: device,
      width: device.viewport.width,
    });
  }
  return profiles;
}

