export const contentFiles = import.meta.glob('../content/workshops/*.json', {
  eager: true,
  import: 'default',
});
