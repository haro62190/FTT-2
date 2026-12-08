/**
 * 🔒 KENSEI LAB : passerelle multi-agents SÉPARÉE de Kensei (autre compte Linux, autre application Discord).
 *
 * Kensei ne fait qu'une chose pour le Lab : créer sa structure une seule fois, avec /lab-installer
 * (propriétaire du serveur uniquement), parce que le bot du Lab n'a pas le droit de la créer lui-même.
 * Ce qui existe déjà n'est jamais modifié : seul ce qui manque est créé.
 *
 * Indépendance :
 *  - rien dans config/server.js : /setup, le guardian et le builder ne voient pas ces éléments ;
 *  - l'anti-nuke ne les restaure pas et ne compte pas les webhooks que le bot du Lab crée dans ses salons ;
 *  - aucun rôle ni permission au niveau du serveur pour le bot du Lab : uniquement des permissions
 *    sur la catégorie (les salons sont synchronisés dessus) ;
 *  - Kensei ne s'ajoute pas lui-même : une fois la catégorie fermée, il ne voit plus le Lab.
 */
const { ChannelType, MessageFlags, OverwriteType, PermissionFlagsBits: P, SlashCommandBuilder } = require('discord.js');
const { db, save } = require('./store');

const LAB_BOT_ID = '1579790776475586633';
const MAXIME_ID = '253463116493357056';
const CATEGORY = '🔒 KENSEI LAB';
const ROLES = ['ChatGPT', 'Claude'];
const CHANNELS = ['lab-réunions', 'lab-propositions', 'lab-validations'];

const LAB_BOT_PERMS = ['ViewChannel', 'SendMessages', 'ReadMessageHistory', 'ManageWebhooks', 'CreatePrivateThreads', 'SendMessagesInThreads'];
const MAXIME_PERMS = ['ViewChannel', 'SendMessages', 'ReadMessageHistory', 'SendMessagesInThreads'];

/** IDs mémorisés : { roles: { ChatGPT: id }, category: id, channels: { 'lab-réunions': id } } */
const state = () => (db.lab ??= { roles: {}, category: null, channels: {} });

/** Salon (ou catégorie) du Lab : jamais restauré par l'anti-nuke. */
function isLabChannel(id, parentId = null) {
  const s = db.lab;
  if (!s || !id) return false;
  return id === s.category || Object.values(s.channels ?? {}).includes(id) || (!!s.category && parentId === s.category);
}
const isLabRole = (id) => !!id && Object.values(db.lab?.roles ?? {}).includes(id);

/** Webhook créé par le bot du Lab dans un salon du Lab : ce n'est pas une attaque. */
function isLabWebhook(entry) {
  if (entry?.executorId !== LAB_BOT_ID) return false;
  const channelId = entry.changes?.find((c) => c.key === 'channel_id')?.new ?? entry.extra?.channel?.id ?? entry.target?.channelId;
  return isLabChannel(channelId);
}

/**
 * Permissions de la catégorie. Sans Administrateur, Discord interdit à Kensei d'accorder une permission
 * qu'il n'a pas lui-même : celles-là sont retirées et listées dans `manual` (à cocher à la main).
 */
function overwrites(guild) {
  const me = guild.members.me;
  const can = (name) => me?.permissions.has(P.Administrator) || me?.permissions.has(P[name]);
  const manual = [];
  const pick = (who, names) =>
    names.filter((n) => {
      if (can(n)) return true;
      manual.push(`${who} : ${n}`);
      return false;
    });
  return {
    list: [
      { id: guild.id, type: OverwriteType.Role, deny: [P.ViewChannel] },
      { id: LAB_BOT_ID, type: OverwriteType.Member, allow: pick('bot KENSEI LAB', LAB_BOT_PERMS).map((n) => P[n]) },
      { id: MAXIME_ID, type: OverwriteType.Member, allow: pick('Maxime', MAXIME_PERMS).map((n) => P[n]) },
    ],
    manual,
  };
}

/** Crée ce qui manque (idempotent). Ne modifie ni ne supprime jamais un élément existant. */
async function install(guild, reason = 'KENSEI LAB : installation') {
  const s = state();
  const done = [];
  const kept = [];
  const errors = [];

  const labBot = await guild.members.fetch(LAB_BOT_ID).catch(() => null);
  if (!labBot) return { ok: false, error: `Le bot KENSEI LAB (${LAB_BOT_ID}) n'est pas sur le serveur : invite-le d'abord (sans permission).` };
  const maxime = await guild.members.fetch(MAXIME_ID).catch(() => null);
  if (!maxime) return { ok: false, error: `Le membre ${MAXIME_ID} n'est pas sur le serveur.` };

  // Rôles : permissions 0, mentionnables, non affichés à part, donnés à personne
  for (const name of ROLES) {
    const role = guild.roles.cache.get(s.roles[name]) ?? guild.roles.cache.find((r) => r.name === name && !r.managed);
    if (role) {
      s.roles[name] = role.id;
      kept.push(`🎭 ${name}`);
      continue;
    }
    const created = await guild.roles
      .create({ name, permissions: 0n, mentionable: true, hoist: false, reason })
      .catch((e) => errors.push(`🎭 ${name} : ${e.message}`) && null);
    if (created) {
      s.roles[name] = created.id;
      done.push(`🎭 ${name}`);
    }
  }
  save();

  const { list, manual } = overwrites(guild);
  const isCat = (c) => c?.type === ChannelType.GuildCategory;
  let category = guild.channels.cache.get(s.category);
  if (!isCat(category)) category = guild.channels.cache.find((c) => isCat(c) && c.name === CATEGORY);
  const newCategory = !category;
  if (newCategory) {
    // Créée ouverte, puis fermée en dernier : une fois fermée, Kensei ne la voit plus
    category = await guild.channels.create({ name: CATEGORY, type: ChannelType.GuildCategory, reason }).catch((e) => errors.push(`📁 ${CATEGORY} : ${e.message}`) && null);
    if (!category) return { ok: false, error: errors.join('\n'), done, kept };
  } else kept.push(`📁 ${CATEGORY}`);
  s.category = category.id;
  save();

  for (const name of CHANNELS) {
    const existing = guild.channels.cache.get(s.channels[name]) ?? guild.channels.cache.find((c) => c.parentId === category.id && c.name === name);
    if (existing) {
      s.channels[name] = existing.id;
      kept.push(`#${name}`);
      continue;
    }
    // Mêmes permissions que la catégorie = salon synchronisé
    const created = await guild.channels
      .create({ name, type: ChannelType.GuildText, parent: category.id, permissionOverwrites: list, reason })
      .catch((e) => errors.push(`#${name} : ${e.message}`) && null);
    if (created) {
      s.channels[name] = created.id;
      done.push(`#${name}`);
    }
  }
  save();

  if (newCategory) {
    const ok = await category.permissionOverwrites.set(list, reason).then(() => true).catch((e) => errors.push(`📁 permissions de ${CATEGORY} : ${e.message}`) && false);
    if (ok) done.push(`📁 ${CATEGORY} (fermée)`);
  }
  return { ok: errors.length === 0, done, kept, errors, manual: newCategory ? manual : [] };
}

function report(r) {
  if (r.error && !r.done) return `❌ ${r.error}`;
  const lines = [r.ok ? '✅ **KENSEI LAB** installé.' : '⚠️ **KENSEI LAB** installé en partie.'];
  if (r.done?.length) lines.push(`**Créé :** ${r.done.join(', ')}`);
  if (r.kept?.length) lines.push(`**Déjà là (non modifié) :** ${r.kept.join(', ')}`);
  if (r.error) lines.push(`**Erreur :** ${r.error}`);
  if (r.errors?.length) lines.push(`**Erreurs :**\n${r.errors.map((e) => `• ${e}`).join('\n')}`);
  if (r.manual?.length)
    lines.push(
      `**À cocher à la main** (clic droit sur la catégorie → Modifier → Permissions) — Kensei n'a pas ces droits, Discord lui interdit de les donner :\n${r.manual.map((m) => `• ${m}`).join('\n')}`,
    );
  return lines.join('\n').slice(0, 1900);
}

const commands = [
  {
    category: '🛡️ Modération',
    staff: true,
    data: new SlashCommandBuilder()
      .setName('lab-installer')
      .setDescription('Créer une fois la catégorie KENSEI LAB et ses rôles (propriétaire uniquement)')
      .setDefaultMemberPermissions(0n),
    async run(i) {
      if (i.user.id !== i.guild?.ownerId) return i.reply({ content: '⛔ Réservé au propriétaire du serveur.', flags: MessageFlags.Ephemeral });
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      const r = await install(i.guild, `KENSEI LAB : installation par ${i.user.username}`);
      console.log(`🔒 KENSEI LAB : ${r.ok ? 'installé' : 'installation incomplète'} (créé : ${r.done?.length ?? 0}, déjà là : ${r.kept?.length ?? 0})`);
      return i.editReply({ content: report(r) });
    },
  },
];

module.exports = { install, report, isLabChannel, isLabRole, isLabWebhook, LAB_BOT_ID, MAXIME_ID, CATEGORY, ROLES, CHANNELS, commands };
