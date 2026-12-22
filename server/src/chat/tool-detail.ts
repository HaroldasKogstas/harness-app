import fs from 'node:fs/promises';
import path from 'node:path';
import type { ContentBlock, SessionModel, TranscriptLine } from '@harness/extension-api';
import type { ToolDetail, ToolResultPart } from '@harness/protocol/chat';
import { isDrivePath } from '@harness/protocol/executables';
import { sentFiles } from '@harness/protocol/tools';
import { mimeOf } from '../attachments.ts';

type Found = { use: ContentBlock; result: ContentBlock | null; resultLine: TranscriptLine | null };

const blocksOf = (line: TranscriptLine): readonly ContentBlock[] => (Array.isArray(line.content) ? line.content : []);

const record = (value: unknown): Record<string, unknown> => (value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

const filesOf = (use: ContentBlock): string[] => (use.name === 'SendUserFile' ? sentFiles(record(use.input)) : []);

type Calls = { uses: Map<string, ContentBlock>; results: Map<string, { block: ContentBlock; line: TranscriptLine }> };

const callsOfModel = new WeakMap<SessionModel, Calls>();

function callsOf(model: SessionModel): Calls {
  const known = callsOfModel.get(model);
  if (known !== undefined) return known;
  const calls: Calls = { uses: new Map(), results: new Map() };
  for (const lines of [model.lines, ...model.subagents.map((subagent) => subagent.lines)]) {
    for (const line of lines) {
      for (const block of blocksOf(line)) {
        if (block.type === 'tool_use' && typeof block.id === 'string') calls.uses.set(block.id, block);
        if (block.type === 'tool_result' && typeof block.tool_use_id === 'string') calls.results.set(block.tool_use_id, { block, line });
      }
    }
  }
  callsOfModel.set(model, calls);
  return calls;
}

export const toolResultOf = (model: SessionModel, toolUseId: string): ContentBlock | undefined => callsOf(model).results.get(toolUseId)?.block;

function find(model: SessionModel, toolUseId: string): Found | null {
  const { uses, results } = callsOf(model);
  const use = uses.get(toolUseId);
  const result = results.get(toolUseId);
  return use === undefined ? null : { use, result: result?.block ?? null, resultLine: result?.line ?? null };
}

function resultBlocks(result: ContentBlock): readonly Record<string, unknown>[] {
  const content = result.content;
  return typeof content === 'string' ? [{ type: 'text', text: content }] : Array.isArray(content) ? content.map(record) : [];
}

const imageTypes = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);

const imageType = (mime: unknown): string => (typeof mime !== 'string' ? 'image/png' : imageTypes.has(mime) ? mime : 'application/octet-stream');

type Image = { mime: string; data: string };

const imagesIn = (blocks: readonly Record<string, unknown>[]): Image[] =>
  blocks.flatMap((block) => {
    const source = record(block.source);
    return block.type === 'image' && source.type === 'base64' && typeof source.data === 'string' ? [{ mime: imageType(source.media_type), data: source.data }] : [];
  });

const images = (result: ContentBlock | null): Image[] => (result === null ? [] : imagesIn(resultBlocks(result)));

export const promptImages = (line: TranscriptLine): Image[] => imagesIn(blocksOf(line));

const media = (image: Image | undefined): { mime: string; body: Buffer } | null => (image === undefined ? null : { mime: image.mime, body: Buffer.from(image.data, 'base64') });

const query = (route: string, sessionId: string, toolUseId: string, index: number): string => `/${route}?session=${encodeURIComponent(sessionId)}&tool=${encodeURIComponent(toolUseId)}&index=${index}`;

export async function toolDetail(model: SessionModel, sessionId: string, toolUseId: string): Promise<ToolDetail | null> {
  const found = find(model, toolUseId);
  if (found === null) return null;
  const input = record(found.use.input);
  let image = 0;
  const result =
    found.result === null
      ? null
      : resultBlocks(found.result).flatMap((block): ToolResultPart[] => {
          if (block.type === 'text' && typeof block.text === 'string') return [{ kind: 'text', text: block.text }];
          const source = record(block.source);
          if (block.type === 'image' && source.type === 'base64') return [{ kind: 'image', mime: imageType(source.media_type), src: query('tool-media', sessionId, toolUseId, image++) }];
          return [];
        });
  const files = await Promise.all(
    filesOf(found.use).map(async (file, index) => ({
      path: file,
      name: path.win32.basename(file),
      size: isDrivePath(file) ? await fs.stat(file).then((stat) => stat.size, () => null) : null,
      mime: mimeOf(file),
      src: query('tool-file', sessionId, toolUseId, index),
    })),
  );
  return { input, result, error: found.result?.is_error === true, meta: found.resultLine?.toolUseResult === undefined ? null : { ...found.resultLine.toolUseResult }, files };
}

export function toolMedia(model: SessionModel, toolUseId: string, index: number): { mime: string; body: Buffer } | null {
  const found = find(model, toolUseId);
  return media(found === null ? undefined : images(found.result)[index]);
}

export function promptMedia(model: SessionModel, uuid: string, index: number): { mime: string; body: Buffer } | null {
  const line = model.lines.find((item) => item.uuid === uuid && (item.kind === 'prompt' || item.kind === 'queued-prompt'));
  return media(line === undefined ? undefined : promptImages(line)[index]);
}

export function toolFile(model: SessionModel, toolUseId: string, index: number): string | null {
  const found = find(model, toolUseId);
  const file = found === null ? undefined : filesOf(found.use)[index];
  return file !== undefined && isDrivePath(file) ? file : null;
}
