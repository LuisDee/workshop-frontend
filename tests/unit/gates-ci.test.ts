import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { expect, test } from 'vitest';
import { GATES } from '../../scripts/gates.mjs';

const MATRIX_RUN = 'npm run ${{ matrix.script }}';

interface Workflow {
  jobs: Record<string, { steps?: { run?: string }[] }>;
}

function scriptsRunBy(workflow: string, matrixScripts: readonly string[]) {
  const scripts = new Set<string>();
  const { jobs } = parse(workflow) as Workflow;
  for (const job of Object.values(jobs)) {
    for (const step of job.steps ?? []) {
      for (const line of (step.run ?? '').split('\n')) {
        const command = line.trim();
        if (command === MATRIX_RUN) {
          matrixScripts.forEach((script) => scripts.add(script));
        }
        const match = /^npm (?:run (\S+)|(test))\b/.exec(command);
        if (match) scripts.add(match[1] ?? match[2] ?? '');
      }
    }
  }
  scripts.delete('');
  return scripts;
}

function drift(workflow: string, gateScripts: readonly string[]) {
  const run = scriptsRunBy(workflow, gateScripts);
  return {
    runButNotGates: [...run].filter((script) => !gateScripts.includes(script)),
    gatesNotRun: gateScripts.filter((script) => !run.has(script)),
  };
}

const MATRIX_COMMAND = 'node scripts/gates.mjs matrix';

function buildsMatrixFromManifest(workflow: string) {
  const { jobs } = parse(workflow) as {
    jobs: Record<
      string,
      {
        outputs?: { matrix?: string };
        steps?: { id?: string; run?: string }[];
      }
    >;
  };
  const gates = jobs.gates;
  const step = gates?.steps?.find((candidate) => candidate.id === 'matrix');
  return (
    gates?.outputs?.matrix === '${{ steps.matrix.outputs.matrix }}' &&
    (step?.run ?? '').includes(`$(${MATRIX_COMMAND})`)
  );
}

const gateScripts = GATES.map((gate) => gate.script);
const ci = readFileSync('.github/workflows/ci.yml', 'utf8');

test('CI runs exactly the gates in the manifest', () => {
  expect(drift(ci, gateScripts)).toEqual({
    runButNotGates: [],
    gatesNotRun: [],
  });
});

test('CI takes its matrix from the manifest', () => {
  const { jobs } = parse(ci) as {
    jobs: Record<string, { strategy?: { matrix?: string } }>;
  };
  expect(jobs.gate?.strategy?.matrix).toBe(
    '${{ fromJSON(needs.gates.outputs.matrix) }}',
  );
});

test('CI builds the matrix by running the manifest', () => {
  expect(buildsMatrixFromManifest(ci)).toBe(true);
  const printed = execFileSync('node', ['scripts/gates.mjs', 'matrix'], {
    encoding: 'utf8',
  });
  expect(JSON.parse(printed)).toEqual({ include: GATES });
});

test('every gate script exists in package.json', () => {
  const { scripts } = JSON.parse(readFileSync('package.json', 'utf8')) as {
    scripts: Record<string, string>;
  };
  expect(gateScripts.filter((script) => !(script in scripts))).toEqual([]);
});

const fixture = `
jobs:
  gate:
    steps:
      - run: npm run \${{ matrix.script }}
  extra:
    steps:
      - run: npm run lighthouse
`;

test('fails when CI runs a command the manifest lacks', () => {
  expect(drift(fixture, gateScripts).runButNotGates).toEqual(['lighthouse']);
});

test('fails when a manifest gate is not run by CI', () => {
  const withoutMatrix = `
jobs:
  only:
    steps:
      - run: npm run lint
`;
  expect(drift(withoutMatrix, ['lint', 'build']).gatesNotRun).toEqual([
    'build',
  ]);
});

test('fails when the matrix is typed into the workflow', () => {
  const staticMatrix = `
jobs:
  gates:
    outputs:
      matrix: \${{ steps.matrix.outputs.matrix }}
    steps:
      - id: matrix
        run: echo 'matrix={"include":[{"name":"lint","script":"lint"}]}' >> "$GITHUB_OUTPUT"
`;
  expect(buildsMatrixFromManifest(staticMatrix)).toBe(false);
});
