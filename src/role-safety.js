/** Guards every automatic/user-triggered role grant; staff actions remain separate. */
const { PermissionFlagsBits: P } = require('discord.js');
const config = require('../config/server');

const DANGEROUS = Object.entries(P).filter(([name]) => /^(?:Administrator|Manage|Moderate|BanMembers|KickMembers|MuteMembers|DeafenMembers|MoveMembers|ViewAuditLog|MentionEveryone)/.test(name)).map(([, bit]) => bit);
const STAFF_NAMES = new Set(config.roles.filter((r) => r.staff || r.admin || r.key === 'quarantine').flatMap((r) => [r.name, ...(r.formerNames ?? [])]));

function hasDangerous(permissions) {
  return !permissions?.has || DANGEROUS.some((permission) => permissions.has(permission, false));
}

function safeAutomaticRole(role, guild = role?.guild) {
  if (!role || role.managed || role.editable !== true || role.id === guild?.id || role.id === guild?.roles?.everyone?.id) return false;
  if (STAFF_NAMES.has(role.name) || hasDangerous(role.permissions)) return false;
  // Discord allows sensitive privileges to be assigned by channel overrides too.
  for (const channel of guild?.channels?.cache?.values?.() ?? []) {
    const overwrite = channel.permissionOverwrites?.cache?.get(role.id);
    if (overwrite && hasDangerous(overwrite.allow)) return false;
  }
  return true;
}

module.exports = { safeAutomaticRole };
