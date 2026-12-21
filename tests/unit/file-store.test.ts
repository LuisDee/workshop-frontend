import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createFileStore, signingSecretOf } from '../../src/stripe/file-store';
import { entryText } from '../../src/stripe/pass-store';

let dir: string;
let file: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'file-store-'));
  file = path.join(dir, 'endpoint');
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const record = { endpointId: 'we_123', secret: 'whsec_example' };

describe('the file store the go-live job keeps the signing secret in', () => {
  it('reads as missing before anything is saved', async () => {
    expect(await createFileStore(file).read()).toEqual({
      kind: 'entry-missing',
    });
  });

  it('reads back the endpoint a saved record belongs to', async () => {
    const store = createFileStore(file);
    await store.save(record);
    expect(await store.read()).toEqual({
      kind: 'entry-for',
      endpointId: 'we_123',
    });
  });

  it('keeps the file private to its owner', async () => {
    await createFileStore(file).save(record);
    expect(statSync(file).mode & 0o777).toBe(0o600);
  });

  it('narrows a file that was open to others before the save', async () => {
    writeFileSync(file, 'old', { mode: 0o644 });
    await createFileStore(file).save(record);
    expect(statSync(file).mode & 0o777).toBe(0o600);
  });

  it('reads as locked when the file holds something else', async () => {
    writeFileSync(file, 'not a record\n');
    expect(await createFileStore(file).read()).toEqual({ kind: 'locked' });
  });

  it('names its file as the entry', () => {
    expect(createFileStore(file).entry).toBe(file);
  });
});

describe('the secret line of a stored record', () => {
  it('is the first line of a record', () => {
    expect(signingSecretOf(entryText(record))).toBe('whsec_example');
  });

  it('is nothing when the first line is not a signing secret', () => {
    expect(
      signingSecretOf(entryText({ endpointId: 'we_123', secret: 'other' })),
    ).toBeUndefined();
  });

  it('is nothing when the text is not a record', () => {
    expect(signingSecretOf('whsec_example\n')).toBeUndefined();
    expect(signingSecretOf('')).toBeUndefined();
  });
});
