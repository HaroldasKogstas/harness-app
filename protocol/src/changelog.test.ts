import { expect, test } from 'vitest';
import { changesBetween, parseChangelog } from './changelog.ts';

const text = [
  '# Changelog',
  '',
  'The changes of each release.',
  '',
  '## 0.10.0 - 2026-12-20',
  '',
  '### New',
  '',
  '- A dialog after an update.',
  '- A `/demo` command with a',
  '  second line.',
  '',
  '### Fixed',
  '',
  '- The build of [demo-game](README.md) ends.',
  '',
  '## 0.9.1 - 2026-12-12',
  '',
  '### Fixed',
  '',
  '- Fix the build.',
  '',
  '## 0.9.0 - 2026-12-10',
  '',
  '### Changed',
  '',
  '- A new look.',
  '',
  '## 0.8.0 - 2026-12-01',
  '',
  'The first release.',
  '',
  '- Sessions in Tabs.',
  '',
  '## 0.7.0',
  '',
  '### New',
  '',
].join('\r\n');

const versions = (from: string | undefined, to: string): string[] => changesBetween(text, from, to).map((section) => section.version);

test('the parser reads each section with its date, its groups, and its bullet lines', () => {
  const sections = parseChangelog(text);
  expect(sections.map((section) => [section.version, section.date])).toEqual([
    ['0.10.0', '2026-12-20'],
    ['0.9.1', '2026-12-12'],
    ['0.9.0', '2026-12-10'],
    ['0.8.0', '2026-12-01'],
    ['0.7.0', null],
  ]);
  expect(sections[0]?.groups).toEqual([
    { name: 'New', lines: ['A dialog after an update.', 'A `/demo` command with a second line.'] },
    { name: 'Fixed', lines: ['The build of demo-game ends.'] },
  ]);
  expect(sections[3]?.groups).toEqual([{ name: null, lines: ['Sessions in Tabs.'] }]);
  expect(sections[4]?.groups).toEqual([]);
});

test('the changes between two versions are the sections after the old version up to the new version, newest first', () => {
  expect(versions('0.9.0', '0.10.0')).toEqual(['0.10.0', '0.9.1']);
  expect(versions('0.8.0', '0.9.1')).toEqual(['0.9.1', '0.9.0']);
  expect(versions('0.9.0', '0.9.0')).toEqual([]);
  expect(versions('0.10.0', '0.9.0')).toEqual([]);
  expect(versions('0.8.5', '0.9.0')).toEqual(['0.9.0']);
  expect(versions('0.6.0', '0.8.0')).toEqual(['0.8.0']);
  expect(versions(undefined, '0.10.0')).toEqual(['0.10.0']);
  expect(versions('dev', '0.9.1')).toEqual(['0.9.1']);
  expect(versions('0.9.1', '0.11.0')).toEqual(['0.10.0']);
});
