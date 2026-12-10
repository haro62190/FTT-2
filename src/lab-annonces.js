/**
 * 📤 Annonces du KENSEI LAB, publiées par Kensei.
 *
 * Le Lab (autre compte Linux, autre application Discord) fait rédiger une annonce par ChatGPT ou Claude,
 * montre l'aperçu à Maxime dans #lab-validations et attend sa réaction ✅ (ou 📣 pour notifier).
 * Une fois validée, il dépose la demande dans une boîte d'envoi locale :
 *   /opt/kensei-lab/outbox/ann-<n>.json   → { v: 1, id, title, body, ping }
 * Kensei la publie dans 📡┃annonces avec sa mise en forme, puis répond :
 *   /opt/kensei-lab/outbox/ann-<n>.result.json → { id, ok, url } ou { id, ok: false, error }
 *
 * Garde-fous côté Kensei : fichier ordinaire (pas de lien) appartenant au compte du Lab et non modifiable
 * par les autres, taille et format contrôlés, @everyone / @here neutralisés, seul le rôle 📢 Notif Annonces
 * peut être notifié, chaque numéro n'est publié qu'une fois, 6 annonces par heure au plus, et chaque
 * publication est tracée dans les logs du staff. Sans boîte d'envoi (Lab absent), le module ne fait rien.
 */
const fs = require('fs');
const path = require('path');
const { EmbedBuilder } = require('discord.js');
const { db, save } = require('./store');

const OUTBOX = process.env.LAB_OUTBOX || '/opt/kensei-lab/outbox';
const POLL_MS = 10_000;
const MAX_PER_HOUR = 6;
const MAX_FILE = 16 * 1024;
const REQUEST_RE = /^ann-(\d{1,9})\.json$/;

const state = () => (db.labAnnonces ??= { published: [], recent: [] });
const neutralize = (s) => s.replace(/@(everyone|here)/gi, '@​$1');

const { O_RDONLY, O_WRONLY, O_CREAT, O_EXCL, O_NOFOLLOW, O_NONBLOCK } = fs.constants;

/** Lit et valide une demande. Renvoie { ok, request } ou { ok: false, error }. */
function readRequest(file, { expectedUid = null } = {}) {
  // Ouverture sans suivre de lien, puis contrôles et lecture sur le même descripteur :
  // le compte du Lab ne peut pas substituer un autre fichier entre le contrôle et la lecture.
  // O_NONBLOCK : un tube nommé (mkfifo) sans écrivain bloquerait l'ouverture, et tout Kensei avec ;
  // sans effet sur un fichier ordinaire. Le tube est ensuite refusé par le contrôle isFile().
  let fd;
  try {
    fd = fs.openSync(file, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
  } catch (e) {
    return { ok: false, error: e.code === 'ELOOP' ? 'pas un fichier ordinaire' : `illisible (${e.code})` };
  }
  let data;
  try {
    const st = fs.fstatSync(fd);
    if (!st.isFile()) return { ok: false, error: 'pas un fichier ordinaire' };
    if (st.size > MAX_FILE) return { ok: false, error: 'fichier trop gros' };
    if (st.mode & 0o022) return { ok: false, error: 'fichier modifiable par d\'autres comptes' };
    if (expectedUid !== null && st.uid !== expectedUid) return { ok: false, error: 'fichier qui n\'appartient pas au compte du Lab' };
    // Lecture bornée : un fichier agrandi après le fstat ne dépasse pas la limite.
    const buf = Buffer.alloc(MAX_FILE + 1);
    let n = 0;
    for (let r; n < buf.length && (r = fs.readSync(fd, buf, n, buf.length - n, null)) > 0; ) n += r;
    if (n > MAX_FILE) return { ok: false, error: 'fichier trop gros' };
    data = JSON.parse(buf.subarray(0, n).toString('utf8'));
  } catch {
    return { ok: false, error: 'JSON invalide' };
  } finally {
    fs.closeSync(fd);
  }
  const id = Number(REQUEST_RE.exec(path.basename(file))?.[1]);
  if (data?.v !== 1 || data.id !== id) return { ok: false, error: 'format inconnu' };
  if (typeof data.title !== 'string' || typeof data.body !== 'string' || typeof data.ping !== 'boolean') return { ok: false, error: 'champs invalides' };
  const title = neutralize(data.title.trim());
  const body = neutralize(data.body.trim());
  if (!title || !body || title.length > 256 || body.length > 4000) return { ok: false, error: 'titre ou texte vide ou trop long' };
  return { ok: true, request: { id, title, body, ping: data.ping } };
}

/** Limite de débit : true si une publication de plus est permise maintenant. */
function allowed(now = Date.now()) {
  const s = state();
  s.recent = s.recent.filter((t) => now - t < 3600_000);
  return s.recent.length < MAX_PER_HOUR;
}

function writeResult(id, result) {
  const file = path.join(OUTBOX, `ann-${id}.result.json`);
  const tmp = `${file}.tmp`;
  // Le dossier appartient au compte du Lab : un lien placé à l'avance sur le .tmp ne doit pas faire
  // écrire Kensei ailleurs. On l'efface (rm retire le lien, pas sa cible), puis création exclusive sans
  // suivre de lien ; rename remplace la cible finale elle-même, même si c'était un lien.
  fs.rmSync(tmp, { force: true });
  const fd = fs.openSync(tmp, O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW, 0o644);
  try {
    fs.writeSync(fd, JSON.stringify({ id, ...result }));
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmp, file);
}

async function publish(guild, { id, title, body, ping }) {
  const { findChannel, findRole, BRAND_COLOR } = require('./shared');
  const channel = findChannel(guild, 'announcements');
  if (!channel) return { ok: false, error: 'salon 📡┃annonces introuvable' };
  const role = ping ? findRole(guild, 'notif_news') : null;
  if (ping && !role) return { ok: false, error: 'rôle 📢 Notif Annonces introuvable' };
  const embed = new EmbedBuilder().setColor(BRAND_COLOR).setTitle(title).setDescription(body).setFooter({ text: 'KENSEI LAB' }).setTimestamp();
  const sent = await channel.send({ content: role ? `${role}` : undefined, embeds: [embed], allowedMentions: { parse: [], roles: role ? [role.id] : [] } });
  const s = state();
  s.published.push(id);
  s.published = s.published.slice(-500);
  s.recent.push(Date.now());
  save();
  const logs = findChannel(guild, 'mod_logs');
  logs?.send({
    embeds: [new EmbedBuilder().setColor(BRAND_COLOR).setTitle('📤 Annonce du KENSEI LAB publiée').setDescription(`**${title}**\nValidée par Maxime dans le Lab${role ? ', avec notification' : ''}.\n${sent.url}`).setTimestamp()],
    allowedMentions: { parse: [] },
  }).catch(() => {});
  return { ok: true, url: sent.url };
}

let busy = false;
async function tick(guild) {
  if (busy) return;
  busy = true;
  try {
    let dirStat;
    try {
      dirStat = fs.statSync(OUTBOX);
    } catch {
      return; // pas de Lab sur cette machine
    }
    for (const name of fs.readdirSync(OUTBOX).filter((n) => REQUEST_RE.test(n)).sort()) {
      const file = path.join(OUTBOX, name);
      const id = Number(REQUEST_RE.exec(name)[1]);
      const checked = readRequest(file, { expectedUid: dirStat.uid });
      let result;
      if (!checked.ok) result = checked;
      else if (state().published.includes(id)) result = { ok: false, error: 'déjà publiée' };
      else if (!allowed()) continue; // on réessaiera plus tard
      else result = await publish(guild, checked.request).catch((e) => ({ ok: false, error: e.message }));
      if (!result.ok) console.error(`Annonce du Lab n°${id} refusée : ${result.error}`);
      else console.log(`📤 Annonce du Lab n°${id} publiée`);
      writeResult(id, result);
      fs.rmSync(file, { force: true });
    }
  } catch (e) {
    console.error('Annonces du Lab :', e.message);
  } finally {
    busy = false;
  }
}

function start(guild) {
  setInterval(() => tick(guild), POLL_MS).unref();
}

module.exports = { start, tick, readRequest, allowed, state, OUTBOX, MAX_PER_HOUR };
