import React, { useState, useEffect, useCallback } from 'react';
import AgentCard from '../components/AgentCard.jsx';
import { fetchJson } from '../api.js';
import { harnessLabel } from '../components/HarnessSelect.jsx';

export default function Dashboard() {
  const [agents, setAgents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [harnessMsg, setHarnessMsg] = useState('');

  const loadAgents = useCallback(async () => {
    try {
      const data = await fetchJson('/api/agents');
      if (data.ok) {
        setAgents(data.agents);
        setError(null);
      } else {
        setError(data.error);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAgents();
    const interval = setInterval(loadAgents, 30000);
    return () => clearInterval(interval);
  }, [loadAgents]);

  // Fleet-wide switch, for when one provider runs out of tokens.
  async function switchAll(type) {
    setHarnessMsg(`Switching to ${harnessLabel(type)}...`);
    const res = await fetchJson('/api/agents/harness', {
      method: 'POST',
      body: JSON.stringify({ type }),
    });
    const names = (res.results || []).filter(r => r.ok).map(r => r.agent);
    const failed = (res.results || []).filter(r => !r.ok);
    setHarnessMsg(failed.length
      ? `Failed: ${failed.map(r => `${r.agent} (${r.error})`).join(', ')}`
      : `${names.length ? names.join(', ') : 'No agents'} will run on ${harnessLabel(type)} from the next cycle`);
    loadAgents();
  }

  if (loading) return <div className="loading">Loading agents...</div>;
  if (error) return <div className="error-msg">Error: {error}</div>;

  const switchable = agents.filter(a => a.harness?.switchable);
  const fleetTypes = [...new Set(switchable.flatMap(a => a.harness.types))];

  return (
    <div>
      {switchable.length > 0 && (
        <div className="harness-bar">
          <span>Switch all switchable agents to</span>
          {fleetTypes.map(t => (
            <button key={t} className="btn btn-sm" onClick={() => switchAll(t)}>
              {harnessLabel(t)}
            </button>
          ))}
          {harnessMsg && <span className="cron-info">{harnessMsg}</span>}
        </div>
      )}
      <div className="agent-grid">
        {agents.map(agent => (
          <AgentCard key={agent.name} agent={agent} onRefresh={loadAgents} />
        ))}
      </div>
    </div>
  );
}
