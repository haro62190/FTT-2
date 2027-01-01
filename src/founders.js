/**
 * 🥷 Ronins Fondateurs : les 10 premiers membres (hors staff) à accepter le règlement.
 * Chaque place est définitive (db.founders) : un Fondateur qui part puis revient retrouve son rôle
 * sans prendre de nouvelle place. Quand la 10e place est prise, une annonce part une seule fois
 * (db.foundersAnnounced).
 */
const { PermissionFlagsBits: P } = require('discord.js');
const { db, save } = require('./store');

const MAX_FOUNDERS = 10;

const isStaff = (member) => !!member.permissions?.has?.(P.ManageMessages) || require('./shared').isStaffMember(member);

/**
 * À appeler juste après l'ajout du rôle Membre.
 * Renvoie 'returning' (rôle rendu), 'new' (nouvelle place) ou null (rien à faire).
 */
async function onMemberGranted(member) {
  const { findRole, channelFor } = require('./shared');
  db.founders ??= [];
  const role = findRole(member.guild, 'founder');

  if (db.founders.includes(member.id)) {
    if (require('./role-safety').safeAutomaticRole(role, member.guild) && !member.roles.cache.has(role.id)) await member.roles.add(role, 'Ronin Fondateur de retour').catch((e) => console.error('Fondateur :', e.message));
    return 'returning';
  }
  if (member.user?.bot || isStaff(member) || db.founders.length >= MAX_FOUNDERS) return null;

  // Place réservée avant tout `await` : deux clics simultanés ne peuvent pas prendre la même place.
  db.founders.push(member.id);
  const rank = db.founders.length;
  const complete = rank === MAX_FOUNDERS && !db.foundersAnnounced;
  if (complete) db.foundersAnnounced = true;
  save();

  if (require('./role-safety').safeAutomaticRole(role, member.guild)) await member.roles.add(role, `Ronin Fondateur n°${rank}`).catch((e) => console.error('Fondateur :', e.message));
  else console.warn('Rôle 🥷 Ronin Fondateur introuvable (lance la mise à jour du serveur) : place enregistrée quand même.');

  const welcome = channelFor(member.guild, 'welcome');
  if (welcome) {
    await welcome.send(`🥷 ${member} devient **Ronin Fondateur n°${rank}/${MAX_FOUNDERS}** ! Merci d'être là depuis le début.`).catch((e) => console.error('Fondateur :', e.message));
    if (complete) {
      const names = db.founders.map((id) => `<@${id}>`).join(', ');
      await welcome.send(`⚔️ Les ${MAX_FOUNDERS} Ronins Fondateurs sont au complet ! Merci à ${names} d'avoir ouvert la voie du clan.`).catch((e) => console.error('Fondateurs :', e.message));
    }
  }
  return 'new';
}

module.exports = { onMemberGranted, MAX_FOUNDERS };
