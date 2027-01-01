/**
 * Masque les secrets (tokens, clés) avant qu'un texte ne parte dans un log, un fichier ou un salon Discord.
 * Les jetons qui changent pendant que le bot tourne (jetons Twitch renouvelés) s'ajoutent avec addSecret().
 */
const SECRET_VARS = [
  'DISCORD_TOKEN',
  'DISCORD_CLIENT_SECRET',
  'TWITCH_CLIENT_SECRET',
  'TWITCH_CLIENT_ID',
  'TWITCH_BOT_TOKEN',
  'TWITCH_ACCESS_TOKEN',
  'TWITCH_REFRESH_TOKEN',
  'BOT_OAUTH_TOKEN',
];
const TOKEN_RE = /[MNO][A-Za-z\d_-]{23,28}\.[\w-]{6,7}\.[\w-]{27,}/g; // forme d'un token de bot Discord
const OAUTH_RE = /oauth:[a-z0-9]{10,}/gi;
const BEARER_RE = /\bbearer\s+[a-z0-9._~+\/=\-]{8,}/gi;
const SECRET_FIELD_RE = /(\b(?:access_token|refresh_token|client_secret|authorization|password|discord_token|api_key)\b[\"']?\s*[:=]\s*)(?:\"[^\"\r\n]*\"|'[^'\r\n]*'|[^\s,}\]]+)/gi; // jeton de chat Twitch
const extra = new Set();

/** Ajoute un secret à masquer (ex. un jeton Twitch tout juste renouvelé). */
function addSecret(value) {
  const v = String(value ?? '').replace(/^oauth:/i, '');
  if (v.length >= 8) extra.add(v);
  if (extra.size > 50) extra.delete(extra.values().next().value);
}

function redact(text) {
  let out = String(text ?? '');
  for (const name of SECRET_VARS) {
    const v = String(process.env[name] ?? '').replace(/^oauth:/i, '');
    if (v && v.length >= 8) out = out.split(v).join(`[${name} masqué]`);
  }
  for (const v of extra) out = out.split(v).join('[jeton masqué]');
  return out.replace(TOKEN_RE, '[token masqué]').replace(OAUTH_RE, 'oauth:[masqué]').replace(BEARER_RE, 'Bearer [masqué]').replace(SECRET_FIELD_RE, '$1[masqué]');
}

module.exports = { redact, addSecret };
