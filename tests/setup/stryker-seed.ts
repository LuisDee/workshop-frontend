import { configureGlobal } from 'fast-check';

// @fast-check/vitest puts the random seed in each property test's title.
// Stryker matches tests by title between its coverage run and each mutant
// run, so a random seed makes every mutant look uncovered and survive.
// Fix the seed under Stryker only. Normal runs keep a fresh seed.
if (process.env.STRYKER_MUTATOR_WORKER !== undefined) {
  configureGlobal({ seed: 1 });
}
