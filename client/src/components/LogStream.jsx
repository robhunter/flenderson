import React, { useState, useEffect, useRef } from 'react';
import { connectSSE } from '../api.js';

export default function LogStream({ agentName }) {
  const [lines, setLines] = useState([]);
  const [connected, setConnected] = useState(false);
  const [tail, setTail] = useState('100');
  const [service, setService] = useState('');
  const logRef = useRef(null);
  const cleanupRef = useRef(null);
  const autoScrollRef = useRef(true);

  function connect() {
    if (cleanupRef.current) cleanupRef.current();
    setLines([]);
    setConnected(true);

    const params = new URLSearchParams();
    if (tail) params.set('tail', tail);
    if (service) params.set('service', service);

    cleanupRef.current = connectSSE(
      `/api/agents/${agentName}/logs?${params}`,
      {
        onData: (data) => {
          setLines(prev => [...prev, data]);
        },
        onDone: () => setConnected(false),
        onError: () => setConnected(false),
      }
    );
  }

  function disconnect() {
    if (cleanupRef.current) cleanupRef.current();
    cleanupRef.current = null;
    setConnected(false);
  }

  useEffect(() => () => { if (cleanupRef.current) cleanupRef.current(); }, []);

  useEffect(() => {
    if (autoScrollRef.current && logRef.current) {
      logRef.current.scrollTop = logRef.current.scrollHeight;
    }
  }, [lines]);

  function handleScroll() {
    if (!logRef.current) return;
    const { scrollTop, scrollHeight, clientHeight } = logRef.current;
    autoScrollRef.current = scrollHeight - scrollTop - clientHeight < 50;
  }

  return (
    <div>
      <div className="log-controls">
        <select value={tail} onChange={e => setTail(e.target.value)}>
          <option value="50">50 lines</option>
          <option value="100">100 lines</option>
          <option value="500">500 lines</option>
        </select>
        <select value={service} onChange={e => setService(e.target.value)}>
          <option value="">All services</option>
          <option value="agent">agent</option>
          <option value="mitmproxy">mitmproxy</option>
          <option value="wg-client">wg-client</option>
        </select>
        {!connected ? (
          <button className="btn btn-primary btn-sm" onClick={connect}>Connect</button>
        ) : (
          <button className="btn btn-danger btn-sm" onClick={disconnect}>Disconnect</button>
        )}
        <span className="cron-info">{lines.length} lines</span>
      </div>
      <div className="log-viewer" ref={logRef} onScroll={handleScroll}>
        {lines.map((line, i) => (
          <div key={i} className={`log-line ${line.source}`}>{line.line}</div>
        ))}
        {lines.length === 0 && !connected && (
          <div className="log-line" style={{ color: '#8b949e' }}>Click Connect to stream logs</div>
        )}
      </div>
    </div>
  );
}
