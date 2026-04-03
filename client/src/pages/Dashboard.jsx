import React, { useState, useEffect, useCallback } from 'react';
import AgentCard from '../components/AgentCard.jsx';
import { fetchJson } from '../api.js';

export default function Dashboard() {
  const [agents, setAgents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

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

  if (loading) return <div className="loading">Loading agents...</div>;
  if (error) return <div className="error-msg">Error: {error}</div>;

  return (
    <div className="agent-grid">
      {agents.map(agent => (
        <AgentCard key={agent.name} agent={agent} onRefresh={loadAgents} />
      ))}
    </div>
  );
}
