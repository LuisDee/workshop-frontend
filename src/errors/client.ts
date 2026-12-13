import { MESSAGE_LIMIT, type ReportKind } from './report';

const ENDPOINT = '/api/client-error';
const MAX_REPORTS_PER_PAGE = 3;

let sent = 0;

function send(body: string): void {
  if (
    typeof navigator.sendBeacon === 'function' &&
    navigator.sendBeacon(
      ENDPOINT,
      new Blob([body], { type: 'application/json' }),
    )
  ) {
    return;
  }
  void fetch(ENDPOINT, {
    method: 'POST',
    body,
    headers: { 'content-type': 'application/json' },
    keepalive: true,
  }).catch(() => undefined);
}

/** Fire and forget. Never throws, never waits, sends at most three reports per page load. */
export function reportError(kind: ReportKind, message: string): void {
  try {
    if (sent >= MAX_REPORTS_PER_PAGE) return;
    sent += 1;
    const text = (message.split('?')[0] ?? '').slice(0, MESSAGE_LIMIT);
    send(JSON.stringify({ kind, message: text, path: location.pathname }));
  } catch {
    // The reporter must never break the page.
  }
}

const reasonText = (reason: unknown): string =>
  reason instanceof Error ? reason.message : String(reason);

function onError(event: Event): void {
  const { target } = event;
  if (
    target instanceof HTMLVideoElement ||
    target instanceof HTMLSourceElement
  ) {
    const current = target instanceof HTMLVideoElement ? target.currentSrc : '';
    const src = current || target.src;
    reportError(
      'video',
      `video failed to load ${new URL(src, location.href).pathname}`,
    );
    return;
  }
  if (event instanceof ErrorEvent) {
    reportError('script', event.message || reasonText(event.error));
  }
}

export function installErrorReporting(): void {
  window.addEventListener('error', onError, true);
  window.addEventListener('unhandledrejection', (event) => {
    reportError('script', reasonText(event.reason));
  });
}
