import { parseReport } from './report';

export const BODY_LIMIT_BYTES = 2048;

export interface ClientErrorDeps {
  readonly log: (line: Record<string, unknown>) => void;
}

const refuse = (status: number, extra: Record<string, string> = {}): Response =>
  new Response(null, {
    status,
    headers: { 'cache-control': 'no-store', ...extra },
  });

async function readCapped(request: Request): Promise<string | undefined> {
  const reader = request.body?.getReader();
  if (reader === undefined) return '';
  const decoder = new TextDecoder();
  let text = '';
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > BODY_LIMIT_BYTES) {
      await reader.cancel();
      return undefined;
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

export function createClientErrorHandler(deps: ClientErrorDeps) {
  return async (request: Request): Promise<Response> => {
    if (request.method !== 'POST') return refuse(405, { allow: 'POST' });
    const text = await readCapped(request);
    if (text === undefined) return refuse(413);
    const why = JSON.stringify({
      d: '2.26',
      len: text.length,
      cl: request.headers.get('content-length'),
      te: request.headers.get('transfer-encoding'),
      ct: request.headers.get('content-type'),
      head: text.slice(0, 160),
    });
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      deps.log({ event: 'diag-400-json', why });
      return refuse(400);
    }
    const report = parseReport(body);
    if (report === undefined) {
      deps.log({ event: 'diag-400-parse', why });
      return refuse(400);
    }
    deps.log({
      event: 'client-error',
      kind: report.kind,
      message: report.message,
      path: report.path,
    });
    return refuse(204);
  };
}
