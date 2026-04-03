import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import os from 'os';
import {
  maskValue, getSettings, getSettingsRaw, writeSettings,
  updateEnvVar, removeEnvVar, updateSecret, removeSecret,
  updateNetworkRules, validateSecretKey, validateNetworkRules,
} from '../server/lib/secrets.js';

let tmpDir;
let config;

const SAMPLE_SETTINGS = {
  env: {
    GIT_AUTHOR_NAME: 'test-agent',
    GIT_AUTHOR_EMAIL: 'test@example.com',
  },
  secrets: {
    GH_TOKEN: { value: 'ghp_abcdefghijklmnopqrstuvwxyz1234567890', hosts: ['github.com', '*.github.com'] },
    SHORT_KEY: { value: 'abc123', hosts: [] },
  },
  network: [
    { action: 'allow', host: '*' },
  ],
};

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flenderson-sec-'));
  config = { secretsRoot: tmpDir };
});

afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true });
});

function writeTestSettings(agentName, settings) {
  const dir = path.join(tmpDir, agentName);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify(settings));
}

describe('secrets.maskValue', () => {
  it('masks long secrets showing first 4 and last 3 chars', () => {
    const masked = maskValue('ghp_abcdefghijklmnopqrstuvwxyz1234567890');
    assert.ok(masked.startsWith('ghp_'));
    assert.ok(masked.endsWith('890'));
    assert.ok(masked.includes('*'));
    assert.ok(!masked.includes('abcdef'));
  });

  it('fully masks short secrets', () => {
    assert.equal(maskValue('abc123'), '****');
    assert.equal(maskValue('1234567890'), '****');
  });

  it('handles null/empty', () => {
    assert.equal(maskValue(null), '****');
    assert.equal(maskValue(''), '****');
  });
});

describe('secrets.getSettings (masked)', () => {
  it('returns masked secret values', () => {
    writeTestSettings('test-agent', SAMPLE_SETTINGS);
    const settings = getSettings(config, 'test-agent');
    assert.ok(settings);
    assert.equal(settings.env.GIT_AUTHOR_NAME, 'test-agent');
    assert.ok(settings.secrets.GH_TOKEN.value.includes('*'));
    assert.ok(!settings.secrets.GH_TOKEN.value.includes('abcdef'));
    assert.deepEqual(settings.secrets.GH_TOKEN.hosts, ['github.com', '*.github.com']);
  });

  it('returns null for nonexistent agent', () => {
    assert.equal(getSettings(config, 'nonexistent'), null);
  });
});

describe('secrets.getSettingsRaw', () => {
  it('returns full secret values', () => {
    writeTestSettings('test-agent', SAMPLE_SETTINGS);
    const settings = getSettingsRaw(config, 'test-agent');
    assert.equal(settings.secrets.GH_TOKEN.value, 'ghp_abcdefghijklmnopqrstuvwxyz1234567890');
  });
});

describe('secrets.writeSettings', () => {
  it('writes settings atomically', () => {
    writeSettings(config, 'new-agent', SAMPLE_SETTINGS);
    const filePath = path.join(tmpDir, 'new-agent', 'settings.json');
    assert.ok(fs.existsSync(filePath));
    const written = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    assert.equal(written.env.GIT_AUTHOR_NAME, 'test-agent');
  });

  it('creates directory if needed', () => {
    writeSettings(config, 'brand-new', { env: {}, secrets: {}, network: [] });
    assert.ok(fs.existsSync(path.join(tmpDir, 'brand-new', 'settings.json')));
  });

  it('sets file permissions to 600', () => {
    writeSettings(config, 'perms-test', { env: {} });
    const stat = fs.statSync(path.join(tmpDir, 'perms-test', 'settings.json'));
    assert.equal(stat.mode & 0o777, 0o600);
  });

  it('no .tmp file left behind', () => {
    writeSettings(config, 'clean-test', { env: {} });
    assert.ok(!fs.existsSync(path.join(tmpDir, 'clean-test', 'settings.json.tmp')));
  });
});

describe('secrets.updateEnvVar / removeEnvVar', () => {
  it('adds a new env var', () => {
    writeTestSettings('test-agent', SAMPLE_SETTINGS);
    updateEnvVar(config, 'test-agent', 'NEW_VAR', 'new-value');
    const settings = getSettingsRaw(config, 'test-agent');
    assert.equal(settings.env.NEW_VAR, 'new-value');
    assert.equal(settings.env.GIT_AUTHOR_NAME, 'test-agent'); // preserved
  });

  it('removes an env var', () => {
    writeTestSettings('test-agent', SAMPLE_SETTINGS);
    removeEnvVar(config, 'test-agent', 'GIT_AUTHOR_NAME');
    const settings = getSettingsRaw(config, 'test-agent');
    assert.equal(settings.env.GIT_AUTHOR_NAME, undefined);
    assert.equal(settings.env.GIT_AUTHOR_EMAIL, 'test@example.com'); // preserved
  });
});

describe('secrets.updateSecret / removeSecret', () => {
  it('updates hosts without changing value', () => {
    writeTestSettings('test-agent', SAMPLE_SETTINGS);
    updateSecret(config, 'test-agent', 'GH_TOKEN', { hosts: ['github.com', 'api.github.com'] });
    const settings = getSettingsRaw(config, 'test-agent');
    assert.equal(settings.secrets.GH_TOKEN.value, 'ghp_abcdefghijklmnopqrstuvwxyz1234567890'); // unchanged
    assert.deepEqual(settings.secrets.GH_TOKEN.hosts, ['github.com', 'api.github.com']); // updated
  });

  it('updates value without changing hosts', () => {
    writeTestSettings('test-agent', SAMPLE_SETTINGS);
    updateSecret(config, 'test-agent', 'GH_TOKEN', { value: 'ghp_new_token_value_here_1234567890' });
    const settings = getSettingsRaw(config, 'test-agent');
    assert.equal(settings.secrets.GH_TOKEN.value, 'ghp_new_token_value_here_1234567890');
    assert.deepEqual(settings.secrets.GH_TOKEN.hosts, ['github.com', '*.github.com']); // unchanged
  });

  it('adds a new secret', () => {
    writeTestSettings('test-agent', SAMPLE_SETTINGS);
    updateSecret(config, 'test-agent', 'NEW_SECRET', { value: 'secret-value', hosts: ['example.com'] });
    const settings = getSettingsRaw(config, 'test-agent');
    assert.equal(settings.secrets.NEW_SECRET.value, 'secret-value');
    assert.deepEqual(settings.secrets.NEW_SECRET.hosts, ['example.com']);
  });

  it('removes a secret', () => {
    writeTestSettings('test-agent', SAMPLE_SETTINGS);
    removeSecret(config, 'test-agent', 'GH_TOKEN');
    const settings = getSettingsRaw(config, 'test-agent');
    assert.equal(settings.secrets.GH_TOKEN, undefined);
    assert.ok(settings.secrets.SHORT_KEY); // preserved
  });
});

describe('secrets.updateNetworkRules', () => {
  it('replaces network rules', () => {
    writeTestSettings('test-agent', SAMPLE_SETTINGS);
    updateNetworkRules(config, 'test-agent', [
      { action: 'allow', host: 'github.com' },
      { action: 'deny', host: '*' },
    ]);
    const settings = getSettingsRaw(config, 'test-agent');
    assert.equal(settings.network.length, 2);
    assert.equal(settings.network[0].host, 'github.com');
    assert.equal(settings.network[1].action, 'deny');
  });
});

describe('secrets validation', () => {
  it('validates secret key format', () => {
    assert.equal(validateSecretKey('GH_TOKEN'), null);
    assert.equal(validateSecretKey('API_KEY_123'), null);
    assert.equal(validateSecretKey('lowercase'), null);
    assert.equal(validateSecretKey('123_START'), null);
    assert.equal(validateSecretKey('has spaces'), null);
    assert.equal(validateSecretKey('telegram:bot-token'), null);
    assert.ok(validateSecretKey(''));
    assert.ok(validateSecretKey('   '));
  });

  it('validates network rules', () => {
    assert.equal(validateNetworkRules([{ action: 'allow', host: '*' }]), null);
    assert.ok(validateNetworkRules('not-array'));
    assert.ok(validateNetworkRules([{ action: 'invalid', host: '*' }]));
    assert.ok(validateNetworkRules([{ action: 'allow' }]));
  });
});
