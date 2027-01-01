import '../setup.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { PermissionsBitField } from 'discord.js';
import economy from '../../src/economy.js';
import shared from '../../src/shared.js';
import { bus } from '../../src/bus.mts';
import { balance, discordOwner, twitchOwner } from '../../src/economy-core.mts';
import * as tdb from '../../src/twitch/db.mts';
import * as link from '../../src/twitch/link.mts';
import * as roles from '../../src/twitch/roles.mts';

/** Faux serveur Discord : rôles du config, certains non modifiables (au-dessus du bot) */
function fakeGuild(locked: string[] = []) {
  const all = (shared.config.roles as { key: string; name: string }[]).map((d, n) => ({ id: `r${n}`, name: d.name, editable: !locked.includes(d.key), permissions: new PermissionsBitField(0n) }));
  const members = new Map<string, ReturnType<typeof member>>();
  function member(id: string) {
    const set = new Set<string>();
    const dms: string[] = [];
    return {
      id,
      dms,
      set,
      user: { bot: false },
      send: async (t: unknown) => void dms.push(String(t)),
      roles: { cache: { has: (r: string) => set.has(r) }, add: async (r: { id: string }) => void set.add(r.id), remove: async (r: { id: string }) => void set.delete(r.id) },
    };
  }
  const guild = {
    roles: { cache: { find: (fn: (r: (typeof all)[0]) => boolean) => all.find(fn), get: (id: string) => all.find((r) => r.id === id) } },
    members: {
      cache: { get: (id: string) => members.get(id) },
      fetch: async (id: string) => {
        if (!members.has(id)) members.set(id, member(id));
        return members.get(id)!;
      },
    },
  };
  const names = (id: string) => [...(members.get(id)?.set ?? [])].map((r) => all.find((x) => x.id === r)!.name).sort();
  return { guild, names, member: (id: string) => members.get(id)! };
}

test('liaison : code à usage unique, bon compte uniquement, fusion des ryo', () => {
  tdb.updateViewer('kenji', { ryo: 120 });
  economy.add('900', 30);
  const events: string[] = [];
  const off = bus.on('link.created', ({ discordId, login, merged }) => events.push(`${discordId}:${login}:${merged}`));

  assert.deepEqual(link.requestLink('900', 'pas valide!'), { ok: false, reason: 'invalid' });
  const r = link.requestLink('900', '@Kenji');
  assert.ok(r.ok);
  assert.match(r.code, /^[A-HJ-NP-Z2-9]{6}$/, 'pas de 0/O ni 1/I');

  assert.equal(link.confirmLink('voleur', r.code).ok, false, 'un autre compte Twitch ne peut pas utiliser le code');
  assert.deepEqual(link.confirmLink('voleur', r.code), { ok: false, reason: 'wrong-account' });
  assert.deepEqual(link.confirmLink('kenji', 'ZZZZZZ'), { ok: false, reason: 'unknown' });

  const ok = link.confirmLink('Kenji', r.code.toLowerCase());
  assert.deepEqual(ok, { ok: true, discordId: '900', login: 'kenji', merged: 120 });
  assert.equal(balance(discordOwner('900')), 150, 'les ryo Twitch rejoignent le portefeuille Discord');
  assert.equal(tdb.viewer('kenji').ryo, 0);
  assert.equal(twitchOwner('kenji'), 'd:900', 'les gains Twitch vont maintenant sur Discord');
  assert.deepEqual(link.confirmLink('kenji', r.code), { ok: false, reason: 'unknown' }, 'usage unique');
  assert.deepEqual(events, ['900:kenji:120']);

  assert.deepEqual(link.requestLink('900', 'autre'), { ok: false, reason: 'already-linked' });
  assert.deepEqual(link.requestLink('901', 'kenji'), { ok: false, reason: 'login-taken' });
  off();
});

test('liaison : code expiré, compte pris entre-temps, commande !lier du chat', () => {
  const t0 = 1_000_000;
  const r = link.requestLink('910', 'yuki', t0);
  assert.ok(r.ok);
  assert.deepEqual(link.confirmLink('yuki', r.code, t0 + link.CODE_MINUTES * 60_000 + 1), { ok: false, reason: 'expired' });
  assert.equal(tdb.peekCode(r.code), null, 'le code expiré est effacé');

  // Deux membres demandent le même compte : le premier qui valide gagne, l'autre code devient inutile
  const a = link.requestLink('920', 'hana');
  const b = link.requestLink('921', 'hana');
  assert.ok(a.ok && b.ok);
  assert.equal(link.confirmLink('hana', a.code).ok, true);
  assert.deepEqual(link.confirmLink('hana', b.code), { ok: false, reason: 'taken' });

  const user = { login: 'sora', display: 'Sora' };
  assert.match(link.chatCommand({ user }, [])[0], /\/lier sora/);
  const c = link.requestLink('930', 'sora');
  assert.ok(c.ok);
  assert.match(link.chatCommand({ user: { login: 'pirate', display: 'Pirate' } }, [c.code])[0], /autre compte/);
  assert.match(link.chatCommand({ user }, [c.code])[0], /lié à Discord/);
});

test('déliement : les ryo restent, événement émis, rien à délier ensuite', () => {
  const r = link.requestLink('940', 'momo');
  assert.ok(r.ok);
  link.confirmLink('momo', r.code);
  economy.add('940', 10);
  const seen: string[] = [];
  const off = bus.on('link.removed', ({ login }) => seen.push(login));
  assert.equal(link.unlink('940'), 'momo');
  assert.equal(link.unlink('940'), null);
  assert.deepEqual(seen, ['momo']);
  assert.equal(balance(discordOwner('940')), 10);
  assert.equal(twitchOwner('momo'), 't:momo');
  off();
});

test('rangs : un seul rôle de rang, selon les ryō, et changement au passage de palier', async () => {
  const { guild, names } = fakeGuild();
  economy.add('950', 120);
  assert.equal(await roles.syncRank(guild, '950'), 'Ashigaru');
  assert.deepEqual(names('950'), ['🗡️ Ashigaru']);
  economy.add('950', 2000);
  assert.equal(await roles.syncRank(guild, '950'), 'Samouraï');
  assert.deepEqual(names('950'), ['⚔️ Samouraï'], 'l\'ancien rang est retiré');
});

test('rôles : jamais de modification d\'un rôle au-dessus du bot', async () => {
  const { guild, names } = fakeGuild(['rank_shogun']);
  economy.add('960', 6000);
  assert.equal(await roles.syncRank(guild, '960'), 'Shogun');
  assert.deepEqual(names('960'), [], 'rôle Shogun non modifiable : ignoré, aucun autre rang donné à tort');
});

test('rôles Twitch : Follower / Abonné selon l\'API, retirés si perdus ou au déliement', async () => {
  const { guild, names } = fakeGuild();
  const r = link.requestLink('970', 'neko');
  assert.ok(r.ok);
  link.confirmLink('neko', r.code);
  let state = { follower: true, tier: '1000' as string | null };
  const calls: string[] = [];
  const helix = async (p: string) => {
    calls.push(p);
    const body = p.startsWith('/users')
      ? { data: [{ id: '77', login: 'neko' }] }
      : p.startsWith('/channels/followers')
        ? { data: state.follower ? [{ user_id: '77' }] : [] }
        : { data: state.tier ? [{ tier: state.tier }] : [] };
    return new Response(JSON.stringify(body));
  };
  assert.equal(await roles.checkStatuses(guild, helix, '1', ['neko']), 1);
  assert.deepEqual(names('970'), ['⭐ Abonné Twitch', '🟣 Follower']);
  assert.ok(calls.some((c) => c.includes('broadcaster_id=1&user_id=77')));

  state = { follower: true, tier: null };
  await roles.checkStatuses(guild, helix, '1', ['neko']);
  assert.deepEqual(names('970'), ['🟣 Follower'], 'abonnement terminé : rôle retiré');

  link.unlink('970');
  await roles.syncTwitchRoles(guild, '970');
  assert.deepEqual(names('970'), [], 'délié : rôles Twitch retirés');
});

test('bus → rôles : follow en direct, message privé à la liaison', async () => {
  const { guild, names, member } = fakeGuild();
  const stop = roles.start(guild);
  try {
    const r = link.requestLink('980', 'tora');
    assert.ok(r.ok);
    link.confirmLink('tora', r.code);
    await new Promise((res) => setTimeout(res, 20));
    assert.match(member('980').dms[0], /tora.*lié.*Rang : \*\*Paysan\*\*/s);
    assert.deepEqual(names('980'), ['🌾 Paysan']);
    bus.emit('twitch.follow', { user: { login: 'tora', display: 'Tora' } });
    await new Promise((res) => setTimeout(res, 20));
    assert.deepEqual(names('980'), ['🌾 Paysan', '🟣 Follower']);
  } finally {
    stop();
  }
});
