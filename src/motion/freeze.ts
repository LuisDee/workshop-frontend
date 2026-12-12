export interface Freeze {
  name: string;
  progress: number;
}

export function parseFreeze(search: string): Freeze | null {
  const raw = new URLSearchParams(search).get('freeze');
  if (raw === null) return null;
  const cut = raw.lastIndexOf(':');
  if (cut < 1) return null;
  const name = raw.slice(0, cut);
  const text = raw.slice(cut + 1).trim();
  if (text === '') return null;
  const progress = Number(text);
  if (!Number.isFinite(progress) || progress < 0 || progress > 1) return null;
  return { name, progress };
}
