/**
 * 💬 Page « Chat Twitch » du site : commandes (!discord, !planning…), remerciements (follow, sub, raid…)
 * et messages automatiques, modifiables sans toucher au fichier config/communaute.json.
 */
const settings = require('./settings');

const RESERVED = ['ryo', 'classement', 'duel', 'accepter', 'omikuji', 'defi', 'addquote', 'quote', 'so', 'commandes', 'lier'];
const THANKS = [
  ['follow', '🌸 Nouveau follow', '{user} {bonus}'],
  ['sub', '⛩️ Nouvel abonnement', '{user} {tier} {bonus}'],
  ['resub', '⛩️ Réabonnement', '{user} {mois} {bonus}'],
  ['gift', '🎁 Abonnements offerts', '{user} {nb} {bonus}'],
  ['raid', '⚔️ Raid', '{user} {viewers}'],
  ['cheer', '💎 Bits', '{user} {bits}'],
];
const REWARDS = [
  ['follow', 'Follow'],
  ['sub', 'Abonnement'],
  ['resub', 'Réabonnement'],
  ['gift', 'Par abonnement offert'],
];
const clean = (s, max) => String(s ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, max);
const int = (v, min, max, def) => {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
};

/** Formulaire → réglages vérifiés (ou erreur claire). Exporté pour les tests. */
function parseForm(body) {
  /** @type {Record<string, string>} */
  const commandesFixes = {};
  for (const line of String(body.get('commandes') ?? '').split(/\r?\n/)) {
    if (!line.trim()) continue;
    const m = line.match(/^\s*!?([A-Za-z0-9_]{1,25})\s*[=:]\s*(.+)$/);
    if (!m) throw new Error(`Ligne non comprise : « ${line.slice(0, 60)} » (format : nom = texte)`);
    const name = m[1].toLowerCase();
    if (RESERVED.includes(name)) throw new Error(`!${name} est déjà une commande du bot, choisis un autre nom.`);
    commandesFixes[name] = clean(m[2], 400);
  }
  if (Object.keys(commandesFixes).length > 50) throw new Error('50 commandes au maximum.');
  /** @type {Record<string, string>} */
  const messages = {};
  for (const [k] of THANKS) messages[k] = clean(body.get(`m_${k}`), 400);
  /** @type {Record<string, number>} */
  const recompenses = {};
  for (const [k] of REWARDS) recompenses[k] = int(body.get(`r_${k}`), 0, 10000, 0);
  const auto = String(body.get('auto') ?? '').split(/\r?\n/).map((l) => clean(l, 400)).filter(Boolean).slice(0, 20);
  return {
    commandesFixes,
    messages,
    recompenses,
    minuterie: { minutes: int(body.get('minutes'), 0, 240, 20), messagesMinimum: int(body.get('minimum'), 0, 100, 5), messages: auto },
  };
}

module.exports = ({ esc, csrf }) => {
  const hasTS = () => !!process.features?.typescript;
  return {
    '/chat-twitch'(guild, sess) {
      if (!hasTS()) return { title: '💬 Chat Twitch', body: '<div class="card"><p>❌ Nécessite Node.js 22.18 ou plus récent.</p></div>' };
      const C = require('./community.mts').community();
      const cmds = Object.entries(C.commandesFixes).map(([k, v]) => `${k} = ${v}`).join('\n');
      const body = `<form method="post">${csrf(sess)}
      <div class="card"><h3>⌨️ Commandes</h3>
        <p class="muted">Une par ligne : <code>nom = réponse du bot</code>. Exemple : <code>discord = Rejoins-nous : https://discord.gg/…</code> → dans le chat : <b>!discord</b>.
        Déjà pris par le bot : ${RESERVED.map((r) => `!${r}`).join(' ')}.</p>
        <textarea name="commandes" rows="8" style="width:100%">${esc(cmds)}</textarea></div>

      <div class="card"><h3>🙏 Remerciements automatiques</h3>
        <p class="muted">Envoyés dans le chat à chaque événement. Variables possibles entre accolades (laisse vide pour ne rien envoyer).</p>
        <table>${THANKS.map(([k, label, vars]) => `<tr><td><b>${label}</b><br><span class="muted">${esc(vars)}</span></td><td><input name="m_${k}" value="${esc(C.messages[k] ?? '')}" style="width:100%" maxlength="400"></td></tr>`).join('')}</table></div>

      <div class="card"><h3>💰 Ryo offerts</h3><table>${REWARDS.map(([k, label]) => `<tr><td>${label}</td><td><input type="number" name="r_${k}" min="0" max="10000" value="${esc(C.recompenses[k] ?? 0)}"></td></tr>`).join('')}</table></div>

      <div class="card"><h3>⏱️ Messages automatiques</h3>
        <p class="muted">Un message par ligne, envoyés à tour de rôle. Seulement si le chat a été actif (pas de spam dans un chat vide). 0 minute = coupé.</p>
        <p>Toutes les <input type="number" name="minutes" min="0" max="240" value="${esc(C.minuterie.minutes)}" style="width:80px"> minutes,
        s'il y a eu au moins <input type="number" name="minimum" min="0" max="100" value="${esc(C.minuterie.messagesMinimum)}" style="width:80px"> messages.</p>
        <textarea name="auto" rows="6" style="width:100%">${esc(C.minuterie.messages.join('\n'))}</textarea></div>
      <button name="action" value="save">Enregistrer</button> <button class="ghost" name="action" value="reset">Remettre les textes d'origine</button></form>`;
      return { title: '💬 Chat Twitch', body };
    },
    async 'POST /chat-twitch'(guild, sess, body) {
      if (!hasTS()) return '❌ Node.js 22.18+ requis.';
      if (body.get('action') === 'reset') settings.set('twitchChat', {});
      else {
        // Un remerciement vidé = rien n'est envoyé pour cet événement
        settings.set('twitchChat', parseForm(body));
      }
      await require('./twitch/index.mts').restart(guild); // la minuterie repart avec les nouveaux réglages
      return body.get('action') === 'reset' ? '↩️ Textes d\'origine remis.' : '✅ Chat Twitch mis à jour.';
    },
  };
};
module.exports.parseForm = parseForm;
module.exports.RESERVED = RESERVED;
