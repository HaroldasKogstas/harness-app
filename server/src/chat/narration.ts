import type { ContentBlock } from '@harness/extension-api';

const narrationKind = 'narration';

function varint(bytes: Uint8Array, at: number): { value: number; next: number } | undefined {
  let value = 0;
  let scale = 1;
  for (let index = at; index < bytes.length && index < at + 8; index++) {
    const byte = bytes[index] ?? 0;
    value += (byte & 127) * scale;
    scale *= 128;
    if (byte < 128) return { value, next: index + 1 };
  }
  return undefined;
}

function field(bytes: Uint8Array, wanted: number): Uint8Array | undefined {
  let found: Uint8Array | undefined;
  let at = 0;
  while (at < bytes.length) {
    const tag = varint(bytes, at);
    if (tag === undefined) return undefined;
    at = tag.next;
    const wire = tag.value % 8;
    if (wire === 0) {
      const value = varint(bytes, at);
      if (value === undefined) return undefined;
      at = value.next;
    } else if (wire === 1 || wire === 5) {
      at += wire === 1 ? 8 : 4;
      if (at > bytes.length) return undefined;
    } else if (wire === 2) {
      const size = varint(bytes, at);
      if (size === undefined || size.value > bytes.length - size.next) return undefined;
      at = size.next + size.value;
      if (Math.floor(tag.value / 8) === wanted) found = bytes.subarray(size.next, at);
    } else return undefined;
  }
  return found;
}

function blockKindOf(signature: string): string | undefined {
  const outer = field(Buffer.from(signature, 'base64'), 2);
  const inner = outer === undefined ? undefined : field(outer, 1);
  const kind = inner === undefined ? undefined : field(inner, 8);
  return kind === undefined ? undefined : Buffer.from(kind).toString('utf8');
}

export const isNarration = (block: ContentBlock): boolean =>
  block.type === 'thinking' && typeof block.thinking === 'string' && block.thinking.trim() !== '' && typeof block.signature === 'string' && blockKindOf(block.signature) === narrationKind;
