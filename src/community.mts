/**
 * ⚙️ Réglages de la communauté (config/communaute.json) : un seul fichier, en français,
 * pour les messages et les récompenses de Twitch et de Discord.
 */
import fs from 'node:fs';
import path from 'node:path';
import settings from './settings.js';

export type Rank = { min: number; nom: string; emoji: string };
export type Fortune = { texte: string; ryo: number; poids: number };
export type CommunityConfig = {
  rangs: Rank[];
  gains: { twitchParMessage: number; delaiEntreGainsSecondes: number };
  duel: { secondesPourAccepter: number; miseMinimum: number };
  antiSpamSecondes: number;
  omikuji: Fortune[];
  defis: string[];
  commandesFixes: Record<string, string>;
  minuterie: { minutes: number; messagesMinimum: number; messages: string[] };
  annonces: { chat: boolean; maxParMinute: number; mentionLive: string };
  recompenses: Record<'follow' | 'sub' | 'resub' | 'gift', number>;
  messages: Record<string, string>;
};

const FILE = path.join(import.meta.dirname, '..', 'config', 'communaute.json');

/** Vérifie le fichier : une erreur claire vaut mieux qu'un bot qui plante au milieu d'un live. */
export function validate(c: CommunityConfig): CommunityConfig {
  const fail = (m: string): never => {
    throw new Error(`config/communaute.json : ${m}`);
  };
  if (!Array.isArray(c.rangs) || !c.rangs.length) fail('« rangs » doit contenir au moins un rang');
  const mins = c.rangs.map((r) => r.min);
  if (mins[0] !== 0 || mins.some((m, k) => k && m <= mins[k - 1])) fail('les « min » des rangs doivent commencer à 0 et augmenter');
  if (!c.omikuji?.length || c.omikuji.some((f) => !(f.poids > 0))) fail('chaque omikuji doit avoir un « poids » positif');
  for (const k of ['ryo', 'duelDefi', 'duelGagne', 'omikuji', 'follow', 'sub', 'raid']) if (typeof c.messages?.[k] !== 'string') fail(`message « ${k} » manquant`);
  return c;
}

let cached: CommunityConfig | null = null;

/** Réglages modifiés depuis le site (🟣 Chat Twitch) : ils remplacent ceux du fichier */
export type ChatOverrides = {
  commandesFixes?: Record<string, string>;
  minuterie?: { minutes?: number; messagesMinimum?: number; messages?: string[] };
  messages?: Record<string, string>;
  recompenses?: Partial<CommunityConfig['recompenses']>;
};
const overrides = (): ChatOverrides => (settings.raw('twitchChat') as ChatOverrides | undefined) ?? {};

/** Le fichier seul, sans les réglages du site */
export function baseCommunity(): CommunityConfig {
  cached ??= validate(JSON.parse(fs.readFileSync(FILE, 'utf8')) as CommunityConfig);
  return cached;
}

export function community(): CommunityConfig {
  const base = baseCommunity();
  const o = overrides();
  if (!Object.keys(o).length) return base;
  return {
    ...base,
    commandesFixes: o.commandesFixes ?? base.commandesFixes,
    minuterie: { ...base.minuterie, ...o.minuterie },
    messages: { ...base.messages, ...o.messages },
    recompenses: { ...base.recompenses, ...o.recompenses },
  };
}
/** Pour les tests : remplacer la configuration */
export function setCommunity(c: CommunityConfig | null): void {
  cached = c ? validate(c) : null;
}

/** « {user} a {ryo} ryo » → valeurs remplacées ; une variable inconnue devient vide */
export const fmt = (tpl: string, v: Record<string, string | number | null | undefined>): string =>
  String(tpl ?? '').replace(/\{(\w+)\}/g, (_, k: string) => (v[k] === null || v[k] === undefined ? '' : String(v[k])));

export function rankOf(ryo: number): Rank {
  const ranks = community().rangs;
  return ranks.filter((r) => ryo >= r.min).at(-1) ?? ranks[0];
}
