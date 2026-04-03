const BASE = '';

export async function fetchJson(path, opts = {}) {
  const res = await fetch(`${BASE}${path}`, {
    headers: { 'Content-Type': 'application/json', ...opts.headers },
    ...opts,
  });
  return res.json();
}

export function connectSSE(path, { onData, onDone, onError, method = 'GET', body } = {}) {
  if (method === 'GET') {
    const es = new EventSource(`${BASE}${path}`);
    es.onmessage = (e) => onData?.(JSON.parse(e.data));
    es.addEventListener('done', (e) => {
      onDone?.(JSON.parse(e.data));
      es.close();
    });
    es.onerror = () => {
      onError?.('Connection lost');
      es.close();
    };
    return () => es.close();
  }

  // POST SSE — use fetch with streaming reader
  const controller = new AbortController();
  (async () => {
    try {
      const res = await fetch(`${BASE}${path}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop();
        for (const line of lines) {
          if (line.startsWith('data: ')) {
            const data = JSON.parse(line.slice(6));
            onData?.(data);
          } else if (line.startsWith('event: done')) {
            // next data line is the done payload — handled by the data parser
          }
        }
      }
      // Process remaining buffer
      if (buffer.startsWith('data: ')) {
        onDone?.(JSON.parse(buffer.slice(6)));
      }
    } catch (err) {
      if (err.name !== 'AbortError') onError?.(err.message);
    }
  })();

  return () => controller.abort();
}
