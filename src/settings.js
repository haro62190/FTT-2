/**
 * Réglages modifiables à chaud (commandes /welcome, /moderation, /config et tableau de bord web).
 * Valeurs par défaut = config/server.js ; les modifications sont enregistrées dans la base SQLite.
 */
const { config } = require('./shared');
const { db, save } = require('./store');

const DEFAULTS = {
  welcome: {
    enabled: true,
    banner: true, // bannière en image (avatar, pseudo, numéro de membre)
    message: config.welcomeMessage,
  },
  goodbye: {
    enabled: true,
    message: config.goodbyeMessage ?? '🌑 **{username}** a quitté le dojo. Que ta lame reste affûtée, ronin.',
  },
  levels: {
    enabled: true,
    announce: true,
    banner: true, // bannière en image « Passage de niveau » (assets/levelup.jpg)
    // niveau -> ID de rôle (en plus des rôles `levelReward` de config/server.js)
    rewards: {},
    minLength: 3, // messages plus courts (« ok », « mdr ») : pas d'XP
    ignoreBotChannel: true, // pas d'XP dans 🤖┃commandes
    noXpChannels: [],
    // Bonus d'XP par rôle (le meilleur s'applique) ; « booster » = boost Nitro du serveur
    roleMultipliers: { vip: 1.25, sub: 1.25, booster: 1.25 },
    // Prime en ryō la première fois qu'un grade est atteint, et bonus de /daily par grade
    gradeBonus: { rank_ashigaru: 500, rank_samurai: 1500, rank_daimyo: 5000 },
    gradeDaily: { rank_ashigaru: 10, rank_samurai: 30, rank_daimyo: 75 },
  },
  security: {
    raidJoins: 8,
    raidWindowSec: 20,
    lockdownMinutes: 10,
    minAccountAgeDays: 0,
    spamMessages: 6,
    spamWindowSec: 5,
    spamMuteMinutes: 10,
    maxMentions: 5,
    blockInvites: true,
    antiNuke: true,
    antiRaid: true,
    antiSpam: true,
    raidAction: 'quarantine', // 'quarantine' (réversible) ou 'kick'
    raidQuarantineHours: 24,
    youngAccountDays: 7,
    youngRaidJoins: 5,
    blockUnknownBots: true,
    whitelist: [],
    ...config.security,
  },
  economy: { enabled: true, daily: 100, voicePerMinute: 2 },
  seasons: { enabled: true, rewards: [3000, 2000, 1000], weekly: true, weeklyReward: 750 },
  voiceXp: { enabled: true, xpPerMinute: 10 },
  hallOfFame: { emoji: '⚔️', threshold: 5 },
  verification: { captcha: true },
  birthdays: { enabled: true, gift: 500 },
  automod: { enabled: true, extraWords: [] },
  community: { motmReward: 2000, referralReward: 500 },
  notifications: {
    twitch: true,
    tiktok: true,
    youtube: true,
    clips: true,
    schedule: true,
  },
};

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
function merge(base, over) {
  if (!isObj(base) || !isObj(over)) return over === undefined ? base : over;
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) out[k] = merge(base[k], v);
  return out;
}

// Fusion mise en cache : recalculée seulement quand les réglages changent
let cache = null;
let cachedFrom = null;

/** Tous les réglages (défauts + modifications). */
function all() {
  if (!cache || cachedFrom !== db.settings) {
    cachedFrom = db.settings;
    cache = merge(DEFAULTS, db.settings ?? {});
  }
  return cache;
}
const invalidate = () => {
  cache = null;
};

// ───────── Mode maintenance ─────────
/** Maintenance en cours (ou null) : { active, modules: [clés], staffOnly, reason, since, until, by } */
function maintenance(now = Date.now()) {
  const m = all().maintenance;
  if (!m?.active) return null;
  if (m.until && now > m.until) return null; // terminée toute seule
  return m;
}
const maintenancePaths = () => {
  const m = maintenance();
  if (!m) return null;
  const paths = new Set();
  for (const key of m.modules ?? []) {
    const mod = MODULES.find((x) => x[0] === key);
    paths.add(mod ? mod[2] : `modules.${key}`);
  }
  return paths;
};

/** Lire un réglage : get('security.raidJoins') — un module en maintenance se lit comme coupé. */
function get(path) {
  const paths = path === 'maintenance' ? null : maintenancePaths();
  if (paths?.has(path)) return false;
  return path.split('.').reduce((o, k) => o?.[k], all());
}
/** Valeur enregistrée, sans tenir compte de la maintenance (pour les pages de réglages). */
const raw = (path) => path.split('.').reduce((o, k) => o?.[k], all());

// ───────── Historique des modifications (qui, quand, avant → après) ─────────
const { AsyncLocalStorage } = require('async_hooks');
const actorStore = new AsyncLocalStorage();
/** Exécute fn en notant l'auteur des réglages modifiés : withActor({ user, source: 'web' }, () => …) */
const withActor = (actor, fn) => actorStore.run(actor, fn);
const SENSITIVE = /secret|token|password|motdepasse|cookie/i;
const preview = (path, v) => {
  if (SENSITIVE.test(path)) return v === undefined || v === null || v === '' ? '(vide)' : '••••••';
  if (v === undefined) return '(défaut)';
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  return s.length > 160 ? `${s.slice(0, 159)}…` : s;
};
const KEEP_HISTORY = 500;
function journal(changes) {
  if (!changes.length) return;
  const actor = actorStore.getStore() ?? { user: 'Kensei', source: 'bot' };
  const list = (db.configHistory ??= []);
  const at = Date.now();
  // Plusieurs réglages du même formulaire = une seule entrée
  const last = list[0];
  if (last && last.user === actor.user && last.source === actor.source && at - last.at < 3000 && last.page === (actor.page ?? null)) {
    for (const c of changes) {
      const prev = last.changes.find((x) => x.path === c.path);
      if (prev) prev.after = c.after;
      else last.changes.push(c);
    }
    last.changes = last.changes.filter((x) => x.before !== x.after);
  } else {
    list.unshift({ at, user: String(actor.user ?? '?').slice(0, 64), source: actor.source ?? 'bot', page: actor.page ?? null, changes });
  }
  if (list.length > KEEP_HISTORY) list.length = KEEP_HISTORY;
}
/** Réglages « à plat » : { 'welcome.enabled': true, … } */
function flatten(o, prefix = '', out = {}) {
  for (const [k, v] of Object.entries(o ?? {})) {
    const p = prefix ? `${prefix}.${k}` : k;
    if (isObj(v) && Object.keys(v).length) flatten(v, p, out);
    else out[p] = v;
  }
  return out;
}
function diffSettings(before, after) {
  const a = flatten(before);
  const b = flatten(after);
  return [...new Set([...Object.keys(a), ...Object.keys(b)])]
    .map((path) => ({ path, before: preview(path, a[path]), after: preview(path, b[path]) }))
    .filter((c) => c.before !== c.after)
    .sort((x, y) => x.path.localeCompare(y.path));
}

/** Modifier un réglage : set('welcome.enabled', false) */
function set(path, value) {
  const keys = path.split('.');
  const before = raw(path);
  db.settings ??= {};
  let o = db.settings;
  for (const k of keys.slice(0, -1)) o = o[k] ??= {};
  o[keys.at(-1)] = value;
  invalidate();
  if (isObj(before) || isObj(value)) journal(diffSettings({ [path]: before }, { [path]: value }).map((c) => c));
  else if (preview(path, before) !== preview(path, value)) journal([{ path, before: preview(path, before), after: preview(path, value) }]);
  save();
}

/** Remettre des sections par défaut : reset(['security']) ; reset() = tout */
function reset(sections) {
  const before = structuredClone(db.settings ?? {});
  if (!sections) db.settings = {};
  else for (const k of sections) delete db.settings?.[k];
  invalidate();
  journal(diffSettings(before, db.settings ?? {}).map((c) => ({ ...c, after: c.after === '(défaut)' ? '(remis par défaut)' : c.after })));
  save();
}

/** Remplacer tous les réglages (restauration d'une sauvegarde). */
function replaceAll(settings) {
  journal(diffSettings(db.settings ?? {}, settings ?? {}));
  db.settings = settings ?? {};
  invalidate();
  save();
}

/** Interrupteurs de chaque module (page « Modules » du tableau de bord) : [clé, libellé, réglage, groupe] */
const MODULES = [
  ['welcome', '🏮 Message de bienvenue', 'welcome.enabled', 'Communauté'],
  ['goodbye', '🌑 Message de départ', 'goodbye.enabled', 'Communauté'],
  ['verification', '✅ Vérification anti-bot (règlement)', 'verification.captcha', 'Communauté'],
  ['levels', '⚔️ Niveaux et XP des messages', 'levels.enabled', 'Communauté'],
  ['voiceXp', '🎙️ XP et ryō en vocal', 'voiceXp.enabled', 'Communauté'],
  ['seasons', '🏆 Saisons du mois', 'seasons.enabled', 'Communauté'],
  ['weekly', '🔥 Pilier de la semaine', 'seasons.weekly', 'Communauté'],
  ['economy', '💰 Économie ryō', 'economy.enabled', 'Communauté'],
  ['quests', '📜 Quêtes quotidiennes et hebdomadaires', 'modules.quests', 'Communauté'],
  ['birthdays', '🎂 Anniversaires', 'birthdays.enabled', 'Communauté'],
  ['giveaways', '🎁 Giveaways', 'modules.giveaways', 'Communauté'],
  ['suggestions', '💡 Suggestions avec votes', 'modules.suggestions', 'Communauté'],
  ['hallOfFame', '🏯 Hall of Fame', 'modules.hallOfFame', 'Communauté'],
  ['gaming', '🎮 Profils joueurs, recherche et équipes', 'modules.gaming', 'Gaming'],
  ['tournaments', '🏆 Tournois', 'modules.tournaments', 'Gaming'],
  ['nights', '🌙 Soirées gaming et réservations', 'modules.nights', 'Gaming'],
  ['reminders', '⏰ Rappels des événements en MP', 'modules.reminders', 'Gaming'],
  ['reputation', '🙏 Réputation (/merci)', 'modules.reputation', 'Communauté'],
  ['referrals', '🤝 Parrainage', 'modules.referrals', 'Communauté'],
  ['motm', '🌟 Membre du mois', 'modules.motm', 'Communauté'],
  ['challenges', '🎯 Défis collectifs', 'modules.challenges', 'Communauté'],
  ['applications', '📝 Candidatures staff / streamer', 'modules.applications', 'Communauté'],
  ['rescue', '🛟 Copie quotidienne pour le serveur de secours', 'modules.rescue', 'Sécurité'],
  ['weeklyRecap', '📜 Récap hebdomadaire + rapport staff', 'modules.weeklyRecap', 'Automatisation'],
  ['reports', '🚩 Signalements suivis (/signaler)', 'modules.reports', 'Automatisation'],
  ['customCommands', '⌨️ Commandes personnalisées', 'modules.customCommands', 'Communauté'],
  ['tickets', '🎫 Tickets', 'modules.tickets', 'Serveur'],
  ['tempvoice', '🔊 Vocaux temporaires', 'modules.tempvoice', 'Serveur'],
  ['music', '🎵 Musique', 'modules.music', 'Serveur'],
  ['stats', '📊 Salons compteurs', 'modules.stats', 'Serveur'],
  ['logs', '📋 Logs (journal d\'audit, vocal, messages)', 'modules.logs', 'Serveur'],
  ['twitch', '🔴 Alertes de live Twitch', 'notifications.twitch', 'Stream'],
  ['clips', '🎬 Clips Twitch', 'notifications.clips', 'Stream'],
  ['schedule', '🗓️ Planning Twitch → événements', 'notifications.schedule', 'Stream'],
  ['tiktok', '📱 Alertes TikTok', 'notifications.tiktok', 'Stream'],
  ['youtube', '▶️ Alertes YouTube', 'notifications.youtube', 'Stream'],
  ['milestones', '🎉 Paliers d\'abonnés', 'modules.milestones', 'Stream'],
  ['twitchBot', '💬 Bot du chat Twitch (!ryo, !duel, !omikuji…)', 'modules.twitchBot', 'Stream'],
  ['highlights', '💥 Moments forts (lecture du chat Twitch)', 'modules.highlights', 'Stream'],
  ['liveGames', '🎲 Quiz, pronostics et votes du live', 'modules.liveGames', 'Stream'],
  ['guardian', '🛡️ Kensei Guardian (alertes de surveillance du bot)', 'modules.guardian', 'Sécurité'],
  ['antiRaid', '🛡️ Anti-raid', 'security.antiRaid', 'Sécurité'],
  ['antiSpam', '🤖 Anti-spam', 'security.antiSpam', 'Sécurité'],
  ['antiNuke', '💣 Anti-nuke', 'security.antiNuke', 'Sécurité'],
  ['automod', '🤖 AutoMod Discord', 'automod.enabled', 'Sécurité'],
];

/** Un module est actif sauf s'il a été coupé (valeur false). */
const on = (key) => {
  const m = MODULES.find((x) => x[0] === key);
  return get(m ? m[2] : `modules.${key}`) !== false;
};

module.exports = { DEFAULTS, all, get, raw, maintenance, set, reset, replaceAll, MODULES, on, withActor, diffSettings, flatten };
