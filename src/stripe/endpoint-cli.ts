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
  unmanagedMessage,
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
  /** What to print once the signing secret is saved. The default is the laptop's `pass` note. */
  readonly savedNote?: (entry: string, live: boolean) => readonly string[];
}

const passNote = (entry: string, live: boolean): readonly string[] => [
  `  signing secret stored in pass at ${entry}`,
  '  put it on the Worker with this command, which prints nothing:',
  `    ${workerSecretCommand(entry, live)}`,
];

/** `stripe:endpoint`: the webhook endpoint and its signing secret, apart from the links. */
export function runEndpoint(options: EndpointRunOptions): Promise<Outcome> {
  return scrubbed(options, runUnscrubbed);
}

async function runUnscrubbed(options: EndpointRunOptions): Promise<Outcome> {
  const { out, store } = options;
  const prepared = prepare(options, { liveApplyNeedsDigest: false });
  const { flags, environment } = prepared;
  const { account } = await pinAccount(options, prepared);
  const gateway = options.createEndpointGateway(prepared.key);
  const writesBefore = gateway.writeCalls;
  const wanted = desiredEndpoint(prepared.siteUrl);
  const mode = flags.check ? 'check' : flags.apply ? 'apply' : 'dry run';
  out(`stripe:endpoint ${mode}  env=${environment}  account=${account.id}`);

  const state = await store.read();
  const observed = refusal(state) ? [] : await gateway.listEndpoints();
  const { repair, reports } = planEndpoint(
    wanted,
    observed,
    state,
    flags.recreate,
  );
  if (repair.kind !== 'none' || reports.length === 0) {
    out(`\n${renderEndpoint(repair, wanted)}`);
  }
  const unmanaged =
    reports.length === 0 ? undefined : unmanagedMessage(wanted, reports);
  if (unmanaged !== undefined) out(`\n! webhook endpoint  ${unmanaged}`);
  const blocksCheck = refusal(state) !== undefined;
  if (
    repair.kind === 'error' ||
    (repair.kind === 'refuse' && (blocksCheck || !flags.check))
  ) {
    throw new Error(repair.message);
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
      const note = options.savedNote ?? passNote;
      for (const line of note(store.entry, flags.live)) out(line);
    }
  }
  const writeCalls = gateway.writeCalls - writesBefore;
  out(`\nwrite calls: ${String(writeCalls)}`);
  if (unmanaged !== undefined) throw new Error(unmanaged);
  return { writeCalls, drifted: 0 };
}
