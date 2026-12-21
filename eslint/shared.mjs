import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export const root = path.resolve(import.meta.dirname, '..');

export const typed = [
  js.configs.recommended,
  tseslint.configs.strictTypeChecked,
  tseslint.configs.stylisticTypeChecked,
];

export const restrictedMatchers = {
  toBeTruthy: 'Assert the exact value, not just that it is truthy.',
  toBeDefined: 'Assert the exact value, not just that it is defined.',
};

export const sleepNames =
  '/^(setTimeout|setInterval|setImmediate|sleep|delay|wait)$/';
export const snapshotNames = '/^(toHaveScreenshot|toMatchSnapshot)$/';
export const propModifiers = '/^(only|skip|todo|fails)$/';
export const propCalls = [
  "CallExpression[callee.type='CallExpression'][callee.callee.property.name='prop']",
  "CallExpression[callee.type='CallExpression'][callee.callee.object.property.name='prop']",
];
export const propConditionals = [
  'IfStatement',
  'ConditionalExpression',
  'LogicalExpression',
  'SwitchStatement',
];
export const expectCalls = [
  "CallExpression[callee.name='expect']",
  "CallExpression[callee.object.name='expect']",
];

export const typedPhoneSize =
  'Use devices[...] or the table in scripts/phones.mjs, not a typed phone size.';
export const phoneWidth =
  "Property[key.name='width'][value.value>=280][value.value<=500]";
export const phoneHeight =
  "Property[key.name='height'][value.value>=500][value.value<=1000]";
export const phoneSizeString = String.raw`Literal[value=/window-size=(2[89][0-9]|3[0-9]{2}|4[0-9]{2}|500)[x,](5[0-9]{2}|[6-9][0-9]{2}|1000)($|[^0-9])/]`;

/** @type {{ selector: string; message: string }[]} */
export const phoneSizeRestrictedSyntax = [
  {
    selector: `ObjectExpression:has(> ${phoneWidth}):has(> ${phoneHeight})`,
    message: typedPhoneSize,
  },
  { selector: phoneSizeString, message: typedPhoneSize },
];

/** @type {{ selector: string; message: string }[]} */
export const testRestrictedSyntax = [
  ...phoneSizeRestrictedSyntax,
  {
    selector: `CallExpression[callee.name=${sleepNames}]`,
    message: 'A test must not sleep. Wait on something the page shows.',
  },
  {
    selector: `CallExpression[callee.property.name=${sleepNames}]`,
    message: 'A test must not sleep. Wait on something the page shows.',
  },
  {
    selector: String.raw`ImportDeclaration[source.value=/^(node:)?timers(\/promises)?$/]`,
    message: 'A test must not import timers. Wait on something the page shows.',
  },
  {
    selector: `CallExpression[callee.property.name=${snapshotNames}][arguments.length=0]`,
    message: 'A snapshot needs a name.',
  },
  {
    selector: `CallExpression[callee.property.name=${snapshotNames}][arguments.0.type='ObjectExpression']`,
    message: 'A snapshot needs a name as its first argument.',
  },
  {
    selector: `MemberExpression[object.property.name='prop'][property.name=${propModifiers}]`,
    message:
      'test.prop must not be focused, skipped, todo or expected to fail.',
  },
  {
    selector: `MemberExpression[property.name='prop'][object.property.name=${propModifiers}]`,
    message:
      'test.prop must not be focused, skipped, todo or expected to fail.',
  },
  ...propCalls.map((call) => ({
    selector: `${call}:not(:has(${expectCalls.join(', ')}))`,
    message: 'A test.prop test must assert with expect.',
  })),
  ...propCalls.map((call) => ({
    selector: `${call} > :function :matches(${propConditionals.join(', ')})`,
    message: 'A test.prop body must not branch around its assertion.',
  })),
];

export const envSelectors = [
  {
    selector: "MemberExpression[object.name='process'][property.name='env']",
    message:
      'Do not read process.env. Declare the variable in src/env/schema.ts and parse it in src/env/parse.ts.',
  },
  {
    selector: "MemberExpression[object.name='process'][property.value='env']",
    message:
      'Do not read process.env. Declare the variable in src/env/schema.ts and parse it in src/env/parse.ts.',
  },
  {
    selector:
      "ImportDeclaration[source.value=/^(node:)?process$/] ImportSpecifier[imported.name='env']",
    message:
      'Do not import env from node:process. Declare the variable in src/env/schema.ts.',
  },
  {
    selector:
      "MemberExpression[object.type='MetaProperty'][property.name='env']",
    message:
      'Do not read import.meta.env. Use the astro:env schema in src/env/schema.ts.',
  },
  {
    selector:
      "MemberExpression[object.type='MetaProperty'][property.value='env']",
    message:
      'Do not read import.meta.env. Use the astro:env schema in src/env/schema.ts.',
  },
];

export const appVariableNames = '/^(STRIPE_|APP_ENV$|OFFLINE$)/';
export const appVariableMessage =
  'Do not read an app or Stripe variable here. Declare it in src/env/schema.ts and parse it in src/env/parse.ts.';
export const envObjects = [
  "[object.object.name='process'][object.property.name='env']",
  "[object.object.name='process'][object.property.value='env']",
  "[object.object.type='MetaProperty'][object.property.name='env']",
];
export const envInits = [
  "[init.object.name='process'][init.property.name='env']",
  "[init.object.name='process'][init.property.value='env']",
  "[init.object.type='MetaProperty'][init.property.name='env']",
];

/** @type {{ selector: string; message: string }[]} */
export const appVariableSelectors = [
  ...envObjects.flatMap((object) =>
    ['name', 'value'].map((key) => ({
      selector: `MemberExpression${object}[property.${key}=${appVariableNames}]`,
      message: appVariableMessage,
    })),
  ),
  ...envInits.flatMap((init) =>
    ['name', 'value'].map((key) => ({
      selector: `VariableDeclarator${init} > ObjectPattern > Property[key.${key}=${appVariableNames}]`,
      message: appVariableMessage,
    })),
  ),
];

export const noEnvReads = ['error', ...envSelectors];

export const appVariableFiles = [
  'lab/vite.config.js',
  'playwright.config.ts',
  'scripts/check-credit.mjs',
  'scripts/check-dev-server.mjs',
  'scripts/check-features.mjs',
  'formal/availability/harness.test.ts',
  'formal/sync-planner/harness.test.ts',
  'scripts/check-the-checks.mjs',
  'scripts/check-the-gates.mjs',
  'scripts/doctor.mjs',
  'scripts/formal-availability.mjs',
  'scripts/formal-sync.mjs',
  'scripts/gates.mjs',
  'scripts/heavy.mjs',
  'scripts/lighthouse-variance.mjs',
  'scripts/lighthouse.mjs',
  'scripts/lib/fanout.mjs',
  'scripts/lib/formal-run.mjs',
  'scripts/lib/mailpit.mjs',
  'scripts/lib/scratch-copy.mjs',
  'scripts/media.mjs',
  'scripts/mutation-changed.mjs',
  'scripts/scratch-tmp.mjs',
  'scripts/test-flake.mjs',
  'scripts/test-gate.mjs',
];
export const phoneSizeFiles = [
  'scripts/**/*.{js,mjs,ts}',
  'lab/**/*.{js,mjs,ts}',
  '.claude/skills/**/*.{js,mjs,ts}',
  'playwright.config.ts',
];

export const portModules = ['payments', 'booking'];
/** @param {string[]} names */
export const portImplementations = (names) =>
  names.flatMap((name) => [`**/${name}/real*`, `**/${name}/offline*`]);
/** @param {string[]} group */
export const restrictPortImports = (group) => [
  'error',
  {
    patterns: [
      {
        group,
        message:
          'Import the port from src/ports.ts. Only its own module may import an implementation.',
      },
    ],
  },
];

/** @type {(text: string) => { price?: number; capacity?: number; earlyBird?: { price?: number } }} */
export const parseFacts = JSON.parse;

export const workshopsDir = 'src/content/workshops';

/** @type {{ selector: string; message: string }[]} */
export const factRestrictedSyntax = [];
for (const name of readdirSync(workshopsDir).filter((file) =>
  file.endsWith('.json'),
)) {
  const where = `${workshopsDir}/${name}`;
  const facts = parseFacts(readFileSync(where, 'utf8'));
  /** @type {[string, number | undefined][]} */
  const numbers = [
    ['price', facts.price],
    ['earlyBird.price', facts.earlyBird?.price],
    ['capacity', facts.capacity],
  ];
  for (const [field, value] of numbers) {
    if (value === undefined) continue;
    factRestrictedSyntax.push({
      selector: `Literal[value=${String(value)}]`,
      message: `${field} lives in ${where} (${field}). Read it from the content collection.`,
    });
  }
}
factRestrictedSyntax.push({
  selector: String.raw`Literal[value=/\d{4}-\d{2}-\d{2}(?!\.[a-z])/], TemplateElement[value.raw=/\d{4}-\d{2}-\d{2}(?!\.[a-z])/]`,
  message: `A date lives in ${workshopsDir}/*.json. Read it from the content collection.`,
});

factRestrictedSyntax.push({
  selector: String.raw`Literal[value=/playground\s+la/i], TemplateElement[value.raw=/playground\s+la/i]`,
  message: `The venue is named in ${workshopsDir}/*.json. The old venue name is wrong and may not come back.`,
});

export const rawImgRestrictedSyntax = [
  {
    selector: "JSXElement[openingElement.name.name='img']",
    message:
      'A raw <img> has no width, height, format or lazy loading. Use ContentImage (src/components/ContentImage.astro).',
  },
];
