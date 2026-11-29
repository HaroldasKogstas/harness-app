import { expect, test } from 'vitest';
import { buildResult, choiceOf, joinLines, keepEnds, parseConflicts, splitLines, typedLines, type Choice } from './parse.ts';

const three = ['top\n', '<<<<<<< HEAD\n', 'mine 1\n', '=======\n', 'theirs 1\n', '>>>>>>> topic\n', 'middle\n', '<<<<<<< HEAD\n', 'mine 2a\n', 'mine 2b\n', '=======\n', '>>>>>>> topic\n', 'end\n', '<<<<<<< HEAD\n', '=======\n', 'theirs 3\n', '>>>>>>> topic\n'].join('');

test('the line splitter keeps the end of each line, and a last line with no end', () => {
  expect(splitLines('')).toEqual([]);
  expect(splitLines('a\r\nb\nc')).toEqual(['a\r\n', 'b\n', 'c']);
  expect(splitLines('\n\n')).toEqual(['\n', '\n']);
});

test('the parser finds each conflict with its sides and labels, and the text with no pick is the same text', () => {
  const parsed = parseConflicts(three);
  expect(parsed.conflicts).toHaveLength(3);
  expect(parsed.chunks.map((chunk) => chunk.kind)).toEqual(['same', 'conflict', 'same', 'conflict', 'same', 'conflict']);
  expect(parsed.conflicts[0]).toMatchObject({ ours: ['mine 1\n'], theirs: ['theirs 1\n'], base: null, labels: { ours: 'HEAD', theirs: 'topic', base: null } });
  expect(parsed.conflicts[1]).toMatchObject({ ours: ['mine 2a\n', 'mine 2b\n'], theirs: [] });
  expect(parsed.conflicts[2]).toMatchObject({ ours: [], theirs: ['theirs 3\n'] });
  expect(buildResult(parsed, [])).toBe(three);
  expect(parsed.eol).toBe('\n');
});

test('picks of one side, both sides in each order, and typed text give the result', () => {
  const parsed = parseConflicts(three);
  const [first, second, third] = parsed.conflicts;
  if (first === undefined || second === undefined || third === undefined) throw new Error('No conflicts');
  expect(buildResult(parsed, [choiceOf(first, 'ours'), choiceOf(second, 'theirs'), choiceOf(third, 'theirs')])).toBe('top\nmine 1\nmiddle\nend\ntheirs 3\n');
  expect(buildResult(parsed, [choiceOf(first, 'ours-theirs'), choiceOf(second, 'ours'), choiceOf(third, 'ours')])).toBe('top\nmine 1\ntheirs 1\nmiddle\nmine 2a\nmine 2b\nend\n');
  expect(buildResult(parsed, [choiceOf(first, 'theirs-ours'), { ours: [1], theirs: [], theirsFirst: false }, { typed: 'typed a\ntyped b' }])).toBe('top\ntheirs 1\nmine 1\nmiddle\nmine 2b\nend\ntyped a\ntyped b');
  expect(buildResult(parsed, [{ typed: '' }, null, null])).toBe(three.replace('<<<<<<< HEAD\nmine 1\n=======\ntheirs 1\n>>>>>>> topic\n', ''));
});

test('a CRLF file keeps CRLF in the picks and in typed text', () => {
  const text = 'a\r\n<<<<<<< HEAD\r\nmine\r\n=======\r\ntheirs\r\n>>>>>>> topic\r\nz\r\n';
  const parsed = parseConflicts(text);
  expect(parsed.eol).toBe('\r\n');
  expect(parsed.conflicts[0]?.labels).toEqual({ ours: 'HEAD', base: null, theirs: 'topic' });
  expect(buildResult(parsed, [])).toBe(text);
  const conflict = parsed.conflicts[0];
  if (conflict === undefined) throw new Error('No conflict');
  expect(buildResult(parsed, [choiceOf(conflict, 'ours-theirs')])).toBe('a\r\nmine\r\ntheirs\r\nz\r\n');
  expect(buildResult(parsed, [{ typed: 'one\ntwo\r\nthree' }])).toBe('a\r\none\r\ntwo\r\nthree\r\nz\r\n');
  expect(typedLines('x\n', '\r\n')).toEqual(['x\r\n']);
});

test('a conflict at the end of a file with no last line end, and a last line with no end after a pick', () => {
  const text = 'a\n<<<<<<< HEAD\nmine\n=======\ntheirs\n>>>>>>> topic';
  const parsed = parseConflicts(text);
  expect(parsed.conflicts).toHaveLength(1);
  expect(buildResult(parsed, [])).toBe(text);
  const conflict = parsed.conflicts[0];
  if (conflict === undefined) throw new Error('No conflict');
  expect(buildResult(parsed, [choiceOf(conflict, 'theirs')])).toBe('a\ntheirs');
  const tail = parseConflicts('<<<<<<< HEAD\nmine\n=======\ntheirs\n>>>>>>> topic\nlast');
  expect(buildResult(tail, [{ typed: 'x' }])).toBe('x\nlast');
  const handEdited: Choice[] = [{ typed: 'no end' }];
  expect(buildResult(parseConflicts('<<<<<<< a\n=======\n>>>>>>> b\n'), handEdited)).toBe('no end');
  expect(buildResult(parseConflicts('<<<<<<< a\n=======\n>>>>>>> b\n'), [{ typed: 'an end\n' }])).toBe('an end\n');
});

test('a conflict at the end of a file whose sides have no last line end adds no line end', () => {
  const text = 'a\r\n<<<<<<< HEAD\r\nmine\r\n=======\r\ntheirs 1\r\ntheirs 2\r\n>>>>>>> topic\r\n';
  const parsed = parseConflicts(text, { ours: true, theirs: true });
  const conflict = parsed.conflicts[0];
  if (conflict === undefined) throw new Error('No conflict');
  expect(buildResult(parsed, [])).toBe(text);
  expect(buildResult(parsed, [choiceOf(conflict, 'ours')])).toBe('a\r\nmine');
  expect(buildResult(parsed, [choiceOf(conflict, 'theirs')])).toBe('a\r\ntheirs 1\r\ntheirs 2');
  expect(buildResult(parsed, [choiceOf(conflict, 'ours-theirs')])).toBe('a\r\nmine\r\ntheirs 1\r\ntheirs 2');
  expect(buildResult(parsed, [choiceOf(conflict, 'theirs-ours')])).toBe('a\r\ntheirs 1\r\ntheirs 2\r\nmine');
  const typed = joinLines(conflict.ours, '\r\n').replace(/\r\n/g, '\n');
  expect(typed).toBe('mine');
  expect(buildResult(parsed, [{ typed: `${typed} edited` }])).toBe('a\r\nmine edited');
  const oneOpen = parseConflicts('<<<<<<< HEAD\nmine\n=======\ntheirs\n>>>>>>> topic\n', { theirs: true });
  const only = oneOpen.conflicts[0];
  if (only === undefined) throw new Error('No conflict');
  expect(buildResult(oneOpen, [choiceOf(only, 'ours')])).toBe('mine\n');
  expect(buildResult(oneOpen, [choiceOf(only, 'theirs')])).toBe('theirs');
});

test('the whole typed result keeps the line end of each line that the user did not change, and the end of the file', () => {
  const file = 'a\r\nb\nc\r\n<<<<<<< HEAD\nm\n=======\nt\n>>>>>>> topic\nd\r\ne';
  expect(keepEnds(file, 'a\nb\nc\nm\nd\ne', '\n')).toBe('a\r\nb\nc\r\nm\nd\r\ne');
  expect(keepEnds(file, 'a\nb\nc\nnew\r\nd\ne\n', '\r\n')).toBe('a\r\nb\nc\r\nnew\r\nd\r\ne\r\n');
  expect(keepEnds('x\ny', 'x\ny', '\r\n')).toBe('x\ny');
  expect(keepEnds('x\r\n', '', '\r\n')).toBe('');
});

test('diff3 markers give the base, and the base never goes into the result of a pick', () => {
  const text = 'x\n<<<<<<< HEAD\nmine\n||||||| merged common ancestors\nbase line\n=======\ntheirs\n>>>>>>> topic\n';
  const parsed = parseConflicts(text);
  expect(parsed.conflicts[0]).toMatchObject({ ours: ['mine\n'], base: ['base line\n'], theirs: ['theirs\n'], labels: { base: 'merged common ancestors' } });
  const conflict = parsed.conflicts[0];
  if (conflict === undefined) throw new Error('No conflict');
  expect(buildResult(parsed, [choiceOf(conflict, 'ours-theirs')])).toBe('x\nmine\ntheirs\n');
  expect(buildResult(parsed, [])).toBe(text);
  const emptyBase = parseConflicts('<<<<<<< HEAD\na\n|||||||\n=======\nb\n>>>>>>>\n');
  expect(emptyBase.conflicts[0]).toMatchObject({ base: [], labels: { ours: 'HEAD', base: '', theirs: '' } });
});

test('nested markers inside a side are text of that side, and longer markers of a recursive base are text', () => {
  const nested = ['<<<<<<< HEAD\n', 'outer mine\n', '<<<<<<< old\n', 'inner a\n', '=======\n', 'inner b\n', '>>>>>>> old\n', '=======\n', 'outer theirs\n', '>>>>>>> topic\n'].join('');
  const parsed = parseConflicts(nested);
  expect(parsed.conflicts).toHaveLength(1);
  expect(parsed.conflicts[0]?.ours).toEqual(['outer mine\n', '<<<<<<< old\n', 'inner a\n', '=======\n', 'inner b\n', '>>>>>>> old\n']);
  expect(parsed.conflicts[0]?.theirs).toEqual(['outer theirs\n']);
  const recursive = ['<<<<<<< HEAD\n', 'm\n', '||||||| merged common ancestors\n', '<<<<<<<<< Temporary merge branch 1\n', 'b1\n', '=========\n', 'b2\n', '>>>>>>>>> Temporary merge branch 2\n', '=======\n', 't\n', '>>>>>>> topic\n'].join('');
  const second = parseConflicts(recursive);
  expect(second.conflicts).toHaveLength(1);
  expect(second.conflicts[0]?.base).toHaveLength(5);
  expect(second.conflicts[0]?.theirs).toEqual(['t\n']);
});

test('broken or unclosed markers and look-alike lines are plain text', () => {
  const texts = [
    'a\n<<<<<<< HEAD\nmine\n=======\ntheirs\n',
    'a\n<<<<<<< HEAD\nmine\n>>>>>>> topic\n',
    '<<<<<<<< long\n=======\n>>>>>>>> long\n',
    'Title\n=======\n>>>>>>> quote\n',
    '<<<<<<<x\n=======\n>>>>>>> y\n',
  ];
  for (const text of texts) {
    const parsed = parseConflicts(text);
    expect(parsed.conflicts).toEqual([]);
    expect(buildResult(parsed, [])).toBe(text);
  }
  const later = parseConflicts('<<<<<<< broken\nx\n<<<<<<< HEAD\nm\n=======\nt\n>>>>>>> b\n');
  expect(later.conflicts).toHaveLength(1);
  expect(later.chunks[0]).toEqual({ kind: 'same', lines: ['<<<<<<< broken\n', 'x\n'] });
});
