# 🛠️ Installation de Kensei (Discord + Twitch) sur le VPS

Un seul projet, un seul processus, une seule base SQLite (`data/ronin.db`), une seule config communautaire (`config/communaute.json`).
Le bot Twitch (chat, ryo, duels, omikuji, minuterie, événements de la chaîne) fait désormais partie de Kensei.

> 🔐 **Secrets** : ils vont **uniquement** dans `.env` (et `data/twitch-tokens.json`, créé par le bot en mode 600).
> Les deux sont ignorés par git. Ne les colle jamais dans Discord, une capture d'écran ou un message.

---

## 1. Prérequis

| Quoi | Pourquoi | Vérifier |
|---|---|---|
| **Node.js 22.18 ou plus récent** | le module Twitch est en TypeScript, exécuté directement par Node | `node -v` |
| git, ffmpeg, yt-dlp | mises à jour, musique | `git --version` · `ffmpeg -version` · `yt-dlp --version` |
| pm2 **ou** systemd | garder le bot allumé | `pm2 -v` ou `systemctl --version` |

Node trop ancien ? (le bot démarre, mais **sans** le module Twitch, et les mises à jour automatiques sont refusées par les tests)

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt-get install -y nodejs
node -v   # doit afficher v22.18 ou plus
```

## 2. Mettre à jour le code

```bash
cd /root/bot
git pull
npm ci --omit=dev
npm test          # tout doit être vert avant de redémarrer
```

## 3. Remplir `.env`

Copie les nouvelles lignes de `.env.example` dans ton `.env` (`nano /root/bot/.env`) :

| Variable | À quoi elle sert |
|---|---|
| `TWITCH_CHANNEL` | ta chaîne (ex. `haro62190`) |
| `TWITCH_CLIENT_ID`, `TWITCH_CLIENT_SECRET` | ton application Twitch (dev.twitch.tv/console/apps) |
| `TWITCH_BOT_USERNAME`, `TWITCH_BOT_TOKEN` | le **compte du bot** dans le chat — droits `chat:read chat:edit` |
| `TWITCH_ACCESS_TOKEN`, `TWITCH_REFRESH_TOKEN` | **ton** compte streamer — droits `moderator:read:followers channel:read:subscriptions bits:read` |

Les anciens noms de l'ancien bot (`BOT_USERNAME`, `BOT_OAUTH_TOKEN`) marchent encore.

**Obtenir les jetons gratuitement, sans site tiers** — avec la Twitch CLI officielle, depuis ton PC :

1. Dans ton application Twitch, ajoute l'URL de redirection `http://localhost:3000`.
2. `twitch configure` (colle Client ID et Client Secret), puis :
   - jeton streamer (connecté sur **ton** compte dans le navigateur) :
     `twitch token -u -s "moderator:read:followers channel:read:subscriptions bits:read"`
   - jeton du bot (connecté sur le **compte du bot**) :
     `twitch token -u -s "chat:read chat:edit"`
3. Recopie *Access Token* et *Refresh Token* dans `.env` sur le VPS, sans les montrer à personne.

Le compte du bot doit être **modérateur** de ta chaîne : dans ton chat, `/mod nom_du_bot`.

## 4. Importer les données de l'ancien bot Twitch (une seule fois)

Copie `data.json` et `tokens.json` de l'ancien bot sur le VPS (par `scp`, pas par Discord), puis :

```bash
cd /root/bot
npm run migrate:twitch -- /chemin/vers/data.json /chemin/vers/tokens.json
```

- viewers, ryo et citations sont importés dans `data/ronin.db` ;
- les jetons sont copiés dans `data/twitch-tokens.json` (mode 600) ;
- relancer la commande ne double rien (le fichier déjà importé est reconnu).

Ensuite, **supprime** les copies de `data.json` / `tokens.json` et **arrête l'ancien bot Twitch** (sinon deux bots répondent dans le chat).

## 5. Discord

1. Redémarre le bot : `pm2 restart bot-discord --update-env` (ou `systemctl restart kensei`).
2. Sur Discord, `/setup` : crée les rôles 🌾 Paysan → 🏯 Shogun, 🟣 Follower, renomme ⚔️ Ronin en ⛩️ Membre, et crée le salon d'activité Twitch.
3. Paramètres du serveur → Rôles : **le rôle de Kensei doit être au-dessus** des rôles de rang, 🟣 Follower et ⭐ Abonné Twitch. Kensei ne touche jamais à un rôle placé au-dessus de lui.
4. Choisir les salons si besoin : `/config salons annonces_live:` et `activite_twitch:`.
5. Activer/couper le bot du chat : site → 🧩 Modules → « Bot du chat Twitch ».

**Liaison Twitch ↔ Discord** pour les membres : `/lier pseudo` sur Discord → un code à 6 caractères (10 min) → `!lier CODE` dans le chat Twitch depuis ce compte. Les ryo Twitch rejoignent le portefeuille Discord, le rang et les rôles suivent. `/delier` pour annuler (les ryō restent).

## 6. Option : systemd au lieu de pm2

```bash
pm2 delete bot-discord && pm2 save          # une seule méthode à la fois !
cp /root/bot/deploy/kensei.service /etc/systemd/system/kensei.service
systemctl daemon-reload
systemctl enable --now kensei
systemctl status kensei                      # « active (running) »
journalctl -u kensei -f                      # les logs (Ctrl+C pour quitter)
```

Mises à jour automatiques avec systemd : remplace la ligne cron par

```bash
*/5 * * * * SERVICE=kensei /root/bot/scripts/update.sh >> /root/bot/update.log 2>&1
```

## 7. Sauvegarde de la base

```bash
npm run backup:db                     # → data/sauvegardes-base/ronin-AAAAMMJJ-HHMMSS.db (14 gardées)
```

Copie cohérente même bot allumé, vérifiée (`integrity_check`), lisible par root seulement. Les jetons **ne sont pas** copiés.
Chaque nuit à 3 h 17 :

```bash
(crontab -l; echo "17 3 * * * cd /root/bot && node scripts/backup-db.js >> /root/bot/update.log 2>&1") | crontab -
```

Pour une copie hors du VPS, depuis ton PC : `scp root@IP_DU_VPS:/root/bot/data/sauvegardes-base/ronin-*.db .`

**Restaurer** : arrête le bot, puis
`cp data/sauvegardes-base/ronin-XXXX.db data/ronin.db && rm -f data/ronin.db-wal data/ronin.db-shm`, puis redémarre.

(La sauvegarde de la **structure du serveur Discord**, `/backup`, reste en place ; elle est différente.)

## 8. Vérifier que tout marche

| Test | Résultat attendu |
|---|---|
| `pm2 logs bot-discord --lines 50` (ou `journalctl -u kensei -n 50`) | `💬 Chat Twitch : connecté sur #…` et `📡 Événements Twitch actifs pour …` |
| `!ryo` dans le chat Twitch | le bot répond avec ton solde et ton rang |
| `/lier ton_pseudo` puis `!lier CODE` | message privé de Kensei, rôle de rang donné |
| `/ryo`, `/classement type:Ryō`, `/duel` | réponses sur Discord |
| follow de test sur Twitch | message dans le salon d'activité, rôle 🟣 Follower si le compte est lié |
| `/statut` sur Discord, et la page ❤️ Santé du site (`/sante`) | tout au vert |

## 9. Ce qui est testé, et ce qui ne l'est pas

**Testé automatiquement** (`npm test`, et avant chaque mise à jour du VPS) :
- commandes du chat avec les mêmes résultats que l'ancien bot (tests portés de son `test.js`) ;
- protocole du chat Twitch contre un faux serveur (connexion, PING, reconnexion, file d'envoi, jeton masqué dans les logs) ;
- EventSub contre un faux serveur (abonnements, keepalive, reconnexion, renouvellement du jeton, doublons) ;
- liaison (code à usage unique, mauvais compte, expiration, compte déjà pris, fusion des ryo, déliement) ;
- rangs et rôles Follower / Abonné avec un faux Discord et une fausse API Twitch, y compris un rôle au-dessus du bot ;
- moteur de duels commun Discord/Twitch, /ryo, classements, migration de `data.json` (sans double import), sauvegarde de la base.

**Pas testé en vrai** (impossible depuis l'environnement de développement) :
- connexion réelle à Twitch (chat et EventSub) avec tes jetons ;
- boutons et rôles sur ton vrai serveur Discord ;
- import de ton vrai `data.json` ;
- le service systemd sur le VPS.

→ Fais les vérifications du § 8 après la mise en place, et envoie-moi les erreurs éventuelles (**sans** jetons : Kensei les masque déjà dans ses logs).
