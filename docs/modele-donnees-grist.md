# Modèle de données Grist

Généré automatiquement le 22/09/2026 09:29:33

## Sommaire des tables

- [Emergence](#table-emergence)
- [Emergence_Acteurs](#table-emergence-acteurs)
- [Emergence_PJ](#table-emergence-pj)
- [Emergence_Rida](#table-emergence-rida)
- [Emergence_Images](#table-emergence-images)
- [Emergence_Templates](#table-emergence-templates)
- [Emergence_Parametres](#table-emergence-parametres)

## Table `Emergence`

| Colonne (colId) | Libellé | Type | Formule | Détails |
|---|---|---|---|---|
| `manualSort` | manualSort | `ManualSortPos` | Non |  |
| `Objet_de_la_demande` | Objet de la demande | `Text` | Non |  |
| `Lien_vers_fiche_DS` | Lien vers fiche DS | `Text` | Non |  |
| `Parties_prenantes_concernees` | Parties prenantes concernées | `RefList:Emergence_Acteurs` | Non | → Référence vers `Emergence_Acteurs` (colonne affichée : `Complet`) |
| `Porteurs` | Porteurs | `Choice` | Non | Choix (texte libre, PAS une référence) : Frédéric Dol (SDID), Hana MATTEI (SDID), Equipe, Turgot (DINUM), Caroline ROBILLARD (SDID), Audrey PIERRE (SDID), Clément GERARD (SDID), Eugénie LEVALLOIS (SDID), Mathieu PICHON (SDID), Joel PAGNIEZ (SDID), Sarah BEY (), Christophe LE COZ, etc. |
| `Main_courante` | Main courante | `Text` | Non |  |
| `Vecteur_de_remontee_terrain` | Vecteur de remontée terrain | `Choice` | Non |  |
| `Nom_Prenom_demandeurs` | Nom Prénom demandeurs | `Text` | Non |  |
| `Territoire` | Territoire | `Text` | Non |  |
| `Organisation` | Organisation | `Text` | Non |  |
| `Orientation` | Orientation | `Choice` | Non | Choix : 0- A QUALIFIER, 1.1 DIAG & PLAN D'ACTION (3J), 1.2 IMMERSION (3J), 2- EXPERIMENTATION - 3S, 3- PERENNISATION (3M), A TRANSFERER, Transféré, Sans suite, Fin accompagnement CSIA 2025-26 |
| `Detail_de_la_demande` | Détail de la demande | `Text` | Non |  |
| `Problematique_transverse` | Problématique transverse | `Text` | Non |  |
| `Piste_de_communs` | Piste de communs | `Text` | Non |  |
| `Perimetre_d_impact2` | Périmètre d'impact | `Text` | Non |  |
| `Causes_racines_de_l_irritant` | Causes racines de l'irritant | `Text` | Non |  |
| `ID2` | ID | `Text` | Non |  |
| `Typologie_de_la_demande` | Typologie de la demande | `Choice` | Non | Choix : 1 - Hébergement N8N, 2 - Accès MIRAI API, 3 - Rag, 4 - Grist, 5 - Accompagnement adoption, 0 - Autre, 6 - Synthèse, analyse et reporting, 7 - Instruction des dossiers, 8 - Synthèse, analyse et reporting, 9 - Priorisation / traitement des mails |
| `Synthese_de_la_demande` | Synthèse de la demande | `Text` | Non |  |
| `Statut` | Statut | `Choice` | Non | Choix : 0-Nouveau, 1- En cours, 2- En attente, 3- Clôturé, 4- Transféré, 9 - A qualifier |
| `Politique_Publique_concernee` | Politique Publique concernée | `ChoiceList` | Non | Choix : FINANCES, ECOLOGIE, AFFAIRES SOCIALES, MINISTERE DE L'INTERIEUR, AGRICULTURE, INTERMINISTERIEL |
| `Contributeurs_SDID` | Contributeurs SDID | `Text` | Non |  |
| `Priorite` | Priorité | `Choice` | Non | Choix : P1 - HAUTE, P2- MOYENNE, P3- BASSE |
| `Date_de_cloture` | Date de cloture | `Date` | Non |  |
| `Date_de_soumission` | Date de soumission | `Date` | Non |  |
| `Synthese_reformulation_de_l_irritant_et_etat_de_son_traitement` | Synthèse : reformulation de l'irritant et état de son traitement | `Text` | Non |  |
| `ID_Note` | ID Note | `Text` | Non |  |
| `Organisation_Id` | Organisation Id | `Text` | Non |  |
| `Sponsor` | Sponsor | `Ref:Emergence_Acteurs` | Non | → Référence vers `Emergence_Acteurs` (colonne affichée : `Complet`) |
| `Titre` | Titre | `Text` | Non |  |
| `Porteurs2` | Porteurs2 | `ChoiceList` | Non |  |
| `Ref_BRM` | Ref BRM | `Text` | Non | Facultative. Affichée à côté du titre dans le bandeau de la fiche et dans la colonne « Ref BRM » de la liste des demandes (masquable). Lue quel que soit son identifiant exact (`Ref_BRM`, `RefBRM`…). |
| `html_fiche` | html-fiche | `Text` | Oui | Ancienne fiche en formule Grist (texte Python), remplacée par le widget custom `widget-emergence`. Conservée ici pour mémoire/archive uniquement — voir `widget-emergence/`. |

## Table `Emergence_Acteurs`

| Colonne (colId) | Libellé | Type | Formule | Détails |
|---|---|---|---|---|
| `manualSort` | manualSort | `ManualSortPos` | Non |  |
| `Nom_et_Prenom` | Nom et Prénom | `Text` | Non |  |
| `Organisation` | Organisation | `Text` | Non |  |
| `Complet` | Complet | `Any` | Oui | `f"{$Nom_et_Prenom} ({$Organisation})"` |
| `Notes` | Notes | `Text` | Non |  |
| `Emergence` | Emergence | `RefList:Emergence` | Non | → Référence vers `Emergence` (colonne affichée : `Objet_de_la_demande`) |
| `Emergence_Sponsor` | Emergence-Sponsor | `RefList:Emergence` | Non | → Référence vers `Emergence` (colonne affichée : `Objet_de_la_demande`) |
| `Emergence_Porteurs` | Emergence-Porteurs | `RefList:Emergence` | Non | → Référence vers `Emergence` (colonne affichée : `Objet_de_la_demande`) |
| `Organisation_Path` | Organisation Path | `Text` | Non |  |
| `mail` | mail | `Text` | Non |  |
| `Role` | Role | `Text` | Non |  |

**Import / export CSV (widget, onglet Contacts, v0.158)** : format de l'annuaire SDID (`;`, UTF-8 avec BOM) — `Prénom;Nom;Nom affiché;Email;Email 2;Tél. bureau;Mobile;Organisation;Fonction;Notes;Divers 1..4`. Correspondances : `Nom_et_Prenom` ↔ Nom + Prénom, `mail` ↔ Email, `Organisation_Path` ↔ Organisation (`DTNUM/SDID`), `Role` ↔ Fonction, `Telephone` ↔ Tél. bureau / Mobile, `Notes` ↔ Notes. À l'export, `Divers 1..4` = les 4 demandes liées (sponsor, partie prenante ou porteur) les plus récemment modifiées, au format `EMERGENCE-<ID sur 4 chiffres>-<TITRE>` ; ignorés à l'import. L'import ne crée que les contacts inconnus (rapprochement par e-mail puis par nom) et complète seulement les champs vides des existants.

## Table `Emergence_PJ`

| Colonne (colId) | Libellé | Type | Formule | Détails |
|---|---|---|---|---|
| `manualSort` | manualSort | `ManualSortPos` | Non |  |
| `ID2` | ID | `Ref:Emergence` | Non | → Référence vers `Emergence` |
| `Titre` | Titre | `Text` | Non |  |
| `Lien` | Lien | `Attachments` | Non |  |

## Table `Emergence_Rida`

| Colonne (colId) | Libellé | Type | Formule | Détails |
|---|---|---|---|---|
| `manualSort` | manualSort | `ManualSortPos` | Non |  |
| `ID2` | ID | `Ref:Emergence` | Non | → Référence vers `Emergence` |
| `RIDA` | RIDA | `Text` | Non | Type RIDA : `I` (Information), `D` (Décision), `A` (Action) |
| `Porteur` | Porteur | `Text` | Non | Texte libre (pas une référence vers Emergence_Acteurs) |
| `Pour_le` | Pour le | `Date` | Non | Date cible |
| `Description` | Description | `Text` | Non |  |
| `Fait_le` | Fait le | `Date` | Non | Date de clôture — vide tant que la ligne n'est pas close |
| `Sujet_Emergence` | Sujet Emergence | `Any` | Oui | `if $ID2: return $ID2.Titre` |
| `Pour` | Pour | `Any` | Oui | `if $ID2: return $ID2.Organisation` |
| `ID3` | ID | `Any` | Oui | `if $ID2: return str($ID2.id)` |
| `A` | A | `Any` | Oui | `if $ID2: return $ID2.Typologie_de_la_demande` |

**Changements d'état (widget, v0.159)** : à chaque changement de `Statut` d'une demande, le widget ajoute une ligne `Emergence_Rida` de type `I` (`Pour_le` = `Fait_le` = date du jour) dont la `Description` est `Changement d'état : <ancien statut> → <nouveau statut>`. Cette ligne est verrouillée dans le widget (lecture seule, mais supprimable) ; le Reporting « Cette semaine » s'en sert pour le kanban des mouvements.

## Table `Emergence_Images`

Images collées (Ctrl+V) dans les champs markdown du widget (v0.108+). Créée par l'outil `creation-table-images`.
Le texte contient `![image](image:ID)` où ID est l'id de la ligne.

| Colonne (colId) | Libellé | Type | Formule | Détails |
|---|---|---|---|---|
| `ID2` | ID | `Ref:Emergence` | Non | → Référence vers `Emergence` |
| `Nom` | Nom | `Text` | Non |  |
| `Type` | Type | `Text` | Non | type MIME (image/jpeg, image/png) |
| `Date_ajout` | Date d'ajout | `Date` | Non |  |
| `Donnees` | Données (base64) | `Text` | Non | data URL de l'image réduite (1600 px max) |

## Table `Emergence_Templates`

Modèle PowerPoint utilisé par l'icône « PPT » de la liste des demandes (v0.114). Le widget lit la **dernière pièce jointe** de la colonne `Fichier`
(dernière ligne renseignée). Le fichier doit être un .pptx d'**une seule diapo** contenant les balises `<Organisation>`, `<objet de la demande>`,
`<une ou deux dates clés>`, `<sponsors, porteurs, partie prenantes>`, `<synthèse de l'avancement en 3 phrases>` et `<type>`.

| Colonne (colId) | Libellé | Type | Formule | Détails |
|---|---|---|---|---|
| `titre` | titre | `Text` | Non | libre (ex. « slide ») |
| `Fichier` | Fichier | `Attachments` | Non | le modèle .pptx |

## Table `Emergence_Parametres`

Paramètres applicatifs partagés du widget (v0.116+), une ligne par paramètre. Créée par l'outil de migration de structure (v2).

| Colonne (colId) | Libellé | Type | Formule | Détails |
|---|---|---|---|---|
| `Cle` | Clé | `Text` | Non | identifiant du paramètre |
| `Valeur` | Valeur | `Text` | Non | valeur au format JSON |
| `Description` | Description | `Text` | Non |  |

Clés utilisées : `tags` — liste JSON des tags proposés (ex. `["Urgent","Ministre"]`) ; `offres_services` — liste JSON des offres et services proposés ; `typologies` (v0.166) — liste JSON des typologies de demande proposées (tant qu'elle n'existe pas, les choix de la colonne `Typologie_de_la_demande` servent de liste d'origine ; à chaque modification les choix de la colonne Grist sont aussi réalignés, au mieux). Les deux sont gérées dans ⚙ Paramètres généraux → Listes (v0.164 ; typologies v0.166) : toutes les valeurs définies ou utilisées, nombre de demandes concernées, suppression et renommage / fusion en lot.
`phrases_rida` — liste JSON des phrases types proposées à la saisie de la description d'une ligne RIDA (`{sponsor}` et `{date}` sont remplacés), éditée dans ⚙ Paramètres généraux → RIDA. Sans cette clé, les 4 phrases d'origine du widget sont utilisées.
`questions_ia` — liste JSON des questions types proposées dans l'onglet IA, éditée dans ⚙ Paramètres généraux → Assistant IA. Sans cette clé, les 5 questions d'origine sont utilisées.

Colonne ajoutée à `Emergence` : `Tag` (`ChoiceList`) — tags de la demande, choisis dans la liste `tags` ci-dessus.

Colonne ajoutée à `Emergence` (v0.164, outil de migration v9) : `Offres_Services` (`ChoiceList`, libellé « Offres & Services ») — choisie dans la liste `offres_services`. **Relancer l'outil de migration de structure** pour la créer.

Colonne ajoutée à `Emergence` (v0.143) : `Ref_Emergence` (`Text`, **formule** `"EMG-%04d" % $id`) — référence unique, automatique et réversible de la demande (`EMG-0123` = ligne 123). Créée par l'outil de migration (structure v7). Le widget la calcule aussi lui-même à partir de l'id : la colonne sert aux formules et autres outils. Lien direct vers une fiche : lien d'ancre Grist `…#a1.s<section>.r<id>` ; le modèle (page + section) est saisi dans Paramètres > Général (paramètre `lien_base` de `Emergence_Parametres`), et le widget ouvre la fiche quand le curseur Grist arrive sur la ligne. L'ancienne colonne `ID2` (« ID ») n'est plus utilisée.

## Ajouts v0.120

Colonnes ajoutées à `Emergence` (type `Date`) : `Date_Proposition` (Proposition, juste avant le GO/NOGO ; créée automatiquement par le widget v1.2 et initialisée avec la date du GO/NOGO), `Date_Go_NoGo_SDID` (GO/NOGO), `Date_MVP_previsionnelle` (MVP prévisionnel), `Date_MVP_realisee` (MVP réalisé). `Date_de_soumission` est affichée « Date d'entrée » dans le widget (colonne inchangée).

Colonne ajoutée à `Emergence_Rida` : `Participants` (`RefList:Emergence_Acteurs`) — participants d'un atelier (ligne RIDA dont la description contient « tenue d'un atelier » ou commence par le flag 🛠️ ; ces lignes servent aussi à calculer la date du 1er atelier).

KPI (jours ouvrés lundi–vendredi hors jours fériés français) : Date d'entrée → GO/NOGO, Date d'entrée → MVP réalisé, Date d'entrée → premier atelier (date de l'atelier = Fait_le, sinon Pour_le).

## Emergence_BalInno (v0.128)

Boîte aux lettres, lue en lecture seule par l'onglet « Messages » du widget. Colonnes : `Recu` (DateTime), `Expediteur`, `Destinataires`, `Sujet`, `Message` (Text, texte brut ou HTML), `UID` (Numeric), `Demandes` (RefList vers Emergence, v0.129 : demandes liées au message). La liste n'affiche pas le contenu ; un clic ouvre le message mis en forme (HTML affiché dans un cadre isolé, sans script).

Le rattachement à une demande se fait par le bouton « Mapping automatique » (expéditeur → acteur via `Emergence_Acteurs.mail` → demandes où il est sponsor, porteur ou partie prenante ; si plusieurs, celle dont le titre figure dans le message) ; seuls les messages sans demande sont touchés. Les liens se modifient depuis le message ou depuis l'onglet « Messages » de la fiche.

À partir de v0.132 : colonne `BAL` (Text « entrant » / « sortant », libellé « $BAL ») pour distinguer messages reçus et envoyés (vide = entrant). Un message sortant se rattache aux demandes uniquement d'après ses destinataires ; il s'affiche dans le RIDA comme « Message mail envoyé à … ».

v0.136 : un message peut être supprimé depuis sa fenêtre de lecture (action RemoveRecord sur Emergence_BalInno, après confirmation). Si une automatisation réimporte la boîte aux lettres, un message supprimé peut réapparaître.

v0.138 : l'onglet Messages (et le RIDA / l'onglet « Messages » d'une fiche ouverte) se met à jour automatiquement : relecture de `Emergence_BalInno` toutes les 30 s tant que la page est visible, à l'ouverture de l'onglet et au retour sur la page ; l'affichage n'est refait que si la table a changé.


## Statuts des demandes (v0.147)

Liste des statuts de `Emergence.Statut` : Nouveau, Contacter, Qualifier, Accompagnement, Support, En cours de transfert, Clôturer. Supprimés : « Roadmap produit » et « Initialisation projet » (→ Nouveau), « Recherche cause racine » (→ Qualifier). Le widget relit les anciens libellés comme les nouveaux ; l'outil de migration (v8) réécrit les fiches et retire les 3 choix de la colonne.

## Reporting (v0.147)

L'onglet Activité est absorbé par l'onglet Reporting, en 3 sous-onglets : **Cette semaine** (reporting hebdomadaire), **Aujourd'hui** (situation à date : demandes par statut, actions à faire par porteur, demandes sans action, kanban par statut, kanban par jalon) et **Évolution** (actions par semaine, délais de traitement). Kanban par jalon : une demande dans la colonne de son jalon le plus avancé (Entrée sans Go/NoGo, Go/NoGo sans 1er atelier, 1er atelier sans MVP, MVP réalisée) ; sous chaque titre, durée moyenne/min/max (jours ouvrés) depuis le jalon précédent.


## Aperçu et exports (widget v0.173)

Aucune colonne ajoutée. Le widget lit en option `Gains_esperes`, `Moyens_engages`, `Date_instruction`, `Date_experimentation`, `Date_reorientation` (table `Emergence`) pour l'aperçu et les exports PDF/MD ; ils sont ignorés s'ils n'existent pas.


v0.186 : statut `Duplicate` (masqué par défaut) et colonne optionnelle `Duplicate_de` (`Ref:Emergence`, créée par le widget au premier marquage) sur `Emergence` : demande d'origine d'un duplicate.


## Clôture des demandes (v0.209)

La clôture n'est plus un statut : c'est un état indépendant de la fiche (boutons radio Ouverte / Clôturée). Colonnes de `Emergence`, créées par le widget au premier usage : `Archivee` (Bool) et `Statut_cloture` (Text, un élément de la liste « statuts de clôture » des Paramètres, clé `statuts_cloture` de `Emergence_Parametres`, JSON `[{nom, categorie}]` avec categorie ∈ resolu / partiel / non / ignore). `Date_de_cloture` est renseignée à la clôture. Les demandes clôturées sont masquées par défaut dans la liste (filtre « Clôturées ») et de la Cartographie. Les statistiques de réponse aux points de douleurs (Reporting › Aujourd'hui) portent sur les demandes clôturées, selon la catégorie de leur statut de clôture ; la catégorie `ignore` (ex. « Sans réponse du client ») les exclut.

L'ancienne table `Emergence_Douleurs` (état et note par point de douleur, v0.199) n'est plus utilisée par le widget et peut être supprimée. « Duplicate » est un statut de clôture système (toujours ignoré dans les statistiques, non renommable ni supprimable) ; le bouton « Marquer comme duplicate » (v0.186) est supprimé, la colonne `Duplicate_de` n'est plus éditée. Les anciens statuts « Clôturé » et « Duplicate » ne sont plus des statuts système : ils restent listés tant que des demandes les utilisent, à réaffecter à la main. La colonne `Emergence.Points_douleurs_IA` (ChoiceList, v0.190) liste les points ajoutés par l'IA et pas encore validés.

## Table `Emergence_Satisfaction` (v0.212)

Réponses du formulaire de satisfaction (formulaire Grist natif, voir `docs/formulaire-satisfaction-grist.md`) : `Demandeur` (Ref:Emergence_Acteurs), `Projet` (Ref:Emergence), `Satisfaction` (Choice : Résolu, Partiellement résolu, Non résolu), `Irritants_non_resolus` (Text), `Date_reponse` (Date, `TODAY()` à la création), `Demandeur` calculé (`$Projet.Sponsor`). Créée par `migration-satisfaction/`. Le widget affiche, dans la fiche, les réponses dont `Projet` est la demande (lecture seule).

## États des demandes (v0.250)

- Paramètre `etats_demandes` (table `Emergence_Parametres`) : liste JSON `{ id, icone, libelle, statut }`. Un état avec `statut` s'affiche automatiquement pour les demandes ayant ce statut ; sans statut, il est manuel.
- Colonne `Etats` (Choice List, créée par le widget au premier état manuel posé) de la table `Emergence` : identifiants des états manuels.
- Colonne « État » de la liste (⚙ Paramètres → États) ; libellés et icônes recherchables via la recherche globale.


## Priorités configurables (v0.253)

Paramètre `priorites` (table `Emergence_Parametres`) : liste JSON `[{valeur, code, couleur}]`. `valeur` est le texte stocké dans la colonne `Priorite` de `Emergence` (colonne Choice : y ajouter aussi les nouveaux niveaux). L'ordre de la liste sert au tri (le premier est le plus prioritaire). Éditeur : ⚙️ Paramètres → Priorités. Par défaut : P1 - HAUTE, P2- MOYENNE, P3- BASSE.

**États automatiques (v0.254)** : le lien d'un état peut valoir `@rida:demandeur` ou `@rida:porteur` : l'état s'affiche dès qu'une ligne `Emergence_Rida` de type `A`, sans `Fait_le`, concerne la demande (en retard ou non). Côté porteur si la personne du champ `Porteur` appartient à la SDID, côté demandeur sinon (pour un texte libre : comparaison avec le demandeur ou le porteur de la demande).

## Reporting › BRM (v0.260)

Onglet de lecture (aucune écriture), présenté en tableau (Statut, Titre, Date d'entrée, Organisation, Demandeur, Porteur, Ref BRM, Offres & Services, RIDA sur une seule ligne) : demandes dont `Ref_BRM` est renseignée (≠ 0), puis section « Sujets à faire ajouter » pour `Ref_BRM` = `0`. Sous chaque demande : éléments RIDA à venir ou actions ouvertes (en retard signalées), éléments de la semaine dernière (lundi–dimanche, date = `Fait_le` sinon `Pour_le`), à défaut le dernier élément. Les lignes automatiques « Changement d'état » sont ignorées.

À partir de 0.269 le tableau BRM est unique (les sujets `Ref_BRM` = 0 y figurent, repérés « 0 · à ajouter »), `Ref BRM` est la première colonne par défaut, chaque en-tête se trie au clic (▲ / ▼ / aucun) et une ligne de filtres par colonne s'ajoute au filtre global.

## Import Excel BRM (v0.286)
Reporting › BRM › « 📥 Import Excel » : lit un .xlsx au format de l'export BRM (lecteur zip/XML interne, aucune bibliothèque). Rapprochement par Ref BRM, sinon par titre parmi les demandes sans Ref BRM (0/vide), sinon « nouveau ». Colonnes importées : Ref BRM, Statut, Titre, Objet, Date d'entrée, Go/noGo, MVP prévisionnel/réalisé, Organisation (une cellule vide n'efface rien). Revue en tableau (nouveau / modifié surligné, avant → après) puis application des lignes cochées.

## Table `Emergence_Historique` (v1.1)

Créée automatiquement par le widget à la première modification. Une ligne par champ modifié (écritures faites via le widget uniquement ; pour les modifications directes dans Grist, utiliser le panneau « Activité » de Grist).

| Colonne | Type | Contenu |
|---|---|---|
| `Demande` | Int | id de la demande concernée |
| `Quand` | DateTime (Europe/Paris) | date et heure de la modification |
| `Auteur` | Text | e-mail de l'utilisateur Grist (« inconnu » si indisponible) |
| `Objet` | Text | « Demande » ou « RIDA #id » |
| `Operation` | Text | Création / Modification / Suppression |
| `Champ` | Text | libellé du champ modifié (vide pour création / suppression) |
| `Avant`, `Apres` | Text | ancienne et nouvelle valeur (lisibles : noms des personnes, dates jj-mm-aaaa ; 20 000 caractères max) |

Tracés : champs de la demande, création / suppression d'une demande, création / modification / suppression d'une ligne RIDA. Non tracés : lignes automatiques du journal (« Champ … modifié », changements d'état), contacts, messages. Consultation : onglet « Historique » de la fiche (filtres auteur / champ). Si Grist refuse l'écriture, l'historique est désactivé pour la session sans bloquer l'enregistrement.

## Migration de la structure intégrée (v1.3)

Le widget compare le document au modèle attendu au démarrage. Si des tables ou colonnes manquent, un bandeau (administrateurs seulement) propose d'ouvrir l'écran de migration (aussi accessible via ⚙️ Paramètres → Général → « Migration de la structure », et depuis le message « Aucune table Émergence détectée »). Même logique que l'outil `migration-structure/` (qui reste utilisable) : tables facultatives créées (`Emergence_Images`, `Emergence_Parametres`, `Emergence_Templates`, `Emergence_BalInno`, `Emergence_Historique`, `Emergence_Session`), colonnes manquantes ajoutées, conversion facultative de la typologie en Choice List ; rien n'est jamais supprimé. Les tables `Emergence`, `Emergence_Acteurs` et `Emergence_Rida` ne sont pas créées (alerte si absentes).

L'historique global est consultable (administrateurs) dans ⚙️ Paramètres › Historique (v1.4) : filtres auteur, objet, opération, champ, demande (réf. ou titre), période, texte dans avant/après ; export CSV des lignes filtrées ; clic sur une demande pour ouvrir sa fiche.
