const fault = {
  kind: 'command',
  name: 'email: notice addressed to the buyer',
  file: 'src/email/kinds.ts',
  edit: {
    from: "    recipients: ({ organisers }) =>\n      organisers.length === 0 ? 'no-recipients' : organisers,",
    to: "    recipients: ({ payment }) =>\n      payment.buyerEmail === null ? 'no-recipients' : [payment.buyerEmail],",
  },
  command: 'test:unit -- tests/unit/email-drain.test.ts',
};

export default fault;
