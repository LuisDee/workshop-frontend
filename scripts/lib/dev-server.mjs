/**
 * What `astro dev --background --json` printed, as the address and pid of the
 * server. `existing` is true when astro found a server it had not just started.
 * @param {string} output
 * @returns {{ existing: boolean, url: string, pid: number } | undefined}
 */
export function readStartReport(output) {
  for (const line of output.split('\n')) {
    /** @type {unknown} */
    let parsed;
    try {
      parsed = JSON.parse(line);
    } catch {
      continue;
    }
    const message =
      typeof parsed === 'object' && parsed !== null && 'message' in parsed
        ? parsed.message
        : undefined;
    if (typeof message !== 'string') continue;
    const match =
      /^Dev server (already running|running) at (\S+) \(pid (\d+)\)/.exec(
        message,
      );
    if (match?.[2] === undefined || match[3] === undefined) continue;
    return {
      existing: match[1] === 'already running',
      url: match[2],
      pid: Number(match[3]),
    };
  }
  return undefined;
}

/**
 * Whether the answer of /api/record/status is the status handler's own: a full
 * status with 200, or its fixed `{"state":"unreadable"}` with 500 when the
 * database cannot be read, which is all a dev server without migrations can say.
 * Both carry the handler's JSON and no-store headers, so an HTML error page or
 * another process's answer does not pass.
 * @param {{ status: number | null, body: string | null, contentType: string | null, cacheControl: string | null }} answer
 * @param {(text: string) => { state: string } | undefined} parse
 * @returns {{ healthy: boolean, say: string }}
 */
export function judgeStatusRoute(
  { status, body, contentType, cacheControl },
  parse,
) {
  if (status === null || body === null) {
    return { healthy: false, say: 'answered nothing' };
  }
  const fromHandler =
    contentType?.startsWith('application/json') === true &&
    cacheControl === 'no-store';
  if (!fromHandler) {
    return {
      healthy: false,
      say: `answered ${String(status)} without the status handler's JSON and no-store headers`,
    };
  }
  if (status === 200) {
    const parsed = parse(body);
    return parsed === undefined
      ? { healthy: false, say: 'answered 200 with a body that is not a status' }
      : {
          healthy: true,
          say: `Worker loaded and answered its own route (record state ${parsed.state})`,
        };
  }
  if (status === 500 && body === '{"state":"unreadable"}') {
    return {
      healthy: true,
      say: 'Worker loaded and answered its own route (it cannot read its database here)',
    };
  }
  return {
    healthy: false,
    say: `answered ${String(status)}, which the status handler never sends`,
  };
}
