import http from 'node:http';
import https from 'node:https';
import { syncBuiltinESMExports } from 'node:module';

const port = Number(new URL(import.meta.url).searchParams.get('port'));
const original = https.request.bind(https);

Object.assign(https, {
  request: (options: https.RequestOptions, callback?: () => void) => {
    if ((options.host ?? options.hostname) !== 'api.stripe.com') {
      return original(options, callback);
    }
    return http.request(
      {
        ...options,
        agent: undefined,
        hostname: '127.0.0.1',
        host: '127.0.0.1',
        port,
      },
      callback,
    );
  },
});
syncBuiltinESMExports();
