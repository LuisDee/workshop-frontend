import path from 'node:path';
import type { ImageFunction } from 'astro/content/config';
import { z } from 'astro/zod';
import { describe, expect, test } from 'vitest';
import { imageRef } from '../../src/lib/content-schema';

function stubImage(): ImageFunction {
  return (() =>
    z.string().transform((file) => {
      const meta = {
        src: `/_astro/${path.basename(file)}`,
        width: 320,
        height: 200,
        format: 'jpg',
      };
      Object.defineProperty(meta, 'fsPath', { value: file, enumerable: false });
      return meta;
    })) as unknown as ImageFunction;
}

const schema = imageRef(stubImage());
const src = '/site/src/content/images/placeholder-studio.jpg';

function failure(input: unknown) {
  const result = schema.safeParse(input);
  if (result.success) throw new Error('expected a failure');
  const [issue] = result.error.issues;
  if (!issue) throw new Error('no issue');
  return issue;
}

describe('content image', () => {
  test('a described image keeps its alt, trimmed', () => {
    const result = schema.parse({ src, alt: '  Two dancers mid turn ' });
    expect(result.alt).toBe('Two dancers mid turn');
    expect(result.src.width).toBe(320);
  });

  test('a decorative image gets an empty alt so consumers never branch', () => {
    expect(schema.parse({ src, decorative: true }).alt).toBe('');
  });

  test.each([
    ['missing', { src }],
    ['empty', { src, alt: '' }],
    ['whitespace', { src, alt: '   ' }],
  ])('%s alt names the field and the way out', (_, input) => {
    const issue = failure(input);
    expect(issue.path).toEqual(['alt']);
    expect(issue.message).toBe(
      'alt: write a description, or set decorative: true',
    );
  });

  test.each([
    'placeholder-studio.jpg',
    'Placeholder-Studio',
    ' PLACEHOLDER-STUDIO.JPG ',
  ])('alt equal to the file name (%s) fails', (alt) => {
    const issue = failure({ src, alt });
    expect(issue.path).toEqual(['alt']);
    expect(issue.message).toContain('not its file name');
  });

  test('decorative with alt fails', () => {
    const issue = failure({ src, alt: 'Dancers', decorative: true });
    expect(issue.path).toEqual(['alt']);
    expect(issue.message).toBe('alt: remove it when decorative: true');
  });

  test('decorative false is rejected', () => {
    expect(failure({ src, decorative: false }).path).toEqual(['decorative']);
  });
});

describe('content image before the loader resolves the file', () => {
  const raw = imageRef((() => z.string()) as unknown as ImageFunction);

  test('alt equal to the file name fails on the raw path too', () => {
    const result = raw.safeParse({
      src: '__ASTRO_IMAGE_./placeholder-studio.jpg',
      alt: 'placeholder-studio',
    });
    expect(result.error?.issues[0]?.path).toEqual(['alt']);
  });
});
