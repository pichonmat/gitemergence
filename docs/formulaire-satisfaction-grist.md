# Formulaire de satisfaction (formulaire Grist natif)

Recueille, après traitement d'une demande, la satisfaction du demandeur vis-à-vis de l'irritant. Les réponses arrivent dans la table `Emergence_Satisfaction`, et la fiche du widget Émergence les affiche (v0.212).

## Table `Emergence_Satisfaction`

| Colonne | Type | Rôle |
|---|---|---|
| `Projet` | Ref:`Emergence` | Nom du projet (titre de la demande), liste déroulante avec recherche ; **paramètre du formulaire** (voir plus bas) |
| `Demandeur` | Ref:`Emergence_Acteurs`, **formule** `$Projet.Sponsor` | Demandeur du projet choisi : calculé, absent du formulaire |
| `Satisfaction` | Choice | Résolu / Partiellement résolu / Non résolu |
| `Irritants_non_resolus` | Text | Champ libre, affiché seulement si la satisfaction n'est pas « Résolu » |
| `Date_reponse` | Date, formule de déclenchement `TODAY()` | Date du jour à l'enregistrement de la réponse (absente du formulaire) |

Création : ajouter temporairement le widget `migration-satisfaction/` dans Grist (accès complet) et cliquer sur « Créer la table » (ou « Mettre à jour une table existante » si elle a été créée avec la version précédente de l'outil).

## Mise en place dans Grist

1. **Colonne affichée.** Colonne `Projet` → *Show column* = `Titre` (c'est le nom, et non l'identifiant, qui apparaît). Colonne `Demandeur` → *Show column* = `Complet`.
2. **Créer le formulaire.** *Ajouter nouveau* → *Ajouter une page* → widget **Formulaire**, table `Emergence_Satisfaction`. Garder trois champs : Nom du projet, Satisfaction, Irritants non résolus. Ne pas ajouter Demandeur ni Date de réponse (remplis automatiquement). Rendre Nom du projet et Satisfaction obligatoires.
3. **Nom du projet en paramètre.** Cliquer sur le champ « Nom du projet » → options du champ → activer **Accepter les valeurs depuis l'URL** (« accept values from URL »). Le lien pré-remplit alors le projet, par exemple `https://…/forms/…?Projet=SmartMI+-+RAG+et+agent+conversationnel` (nom du projet encodé, espaces en `+`). Sans paramètre, le champ reste une liste à choisir.
4. **Champ conditionnel.** Sur « Irritants non résolus » : *Visibility* → condition « Satisfaction » est « Partiellement résolu » ou « Non résolu ». Libellé conseillé : « Nommez les irritants non résolus ».
5. **Publier.** *Publier* → copier le lien public ou le restreindre selon la politique de l'équipe.

## Points d'attention

- Le projet est repéré par son nom : si deux demandes portent exactement le même titre, le pré-remplissage par l'URL est ambigu.
- Dans un formulaire publié, la liste des projets expose leurs noms à toute personne ayant le lien. Pour un envoi hors du ministère, préférer un lien non public, ou toujours passer par le lien pré-rempli et retirer l'accès à la liste.
- Le demandeur affiché dans la fiche est celui du projet au moment de la réponse (colonne calculée) : si le demandeur de la demande change, la réponse suit.
