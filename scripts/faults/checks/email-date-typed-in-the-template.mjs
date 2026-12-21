const fault = {
  kind: 'command',
  name: 'email: date typed in the template',
  file: 'src/email/confirmation-template.ts',
  edit: {
    from: '`Date: ${f.date.weekday}, ${f.date.month} ${String(f.date.day)}${f.date.suffix}, ${f.date.year}`',
    to: "'Date: Saturday, January 23rd, 2027'",
  },
  command: 'test:unit -- tests/unit/email-render.test.ts',
};

export default fault;
