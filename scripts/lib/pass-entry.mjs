export const DEFAULT_PASS_ENTRY = 'stripe/workshop/sandbox-restricted';

/**
 * The pass entry that holds the sandbox key. STRIPE_PASS_ENTRY wins when it is
 * set and not empty.
 * @param {Record<string, string | undefined>} env
 * @returns {string}
 */
export function passEntryFrom(env) {
  const chosen = env.STRIPE_PASS_ENTRY;
  return chosen === undefined || chosen === '' ? DEFAULT_PASS_ENTRY : chosen;
}
