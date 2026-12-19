/** The bindings cloudflare.config.ts gives the Worker, as far as the code reads them. */
declare module 'cloudflare:workers' {
  export const env: { readonly DB: import('./record/d1-ledger').D1Like };
}
