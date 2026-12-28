import { spawnSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import config from '../../cloudflare.config';
import {
  WORKER_SECRETS,
  choicesFrom,
  judgeRealSite,
  liveKeyFrom,
  missingSecrets,
  refuseManyWorkshops,
  scrubLive,
} from '../../scripts/lib/go-live.mjs';

const parse = (text: string) =>
  text === 'good' ? { state: 'never_ran' } : undefined;
const URL = 'https://example.com/api/record/status';

describe('what the owner chose for the go-live job', () => {
  it('reads sales and the endpoint choice', () => {
    expect(
      choicesFrom({ GO_LIVE_SALES: 'closed', GO_LIVE_ENDPOINT: 'create' }),
    ).toEqual({ salesOpen: false, endpoint: 'create' });
    expect(
      choicesFrom({ GO_LIVE_SALES: 'open', GO_LIVE_ENDPOINT: 'keep' }),
    ).toEqual({ salesOpen: true, endpoint: 'keep' });
  });

  it('refuses a missing or unknown sales choice, so nothing opens by default', () => {
    expect(() => choicesFrom({ GO_LIVE_ENDPOINT: 'keep' })).toThrow(
      'GO_LIVE_SALES must be open or closed',
    );
    expect(() =>
      choicesFrom({ GO_LIVE_SALES: 'true', GO_LIVE_ENDPOINT: 'keep' }),
    ).toThrow('GO_LIVE_SALES must be open or closed');
  });

  it('refuses a missing or unknown endpoint choice', () => {
    expect(() => choicesFrom({ GO_LIVE_SALES: 'closed' })).toThrow(
      'GO_LIVE_ENDPOINT must be keep, create or recreate',
    );
    expect(() =>
      choicesFrom({ GO_LIVE_SALES: 'closed', GO_LIVE_ENDPOINT: 'delete' }),
    ).toThrow('GO_LIVE_ENDPOINT must be keep, create or recreate');
  });
});

describe('the live key the job deploys with', () => {
  it('is refused outside the GitHub job', () => {
    expect(() => liveKeyFrom({ STRIPE_SECRET_KEY: 'rk_live_example' })).toThrow(
      'go-live runs only in the gated GitHub job',
    );
  });

  it.each(['sk_live_example', 'rk_test_example', 'pk_live_example'])(
    'is refused when it is not a restricted live key, without repeating it: %s',
    (key) => {
      const refusal = (): string => {
        try {
          liveKeyFrom({ GITHUB_ACTIONS: 'true', STRIPE_SECRET_KEY: key });
          return 'accepted';
        } catch (error) {
          return error instanceof Error ? error.message : 'threw';
        }
      };
      expect(refusal()).toContain('not a restricted live key');
      expect(refusal()).not.toContain(key);
    },
  );

  it('is refused when no key is set', () => {
    expect(() => liveKeyFrom({ GITHUB_ACTIONS: 'true' })).toThrow(
      'not a restricted live key',
    );
  });

  it('is returned when it is a restricted live key in the job', () => {
    expect(
      liveKeyFrom({
        GITHUB_ACTIONS: 'true',
        STRIPE_SECRET_KEY: 'rk_live_example',
      }),
    ).toBe('rk_live_example');
  });
});

describe('what the job prints', () => {
  it('hides keys, signing secrets and the values it was given', () => {
    const key = ['rk', 'live', 'abcdef123456'].join('_');
    const signing = ['whsec', 'abcDEF123'].join('_');
    const printed = scrubLive(
      `key ${key} secret ${signing} other hunter2value`,
      ['hunter2value'],
    );
    expect(printed).toBe('key rk_live_... secret whsec_... other [hidden]');
  });
});

describe('the secrets the Worker must hold after a deploy', () => {
  it('are the ones cloudflare.config.ts declares', () => {
    const env = config({ isPreview: false, mode: 'production' }).worker.env;
    const declared = Object.entries(env)
      .filter(([, binding]) => (binding as { type: string }).type === 'secret')
      .map(([name]) => name);
    expect([...WORKER_SECRETS].sort()).toEqual(declared.sort());
  });

  it('finds none missing when every name is listed', () => {
    const listed = `result_info: 1 page\n${JSON.stringify(
      WORKER_SECRETS.map((name) => ({ name, type: 'secret_text' })),
      null,
      2,
    )}`;
    expect(missingSecrets(listed)).toEqual([]);
  });

  it('names each secret the list leaves out', () => {
    const listed = JSON.stringify([
      { name: 'STRIPE_SECRET_KEY', type: 'secret_text' },
      { name: 'EMAIL_MODE', type: 'secret_text' },
    ]);
    expect(missingSecrets(listed)).toEqual(
      WORKER_SECRETS.filter(
        (name) => name !== 'STRIPE_SECRET_KEY' && name !== 'EMAIL_MODE',
      ),
    );
    expect(missingSecrets('[]')).toEqual(WORKER_SECRETS);
  });
});

describe('whether the real site is up', () => {
  it('is healthy when the status route answers with a record state', () => {
    expect(judgeRealSite({ status: 200, body: 'good' }, parse, URL)).toEqual({
      healthy: true,
      say: 'The real site can read its payment database (record state: never_ran).',
    });
  });

  it('is not healthy when nothing answers', () => {
    const verdict = judgeRealSite({ status: null, body: null }, parse, URL);
    expect(verdict.healthy).toBe(false);
    expect(verdict.say).toContain(`did not answer at ${URL}`);
  });

  it('is not healthy on an error status or an answer that is not a record state', () => {
    for (const answer of [
      { status: 500, body: 'good' },
      { status: 200, body: '<html>' },
      { status: 302, body: null },
    ]) {
      const verdict = judgeRealSite(answer, parse, URL);
      expect(verdict.healthy).toBe(false);
      expect(verdict.say).toContain(`status ${String(answer.status)}`);
    }
  });
});

describe('how many workshops the real site may carry', () => {
  it('lets the folder of today through', () => {
    expect(() => {
      refuseManyWorkshops(readdirSync('src/content/workshops'));
    }).not.toThrow();
  });

  it('ignores a file that is not a workshop', () => {
    expect(() => {
      refuseManyWorkshops(['.DS_Store', 'one.json']);
    }).not.toThrow();
  });

  it.each([[[]], [['one.json', 'two.json']]])(
    'refuses %j and says what would stop',
    (names) => {
      expect(() => {
        refuseManyWorkshops(names);
      }).toThrow(/holds [02]\. .*confirmation emails.*Nothing was deployed/);
    },
  );

  // The copy has no site.json, so a job without the check stops there, before
  // it can reach Stripe or Cloudflare.
  it('stops the job itself when there are two', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'go-live-two-'));
    try {
      cpSync('scripts', path.join(root, 'scripts'), { recursive: true });
      symlinkSync(
        path.resolve('node_modules'),
        path.join(root, 'node_modules'),
      );
      const workshops = path.join(root, 'src/content/workshops');
      mkdirSync(workshops, { recursive: true });
      for (const name of ['one.json', 'two.json']) {
        writeFileSync(path.join(workshops, name), '{}');
      }
      const job = spawnSync(process.execPath, ['scripts/go-live.mjs'], {
        cwd: root,
        encoding: 'utf8',
        env: {
          GITHUB_ACTIONS: 'true',
          STRIPE_SECRET_KEY: ['rk', 'live', 'fake'].join('_'),
          GO_LIVE_SALES: 'open',
          GO_LIVE_ENDPOINT: 'keep',
        },
      });
      expect(job.status).toBe(1);
      expect(job.stdout + job.stderr).toContain(
        'src/content/workshops holds 2',
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 60_000);
});
