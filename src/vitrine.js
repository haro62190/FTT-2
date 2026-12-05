/**
 * 🌐 Page vitrine publique (haro62190.tech) : présentation, live en direct, planning, clips,
 * compteurs et lien d'invitation Discord. Aucune connexion, aucune donnée privée.
 *
 * .env : PUBLIC_HOST=haro62190.tech (le site répond aussi sur www.). Les textes se règlent sur le
 * tableau de bord (🌐 Page vitrine).
 */
const { ChannelType } = require('discord.js');
const settings = require('./settings');
const { db, save } = require('./store');
const { BRAND } = require('./brand');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const n = (x) => (x === null || x === undefined ? '—' : Math.round(x).toLocaleString('fr-FR'));
const safeUrl = (u) => {
  try {
    const url = new URL(String(u));
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
};

/** Adresse du tableau de bord (DASHBOARD_URL en https), pour le lien « Espace staff » ; sinon null. */
function dashboardUrl() {
  const u = safeUrl(process.env.DASHBOARD_URL);
  if (!u) return null;
  const host = new URL(u).hostname;
  return publicHosts().includes(host) ? null : u.replace(/\/$/, ''); // jamais un lien vers la vitrine elle-même
}

/** Hôtes publics de la vitrine (en minuscules, sans port). */
function publicHosts() {
  const h = (process.env.PUBLIC_HOST || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  return h ? [h, h.startsWith('www.') ? h.slice(4) : `www.${h}`] : [];
}
const isPublicHost = (host) => publicHosts().includes(String(host ?? '').toLowerCase().replace(/:\d+$/, ''));

const DEFAULTS = {
  tagline: 'Gaming, lives et bonne humeur : rejoins le dojo.',
  about:
    'Bienvenue chez les Ronins ! Une communauté de joueurs autour des lives Twitch de haro62190 : soirées gaming, tournois, quiz pendant les lives et un Discord où chacun trouve sa place.',
};
const text = (key) => String(settings.get(`vitrine.${key}`) ?? DEFAULTS[key] ?? '');
const links = () => {
  const l = settings.get('vitrine.links') ?? {};
  return ['youtube', 'instagram', 'x'].map((k) => [k, safeUrl(l[k])]).filter(([, u]) => u);
};

/** Lien d'invitation permanent, créé une fois par le bot puis réutilisé. */
async function invite(guild) {
  const custom = safeUrl(settings.get('vitrine.invite'));
  if (custom) return custom;
  const v = (db.vitrine ??= {});
  if (v.invite && Date.now() - (v.inviteCheckedAt ?? 0) < 6 * 3600_000) return v.invite;
  const { findChannel } = require('./shared');
  const channel =
    findChannel(guild, 'welcome') ?? findChannel(guild, 'rules') ?? guild.channels.cache.find((c) => c.type === ChannelType.GuildText && c.permissionsFor(guild.members.me)?.has('CreateInstantInvite'));
  const inv = channel && (await channel.createInvite({ maxAge: 0, maxUses: 0, unique: false, reason: 'Page vitrine du site' }).catch(() => null));
  if (inv) {
    v.invite = inv.url;
    v.inviteCheckedAt = Date.now();
    save();
  }
  return v.invite ?? null;
}

/** Icônes SVG en ligne (aucun fichier externe, compatibles avec la CSP sans script). */
const ICON = {
  live: '<path d="M4 7h16v10H4z"/><path d="M10 10l4 2-4 2z"/><path d="M8 3l4 4 4-4"/>',
  pad: '<path d="M6 9h12a4 4 0 0 1 3.9 4.8l-.6 3a2.5 2.5 0 0 1-4.3 1.2L15 16H9l-2 2a2.5 2.5 0 0 1-4.3-1.2l-.6-3A4 4 0 0 1 6 9z"/><path d="M7 12v3M5.5 13.5h3"/><circle cx="16" cy="12.5" r=".8"/><circle cx="18" cy="14.5" r=".8"/>',
  trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4"/><path d="M12 13v4M8 20h8M9.5 17h5"/>',
  rank: '<path d="M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4 6.8 19.1l1-5.8L3.5 9.2l5.9-.9z"/>',
  quiz: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6"/><circle cx="12" cy="17" r=".6"/>',
  voice: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3M9 21h6"/>',
  discord: '<path d="M8 7.5c2.6-1 5.4-1 8 0M7.5 16.5c2.9 1.2 6.1 1.2 9 0"/><path d="M8.5 5.5 7 4.5C5.5 5 4.2 5.7 3 6.6 1.6 10 1 13.4 1.4 16.9 3 18 4.7 18.8 6.5 19.3l1.2-2M15.5 5.5l1.5-1c1.5.5 2.8 1.2 4 2.1 1.4 3.4 2 6.8 1.6 10.3-1.6 1.1-3.3 1.9-5.1 2.4l-1.2-2"/><circle cx="9" cy="12.5" r="1.3"/><circle cx="15" cy="12.5" r="1.3"/>',
  twitch: '<path d="M4 3h16v11l-4 4h-4l-3 3v-3H4z"/><path d="M11 7v5M15 7v5"/>',
  tiktok: '<path d="M14 3v11.5a3.5 3.5 0 1 1-3.5-3.5"/><path d="M14 3c.5 2.6 2.3 4.3 5 4.5"/>',
  youtube: '<rect x="2.5" y="5.5" width="19" height="13" rx="4"/><path d="M10 9.5l5 2.5-5 2.5z"/>',
  instagram: '<rect x="3.5" y="3.5" width="17" height="17" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17" cy="7" r=".8"/>',
  x: '<path d="M4 4l16 16M20 4L4 20"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  clip: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 9h18M7 5l2 4M12 5l2 4M17 5l2 4"/>',
  eye: '<path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="2.6"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
};
const svg = (k, cls = 'ic') => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${ICON[k]}</svg>`;

/** Les six piliers du dojo affichés sur la vitrine. */
const PILLARS = [
  ['live', 'Lives Twitch', 'Des lives réguliers avec haro62190, annoncés sur le Discord dès qu’ils commencent.'],
  ['pad', 'Soirées gaming', 'Des sessions entre membres, des salons vocaux qui se créent à la demande, des parties en équipe.'],
  ['trophy', 'Tournois', 'Des tournois et des défis avec classement, récompenses et un peu de rivalité amicale.'],
  ['rank', 'Grades & niveaux', 'Chaque message et chaque minute en vocal te font monter en grade, de recrue à samouraï.'],
  ['quiz', 'Quiz en live', 'Des quiz et des sondages pendant les lives : réponds vite, gagne des points.'],
  ['voice', 'Une vraie place', 'Une communauté accueillante et modérée, où chacun peut discuter, partager et proposer.'],
];

async function render(guild, host) {
  const { twitchLogin, tiktokUser } = require('./shared');
  const twitch = twitchLogin();
  const tiktok = tiktokUser();
  const live = db.twitchLive;
  const stats = db.stats ?? {};
  const upcoming = (db.twitchSchedule?.upcoming ?? []).filter((s) => s.start > Date.now() - 3600_000).slice(0, 5);
  const clips = require('./twitchlive').bestClips(30, 6);
  const inviteUrl = guild ? await invite(guild).catch(() => db.vitrine?.invite ?? null) : null;
  const name = guild?.name ?? BRAND.community;
  const parent = isPublicHost(host) ? String(host).toLowerCase().replace(/:\d+$/, '') : null;
  const tz = { timeZone: 'Europe/Paris' };
  const day = (t) => new Date(t).toLocaleDateString('fr-FR', { ...tz, weekday: 'short' }).replace('.', '');
  const date = (t) => new Date(t).toLocaleDateString('fr-FR', { ...tz, day: 'numeric', month: 'short' }).replace('.', '');
  const hour = (t) => new Date(t).toLocaleTimeString('fr-FR', { ...tz, hour: '2-digit', minute: '2-digit' });
  const when = (t) => new Date(t).toLocaleString('fr-FR', { ...tz, weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  const c = BRAND.colors;
  const labels = { youtube: 'YouTube', instagram: 'Instagram', x: 'X' };
  const ext = 'target="_blank" rel="noopener"';
  const staff = dashboardUrl();

  const joinBtn = (cls = 'btn') => (inviteUrl ? `<a class="${cls}" href="${esc(inviteUrl)}" ${ext}>${svg('discord')}<span>Rejoindre le Discord</span></a>` : '');
  const twitchBtn = twitch ? `<a class="btn twitch" href="https://twitch.tv/${encodeURIComponent(twitch)}" ${ext}>${svg('twitch')}<span>Suivre sur Twitch</span></a>` : '';
  const socials = [
    ...(tiktok ? [['tiktok', 'TikTok', `https://www.tiktok.com/@${encodeURIComponent(tiktok)}`]] : []),
    ...links().map(([k, u]) => [k, labels[k], u]),
  ];

  const kpis = [
    [guild?.memberCount ?? stats.discord, 'membres Discord'],
    ...(stats.twitch != null ? [[stats.twitch, 'followers Twitch']] : []),
    ...(stats.tiktok != null ? [[stats.tiktok, 'abonnés TikTok']] : []),
    ...(stats.youtube != null ? [[stats.youtube, 'abonnés YouTube']] : []),
  ];

  const liveBlock = live
    ? `<section class="live" aria-labelledby="live-t"><div class="wrap"><div class="live-in">
      <p class="tag"><i class="dot" aria-hidden="true"></i>En direct maintenant</p><h2 id="live-t">${esc(live.title ?? 'Live en cours')}</h2>
      ${parent && twitch ? `<div class="player"><iframe src="https://player.twitch.tv/?channel=${encodeURIComponent(twitch)}&parent=${encodeURIComponent(parent)}&muted=true" allowfullscreen title="Live Twitch de ${esc(twitch)}"></iframe></div>` : ''}
      ${twitch ? `<a class="btn twitch" href="https://twitch.tv/${encodeURIComponent(twitch)}" ${ext}>${svg('twitch')}<span>Regarder sur Twitch</span></a>` : ''}</div></div></section>`
    : '';

  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(name)}</title><meta name="description" content="${esc(text('tagline'))}"><meta name="theme-color" content="${c.ink}"><link rel="icon" href="/logo.png">
<link rel="preload" href="/assets/brush.ttf" as="font" type="font/ttf" crossorigin><link rel="preload" href="/assets/kanji.ttf" as="font" type="font/ttf" crossorigin>
<meta property="og:title" content="${esc(name)}"><meta property="og:description" content="${esc(text('tagline'))}"><meta property="og:image" content="/assets/logo-kensei.jpg">
<style>
@font-face{font-family:Brush;src:url(/assets/brush.ttf) format('truetype');font-display:swap}
@font-face{font-family:Cinzel;src:url(/assets/cinzel.ttf) format('truetype');font-display:swap}
@font-face{font-family:Kanji;src:url(/assets/kanji.ttf) format('truetype');font-display:swap}
:root{color-scheme:dark;--ink:${c.ink};--ink2:#101015;--panel:${c.panel};--panel2:${c.panelRaised};--line:${c.line};--text:${c.text};--muted:${c.muted};--red:${c.red};--red2:${c.redLight};--deep:${c.redDeep};--gold:${c.gold};--gold2:${c.goldLight};--r:16px}
*{box-sizing:border-box}html{background:var(--ink);scroll-behavior:smooth;scroll-padding-top:76px}
body{margin:0;background:radial-gradient(1000px 600px at 85% -10%,rgba(225,6,0,.16),transparent 60%),var(--ink);color:var(--text);font:16px/1.65 Inter,system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif;-webkit-font-smoothing:antialiased}
a{color:var(--gold)}img{max-width:100%}
.wrap{max-width:1120px;margin:0 auto;padding:0 20px}
.skip{position:absolute;left:12px;top:-60px;z-index:50;background:var(--gold);color:#111;padding:10px 16px;border-radius:10px;font-weight:700;text-decoration:none}.skip:focus{top:12px}
:focus-visible{outline:3px solid var(--gold);outline-offset:3px;border-radius:8px}
.ic{width:20px;height:20px;flex-shrink:0;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
/* Barre du haut */
.bar{position:sticky;top:0;z-index:20;background:rgba(8,8,11,.86);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);border-bottom:1px solid rgba(225,6,0,.22)}
.bar .wrap{display:flex;align-items:center;gap:14px;min-height:64px}
.bar .brand{display:flex;align-items:center;gap:10px;color:var(--text);text-decoration:none;font-weight:800;letter-spacing:.06em;min-height:44px}
.bar .brand img{width:36px;height:36px;border-radius:50%;box-shadow:0 0 0 2px var(--red)}.bar .brand b{color:var(--red);font-family:Kanji,serif;font-weight:400;font-size:20px}
.bar nav{display:flex;gap:4px;margin-left:auto}.bar nav a{color:var(--muted);text-decoration:none;font-size:14px;padding:10px 12px;border-radius:10px;min-height:44px;display:inline-flex;align-items:center}.bar nav a:hover{color:var(--text);background:var(--panel2)}
.bar .btn{margin:0;padding:10px 16px;font-size:14px}
.onair{display:inline-flex;align-items:center;gap:7px;font-size:12px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:var(--red2);border:1px solid rgba(225,6,0,.5);border-radius:999px;padding:4px 11px;text-decoration:none}
.dot{display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--red2);box-shadow:0 0 0 0 rgba(255,64,56,.6);animation:pulse 1.8s infinite}
@keyframes pulse{70%{box-shadow:0 0 0 9px rgba(255,64,56,0)}100%{box-shadow:0 0 0 0 rgba(255,64,56,0)}}
/* Boutons */
.btn{display:inline-flex;align-items:center;justify-content:center;gap:9px;min-height:48px;padding:12px 22px;border-radius:12px;background:linear-gradient(135deg,var(--red2),var(--red) 55%,var(--deep));color:#fff;text-decoration:none;font-weight:700;box-shadow:0 10px 28px rgba(225,6,0,.28),inset 0 1px 0 rgba(255,255,255,.16);transition:transform .15s,filter .15s}
.btn:hover{filter:brightness(1.1);transform:translateY(-1px)}
.btn.twitch{background:linear-gradient(135deg,#8c5ff0,#6441a5);box-shadow:0 10px 28px rgba(100,65,165,.3)}
.btn.ghost{background:rgba(20,20,26,.7);border:1px solid var(--line);box-shadow:none;color:var(--text)}.btn.ghost:hover{border-color:var(--red)}
/* En-tête */
.hero{position:relative;overflow:hidden;padding:96px 0 84px;border-bottom:1px solid rgba(225,6,0,.3);background:linear-gradient(90deg,var(--ink) 30%,rgba(8,8,11,.55) 70%,rgba(8,8,11,.85)),linear-gradient(0deg,var(--ink),transparent 45%),url(/assets/hero.jpg) center/cover}
.hero .wrap{position:relative;display:grid;grid-template-columns:1fr auto;gap:40px;align-items:center}
.hero .eyebrow{display:inline-flex;align-items:center;gap:10px;color:var(--gold);font:600 13px/1 Cinzel,Georgia,serif;letter-spacing:.32em;text-transform:uppercase;margin:0 0 18px}.hero .eyebrow:before{content:"";width:34px;height:1px;background:var(--gold)}
h1{font-family:Brush,'Segoe Script',cursive;font-weight:400;font-size:clamp(44px,8vw,86px);line-height:1.02;margin:0 0 18px;text-shadow:0 6px 40px rgba(0,0,0,.6)}
.tagline{color:#d8d3d6;font-size:clamp(17px,2.2vw,20px);max-width:560px;margin:0 0 30px}
.cta{display:flex;flex-wrap:wrap;gap:12px}
.socials{display:flex;flex-wrap:wrap;gap:8px;margin-top:22px}.socials a{display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:8px 14px;border-radius:10px;color:var(--muted);text-decoration:none;border:1px solid var(--line);background:rgba(16,16,21,.6);font-size:14px}.socials a:hover{color:var(--text);border-color:var(--red)}
.seal{writing-mode:vertical-rl;font:clamp(84px,12vw,150px)/1 Kanji,'Noto Serif CJK JP',serif;color:var(--red);text-shadow:0 0 50px rgba(225,6,0,.45);letter-spacing:.06em;user-select:none}
.seal small{display:block;font:600 12px/1 Cinzel,Georgia,serif;letter-spacing:.4em;color:var(--gold);margin-top:14px;writing-mode:vertical-rl}
/* Sections */
section.blk{padding:72px 0 0}
.head{display:flex;align-items:end;justify-content:space-between;gap:20px;margin-bottom:26px}
.kick{color:var(--red2);font:700 12px/1 Inter,sans-serif;letter-spacing:.22em;text-transform:uppercase;margin:0 0 10px}
h2{font-family:Cinzel,Georgia,serif;font-size:clamp(26px,3.4vw,36px);line-height:1.15;margin:0;letter-spacing:.02em}
.lead{color:var(--muted);max-width:620px;margin:12px 0 0;white-space:pre-line}
/* Compteurs */
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:14px;margin-top:-44px;position:relative;z-index:2}
.kpi{background:linear-gradient(160deg,rgba(28,28,36,.97),rgba(14,14,19,.97));border:1px solid rgba(255,255,255,.08);border-radius:var(--r);padding:20px 22px;box-shadow:0 18px 40px rgba(0,0,0,.4)}
.kpi b{display:block;font:700 clamp(30px,4vw,40px)/1.1 Cinzel,Georgia,serif;color:var(--gold);font-variant-numeric:tabular-nums}.kpi span{color:var(--muted);font-size:14px}
.kpi.state b{font:400 30px/1.3 Brush,cursive;color:var(--muted)}.kpi.state.on{border-color:rgba(225,6,0,.55)}.kpi.state.on b{color:var(--red2)}
/* Le dojo */
.pillars{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}
.pillar{position:relative;background:linear-gradient(180deg,var(--panel),var(--ink2));border:1px solid rgba(255,255,255,.07);border-radius:var(--r);padding:26px 24px;transition:border-color .2s,transform .2s}
.pillar:hover{border-color:rgba(225,6,0,.55);transform:translateY(-3px)}
.pillar .ico{display:inline-grid;place-items:center;width:48px;height:48px;border-radius:12px;background:rgba(225,6,0,.12);color:var(--red2);border:1px solid rgba(225,6,0,.3);margin-bottom:16px}.pillar .ico .ic{width:24px;height:24px}
.pillar h3{margin:0 0 8px;font-size:18px}.pillar p{margin:0;color:var(--muted);font-size:15px}
.pillar .n{position:absolute;top:18px;right:20px;font:600 13px Cinzel,Georgia,serif;color:rgba(245,185,66,.5)}
.about{margin-top:16px;background:linear-gradient(100deg,rgba(225,6,0,.1),transparent 60%),var(--panel);border:1px solid rgba(225,6,0,.25);border-left:3px solid var(--red);border-radius:var(--r);padding:24px 26px;white-space:pre-line;color:#ddd8da}
/* Live */
.live{padding:56px 0 0}.live-in{background:var(--panel);border:1px solid var(--red);border-radius:20px;padding:26px;box-shadow:0 0 60px rgba(225,6,0,.18)}
.tag{display:flex;align-items:center;gap:10px;color:var(--red2);font-weight:800;letter-spacing:.18em;font-size:13px;text-transform:uppercase;margin:0 0 8px}
.player{position:relative;padding-top:56.25%;margin:18px 0;border-radius:14px;overflow:hidden;background:#000}.player iframe{position:absolute;inset:0;width:100%;height:100%;border:0}
/* Planning */
.plan{list-style:none;margin:0;padding:0;display:grid;gap:10px}
.plan li{display:grid;grid-template-columns:84px 1fr auto;gap:18px;align-items:center;background:var(--panel);border:1px solid rgba(255,255,255,.07);border-radius:14px;padding:14px 18px}
.plan .d{text-align:center;border-right:1px solid var(--line);padding-right:14px}.plan .d small{display:block;color:var(--red2);text-transform:uppercase;font-size:12px;font-weight:800;letter-spacing:.14em}.plan .d b{font:700 18px Cinzel,Georgia,serif}
.plan .t b{display:block;font-size:16px}.plan .t span{color:var(--muted);font-size:14px}.plan time{color:var(--gold);font-weight:700;font-variant-numeric:tabular-nums}
/* Clips */
.clips{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}
.clip{display:block;text-decoration:none;color:var(--text);background:var(--panel);border:1px solid rgba(255,255,255,.07);border-radius:14px;overflow:hidden;transition:border-color .2s,transform .2s}.clip:hover{border-color:rgba(225,6,0,.55);transform:translateY(-3px)}
.clip .th{position:relative;aspect-ratio:16/9;background:linear-gradient(135deg,var(--panel2),var(--ink))}.clip .ph{position:absolute;inset:0;margin:auto;width:40px;height:40px;color:rgba(225,6,0,.45)}.clip img{width:100%;height:100%;object-fit:cover;display:block}
.clip .tx{padding:12px 14px 14px}.clip .tx span{display:block;font-weight:600;line-height:1.35;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}.clip small{display:flex;align-items:center;gap:6px;color:var(--muted);font-size:13px;margin-top:6px}.clip small .ic{width:16px;height:16px}
/* Appel final */
.final{margin:84px 0 0;padding:64px 0;text-align:center;border-top:1px solid rgba(225,6,0,.25);background:radial-gradient(600px 260px at 50% 0%,rgba(225,6,0,.18),transparent 70%)}
.final .k{font:64px/1 Kanji,serif;color:var(--red);margin-bottom:14px}.final h2{margin-bottom:12px}.final p{color:var(--muted);margin:0 auto 26px;max-width:520px}.final .cta{justify-content:center}
footer{color:var(--muted);text-align:center;padding:28px 16px 44px;font-size:14px;border-top:1px solid var(--line)}
footer a.staff{display:inline-flex;align-items:center;gap:8px;margin-top:12px;min-height:44px;padding:8px 16px;border:1px solid var(--line);border-radius:10px;color:var(--muted);text-decoration:none;font-size:13px}footer a.staff:hover{color:var(--text);border-color:var(--red)}
/* Tablette et téléphone */
@media(max-width:900px){.pillars,.clips{grid-template-columns:1fr 1fr}.hero .wrap{grid-template-columns:1fr}.seal{display:none}.bar nav{display:none}.bar .right{margin-left:auto}}
@media(max-width:600px){.wrap{padding:0 16px}.hero{padding:64px 0 76px}.pillars,.clips{grid-template-columns:1fr}.kpis{grid-template-columns:1fr 1fr}.cta .btn{flex:1 1 100%}
.bar .btn span{display:none}.bar .btn{padding:10px 12px}.plan li{grid-template-columns:64px 1fr;gap:12px}.plan time{grid-column:2}section.blk{padding-top:56px}.head{display:block}}
@media(prefers-reduced-motion:reduce){*,*:before,*:after{animation:none!important;transition:none!important;scroll-behavior:auto!important}.pillar:hover,.clip:hover,.btn:hover{transform:none}}
</style></head><body>
<a class="skip" href="#contenu">Aller au contenu</a>
<header class="bar"><div class="wrap">
<a class="brand" href="#top"><img src="/assets/logo-kensei.jpg" alt="" width="36" height="36"><b>剣聖</b><span>${esc(name)}</span></a>
<nav aria-label="Sections"><a href="#dojo">Le dojo</a>${upcoming.length ? '<a href="#planning">Planning</a>' : ''}${clips.length ? '<a href="#clips">Clips</a>' : ''}</nav>
<div class="right">${live && twitch ? `<a class="onair" href="https://twitch.tv/${encodeURIComponent(twitch)}" ${ext}><i class="dot" aria-hidden="true"></i>Live</a> ` : ''}${joinBtn()}</div>
</div></header>
<header class="hero" id="top"><div class="wrap">
<div><p class="eyebrow">${esc(BRAND.kanji)} · Communauté gaming</p>
<h1>${esc(name)}</h1>
<p class="tagline">${esc(text('tagline'))}</p>
<div class="cta">${joinBtn()}${twitchBtn}</div>
${socials.length ? `<div class="socials">${socials.map(([k, l, u]) => `<a href="${esc(u)}" ${ext}>${svg(k)}${esc(l)}</a>`).join('')}</div>` : ''}</div>
<div class="seal" aria-hidden="true">剣聖<small>KENSEI</small></div>
</div></header>
<main id="contenu">
<div class="wrap"><div class="kpis">
${kpis.map(([v, l]) => `<div class="kpi"><b>${n(v)}</b><span>${l}</span></div>`).join('')}
<div class="kpi state${live ? ' on' : ''}"><b>${live ? 'En live' : 'Hors ligne'}</b><span>${live ? 'rejoins le stream maintenant' : 'prochain live bientôt'}</span></div>
</div></div>
${liveBlock}
<section class="blk" id="dojo" aria-labelledby="dojo-t"><div class="wrap">
<div class="head"><div><p class="kick">Le dojo</p><h2 id="dojo-t">Ce qui t’attend chez les Ronins</h2></div></div>
<div class="pillars">${PILLARS.map(([k, t, d], i) => `<article class="pillar"><span class="n" aria-hidden="true">0${i + 1}</span><span class="ico">${svg(k)}</span><h3>${t}</h3><p>${d}</p></article>`).join('')}</div>
<div class="about">${esc(text('about'))}</div>
</div></section>
${
  upcoming.length
    ? `<section class="blk" id="planning" aria-labelledby="plan-t"><div class="wrap"><div class="head"><div><p class="kick">Planning</p><h2 id="plan-t">Prochains lives</h2></div></div><ul class="plan">${upcoming
        .map((s) => `<li><div class="d"><small>${esc(day(s.start))}</small><b>${esc(date(s.start))}</b></div><div class="t"><b>${esc(s.title)}</b>${s.game ? `<span>${esc(s.game)}</span>` : ''}</div><time datetime="${esc(new Date(s.start).toISOString())}" title="${esc(when(s.start))}">${esc(hour(s.start))}</time></li>`)
        .join('')}</ul></div></section>`
    : ''
}
${
  clips.length
    ? `<section class="blk" id="clips" aria-labelledby="clips-t"><div class="wrap"><div class="head"><div><p class="kick">Les meilleurs moments</p><h2 id="clips-t">Clips du mois</h2></div></div><div class="clips">${clips
        .map((cl) => {
          const url = safeUrl(cl.url);
          const thumb = safeUrl(cl.thumb);
          return url ? `<a class="clip" href="${esc(url)}" ${ext}><div class="th">${thumb ? `<img src="${esc(thumb)}" alt="" loading="lazy">` : svg('clip', 'ic ph')}</div><div class="tx"><span>${esc(cl.title)}</span><small>${svg('eye')}${n(cl.views)} vues · par ${esc(cl.creator)}</small></div></a>` : '';
        })
        .join('')}</div></div></section>`
    : ''
}
<section class="final" aria-labelledby="final-t"><div class="wrap">
<div class="k" aria-hidden="true">${esc(BRAND.kanji)}</div>
<h2 id="final-t">Prêt à rejoindre le dojo ?</h2>
<p>Entre, présente-toi, et viens jouer avec nous au prochain live.</p>
<div class="cta">${joinBtn()}${twitchBtn}</div>
</div></section>
</main>
<footer>⚔️ ${esc(BRAND.community)} · propulsé par ${esc(BRAND.name)}${staff ? `<br><a class="staff" href="${esc(staff)}" rel="nofollow">🔐 Espace staff</a>` : ''}</footer>
</body></html>`;
}

/** CSP propre à la vitrine (lecteur Twitch autorisé, aucun script). */
const CSP =
  "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' https://static-cdn.jtvnw.net https://clips-media-assets2.twitch.tv https://cdn.discordapp.com; font-src 'self'; frame-src https://player.twitch.tv; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

async function serve(res, guild, host) {
  const html = await render(guild, host);
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': CSP,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Strict-Transport-Security': 'max-age=31536000',
    'Cache-Control': 'public, max-age=60',
  });
  res.end(html);
}

module.exports = { render, serve, invite, isPublicHost, publicHosts, DEFAULTS, CSP };
