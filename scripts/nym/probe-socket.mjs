import dc from 'node:diagnostics_channel';

dc.subscribe('net.client.socket', (msg) => {
  const s = msg.socket;
  const dump = {};
  for (const k of ['host', 'hostname', 'servername', 'remoteAddress', 'remoteFamily', 'remotePort', 'localAddress', 'connecting', 'pending', 'readyState']) {
    try { dump[k] = s?.[k]; } catch {}
  }
  const own = s ? Object.keys(s).slice(0, 25) : [];
  console.log('SOCKET', JSON.stringify(dump), 'own=' + own.join(','));
  if (s && typeof s.on === 'function') {
    s.once('connect', () => console.log('  connected to', s.remoteAddress + ':' + s.remotePort));
  }
});

await fetch('https://api.ipify.org?format=json').then((r) => r.text()).then((t) => console.log('body', t));
await new Promise((r) => setTimeout(r, 300));
process.exit(0);
