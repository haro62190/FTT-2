/**
 * 🔑 Page « Connexion Twitch » du site : relier la chaîne et le compte du bot en deux clics,
 * sans jamais voir ni copier un jeton (OAuth officiel de Twitch, jetons rangés dans data/ en mode 600).
 */
const crypto = require('crypto');

const hasTS = () => !!process.features?.typescript;
const tw = () => require('./twitch/index.mts');
const oauth = () => require('./twitch/oauth.mts');
const states = new Map(); // state -> { who, userId, exp }

module.exports = ({ esc, csrf, base }) => {
  const redirectUri = () => `${base}/twitch/callback`;

  /** GET /twitch/connect?who=… et /twitch/callback (appelés seulement pour un admin connecté) */
  async function route(url, sess, guild) {
    if (!hasTS()) return { flash: '❌ Le module Twitch nécessite Node.js 22.18 ou plus récent.' };
    if (url.pathname === '/twitch/connect') {
      const who = url.searchParams.get('who') === 'bot' ? 'bot' : 'streamer';
      const app = oauth().app();
      if (!app) return { flash: '❌ Renseigne d\'abord TWITCH_CLIENT_ID et TWITCH_CLIENT_SECRET dans .env.' };
      const state = crypto.randomBytes(24).toString('hex');
      if (states.size > 100) states.clear();
      states.set(state, { who, userId: sess.userId, exp: Date.now() + 600_000 });
      return { location: oauth().authorizeUrl(who, state, redirectUri(), app.clientId) };
    }
    // Retour de Twitch
    const state = url.searchParams.get('state') ?? '';
    const st = states.get(state);
    states.delete(state);
    if (!st || st.exp < Date.now() || st.userId !== sess.userId) return { flash: '❌ Lien expiré ou invalide : recommence depuis la page 🔑 Connexion Twitch.' };
    if (url.searchParams.get('error')) return { flash: '↩️ Connexion annulée sur Twitch.' };
    const code = url.searchParams.get('code');
    if (!code) return { flash: '❌ Twitch n\'a pas renvoyé de code.' };
    const r = await oauth().finish(st.who, code, redirectUri(), { expectedLogin: require('./shared').twitchLogin() || null });
    if (!r.ok) return { flash: `❌ ${r.message}` };
    await tw().restart(guild);
    console.log(`🔑 Twitch : compte ${st.who === 'bot' ? 'du bot' : 'de la chaîne'} connecté (${r.login}) par ${sess.username}`);
    return { flash: `✅ ${st.who === 'bot' ? 'Compte du bot' : 'Chaîne'} connecté : ${r.login}` };
  }

  const pages = {
    '/connexion-twitch'(guild, sess) {
      const row = (ok, label, detail) => `<tr><td>${ok ? '✅' : '⚪'}</td><td><b>${label}</b></td><td>${detail}</td></tr>`;
      if (!hasTS()) {
        return { title: '🔑 Connexion Twitch', body: '<div class="card"><p>❌ Le module Twitch nécessite Node.js 22.18 ou plus récent (<code>node -v</code>).</p></div>' };
      }
      const s = tw().status();
      const uri = esc(redirectUri());
      const local = !base.startsWith('https://');
      const body = `
      ${local ? `<div class="card"><p>⚠️ L'adresse du site est <code>${esc(base)}</code> : Twitch ne pourra pas revenir ici depuis Internet. Dans <code>.env</code>, mets <code>DASHBOARD_URL=https://bot.ton-domaine</code> (ex. <code>https://bot.haro62190.tech</code>), puis redémarre le bot.</p></div>` : ''}
      <div class="card"><h3>État</h3><table>
        ${row(s.app, 'Application Twitch', s.app ? 'TWITCH_CLIENT_ID et TWITCH_CLIENT_SECRET présents' : 'à renseigner dans <code>.env</code> (voir étape 1)')}
        ${row(!!s.channel, 'Chaîne', s.channel ? esc(s.channel) : 'TWITCH_CHANNEL absent du <code>.env</code>')}
        ${row(!!s.streamer, 'Compte de la chaîne', s.streamer ? `${esc(s.streamer)}${s.eventsActive ? ' — événements actifs 📡' : ''}` : 'non connecté')}
        ${row(!!s.bot, 'Compte du bot', s.bot ? `${esc(s.bot.login)}${s.bot.fromSite ? '' : ' (depuis .env)'}${s.chatConnected ? ' — dans le chat 💬' : ''}` : 'non connecté')}
      </table></div>

      <div class="card"><h3>1. Une seule fois : l'application Twitch</h3>
        <p>Sur <b>dev.twitch.tv/console/apps</b> → ton application (ou « Enregistrer votre application », catégorie <i>Chat Bot</i>, client <i>Confidentiel</i>) → dans <b>URL de redirection OAuth</b>, ajoute exactement :</p>
        <p><code>${uri}</code></p>
        <p class="muted">L'ID client et le secret client vont dans <code>.env</code> (TWITCH_CLIENT_ID / TWITCH_CLIENT_SECRET). Ne les montre à personne.</p></div>

      <div class="card"><h3>2. Ta chaîne</h3>
        <p>Follows, abonnements, bits, raids, début/fin de live, rôles 🟣 Follower / ⭐ Abonné. Connecte-toi avec <b>ton compte ${esc(s.channel ?? 'streamer')}</b>.</p>
        <a class="btn" href="/twitch/connect?who=streamer">🟣 Connecter ma chaîne</a></div>

      <div class="card"><h3>3. Le compte du bot</h3>
        <p>Le compte qui écrit dans le chat (!ryo, !duel, annonces). Le plus propre : un <b>compte Twitch séparé</b> (gratuit, ex. <i>kensei_bot</i>), passé modérateur avec <code>/mod kensei_bot</code> dans ton chat.</p>
        <p class="muted">Tu peux aussi utiliser <b>ton propre compte</b> : les réponses du bot apparaîtront alors à ton nom. Pour un compte séparé, ouvre ce site dans une <b>fenêtre de navigation privée</b>, connecte-toi sur Twitch avec le compte du bot, puis clique ci-dessous. Twitch demande toujours quel compte utiliser.</p>
        <a class="btn" href="/twitch/connect?who=bot">🤖 Connecter le compte du bot</a></div>

      <form method="post" class="card">${csrf(sess)}<h3>Déconnecter</h3>
        <p class="muted">Supprime les jetons enregistrés sur le serveur.</p>
        <button class="ghost" name="who" value="bot">Déconnecter le bot</button> <button class="ghost" name="who" value="streamer">Déconnecter la chaîne</button></form>`;
      return { title: '🔑 Connexion Twitch', body };
    },
    async 'POST /connexion-twitch'(guild, sess, body) {
      if (!hasTS()) return '❌ Node.js 22.18+ requis.';
      const who = body.get('who') === 'bot' ? 'bot' : 'streamer';
      const done = oauth().forget(who);
      await tw().restart(guild);
      return done ? `✅ ${who === 'bot' ? 'Compte du bot' : 'Chaîne'} déconnecté.` : 'ℹ️ Rien à déconnecter (ou jeton défini dans .env).';
    },
  };
  return { route, pages };
};
