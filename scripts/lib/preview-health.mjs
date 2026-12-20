const READABLE = new Set(['never_ran', 'ok', 'stale', 'drift']);

/**
 * @param {{ status: number | null, body: string | null }} answer
 * @returns {{ healthy: boolean, say: string }}
 */
export function judgeStatusAnswer({ status, body }) {
  if (status === null) {
    return {
      healthy: false,
      say: 'The sandbox did not answer the record status route, so the deploy is not healthy. Check that the Worker is up, then run the deploy again.',
    };
  }
  /** @type {unknown} */
  let state;
  try {
    /** @type {unknown} */
    const parsed = JSON.parse(body ?? '');
    state =
      typeof parsed === 'object' && parsed !== null && 'state' in parsed
        ? parsed.state
        : undefined;
  } catch {
    state = undefined;
  }
  if (status === 200 && typeof state === 'string' && READABLE.has(state)) {
    return {
      healthy: true,
      say: `The sandbox can read its payment database (record state: ${state}).`,
    };
  }
  const word =
    typeof state === 'string' && /^[a-z_]{1,20}$/.test(state)
      ? `, state ${state}`
      : '';
  return {
    healthy: false,
    say: `The sandbox Worker cannot read its payment database (status ${String(status)}${word}). Check the D1 binding and that the migrations are applied to the sandbox database, then deploy again.`,
  };
}

/** @param {string} sandboxUrl @param {string} previewName */
export function statusUrlFor(sandboxUrl, previewName) {
  const url = new URL(sandboxUrl);
  url.hostname = url.hostname.replace(/^sandbox-/, `${previewName}-`);
  return `${url.origin}/api/record/status`;
}
