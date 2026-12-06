/**
 * 💬 Commandes du chat Twitch (reprise de l'ancien bot, avec les mêmes règles) :
 * !ryo !classement !duel @pseudo mise !accepter !omikuji !defi !quote [n] !commandes + commandes fixes ;
 * modérateurs : !addquote texte, !so @pseudo. Gain passif : X ryo par message, au plus une fois par minute.
 * Anti-spam : une même commande par la même personne au plus toutes les 3 secondes.
 * Sans connexion : la fonction reçoit un message et renvoie les réponses (testable seule).
 */
import { community, fmt, rankOf } from '../community.mts';
import { twitchOwner, balance, add, twitchLeaderboard, createDuels, duels as sharedDuels } from '../economy-core.mts';
import { viewer, updateViewer, cleanLogin, addQuote, quoteAt, quoteCount } from './db.mts';
import type { TwitchUser } from '../bus.mts';

export type ChatMessage = { user: TwitchUser; text: string; mod?: boolean };
export type Extra = (args: string[], msg: ChatMessage) => string[] | Promise<string[]>;

export function createChatCommands({
  now = Date.now,
  rand = Math.random,
  duels = sharedDuels,
}: { now?: () => number; rand?: () => number; duels?: ReturnType<typeof createDuels> } = {}) {
  const cooldown = new Map<string, number>();
  const extras = new Map<string, Extra>();
  const pick = <T,>(arr: T[]): T => arr[Math.floor(rand() * arr.length)];
  const today = () => new Date(now()).toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });

  /** Gain passif : chaque message rapporte des ryo, au plus une fois par délai (persisté en base) */
  function earn(user: TwitchUser): void {
    const c = community().gains;
    const v = viewer(user.login, user.display);
    if (v.display !== user.display) updateViewer(v.login, { display: user.display });
    if (now() - v.last_earn < c.delaiEntreGainsSecondes * 1000) return;
    updateViewer(v.login, { last_earn: now() });
    add(twitchOwner(v.login), c.twitchParMessage);
  }

  async function onMessage(msg: ChatMessage): Promise<string[]> {
    const C = community();
    const M = C.messages;
    const out: string[] = [];
    const name = msg.user.display || msg.user.login;
    const me = cleanLogin(msg.user.login);
    if (!me) return out;
    earn({ login: me, display: name });

    const text = msg.text.trim();
    if (!text.startsWith('!')) return out;
    const [cmdRaw, ...args] = text.split(/\s+/);
    const cmd = cmdRaw.slice(1).toLowerCase();
    const key = `${cmd}:${me}`;
    if (now() - (cooldown.get(key) ?? 0) < C.antiSpamSecondes * 1000) return out;
    cooldown.set(key, now());
    if (cooldown.size > 5000) cooldown.clear();

    const owner = twitchOwner(me);
    switch (cmd) {
      case 'ryo': {
        const ryo = balance(owner);
        out.push(fmt(M.ryo, { user: name, ryo, rang: rankOf(ryo).nom }));
        break;
      }
      case 'classement': {
        const top = twitchLeaderboard(5).map((r, k) => `${k + 1}. ${r.name} (${r.ryo})`);
        out.push(top.length ? fmt(M.classement, { liste: top.join(' | ') }) : M.classementVide);
        break;
      }
      case 'duel': {
        const target = cleanLogin(args[0]);
        const bet = args[1] === undefined ? NaN : Number.parseInt(args[1], 10);
        if (!target || Number.isNaN(bet)) {
          out.push(fmt(M.duelUsage, { user: name }));
          break;
        }
        viewer(target);
        const r = duels.propose({ owner, name }, { owner: twitchOwner(target), name: target }, bet);
        if (!r.ok) out.push(r.reason === 'funds' ? fmt(M.duelPasAssez, { user: name, ryo: r.balance ?? 0 }) : fmt(M.duelUsage, { user: name }));
        else out.push(fmt(bet > 0 ? M.duelDefi : M.duelDefiHonneur, { user: name, cible: target, mise: bet, secondes: r.seconds }));
        break;
      }
      case 'accepter': {
        const r = duels.accept(owner);
        if (!r.ok) out.push(r.reason === 'none' ? fmt(M.duelAucun, { user: name }) : M.duelAnnule);
        else out.push(fmt(r.bet > 0 ? M.duelGagne : M.duelGagneHonneur, { gagnant: r.winner.name, perdant: r.loser.name, mise: r.bet }));
        break;
      }
      case 'omikuji': {
        const v = viewer(me);
        if (v.omikuji_day === today()) {
          out.push(fmt(M.omikujiDeja, { user: name }));
          break;
        }
        updateViewer(me, { omikuji_day: today() });
        const total = C.omikuji.reduce((s, f) => s + f.poids, 0);
        let r = rand() * total;
        let f = C.omikuji[0];
        for (const x of C.omikuji) {
          r -= x.poids;
          if (r < 0) {
            f = x;
            break;
          }
        }
        if (f.ryo) add(owner, f.ryo);
        out.push(fmt(M.omikuji, { user: name, fortune: f.texte, bonus: f.ryo ? ` (+${f.ryo} ryo)` : '' }));
        break;
      }
      case 'defi':
        if (C.defis.length) out.push(fmt(M.defi, { defi: pick(C.defis) }));
        break;
      case 'addquote': {
        if (!msg.mod) break;
        const q = args.join(' ').trim();
        if (q) {
          addQuote(q, me, now());
          out.push(fmt(M.citationAjoutee, { n: quoteCount() }));
        }
        break;
      }
      case 'quote': {
        const n = quoteCount();
        if (!n) {
          out.push(M.citationAucune);
          break;
        }
        const i = Number.parseInt(args[0], 10);
        const k = i >= 1 && i <= n ? i : Math.floor(rand() * n) + 1;
        out.push(fmt(M.citation, { n: k, texte: quoteAt(k)?.text ?? '' }));
        break;
      }
      case 'so': {
        if (!msg.mod) break;
        const t = cleanLogin(args[0]);
        if (t) out.push(fmt(M.shoutout, { cible: t }));
        break;
      }
      case 'commandes': {
        const list = ['ryo', 'classement', 'duel', 'accepter', 'omikuji', 'defi', 'quote', ...extras.keys(), ...Object.keys(C.commandesFixes)];
        out.push(fmt(M.commandes, { liste: list.map((c) => `!${c}`).join(' ') }));
        break;
      }
      default: {
        const extra = extras.get(cmd);
        if (extra) out.push(...(await extra(args, msg)));
        else if (Object.hasOwn(C.commandesFixes, cmd)) out.push(C.commandesFixes[cmd]);
      }
    }
    return out;
  }

  return {
    onMessage,
    /** Ajoute une commande (ex. !lier, branchée par le module de liaison) */
    register(name: string, fn: Extra) {
      extras.set(name.toLowerCase(), fn);
    },
  };
}
