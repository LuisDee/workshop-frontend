import { createCatcherSender } from './catcher';
import type { EmailConfig } from './config';
import type { EmailSender } from './ports';
import { createResendSender } from './resend';

export function senderFor(config: EmailConfig): EmailSender | undefined {
  switch (config.mode) {
    case 'off':
      return undefined;
    case 'resend':
      return createResendSender(config);
    case 'catcher':
      return createCatcherSender(config);
  }
}
