/** @param {string} syncOutput */
export function deployFailedAfterSync(syncOutput) {
  const wrote = /write calls: ([1-9]\d*)/.test(syncOutput);
  return [
    wrote
      ? 'The Stripe sandbox was changed by the sync, but the preview did not deploy.'
      : 'The Stripe sandbox was already in sync, and the preview did not deploy.',
    'The live sandbox still serves the previous build.',
    ...(wrote
      ? [
          'The account is ahead of the Worker. A preview runs no cron, so nothing acts on that gap.',
        ]
      : []),
    'Fix the error above, then run `npm run preview:deploy` again. The sync repeats as a no-op and the deploy retries.',
  ].join('\n');
}

export const SANDBOX_HAS_NO_CLOCK =
  'A preview runs no cron. The sandbox early link closes only when someone runs `npm run preview:deploy` after the early deadline. Its sync step closes the link and the deploy publishes the page that says so.';
