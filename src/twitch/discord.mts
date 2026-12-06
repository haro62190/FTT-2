/**
 * 🔗 Commandes Discord de liaison Twitch : /lier pseudo et /delier.
 * Le code est montré uniquement à la personne (message éphémère) et ne sert qu'une fois.
 */
import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import shared from '../shared.js';
import * as link from './link.mts';
import * as tdb from './db.mts';

type Interaction = {
  user: { id: string };
  member: unknown;
  options: { getString(n: string, req?: boolean): string | null; getUser(n: string): { id: string; username: string } | null };
  reply(p: unknown): Promise<unknown>;
};
const eph = (content: string) => ({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });

export const commands = [
  {
    category: '📺 Stream',
    data: new SlashCommandBuilder()
      .setName('lier')
      .setDescription('Lier ton compte Twitch : un seul portefeuille de ryō, ton rang et tes rôles Follower / Abonné')
      .addStringOption((o) => o.setName('pseudo').setDescription('Ton pseudo Twitch').setRequired(true).setMaxLength(25)),
    async run(i: Interaction) {
      const current = tdb.linkByDiscord(i.user.id);
      if (current) return i.reply(eph(`🔗 Ton compte est déjà lié à **${current.twitch_login}**. Pour changer : /delier puis /lier.`));
      const r = link.requestLink(i.user.id, i.options.getString('pseudo', true) ?? '');
      if (!r.ok) {
        const why = {
          invalid: '❌ Pseudo Twitch invalide (3 à 25 caractères : lettres, chiffres, _).',
          'already-linked': '🔗 Ton compte est déjà lié.',
          'login-taken': '❌ Ce compte Twitch est déjà lié à un autre membre. Si c\'est le tien, contacte le staff.',
        }[r.reason];
        return i.reply(eph(why));
      }
      const chan = shared.twitchLogin();
      return i.reply(
        eph(
          `🔑 Ton code : **${r.code}**\n` +
            `Écris dans le chat Twitch${chan ? ` de **${chan}**` : ''}, connecté sur **${r.login}** :\n` +
            `\`!lier ${r.code}\`\n` +
            `⏳ Valable ${link.CODE_MINUTES} minutes (<t:${Math.floor(r.expiresAt / 1000)}:R>). Ne le donne à personne.`,
        ),
      );
    },
  },
  {
    category: '📺 Stream',
    data: new SlashCommandBuilder()
      .setName('delier')
      .setDescription('Délier ton compte Twitch (tes ryō restent sur ton portefeuille)')
      .addUserOption((o) => o.setName('membre').setDescription('(staff) Délier le compte d\'un autre membre')),
    async run(i: Interaction) {
      const target = i.options.getUser('membre');
      if (target && target.id !== i.user.id && !shared.isStaffMember(i.member, 'mod')) return i.reply(eph('⛔ Réservé au staff.'));
      const id = target?.id ?? i.user.id;
      const login = link.unlink(id);
      if (!login) return i.reply(eph(target ? `ℹ️ ${target.username} n'a pas de compte Twitch lié.` : 'ℹ️ Aucun compte Twitch lié.'));
      return i.reply(eph(`✂️ Compte Twitch **${login}** délié. Les ryō restent sur le portefeuille ; les rôles Follower / Abonné sont retirés.`));
    },
  },
];
