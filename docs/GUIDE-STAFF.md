# 🛡️ Guide du staff — 剣聖 Kensei

> Réservé au staff (modération et administration). Généré automatiquement (`npm run guide`). Dans Discord : salon 📘┃guide-staff ou `/guide staff:true`. Le guide des membres : [GUIDE.md](GUIDE.md).

## Réflexes

**🎖️ Les grades du staff**
🏯 **Gardien** — responsable de la modération : bannir, expulser, mute, `/lockdown`, événements, copie de la base.
🛡️ **Modérateur** — expulser, mute sans limite, avertissements (et les effacer), annonces, pseudos. Pas de ban.
🔰 **Sentinelle** — supprimer des messages, avertir, mute 1 h maximum, déplacer en vocal. Ni kick ni ban : appelle un Modérateur.

**🧭 Rappels pour le staff**
• Les commandes de modération respectent la hiérarchie : impossible d'agir sur un grade égal ou supérieur au sien.
• Toutes les actions (kick, ban, mute, rôles, messages supprimés…) sont notées dans 📋┃logs, avec leur auteur.
• En cas de raid : `/lockdown action:Activer`. L'anti-raid et l'anti-nuke se déclenchent aussi tout seuls (alertes dans 🚨┃alertes-sécurité).
• Les commandes qui modifient le serveur (`/setup`, `/restore`…) montrent d'abord ce qu'elles vont faire et demandent une confirmation.
• Les signalements arrivent dans 🚩┃signalements : « Je m'en occupe » puis « Résolu » ou « Sans suite » (le membre est prévenu en MP).
• Préfère la **quarantaine** (`/quarantaine`) à l'expulsion quand tu as un doute : c'est réversible avec `/liberer`.
• Les candidatures (📝┃candidatures) sont traitées par le staff senior avec les boutons Accepter / Refuser.

**🎉 Animer le serveur**
• Pendant les lives : `/quiz`, `/prono` (paris en ryō, résultat avec `/prono resultat`), `/vote`. Les moments forts du chat Twitch sont signalés dans 🛡️┃staff : pensez à clipper !
• Gaming : `/soiree` (réservations), `/tournoi-admin` (créer, lancer, résultats), `/match` pour le classement Elo.
• Communauté : `/defi` (objectif commun), `/boost` (XP ou ryō multipliés), `/giveaway`.
• Chaque lundi, un rapport arrive dans 🛡️┃staff : salons inutilisés, meilleurs créneaux, idées d'événements.
• Presque tout se règle aussi sur le **tableau de bord web** (administrateurs) : centre d'alertes 🔔, éditeur de messages, tournois, soirées…

## Commandes

### 🛡️ Modération

| Commande | Ce qu'elle fait |
|---|---|
| `/clear nombre: [membre:]` | Supprimer des messages dans ce salon |
| `/warn membre: raison:` | Avertir un membre |
| `/warns membre:` | Voir les avertissements d'un membre |
| `/clearwarns membre:` | Effacer les avertissements d'un membre |
| `/mute membre: duree: [raison:]` | Rendre un membre muet temporairement (timeout) |
| `/unmute membre:` | Rendre la parole à un membre |
| `/kick membre: [raison:]` | Expulser un membre |
| `/ban membre: [raison:] [supprimer_messages:]` | Bannir un membre |
| `/lockdown action: [minutes:]` | Verrouiller le serveur (raid) : invitations en pause, nouveaux arrivants expulsés |
| `/quarantaine membre: [raison:] [duree:]` | Isoler un membre dans 🏚️┃cachot (ses rôles lui seront rendus) |
| `/liberer membre:` | Sortir un membre de quarantaine (rend ses rôles) |

### 📢 Staff

| Commande | Ce qu'elle fait |
|---|---|
| `/annonce message: [titre:] [mention:]` | Publier une annonce dans le salon annonces |
| `/embed description: [titre:] [salon:] [couleur:] [image:] [miniature:] [pied:] [mention:]` | Publier un message intégré personnalisé |
| `/evenement titre: date: [description:] [duree:] [lieu:] [mention:]` | Créer un événement Discord et l'annoncer |

### 🎉 Animation

| Commande | Ce qu'elle fait |
|---|---|
| `/giveaway lancer prix: duree: [gagnants:] [salon:] [mention:]` | Lancer un giveaway |
| `/giveaway terminer message:` | Terminer maintenant |
| `/giveaway relancer message:` | Tirer un nouveau gagnant |
| `/defi titre: type: objectif: [jours:] [recompense:]` | Lancer un défi collectif (staff) |

### 🎮 Gaming

| Commande | Ce qu'elle fait |
|---|---|
| `/match jeu: gagnants: perdants:` | Enregistrer le résultat d'un match pour le classement (staff) |
| `/tournoi-admin creer nom: jeu: [taille:] [places:] [date:] [prix:]` | Créer un tournoi et ouvrir les inscriptions |
| `/tournoi-admin lancer tournoi:` | Fermer les inscriptions et générer le tableau |
| `/tournoi-admin resultat tournoi: match: gagnant:` | Valider le gagnant d'un match |
| `/tournoi-admin annuler tournoi:` | Annuler un tournoi |
| `/soiree titre: date: places: [jeu:] [vocal:]` | Organiser une soirée gaming avec réservation de places (staff) |
| `/jeux-salons` | Créer les salons et rôles des jeux de la liste d'accueil (staff) |

### 📺 Stream

| Commande | Ce qu'elle fait |
|---|---|
| `/quiz lancer question: bonne: mauvaise1: [mauvaise2:] [mauvaise3:] [secondes:] [recompense:] [garder:]` | Poser une question |
| `/quiz hasard [secondes:] [recompense:]` | Poser une question au hasard de la banque |
| `/vote question: choix1: choix2: [choix3:] [choix4:] [choix5:] [minutes:]` | Lancer un vote pendant le live (staff) |
| `/prono creer question: choix1: choix2: [choix3:] [choix4:] [minutes:]` | Ouvrir les paris |
| `/prono resultat prono: gagnant:` | Donner la bonne issue et payer les gagnants |
| `/prono annuler prono:` | Annuler et rembourser tout le monde |

### ⭐ Niveaux

| Commande | Ce qu'elle fait |
|---|---|
| `/boost lancer heures: [xp:] [ryo:] [raison:]` | Démarrer un boost |
| `/boost arreter` | Arrêter le boost en cours |
| `/boost voir` | Voir le boost en cours |

### 💰 Ryō & jeux

| Commande | Ce qu'elle fait |
|---|---|
| `/ryo-admin membre: montant:` | Ajouter ou retirer des ryō à un membre (staff) |

### 📊 Statistiques

| Commande | Ce qu'elle fait |
|---|---|
| `/stats rafraichir` | Mettre à jour les salons compteurs maintenant |
| `/stats tiktok nombre:` | Valeur de secours pour TikTok, utilisée si la lecture automatique échoue |
| `/stats youtube nombre:` | Valeur de secours pour YouTube, utilisée si la lecture automatique échoue |

### 🏯 Kensei

| Commande | Ce qu'elle fait |
|---|---|
| `/setup` | Construire tout le serveur : rôles, salons, permissions, messages, paramètres |
| `/roles` | Créer / mettre à jour les rôles (couleurs, permissions, hiérarchie) |
| `/channels` | Créer / mettre à jour les catégories, salons et permissions |
| `/logo [image:] [appliquer:] [reinitialiser:]` | Changer le logo du serveur et l'avatar du bot |
| `/welcome voir` | Voir la configuration actuelle |
| `/welcome bienvenue [message:] [actif:]` | Modifier le message de bienvenue |
| `/welcome depart [message:] [actif:]` | Modifier le message de départ |
| `/welcome tester` | Prévisualiser les deux messages avec ton profil |
| `/moderation voir` | Voir les réglages |
| `/moderation regler parametre: valeur:` | Modifier un seuil |
| `/moderation protections [invitations:] [antinuke:]` | Activer / désactiver une protection |
| `/moderation confiance membre: ajouter:` | Ajouter / retirer quelqu'un de la liste de confiance (ignoré par l'anti-nuke) |
| `/config voir` | Voir tous les paramètres |
| `/config niveaux [actif:] [annonce:]` | Système de niveaux |
| `/config recompense niveau: [role:]` | Rôle donné automatiquement à un niveau |
| `/config notifications [twitch:] [tiktok:]` | Alertes automatiques |
| `/config salons [annonces_live:] [activite_twitch:] [par_defaut:]` | Choisir les salons des annonces Twitch |
| `/config reinitialiser partie:` | Remettre une partie des réglages par défaut |
| `/automod voir` | Voir les règles et les mots interdits |
| `/automod appliquer` | Créer / mettre à jour les règles AutoMod |
| `/automod ajouter-mot mot:` | Interdire un mot (* = joker, ex : *arnaque*) |
| `/automod retirer-mot mot:` | Ne plus interdire un mot |
| `/automod desactiver` | Désactiver les règles Ronin (les autres règles AutoMod ne sont pas touchées) |
| `/statut` | État du bot : temps de marche, latence, version, sauvegardes |
| `/commande ajouter nom: reponse: [encadre:]` | Créer ou modifier une commande |
| `/commande retirer nom:` | Supprimer une commande |
| `/commande liste` | Voir les commandes |
| `/emoji ajouter image: [nom:]` | Ajouter un émoji (PNG, JPEG, WebP ou GIF animé, 256 Ko max) |
| `/emoji supprimer nom:` | Supprimer un émoji |
| `/emoji liste` | Voir les émojis et les places restantes |
| `/emoji pack` | Installer le pack d'émojis du serveur (mdr, rage, POG, hype, neko…) |
| `/guardian` | 🛡️ Kensei Guardian : contrôle complet du bot maintenant (staff) |

### 💾 Sauvegardes

| Commande | Ce qu'elle fait |
|---|---|
| `/backup creer [nom:]` | Créer une sauvegarde |
| `/backup liste` | Voir les sauvegardes |
| `/backup copie-base` | Envoyer maintenant une copie de la base dans 💾┃sauvegardes |
| `/backup exporter id:` | Télécharger une sauvegarde (fichier .json) |
| `/backup supprimer id:` | Supprimer une sauvegarde |
| `/restore [id:] [fichier:]` | Restaurer une sauvegarde (recrée ce qui manque, ne supprime rien) |
| `/secours etat` | Voir l'état de la copie de secours |
| `/secours copier` | Faire une copie de secours maintenant (serveur principal) |
| `/secours restaurer [messages:]` | Tout recopier sur CE serveur (à lancer sur le serveur de secours) |
| `/secours prevenir` | Envoyer le lien du serveur de secours aux membres en MP |
