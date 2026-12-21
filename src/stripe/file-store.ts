import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { endpointOf, entryText } from './pass-store';
import type { SecretStore, StoredSecret, StoreState } from './webhook-endpoint';

/**
 * The signing secret in one private file, for the gated go-live job. A live
 * key never reaches a laptop, so that job cannot use `pass`: it keeps the same
 * two-line record in a file only its own run can read, hands the secret to the
 * deploy, and deletes the file.
 */
export function createFileStore(file: string): SecretStore {
  return {
    entry: file,
    read(): Promise<StoreState> {
      if (!existsSync(file)) return Promise.resolve({ kind: 'entry-missing' });
      const endpointId = endpointOf(readFileSync(file, 'utf8'));
      return Promise.resolve(
        endpointId === undefined
          ? { kind: 'locked' }
          : { kind: 'entry-for', endpointId },
      );
    },
    save(record: StoredSecret): Promise<void> {
      const text = entryText(record);
      writeFileSync(file, text, { mode: 0o600 });
      chmodSync(file, 0o600);
      if (readFileSync(file, 'utf8') !== text) {
        return Promise.reject(
          new Error(`${file} did not read back as it was written`),
        );
      }
      return Promise.resolve();
    },
  };
}

/** The secret line of a stored record, or undefined when the text is not a record with a signing secret. */
export function signingSecretOf(text: string): string | undefined {
  if (endpointOf(text) === undefined) return undefined;
  const secret = text.split('\n')[0] ?? '';
  return secret.startsWith('whsec_') ? secret : undefined;
}
