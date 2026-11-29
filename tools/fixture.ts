import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const ids = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b|\b(?:req|msg|toolu|srvtoolu)_[0-9A-Za-z]{18,}/g;

export function madeUpIds(text: string): string {
  return text.replace(ids, (id) => {
    const hash = createHash('sha256').update(id).digest();
    const from = id.indexOf('_') + 1;
    const letters = from === 0 ? '0123456789abcdef' : '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
    return id.slice(0, from) + [...id.slice(from)].map((char, index) => (char === '-' ? char : letters[hash[index % hash.length]! % letters.length])).join('');
  });
}

const keptPlaces = new Set([
  'dir',
  'type',
  'subtype',
  'uuid',
  'parentUuid',
  'logicalParentUuid',
  'leafUuid',
  'sessionId',
  'session_id',
  'forkedFrom.sessionId',
  'forkedFrom.messageUuid',
  'messageId',
  'request_id',
  'requestId',
  'parent_tool_use_id',
  'promptId',
  'agentId',
  'toolUseId',
  'parentAgentId',
  'sourceToolAssistantUUID',
  'interruptedMessageId',
  'timestamp',
  'version',
  'entrypoint',
  'promptSource',
  'turnOrigin',
  'operation',
  'error',
  'apiKeySource',
  'origin.kind',
  'attachment.type',
  'compactMetadata.trigger',
  'quotaLimits.status',
  'quotaLimits.rateLimitType',
  'rate_limit_info.status',
  'rate_limit_info.rateLimitType',
  'usage_report.rate_limits.limits.kind',
  'usage_report.rate_limits.limits.group',
  'usage_report.rate_limits.limits.resets_at',
  'usage_report.rate_limits.limits.severity',
  'usage_report.rate_limits.limits.scope.model.display_name',
  'toolUseResult.type',
  'toolUseResult.agentId',
  'snapshot.messageId',
  'request.subtype',
  'response.subtype',
  'response.request_id',
  'response.response.account.apiKeySource',
  'message.id',
  'message.role',
  'message.model',
  'message.stop_reason',
  'message.content.type',
  'message.content.id',
  'message.content.tool_use_id',
  'message.content.content.type',
  'event.type',
  'event.delta.type',
  'event.message.id',
  'event.message.role',
  'event.message.model',
  'event.content_block.type',
  'event.content_block.id',
]);

const toolNamePlaces = new Set(['message.content.name', 'event.content_block.name']);

const fieldName = /^[\w$-]+$/;

const keptTags = [
  'command-name',
  'command-message',
  'command-args',
  'local-command-stdout',
  'local-command-stderr',
  'local-command-caveat',
  'bash-input',
  'bash-stdout',
  'bash-stderr',
  'cross-session-message',
  'agent-message',
  'task-notification',
  'system-reminder',
  'persisted-output',
];

const keptText = new RegExp(`\\[Request interrupted by user(?: for tool use)?\\]|</?(?:${keptTags.join('|')})\\b`, 'g');

const lorem = 'loremipsumdolorsitametconsecteturadipiscingelitseddoeiusmodtemporincididuntutlaboreetdoloremagnaaliqua';

function filler(word: string, index: number): string {
  let letter = index * 7;
  let digit = index * 3;
  return [...word]
    .map((char) => {
      if (/\p{N}/u.test(char)) return String(digit++ % 10);
      const out = lorem[letter++ % lorem.length] ?? 'x';
      return char !== char.toLowerCase() ? out.toUpperCase() : out;
    })
    .join('');
}

export function scrubLines(text: string): string {
  const words = new Map<string, string>();
  const scrubWords = (value: string): string =>
    value.replace(/[\p{L}\p{N}]+/gu, (word) => {
      let out = words.get(word);
      if (out === undefined) {
        out = filler(word, words.size);
        words.set(word, out);
      }
      return out;
    });
  const scrub = (value: string): string => {
    let out = '';
    let from = 0;
    for (const match of value.matchAll(keptText)) {
      out += scrubWords(value.slice(from, match.index)) + match[0];
      from = match.index + match[0].length;
    }
    return out + scrubWords(value.slice(from));
  };
  const toolName = (name: string): string => {
    if (/^[A-Z][A-Za-z]*$/.test(name)) return name;
    const prefix = /^mcp__/i.exec(name)?.[0] ?? '';
    return prefix + scrub(name.slice(prefix.length));
  };
  const scrubLine = (line: string): string => {
    try {
      return JSON.stringify(walk(JSON.parse(line), ''));
    } catch {
      return scrub(line);
    }
  };
  const walk = (value: unknown, place: string): unknown => {
    if (typeof value === 'string') return keptPlaces.has(place) ? value : toolNamePlaces.has(place) ? toolName(value) : scrub(value);
    if (Array.isArray(value)) return value.map((item) => walk(item, place));
    if (value !== null && typeof value === 'object') {
      const runRecord = place === '' && 'dir' in value;
      return Object.fromEntries(
        Object.entries(value).map(([key, item]) => [
          fieldName.test(key) ? key : scrub(key),
          walk(item, runRecord && key === 'line' ? '' : place === '' ? key : `${place}.${key}`),
        ]),
      );
    }
    return value;
  };
  return text
    .split('\n')
    .map((line) => (line.trim() === '' ? line : scrubLine(line)))
    .join('\n');
}

if (import.meta.main) {
  const [source, destination] = process.argv.slice(2);
  if (source === undefined || destination === undefined) {
    process.stderr.write('Usage: npm run fixture -- <transcript.jsonl> <path in test/fixtures>\n');
    process.exit(1);
  }
  const fixtures = path.join(import.meta.dirname, '..', 'test', 'fixtures');
  const target = path.resolve(fixtures, destination);
  const inFixtures = path.relative(fixtures, target);
  if (inFixtures === '' || inFixtures === '..' || inFixtures.startsWith(`..${path.sep}`) || path.isAbsolute(inFixtures)) {
    process.stderr.write('The fixture must go into a file in test/fixtures.\n');
    process.exit(1);
  }
  const real = (file: string): string => {
    const resolved = fs.existsSync(file) ? fs.realpathSync.native(file) : path.resolve(file);
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  };
  if (real(target) === real(source)) {
    process.stderr.write('The fixture must not replace its source file.\n');
    process.exit(1);
  }
  const text = fs.readFileSync(source, 'utf8');
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, madeUpIds(scrubLines(text)));
  process.stdout.write(`Wrote ${target}\n`);
}
