import { Agent, request } from 'node:http';

export function localChat(path, { method = 'GET', token, body, port = process.env.OFFICE_PORT ?? '4399' } = {}) {
  if (!/^\d+$/.test(String(port)) || Number(port) < 1024 || Number(port) > 65535 ||
      !path.startsWith('/api/chat/')) throw Error('Invalid loopback request.');
  const data = body === undefined ? undefined : JSON.stringify(body);
  const agent = new Agent({ keepAlive: false });
  return new Promise((resolve, reject) => {
    const headers = {};
    if (token) headers.Authorization = 'Bearer ' + token;
    if (data) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(data);
    }
    const call = request({ hostname: '127.0.0.1', port, path, method, headers, agent }, response => {
      const parts = [];
      let size = 0;
      response.on('data', chunk => {
        size += chunk.length;
        if (size > 1024 * 1024) response.destroy(Error('Local response too large.'));
        else parts.push(chunk);
      });
      response.on('error', reject);
      response.on('end', () => {
        try { resolve({ status: response.statusCode, data: JSON.parse(Buffer.concat(parts)) }); }
        catch { reject(Error('Unexpected local response.')); }
      });
    });
    call.setTimeout(5000, () => call.destroy(Error('Loopback request timed out.')));
    call.on('error', reject);
    call.end(data);
  }).finally(() => agent.destroy());
}

export function checked(reply) {
  if (reply.status >= 400) throw Error('HTTP ' + reply.status + ' ' + (reply.data.error ?? 'request_failed'));
  return reply.data;
}
