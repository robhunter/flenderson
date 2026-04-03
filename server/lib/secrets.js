import fs from 'fs';
import path from 'path';

/**
 * Mask a secret value for display.
 * Shows first 4 and last 3 chars for secrets > 10 chars, otherwise "****".
 */
export function maskValue(value) {
  if (!value || typeof value !== 'string') return '****';
  if (value.length <= 10) return '****';
  return `${value.slice(0, 4)}${'*'.repeat(Math.min(value.length - 7, 20))}${value.slice(-3)}`;
}

function settingsPath(config, agentName) {
  return path.join(config.secretsRoot, agentName, 'settings.json');
}

/**
 * Read settings with masked secret values (safe for API responses).
 */
export function getSettings(config, agentName) {
  const filePath = settingsPath(config, agentName);
  if (!fs.existsSync(filePath)) return null;

  const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  const masked = { ...raw };

  if (masked.secrets) {
    masked.secrets = {};
    for (const [key, entry] of Object.entries(raw.secrets)) {
      masked.secrets[key] = {
        value: maskValue(entry.value),
        hosts: entry.hosts || [],
      };
    }
  }

  return masked;
}

/**
 * Read settings with full secret values (for internal use / reveal endpoint).
 */
export function getSettingsRaw(config, agentName) {
  const filePath = settingsPath(config, agentName);
  if (!fs.existsSync(filePath)) return null;
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

/**
 * Write settings atomically (write to .tmp, rename).
 * Preserves file permissions (600).
 */
export function writeSettings(config, agentName, settings) {
  const filePath = settingsPath(config, agentName);
  const dir = path.dirname(filePath);

  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }

  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(settings, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
}

/**
 * Update a single env var.
 */
export function updateEnvVar(config, agentName, key, value) {
  const settings = getSettingsRaw(config, agentName) || { env: {}, secrets: {}, network: [] };
  settings.env = settings.env || {};
  settings.env[key] = value;
  writeSettings(config, agentName, settings);
}

/**
 * Remove an env var.
 */
export function removeEnvVar(config, agentName, key) {
  const settings = getSettingsRaw(config, agentName);
  if (!settings || !settings.env) return;
  delete settings.env[key];
  writeSettings(config, agentName, settings);
}

/**
 * Update a secret. If value is omitted/null, keep the existing value.
 * Hosts can be updated independently.
 */
export function updateSecret(config, agentName, key, { value, hosts } = {}) {
  const settings = getSettingsRaw(config, agentName) || { env: {}, secrets: {}, network: [] };
  settings.secrets = settings.secrets || {};

  const existing = settings.secrets[key] || { value: '', hosts: [] };

  settings.secrets[key] = {
    value: value != null ? value : existing.value,
    hosts: hosts != null ? hosts : existing.hosts,
  };

  writeSettings(config, agentName, settings);
}

/**
 * Remove a secret.
 */
export function removeSecret(config, agentName, key) {
  const settings = getSettingsRaw(config, agentName);
  if (!settings || !settings.secrets) return;
  delete settings.secrets[key];
  writeSettings(config, agentName, settings);
}

/**
 * Replace network rules.
 */
export function updateNetworkRules(config, agentName, rules) {
  const settings = getSettingsRaw(config, agentName) || { env: {}, secrets: {}, network: [] };
  settings.network = rules;
  writeSettings(config, agentName, settings);
}

// Validation helpers

const SECRET_KEY_RE = /^[A-Z][A-Z0-9_]*$/;

export function validateSecretKey(key) {
  if (!SECRET_KEY_RE.test(key)) {
    return `Invalid secret key "${key}": must match ${SECRET_KEY_RE}`;
  }
  return null;
}

export function validateNetworkRules(rules) {
  if (!Array.isArray(rules)) return 'Network rules must be an array';
  for (let i = 0; i < rules.length; i++) {
    const rule = rules[i];
    if (!rule.action || !['allow', 'deny'].includes(rule.action)) {
      return `Rule ${i}: action must be "allow" or "deny"`;
    }
    if (!rule.host || typeof rule.host !== 'string') {
      return `Rule ${i}: host is required`;
    }
  }
  return null;
}
