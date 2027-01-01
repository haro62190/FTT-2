/**
 * 🕹️ Salons par jeu : pour chaque jeu de la liste d'accueil (Warzone, Fortnite, Minecraft…), un rôle
 * « 🕹️ <jeu> » et un salon « 🕹️┃<jeu> » visible seulement par ceux qui y jouent (et le staff).
 * Le serveur ne se remplit donc pas de salons vides : chacun ne voit que ses jeux.
 * Les membres prennent leurs jeux dans /accueil (ou /jeux). Rien n'est jamais supprimé automatiquement.
 */
const { ActionRowBuilder, ChannelType, MessageFlags, OverwriteType, PermissionFlagsBits: P, SlashCommandBuilder, StringSelectMenuBuilder } = require('discord.js');
const { staffRoles } = require('./shared');
const { db, save } = require('./store');

const CATEGORY = '🕹️ 遊戯 ・ JEUX';
const map = () => (db.gameChannels ??= {});

/** « Call of Duty / Warzone » → « call-of-duty-warzone » (nom de salon Discord) */
const slug = (game) =>
  String(game)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'jeu';
const roleName = (game) => `🕹️ ${game}`.slice(0, 100);
const channelName = (game) => `🕹️┃${slug(game)}`;

/** Les permissions accordées sont limitées à celles du bot (sinon Discord refuse sans Administrateur). */
function grantable(guild, list) {
  const me = guild.members.me;
  if (!me || me.permissions.has(P.Administrator)) return list;
  return list.filter((p) => p !== P.ManageRoles && me.permissions.has(p));
}

function overwrites(guild, roleId) {
  const view = [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.AddReactions, P.EmbedLinks, P.AttachFiles];
  return [
    { id: guild.roles.everyone.id, type: OverwriteType.Role, deny: [P.ViewChannel] },
    { id: guild.client.user.id, type: OverwriteType.Member, allow: grantable(guild, [...view, P.ManageMessages]) },
    { id: roleId, type: OverwriteType.Role, allow: grantable(guild, view) },
    ...staffRoles(guild).map((r) => ({ id: r.id, type: OverwriteType.Role, allow: grantable(guild, [...view, P.ManageMessages]) })),
  ];
}

/**
 * Crée ce qui manque (catégorie, rôles, salons) pour la liste de jeux actuelle. Ne supprime rien.
 * @returns {{ created: string[], ok: string[], errors: string[] }}
 */
async function ensure(guild, log = () => {}) {
  const games = require('./onboarding').gameList();
  const out = { created: [], ok: [], errors: [] };
  let cat = guild.channels.cache.find((c) => c.type === ChannelType.GuildCategory && c.name === CATEGORY);
  if (!cat) {
    cat = await guild.channels.create({ name: CATEGORY, type: ChannelType.GuildCategory, reason: 'Salons par jeu' });
    log(`＋ ${CATEGORY}`);
  }
  for (const game of games) {
    try {
      const m = (map()[game] ??= {});
      let role = (m.roleId && guild.roles.cache.get(m.roleId)) || guild.roles.cache.find((r) => r.name === roleName(game));
      if (!role) {
        role = await guild.roles.create({ name: roleName(game), colors: { primaryColor: 0x5c5c5c }, mentionable: true, reason: 'Salons par jeu' });
        out.created.push(role.name);
      }
      m.roleId = role.id;
      let ch = (m.channelId && guild.channels.cache.get(m.channelId)) || guild.channels.cache.find((c) => c.name === channelName(game) && c.type === ChannelType.GuildText);
      if (!ch) {
        ch = await guild.channels.create({
          name: channelName(game),
          type: ChannelType.GuildText,
          parent: cat.id,
          topic: `Tout sur ${game} : parties, astuces, clips. Cherche des coéquipiers avec /recherche jeu:${game.split(' / ')[0]}`,
          permissionOverwrites: overwrites(guild, role.id),
          reason: 'Salons par jeu',
        });
        out.created.push(`#${ch.name}`);
        log(`＋ #${ch.name}`);
      } else out.ok.push(`#${ch.name}`);
      m.channelId = ch.id;
    } catch (err) {
      out.errors.push(`${game} : ${err.message}`);
    }
  }
  save();
  if (out.created.length) await require('./builder').orderCategories(guild).catch(() => {});
  return out;
}

/** Rôle d'un jeu (ou null) */
function roleFor(guild, game) {
  const id = map()[game]?.roleId;
  return (id && guild.roles.cache.get(id)) || guild.roles.cache.find((r) => r.name === roleName(game)) || null;
}
function channelFor(guild, game) {
  const id = map()[game]?.channelId;
  return (id && guild.channels.cache.get(id)) || null;
}

/** Met les rôles de jeux du membre en accord avec sa liste. Renvoie les jeux ajoutés et retirés. */
async function syncMember(member, games) {
  const added = [];
  const removed = [];
  for (const game of require('./onboarding').gameList()) {
    const role = roleFor(member.guild, game);
    if (!require('./role-safety').safeAutomaticRole(role, member.guild)) continue;
    const want = games.includes(game);
    const has = member.roles.cache.has(role.id);
    if (want && !has) await member.roles.add(role, 'Jeux choisis').then(() => added.push(game)).catch(() => {});
    if (!want && has) await member.roles.remove(role, 'Jeux choisis').then(() => removed.push(game)).catch(() => {});
  }
  return { added, removed };
}

function picker(member) {
  const games = require('./onboarding').gameList();
  return {
    content: '🕹️ **Tes jeux** : coche ceux auxquels tu joues, tu verras leur salon (et les autres joueurs te trouveront).',
    components: [
      new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId('gc:pick')
          .setPlaceholder('Tes jeux')
          .setMinValues(0)
          .setMaxValues(games.length)
          .addOptions(games.map((g, k) => ({ label: g.slice(0, 100), value: String(k), default: !!roleFor(member.guild, g) && member.roles.cache.has(roleFor(member.guild, g).id) }))),
      ),
    ],
    flags: MessageFlags.Ephemeral,
  };
}

async function handleInteraction(i) {
  if (i.customId !== 'gc:pick' || !i.isStringSelectMenu()) return false;
  const games = require('./onboarding').gameList();
  const chosen = i.values.map((v) => games[Number(v)]).filter(Boolean);
  const member = await i.guild.members.fetch(i.user.id);
  const r = await syncMember(member, chosen);
  const links = chosen.map((g) => channelFor(i.guild, g)).filter(Boolean).join(' ');
  await i.update({ content: `✅ C'est noté !${r.added.length ? ` Ajouté : **${r.added.join('**, **')}**.` : ''}${r.removed.length ? ` Retiré : ${r.removed.join(', ')}.` : ''}${links ? `\nTes salons : ${links}` : ''}`, components: [] });
  return true;
}

const commands = [
  {
    category: '🎮 Gaming',
    data: new SlashCommandBuilder().setName('jeux').setDescription('Choisir tes jeux : tu verras leurs salons'),
    async run(i) {
      const member = await i.guild.members.fetch(i.user.id);
      if (!Object.keys(map()).length) return i.reply({ content: 'Les salons par jeu ne sont pas encore créés (staff : `/jeux-salons`).', flags: MessageFlags.Ephemeral });
      return i.reply(picker(member));
    },
  },
  {
    category: '🎮 Gaming',
    staff: true,
    data: new SlashCommandBuilder().setName('jeux-salons').setDescription('Créer les salons et rôles des jeux de la liste d\'accueil (staff)').setDefaultMemberPermissions(P.ManageChannels),
    async run(i) {
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      const r = await ensure(i.guild);
      return i.editReply(
        `🕹️ Salons par jeu : ${r.created.length ? `créé ${r.created.length} élément(s)` : 'rien à créer'}, ${r.ok.length} salon(s) déjà en place.${r.errors.length ? `\n⚠️ ${r.errors.slice(0, 5).join('\n⚠️ ')}` : ''}\nLes membres choisissent leurs jeux avec \`/jeux\` ou \`/accueil\`.`,
      );
    },
  },
];

module.exports = { CATEGORY, slug, roleName, channelName, ensure, roleFor, channelFor, syncMember, picker, handleInteraction, commands };
