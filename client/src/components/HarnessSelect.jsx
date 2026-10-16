import React, { useState, useEffect } from 'react';
import { fetchJson } from '../api.js';

export const HARNESS_LABELS = { 'claude-code': 'Claude Code', codex: 'Codex', 'letta-code': 'Letta Code', goose: 'Goose', script: 'Script' };
export const harnessLabel = (type) => HARNESS_LABELS[type] || type;

export default function HarnessSelect({ agentName }) {
  const [harness, setHarness] = useState(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  function load() {
    fetchJson(`/api/agents/${agentName}/harness`).then(data => {
      if (data.ok) setHarness(data);
    }).catch(() => {});
  }

  useEffect(load, [agentName]);

  async function select(e) {
    const type = e.target.value;
    setSaving(true);
    setMessage('');
    const res = await fetchJson(`/api/agents/${agentName}/harness`, {
      method: 'POST',
      body: JSON.stringify({ type }),
    });
    setSaving(false);
    if (res.ok) {
      setHarness(prev => ({ ...prev, ...res }));
      setMessage(`Next cycle runs on ${harnessLabel(res.selected)}`);
    } else {
      setMessage(`Error: ${res.error}`);
    }
  }

  if (!harness) return <span className="loading">Loading harness...</span>;

  const authByType = Object.fromEntries((harness.auth || []).map(a => [a.type, a.loggedIn]));

  return (
    <div className="harness-select">
      {harness.switchable ? (
        <select value={harness.selected} onChange={select} disabled={saving}>
          {harness.types.map(t => (
            <option key={t} value={t}>
              {harnessLabel(t)}{t === harness.defaultType ? ' (default)' : ''}
            </option>
          ))}
        </select>
      ) : (
        <span>{harnessLabel(harness.selected)}</span>
      )}
      <div className="harness-auth">
        {harness.types.map(t => (
          <span key={t}>
            <span className={`status-dot ${harness.auth === null ? 'partial' : authByType[t] ? 'running' : 'stopped'}`} />
            {harnessLabel(t)}: {harness.auth === null ? 'unknown (portal unreachable)' : authByType[t] ? 'logged in' : 'not logged in'}
          </span>
        ))}
      </div>
      <div className="cron-info">
        {message || (harness.switchable
          ? 'Takes effect at the next cycle start; a running cycle finishes on its current harness.'
          : harness.types.length > 1
            ? 'This agent’s wrapper script picks the harness per work item.'
            : 'Add more harness.types to portal.config.json to make this switchable.')}
      </div>
    </div>
  );
}
