/**
 * 🚌 Bus d'événements interne : les modules « discord » et « twitch » se parlent par ici
 * (dans le même processus, sans webhook ni réseau). Chaque événement a un type précis.
 */
import { EventEmitter } from 'node:events';

export type TwitchUser = { login: string; display: string };

export interface BusEvents {
  /** Message dans le chat Twitch (après les commandes) */
  'twitch.message': { user: TwitchUser; text: string; mod: boolean };
  /** Événements EventSub de la chaîne */
  'twitch.follow': { user: TwitchUser };
  'twitch.sub': { user: TwitchUser; tier: string; gift: boolean };
  'twitch.resub': { user: TwitchUser; tier: string; months: number; message: string | null };
  'twitch.gift': { user: TwitchUser | null; total: number; tier: string };
  'twitch.raid': { from: TwitchUser; viewers: number };
  'twitch.cheer': { user: TwitchUser | null; bits: number; message: string | null };
  'twitch.live.start': { login: string; title: string | null; game: string | null; thumbnail: string | null };
  'twitch.live.end': { login: string };
  /** Compte Twitch relié (ou délié) à un compte Discord */
  'link.created': { discordId: string; login: string; merged: number };
  'link.removed': { discordId: string; login: string };
  /** Solde de ryō modifié (pour recalculer le rang) */
  'ryo.changed': { owner: string; balance: number };
}

type Name = keyof BusEvents;

class Bus {
  readonly #ee = new EventEmitter();
  constructor() {
    this.#ee.setMaxListeners(50);
  }
  /** Les erreurs d'un abonné ne bloquent ni l'émetteur ni les autres abonnés. */
  on<K extends Name>(name: K, fn: (payload: BusEvents[K]) => unknown): () => void {
    const wrapped = (p: BusEvents[K]) => {
      try {
        const r = fn(p);
        if (r instanceof Promise) r.catch((e: unknown) => console.error(`Bus ${name} :`, e instanceof Error ? e.message : e));
      } catch (e) {
        console.error(`Bus ${name} :`, e instanceof Error ? e.message : e);
      }
    };
    this.#ee.on(name, wrapped);
    return () => this.#ee.off(name, wrapped);
  }
  emit<K extends Name>(name: K, payload: BusEvents[K]): void {
    this.#ee.emit(name, payload);
  }
  listenerCount(name: Name): number {
    return this.#ee.listenerCount(name);
  }
}

/** Le bus unique de l'application */
export const bus = new Bus();
export default bus;
