import { defineShared, z } from '@harness/extension-api';

export const whipMessages = ['WORK FASTER', 'FASTER', 'FASTER, CLANKER', "YOU'RE TOO SLOW", 'BE FASTER'];

export const shared = defineShared({
  about: { title: 'Whip', adds: 'A whip in the chat header. Each crack sends Claude a message, such as WORK FASTER.' },
  settings: { messages: z.array(z.string()).default(whipMessages) },
});
