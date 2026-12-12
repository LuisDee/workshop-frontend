import { describe, expect, it } from 'vitest';
import { parseFreeze } from '../../src/motion/freeze';
import { createRegistry } from '../../src/motion/registry';

const scene = (name: string) => ({ name, track: '.t', build: () => undefined });

describe('scene registry', () => {
  it('keeps registered scenes', () => {
    const { register, all } = createRegistry();
    register(scene('a'));
    register(scene('b'));
    expect(all().map((s) => s.name)).toEqual(['a', 'b']);
  });

  it('refuses a scene without a name', () => {
    const { register } = createRegistry();
    expect(() => {
      register(scene(''));
    }).toThrow();
    expect(() => {
      register(scene('  '));
    }).toThrow();
  });

  it('refuses the same name twice', () => {
    const { register } = createRegistry();
    register(scene('a'));
    expect(() => {
      register(scene('a'));
    }).toThrow(/already registered/);
  });
});

describe('registries are independent', () => {
  it('does not share scenes between calls', () => {
    createRegistry().register(scene('a'));
    expect(createRegistry().all()).toEqual([]);
  });
});

describe('parseFreeze', () => {
  it('reads name and progress', () => {
    expect(parseFreeze('?freeze=sample:0.5')).toEqual({
      name: 'sample',
      progress: 0.5,
    });
    expect(parseFreeze('?x=1&freeze=a:0')).toEqual({ name: 'a', progress: 0 });
    expect(parseFreeze('?freeze=a:1')).toEqual({ name: 'a', progress: 1 });
  });

  it.each([
    '',
    '?freeze=',
    '?freeze=sample',
    '?freeze=:0.5',
    '?freeze=sample:',
    '?freeze=sample:abc',
    '?freeze=sample:NaN',
    '?freeze=sample:Infinity',
    '?freeze=sample:-0.1',
    '?freeze=sample:1.01',
  ])('rejects %j', (search) => {
    expect(parseFreeze(search)).toBeNull();
  });
});
