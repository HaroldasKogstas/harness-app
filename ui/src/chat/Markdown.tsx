import { isValidElement, memo, useContext, useMemo, type ComponentProps, type ReactNode } from 'react';
import type { ChatLinkTarget } from '@harness/protocol/chat';
import { bareRefsOf, keepSlashes } from '@harness/protocol/file-refs';
import { isNetworkPath } from '@harness/protocol/network-paths';
import ReactMarkdown, { type Components } from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import rehypeSanitize from 'rehype-sanitize';
import remarkGfm from 'remark-gfm';
import { usePhone } from '../compact/mode.ts';
import { Icon } from '../icons.tsx';
import { useKeyPart } from '../keys.tsx';
import { opensHere } from '../remote/access.ts';
import { ChatContext, useSessionLink } from './context.ts';
import { useOpenPicture } from './PictureGroup.tsx';
import { imageFile } from './rowMenu.ts';
import { Snippet } from './Snippet.tsx';
import { previewUrl } from './PathPreview.tsx';
import { chatFileUrl } from './TurnFiles.tsx';

type HastText = { type: 'text' | 'raw'; value: string };
type HastElement = { type: 'element'; tagName: string; properties: Record<string, unknown>; children: HastNode[] };
type HastNode = HastText | HastElement | { type: 'root' | 'comment' | 'doctype'; children?: HastNode[] };

const issueReference = /(^|[\s(])([A-Za-z0-9][A-Za-z0-9-]*\/[\w.-]+)#(\d+)\b/g;
const noLinks = new Set(['a', 'code', 'pre']);

function issueLinksOf(value: string): HastNode[] {
  const nodes: HastNode[] = [];
  let at = 0;
  for (const match of value.matchAll(issueReference)) {
    const [whole, before = '', repo = '', number = ''] = match;
    const start = match.index + before.length;
    if (start > at) nodes.push({ type: 'text', value: value.slice(at, start) });
    nodes.push({
      type: 'element',
      tagName: 'a',
      properties: { href: `https://github.com/${repo}/issues/${number}`, className: ['issue-link'] },
      children: [{ type: 'text', value: `${repo}#${number}` }],
    });
    at = match.index + whole.length;
  }
  if (at === 0) return [{ type: 'text', value }];
  if (at < value.length) nodes.push({ type: 'text', value: value.slice(at) });
  return nodes;
}

function linkIssues(node: HastNode): void {
  if (!('children' in node) || node.children === undefined) return;
  if (node.type === 'element' && noLinks.has(node.tagName)) return;
  node.children = node.children.flatMap((child) => (child.type === 'text' ? issueLinksOf(child.value) : (linkIssues(child), [child])));
}

function rawToText(node: HastNode): void {
  if (!('children' in node) || node.children === undefined) return;
  for (const child of node.children) {
    if (child.type === 'raw') child.type = 'text';
    else rawToText(child);
  }
}

const rawAsText = () => (tree: HastNode) => rawToText(tree);

const issueLinks = () => (tree: HastNode) => linkIssues(tree);

const isWebLink = (href: unknown): href is string => typeof href === 'string' && /^https?:\/\//i.test(href);

const wholeAddress = /^https?:\/\/[^\s<>{}*$…]+$/i;

function linkAddresses(node: HastNode): void {
  if (!('children' in node) || node.children === undefined || (node.type === 'element' && (node.tagName === 'a' || node.tagName === 'pre'))) return;
  node.children = node.children.map((child) => {
    if (child.type !== 'element' || child.tagName !== 'code') return linkAddresses(child), child;
    const address = textIn(child);
    return wholeAddress.test(address) && URL.canParse(address) ? { type: 'element', tagName: 'a', properties: { href: address }, children: [child] } : child;
  });
}

const addressLinks = () => (tree: HastNode) => linkAddresses(tree);

const wordsOf = (node: ReactNode): string => (typeof node === 'string' ? node : Array.isArray(node) ? node.map(wordsOf).join('') : isValidElement<{ children?: ReactNode }>(node) ? wordsOf(node.props.children) : '');

const fileMark = /#(?:user-content-)?harness-file-(\d+)$/;

const sessionHref = /^harness:\/\/session\/([\w-]+)(?:\?at=([\w-]+))?$/;

const sessionMark = /#(?:user-content-)?harness-session-(\d+)$/;

type SessionTarget = { sessionId: string; at?: string };


function decoded(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

function fileAnchor(target: ChatLinkTarget, found: ChatLinkTarget[], children: HastNode[]): HastElement {
  found.push(target);
  return { type: 'element', tagName: 'a', properties: { href: `#harness-file-${found.length - 1}` }, children };
}

function barePieces(value: string, links: Readonly<Record<string, ChatLinkTarget>>, found: ChatLinkTarget[]): HastNode[] {
  const nodes: HastNode[] = [];
  let at = 0;
  for (const bare of bareRefsOf(value)) {
    const target = links[bare.text];
    if (target?.exists !== true) continue;
    if (bare.index > at) nodes.push({ type: 'text', value: value.slice(at, bare.index) });
    nodes.push(fileAnchor(target, found, [{ type: 'text', value: bare.text }]));
    at = bare.index + bare.text.length;
  }
  if (at === 0) return [{ type: 'text', value }];
  if (at < value.length) nodes.push({ type: 'text', value: value.slice(at) });
  return nodes;
}

function linkOf(address: unknown, links: Readonly<Record<string, ChatLinkTarget>>): ChatLinkTarget | undefined {
  const file = typeof address === 'string' ? decoded(address) : null;
  return file === null ? undefined : (links[file] ?? (file.startsWith('\\') ? links[`\\${file}`] : undefined));
}

function markFiles(node: HastNode, links: Readonly<Record<string, ChatLinkTarget>>, found: ChatLinkTarget[]): void {
  if (!('children' in node) || node.children === undefined) return;
  if (node.type === 'element' && node.tagName === 'pre') return;
  node.children = node.children.flatMap((child): HastNode[] => {
    if (child.type === 'element' && child.tagName === 'img') {
      const target = linkOf(child.properties.src, links);
      return [target === undefined ? child : fileAnchor(target, found, [{ type: 'text', value: String(child.properties.alt ?? '') || target.path }])];
    }
    if (child.type === 'element' && child.tagName === 'a') {
      const target = linkOf(child.properties.href, links);
      if (target !== undefined) {
        child.properties.href = `#harness-file-${found.length}`;
        found.push(target);
      }
      return [child];
    }
    if (child.type === 'element' && child.tagName === 'code') {
      const target = links[textIn(child)];
      return [target?.exists === true ? fileAnchor(target, found, [child]) : child];
    }
    if (child.type === 'text') return barePieces(child.value, links, found);
    markFiles(child, links, found);
    return [child];
  });
}

function markSessions(node: HastNode, sessions: SessionTarget[]): void {
  if (!('children' in node) || node.children === undefined) return;
  for (const child of node.children) {
    if (child.type !== 'element') continue;
    const link = child.tagName === 'a' && typeof child.properties.href === 'string' ? sessionHref.exec(child.properties.href) : null;
    if (link === null) {
      markSessions(child, sessions);
      continue;
    }
    const [, sessionId = '', at] = link;
    child.properties.href = `#harness-session-${sessions.length}`;
    sessions.push(at === undefined ? { sessionId } : { sessionId, at });
  }
}

function SessionLink({ target, children }: { target: SessionTarget; children: ComponentProps<'a'>['children'] }) {
  const link = useSessionLink();
  return (
    <button type="button" data-testid="session-link" className="session-link" {...link(target.sessionId, target.at === undefined ? undefined : { kind: 'message', uuid: target.at })}>
      <Icon name="message" className="size-[11px] flex-none" />
      <span>{children}</span>
    </button>
  );
}

function FileLink({ target, children }: { target: ChatLinkTarget; children: ComponentProps<'a'>['children'] }) {
  const { files, sessionId } = useContext(ChatContext);
  const openPicture = useOpenPicture();
  const phone = usePhone();
  const image = target.folder !== true && imageFile.test(target.path);
  const menu = (at: { x: number; y: number }): void => files?.menu(target.path, at, { image, preview: false, ...(target.folder === true ? { isFolder: true } : {}), ...(target.line === undefined ? {} : { line: target.line }) });
  const part = useKeyPart('Whole window', {
    menu: (event) => {
      const box = event.target instanceof Element ? event.target.getBoundingClientRect() : null;
      menu({ x: box?.left ?? 0, y: box?.bottom ?? 0 });
    },
  });
  if (!target.exists && files !== undefined && phone) {
    return (
      <a
        href={`#${encodeURIComponent(target.path)}`}
        data-testid="file-link-missing"
        className="file-link opacity-50"
        onClick={(event) => {
          event.preventDefault();
          files.open(target.path);
        }}
      >
        {children}
      </a>
    );
  }
  if (!target.exists || files === undefined) {
    return (
      <span data-testid="file-link-missing" title={`Not found: ${target.path}`} className="opacity-50">
        {children}
      </span>
    );
  }
  const open = (at: { x: number; y: number }): void => {
    if (!opensHere() && (target.folder === true || isNetworkPath(target.path)) && !image) return menu(at);
    if (sessionId === undefined || !image) return files.open(target.path, target.line, target.folder);
    const name = target.path.split(/[\\/]/).at(-1) ?? target.path;
    openPicture({ src: isNetworkPath(target.path) ? previewUrl(target.path) : chatFileUrl(sessionId, target.path), name, path: target.path, open: () => files.program(target.path), show: () => files.show(target.path), menu: (at) => files.menu(target.path, at, { image: true, preview: true }) });
  };
  return (
    <a
      ref={part}
      href={`#${encodeURIComponent(target.path)}`}
      data-testid="file-link"
      title={target.line === undefined ? target.path : `${target.path}:${target.line}`}
      className={target.folder === true ? 'file-link file-link-folder' : 'file-link'}
      onMouseDown={(event) => event.detail > 1 && event.preventDefault()}
      onClick={(event) => {
        event.preventDefault();
        if (event.detail <= 1) open({ x: event.clientX, y: event.clientY });
      }}
      onDoubleClick={(event) => event.preventDefault()}
      onContextMenu={(event) => {
        event.preventDefault();
        menu({ x: event.clientX, y: event.clientY });
      }}
    >
      {children}
    </a>
  );
}

function Link({ href, className, children, found, sessions }: ComponentProps<'a'> & { found: readonly ChatLinkTarget[]; sessions: readonly SessionTarget[] }) {
  const mark = typeof href === 'string' ? fileMark.exec(href) : null;
  const target = mark === null ? undefined : found[Number(mark[1])];
  if (target !== undefined) return <FileLink target={target}>{children}</FileLink>;
  const sessionAt = typeof href === 'string' ? sessionMark.exec(href) : null;
  const session = sessionAt === null ? undefined : sessions[Number(sessionAt[1])];
  if (session !== undefined) return <SessionLink target={session}>{children}</SessionLink>;
  if (!isWebLink(href)) return <span>{children}</span>;
  if (className?.includes('issue-link')) {
    return (
      <a href={href} target="_blank" rel="noreferrer" className="issue-link">
        <Icon name="issue" className="size-[11px]" />
        {children}
      </a>
    );
  }
  return (
    <a href={href} target="_blank" rel="noreferrer" title={wordsOf(children) === href ? undefined : href}>
      {children}
    </a>
  );
}

function Image({ src, alt }: ComponentProps<'img'>) {
  return isWebLink(src) ? <Link href={src} found={[]} sessions={[]}>{alt || src}</Link> : <span>{alt}</span>;
}

const highlightMax = 20_000;

const textIn = (node: HastNode): string => ('value' in node ? node.value : (node.children ?? []).map(textIn).join(''));

function markBig(node: HastNode): void {
  if (!('children' in node) || node.children === undefined) return;
  if (node.type === 'element' && node.tagName === 'code' && textIn(node).length > highlightMax) node.properties.className = [...(Array.isArray(node.properties.className) ? node.properties.className : []), 'no-highlight'];
  else node.children.forEach(markBig);
}

const bigAsPlain = () => (tree: HastNode) => markBig(tree);

function splitLines(nodes: readonly HastNode[]): HastNode[][] {
  const lines: HastNode[][] = [[]];
  for (const node of nodes) {
    const parts = node.type === 'text' ? node.value.split('\n').map((value): HastNode[] => (value === '' ? [] : [{ type: 'text', value }])) : node.type === 'element' ? splitLines(node.children).map((children): HastNode[] => (children.length === 0 ? [] : [{ ...node, children }])) : [[node]];
    for (const [index, part] of parts.entries()) {
      if (index > 0) lines.push([]);
      lines.at(-1)?.push(...part);
    }
  }
  return lines.length > 1 && lines.at(-1)?.length === 0 ? lines.slice(0, -1) : lines;
}

function markLines(node: HastNode): void {
  if (!('children' in node) || node.children === undefined) return;
  if (node.type === 'element' && node.tagName === 'pre') {
    for (const code of node.children) {
      if (code.type === 'element' && code.tagName === 'code') code.children = splitLines(code.children).map((children): HastElement => ({ type: 'element', tagName: 'span', properties: { className: ['code-line'] }, children }));
    }
    return;
  }
  node.children.forEach(markLines);
}

const codeLines = () => (tree: HastNode) => markLines(tree);

const pathParts = /(?<=[\\/])(?=[^\\/\s])/;

function breakPaths(node: HastNode, inside = false): void {
  if (!('children' in node) || node.children === undefined || (node.type === 'element' && node.tagName === 'pre')) return;
  const breaks = inside || (node.type === 'element' && (node.tagName === 'code' || (node.tagName === 'a' && fileMark.test(String(node.properties.href)))));
  node.children = node.children.flatMap((child) => {
    if (child.type !== 'text' || !breaks) return [child];
    return child.value.split(pathParts).flatMap((value, index): HastNode[] => [...(index === 0 ? [] : [{ type: 'element', tagName: 'wbr', properties: {}, children: [] } satisfies HastElement]), { type: 'text', value }]);
  });
  for (const child of node.children) breakPaths(child, breaks);
}

const pathBreaks = () => (tree: HastNode) => breakPaths(tree);

function CodeBlock({ node, children }: ComponentProps<'pre'> & { node?: unknown }) {
  const code = (node as HastElement | undefined)?.children.find((child): child is HastElement => child.type === 'element' && child.tagName === 'code');
  const classes = Array.isArray(code?.properties.className) ? code.properties.className.map(String) : [];
  const language = classes.find((name) => name.startsWith('language-'))?.slice('language-'.length) ?? 'text';
  const lines = code?.children ?? [];
  return (
    <Snippet label={language} bare={language === 'text'} copy={lines.map(textIn).join('\n')} lines={lines.length}>
      {children}
    </Snippet>
  );
}

function Table({ children }: ComponentProps<'table'>) {
  return (
    <div className="table-scroll">
      <table>{children}</table>
    </div>
  );
}

function TaskBox({ checked }: ComponentProps<'input'>) {
  return <span role="img" aria-label={checked === true ? 'Done' : 'Open'} data-done={checked === true || undefined} className="task-box" />;
}

type Links = Readonly<Record<string, ChatLinkTarget>> | undefined;

function pipelineOf(links: Links, plain: boolean): (text: string) => ReactNode {
  const found: ChatLinkTarget[] = [];
  const sessions: SessionTarget[] = [];
  const fileLinks = () => (tree: HastNode) => {
    found.length = 0;
    if (links !== undefined) markFiles(tree, links, found);
  };
  const sessionLinks = () => (tree: HastNode) => {
    sessions.length = 0;
    markSessions(tree, sessions);
  };
  const components: Components = { a: (props) => <Link {...props} found={found} sessions={sessions} />, img: Image, input: TaskBox, pre: CodeBlock, table: Table };
  const rehypePlugins = [rawAsText, fileLinks, addressLinks, sessionLinks, rehypeSanitize, issueLinks, pathBreaks, ...(plain ? [] : [bigAsPlain, rehypeHighlight]), codeLines];
  return (text) => ReactMarkdown({ remarkPlugins: [remarkGfm], rehypePlugins, components, children: keepSlashes(text) });
}

const keptTexts = 300;
const rendered = new Map<string, { links: Links; node: ReactNode }>();

function renderedOf(text: string, links: Links): ReactNode {
  const kept = rendered.get(text);
  const entry = kept !== undefined && kept.links === links ? kept : { links, node: pipelineOf(links, false)(text) };
  rendered.delete(text);
  rendered.set(text, entry);
  for (const old of rendered.keys()) {
    if (rendered.size <= keptTexts) break;
    rendered.delete(old);
  }
  return entry.node;
}

export const Markdown = memo(function Markdown({ text, className = '', links, plain = false }: { text: string; className?: string; links?: Links; plain?: boolean }) {
  const streamed = useMemo(() => (plain ? pipelineOf(links, true) : null), [links, plain]);
  const node = useMemo(() => streamed?.(text) ?? renderedOf(text, links), [text, links, streamed]);
  return <div className={`markdown ${className}`}>{node}</div>;
});
