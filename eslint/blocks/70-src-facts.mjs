import {
  envSelectors,
  factRestrictedSyntax,
  rawImgRestrictedSyntax,
} from '../shared.mjs';

export default {
  files: ['src/**/*.{ts,js,mjs,astro}'],
  ignores: ['src/content/**', 'src/lib/content-schema.ts'],
  rules: {
    'no-restricted-syntax': [
      'error',
      ...envSelectors,
      ...factRestrictedSyntax,
      ...rawImgRestrictedSyntax,
    ],
  },
};
