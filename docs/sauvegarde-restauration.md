# Sauvegarde et restitution du site Émergence

Le « site » Émergence = **(1)** les données (tables `Emergence_*`), **(2)** le document Grist (pages, vues, droits d'accès), **(3)** le code du widget (ce dépôt Git). Trois sauvegardes complémentaires :

| Quoi | Comment | Restitue |
|---|---|---|
| Document complet | Grist → menu du document → **Télécharger → Grist (.grist)** | tables, données, pièces jointes, pages, vues, réglages des widgets, règles d'accès |
| Données Émergence (portable) | widget `sauvegarde-restauration/` → fichier `.json` | structure + lignes + pièces jointes des tables Émergence uniquement |
| Code | ce dépôt Git (`widget-emergence/`…) | le widget lui-même |

## Recommandation
- **Cas courant (autre compte, autre équipe, reprise après sinistre)** : télécharger le `.grist` (sauvegarde la plus fidèle), puis dans le compte cible **Ajouter nouveau → Importer un document** et choisir ce fichier. Les pages, vues et la configuration des widgets reviennent à l'identique ; il reste à rebrancher le widget (voir plus bas) si son hébergement a changé.
- **Le `.json` sert** quand on ne veut restituer que les tables Émergence dans un document existant ou neuf (avec une autre organisation des pages), ou quand l'import `.grist` n'est pas possible.

## Sauvegarde `.json`
Raccourci : le bouton **💾 Sauvegarder** de ⚙️ Paramètres → Général (administrateurs) télécharge directement le même fichier JSON, sans ajouter l'outil ci-dessous (qui reste nécessaire pour la restitution).
1. Dans le document, ajouter une page avec un widget **Personnalisé** ; coller `sauvegarde-restauration.html` + `.js` dans le *Custom Widget Builder*, accès **complet**.
2. Section « Sauvegarder » : les tables Émergence sont cochées (les autres tables sont proposées, décochées). Laisser « pièces jointes » coché.
3. **Télécharger la sauvegarde** → `sauvegarde-emergence-AAAA-MM-JJ.json` (les images et modèles .pptx sont inclus en base64 : le fichier peut être volumineux).
4. À conserver hors Grist (ex. poste, NAS), avec une copie datée à chaque fois.

Contenu : pour chaque table, colonnes (identifiant, libellé, type, formule, listes de choix et options, colonne affichée des références, formule de déclenchement) et lignes avec leurs **identifiants d'origine**, donc toutes les références entre tables restent valides.

## Restitution `.json` (autre compte compris)
1. Créer un document Grist **vide** dans le compte cible.
2. Ajouter le widget `sauvegarde-restauration` (même procédure, accès complet).
3. Section « Restituer » : choisir le fichier `.json`, vérifier l'aperçu, **Restituer**. Les tables absentes sont créées (colonnes simples → références → formules → colonne affichée), puis les lignes sont réimportées, puis les pièces jointes rechargées avec leurs nouveaux numéros.
   - Une table déjà présente est **ignorée**, sauf si « vider ses lignes » est coché (ses lignes sont alors supprimées puis remplacées).
4. (Expérimental) Champ « Adresse du widget Émergence » : si renseigné, l'outil crée la page « Émergence » avec le widget en accès complet, relié à la table `Emergence`. Prérequis : activer **GitHub Pages** sur le dépôt (Settings → Pages → branche `main`, dossier `/ (root)`), l'adresse est alors `https://<compte>.github.io/gitemergence/widget-emergence/index.html`. À essayer d'abord dans un document de test ; en cas d'échec, créer la page à la main (ci-dessous).
5. Recréer les autres pages si besoin (voir ci-dessous), puis supprimer la page technique.

## Widgets personnalisés (v1.4 / widget 0.229)
Le fichier contient aussi la configuration enregistrée de chaque widget personnalisé (page, table liée, et — selon le stockage du Custom Widget Builder — son code HTML/JS et son niveau d'accès). La restitution recrée ces pages en recopiant cette configuration telle quelle. **Expérimental** : si la page n'apparaît pas ou si le widget est vide, voir ci-dessous.

## Ce que le `.json` ne contient pas (à refaire à la main)
- **Pages et vues** (hors widgets personnalisés ci-dessus) : une page « Émergence » avec un widget Personnalisé (HTML/JS de `widget-emergence/`, accès complet) lié à la table `Emergence` ; les tables `Emergence_Acteurs`, `_Rida`, `_PJ`, `_BalInno`, `_Satisfaction`… doivent être *visibles dans le document* (le widget les lit par leur nom), mais n'ont pas besoin de page dédiée. Le formulaire de satisfaction : voir `docs/formulaire-satisfaction-grist.md`.
- **Règles d'accès**, utilisateurs et partages du document.
- **Webhooks, clés API et automatisations externes** (n8n, relève de la messagerie `Emergence_BalInno` : à reconfigurer dans les outils concernés).
- Les colonnes-formules sont recréées avec leur formule mais pas leur ancien contenu (elles se recalculent).

## Après une restitution : vérifier
1. Ouvrir le widget : la liste des demandes, les acteurs et le RIDA se chargent.
2. Paramètres ⚙ → listes/flags/statuts retrouvés (table `Emergence_Parametres` restituée).
3. Une fiche avec pièce jointe / image / modèle .pptx s'ouvre.
4. Comparer le nombre de lignes par table avec le journal de la sauvegarde.

## Rythme conseillé
Une sauvegarde `.grist` + une `.json` avant chaque évolution importante du widget, et au minimum une fois par semaine ; conserver les 4 dernières.

## Mise à jour du widget (v0.230)
Le widget compare sa version à celle publiée sur GitHub Pages (à l'ouverture, toutes les 15 minutes, au retour sur l'onglet) :
- **widget utilisé par son adresse github.io** : bandeau « Nouvelle version disponible » + bouton **Mettre à jour** (rechargement) pour tous les utilisateurs ;
- **widget collé dans le Custom Widget Builder** : bandeau d'information pour les administrateurs, le code est à recoller à la main.
« Plus tard » masque le bandeau jusqu'à la prochaine ouverture. Rien ne se met à jour sans clic.

### Mise à jour automatique (v0.235)
Case **Mise à jour automatique** dans ⚙️ Paramètres → Général (administrateurs), ou bouton « Activer la mise à jour automatique » du bandeau. Réglage partagé (`maj_auto` dans `Emergence_Parametres`). Quand une version plus récente est publiée : widget hébergé → rechargement ; widget collé dans le builder → bascule de la page vers l'adresse hébergée (`…/widget-emergence/index.html`), qui charge toujours la dernière version. Un garde-fou évite toute boucle de rechargement.

> **v0.237 : détection de version et mise à jour automatique désactivées** (code mis en commentaire dans `widget-emergence.js` et `widget-emergence.html`). Le code exécuté est uniquement celui collé dans le widget ; plus aucun chargement depuis un site externe. Les sections « Mise à jour du widget » ci-dessus ne sont plus d'actualité.


## Depuis le widget Émergence (v0.239)

La sauvegarde et la restitution sont aussi intégrées au widget : ⚙️ Paramètres → onglet **💾 Sauvegarde** (administrateurs). Même format JSON que l'outil autonome ; les pages de widgets personnalisés sont sauvegardées avec leur configuration (HTML/JS du Custom Widget Builder) et recréées à la restitution (option décochable).
