import { handle } from '@astrojs/cloudflare/handler';
import {
  runScheduled,
  type ScheduledController,
  type WorkerEnv,
} from './scheduled';

export default {
  fetch: handle,
  scheduled: (controller: ScheduledController, env: WorkerEnv): Promise<void> =>
    runScheduled(controller, env),
};
