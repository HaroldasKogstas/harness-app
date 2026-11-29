import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { ConfigError, loadConfig } from './config.ts';

let tmp: string;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-config-'));
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

function writeSettings(dir: string, settings: unknown): void {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify(settings));
}

describe('loadConfig', () => {
  test('uses the defaults when HARNESS_DATA_DIR is not set', () => {
    const config = loadConfig({ LOCALAPPDATA: tmp });

    expect(config.dataDir).toBe(path.join(tmp, 'Harness'));
    expect(config.port).toBe(47800);
    expect(config.pipeName).toMatch(/^\\\\\.\\pipe\\harness-S-1-5-[\d-]+$/);
    expect(config.claudeFolder).toBe(path.join(os.homedir(), '.claude'));
  });

  test('reads a hand-edit setting from settings.json in the default data folder', () => {
    writeSettings(path.join(tmp, 'Harness'), { port: 47900 });

    const config = loadConfig({ LOCALAPPDATA: tmp });

    expect(config.port).toBe(47900);
    expect(config.claudeFolder).toBe(path.join(os.homedir(), '.claude'));
  });

  test('uses the defaults and gives no error when settings.json is not valid JSON', () => {
    fs.mkdirSync(path.join(tmp, 'Harness'));
    fs.writeFileSync(path.join(tmp, 'Harness', 'settings.json'), '{ "port": 47900, }');

    const config = loadConfig({ LOCALAPPDATA: tmp });

    expect(config.port).toBe(47800);
    expect(config.pipeName).toMatch(/^\\\\\.\\pipe\\harness-S-1-5-[\d-]+$/);
    expect(config.claudeFolder).toBe(path.join(os.homedir(), '.claude'));
    expect(config.settingsProblem).toMatch(/settings\.json is not valid JSON/);
  });

  test('HARNESS_DATA_DIR moves the data folder, and its settings.json gives the port, the pipe name, and the Claude folder', () => {
    const dataDir = path.join(tmp, 'instance');
    writeSettings(dataDir, { port: 51234, pipeName: '\\\\.\\pipe\\harness-test-1', claudeFolder: path.join(tmp, 'claude') });

    const config = loadConfig({ LOCALAPPDATA: tmp, HARNESS_DATA_DIR: dataDir });

    expect(config).toMatchObject({
      dataDir,
      port: 51234,
      pipeName: '\\\\.\\pipe\\harness-test-1',
      claudeFolder: path.join(tmp, 'claude'),
      tokenFile: path.join(dataDir, 'token'),
      logsDir: path.join(dataDir, 'logs'),
      settingsFile: path.join(dataDir, 'settings.json'),
    });
  });

  test('stops with an error when HARNESS_DATA_DIR is set and settings.json lacks the pipe name and the Claude folder', () => {
    const dataDir = path.join(tmp, 'instance');
    writeSettings(dataDir, { port: 51234 });

    expect(() => loadConfig({ HARNESS_DATA_DIR: dataDir })).toThrow(ConfigError);
    expect(() => loadConfig({ HARNESS_DATA_DIR: dataDir })).toThrow(/pipeName, claudeFolder/);
  });

  test('stops with an error when HARNESS_DATA_DIR is set and settings.json lacks the port', () => {
    const dataDir = path.join(tmp, 'instance');
    writeSettings(dataDir, { pipeName: '\\\\.\\pipe\\harness-test-1', claudeFolder: path.join(tmp, 'claude') });

    expect(() => loadConfig({ HARNESS_DATA_DIR: dataDir })).toThrow(/must give port\./);
  });

  test('stops with an error when HARNESS_DATA_DIR is set and has no settings.json', () => {
    expect(() => loadConfig({ HARNESS_DATA_DIR: path.join(tmp, 'empty') })).toThrow(/port, pipeName, claudeFolder/);
  });

  test('stops with an error when HARNESS_DATA_DIR is set and settings.json is not valid JSON', () => {
    const dataDir = path.join(tmp, 'instance');
    fs.mkdirSync(dataDir);
    fs.writeFileSync(path.join(dataDir, 'settings.json'), '{ "port": 51234, }');

    expect(() => loadConfig({ HARNESS_DATA_DIR: dataDir })).toThrow(ConfigError);
    expect(() => loadConfig({ HARNESS_DATA_DIR: dataDir })).toThrow(/not valid JSON/);
  });

  test('stops with an error when HARNESS_DATA_DIR is set and a hand-edit setting has the wrong type', () => {
    const dataDir = path.join(tmp, 'instance');
    writeSettings(dataDir, { port: 'high', pipeName: '\\\\.\\pipe\\harness-test-1', claudeFolder: path.join(tmp, 'claude') });

    expect(() => loadConfig({ HARNESS_DATA_DIR: dataDir })).toThrow(/bad hand-edit setting/);
  });

  test('uses the default of a hand-edit setting that fails the schema, and keeps the good ones', () => {
    writeSettings(path.join(tmp, 'Harness'), { port: 'high', claudeFolder: path.join(tmp, 'claude') });

    const config = loadConfig({ LOCALAPPDATA: tmp });

    expect(config.port).toBe(47800);
    expect(config.claudeFolder).toBe(path.join(tmp, 'claude'));
    expect(config.settingsProblem).toMatch(/settings\.json has a bad hand-edit setting/);
  });
});
