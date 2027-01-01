/** Download only Discord-hosted images, with no redirects and a bounded response. */
const HOSTS = new Set(['cdn.discordapp.com', 'media.discordapp.net', 'cdn.discordapp.net']);
function discordImageUrl(value) {
  try {
    const u = new URL(value);
    if (u.protocol !== 'https:' || !HOSTS.has(u.hostname) || u.username || u.password || u.port) return null;
    return u.href;
  } catch { return null; }
}
function sniff(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (buf.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return 'image/png';
  if (buf[0] === 255 && buf[1] === 216 && buf[2] === 255) return 'image/jpeg';
  if (['GIF87a', 'GIF89a'].includes(buf.toString('ascii', 0, 6))) return 'image/gif';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}
async function downloadImage(value, max, request = fetch) {
  const url = discordImageUrl(value);
  if (!url) throw new Error('Utilise un lien HTTPS d’une image hébergée sur Discord.');
  const res = await request(url, { signal: AbortSignal.timeout(15_000), redirect: 'error' });
  if (!res.ok || !res.body || res.redirected) throw new Error('Impossible de lire l’image.');
  const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  const length = res.headers.get('content-length');
  if (!['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif', 'application/octet-stream'].includes(type)) {
    await res.body.cancel(); throw new Error('Format d’image non autorisé.');
  }
  if (length != null && (!/^\d+$/.test(length) || Number(length) > max)) {
    await res.body.cancel(); throw new Error('Image trop volumineuse.');
  }
  const reader = res.body.getReader();
  const chunks = []; let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) { await reader.cancel(); throw new Error('Image trop volumineuse.'); }
      chunks.push(Buffer.from(value));
    }
  } finally { reader.releaseLock(); }
  const data = Buffer.concat(chunks);
  if (!sniff(data)) throw new Error('Format d’image non autorisé.');
  return data;
}
module.exports = { discordImageUrl, downloadImage };
