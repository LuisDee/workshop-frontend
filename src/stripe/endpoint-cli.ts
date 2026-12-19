import {
  pinAccount,
  prepare,
  scrubbed,
  type Outcome,
  type RunOptions,
} from './cli';
import {
  desiredEndpoint,
  driftOfEndpoint,
  planEndpoint,
  refusal,
  renderEndpoint,
  syncEndpoint,
  workerSecretCommand,
  type EndpointGateway,
  type SecretStore,
} from './webhook-endpoint';

export interface EndpointRunOptions extends Pick<
  RunOptions,
  'argv' | 'env' | 'siteFile' | 'createGateway' | 'out'
> {
  readonly createEndpointGateway: (secretKey: string) => EndpointGateway;
  readonly store: SecretStore;
}

/** `stripe:endpoint`: the webhook endpoint and its signing secret, apart from the links. */
export function runEndpoint(options: EndpointRunOptions): Promise<Outcome> {
  return scrubbed(options, runUnscrubbed);
}

async function runUnscrubbed(options: EndpointRunOptions): Promise<Outcome> {
  const { out, store } = options;
  const prepared = prepare(options);
  const { flags, environment } = prepared;
  const { account } = await pinAccount(options, prepared);
  const gateway = options.createEndpointGateway(prepared.key);
  const writesBefore = gateway.writeCalls;
  const wanted = desiredEndpoint(prepared.siteUrl);
  const mode = flags.check ? 'check' : flags.apply ? 'apply' : 'dry run';
  out(`stripe:endpoint ${mode}  env=${environment}  account=${account.id}`);

  const state = await store.read();
  const observed = refusal(state) ? [] : await gateway.listEndpoints();
  const action = planEndpoint(wanted, observed, state, flags.recreate);
  out(`\n${renderEndpoint(action, wanted)}`);
  const blocksCheck = refusal(state) !== undefined;
  if (
    action.kind === 'error' ||
    ((action.kind === 'refuse' || action.kind === 'unmanaged') &&
      (blocksCheck || !flags.check))
  ) {
    throw new Error(action.message);
  }

  if (flags.check) {
    const lines = driftOfEndpoint(wanted, observed, state);
    for (const line of lines) out(`  ${line}`);
    out(lines.length === 0 ? '\nin sync' : `\ndrift: ${String(lines.length)}`);
    return { writeCalls: 0, drifted: lines.length };
  }
  if (flags.apply) {
    const result = await syncEndpoint(gateway, store, wanted, flags.recreate);
    if (result.secretSaved) {
      out(`  signing secret stored in pass at ${store.entry}`);
      out('  put it on the Worker with this command, which prints nothing:');
      out(`    ${workerSecretCommand(store.entry, flags.live)}`);
    }
  }
  const writeCalls = gateway.writeCalls - writesBefore;
  out(`\nwrite calls: ${String(writeCalls)}`);
  return { writeCalls, drifted: 0 };
}
