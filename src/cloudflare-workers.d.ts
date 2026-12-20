declare module 'cloudflare:workers' {
  export const env: import('./email/runtime').EmailEnv;
}
