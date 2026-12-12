import type { AstroIntegration } from 'astro';
import { loadEnv } from 'vite';
import { checkEnvironment } from './guard';
import { parseEnvironment } from './parse';

export function environmentGuard(): AstroIntegration {
  return {
    name: 'environment-guard',
    hooks: {
      'astro:config:setup': ({ config, command }) => {
        const mode = command === 'dev' ? 'development' : 'production';
        const raw = loadEnv(mode, config.root.pathname, '');
        const result = checkEnvironment(parseEnvironment(raw));
        if (!result.ok) throw new Error(result.message);
      },
    },
  };
}
