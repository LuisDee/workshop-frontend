import { describe, expect, it } from 'vitest';
import {
  SANDBOX_HAS_NO_CLOCK,
  deployFailedAfterSync,
} from '../../scripts/lib/preview-deploy-notes.mjs';

describe('what preview:deploy tells the owner when the deploy fails', () => {
  it('says the account is ahead of the Worker when the sync wrote', () => {
    const text = deployFailedAfterSync(
      '~ product x\n\nwrite calls: 1\n',
      'npm run preview:deploy -- --preview-name foo',
    );
    expect(text).toContain('ahead of the Worker');
    expect(text).toContain('npm run preview:deploy');
    expect(text).toContain('already live on the sandbox is unchanged');
    expect(text).toContain('--preview-name foo');
  });

  it('does not claim a gap when the sync wrote nothing', () => {
    const text = deployFailedAfterSync(
      'nothing to do\n\nwrite calls: 0\n',
      'npm run preview:deploy -- --preview-name foo',
    );
    expect(text).not.toContain('ahead of the Worker');
    expect(text).toContain('already in sync');
    expect(text).toContain('npm run preview:deploy');
  });

  it('names who closes the early link on a sandbox with no cron', () => {
    expect(SANDBOX_HAS_NO_CLOCK).toContain('runs no cron');
    expect(SANDBOX_HAS_NO_CLOCK).toContain('npm run preview:deploy');
  });
});
