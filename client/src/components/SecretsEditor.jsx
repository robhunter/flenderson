import React, { useState, useEffect } from 'react';
import { fetchJson } from '../api.js';

export default function SecretsEditor({ agentName }) {
  const [settings, setSettings] = useState(null);
  const [rawSecrets, setRawSecrets] = useState({});
  const [rawHosts, setRawHosts] = useState({});
  const [revealed, setRevealed] = useState({});
  const [loading, setLoading] = useState(true);
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState('');

  useEffect(() => {
    loadSettings();
  }, [agentName]);

  async function loadSettings() {
    setLoading(true);
    const [masked, raw] = await Promise.all([
      fetchJson(`/api/agents/${agentName}/secrets`),
      fetchJson(`/api/agents/${agentName}/secrets?reveal=true`),
    ]);
    if (masked.ok) {
      setSettings(masked.settings);
      const hosts = {};
      for (const [k, v] of Object.entries(masked.settings.secrets || {})) {
        hosts[k] = (v.hosts || []).join(', ');
      }
      setRawHosts(hosts);
    }
    if (raw.ok) setRawSecrets(raw.settings.secrets || {});
    setLoading(false);
    setDirty(false);
    setApplied(true);
  }

  async function save() {
    // Reconstruct full settings with real secret values
    const fullSettings = {
      env: settings.env,
      secrets: {},
      network: settings.network,
    };
    for (const [key, entry] of Object.entries(settings.secrets)) {
      fullSettings.secrets[key] = {
        value: rawSecrets[key]?.value || entry.value,
        hosts: (rawHosts[key] || '').split(',').map(h => h.trim()).filter(Boolean),
      };
    }
    const res = await fetchJson(`/api/agents/${agentName}/secrets`, {
      method: 'PUT',
      body: JSON.stringify({ settings: fullSettings }),
    });
    if (!res.ok) {
      setStatus(`Error: ${res.error}`);
      return;
    }

    // Apply immediately — restart mitmproxy + agent to pick up changes
    setStatus('Restarting agent...');
    const applyRes = await fetchJson(`/api/agents/${agentName}/secrets/apply`, { method: 'POST' });
    if (applyRes.ok) {
      setStatus('Saved and applied');
      setDirty(false);
      await loadSettings();
    } else {
      setStatus(`Saved, but apply failed: ${applyRes.error}`);
      setDirty(false);
      await loadSettings();
    }
  }

  function updateEnv(key, value) {
    setSettings(s => ({ ...s, env: { ...s.env, [key]: value } }));
    setDirty(true);
  }

  function removeEnv(key) {
    setSettings(s => {
      const env = { ...s.env };
      delete env[key];
      return { ...s, env };
    });
    setDirty(true);
  }

  function addEnv() {
    const key = prompt('Env var name:');
    if (!key) return;
    updateEnv(key, '');
  }

  function updateSecretHosts(key, hostsStr) {
    setRawHosts(r => ({ ...r, [key]: hostsStr }));
    setDirty(true);
  }

  function updateSecretValue(key, value) {
    setRawSecrets(r => ({ ...r, [key]: { ...r[key], value } }));
    setDirty(true);
  }

  function removeSecretEntry(key) {
    setSettings(s => {
      const secrets = { ...s.secrets };
      delete secrets[key];
      return { ...s, secrets };
    });
    setRawSecrets(r => {
      const copy = { ...r };
      delete copy[key];
      return copy;
    });
    setRawHosts(r => {
      const copy = { ...r };
      delete copy[key];
      return copy;
    });
    setDirty(true);
  }

  function addSecret() {
    const key = prompt('Secret name (e.g. API_KEY):');
    if (!key) return;
    setSettings(s => ({
      ...s,
      secrets: { ...s.secrets, [key]: { value: '****', hosts: [] } },
    }));
    setRawSecrets(r => ({ ...r, [key]: { value: '', hosts: [] } }));
    setRawHosts(r => ({ ...r, [key]: '' }));
    setDirty(true);
  }

  function toggleReveal(key) {
    setRevealed(r => ({ ...r, [key]: !r[key] }));
  }

  function updateNetworkRule(idx, field, value) {
    setSettings(s => {
      const network = [...s.network];
      network[idx] = { ...network[idx], [field]: value };
      return { ...s, network };
    });
    setDirty(true);
  }

  function removeNetworkRule(idx) {
    setSettings(s => ({
      ...s,
      network: s.network.filter((_, i) => i !== idx),
    }));
    setDirty(true);
  }

  function addNetworkRule() {
    setSettings(s => ({
      ...s,
      network: [...(s.network || []), { action: 'allow', host: '*' }],
    }));
    setDirty(true);
  }

  if (loading) return <div className="loading">Loading secrets...</div>;
  if (!settings) return <div className="error-msg">No secrets file found for this agent</div>;

  return (
    <div>
      {/* Env Vars */}
      <div className="secrets-section">
        <h3>Environment Variables</h3>
        <table className="secrets-table">
          <thead>
            <tr><th>Key</th><th>Value</th><th></th></tr>
          </thead>
          <tbody>
            {Object.entries(settings.env || {}).map(([key, value]) => (
              <tr key={key}>
                <td><code>{key}</code></td>
                <td>
                  <input
                    value={value}
                    onChange={e => updateEnv(key, e.target.value)}
                  />
                </td>
                <td><button className="btn btn-sm btn-danger" onClick={() => removeEnv(key)}>Remove</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        <button className="btn btn-sm" onClick={addEnv} style={{ marginTop: 8 }}>Add env var</button>
      </div>

      {/* Secrets */}
      <div className="secrets-section">
        <h3>Secrets</h3>
        <table className="secrets-table">
          <thead>
            <tr><th>Key</th><th>Value</th><th>Hosts</th><th></th></tr>
          </thead>
          <tbody>
            {Object.entries(settings.secrets || {}).map(([key, entry]) => (
              <tr key={key}>
                <td><code>{key}</code></td>
                <td>
                  <div className="secret-value-cell">
                    {revealed[key] ? (
                      <input
                        className="secret-value"
                        value={rawSecrets[key]?.value || ''}
                        onChange={e => updateSecretValue(key, e.target.value)}
                      />
                    ) : (
                      <span className="secret-value">{entry.value}</span>
                    )}
                    <button className="eye-btn" onClick={() => toggleReveal(key)}>
                      {revealed[key] ? '🙈' : '👁'}
                    </button>
                  </div>
                </td>
                <td>
                  <input
                    value={rawHosts[key] ?? (entry.hosts || []).join(', ')}
                    onChange={e => updateSecretHosts(key, e.target.value)}
                    placeholder="github.com, *.github.com"
                  />
                </td>
                <td><button className="btn btn-sm btn-danger" onClick={() => removeSecretEntry(key)}>Remove</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        <button className="btn btn-sm" onClick={addSecret} style={{ marginTop: 8 }}>Add secret</button>
      </div>

      {/* Network Rules */}
      <div className="secrets-section">
        <h3>Network Rules</h3>
        {(settings.network || []).map((rule, idx) => (
          <div key={idx} className="network-rule">
            <select value={rule.action} onChange={e => updateNetworkRule(idx, 'action', e.target.value)}>
              <option value="allow">allow</option>
              <option value="deny">deny</option>
            </select>
            <input
              value={rule.host}
              onChange={e => updateNetworkRule(idx, 'host', e.target.value)}
              placeholder="*.example.com"
              style={{ flex: 1 }}
            />
            <button className="btn btn-sm btn-danger" onClick={() => removeNetworkRule(idx)}>Remove</button>
          </div>
        ))}
        <button className="btn btn-sm" onClick={addNetworkRule} style={{ marginTop: 8 }}>Add rule</button>
      </div>

      {/* Actions */}
      <div className="secrets-actions">
        <button className="btn btn-primary" onClick={save} disabled={!dirty}>Save</button>
        {status && (
          <span className={`secrets-status ${dirty ? 'unsaved' : 'saved'}`}>{status}</span>
        )}
      </div>
    </div>
  );
}
