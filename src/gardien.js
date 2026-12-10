/**
 * 🛡️ Gardien du Discord : résumé quotidien pour le staff, calculé par Kensei.
 *
 * Chaque matin (9 h, heure de Paris), un résumé de la veille part dans 🛡️┃staff :
 *  - nombre de messages par salon public et nombre de membres actifs (des chiffres, pas de noms) ;
 *  - questions restées sans réponse depuis plus de 24 h (lien, pseudo en texte simple, court extrait), pour que le staff y réponde.
 *
 * Confidentialité : rien ne quitte Discord ni le VPS. Seuls les salons publics des membres sont suivis
 * (jamais tickets, staff, logs, cachot, KENSEI LAB, messages privés, ni 🤖┃commandes). Un message supprimé est oublié.
 * Le résumé n'affiche aucun identifiant Discord : pseudo en texte, sans mention (l'identifiant reste en base locale,
 * seulement pour reconnaître une réponse).
 * Les questions sont oubliées après 7 jours, les compteurs après 2 jours.
 *
 * Une « question » : message d'au moins 12 caractères qui contient « ? », hors fil.
 * Elle est « répondue » si un autre membre y répond (Répondre) ou mentionne son auteur dans le même salon.
 */
const { EmbedBuilder, Events } = require('discord.js');
const { db, save } = require('./store');

const REPORT_HOUR = 9;
const UNANSWERED_MS = 24 * 3600_000;
const KEEP_QUESTIONS_MS = 7 * 24 * 3600_000;
const MAX_QUESTIONS = 500;
const MAX_LISTED = 10;
const EXCLUDED_KEYS = new Set(['bot_commands']); // commandes du bot : du bruit, pas de la discussion

const state = () => (db.gardien ??= { days: {}, questions: [], lastReport: null });

/** Date du jour à Paris, AAAA-MM-JJ. */
const parisDay = (t = Date.now()) => new Date(t).toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });
const parisHour = (t = Date.now()) => Number(new Date(t).toLocaleString('fr-FR', { hour: '2-digit', hour12: false, timeZone: 'Europe/Paris' }).slice(0, 2)) % 24;

/** Noms des salons suivis : salons texte où les membres écrivent (access 'members'), noms anciens compris. */
function trackedNames() {
  const { config } = require('./shared');
  const names = new Set();
  for (const cat of config.categories) {
    for (const ch of cat.channels) {
      if (ch.type !== 'text' || ch.access !== 'members' || EXCLUDED_KEYS.has(ch.key)) continue;
      names.add(ch.name);
      for (const n of ch.formerNames ?? []) names.add(n);
    }
  }
  return names;
}
let names = null;
const isTracked = (channel) => !!channel && !channel.isThread?.() && (names ??= trackedNames()).has(channel.name);

/** Pseudo affiché en texte simple (pas de mention ni d'identifiant dans le résumé). */
const pseudo = (message) =>
  String(message.member?.displayName ?? message.author?.globalName ?? message.author?.username ?? 'un membre')
    .replace(/[\\*_~`|>[\]()<@#]/g, '')
    .slice(0, 32) || 'un membre';

const isQuestion = (content) => typeof content === 'string' && content.trim().length >= 12 && content.includes('?');

/** Un message dans un salon suivi : compteurs du jour, nouvelle question, ou réponse à une question. */
function onMessage(message, now = Date.now()) {
  if (message.author?.bot || !isTracked(message.channel)) return;
  const s = state();
  const day = (s.days[parisDay(now)] ??= { counts: {}, authors: [] });
  day.counts[message.channelId] = (day.counts[message.channelId] ?? 0) + 1;
  if (!day.authors.includes(message.author.id)) day.authors.push(message.author.id);

  // Réponse : « Répondre » à la question, ou mention de son auteur, par quelqu'un d'autre, dans le même salon
  const refId = message.reference?.messageId;
  for (const q of s.questions) {
    if (q.answered || q.channelId !== message.channelId || q.authorId === message.author.id) continue;
    if (q.id === refId || message.mentions?.users?.has?.(q.authorId)) q.answered = true;
  }

  if (isQuestion(message.content)) {
    s.questions.push({ id: message.id, channelId: message.channelId, authorId: message.author.id, author: pseudo(message), at: now, excerpt: message.content.trim().replace(/\s+/g, ' ').slice(0, 120), answered: false, reported: false });
    if (s.questions.length > MAX_QUESTIONS) s.questions.splice(0, s.questions.length - MAX_QUESTIONS);
  }
  // Pas de save() à chaque message : la sauvegarde groupée de store.js s'en charge
}

/** Message supprimé : la question disparaît du suivi. */
function onDelete(messageId) {
  const s = state();
  const before = s.questions.length;
  s.questions = s.questions.filter((q) => q.id !== messageId);
  if (s.questions.length !== before) save();
}

/** Questions à signaler : sans réponse depuis plus de 24 h, jamais signalées. */
function unanswered(now = Date.now()) {
  return state().questions.filter((q) => !q.answered && !q.reported && now - q.at >= UNANSWERED_MS);
}

/** Contenu du résumé (fonction pure, testée). */
function buildReport(guildId, day, now = Date.now()) {
  const s = state();
  const stats = s.days[day] ?? { counts: {}, authors: [] };
  const total = Object.values(stats.counts).reduce((a, b) => a + b, 0);
  const perChannel = Object.entries(stats.counts).sort((a, b) => b[1] - a[1]).map(([id, n]) => `<#${id}> : **${n}**`);
  const open = unanswered(now);
  const listed = open.slice(0, MAX_LISTED).map((q) => {
    const hours = Math.floor((now - q.at) / 3600_000);
    const excerpt = q.excerpt.replace(/[[\]]/g, '');
    return `• [${excerpt}](https://discord.com/channels/${guildId}/${q.channelId}/${q.id}) — ${q.author ?? 'un membre'} dans <#${q.channelId}>, il y a ${hours} h`;
  });
  const lines = [
    `**${total}** message${total > 1 ? 's' : ''} de **${stats.authors.length}** membre${stats.authors.length > 1 ? 's' : ''} actif${stats.authors.length > 1 ? 's' : ''}.`,
    perChannel.length ? perChannel.join(' · ') : '_Aucun message dans les salons publics._',
    '',
    open.length ? `❓ **Questions sans réponse depuis plus de 24 h (${open.length})**\n${listed.join('\n')}${open.length > MAX_LISTED ? `\n… et ${open.length - MAX_LISTED} autre(s).` : ''}` : '✅ Aucune question sans réponse.',
  ];
  return { day, total, questions: open, description: lines.join('\n').slice(0, 4000) };
}

function formatDay(day) {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
}

/** Publie le résumé de la veille dans 🛡️┃staff, une fois par jour à partir de 9 h. */
async function check(guild, now = Date.now()) {
  const s = state();
  const today = parisDay(now);
  if (parisHour(now) < REPORT_HOUR || s.lastReport === today) return false;
  const { BRAND_COLOR, findChannel } = require('./shared');
  const channel = findChannel(guild, 'mod_chat');
  if (!channel) return false;
  const yesterday = parisDay(now - 24 * 3600_000);
  const report = buildReport(guild.id, yesterday, now);
  s.lastReport = today; // avant l'envoi : jamais deux résumés le même jour
  for (const q of report.questions) q.reported = true;
  // Ménage : compteurs de plus de 2 jours, questions de plus de 7 jours
  for (const d of Object.keys(s.days)) if (d !== today && d !== yesterday) delete s.days[d];
  s.questions = s.questions.filter((q) => now - q.at < KEEP_QUESTIONS_MS);
  save();
  await channel.send({
    embeds: [
      new EmbedBuilder()
        .setColor(BRAND_COLOR)
        .setTitle(`🛡️ Gardien — ${formatDay(yesterday)}`)
        .setDescription(report.description)
        .setFooter({ text: 'Calculé par Kensei : rien ne quitte Discord. Salons publics uniquement.' }),
    ],
    allowedMentions: { parse: [] },
  });
  return true;
}

function register(client, guildId) {
  client.on(Events.MessageCreate, (m) => {
    if (m.guild?.id !== guildId) return;
    try {
      onMessage(m);
    } catch (e) {
      console.error('Gardien :', e.message);
    }
  });
  client.on(Events.MessageDelete, (m) => m.guildId === guildId && onDelete(m.id));
  client.on(Events.MessageBulkDelete, (msgs) => msgs.forEach((m) => m.guildId === guildId && onDelete(m.id)));
}

function start(guild) {
  // Premier démarrage : pas de résumé d'une journée sans données, le premier part demain à 9 h
  if (!state().lastReport) {
    state().lastReport = parisDay();
    save();
  }
  require('./guardian').every('gardien', 'Résumé Gardien', 15 * 60_000, () => check(guild).catch((e) => console.error('Gardien :', e.message)));
}

module.exports = { register, start, onMessage, onDelete, unanswered, buildReport, check, isQuestion, parisDay, state };
