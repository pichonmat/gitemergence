# Émergence — Grist Custom Widget

Dépôt de sauvegarde pour le widget Grist custom qui remplace la fiche "Émergence" (gestion des demandes, acteurs, RIDA, pièces jointes) de l'équipe Émergence (Ministère de l'Intérieur / SDID).

## Structure

- `widget-emergence/widget-emergence.html` + `.js` — version courante du widget principal (dernière version livrée), à coller dans l'onglet HTML / JS du Custom Widget Builder de Grist.
- `widget-emergence/history/` — tout l'historique des versions livrées (`widget-emergence-vN.html/.js`), conservé pour pouvoir revenir en arrière si besoin.
- `export-modele-donnees/export-modele-donnees.html` + `.js` — petit widget utilitaire séparé qui exporte le schéma du document Grist (tables/colonnes sélectionnées) en Markdown, pour documenter le modèle de données et nourrir les prompts IA.
- `export-modele-donnees/history/` — historique de ce widget utilitaire.
- `migration-statuts/migration-statuts.html` + `.js` — outil à usage unique (migration des anciens statuts vers les nouveaux, avec simulation, sauvegarde CSV et écriture atomique) ; à ajouter temporairement dans Grist puis à retirer.
- `migration-points-douleurs/migration-points-douleurs.html` + `.js` — outil à usage unique : déplace des valeurs de « Points de douleurs » (`Typologie_de_la_demande`) vers « Offres & Services » (`Offres_Services`) avec simulation, sauvegarde CSV et écriture atomique ; à ajouter temporairement dans Grist puis à retirer.
- `migration-satisfaction/migration-satisfaction.html` + `.js` — outil à usage unique : crée la table `Emergence_Satisfaction` (réponses du formulaire de satisfaction, voir `docs/formulaire-satisfaction-grist.md`) ; à ajouter temporairement dans Grist puis à retirer.
- `migration-ateliers/migration-ateliers.html` + `.js` — outil à usage unique : ajoute le flag 🛠️ en tête des lignes RIDA « tenue d'un atelier » (aperçu, sauvegarde CSV, action unique) ; à ajouter temporairement dans Grist puis à retirer.
- `sauvegarde-restauration/sauvegarde-restauration.html` + `.js` — widget (accès complet) de sauvegarde / restitution des tables Émergence (structure, données, pièces jointes) dans un fichier JSON, utilisable sur un autre compte Grist ; procédure dans `docs/sauvegarde-restauration.md`.
- `docs/grist-custom-widget-guide.md` — guide de référence sur l'API Custom Widget de Grist (pièges rencontrés, conventions retenues) : à utiliser avec un assistant IA pour reprendre le développement du widget.
- `docs/modele-donnees-grist.md` — export du modèle de données (tables `Emergence`, `Emergence_Acteurs`, `Emergence_PJ`, `Emergence_Rida`) généré avec `export-modele-donnees`.

## Utilisation

1. Dans Grist, ouvrir le Custom Widget Builder sur la vue concernée.
2. Coller le contenu de `widget-emergence/widget-emergence.html` dans l'onglet HTML et `widget-emergence/widget-emergence.js` dans l'onglet JS.
3. Donner l'accès `full` au widget lorsque Grist le demande (nécessaire pour lire/écrire les tables liées : Acteurs, PJ, RIDA).

Pour reprendre le développement avec une IA : fournir `docs/grist-custom-widget-guide.md` + `docs/modele-donnees-grist.md` en contexte, en plus de la dernière version du widget.
