# Sécurité de Kensei

## Exploitation
- Exécuter le bot avec un utilisateur dédié, sans droits root, avec des permissions Discord limitées au strict nécessaire.
- Restreindre le tableau de bord au réseau d’administration ou à un tunnel SSH. Ne pas exposer les interfaces d’administration sur Internet sans HTTPS et contrôle d’accès.
- Le fichier `.env` et les données de connexion OAuth restent hors Git, avec des permissions 600 pour les fichiers de secrets. Les journaux masquent les valeurs sensibles ; ne pas partager de logs bruts.
- Effectuer une sauvegarde et vérifier la possibilité de restauration avant chaque déploiement, puis vérifier le démarrage et les connexions Discord/Twitch. Ne jamais déployer automatiquement une branche non relue.

## Développement
- Utiliser une branche de travail et une demande de fusion vers `main`. Vérifier les tests, le typage et l’audit des dépendances avant toute mise en production.
- Les tests utilisent des bases temporaires et interdisent les connexions réseau hors de la boucle locale : aucun token de production ne doit être nécessaire.
- Les rôles distribués automatiquement sont vérifiés au moment de leur attribution et ne peuvent pas accorder des privilèges de modération ou de gestion.
- Les médias et téléchargements du tableau de bord sont limités aux sources prévues (liens d'images Discord ; YouTube, SoundCloud et Bandcamp pour la musique), avec des limites de taille et de requêtes.
- Vérifier les alertes npm et les mises à jour de dépendances régulièrement.

## Signalement
Si tu identifies un problème de sécurité, préviens le responsable du dépôt en privé. Ne publie pas de token, de fichier de configuration, de données de membres ou de détails permettant d’abuser d’un serveur en production dans une issue publique. Si un secret a été divulgué, il faut le révoquer et le renouveler.
