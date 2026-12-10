# Formulaire de satisfaction (formulaire Grist natif)

Recueille, après traitement d'une demande, la satisfaction du demandeur vis-à-vis de l'irritant. Les réponses arrivent dans la table `Emergence_Satisfaction`, et la fiche du widget Émergence les affiche (v0.212).

## Table `Emergence_Satisfaction`

| Colonne | Type | Rôle |
|---|---|---|
| `Demandeur` | Ref:`Emergence_Acteurs` | Liste déroulante avec recherche (saisie des premières lettres) |
| `Projet` | Ref:`Emergence` | Liste déroulante avec recherche du nom du projet (titre de la demande) |
| `Satisfaction` | Choice | Résolu / Partiellement résolu / Non résolu |
| `Irritants_non_resolus` | Text | Champ libre, affiché seulement si la satisfaction n'est pas « Résolu » |
| `Date_reponse` | DateTime | Formule de déclenchement `NOW()` (remplie à l'enregistrement) |

Création : ajouter temporairement le widget `migration-satisfaction/` dans Grist (accès complet) et cliquer sur « Créer la table ».

## Mise en place dans Grist

1. **Colonnes affichées des listes.** Dans la table `Emergence_Satisfaction` : colonne `Demandeur` → *Show column* = `Complet` ; colonne `Projet` → *Show column* = `Titre`. C'est ce qui donne les listes à complétion automatique alimentées par Grist.
2. **Créer le formulaire.** Ajouter une page / un widget « Form » sur `Emergence_Satisfaction`. Titre et texte d'intro à votre convenance. Garder les 4 champs : Demandeur, Nom du projet, Satisfaction, Irritants non résolus (ne pas afficher `Date_reponse`). Rendre Demandeur, Projet et Satisfaction obligatoires.
3. **Champ conditionnel.** Sur le champ « Irritants non résolus » : *Visibility* → condition « Satisfaction » est « Partiellement résolu » ou « Non résolu ». Libellé conseillé : « Nommez les irritants non résolus ».
4. **Publier.** *Publish* → copier le lien public ou le restreindre à des comptes selon la politique de l'équipe.

## Points d'attention

- Dans un formulaire publié, les listes Demandeur et Projet (références) exposent à toute personne ayant le lien les noms des acteurs et des projets. Pour un formulaire envoyé hors du ministère, préférer un lien non public, ou remplacer ces deux champs par du texte libre.
- L'association à la demande se fait par le champ « Nom du projet » (`Projet`, référence vers `Emergence`) : la réponse apparaît dans la fiche de la demande correspondante.
