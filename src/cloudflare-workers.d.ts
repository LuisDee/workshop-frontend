declare module 'cloudflare:workers' {
  export const env: import('./email/runtime').EmailEnv &
    import('./admin/access-config').RawAccessEnv & {
      readonly ASSETS: { fetch(request: Request): Promise<Response> };
    };
}
