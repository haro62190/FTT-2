# Prompt d'installation : outils Claude Code

Copie-colle tout le bloc ci-dessous dans une nouvelle session Claude Code, ouverte sur le projet où tu veux tout installer.

---

```text
Installe ces outils Claude Code dans le dossier .claude/ du projet actuel (pas dans ~/.claude), puis commite et pousse sur la branche de travail. Clone chaque dépôt dans un dossier temporaire, lis ce que tu copies avant de l'installer, et ne garde pas les clones dans le projet.

1. everything-claude-code — https://github.com/worldflowai/everything-claude-code
   - Copie agents/*.md dans .claude/agents/
   - Copie commands/*.md dans .claude/commands/
   - Copie rules/*.md dans .claude/rules/
   - Copie contexts/*.md dans .claude/contexts/
   - Copie chaque dossier de skills/ dans .claude/skills/, SAUF skills/project-guidelines-example
   - N'installe PAS hooks/hooks.json (syntaxe de matcher non valide, et ces hooks bloquent npm run dev et la création de fichiers .md)
   - N'installe PAS mcp-configs/ (il faut des clés d'API)

2. napkin — https://github.com/blader/napkin
   - Copie SKILL.md et LICENSE dans .claude/skills/napkin/

3. skill-creator (officiel Anthropic) — https://github.com/anthropics/skills
   - Copie tout le dossier skills/skill-creator dans .claude/skills/skill-creator/

4. awesome-design-md — https://github.com/VoltAgent/awesome-design-md
   - Copie le contenu de design-md/ (84 fiches DESIGN.md) dans .claude/design-md/
   - Copie LICENSE dans .claude/design-md/LICENSE

5. Ponytail (https://github.com/DietrichGebert/ponytail) et claude-mem (https://github.com/thedotmack/claude-mem)
   Installe-les comme plugins en créant .claude/settings.json avec exactement ceci (fusionne si le fichier existe déjà) :

   {
     "extraKnownMarketplaces": {
       "ponytail": {
         "source": { "source": "github", "repo": "DietrichGebert/ponytail" }
       },
       "thedotmack": {
         "source": { "source": "github", "repo": "thedotmack/claude-mem" }
       }
     },
     "enabledPlugins": {
       "ponytail@ponytail": true,
       "claude-mem@thedotmack": true
     }
   }

À la fin, liste ce qui a été installé et rappelle-moi :
- les plugins Ponytail et claude-mem ne se chargent qu'à la session suivante, et il faudra accepter leur installation ;
- dans une session cloud, claude-mem perd sa mémoire à chaque fois (elle est dans ~/.claude-mem) ; napkin, lui, garde son carnet dans le dépôt ;
- /code-review et /plan d'everything-claude-code portent le même nom que des commandes intégrées.
```
