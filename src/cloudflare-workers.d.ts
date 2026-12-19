declare module 'cloudflare:workers' {
  export const env: { readonly DB: import('./record/d1-ledger').D1Like };
}
