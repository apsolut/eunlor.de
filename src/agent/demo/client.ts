import WebSocket from 'ws';

export async function talkToDemoAgent(url: string, userText: string, timeoutMs = 4000): Promise<string> {
  const ws = new WebSocket(url);
  const reply = new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('demo agent timed out')), timeoutMs);
    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(String(raw)) as { event?: string; text?: string };
        if (msg.event === 'assistant' && msg.text) {
          clearTimeout(timer);
          resolve(msg.text);
        }
      } catch {
        /* ignore */
      }
    });
    ws.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', reject);
  });
  ws.send(JSON.stringify({ text: userText }));
  try {
    return await reply;
  } finally {
    ws.close();
  }
}
