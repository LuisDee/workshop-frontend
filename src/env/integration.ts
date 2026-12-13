import type { AstroIntegration } from 'astro';
import { loadEnv } from 'vite';
import { checkEnvironment } from './guard';
import { ownerTextProblem } from './owner-text-guard';
import { parseEnvironment } from './parse';

export function environmentGuard(): AstroIntegration {
  return {
    name: 'environment-guard',
    hooks: {
      'astro:config:setup': ({ config, command }) => {
        const mode = command === 'dev' ? 'development' : 'production';
        const root = config.root.pathname;
        const parsed = parseEnvironment(loadEnv(mode, root, ''));
        const result = checkEnvironment(parsed);
        const problems = [
          result.ok ? undefined : result.message,
          ownerTextProblem(root, parsed.environment),
        ].filter((problem) => problem !== undefined);
        if (problems.length > 0) throw new Error(problems.join('\n'));
      },
    },
  };
}
