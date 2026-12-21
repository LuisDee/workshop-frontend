export const DEFAULT_PASS_ENTRY = 'stripe/workshop/sandbox-restricted';

/** @param {Record<string, string | undefined>} env */
export function passEntryFrom(env) {
  const chosen = env.STRIPE_PASS_ENTRY;
  return chosen === undefined || chosen === '' ? DEFAULT_PASS_ENTRY : chosen;
}
