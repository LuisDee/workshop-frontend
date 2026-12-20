/**
 * @param {{ status: number | null, body: string | null }} answer
 * @param {(text: string) => { state: string } | undefined} parse
 * @returns {{ healthy: boolean, say: string }}
 */
export function judgeStatusAnswer({ status, body }, parse) {
  if (status === null) {
    return {
      healthy: false,
      say: 'The sandbox did not answer the record status route, so the deploy is not healthy. Check that the Worker is up, then run the deploy again.',
    };
  }
  const parsed = status === 200 ? parse(body ?? '') : undefined;
  if (parsed !== undefined) {
    return {
      healthy: true,
      say: `The sandbox can read its payment database (record state: ${parsed.state}).`,
    };
  }
  return {
    healthy: false,
    say: `The sandbox Worker cannot read its payment database (status ${String(status)}). Check the D1 binding and that the migrations are applied to the sandbox database, then deploy again.`,
  };
}

/**
 * The address cf prints for the deployed preview, as the status route address.
 * @param {string} stdout
 * @returns {string | null}
 */
export function previewUrlFrom(stdout) {
  const match = /"preview_urls"\s*:\s*\[\s*"([^"]+)"/.exec(stdout);
  const first = match?.[1];
  if (first === undefined) return null;
  try {
    const url = new URL(
      /^[a-z][a-z0-9+.-]*:\/\//i.test(first) ? first : `https://${first}`,
    );
    return `${url.origin}/api/record/status`;
  } catch {
    return null;
  }
}
