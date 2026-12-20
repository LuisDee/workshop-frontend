import { describe, expect, it } from 'vitest';
import { describeFailure } from '../../src/record/failure-reason';

describe('describing a failure for the log', () => {
  it('keeps the error name and message', () => {
    expect(describeFailure(new RangeError('out of range'))).toEqual({
      name: 'RangeError',
      message: 'out of range',
    });
  });

  it('names a thrown non-error and carries no text from it', () => {
    expect(describeFailure('ana@example.test')).toEqual({
      name: 'NonError',
      message: '',
    });
  });

  it('redacts keys, emails and long digit or hex runs', () => {
    const { message } = describeFailure(
      new Error(
        'bad rk_test_AbC123 for bo@example.test card 4242424242424242 id 70ef8875812841b0',
      ),
    );
    expect(message).not.toMatch(/rk_test|bo@|4242|70ef8875/);
    expect(message).toContain('[redacted]');
  });

  it('redacts a webhook secret and the tail of a key whole', () => {
    const webhook = ['whsec', 'Zk9QpLmN3xYtRv7WbC2s'].join('_');
    const key = ['rk', 'live', 'Q7xLmN3pRv9WbC2sTy8Uh'].join('_');
    const { message } = describeFailure(new Error(`bad ${webhook} and ${key}`));
    expect(message).not.toMatch(/whsec_|rk_live|Zk9Q|Uh8|\.\.\./);
    expect(message).toContain('[redacted]');
  });

  it('caps the message at 120 characters on one line', () => {
    const { message } = describeFailure(new Error(`a\nb ${'x'.repeat(500)}`));
    expect(message.length).toBeLessThanOrEqual(120);
    expect(message).not.toContain('\n');
  });
});
