// Widget Emergence — v1.23
// Numéro de release : <majeure>.<build> (1.23 = release majeure 1, build 23).
const VERSION_WIDGET = "1.24";
// --- Configuration ---
// Aucune adresse de serveur ni identifiant de document n'est écrit en dur : tout est dérivé de l'API Grist (jeton d'accès).
const TABLE_PRINCIPALE = "Emergence";
const TABLE_ACTEURS = "Emergence_Acteurs";
const TABLE_TEMPLATES = "Emergence_Templates"; // modèle(s) PowerPoint en pièce jointe (colonne Fichier)
const TABLE_IMAGES = "Emergence_Images"; // images collées (base64), créée par l'outil creation-table-images
const TABLE_RIDA = "Emergence_Rida";

// Colonne "Date de modification" de la table RIDA (Date, epoch en secondes, jamais d'heure). Horodatée par le
// widget à chaque écriture sur une ligne RIDA ; créée automatiquement dans Grist si absente.
const COLONNE_DATE_MODIF_RIDA = "Date_de_modification";
let colonneDateModifRidaDisponible = false;
let dateModifRidaRefusee = false;

// --- Taille du texte (boutons A− / A+ dans les menus ⚙) : coefficient appliqué à toutes les
// tailles de police via la variable CSS --echelle-texte, mémorisé par navigateur. ---
const ECHELLES_TEXTE = [0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.25, 1.4, 1.6];
const CLE_STOCKAGE_ECHELLE_TEXTE = "emergence_echelle_texte";
let indexEchelleTexte = (function () {
  try {
    const i = ECHELLES_TEXTE.indexOf(parseFloat(window.localStorage.getItem(CLE_STOCKAGE_ECHELLE_TEXTE)));
    if (i !== -1) return i;
  } catch (e) { /* stockage indisponible : taille par défaut */ }
  return ECHELLES_TEXTE.indexOf(1);
})();

function appliquerEchelleTexte() {
  const echelle = ECHELLES_TEXTE[indexEchelleTexte];
  document.documentElement.style.setProperty("--echelle-texte", String(echelle));
  document.querySelectorAll(".valeur-taille-texte").forEach(el => { el.textContent = Math.round(echelle * 100) + " %"; });
  document.querySelectorAll(".btn-taille-texte").forEach(btn => {
    const sens = parseInt(btn.getAttribute("data-sens"), 10);
    btn.disabled = (sens < 0 && indexEchelleTexte === 0) || (sens > 0 && indexEchelleTexte === ECHELLES_TEXTE.length - 1);
  });
}

function changerEchelleTexte(sens) {
  const nouvel = Math.min(ECHELLES_TEXTE.length - 1, Math.max(0, indexEchelleTexte + sens));
  if (nouvel === indexEchelleTexte) return;
  indexEchelleTexte = nouvel;
  try { window.localStorage.setItem(CLE_STOCKAGE_ECHELLE_TEXTE, String(ECHELLES_TEXTE[indexEchelleTexte])); } catch (e) { /* non mémorisé */ }
  appliquerEchelleTexte();
}

function blocTailleTexteHtml() {
  return "<div class='bloc-taille-texte'><span class='libelle-taille-texte'>Taille du texte</span>" +
    "<button type='button' class='btn-taille-texte' data-sens='-1' title='Réduire le texte'>A−</button>" +
    "<span class='valeur-taille-texte'></span>" +
    "<button type='button' class='btn-taille-texte' data-sens='1' title='Agrandir le texte'>A+</button></div>";
}

function brancherBoutonsTailleTexte(popup) {
  popup.querySelectorAll(".btn-taille-texte").forEach(btn => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      changerEchelleTexte(parseInt(btn.getAttribute("data-sens"), 10));
    });
  });
  appliquerEchelleTexte();
}

// Date affichée (et utilisée pour le tri) quand une ligne RIDA n'a encore jamais été horodatée.
const DATE_MODIF_RIDA_PAR_DEFAUT = Math.floor(Date.UTC(2026, 8, 30) / 1000); // 30/09/2026
function formaterDateModifRida(r) {
  return (r.__dateModifParDefaut || !r[COLONNE_DATE_MODIF_RIDA]) ? formaterDate(DATE_MODIF_RIDA_PAR_DEFAUT) : formaterDateHeure(r[COLONNE_DATE_MODIF_RIDA]);
}
appliquerEchelleTexte(); // applique tout de suite la taille de texte mémorisée

// Point d'entrée unique pour toute écriture vers Grist : si l'action ajoute/modifie une ligne
// RIDA, on y joint la date/heure de modification (sans effet si la colonne n'existe pas).
function horodaterActionsRida(actions) {
  const maintenant = epochDateDuJour();
  actions.forEach(a => {
    if (Array.isArray(a) && a[1] === TABLE_RIDA && (a[0] === "AddRecord" || a[0] === "UpdateRecord") && a[3] && typeof a[3] === "object") {
      if (colonneDateModifRidaDisponible) a[3][COLONNE_DATE_MODIF_RIDA] = maintenant;
      else delete a[3][COLONNE_DATE_MODIF_RIDA]; // colonne absente de la base : jamais envoyée
    }
  });
  return actions;
}

// Colonne "Téléphone" de la table Emergence_Acteurs (Text) : créée automatiquement dans Grist
// si elle n'existe pas encore. Tant qu'elle n'est pas disponible, le champ n'est jamais envoyé.
const COLONNE_TELEPHONE_ACTEURS = "Telephone";
let colonneTelephoneActeursDisponible = false;
let creationColonneTelephoneRefusee = false;
let telephoneActeursRefuse = false;

function retirerTelephoneSiIndisponible(actions) {
  if (colonneTelephoneActeursDisponible) return actions;
  actions.forEach(a => {
    if (Array.isArray(a) && a[1] === TABLE_ACTEURS && (a[0] === "AddRecord" || a[0] === "UpdateRecord") && a[3] && typeof a[3] === "object") {
      delete a[3][COLONNE_TELEPHONE_ACTEURS];
    }
  });
  return actions;
}

// Écriture vers Grist. Les colonnes "optionnelles" ajoutées par le widget (Date_de_modification,
// Telephone) peuvent être déclarées dans les métadonnées de Grist sans exister réellement dans la
// base ("no column named X" à l'insertion, "no such column: X" à la mise à jour/au recalcul).
// Dans ce cas : on désactive la colonne pour la session et on rejoue l'écriture sans elle ; si
// Grist échoue encore sur cette colonne (recalcul interne), on propose de la supprimer puis de la
// recréer proprement, puis on rejoue l'écriture.
const REGEX_COLONNE_ABSENTE = /no column named\s+["'`]?(\w+)|no such column:?\s+["'`]?(?:\w+\.)?(\w+)/i;

function colonneAbsenteDansErreur(err) {
  const m = REGEX_COLONNE_ABSENTE.exec((err && err.message) || "");
  return m ? (m[1] || m[2]) : null;
}

const COLONNES_OPTIONNELLES = {
  [COLONNE_DATE_MODIF_RIDA]: {
    table: TABLE_RIDA, type: "Date", label: "Date de modification",
    desactiver() { colonneDateModifRidaDisponible = false; dateModifRidaRefusee = true; },
    reactiver() { colonneDateModifRidaDisponible = true; dateModifRidaRefusee = false; },
    estActive() { return colonneDateModifRidaDisponible; }
  },
  [COLONNE_TELEPHONE_ACTEURS]: {
    table: TABLE_ACTEURS, type: "Text", label: "Téléphone",
    desactiver() { colonneTelephoneActeursDisponible = false; telephoneActeursRefuse = true; },
    reactiver() { colonneTelephoneActeursDisponible = true; telephoneActeursRefuse = false; },
    estActive() { return colonneTelephoneActeursDisponible; }
  }
};

// --- Journal automatique des modifications d'une demande ---
// Chaque modification d'un champ d'une demande (fiche, statut depuis la liste, sponsor depuis la
// liste Actions...) tient à jour, dans le même appel à Grist, UNE ligne RIDA de type "I" (Information)
// par jour, datée d'aujourd'hui : « Champ « Titre » modifié » / « Champs « Titre », « Statut » modifiés ».
// Pas de journal le jour de la création de la demande (sa ligne « Création » en tient lieu).
const LIBELLES_CHAMPS_JOURNAL = {
  Titre: "Titre", Objet_de_la_demande: "Objet de la demande", Detail_de_la_demande: "Détail de la demande",
  Main_courante: "Main courante", Statut: "Statut", Priorite: "Priorité", Sponsor: "Demandeur", Porteurs: "Porteur",
  Parties_prenantes_concernees: "Parties prenantes", Organisation: "Organisation",
  Typologie_de_la_demande: "Points de douleurs", Date_de_soumission: "Date d'entrée",
  Date_Proposition: "Proposition", Date_Go_NoGo_SDID: "GO/NOGO", Date_MVP_previsionnelle: "Mise à disposition du MVP (prévisionnel)", Date_MVP_realisee: "Mise à disposition du MVP (réalisé)",
  Date_de_cloture: "Date de clôture", Orientation: "Orientation", Lien_vers_fiche_DS: "Lien vers fiche DS",
  Porteurs2: "Porteurs2", Vecteur_de_remontee_terrain: "Vecteur de remontée terrain",
  Nom_Prenom_demandeurs: "Nom Prénom demandeurs", Territoire: "Territoire",
  Problematique_transverse: "Problématique transverse", ID_Note: "ID Note", Piste_de_communs: "Piste de communs",
  Perimetre_d_impact2: "Périmètre d'impact", Causes_racines_de_l_irritant: "Causes racines de l'irritant",
  Synthese_reformulation_de_l_irritant_et_etat_de_son_traitement: "Synthèse reformulation", ID2: "ID",
  Synthese_de_la_demande: "Synthèse de la demande", Politique_Publique_concernee: "Politique publique concernée",
  Contributeurs_SDID: "Contributeurs SDID", Organisation_Id: "Organisation Id",
  Ref_BRM: "Ref BRM", RefBRM: "Ref BRM", ref_brm: "Ref BRM"
};
// Options générales (⚙ Paramètres généraux), mémorisées par navigateur. Le journal automatique des
// modifications (ligne RIDA « Champ … modifié ») est DÉSACTIVÉ par défaut (v0.99) : la date de
// dernière modification est portée par la colonne « Date de modification » de la table Emergence.
const CLE_STOCKAGE_OPTIONS = "emergence_options_generales_v1";
function chargerOptionsGenerales() {
  try { return Object.assign({ journalRida: false }, JSON.parse(window.localStorage.getItem(CLE_STOCKAGE_OPTIONS) || "{}")); }
  catch (e) { return { journalRida: false }; }
}
function sauverOptionsGenerales(opts) {
  try { window.localStorage.setItem(CLE_STOCKAGE_OPTIONS, JSON.stringify(opts)); return true; } catch (e) { return false; }
}
let journalModificationsActif = chargerOptionsGenerales().journalRida === true;

// Colonne « Date de modification » de la table Emergence (ajoutée par l'utilisateur dans Grist) :
// horodatée à chaque modification de la fiche (champs de la demande, ajout / modification /
// suppression d'une ligne RIDA de la demande). Utilisée seulement si la colonne existe.
const COLONNE_DATE_MODIF_EMERGENCE = "Date_de_modification";
let colonneDateModifEmergenceDisponible = false;
let dateModifEmergenceRefusee = false; // Grist a refusé l'écriture (ex. colonne à formule) : désactivée pour la session

function horodaterActionsEmergence(actions) {
  if (!colonneDateModifEmergenceDisponible) return actions;
  const maintenant = epochDateDuJour();
  const demandesTouchees = new Set();
  const demandesDejaHorodatees = new Set();
  actions.forEach(a => {
    if (!Array.isArray(a)) return;
    if (a[1] === TABLE_PRINCIPALE && (a[0] === "AddRecord" || a[0] === "UpdateRecord") && a[3] && typeof a[3] === "object") {
      a[3][COLONNE_DATE_MODIF_EMERGENCE] = maintenant;
      if (a[2]) demandesDejaHorodatees.add(a[2]);
    } else if (a[1] === TABLE_RIDA) {
      let id = null;
      if ((a[0] === "AddRecord") && a[3] && a[3].ID2 !== undefined) id = idDepuisRef(a[3].ID2);
      else if ((a[0] === "UpdateRecord" || a[0] === "RemoveRecord") && a[2]) {
        const r = ridaToutes.find(x => x.id === a[2]);
        id = r ? idDepuisRef(r.ID2) : (a[3] && a[3].ID2 !== undefined ? idDepuisRef(a[3].ID2) : null);
      }
      if (id) demandesTouchees.add(id);
    }
  });
  const extras = [];
  demandesTouchees.forEach(id => {
    if (!demandesDejaHorodatees.has(id) && lignesEmergence.some(l => l.id === id)) {
      extras.push(["UpdateRecord", TABLE_PRINCIPALE, id, { [COLONNE_DATE_MODIF_EMERGENCE]: maintenant }]);
    }
  });
  return actions.concat(extras);
}

function libelleChampJournal(cle) {
  return LIBELLES_CHAMPS_JOURNAL[cle] || String(cle).replace(/_/g, " ");
}

// Au plus UNE ligne de journal par demande et par jour : la première modification du jour crée la
// ligne ; les suivantes la mettent à jour (liste des champs modifiés, sans doublon, + date/heure de
// dernière modification). La ligne du jour est reconnue à son texte « Champ(s) « … » modifié(s) » ;
// le Porteur reste celui de la première modification.
const REGEX_LIGNE_JOURNAL = /^Champs? « .+ » modifiés?$/;

function champsDeLigneJournal(description) {
  return [...String(description || "").matchAll(/« ([^»]+) »/g)].map(m => m[1]);
}

function descriptionJournalDepuisLibelles(libelles) {
  const noms = libelles.map(l => "« " + l + " »");
  return libelles.length === 1 ? "Champ " + noms[0] + " modifié" : "Champs " + noms.join(", ") + " modifiés";
}

function actionsJournalModifications(actions) {
  if (!journalModificationsActif) return [];
  const aujourdhui = aujourdHuiEpoch();
  // Regroupe par demande tous les champs modifiés dans ce lot d'actions.
  const parDemande = new Map();
  actions.forEach(a => {
    if (!Array.isArray(a) || a[0] !== "UpdateRecord" || a[1] !== TABLE_PRINCIPALE || !a[3] || typeof a[3] !== "object") return;
    const demandeId = a[2];
    if (!demandeId) return;
    const libelles = Object.keys(a[3]).filter(c => !c.startsWith("gristHelper_")).map(libelleChampJournal);
    if (libelles.length === 0) return;
    if (!parDemande.has(demandeId)) parDemande.set(demandeId, []);
    libelles.forEach(l => { if (!parDemande.get(demandeId).includes(l)) parDemande.get(demandeId).push(l); });
  });
  const extras = [];
  parDemande.forEach((nouveaux, demandeId) => {
    const ridaDemande = ridaToutes.filter(r => idDepuisRef(r.ID2) === demandeId);
    if (ridaDemande.some(r => r.Description === "Création" && r.Pour_le === aujourdhui)) return; // créée aujourd'hui
    const existante = ridaDemande
      .filter(r => r.RIDA === "I" && r.Pour_le === aujourdhui && REGEX_LIGNE_JOURNAL.test(r.Description || ""))
      .sort((x, y) => x.id - y.id)[0];
    if (existante) {
      const libelles = champsDeLigneJournal(existante.Description);
      nouveaux.forEach(l => { if (!libelles.includes(l)) libelles.push(l); });
      // UpdateRecord même sans nouveau champ : rafraîchit la date/heure de dernière modification.
      extras.push(["UpdateRecord", TABLE_RIDA, existante.id, { Description: descriptionJournalDepuisLibelles(libelles) }]);
    } else {
      extras.push(["AddRecord", TABLE_RIDA, null, {
        ID2: demandeId, RIDA: "I", Pour_le: aujourdhui, Fait_le: aujourdhui, Description: descriptionJournalDepuisLibelles(nouveaux)
      }]);
    }
  });
  return extras;
}

// --- Porteur par défaut des lignes RIDA = utilisateur connecté ---
// L'API des widgets Grist n'expose pas l'e-mail de l'utilisateur. Contournement : une petite table
// technique « Emergence_Session » dont la colonne Email a pour formule de déclenchement
// `user.Email` ; on y ajoute une ligne, on lit l'e-mail calculé par Grist, puis on supprime la
// ligne. Une seule fois par ouverture du widget, au premier enregistrement. L'e-mail est ensuite
// rapproché de la colonne « mail » des acteurs : le nom de l'acteur devient le Porteur par défaut
// des lignes RIDA ajoutées. E-mail non trouvé (ou table impossible à créer) : Porteur laissé vide.
const TABLE_SESSION = "Emergence_Session";
let porteurParDefautRida = "";
let promessePorteurParDefaut = null;

async function lireEmailUtilisateurConnecte() {
  let reponse;
  try {
    reponse = await grist.docApi.applyUserActions([["AddRecord", TABLE_SESSION, null, {}]]);
  } catch (e) {
    await grist.docApi.applyUserActions([["AddTable", TABLE_SESSION, [
      { id: "Email", type: "Text", isFormula: false, formula: "user.Email" }
    ]]]);
    reponse = await grist.docApi.applyUserActions([["AddRecord", TABLE_SESSION, null, {}]]);
  }
  const idLigne = reponse && reponse.retValues && reponse.retValues[0];
  let email = "";
  try {
    const table = await grist.docApi.fetchTable(TABLE_SESSION);
    const i = (table.id || []).indexOf(idLigne);
    if (i >= 0 && table.Email) email = table.Email[i] || "";
  } finally {
    try { await grist.docApi.applyUserActions([["RemoveRecord", TABLE_SESSION, idLigne]]); }
    catch (e) { console.error("Suppression de la ligne technique " + TABLE_SESSION + " impossible :", e); }
  }
  return String(email || "").trim();
}

function nomActeurParEmail(email) {
  const cible = String(email || "").trim().toLowerCase();
  if (!cible) return "";
  for (const id in acteursParId) {
    const a = acteursParId[id];
    if (a.mail && String(a.mail).trim().toLowerCase() === cible) return a.Nom_et_Prenom || "";
  }
  return "";
}

// --- Utilisateur connecté : affichage de l'e-mail + contact créé automatiquement s'il n'existe pas ---
let emailUtilisateurConnecte = "";
let contactUtilisateurCree = false;

function afficherEmailUtilisateur(nomContact) {
  const el = document.getElementById("utilisateur-connecte");
  if (!el) return;
  if (!emailUtilisateurConnecte) { el.style.display = "none"; el.textContent = ""; return; }
  el.textContent = "👤 " + emailUtilisateurConnecte + (estAdmin() ? " (admin)" : "");
  el.title = "Connecté : " + emailUtilisateurConnecte +
    (nomContact ? "\nContact : " + nomContact + (contactUtilisateurCree ? " (créé automatiquement)" : "") : "");
  el.style.display = "";
  majDroitsUI();
}

function majusculePremiere(mot) {
  return mot ? mot.charAt(0).toLocaleUpperCase("fr") + mot.slice(1).toLocaleLowerCase("fr") : "";
}

// « dupont.jean@... » -> { nom: "DUPONT", prenom: "Jean", nomEtPrenom: "DUPONT Jean" }.
// Noms composés : « le-gall.jean-pierre » -> « LE-GALL Jean-Pierre ». Chiffres de fin d'homonyme
// retirés. Sans point avant le @ (« dupont@... »), tout est considéré comme le NOM : « DUPONT ».
// Rien avant le @ : null.
function nomPrenomDepuisEmail(email) {
  const local = String(email || "").split("@")[0];
  const parties = local.split(".").map(x => x.replace(/\d+$/, "").trim()).filter(Boolean);
  if (parties.length === 0) return null;
  const nom = parties[0].toLocaleUpperCase("fr");
  const prenom = parties.slice(1).map(p => p.split("-").map(majusculePremiere).join("-")).join(" ");
  return { nom, prenom, nomEtPrenom: prenom ? nom + " " + prenom : nom };
}

// Aucun contact ne porte cet e-mail : on complète l'homonyme sans e-mail s'il y en a un (évite un
// doublon), sinon on crée le contact. Un homonyme qui a déjà un autre e-mail n'est pas touché.
// N'est tenté que si la table des acteurs a bien été lue (sinon on risquerait un doublon).
async function creerOuCompleterContactPourEmail(email) {
  if (!acteursChargesOk) return "";
  const p = nomPrenomDepuisEmail(email);
  if (!p) return "";
  const cibles = [normaliserTexteRecherche(p.nomEtPrenom), normaliserTexteRecherche((p.prenom + " " + p.nom).trim())];
  const homonymes = Object.keys(acteursParId).filter(id => cibles.includes(normaliserTexteRecherche(nomActeurParId(id))));
  if (homonymes.length > 1) return "";
  if (homonymes.length === 1) {
    const h = acteursParId[homonymes[0]];
    if (h.mail) return "";
    await grist.docApi.applyUserActions([["UpdateRecord", TABLE_ACTEURS, parseInt(homonymes[0], 10), { mail: email }]]);
    await chargerTablesAnnexes();
    return nomActeurParEmail(email);
  }
  await grist.docApi.applyUserActions([["AddRecord", TABLE_ACTEURS, null, { Nom_et_Prenom: p.nomEtPrenom, mail: email }]]);
  contactUtilisateurCree = true;
  await chargerTablesAnnexes();
  return nomActeurParEmail(email);
}

function initialiserPorteurParDefaut() {
  if (!promessePorteurParDefaut) {
    promessePorteurParDefaut = (async () => {
      try {
        emailUtilisateurConnecte = await lireEmailUtilisateurConnecte();
        let nom = nomActeurParEmail(emailUtilisateurConnecte);
        if (!nom && emailUtilisateurConnecte) {
          try { nom = await creerOuCompleterContactPourEmail(emailUtilisateurConnecte); }
          catch (e) { console.error("Création du contact de l'utilisateur impossible :", e); nom = ""; }
        }
        porteurParDefautRida = nom;
        afficherEmailUtilisateur(nom);
        try { vuesRafraichirListe(); } catch (e) { /* non bloquant */ }
      } catch (e) {
        console.error("E-mail de l'utilisateur indisponible : Porteur RIDA laissé vide.", e);
        porteurParDefautRida = "";
        emailUtilisateurConnecte = "";
        afficherEmailUtilisateur("");
      }
    })();
  }
  return promessePorteurParDefaut;
}

function appliquerPorteurParDefaut(actions) {
  if (!porteurParDefautRida) return actions;
  actions.forEach(a => {
    if (Array.isArray(a) && a[0] === "AddRecord" && a[1] === TABLE_RIDA && a[3] && typeof a[3] === "object" && !("Porteur" in a[3])) {
      a[3].Porteur = porteurParDefautRida;
    }
  });
  return actions;
}

// --- Journal des changements d'état (v0.166) ---
// Chaque changement de Statut d'une demande ajoute une ligne RIDA « Changement d'état : XXX → YYY » (type I, datée
// d'aujourd'hui, non modifiable mais supprimable depuis le widget). v0.202 : uniquement si l'option « journal automatique »
// est cochée dans les Paramètres (comme la ligne « Création » et le journal des modifications). Le Reporting « Cette semaine »
// s'appuie sur ces lignes pour afficher les mouvements.
let journalEtatSuspendu = false; // renommages en lot de statuts (Paramètres) : jamais journalisés
const REGEX_CHANGEMENT_ETAT = /^Changement d'état : (.+) → (.+)$/;
function estLigneChangementEtat(r) {
  return !!r && REGEX_CHANGEMENT_ETAT.test(String(r.Description || ""));
}
function actionsChangementEtat(actions) {
  const extras = [];
  if (!journalModificationsActif || journalEtatSuspendu) return extras;
  const aujourdhui = aujourdHuiEpoch();
  const dernierStatut = new Map(); // plusieurs écritures sur la même demande dans un même lot
  actions.forEach(a => {
    if (!Array.isArray(a) || a[0] !== "UpdateRecord" || a[1] !== TABLE_PRINCIPALE || !a[3] || typeof a[3] !== "object" || !("Statut" in a[3])) return;
    const demandeId = a[2];
    const ligne = lignesEmergence.find(l => l.id === demandeId);
    if (!ligne) return;
    const avant = normaliserStatut(dernierStatut.has(demandeId) ? dernierStatut.get(demandeId) : ligne.Statut);
    const apres = normaliserStatut(a[3].Statut);
    dernierStatut.set(demandeId, a[3].Statut);
    if (!avant || !apres || avant === apres) return;
    extras.push(["AddRecord", TABLE_RIDA, null, {
      ID2: demandeId, RIDA: "I", Pour_le: aujourdhui, Fait_le: aujourdhui,
      Description: "Changement d'état : " + avant + " → " + apres
    }]);
  });
  return extras;
}

function preparerActions(actions) {
  const complet = actions.concat(actionsJournalModifications(actions), actionsChangementEtat(actions));
  return retirerTelephoneSiIndisponible(horodaterActionsRida(appliquerPorteurParDefaut(horodaterActionsEmergence(complet))));
}

// Supprime la colonne défectueuse puis la recrée à l'identique (colonne simple, sans formule).
async function reparerColonneOptionnelle(nomColonne) {
  const c = COLONNES_OPTIONNELLES[nomColonne];
  await grist.docApi.applyUserActions([["RemoveColumn", c.table, nomColonne]]);
  await grist.docApi.applyUserActions([["AddColumn", c.table, nomColonne, { type: c.type, label: c.label, isFormula: false }]]);
  c.reactiver();
}

// Écritures exécutées l'une après l'autre : le journal du jour se lit dans la table RIDA rechargée
// après l'écriture précédente (sinon deux enregistrements rapprochés créeraient deux lignes).
// Limites de saisie (v1.20, valables pour les écritures à venir ; l'existant n'est pas modifié) :
// titre sur une seule ligne de 80 caractères maximum, objet de la demande 600 caractères maximum.
const LIMITE_TITRE = 80, LIMITE_OBJET = 600;
function verifierLimitesTexte(actions) {
  (actions || []).forEach(a => {
    if (!Array.isArray(a) || a[1] !== TABLE_PRINCIPALE || (a[0] !== "UpdateRecord" && a[0] !== "AddRecord")) return;
    const champs = a[3] || {};
    const t = champs.Titre, o = champs.Objet_de_la_demande;
    if (typeof t === "string") {
      if (/[\r\n]/.test(t)) throw new Error("Le titre doit tenir sur une seule ligne (retours à la ligne interdits) : « " + t.slice(0, 40).replace(/[\r\n]+/g, " ") + "… »");
      if (t.length > LIMITE_TITRE) throw new Error("Titre trop long : " + t.length + " caractères pour " + LIMITE_TITRE + " maximum (« " + t.slice(0, 40) + "… »). Raccourcissez-le.");
    }
    if (typeof o === "string" && o.length > LIMITE_OBJET) throw new Error("Objet de la demande trop long : " + o.length + " caractères pour " + LIMITE_OBJET + " maximum. Raccourcissez-le (le détail va dans « Détail de la demande »).");
  });
}
let fileEcritures = Promise.resolve();
function appliquerActions(actions) {
  try { verifierLimitesTexte(actions); } catch (e) { return Promise.reject(e); }
  const p = fileEcritures.then(() => appliquerActionsSerie(actions));
  fileEcritures = p.catch(() => {});
  return p;
}

// ===================== Historique des modifications (v1.1) =====================
// Chaque écriture du widget sur une demande ou sur ses lignes RIDA est tracée dans la table « Emergence_Historique »
// (créée automatiquement) : une ligne par champ modifié, avec la date/heure, l'auteur (e-mail Grist), l'ancienne et la
// nouvelle valeur. Les créations et suppressions de demandes ou de lignes RIDA sont tracées aussi. Les lignes
// automatiques du journal (« Champ … modifié », changements d'état) ne sont pas dupliquées. Seules les modifications
// faites via le widget sont tracées (pour les modifications directes dans Grist : panneau « Activité » de Grist).
// Un échec d'écriture de l'historique ne bloque jamais l'enregistrement de la demande.
const TABLE_HISTORIQUE = "Emergence_Historique";
const HISTO_MAX_CHARS = 20000;
const HISTO_PERSONNES = new Set(["Sponsor", "Porteurs", "Parties_prenantes_concernees", "Porteurs2"]);
const HISTO_CHAMPS_IGNORES = new Set([COLONNE_DATE_MODIF_EMERGENCE, "Date_de_modification", "ID2", "Organisation_Id"]);
const HISTO_LIBELLES_RIDA = { RIDA: "Type", Description: "Description", Pour_le: "Pour le", Fait_le: "Fait le", Porteur: "Porteur" };
let historiqueRefuse = false;      // table impossible à créer ou à écrire : historique désactivé pour la session
let historiqueTablePrete = false;

function histoTexte(champ, v) {
  if (v === null || v === undefined || v === 0 || v === false) return "";
  if (Array.isArray(v)) {
    const items = v[0] === "L" ? v.slice(1) : v;
    return items.map(x => HISTO_PERSONNES.has(champ) && typeof x === "number" ? nomActeurParId(x) : String(x)).join(", ");
  }
  if (HISTO_PERSONNES.has(champ) && typeof v === "number") return nomActeurParId(v);
  if (typeof v === "number" && /^(Date|Fait_le|Pour_le)/.test(champ)) return formaterDate(v);
  return String(v).replace(/\r\n?/g, "\n").trim().slice(0, HISTO_MAX_CHARS);
}
function histoLibelleChamp(champ, rida) { return rida ? (HISTO_LIBELLES_RIDA[champ] || champ) : libelleChampJournal(champ); }
function histoResumeRida(r) {
  return [LIBELLES_TYPE_RIDA[r.RIDA] || r.RIDA || "", formaterDate(r.Pour_le), r.Porteur ? "(" + r.Porteur + ")" : "", r.Fait_le ? "[fait le " + formaterDate(r.Fait_le) + "]" : "", r.Description || ""].filter(Boolean).join(" ");
}
// Entrées déjà calculables avant l'écriture (anciennes valeurs lues dans les données chargées) + fabriques pour les créations.
function histoPreparer(actions) {
  const fixes = [], creations = [];
  actions.forEach((a, idx) => {
    if (!Array.isArray(a)) return;
    const [op, table, id, champs] = a;
    if (table === TABLE_PRINCIPALE) {
      if (op === "UpdateRecord" && id && champs && typeof champs === "object") {
        const ancien = lignesEmergence.find(l => l.id === id) || {};
        Object.keys(champs).forEach(c => {
          if (c.startsWith("gristHelper_") || HISTO_CHAMPS_IGNORES.has(c)) return;
          const avant = histoTexte(c, ancien[c]), apres = histoTexte(c, champs[c]);
          if (avant !== apres) fixes.push({ demande: id, objet: "Demande", operation: "Modification", champ: histoLibelleChamp(c, false), avant, apres });
        });
      } else if (op === "AddRecord") creations.push({ idx, fabrique: (nouvelId) => ({ demande: nouvelId, objet: "Demande", operation: "Création", champ: "", avant: "", apres: String((champs && champs.Titre) || "") }) });
      else if (op === "RemoveRecord" && id) { const l = lignesEmergence.find(x => x.id === id); fixes.push({ demande: id, objet: "Demande", operation: "Suppression", champ: "", avant: l ? String(l.Titre || "") : "", apres: "" }); }
    } else if (table === TABLE_RIDA) {
      const ancien = id ? ridaToutes.find(r => r.id === id) : null;
      if (op === "AddRecord" && champs) {
        if (estLigneJournalAuto(champs)) return;
        creations.push({ idx, fabrique: (nouvelId) => ({ demande: idDepuisRef(champs.ID2), objet: "RIDA #" + nouvelId, operation: "Création", champ: "", avant: "", apres: histoResumeRida(champs) }) });
      } else if (op === "UpdateRecord" && ancien && champs && typeof champs === "object") {
        if (estLigneJournalAuto(ancien)) return;
        Object.keys(champs).forEach(c => {
          if (c.startsWith("gristHelper_") || HISTO_CHAMPS_IGNORES.has(c)) return;
          const avant = histoTexte(c, ancien[c]), apres = histoTexte(c, champs[c]);
          if (avant !== apres) fixes.push({ demande: idDepuisRef(ancien.ID2), objet: "RIDA #" + id, operation: "Modification", champ: histoLibelleChamp(c, true), avant, apres });
        });
      } else if (op === "RemoveRecord" && ancien && !estLigneJournalAuto(ancien)) fixes.push({ demande: idDepuisRef(ancien.ID2), objet: "RIDA #" + id, operation: "Suppression", champ: "", avant: histoResumeRida(ancien), apres: "" });
    }
  });
  return { fixes, creations };
}
async function histoAssurerTable() {
  if (historiqueTablePrete) return true;
  let existe = false;
  try { existe = ((await grist.docApi.fetchTable("_grist_Tables")).tableId || []).includes(TABLE_HISTORIQUE); } catch (e) { existe = false; }
  if (!existe) {
    await grist.docApi.applyUserActions([["AddTable", TABLE_HISTORIQUE, [
      { id: "Demande", type: "Int", label: "Demande (id)" }, { id: "Quand", type: "DateTime:Europe/Paris", label: "Quand" },
      { id: "Auteur", type: "Text", label: "Auteur" }, { id: "Objet", type: "Text", label: "Objet" }, { id: "Operation", type: "Text", label: "Opération" },
      { id: "Champ", type: "Text", label: "Champ" }, { id: "Avant", type: "Text", label: "Avant" }, { id: "Apres", type: "Text", label: "Après" }]]]);
  }
  historiqueTablePrete = true; return true;
}
async function histoEcrire(entrees) {
  entrees = entrees.filter(e => e && e.demande);
  if (!entrees.length || historiqueRefuse) return;
  try {
    try { await initialiserPorteurParDefaut(); } catch (e) { /* e-mail indisponible : auteur « inconnu » */ }
    await histoAssurerTable();
    const quand = Math.floor(Date.now() / 1000), auteur = emailUtilisateurConnecte || "inconnu";
    for (let i = 0; i < entrees.length; i += 400) {
      const lot = entrees.slice(i, i + 400);
      await grist.docApi.applyUserActions([["BulkAddRecord", TABLE_HISTORIQUE, lot.map(() => null), {
        Demande: lot.map(e => e.demande), Quand: lot.map(() => quand), Auteur: lot.map(() => auteur), Objet: lot.map(e => e.objet),
        Operation: lot.map(e => e.operation), Champ: lot.map(e => e.champ), Avant: lot.map(e => e.avant), Apres: lot.map(e => e.apres) }]]);
    }
    if (document.getElementById("fiche-historique")) rafraichirOngletHistorique();
  } catch (e) { historiqueRefuse = true; console.error("Historique des modifications désactivé (écriture impossible dans " + TABLE_HISTORIQUE + ") :", e); }
}

async function appliquerActionsSerie(actions) {
  const journalise = actions.some(a => Array.isArray(a) && a[0] === "UpdateRecord" && a[1] === TABLE_PRINCIPALE);
  if (journalise || actions.some(a => Array.isArray(a) && a[0] === "AddRecord" && a[1] === TABLE_RIDA)) {
    await initialiserPorteurParDefaut(); // une seule fois ; jamais bloquant en cas d'échec
  }
  let histo = null;
  try { histo = historiqueRefuse ? null : histoPreparer(actions); } catch (e) { console.error("Historique : préparation impossible :", e); }
  const resultat = await appliquerActionsBrut(actions);
  if (histo) {
    try {
      const entrees = histo.fixes.slice(), rv = (resultat && resultat.retValues) || [];
      histo.creations.forEach(c => { let id = rv[c.idx]; if (Array.isArray(id)) id = id[0]; if (typeof id === "number") entrees.push(c.fabrique(id)); });
      await histoEcrire(entrees);
    } catch (e) { console.error("Historique :", e); }
  }
  if (journalise) {
    // Une ligne RIDA de journal a pu être ajoutée : on relit la table RIDA (liste, colonne « Modifié le », fiche).
    try { ridaToutes = tableVersLignes(await grist.docApi.fetchTable(TABLE_RIDA)); } catch (e) { console.error("Rechargement RIDA :", e); }
  }
  brmApresEcriture(); // v1.15 : tient le reporting BRM à jour après toute écriture du widget
  return resultat;
}

async function appliquerActionsBrut(actions) {
  try {
    return await grist.docApi.applyUserActions(preparerActions(actions));
  } catch (err) {
    if (colonneDateModifEmergenceDisponible && /Date_de_modification/.test((err && err.message) || "") && !COLONNES_OPTIONNELLES[colonneAbsenteDansErreur(err)]) {
      // Colonne « Date de modification » de la table Emergence inutilisable (ex. colonne à formule) : on rejoue sans elle.
      colonneDateModifEmergenceDisponible = false;
      dateModifEmergenceRefusee = true;
      console.error("Colonne « Date de modification » (Emergence) refusée par Grist : horodatage désactivé pour cette session.", err);
      actions.forEach(x => { if (Array.isArray(x) && x[1] === TABLE_PRINCIPALE && x[3] && typeof x[3] === "object") delete x[3][COLONNE_DATE_MODIF_EMERGENCE]; });
      return grist.docApi.applyUserActions(preparerActions(actions));
    }
    const nom = colonneAbsenteDansErreur(err);
    const c = nom && COLONNES_OPTIONNELLES[nom];
    if (!c || !c.estActive()) throw err;
    c.desactiver();
    console.error("Colonne " + nom + " inutilisable dans Grist : désactivée pour cette session.", err);
    try {
      return await grist.docApi.applyUserActions(preparerActions(actions));
    } catch (err2) {
      if (colonneAbsenteDansErreur(err2) !== nom) throw err2;
      // Grist échoue toujours sur cette colonne (ex. recalcul interne) : réparation proposée.
      const ok = confirm("La colonne « " + c.label + " » de la table " + c.table + " est défectueuse dans Grist " +
        "(" + err2.message + ").\n\nLa supprimer et la recréer maintenant ? (elle ne contient aucune donnée exploitable)");
      if (!ok) throw err2;
      await reparerColonneOptionnelle(nom);
      return grist.docApi.applyUserActions(preparerActions(actions));
    }
  }
}

// Statuts des demandes, dans l'ordre du flux (v85). `actif` : coché par défaut dans les filtres.
// `description` : infobulle affichée partout où le statut apparaît.
const STATUTS = [
  { cle: "nouveau", nom: "Nouveau", fond: "#fff8dc", texte: "#8a6d00", actif: true,
    description: "La fiche est créée (c'est tout)." },
  { cle: "contacte", nom: "Contacté", fond: "#e0f2fe", texte: "#075985", actif: true,
    description: "On entre en contact pour avoir un minimum d'info et valider qu'il y a bien une demande." },
  { cle: "qualifie", nom: "Qualifié", fond: "#fee2e2", texte: "#991b1b", actif: true,
    description: "On prend le temps de comprendre la demande et de mettre en place un plan d'action court terme." },
  { cle: "accompagnement", nom: "Accompagnement", fond: "#dbeafe", texte: "#1e40af", actif: true,
    description: "On met à disposition les outils sur étagère et on aide à la résolution. Quand la demande est en attente, on agit seulement si on est contacté." },
  { cle: "support", nom: "Support", fond: "#dcfce7", texte: "#166534", actif: true,
    description: "Pour les clients ayant souscrit une offre MIRAI ou RPA." },
  { cle: "transfert", nom: "En cours de transfert", fond: "#f3e8ff", texte: "#6b21a8", actif: false,
    description: "On accompagne le transfert de la demande vers un autre service du MI." }
];
const STATUTS_DEFAUT = STATUTS.map(s => Object.assign({}, s)); // valeurs d'origine (la liste STATUTS est ensuite pilotée par le paramètre « statuts »)
const COULEURS_STATUT = {};
STATUTS.forEach(st => { COULEURS_STATUT[st.nom] = { fond: st.fond, texte: st.texte }; });
const DESCRIPTIONS_STATUT = {};
STATUTS.forEach(st => { DESCRIPTIONS_STATUT[st.nom] = st.description; });
// Noms courants des statuts « système » (rôles utilisés par le code) : renommables dans les Paramètres, voir appliquerStatutsParametres().
const NOM_STATUT = {};
STATUTS.forEach(st => { if (st.cle) NOM_STATUT[st.cle] = st.nom; });
// Statuts "actifs" : seuls cochés par défaut dans les filtres Statut, et après « Réinitialiser ».
const STATUTS_ACTIFS_PAR_DEFAUT = STATUTS.filter(st => st.actif).map(st => st.nom);

// Anciens libellés (avant la migration de v85) : lus comme les nouveaux, pour que le widget
// fonctionne avant, pendant et après la migration de la table.
const ANCIENS_LIBELLES_STATUT = {
  "0-Nouveau": "Nouveau", "1 - Collecter": "Contacté", "2 - Qualifier": "Qualifié",
  "3 - Approfondir": "Qualifié", "4 - En cours": "Accompagnement",
  "5 - Transférer": "En cours de transfert", "6 - En attente": "Accompagnement", "7 - Clôturer": "Clôturé",
  "1- En cours": "Accompagnement", "2- En attente": "Accompagnement", "3- Clôturé": "Clôturé",
  "4- Transféré": "En cours de transfert", "5- A qualifier": "Qualifié", "9 - A qualifier": "Qualifié",
  // v0.166 : statuts supprimés (relus comme les nouveaux jusqu'à la migration des données)
  // v0.196 : Contacter → Contacté, Qualifier → Qualifié, Clôturer → Clôturé
  "Contacter": "Contacté", "Qualifier": "Qualifié", "Clôturer": "Clôturé",
  "Roadmap produit": "Nouveau", "Initialisation projet": "Nouveau", "Recherche cause racine": "Qualifié"
};
function ancienVersDefaut(statut) {
  return Object.prototype.hasOwnProperty.call(ANCIENS_LIBELLES_STATUT, statut) ? ANCIENS_LIBELLES_STATUT[statut] : statut;
}
// Nom d'origine d'un statut système -> nom courant (si renommé dans les Paramètres)
const ALIAS_STATUT = {};
function normaliserStatut(statut) {
  const v = ancienVersDefaut(statut);
  return Object.prototype.hasOwnProperty.call(ALIAS_STATUT, v) && !COULEURS_STATUT[v] ? ALIAS_STATUT[v] : v;
}
function rangStatut(statut) {
  const i = STATUTS.findIndex(st => st.nom === normaliserStatut(statut));
  return i === -1 ? STATUTS.length : i;
}
function descriptionStatut(statut) {
  return DESCRIPTIONS_STATUT[normaliserStatut(statut)] || "";
}

// Choix possibles pour Priorité (colonne Choice)
// Priorités configurables (v0.253) : ⚙ Paramètres → Priorités (clé « priorites »). valeur = texte stocké dans la colonne Priorite.
const PARAM_PRIORITES = "priorites";
const PRIORITES_DEFAUT = [
  { valeur: "P1 - HAUTE", code: "P1", couleur: "#dc2626" },
  { valeur: "P2- MOYENNE", code: "P2", couleur: "#ea8a1a" },
  { valeur: "P3- BASSE", code: "P3", couleur: "#16a34a" }
];
const COULEUR_SANS_PRIORITE = "#9ca3af";
function prioritesDefinies() {
  const l = lireParametreJson(PARAM_PRIORITES, null), src = Array.isArray(l) && l.length ? l : PRIORITES_DEFAUT;
  return src.filter(p => p && p.valeur).map(p => {
    const valeur = String(p.valeur);
    return { valeur: valeur, code: String(p.code || valeur.split(/\s*-/)[0] || valeur).trim().substring(0, 6).toUpperCase(), couleur: /^#[0-9a-f]{6}$/i.test(p.couleur || "") ? p.couleur : COULEUR_SANS_PRIORITE };
  });
}
function choixPriorite() { return prioritesDefinies().map(p => p.valeur); }
function prioriteDef(valeur) {
  const v = String(valeur || "").trim(); if (!v) return null;
  const defs = prioritesDefinies();
  return defs.find(p => p.valeur === v) || defs.find(p => p.code === v.split(/\s*-/)[0].trim().toUpperCase()) || null;
}
function codePriorite(valeur) { const d = prioriteDef(valeur); return d ? d.code : String(valeur || "").trim().substring(0, 2).toUpperCase(); }
function couleurPriorite(valeur) { const d = prioriteDef(valeur); return d ? d.couleur : COULEUR_SANS_PRIORITE; }
function fondPriorite(couleur) {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(couleur || ""); if (!m) return "#ffffff";
  const c = [m[1], m[2], m[3]].map(x => Math.round(255 - (255 - parseInt(x, 16)) * 0.1));
  return "#" + c.map(x => x.toString(16).padStart(2, "0")).join("");
}
function rangPriorite(valeur) { const d = prioriteDef(valeur); return d ? prioritesDefinies().findIndex(p => p.valeur === d.valeur) : (String(valeur || "").trim() ? 998 : 999); }
function stylePrioriteKanban(valeur) { const c = couleurPriorite(valeur); return "border-left-color:" + c + ";background:" + (prioriteDef(valeur) ? fondPriorite(c) : "#fff") + ";"; }
function majLegendePriorites() {
  const z = document.getElementById("kanban-legende"); if (!z) return;
  z.innerHTML = prioritesDefinies().map(p => "<span class='kanban-pastille' style='background:" + p.couleur + "'></span>" + escapeHtml(p.code) + " ").join("") + "<span class='kanban-pastille' style='background:" + COULEUR_SANS_PRIORITE + "'></span>sans priorité";
  const cp = document.getElementById("carto-priorites"); if (!cp) return;
  const coches = new Set([...cp.querySelectorAll("input:checked")].map(i => i.value)), sig = prioritesDefinies().map(p => p.code).join("|");
  if (cp.getAttribute("data-sig") === sig) return;
  cp.setAttribute("data-sig", sig);
  cp.innerHTML = "Priorité " + prioritesDefinies().map(p => "<label><input type='checkbox' value=\"" + escapeHtml(p.code) + "\"" + (cartoPriorites.has(p.code) ? " checked" : "") + ">" + escapeHtml(p.code) + "</label> ").join("") + "<label><input type='checkbox' value='∅'" + (cartoPriorites.has("∅") ? " checked" : "") + ">sans</label>";
  cp.querySelectorAll("input").forEach(cb => cb.addEventListener("change", () => { if (cb.checked) cartoPriorites.add(cb.value); else cartoPriorites.delete(cb.value); afficherCartographie(); }));
}

// Choix possibles pour Typologie de la demande (colonne Choice)
const CHOIX_TYPOLOGIE = [
  "0 - Autre",
  "1 - Hébergement N8N",
  "2 - Accès MIRAI API",
  "3 - Rag",
  "4 - Grist",
  "5 - Accompagnement adoption",
  "6 - Synthèse, analyse et reporting",
  "7 - Instruction des dossiers",
  "8 - Synthèse, analyse et reporting",
  "9 - Priorisation / traitement des mails"
];

// --- Typologie de la demande : valeur unique (Choice) ou multiple (ChoiceList), liste de choix lue dans Grist ---
const COLONNE_TYPOLOGIE = "Typologie_de_la_demande";
const MAX_CAR_PUCE_TYPOLOGIE = 20;  // longueur max d'une puce dans le bandeau (texte complet au survol)
const MAX_PUCES_TYPOLOGIE = 3;      // au-delà : puce « +N »
let typologieMeta = null;           // { type, choices, options } lus dans _grist_Tables_column ; null si illisible

function typologiesDeValeur(v) {
  if (v === null || v === undefined || v === "") return [];
  if (Array.isArray(v)) return v.filter((x, i) => !(i === 0 && x === "L") && x !== null && x !== "" && typeof x !== "object").map(String);
  return [String(v)];
}
function typologiesDeLigne(ligne) { return typologiesDeValeur(ligne && ligne[COLONNE_TYPOLOGIE]); }
function typologieMultiple() {
  if (typologieMeta) return typologieMeta.type === "ChoiceList";
  return lignesEmergence.some(l => Array.isArray(l[COLONNE_TYPOLOGIE]));
}
function choixTypologieActuels() {
  return listeDefinie(LISTES_CONFIGURABLES.typo); // liste paramétrée (⚙ Paramètres généraux → Listes), sinon choix de la colonne / liste intégrée
}
function valeurTypologiePourEcriture(liste) {
  if (!liste.length) return null;
  return typologieMultiple() ? ["L"].concat(liste) : liste[0];
}
function tronquerTexte(t, n) { t = String(t); return t.length > n ? t.slice(0, n - 1) + "…" : t; }

async function chargerMetaTypologie() {
  try {
    const tables = await grist.docApi.fetchTable("_grist_Tables");
    const iT = (tables.tableId || []).indexOf(TABLE_PRINCIPALE);
    if (iT < 0) throw new Error("table " + TABLE_PRINCIPALE + " introuvable");
    const tableRef = tables.id[iT];
    const cols = await grist.docApi.fetchTable("_grist_Tables_column");
    let idx = -1;
    (cols.id || []).forEach((id, i) => { if (cols.parentId[i] === tableRef && cols.colId[i] === COLONNE_TYPOLOGIE) idx = i; });
    if (idx < 0) throw new Error("colonne " + COLONNE_TYPOLOGIE + " introuvable");
    let options = {};
    try { options = JSON.parse(cols.widgetOptions[idx] || "{}") || {}; } catch (e) { options = {}; }
    typologieMeta = { type: cols.type[idx], choices: Array.isArray(options.choices) ? options.choices.map(String) : null, options };
  } catch (e) {
    typologieMeta = null;
    console.error("Lecture des choix de la typologie impossible (liste intégrée utilisée) :", e);
  }
}

let largeursColonnes = {
  "Ppt": 126,
  "Statut": 110,
  "Etat": 84,
  "Cloturee": 84,
  "Date_de_derniere_modification": 120,
  "Activite_rida": 90,
  "Priorite": 84,
  "Date_de_soumission": 100,
  "Date_Proposition": 100,
  "Date_Go_NoGo_SDID": 100,
  "Delai_SD": 90,
  "Delai_MAD": 90,
  "Date_1er_atelier": 100,
  "Date_MVP_previsionnelle": 110,
  "Date_MVP_realisee": 110,
  "Organisation": 110,
  "Sponsor": 130,
  "Porteurs": 130,
  "Titre": 230,
  "Ref_BRM": 110,
  "Ref_Emergence": 90,
  "Typologie_de_la_demande": 150,
  "Tag": 130,
  "Offres_Services": 150,
  "Parties_prenantes_concernees": 200,
  "Action_ouverte": 110
};

const ORDRE_COLONNES = [
  "Ppt", "Ref_Emergence", "Priorite", "Statut", "Cloturee", "Etat", "Date_de_derniere_modification", "Activite_rida", "Date_de_soumission", "Date_Proposition", "Date_Go_NoGo_SDID", "Date_1er_atelier", "Date_MVP_previsionnelle", "Date_MVP_realisee", "Delai_SD", "Delai_MAD", "Organisation", "Sponsor", "Porteurs",
  "Titre", "Ref_BRM", "Typologie_de_la_demande", "Tag", "Offres_Services", "Parties_prenantes_concernees", "Action_ouverte"
];

// Ordre d'affichage des colonnes de la liste : modifiable en faisant glisser les en-têtes, mémorisé
// dans le navigateur. ORDRE_COLONNES_DEFAUT = ordre dans lequel les cellules sont générées.
const ORDRE_COLONNES_DEFAUT = ORDRE_COLONNES.slice();
const CLE_STOCKAGE_ORDRE_COLONNES = "emergence_ordre_colonnes";
(function chargerOrdreColonnes() {
  try {
    const brut = window.localStorage.getItem(CLE_STOCKAGE_ORDRE_COLONNES);
    if (!brut) return;
    const saisi = JSON.parse(brut);
    if (!Array.isArray(saisi)) return;
    const valides = [];
    saisi.forEach(c => { if (ORDRE_COLONNES_DEFAUT.includes(c) && !valides.includes(c)) valides.push(c); });
    ORDRE_COLONNES_DEFAUT.forEach((c, i) => {
      if (valides.includes(c)) return; // colonne ajoutée depuis : placée après sa voisine de gauche par défaut
      let pos = 0;
      for (let k = i - 1; k >= 0; k--) { const idx = valides.indexOf(ORDRE_COLONNES_DEFAUT[k]); if (idx >= 0) { pos = idx + 1; break; } }
      valides.splice(pos, 0, c);
    });
    ORDRE_COLONNES.splice(0, ORDRE_COLONNES.length, ...valides);
  } catch (e) { /* ordre par défaut */ }
})();
function sauvegarderOrdreColonnes() {
  try { window.localStorage.setItem(CLE_STOCKAGE_ORDRE_COLONNES, JSON.stringify(ORDRE_COLONNES)); } catch (e) { /* non mémorisé */ }
}

// Référence BRM (colonne texte facultative de la table Emergence, libellé « Ref BRM ») : lue sous
// son identifiant Grist quel qu'il soit (Ref_BRM, RefBRM, ref_brm...) ; chaîne vide si la colonne
// n'existe pas ou n'est pas renseignée.
// Référence d'une demande (v0.166) : « EMG- » + id de ligne Grist sur 4 chiffres (ex. EMG-0123). Calculée ici à partir de
// l'id, comme la colonne formule Emergence.Ref_Emergence créée par l'outil de migration ("EMG-%04d" % $id) : le widget
// n'a donc pas besoin que cette colonne existe. La référence est réversible (EMG-0123 ↔ ligne 123).
const PREFIXE_REF_DEMANDE = "EMG-";
function refDemande(id) { return PREFIXE_REF_DEMANDE + String(id).padStart(4, "0"); }
function idDepuisRefDemande(texte) {
  const m = new RegExp("^\\s*(?:" + PREFIXE_REF_DEMANDE + ")?0*(\\d+)\\s*$", "i").exec(String(texte || ""));
  return m ? parseInt(m[1], 10) : null;
}
// Lien direct vers une fiche : base saisie dans les Paramètres (lien d'ancre Grist d'une ligne de cette vue,
// « #a1.s7.r12.c5 ») dont on remplace le numéro de ligne.
const PARAM_LIEN_BASE = "lien_base";
function lienDemande(id) {
  const base = String(lireParametreJson(PARAM_LIEN_BASE, "") || "").trim();
  const m = /^(.*?)#(a\d+\.s\d+)/.exec(base);
  return m ? m[1] + "#" + m[2] + ".r" + id : "";
}
function copierTexteSecours(texte) {
  const ta = document.createElement("textarea"); ta.value = texte; ta.style.position = "fixed"; ta.style.opacity = "0";
  document.body.appendChild(ta); ta.select(); try { document.execCommand("copy"); } catch (e) { /* ignore */ } ta.remove();
}
function refBrm(ligne) {
  if (!ligne) return "";
  const cle = Object.keys(ligne).find(k => k.replace(/_/g, "").toLowerCase() === "refbrm");
  const v = cle ? ligne[cle] : null;
  return v == null ? "" : String(v).trim();
}

// Identifiant Grist réel de la colonne « Ref BRM » dans la table Emergence (null si la colonne n'existe pas).
function cleRefBrm(ligne) {
  if (!ligne) return null;
  return Object.keys(ligne).find(k => k.replace(/_/g, "").toLowerCase() === "refbrm") || null;
}

const LIBELLES_COLONNES = {
  "Ppt": "Icône PowerPoint",
  "Priorite": "Priorité",
  "Statut": "Statut",
  "Etat": "État",
  "Cloturee": "Clôturée",
  "Date_de_derniere_modification": "Dernière modification",
  "Activite_rida": "Activité RIDA",
  "Date_de_soumission": "Date d'entrée",
  "Date_Proposition": "Proposition",
  "Date_Go_NoGo_SDID": "GO/NOGO",
  "Delai_SD": "Délai réponse",
  "Delai_MAD": "Délai réal.",
  "Date_1er_atelier": "1er atelier",
  "Date_MVP_previsionnelle": "MVP prévisionnel",
  "Date_MVP_realisee": "MVP réalisé",
  "Organisation": "Organisation",
  "Sponsor": "Demandeur",
  "Porteurs": "Porteur",
  "Titre": "Titre",
  "Ref_BRM": "Ref BRM",
  "Ref_Emergence": "Réf.",
  "Typologie_de_la_demande": "Points de douleurs",
  "Tag": "Tag",
  "Offres_Services": "Offres & Services",
  "Parties_prenantes_concernees": "Parties prenantes",
  "Action_ouverte": "RIDA"
};

// Mémorisation du choix de colonnes affichées (localStorage, par navigateur/poste — pas
// partagé entre utilisateurs ni entre postes). On stocke la liste des colonnes MASQUÉES
// (plutôt que celle des colonnes visibles) pour qu'une colonne ajoutée plus tard dans une
// future version du widget soit affichée par défaut sans migration à prévoir.
const CLE_STOCKAGE_COLONNES_MASQUEES = "emergence_colonnes_masquees";

function chargerColonnesMasqueesDepuisStockage() {
  try {
    const brut = window.localStorage.getItem(CLE_STOCKAGE_COLONNES_MASQUEES);
    if (!brut) return [];
    const liste = JSON.parse(brut);
    if (!Array.isArray(liste)) return [];
    return liste.filter(c => ORDRE_COLONNES.includes(c));
  } catch (e) {
    return []; // stockage indisponible (navigation privée, quota, etc.) : tout reste visible
  }
}

function sauvegarderColonnesMasqueesDansStockage() {
  try {
    const masquees = ORDRE_COLONNES.filter(c => !colonnesVisibles.has(c));
    window.localStorage.setItem(CLE_STOCKAGE_COLONNES_MASQUEES, JSON.stringify(masquees));
  } catch (e) {
    // stockage indisponible : le choix reste actif pour la session en cours, mais ne sera
    // pas retrouvé à la prochaine ouverture.
  }
}

// Colonnes actuellement affichées dans la liste des demandes (toutes par défaut, sauf
// celles que l'utilisateur a précédemment masquées sur ce navigateur).
const colonnesMasqueesInitiales = chargerColonnesMasqueesDepuisStockage();
let colonnesVisibles = new Set(ORDRE_COLONNES.filter(c => !colonnesMasqueesInitiales.includes(c)));

// --- Même mécanisme (largeur ajustable + colonnes affichables/masquables, mémorisé par
// navigateur) pour le tableau consolidé de la vue "Actions". ---
let largeursColonnesActions = {
  "titre": 220, "objet": 260, "sponsor": 130, "organisation": 110, "statut": 110, "RIDA": 70, "Porteur": 130,
  "Pour_le": 100, "Fait_le": 100, "Date_de_modification": 130, "Description": 260
};

const ORDRE_COLONNES_ACTIONS = ["titre", "objet", "sponsor", "organisation", "statut", "RIDA", "Porteur", "Pour_le", "Fait_le", "Date_de_modification", "Description"];

const LIBELLES_COLONNES_ACTIONS = {
  "titre": "Titre", "objet": "Demande", "sponsor": "Demandeur", "organisation": "Organisation", "statut": "Statut", "RIDA": "Type",
  "Porteur": "Porteur", "Pour_le": "Pour le", "Fait_le": "Fait le", "Date_de_modification": "Modifié le", "Description": "Description"
};

const CLE_STOCKAGE_COLONNES_MASQUEES_ACTIONS = "emergence_actions_colonnes_masquees";

function chargerColonnesMasqueesActionsDepuisStockage() {
  try {
    const brut = window.localStorage.getItem(CLE_STOCKAGE_COLONNES_MASQUEES_ACTIONS);
    if (!brut) return [];
    const liste = JSON.parse(brut);
    if (!Array.isArray(liste)) return [];
    return liste.filter(c => ORDRE_COLONNES_ACTIONS.includes(c));
  } catch (e) {
    return [];
  }
}

function sauvegarderColonnesMasqueesActionsDansStockage() {
  try {
    const masquees = ORDRE_COLONNES_ACTIONS.filter(c => !colonnesVisiblesActions.has(c));
    window.localStorage.setItem(CLE_STOCKAGE_COLONNES_MASQUEES_ACTIONS, JSON.stringify(masquees));
  } catch (e) {
    // stockage indisponible : le choix reste actif pour la session en cours seulement.
  }
}

// Colonnes masquées tant que l'utilisateur n'a pas choisi de les afficher (v84 : « Demande » = objet de la demande).
const COLONNES_MASQUEES_PAR_DEFAUT_ACTIONS = ["objet"];
const CLE_STOCKAGE_COLONNES_ACTIONS_CONNUES = "emergence_actions_colonnes_connues";
function colonnesMasqueesActionsAuDemarrage() {
  const masquees = chargerColonnesMasqueesActionsDepuisStockage();
  let connues = [];
  try { connues = JSON.parse(window.localStorage.getItem(CLE_STOCKAGE_COLONNES_ACTIONS_CONNUES) || "[]"); } catch (e) { connues = []; }
  if (!Array.isArray(connues)) connues = [];
  // Une colonne que le navigateur ne connaissait pas encore prend son état par défaut.
  COLONNES_MASQUEES_PAR_DEFAUT_ACTIONS.forEach(c => { if (!connues.includes(c) && !masquees.includes(c)) masquees.push(c); });
  try {
    window.localStorage.setItem(CLE_STOCKAGE_COLONNES_ACTIONS_CONNUES, JSON.stringify(ORDRE_COLONNES_ACTIONS));
    window.localStorage.setItem(CLE_STOCKAGE_COLONNES_MASQUEES_ACTIONS, JSON.stringify(masquees));
  } catch (e) { /* stockage indisponible */ }
  return masquees;
}
const colonnesMasqueesActionsInitiales = colonnesMasqueesActionsAuDemarrage();
let colonnesVisiblesActions = new Set(ORDRE_COLONNES_ACTIONS.filter(c => !colonnesMasqueesActionsInitiales.includes(c)));

// Mode de la modale "créer/modifier un acteur" : null = création, sinon id de l'acteur modifié.
let acteurEnEditionId = null;

let lignesEmergence = [];
let acteursParId = {};
let acteursChargesOk = false; // true une fois la table des acteurs lue avec succès
let acteursTriesParNom = [];   // [{id, label}] tous les acteurs, triés alphabétiquement
let sponsorsCandidats = [];    // [{id, label}] acteurs SDID uniquement, pour le select Sponsor
let ridaToutes = [];
let colonneTri = "Date_de_soumission";
let sensTri = "desc";
let ligneSelectionneeId = null;
let triRidaColonne = "Pour_le"; // v0.166 : tri chronologique par défaut (messages des BAL inclus)
let triRidaSens = "asc";
let masquerZoneListe = function () {}; // réassignée par initRedimensionnementListe
let modeApercu = true;      // true : la sélection courante est affichée en aperçu ; false : en fiche complète
let apercuActif = false;    // aperçu masqué par défaut ; la poignée sous la liste le démasque (bouton « Aperçu » sous la liste)
let afficherZoneListe = function () {}; // réassignée par initRedimensionnementListe
let dernierClicId = null;
let dernierClicTemps = 0;
const DELAI_DOUBLE_CLIC_MS = 400;
let timerEditionListe = null; // édition en place différée : annulée si un double clic suit
let filtrePrioriteSelection = new Set();      // vide = toutes les priorités (valeur "" = sans priorité)
let filtreTypologieSelection = new Set();    // vide = toutes les typologies
let filtreEtatSelection = new Set();          // ids d'états ("" = sans état) ; vide = tous (v0.259)
let filtreOsSelection = new Set();           // vide = toutes les offres & services (v0.166)
let filtreTagSelection = new Set();          // vide = tous les tags (v0.166)
let filtreOrganisationSelection = new Set(); // vide = toutes les organisations
let filtreSponsorTexte = "";          // recherche libre dans le Sponsor
let filtrePorteurTexte = "";          // recherche libre dans le(s) Porteur(s)
let filtrePartiePrenanteTexte = "";   // recherche libre dans les Parties prenantes
let filtreTitreTexte = "";
let filtreModifDu = null;                     // « Dernière modification » : borne basse (ms, minuit local) ou null
let filtreModifAu = null;                     // borne haute incluse (ms, minuit local du dernier jour) ou null
let filtreRefBrmRenseigne = false;            // true = masque les demandes sans Ref BRM
// Filtre Statut à sélection multiple : initialisé sur les statuts 0 à 4
let filtreStatutSelection = new Set(STATUTS_ACTIFS_PAR_DEFAUT);
let filtreArchivees = "masquees"; // demandes clôturées : masquees (défaut, v1.10) | incluses | seules
let ongletActif = "rida";

grist.ready({ requiredAccess: 'full' });

// onRecords sert uniquement de signal "les données ont changé" : on recharge ensuite
// la table principale en données brutes via fetchTable (voir chargerTablePrincipale).
let premierIdVueGrist = null, premierSignalCurseurTraite = false, idCurseurEnAttente = null, premierCurseurTranche = false;
grist.onRecords(async function (records) {
  if (premierIdVueGrist === null && records && records.length) premierIdVueGrist = records[0].id; // curseur par défaut (lien direct, plus bas)
  await chargerTablePrincipale();
  remplirOptionsFiltres();
  afficherListe();
  if (ligneSelectionneeId) {
    const ligne = lignesEmergence.find(l => l.id === ligneSelectionneeId);
    if (ligne) afficherFiche(ligne);
  }
  if (idCurseurEnAttente !== null) { // signal de curseur reçu avant les données
    const id = idCurseurEnAttente; idCurseurEnAttente = null;
    if (!(premierIdVueGrist !== null && id === premierIdVueGrist && !premierCurseurTranche)) ouvrirDepuisCurseurGrist(id);
    premierCurseurTranche = true;
  }
});

// Lien direct (v0.166) : un lien Grist « …#a1.sX.r123 » place le curseur sur la ligne 123 ; on ouvre alors sa fiche.
// Au tout premier signal, le curseur par défaut (première ligne de la vue) n'est pas considéré comme un lien.
const curseurEmis = new Map(); // id -> instant où le widget a lui-même placé le curseur (écho de setCursorPos)
function ouvrirDepuisCurseurGrist(id) {
  if (!id || id === ligneSelectionneeId) return;
  if (Date.now() - (curseurEmis.get(id) || 0) < 8000) return; // écho d'un clic dans la liste : ne pas ouvrir la fiche complète
  if (!lignesEmergence.some(l => l.id === id)) { idCurseurEnAttente = id; return; }
  idCurseurEnAttente = null;
  if (vueActuelle !== "demandes") basculerVue("demandes");
  // Au lancement, la ligne du curseur Grist (mémorisée par la page ou issue d'un lien) est seulement sélectionnée dans la liste :
  // on n'ouvre plus directement la fiche. Ensuite, un changement de curseur ouvre la fiche comme avant.
  const aLaOuverture = Date.now() - DEBUT_WIDGET < 8000;
  selectionnerLigne(id, aLaOuverture);
  if (aLaOuverture) { const tr = document.querySelector('#corps-tableau tr[data-id="' + id + '"]'); if (tr && tr.scrollIntoView) tr.scrollIntoView({ block: "nearest" }); }
}
const DEBUT_WIDGET = Date.now();
grist.onRecord(record => {
  const id = record && record.id;
  if (!premierSignalCurseurTraite) {
    premierSignalCurseurTraite = true;
    if (id && premierIdVueGrist !== null && id === premierIdVueGrist) { premierCurseurTranche = true; return; } // curseur par défaut
    if (id && (premierIdVueGrist === null || !lignesEmergence.length)) { idCurseurEnAttente = id; return; } // données pas encore là : tranché au chargement
  }
  ouvrirDepuisCurseurGrist(id);
});

// --- Chargement des données (brutes, via fetchTable) ---
// --- v0.292 : documents sans les tables Emergence → message d'avertissement + accès aux Paramètres pour les admins ---
let tablePrincipaleEnErreur = false;
let tablesEmergenceAbsentes = [];
async function verifierTablesEmergence() {
  try {
    const t = await grist.docApi.fetchTable("_grist_Tables");
    const presentes = new Set(t.tableId || []);
    tablesEmergenceAbsentes = [TABLE_PRINCIPALE, TABLE_RIDA, TABLE_ACTEURS].filter(x => !presentes.has(x));
  } catch (e) { tablesEmergenceAbsentes = tablePrincipaleEnErreur ? [TABLE_PRINCIPALE] : []; }
  afficherAvertissementTables();
  if (tablesEmergenceAbsentes.includes(TABLE_PRINCIPALE)) { try { await initialiserPorteurParDefaut(); } catch (e) { /* e-mail indisponible : seul le message est affiché */ } afficherAvertissementTables(); }
}
function afficherAvertissementTables() {
  const absente = tablesEmergenceAbsentes.includes(TABLE_PRINCIPALE);
  document.body.classList.toggle("tables-absentes", absente);
  const z = document.getElementById("avertissement-tables"); if (!z) return;
  z.style.display = absente ? "block" : "none";
  if (!absente) return;
  const admin = typeof estAdmin === "function" && estAdmin();
  z.innerHTML = "<div class='avt-titre'>⚠️ Aucune table Émergence détectée dans ce document Grist</div>" +
    "<div>Table(s) introuvable(s) : <b>" + tablesEmergenceAbsentes.map(escapeHtml).join("</b>, <b>") + "</b>.</div>" +
    "<div>Ce widget doit être ajouté dans un document Grist contenant les tables Émergence (<code>" + escapeHtml(TABLE_PRINCIPALE) + "</code>, <code>" + escapeHtml(TABLE_RIDA) + "</code>, <code>" + escapeHtml(TABLE_ACTEURS) + "</code>…), ou ces tables doivent être restaurées / créées.</div>" +
    (admin ? "<div style='display:flex;gap:8px;flex-wrap:wrap;'><button type='button' id='avt-parametres' class='btn-secondaire'>⚙️ Ouvrir les paramètres (administrateur)</button><button type='button' id='avt-migration' class='btn-secondaire'>🛠 Migration de la structure</button></div>"
           : "<div class='avt-aide'>Contactez un administrateur du widget : lui seul a accès aux paramètres (sauvegarde / restauration).</div>");
  const b = document.getElementById("avt-parametres"); if (b) b.addEventListener("click", ouvrirParametres);
  const bm = document.getElementById("avt-migration"); if (bm) bm.addEventListener("click", () => migOuvrir());
}

// v1.2 : colonne « Date_Proposition » (date de la proposition, juste avant le GO/NOGO). Créée automatiquement si elle manque ;
// à sa création, elle est initialisée avec la date du GO/NOGO de chaque demande (une seule fois, jamais ensuite).
const COLONNE_PROPOSITION = "Date_Proposition";
let creationPropositionRefusee = false;
async function assurerColonneProposition(table) {
  if (COLONNE_PROPOSITION in table || creationPropositionRefusee) return;
  try {
    await grist.docApi.applyUserActions([["AddColumn", TABLE_PRINCIPALE, COLONNE_PROPOSITION, { type: "Date", label: "Proposition", isFormula: false }]]);
    const t = await grist.docApi.fetchTable(TABLE_PRINCIPALE);
    const ids = [], vals = [];
    (t.id || []).forEach((id, i) => { const g = t.Date_Go_NoGo_SDID ? t.Date_Go_NoGo_SDID[i] : null; if (typeof g === "number" && g) { ids.push(id); vals.push(g); } });
    if (ids.length) await grist.docApi.applyUserActions([["BulkUpdateRecord", TABLE_PRINCIPALE, ids, { [COLONNE_PROPOSITION]: vals }]]);
    lignesEmergence = tableVersLignes(t); lignesEmergence.forEach(l => { l.Statut = normaliserStatut(l.Statut); });
    console.info("Colonne " + COLONNE_PROPOSITION + " créée et initialisée avec le GO/NOGO (" + ids.length + " demande(s)).");
  } catch (e) { creationPropositionRefusee = true; console.error("Création de la colonne " + COLONNE_PROPOSITION + " impossible :", e); }
}

async function chargerTablePrincipale() {
  try {
    const table = await grist.docApi.fetchTable(TABLE_PRINCIPALE);
    lignesEmergence = tableVersLignes(table);
    lignesEmergence.forEach(l => { l.Statut = normaliserStatut(l.Statut); });
    assurerStatutLegacyCloture();
    if (!dateModifEmergenceRefusee) colonneDateModifEmergenceDisponible = COLONNE_DATE_MODIF_EMERGENCE in table;
    await assurerColonneProposition(table);
  } catch (e) { tablePrincipaleEnErreur = true; console.error("Erreur chargement Emergence :", e); }
}

async function chargerTablesAnnexes() {
  try {
    let acteurs = await grist.docApi.fetchTable(TABLE_ACTEURS);
    if (!(COLONNE_TELEPHONE_ACTEURS in acteurs) && !creationColonneTelephoneRefusee) {
      try {
        await grist.docApi.applyUserActions([["AddColumn", TABLE_ACTEURS, COLONNE_TELEPHONE_ACTEURS, { type: "Text", label: "Téléphone" }]]);
        acteurs = await grist.docApi.fetchTable(TABLE_ACTEURS);
      } catch (e) {
        creationColonneTelephoneRefusee = true; // on n'insiste pas à chaque rechargement
        console.error("Impossible de créer la colonne " + COLONNE_TELEPHONE_ACTEURS + " :", e);
      }
    }
    if (!telephoneActeursRefuse) colonneTelephoneActeursDisponible = COLONNE_TELEPHONE_ACTEURS in acteurs;
    acteursParId = {};
    const ids = acteurs.id || [];
    for (let i = 0; i < ids.length; i++) {
      acteursParId[ids[i]] = {
        Nom_et_Prenom: acteurs.Nom_et_Prenom ? acteurs.Nom_et_Prenom[i] : "",
        Organisation: acteurs.Organisation ? acteurs.Organisation[i] : "",
        Organisation_Path: acteurs.Organisation_Path ? acteurs.Organisation_Path[i] : "",
        Role: acteurs.Role ? acteurs.Role[i] : "",
        Notes: acteurs.Notes ? acteurs.Notes[i] : "",
        mail: acteurs.mail ? acteurs.mail[i] : "",
        Telephone: acteurs.Telephone ? acteurs.Telephone[i] : ""
      };
    }
    acteursChargesOk = true;
    acteursTriesParNom = Object.keys(acteursParId)
      .map(id => ({ id: parseInt(id, 10), label: ligneActeur(parseInt(id, 10)) }))
      .sort((a, b) => a.label.localeCompare(b.label));

    // Candidats Sponsor / Porteurs : liste complète des acteurs (le filtre "SDID" précédent
    // était trop restrictif et empêchait de choisir la plupart des personnes).
    sponsorsCandidats = acteursTriesParNom.slice();
  } catch (e) { console.error("Erreur chargement acteurs :", e); }

  await chargerMetaTypologie();
  await chargerParametres();
  await chargerSatisfactions();

  try {
    let rida = await grist.docApi.fetchTable(TABLE_RIDA);
    if (!(COLONNE_DATE_MODIF_RIDA in rida) && await creerColonneDateModifRida()) {
      rida = await grist.docApi.fetchTable(TABLE_RIDA);
    }
    if (!dateModifRidaRefusee) colonneDateModifRidaDisponible = COLONNE_DATE_MODIF_RIDA in rida;
    ridaToutes = tableVersLignes(rida);
  } catch (e) { console.error("Erreur chargement RIDA :", e); }
}

// Crée la colonne "Date de modification" (Date) dans la table RIDA si elle n'existe pas.
async function creerColonneDateModifRida() {
  // Colonne simple (Date), horodatée par le widget à chaque écriture RIDA. Pas de formule
  // déclencheur : plus fragile côté Grist (voir appliquerActions).
  const infos = { type: "Date", label: "Date de modification", isFormula: false };
  try {
    await grist.docApi.applyUserActions([["AddColumn", TABLE_RIDA, COLONNE_DATE_MODIF_RIDA, infos]]);
    return true;
  } catch (e) {
    console.error("Impossible de créer la colonne " + COLONNE_DATE_MODIF_RIDA + " :", e);
    return false;
  }
}

async function rechargerRidaEtRafraichir(ligneId) {
  try {
    const rida = await grist.docApi.fetchTable(TABLE_RIDA);
    ridaToutes = tableVersLignes(rida);
  } catch (e) { console.error("Erreur rechargement RIDA :", e); }
  const ligneCourante = lignesEmergence.find(l => l.id === ligneId);
  if (ligneCourante) afficherFiche(ligneCourante);
}

async function rechargerEmergenceEtRafraichir(ligneId) {
  await chargerTablePrincipale();
  await chargerSatisfactions();
  afficherListe();
  const ligneCourante = lignesEmergence.find(l => l.id === ligneId);
  if (ligneCourante) afficherFiche(ligneCourante);
}

function tableVersLignes(table) {
  const lignes = [];
  const ids = table.id || [];
  for (let i = 0; i < ids.length; i++) {
    const ligne = { id: ids[i] };
    for (const cle in table) {
      if (cle === "id") continue;
      ligne[cle] = table[cle][i];
    }
    lignes.push(ligne);
  }
  return lignes;
}

// --- Utilitaires ---
function idDepuisRef(valeur) {
  if (Array.isArray(valeur)) {
    return valeur.length > 1 ? valeur[1] : null;
  }
  return valeur;
}

function refListVersIds(valeur) {
  if (!valeur) return [];
  if (Array.isArray(valeur)) {
    return valeur[0] === "L" ? valeur.slice(1) : valeur;
  }
  return [valeur];
}

// Nettoie une liste d'ids d'acteurs (ex. Parties_prenantes_concernees) en ne gardant que des
// entiers positifs correspondant à un acteur qui existe réellement. Sert à la fois à ne plus
// afficher une puce "—" pour une référence orpheline (acteur supprimé, ou entrée corrompue du
// type null/0 historique) ET, surtout, à ne plus jamais renvoyer une telle valeur invalide à
// Grist : une liste contenant un id inexistant (en particulier 0) fait planter l'UpdateRecord
// côté Grist ("AssertionError ... non-existent record #0"), empêchant alors tout nouvel ajout
// tant que la donnée corrompue restait dans le champ. Un simple ajout/retrait purge donc
// désormais définitivement ce genre d'entrée.
function nettoyerIdsActeurs(idsBrut) {
  return idsBrut.filter(id => Number.isInteger(id) && id > 0 && !!acteursParId[id]);
}

function nomActeurParId(id) {
  const a = acteursParId[id];
  if (!a) return "";
  return a.Nom_et_Prenom || "";
}

function ligneActeur(id) {
  const a = acteursParId[id];
  if (!a) return "—";
  const nom = a.Nom_et_Prenom || "—";
  return a.Organisation_Path ? nom + " (" + a.Organisation_Path + ")" : nom;
}

function lignesActeurs(valeur) {
  const ids = refListVersIds(valeur);
  if (ids.length === 0) return "";
  return ids.map(ligneActeur).join("<br>");
}

function nomActeur(valeur) {
  const ids = refListVersIds(valeur);
  if (ids.length === 0) return "";
  return ids.map(nomActeurParId).filter(Boolean).join(", ");
}

// Normalise un texte pour une comparaison de recherche "insensible à la casse et aux
// accents" : minuscules + suppression des diacritiques (é/è/ê/ë -> e, ç -> c, etc.), pour que
// taper "deborah" ou "DEBORAH" retrouve "Déborah", et "ministere" retrouve "ministère".
// Utilisé par TOUS les champs de recherche/filtre textuels de l'application.
function normaliserTexteRecherche(valeur) {
  return String(valeur == null ? "" : valeur)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

function escapeHtml(valeur) {
  return String(valeur == null ? "" : valeur)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// --- Tableaux markdown : | A | B | puis ligne de séparation |---|:--:| (alignements : :--- gauche,
// :---: centre, ---: droite) ---
function mdDecouperLigneTableau(ligne) {
  let t = ligne.trim();
  if (t.startsWith("|")) t = t.slice(1);
  if (t.endsWith("|") && !t.endsWith("\\|")) t = t.slice(0, -1);
  return t.split(/(?<!\\)\|/).map(c => c.replace(/\\\|/g, "|").trim());
}
function mdEstLigneTableau(ligne) { return ligne.includes("|") && ligne.trim() !== ""; }
function mdEstSeparateurTableau(ligne) {
  if (!ligne.includes("|") && !/^\s*:?-{3,}:?\s*$/.test(ligne)) return false;
  const cellules = mdDecouperLigneTableau(ligne);
  return cellules.length >= 1 && cellules.every(c => /^:?-+:?$/.test(c)) && ligne.includes("|");
}
function mdTableauHtml(entete, alignements, lignesCorps, indentPx) {
  const style = (i) => alignements[i] ? " style='text-align:" + alignements[i] + ";'" : "";
  let h = "<div class='md-tableau-conteneur' style='margin-left:" + indentPx + "px;'><table class='md-tableau'><thead><tr>";
  entete.forEach((c, i) => { h += "<th" + style(i) + ">" + c + "</th>"; });
  h += "</tr></thead><tbody>";
  lignesCorps.forEach(cells => {
    h += "<tr>";
    for (let i = 0; i < entete.length; i++) h += "<td" + style(i) + ">" + (cells[i] || "") + "</td>";
    h += "</tr>";
  });
  return h + "</tbody></table></div>";
}

function markdownToHtml(texte) {
  if (!texte) return "";
  let txt = String(texte)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

  // Images : ![texte](attachment:ID) = pièce jointe du document Grist (résolue après affichage, voir
  // resoudreImagesAttachments) ; ![texte](data:image/...;base64,...) = image intégrée au texte.
  txt = txt.replace(/!\[([^\]]*)\]\((?:attachment:(\d+)|image:(\d+)|(data:image\/[a-z+.-]+;base64,[A-Za-z0-9+\/=]+))\)/g, (m, alt, att, imgId, data) => {
    const a = alt.replace(/'/g, "&#39;");
    if (att) return "<img class='img-md' data-att='" + att + "' alt='" + a + "' title='Cliquer pour agrandir'>";
    if (imgId) return "<img class='img-md' data-img='" + imgId + "' alt='" + a + "' title='Cliquer pour agrandir'>"; // table Emergence_Images
    return "<img class='img-md' src='" + data + "' alt='" + a + "' title='Cliquer pour agrandir'>";
  });
  // Ligne horizontale (v0.284) : une ligne ne contenant que *** , --- ou ___ (3 caractères ou plus, espaces tolérés).
  txt = txt.replace(/^[ \t]*([-*_])(?:[ \t]*\1){2,}[ \t]*$/gm, "\u0001HR\u0001");
  // Gras / italique / liens : appliqués globalement avant le découpage ligne par ligne
  txt = txt.replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
  txt = txt.replace(/(?<!\*)\*(?!\*)(.+?)(?<!\*)\*(?!\*)/g, "<i>$1</i>");
  txt = txt.replace(/\[(.+?)\]\((.+?)\)/g, "<a href='$2' target='_blank'>$1</a>");

  const PAS_INDENT = 20; // px par niveau de titre
  const lignes = txt.split("\n");
  let html = "";
  let dansListe = false;
  let indentActuel = 0; // niveau d'indentation courant pour le contenu (paragraphes/listes)

  for (let idx = 0; idx < lignes.length; idx++) {
    const ligne = lignes[idx];
    if (ligne === "\u0001HR\u0001") {
      if (dansListe) { html += "</ul>"; dansListe = false; }
      html += "<hr style='border:0; border-top:1px solid #9aa5b8; margin:8px 0;'>";
      continue;
    }
    // Tableau : ligne d'en-tête + ligne de séparation, puis les lignes suivantes contenant "|"
    if (mdEstLigneTableau(ligne) && idx + 1 < lignes.length && mdEstSeparateurTableau(lignes[idx + 1])) {
      const entete = mdDecouperLigneTableau(ligne);
      const alignements = mdDecouperLigneTableau(lignes[idx + 1]).map(c =>
        c.startsWith(":") && c.endsWith(":") ? "center" : c.endsWith(":") ? "right" : c.startsWith(":") ? "left" : "");
      const corps = [];
      let j = idx + 2;
      while (j < lignes.length && mdEstLigneTableau(lignes[j])) { corps.push(mdDecouperLigneTableau(lignes[j])); j++; }
      if (dansListe) { html += "</ul>"; dansListe = false; }
      html += mdTableauHtml(entete, alignements, corps, indentActuel * PAS_INDENT);
      idx = j - 1;
      continue;
    }
    // On teste du plus spécifique (###) au moins spécifique (#)
    const matchH3 = /^###\s+(.+)$/.exec(ligne);
    const matchH2 = !matchH3 ? /^##\s+(.+)$/.exec(ligne) : null;
    const matchH1 = (!matchH3 && !matchH2) ? /^#\s+(.+)$/.exec(ligne) : null;

    if (matchH1 || matchH2 || matchH3) {
      if (dansListe) { html += "</ul>"; dansListe = false; }
      if (matchH1) {
        html += "<div style='font-size:calc(19px * var(--echelle-texte)); font-weight:bold; margin:8px 0; margin-left:0px;'>" + matchH1[1] + "</div>";
        indentActuel = 1;
      } else if (matchH2) {
        html += "<div style='font-size:calc(16px * var(--echelle-texte)); font-weight:bold; margin:6px 0; margin-left:" + (PAS_INDENT * 1) + "px;'>" + matchH2[1] + "</div>";
        indentActuel = 2;
      } else {
        html += "<div style='font-size:calc(14px * var(--echelle-texte)); font-weight:bold; margin:5px 0; margin-left:" + (PAS_INDENT * 2) + "px;'>" + matchH3[1] + "</div>";
        indentActuel = 3;
      }
      continue;
    }

    if (/^\s*[-*]\s+/.test(ligne)) {
      if (!dansListe) {
        html += "<ul style='margin:2px 0; padding-left:" + (18 + indentActuel * PAS_INDENT) + "px;'>";
        dansListe = true;
      }
      const contenu = ligne.replace(/^\s*[-*]\s+/, "");
      html += "<li>" + contenu + "</li>";
    } else {
      if (dansListe) { html += "</ul>"; dansListe = false; }
      if (ligne.trim()) {
        html += "<div style='margin-left:" + (indentActuel * PAS_INDENT) + "px;'>" + ligne + "</div>";
      }
    }
  }
  if (dansListe) html += "</ul>";
  return html;
}

// --- Champ markdown : vue rendue par défaut, bascule vers édition ---
// Sauvegarde toujours automatique (à la perte de focus) : pas de bouton Enregistrer/Annuler ;
// Échap annule la saisie en cours et revient à la valeur enregistrée.
// v0.284 : les champs « pleine hauteur » (Détail, Main courante) descendent jusqu'en bas de la fenêtre, quelle que soit sa taille.
function ajusterHauteursPleines() {
  document.querySelectorAll(".boite-pleine-hauteur, .textarea-pleine-hauteur").forEach(el => {
    if (!el.offsetParent) return; // onglet / mode non affiché
    const haut = el.getBoundingClientRect().top + window.scrollY;
    el.style.height = Math.max(200, window.innerHeight - haut - 16) + "px";
    el.style.maxHeight = "none";
  });
}
window.addEventListener("resize", ajusterHauteursPleines);
document.addEventListener("click", () => setTimeout(ajusterHauteursPleines, 0)); // changement d'onglet, passage lecture/édition

function champMarkdownHtml(idPrefix, valeur, classeTextareaSupp, classeBoiteSupp) {
  const contenuRendu = markdownToHtml(valeur) || "<span style='color:#bbb;'>—</span>";
  const classeTextarea = classeTextareaSupp ? " " + classeTextareaSupp : "";
  const classeBoite = classeBoiteSupp ? " " + classeBoiteSupp : "";
  return (
    "<div class='markdown-vue' id='" + idPrefix + "-vue'>" +
    "<div class='boite-grise cliquable" + classeBoite + "' id='" + idPrefix + "-boite' title='Cliquer pour modifier'>" + contenuRendu + "</div>" +
    "</div>" +
    "<div class='markdown-edition' id='" + idPrefix + "-edition' style='display:none;'>" +
    "<textarea id='" + idPrefix + "-textarea' class='" + classeTextarea.trim() + "'>" + escapeHtml(valeur || "") + "</textarea>" +
    "<span class='msg-sauvegarde' id='" + idPrefix + "-msg'></span>" +
    "</div>"
  );
}

function initChampMarkdown(conteneur, idPrefix, champGrist, valeurInitiale, ligneId) {
  const vueDiv = conteneur.querySelector("#" + idPrefix + "-vue");
  const boiteDiv = conteneur.querySelector("#" + idPrefix + "-boite");
  const editionDiv = conteneur.querySelector("#" + idPrefix + "-edition");
  const textarea = conteneur.querySelector("#" + idPrefix + "-textarea");
  if (textarea && champGrist === "Objet_de_la_demande") textarea.maxLength = LIMITE_OBJET;
  const msgEl = conteneur.querySelector("#" + idPrefix + "-msg");

  function passerEnEdition() {
    // Fixe la hauteur du textarea sur celle de la boîte affichée (height ET min-height,
    // pour neutraliser le min-height plus grand de la classe "textarea-longue").
    const hauteurActuelle = boiteDiv.offsetHeight;
    textarea.style.height = hauteurActuelle + "px";
    textarea.style.minHeight = hauteurActuelle + "px";
    vueDiv.style.display = "none";
    editionDiv.style.display = "block";
    textarea.focus();
  }

  function revenirEnVue() {
    editionDiv.style.display = "none";
    vueDiv.style.display = "block";
  }

  boiteDiv.addEventListener("click", (e) => {
    if (e.target.closest("a")) return; // laisse les liens markdown fonctionner normalement
    if (e.target.closest("img.img-md")) { agrandirImageMarkdown(e.target.closest("img.img-md")); return; } // clic sur une image : agrandir
    passerEnEdition();
  });
  brancherCollageImage(textarea, ligneId, msgEl);

  async function sauverSiModifie() {
    if (textarea.value === valeurInitiale) {
      revenirEnVue();
      return;
    }
    msgEl.textContent = "";
    msgEl.className = "msg-sauvegarde";
    try {
      await appliquerActions([
        ["UpdateRecord", TABLE_PRINCIPALE, ligneId, { [champGrist]: textarea.value }]
      ]);
      await rechargerEmergenceEtRafraichir(ligneId);
    } catch (err) {
      msgEl.textContent = "Erreur : " + err.message;
      msgEl.className = "msg-sauvegarde erreur";
    }
  }
  textarea.addEventListener("blur", sauverSiModifie);
  textarea.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      textarea.value = valeurInitiale;
      revenirEnVue();
    }
  });
}

function formaterDate(valeur) {
  if (!valeur) return "";
  if (typeof valeur === "number") {
    const d = new Date(valeur * 1000);
    return String(d.getDate()).padStart(2, "0") + "-" +
           String(d.getMonth() + 1).padStart(2, "0") + "-" + d.getFullYear();
  }
  return String(valeur);
}

// Convertit un timestamp epoch (secondes) en valeur pour <input type="date"> (YYYY-MM-DD), en UTC
// Les dates de modification sont des dates (jamais d'heure) : on n'affiche que le jour.
function formaterDateHeure(valeur) {
  if (!valeur || typeof valeur !== "number") return "";
  return formaterDate(valeur);
}
// Date du jour au format des colonnes Date de Grist (epoch en secondes, minuit UTC du jour local).
function epochDateDuJour() {
  const d = new Date();
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 1000);
}
function dateEpochVersInput(valeur) {
  if (!valeur || typeof valeur !== "number") return "";
  const d = new Date(valeur * 1000);
  const aaaa = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const jj = String(d.getUTCDate()).padStart(2, "0");
  return aaaa + "-" + mm + "-" + jj;
}

// Convertit une valeur d'<input type="date"> (YYYY-MM-DD) en timestamp epoch (secondes, UTC minuit)
function inputVersDateEpoch(valeurInput) {
  if (!valeurInput) return null;
  const [aaaa, mm, jj] = valeurInput.split("-").map(Number);
  return Math.floor(Date.UTC(aaaa, mm - 1, jj) / 1000);
}

// Timestamp epoch (secondes, UTC minuit) du jour courant — même convention que inputVersDateEpoch.
function aujourdHuiEpoch() {
  const d = new Date();
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 1000);
}

function badgeStatut(statut) {
  const c = COULEURS_STATUT[statut] || { fond: "#f3f4f6", texte: "#374151" };
  const desc = descriptionStatut(statut);
  return "<span class='badge-statut' style='background:" + c.fond + "; color:" + c.texte + ";'" +
    (desc ? " title=\"" + escapeHtml(desc) + "\"" : "") + ">" + (statut || "—") + "</span>";
}

function valeurOuTiret(v) {
  return v ? String(v) : "<span style='color:#bbb;'>—</span>";
}

// Ligne RIDA de type "A" (Action) encore ouverte (Fait_le vide) la plus ancienne (date cible
// Pour_le la plus proche) pour une demande donnée. Retourne null s'il n'y en a pas.
function actionOuvertePlusAncienne(ligneId) {
  let plusAncienne = null;
  for (const r of ridaToutes) {
    if (idDepuisRef(r.ID2) !== ligneId) continue;
    if (r.RIDA !== "A") continue;
    if (r.Fait_le) continue;
    if (typeof r.Pour_le !== "number") continue;
    if (plusAncienne === null || r.Pour_le < plusAncienne.Pour_le) plusAncienne = r;
  }
  return plusAncienne;
}

// Date cible (Pour_le) de la plus ancienne ligne RIDA de type "A" encore ouverte. Retourne
// null s'il n'y en a pas. Conservé pour le tri de la colonne "RIDA".
function epochActionOuvertePlusAncienne(ligneId) {
  const r = actionOuvertePlusAncienne(ligneId);
  return r ? r.Pour_le : null;
}

// Ligne RIDA à afficher dans la colonne "RIDA" de la liste des demandes : la plus ancienne
// Action (A) encore ouverte si elle existe, sinon la ligne RIDA la plus récente (I, D ou A,
// quel que soit son état) pour qu'il y ait toujours quelque chose d'affiché. "Plus récente" se
// base sur Fait_le si la ligne est close, sinon sur Pour_le.
function ridaAAfficherDansListe(ligneId) {
  const actionOuverte = actionOuvertePlusAncienne(ligneId);
  if (actionOuverte) return actionOuverte;

  let plusRecente = null;
  let dateRef = null;
  for (const r of ridaToutes) {
    if (idDepuisRef(r.ID2) !== ligneId) continue;
    const date = (typeof r.Fait_le === "number") ? r.Fait_le : r.Pour_le;
    if (typeof date !== "number") continue;
    if (plusRecente === null || date > dateRef || (date === dateRef && r.id > plusRecente.id)) {
      plusRecente = r;
      dateRef = date;
    }
  }
  return plusRecente;
}

// Date de référence de l'élément retourné par ridaAAfficherDansListe (pour le tri de colonne).
function epochRidaAAfficherDansListe(ligneId) {
  const r = ridaAAfficherDansListe(ligneId);
  if (!r) return null;
  return (typeof r.Fait_le === "number") ? r.Fait_le : r.Pour_le;
}

const LIBELLES_TYPE_RIDA = { "I": "Information", "D": "Décision", "A": "Action" };

// --- Filtres ---
// Même mécanisme que pour la liste des Actions : une icône 🔎 par colonne filtrable
// ouvre une petite popup avec le contrôle adapté (texte, ou sélection multiple), et une
// icône ✕ masque directement la colonne. Les deux icônes sont grisées par défaut et la
// loupe passe en couleur vive dès qu'un filtre est actif sur sa colonne.
function remplirOptionsFiltres() {
  const datalistPartiePrenante = document.getElementById("datalist-filtre-pp");

  // Datalist d'autocomplétion pour le filtre "Parties prenantes" (nom seul, sans organisation,
  // pour que la saisie corresponde bien au texte comparé lors du filtrage). Le filtre cherchant
  // aussi parmi le Sponsor et le(s) Porteur(s) de chaque demande, on propose également ces noms
  // à l'autocomplétion, pas seulement les parties prenantes au sens strict.
  const idsUtilises = new Set();
  lignesEmergence.forEach(l => {
    nettoyerIdsActeurs(refListVersIds(l.Parties_prenantes_concernees).map(Number)).forEach(id => idsUtilises.add(id));
    if (l.Sponsor) idsUtilises.add(Number(l.Sponsor));
  });
  const nomsPorteursLibres = [...new Set(lignesEmergence.map(l => l.Porteurs).filter(Boolean))];
  const nomsPourFiltre = [...new Set(
    acteursTriesParNom.filter(a => idsUtilises.has(a.id)).map(a => nomActeurParId(a.id)).filter(Boolean)
      .concat(nomsPorteursLibres)
  )].sort((a, b) => a.localeCompare(b));
  datalistPartiePrenante.innerHTML = nomsPourFiltre.map(nom => "<option value=\"" + escapeHtml(nom) + "\"></option>").join("");

  construirePopupConfigColonnes();
  mettreAJourIconesFiltreListe();
}

// --- Recherche "tout azimut" (champ à côté de ⚙) ---
// Cherche (sans casse ni accents) dans TOUS les champs de la demande (noms des acteurs résolus
// pour Sponsor / Parties prenantes, dates lisibles) et dans toutes les lignes RIDA associées
// (type, porteur, dates, description). Plusieurs mots = tous doivent être présents (ET), dans
// n'importe quel champ. Se déclenche à partir de 3 caractères.
const RECHERCHE_GLOBALE_MIN_CAR = 3;
let rechercheGlobaleTexte = "";
let indexRechercheGlobale = { lignes: null, rida: null, acteurs: null, textes: new Map() };

function rechercheGlobaleEstActive() {
  return rechercheGlobaleTexte.trim().length >= RECHERCHE_GLOBALE_MIN_CAR || texteContientFlagRida(rechercheGlobaleTexte);
}

function valeurVersTexteRecherche(cle, valeur) {
  if (valeur === null || valeur === undefined || valeur === "" || typeof valeur === "boolean") return "";
  if (cle === "Sponsor" || cle === "Parties_prenantes_concernees") {
    const ids = refListVersIds(valeur).filter(id => Number.isInteger(id) && acteursParId[id]);
    return ids.map(ligneActeur).join(" ");
  }
  if (typeof valeur === "number") {
    return /date|_le$/i.test(cle) ? formaterDate(valeur) : String(valeur);
  }
  if (Array.isArray(valeur)) return valeur.filter(v => v !== "L" && v !== null && typeof v !== "object").join(" ");
  if (typeof valeur === "object") return "";
  return String(valeur);
}

function cleIgnoreeRecherche(cle) {
  return cle === "id" || cle === "manualSort" || cle.startsWith("gristHelper_") || cle.startsWith("__");
}

function texteRechercheLigne(ligne, ridaDeLaLigne) {
  const morceaux = [normaliserTexteRecherche(refDemande(ligne.id))];
  etatsDeLigne(ligne).forEach(e => morceaux.push(normaliserTexteRecherche(e.libelle + " " + e.icone))); // v0.250 : colonne État (libellés et icônes)
  for (const cle in ligne) {
    if (cleIgnoreeRecherche(cle)) continue;
    const t = valeurVersTexteRecherche(cle, ligne[cle]);
    if (t) morceaux.push(t);
  }
  ridaDeLaLigne.forEach(r => {
    morceaux.push(LIBELLES_TYPE_RIDA[r.RIDA] || "");
    for (const cle in r) {
      if (cleIgnoreeRecherche(cle) || cle === "ID2") continue;
      const t = valeurVersTexteRecherche(cle, r[cle]);
      if (t) morceaux.push(t);
    }
  });
  return normaliserTexteRecherche(morceaux.join(" | "));
}

function indexRechercheGlobaleAJour() {
  const idx = indexRechercheGlobale;
  if (idx.lignes === lignesEmergence && idx.rida === ridaToutes && idx.acteurs === acteursParId && idx.param === parametres) return idx.textes;
  const ridaParDemande = new Map();
  ridaToutes.forEach(r => {
    const id = idDepuisRef(r.ID2);
    if (!ridaParDemande.has(id)) ridaParDemande.set(id, []);
    ridaParDemande.get(id).push(r);
  });
  const textes = new Map();
  lignesEmergence.forEach(l => textes.set(l.id, texteRechercheLigne(l, ridaParDemande.get(l.id) || [])));
  indexRechercheGlobale = { lignes: lignesEmergence, rida: ridaToutes, acteurs: acteursParId, param: parametres, textes };
  return textes;
}

function ligneCorrespondALaRechercheGlobale(ligne, textes, mots) {
  const texte = textes.get(ligne.id) || "";
  return mots.every(m => texte.indexOf(m) !== -1);
}

function motsRechercheGlobale() {
  return normaliserTexteRecherche(rechercheGlobaleTexte).split(/\s+/).filter(Boolean);
}

function mettreAJourCompteurRechercheGlobale(nbAffichees) {
  const compteur = document.getElementById("compteur-recherche-globale");
  const badgeMasques = document.getElementById("compteur-masques-recherche-globale");
  const btnEffacer = document.getElementById("btn-effacer-recherche-globale");
  if (!compteur) return;
  const saisie = rechercheGlobaleTexte.trim();
  if (btnEffacer) btnEffacer.style.display = saisie ? "" : "none";
  if (badgeMasques) { badgeMasques.style.display = "none"; badgeMasques.textContent = ""; }
  if (!saisie) { compteur.textContent = nbAffichees + " demande" + (nbAffichees > 1 ? "s" : ""); return; } // compteur affiché même sans recherche (v0.274)
  if (!rechercheGlobaleEstActive()) {
    compteur.textContent = RECHERCHE_GLOBALE_MIN_CAR + " caractères minimum";
    return;
  }
  const textes = indexRechercheGlobaleAJour();
  const mots = motsRechercheGlobale();
  const totalTrouvees = lignesEmergence.filter(l => ligneCorrespondALaRechercheGlobale(l, textes, mots)).length;
  const masquees = totalTrouvees - nbAffichees;
  compteur.textContent = nbAffichees + " résultat" + (nbAffichees > 1 ? "s" : "");
  // Résultats de la recherche écartés par les autres filtres (statut, priorité, ...) : affichés
  // à droite du champ uniquement s'il y en a.
  if (badgeMasques && masquees > 0) {
    badgeMasques.textContent = "+" + masquees + " masqué" + (masquees > 1 ? "s" : "") + " par les filtres";
    badgeMasques.title = masquees + " résultat" + (masquees > 1 ? "s" : "") + " de la recherche " + (masquees > 1 ? "sont écartés" : "est écarté") + " par les autres filtres actifs (statut, priorité, etc.) : clique pour les lever.";
    badgeMasques.style.display = "";
  }
}

function appliquerFiltres(lignes) {
  const textesRecherche = rechercheGlobaleEstActive() ? indexRechercheGlobaleAJour() : null;
  const motsRecherche = textesRecherche ? motsRechercheGlobale() : null;
  return lignes.filter(l => {
    if (textesRecherche && !ligneCorrespondALaRechercheGlobale(l, textesRecherche, motsRecherche)) return false;
    if (filtreArchivees === "masquees" ? estArchivee(l) : filtreArchivees === "seules" && !estArchivee(l)) return false;
    if (filtreStatutSelection.size > 0 && !filtreStatutSelection.has(l.Statut)) return false;
    if (filtrePrioriteSelection.size > 0 && !filtrePrioriteSelection.has(l.Priorite || "")) return false;
    if (filtreTypologieSelection.size > 0 && !typologiesDeLigne(l).some(t => filtreTypologieSelection.has(t))) return false;
    if (filtreTagSelection.size > 0 && !tagsDeLigne(l).some(t => filtreTagSelection.has(t))) return false;
    if (filtreEtatSelection.size > 0) { const ids = etatsDeLigne(l).map(e => e.id); if (!(ids.length ? ids.some(i => filtreEtatSelection.has(i)) : filtreEtatSelection.has(""))) return false; }
    if (filtreOsSelection.size > 0 && !osDeLigne(l).some(t => filtreOsSelection.has(t))) return false;
    if (filtreOrganisationSelection.size > 0 && !filtreOrganisationSelection.has(l.Organisation)) return false;
    if (filtreSponsorTexte) {
      if (normaliserTexteRecherche(nomActeurParId(l.Sponsor)).indexOf(normaliserTexteRecherche(filtreSponsorTexte)) === -1) return false;
    }
    if (filtrePorteurTexte) {
      if (normaliserTexteRecherche(l.Porteurs || "").indexOf(normaliserTexteRecherche(filtrePorteurTexte)) === -1) return false;
    }
    if (filtrePartiePrenanteTexte) {
      if (normaliserTexteRecherche(nomActeur(l.Parties_prenantes_concernees)).indexOf(normaliserTexteRecherche(filtrePartiePrenanteTexte)) === -1) return false;
    }
    if (filtreRefBrmRenseigne && !String(refBrm(l) || "").trim()) return false;
    if (filtreModifDu !== null || filtreModifAu !== null) {
      const t = epochDerniereModifDemande(l.id);
      if (t === null) return false;
      if (filtreModifDu !== null && t * 1000 < filtreModifDu) return false;
      if (filtreModifAu !== null && t * 1000 >= filtreModifAu + 86400000) return false;
    }
    if (filtreTitreTexte) {
      if (normaliserTexteRecherche(l.Titre || "").indexOf(normaliserTexteRecherche(filtreTitreTexte)) === -1) return false;
    }
    return true;
  });
}

// --- Config colonnes (afficher/masquer les colonnes de la liste des demandes) ---
function construirePopupConfigColonnes() {
  const popup = document.getElementById("popup-config-colonnes");
  if (!popup) return;
  popup.innerHTML = blocTailleTexteHtml() + ORDRE_COLONNES.map(col =>
    "<label class='ligne-config-colonne'><input type='checkbox' class='case-config-colonne' value=\"" + escapeHtml(col) + "\"" +
    (colonnesVisibles.has(col) ? " checked" : "") + "><span class='nom-config-colonne'>" + escapeHtml(LIBELLES_COLONNES[col] || col) + "</span>" +
    "<span class='btn-ordre-colonne' data-col=\"" + escapeHtml(col) + "\" data-dir='-1' title='Déplacer vers la gauche'>▲</span><span class='btn-ordre-colonne' data-col=\"" + escapeHtml(col) + "\" data-dir='1' title='Déplacer vers la droite'>▼</span></label>"
  ).join("") +
    "<div class='bloc-export-excel'><button type='button' id='btn-reinit-ordre-colonnes' title='Remet les colonnes dans leur ordre d&#39;origine (elles se déplacent en glissant leur en-tête ou avec les flèches ▲▼)'>↺ Réinitialiser l'ordre des colonnes</button></div>" +
    "<div class='bloc-export-excel'><button type='button' id='btn-export-excel-zip' title='Un fichier Excel par table Emergence, dans une archive .zip'>📦 Exporter toutes les tables (Excel, .zip)</button>" +
    "<div id='msg-export-excel' class='msg-export-excel'></div></div>" +
    "<div class='bloc-export-excel'><button type='button' id='btn-export-md-base' title='Toute la base (demandes, RIDA, messages, acteurs) dans un fichier Markdown prêt pour un LLM externe'>📄 Exporter toute la base (Markdown, pour LLM)</button>" +
    "<div id='msg-export-md' class='msg-export-excel'></div></div>";

  brancherBoutonsTailleTexte(popup);
  const btnOrdre = popup.querySelector("#btn-reinit-ordre-colonnes");
  if (btnOrdre) btnOrdre.addEventListener("click", (e) => { e.stopPropagation(); reinitialiserOrdreColonnes(); });
  const btnMd = popup.querySelector("#btn-export-md-base");
  if (btnMd) btnMd.addEventListener("click", async (e) => { e.stopPropagation(); btnMd.disabled = true; try { await telechargerBaseMarkdown("msg-export-md"); } finally { btnMd.disabled = false; } });
  const btnExcel = popup.querySelector("#btn-export-excel-zip");
  if (btnExcel) btnExcel.addEventListener("click", (e) => { e.stopPropagation(); exporterExcelZip(); });
  // v0.282 : ▲/▼ = déplacer la colonne d'un cran (équivalent du glisser-déposer des en-têtes).
  popup.querySelectorAll(".btn-ordre-colonne").forEach(b => b.addEventListener("click", (e) => {
    e.preventDefault(); e.stopPropagation();
    const col = b.getAttribute("data-col"), dir = Number(b.getAttribute("data-dir")), i = ORDRE_COLONNES.indexOf(col), j = i + dir;
    if (i < 0 || j < 0 || j >= ORDRE_COLONNES.length) return;
    deplacerColonneListe(col, ORDRE_COLONNES[j], dir < 0);
  }));
  popup.querySelectorAll(".case-config-colonne").forEach(cb => {
    cb.addEventListener("change", () => {
      if (cb.checked) colonnesVisibles.add(cb.value);
      else colonnesVisibles.delete(cb.value);
      sauvegarderColonnesMasqueesDansStockage();
      appliquerVisibiliteColonnes();
      appliquerLargeursColonnes();
    });
  });
}

// Applique l'affichage/masquage des colonnes (en-têtes + cellules) selon colonnesVisibles.
function appliquerVisibiliteColonnes() {
  try { vuesVerifierSelection(); } catch (e) { /* non bloquant */ }
  const table = document.getElementById("table-liste");
  if (!table) return;
  table.querySelectorAll("thead th[data-col]").forEach(th => {
    const nomCol = th.getAttribute("data-col");
    th.style.display = colonnesVisibles.has(nomCol) ? "" : "none";
  });
  table.querySelectorAll("tbody tr[data-id]").forEach(tr => {
    const tds = tr.querySelectorAll("td");
    tds.forEach((td, index) => {
      const nomCol = td.getAttribute("data-col") || ORDRE_COLONNES[index];
      td.style.display = colonnesVisibles.has(nomCol) ? "" : "none";
    });
  });
}

const btnConfigColonnes = document.getElementById("btn-config-colonnes");
if (btnConfigColonnes) {
  btnConfigColonnes.addEventListener("click", (e) => {
    e.stopPropagation();
    const popup = document.getElementById("popup-config-colonnes");
    popup.style.display = popup.style.display === "none" ? "block" : "none";
  });
  document.addEventListener("click", (e) => {
    const conteneur = btnConfigColonnes.closest(".filtre-multi-conteneur");
    if (conteneur && !conteneur.contains(e.target)) {
      document.getElementById("popup-config-colonnes").style.display = "none";
    }
  });
}

// --- Filtres par colonne (icône 🔎 dans chaque en-tête de la liste des demandes) ---
// Même mécanisme que pour la vue Actions : une seule popup à la fois, positionnée en
// position: fixed sous l'icône cliquée.
function fermerPopupFiltreListeColonne() {
  const ancienne = document.querySelector(".popup-filtre-liste-colonne");
  if (ancienne) ancienne.remove();
}

function filtreListeColonneEstActif(champ) {
  if (champ === "statut") return filtreStatutSelection.size > 0;
  if (champ === "priorite") return filtrePrioriteSelection.size > 0;
  if (champ === "typologie") return filtreTypologieSelection.size > 0;
  if (champ === "tag") return filtreTagSelection.size > 0;
  if (champ === "os") return filtreOsSelection.size > 0;
  if (champ === "etat") return filtreEtatSelection.size > 0;
  if (champ === "cloturee") return filtreArchivees !== "incluses";
  if (champ === "organisation") return filtreOrganisationSelection.size > 0;
  if (champ === "sponsor") return !!filtreSponsorTexte;
  if (champ === "porteur") return !!filtrePorteurTexte;
  if (champ === "partie-prenante") return !!filtrePartiePrenanteTexte;
  if (champ === "titre") return !!filtreTitreTexte;
  if (champ === "ref-brm") return filtreRefBrmRenseigne;
  if (champ === "derniere-modif") return filtreModifDu !== null || filtreModifAu !== null;
  return false;
}

function mettreAJourIconesFiltreListe() {
  if (typeof majBoutonMesDemandes === "function") majBoutonMesDemandes();
  document.querySelectorAll("#table-liste thead .icone-filtre-action").forEach(icone => {
    const th = icone.closest("th");
    const champ = th.getAttribute("data-filtre-champ");
    icone.classList.toggle("filtre-actif", filtreListeColonneEstActif(champ));
  });
}

function effacerFiltreListeColonne(champ) {
  if (champ === "statut") filtreStatutSelection.clear();
  else if (champ === "priorite") filtrePrioriteSelection.clear();
  else if (champ === "typologie") { filtreTypologieSelection.clear(); }
  else if (champ === "tag") filtreTagSelection.clear();
  else if (champ === "os") filtreOsSelection.clear();
  else if (champ === "etat") filtreEtatSelection.clear();
  else if (champ === "cloturee") filtreArchivees = "incluses";
  else if (champ === "organisation") filtreOrganisationSelection.clear();
  else if (champ === "sponsor") filtreSponsorTexte = "";
  else if (champ === "porteur") filtrePorteurTexte = "";
  else if (champ === "partie-prenante") filtrePartiePrenanteTexte = "";
  else if (champ === "titre") filtreTitreTexte = "";
  else if (champ === "ref-brm") filtreRefBrmRenseigne = false;
  else if (champ === "derniere-modif") { filtreModifDu = null; filtreModifAu = null; }
}

// « YYYY-MM-DD » (champ date) -> ms au minuit LOCAL de ce jour ; null si vide / invalide.
function minuitLocalDepuisInput(valeur) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(valeur || ""));
  return m ? new Date(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10)).getTime() : null;
}
function inputDepuisMs(ms) {
  if (ms === null) return "";
  const d = new Date(ms);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

// Petite croix en tête de popup (visible seulement quand le filtre est actif) : supprime le
// filtre de la colonne ; elle se masque d'elle-même une fois le filtre retiré.
function ajouterCroixSuppressionFiltre(popup, estActif, effacer, rafraichir) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "btn-supprimer-filtre";
  btn.title = "Supprimer le filtre";
  btn.innerHTML = "✕ <span>Supprimer le filtre</span>";
  btn.style.display = estActif() ? "" : "none";
  btn.addEventListener("click", () => {
    popup.querySelectorAll("input[type='checkbox']").forEach(cb => { cb.checked = false; });
    popup.querySelectorAll("input[type='text'], input[type='date']").forEach(inp => { inp.value = ""; });
    popup.querySelectorAll("select").forEach(sel => { sel.value = "tout"; });
    effacer(); // après le nettoyage générique (le type RIDA recoche I/D/A)
    rafraichir();
    btn.style.display = "none";
  });
  popup.insertBefore(btn, popup.firstChild);
  return btn;
}

// Valeurs proposées sous le champ de saisie des filtres Sponsor / Porteur / Parties prenantes.
function valeursPossiblesFiltreListe(champ) {
  const noms = new Set();
  lignesEmergence.forEach(l => {
    if (champ === "porteur") { const v = String(l.Porteurs || "").trim(); if (v) noms.add(v); }
    else if (champ === "sponsor") { const v = nomActeur(l.Sponsor); if (v) noms.add(v); }
    else nettoyerIdsActeurs(refListVersIds(l.Parties_prenantes_concernees).map(Number)).forEach(id => { const v = nomActeurParId(id); if (v) noms.add(v); });
  });
  return [...noms].sort((a, b) => a.localeCompare(b));
}

function construireContenuPopupFiltreListeColonne(champ) {
  if (champ === "titre") {
    return "<input type='text' class='champ-filtre-liste-texte' data-champ=\"titre\" value=\"" +
      escapeHtml(filtreTitreTexte) + "\" placeholder='Filtrer par titre...'>";
  }
  if (champ === "derniere-modif") {
    return "<div class='filtre-modif-presets'>" +
      "<button type='button' class='btn-preset-modif' data-jours='1'>Aujourd'hui</button>" +
      "<button type='button' class='btn-preset-modif' data-jours='7'>7 derniers jours</button>" +
      "<button type='button' class='btn-preset-modif' data-jours='30'>30 derniers jours</button></div>" +
      "<label>Du <input type='date' class='champ-filtre-modif-date' data-bord='du' value=\"" + inputDepuisMs(filtreModifDu) + "\"></label>" +
      "<label>Au <input type='date' class='champ-filtre-modif-date' data-bord='au' value=\"" + inputDepuisMs(filtreModifAu) + "\"></label>";
  }
  if (champ === "ref-brm") {
    return "<label><input type='checkbox' class='case-filtre-liste-refbrm'" + (filtreRefBrmRenseigne ? " checked" : "") +
      ">Masquer les demandes sans Ref BRM</label>";
  }
  if (champ === "sponsor" || champ === "porteur" || champ === "partie-prenante") {
    const valeur = champ === "sponsor" ? filtreSponsorTexte : champ === "porteur" ? filtrePorteurTexte : filtrePartiePrenanteTexte;
    const invite = champ === "sponsor" ? "Filtrer par sponsor..." : champ === "porteur" ? "Filtrer par porteur..." : "Filtrer par partie prenante...";
    return "<input type='text' class='champ-filtre-liste-texte' data-champ=\"" + champ + "\" autocomplete='off' value=\"" +
      escapeHtml(valeur) + "\" placeholder='" + invite + "'>" +
      "<div class='liste-valeurs-filtre' data-champ=\"" + champ + "\"></div>";
  }
  if (champ === "statut") {
    return Object.keys(COULEURS_STATUT).map(s =>
      "<label title=\"" + escapeHtml(descriptionStatut(s)) + "\"><input type='checkbox' class='case-filtre-liste-statut' value=\"" + escapeHtml(s) + "\"" +
      (filtreStatutSelection.has(s) ? " checked" : "") + ">" + escapeHtml(s) + "</label>"
    ).join("");
  }
  if (champ === "cloturee") {
    return [["seules", "🗄 Clôturées uniquement"], ["masquees", "Non clôturées uniquement"]].map(([v, lib]) =>
      "<label><input type='checkbox' class='case-filtre-liste-cloturee' value='" + v + "'" + (filtreArchivees === v ? " checked" : "") + ">" + lib + "</label>").join("");
  }
  if (champ === "etat") {
    return etatsDefinis().map(d => [d.id, d.icone + " " + d.libelle]).concat([["", "Sans état"]]).map(([v, lib]) =>
      "<label><input type='checkbox' class='case-filtre-liste-etat' value=\"" + escapeHtml(v) + "\"" + (filtreEtatSelection.has(v) ? " checked" : "") + ">" + escapeHtml(lib) + "</label>"
    ).join("");
  }
  if (champ === "priorite") {
    const options = choixPriorite().concat([""]);
    return options.map(v =>
      "<label><input type='checkbox' class='case-filtre-liste-priorite' value=\"" + escapeHtml(v) + "\"" +
      (filtrePrioriteSelection.has(v) ? " checked" : "") + ">" + (v ? escapeHtml(v) : "Sans priorité") + "</label>"
    ).join("");
  }
  if (champ === "typologie") {
    const valeurs = [...new Set(lignesEmergence.flatMap(l => typologiesDeLigne(l)))].sort((a, b) => a.localeCompare(b));
    if (valeurs.length === 0) return "<span style='font-size:12px;color:#888;'>Aucune typologie</span>";
    return valeurs.map(v =>
      "<label><input type='checkbox' class='case-filtre-liste-typologie' value=\"" + escapeHtml(v) + "\"" +
      (filtreTypologieSelection.has(v) ? " checked" : "") + ">" + escapeHtml(v) + "</label>"
    ).join("");
  }
  if (champ === "tag") {
    const valeurs = [...new Set([...listeTagsDefinis(), ...lignesEmergence.flatMap(l => tagsDeLigne(l))])].sort((a, b) => a.localeCompare(b));
    if (valeurs.length === 0) return "<span style='font-size:12px;color:#888;'>Aucun tag</span>";
    return valeurs.map(v =>
      "<label><input type='checkbox' class='case-filtre-liste-tag' value=\"" + escapeHtml(v) + "\"" +
      (filtreTagSelection.has(v) ? " checked" : "") + ">" + escapeHtml(v) + "</label>"
    ).join("");
  }
  if (champ === "os") {
    const valeurs = valeursConnuesListe(LISTES_CONFIGURABLES.os).sort((a, b) => a.localeCompare(b, "fr"));
    if (valeurs.length === 0) return "<span style='font-size:12px;color:#888;'>Aucune offre ni service</span>";
    return valeurs.map(v =>
      "<label><input type='checkbox' class='case-filtre-liste-os' value=\"" + escapeHtml(v) + "\"" +
      (filtreOsSelection.has(v) ? " checked" : "") + ">" + escapeHtml(v) + "</label>"
    ).join("");
  }
  if (champ === "organisation") {
    const valeurs = [...new Set(lignesEmergence.map(l => l.Organisation).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    if (valeurs.length === 0) return "<span style='font-size:12px;color:#888;'>Aucune organisation</span>";
    return valeurs.map(v =>
      "<label><input type='checkbox' class='case-filtre-liste-organisation' value=\"" + escapeHtml(v) + "\"" +
      (filtreOrganisationSelection.has(v) ? " checked" : "") + ">" + escapeHtml(v) + "</label>"
    ).join("");
  }
  return "";
}

function ouvrirPopupFiltreListeColonne(th, icone) {
  const champ = th.getAttribute("data-filtre-champ");
  if (!champ) return;
  const dejaOuvertePourCetteIcone = icone.classList.contains("filtre-popup-ouverte");
  fermerPopupFiltreListeColonne();
  document.querySelectorAll("#table-liste .icone-filtre-action").forEach(i => i.classList.remove("filtre-popup-ouverte"));
  if (dejaOuvertePourCetteIcone) return; // un second clic sur la même icône referme juste la popup

  const popup = document.createElement("div");
  popup.className = "popup-filtre-action-colonne popup-filtre-liste-colonne";
  popup.innerHTML = construireContenuPopupFiltreListeColonne(champ);
  document.body.appendChild(popup);
  icone.classList.add("filtre-popup-ouverte");

  const rectIcone = icone.getBoundingClientRect();
  popup.style.top = (rectIcone.bottom + 4) + "px";
  let gauche = rectIcone.left;
  const largeurMax = popup.offsetWidth || 180;
  if (gauche + largeurMax > window.innerWidth - 8) gauche = Math.max(8, window.innerWidth - 8 - largeurMax);
  popup.style.left = gauche + "px";

  popup.addEventListener("click", (e) => e.stopPropagation());
  popup.addEventListener("pointerdown", (e) => e.stopPropagation());

  const croixListe = ajouterCroixSuppressionFiltre(popup,
    () => filtreListeColonneEstActif(champ),
    () => effacerFiltreListeColonne(champ),
    () => { afficherListe(); mettreAJourIconesFiltreListe(); });
  popup.addEventListener("input", () => { croixListe.style.display = filtreListeColonneEstActif(champ) ? "" : "none"; });
  popup.addEventListener("change", () => { croixListe.style.display = filtreListeColonneEstActif(champ) ? "" : "none"; });

  const champTexte = popup.querySelector(".champ-filtre-liste-texte");
  const zoneValeurs = popup.querySelector(".liste-valeurs-filtre");
  if (champTexte && zoneValeurs) {
    // Liste des valeurs possibles, affichée dès l'ouverture et réduite au fil de la saisie ; un clic applique la valeur.
    const toutes = valeursPossiblesFiltreListe(champ);
    const rendre = () => {
      const q = normaliserTexteRecherche(champTexte.value);
      const items = toutes.filter(v => !q || normaliserTexteRecherche(v).indexOf(q) !== -1);
      zoneValeurs.innerHTML = items.length
        ? items.map(v => "<div class='valeur-filtre-liste" + (normaliserTexteRecherche(v) === q ? " valeur-courante" : "") + "' data-v=\"" + escapeHtml(v) + "\">" + escapeHtml(v) + "</div>").join("")
        : "<div class='valeur-filtre-vide'>Aucune valeur</div>";
    };
    rendre();
    champTexte.addEventListener("input", rendre);
    zoneValeurs.addEventListener("click", (e) => {
      const el = e.target.closest(".valeur-filtre-liste");
      if (!el) return;
      champTexte.value = el.getAttribute("data-v");
      champTexte.dispatchEvent(new Event("input", { bubbles: true }));
      // choix unique : la boîte disparaît dès qu'une valeur est sélectionnée
      fermerPopupFiltreListeColonne();
      document.querySelectorAll("#table-liste .icone-filtre-action").forEach(i => i.classList.remove("filtre-popup-ouverte"));
    });
  }
  if (champTexte) {
    champTexte.addEventListener("input", (e) => {
      const c = e.target.getAttribute("data-champ");
      if (c === "titre") filtreTitreTexte = e.target.value;
      else if (c === "sponsor") filtreSponsorTexte = e.target.value;
      else if (c === "porteur") filtrePorteurTexte = e.target.value;
      else if (c === "partie-prenante") filtrePartiePrenanteTexte = e.target.value;
      afficherListe();
      mettreAJourIconesFiltreListe();
    });
    champTexte.focus();
  }
  const majFiltreModif = () => {
    filtreModifDu = minuitLocalDepuisInput((popup.querySelector("[data-bord='du']") || {}).value);
    filtreModifAu = minuitLocalDepuisInput((popup.querySelector("[data-bord='au']") || {}).value);
    afficherListe();
    mettreAJourIconesFiltreListe();
  };
  popup.querySelectorAll(".champ-filtre-modif-date").forEach(inp => inp.addEventListener("change", majFiltreModif));
  popup.querySelectorAll(".btn-preset-modif").forEach(btn => btn.addEventListener("click", () => {
    const n = parseInt(btn.getAttribute("data-jours"), 10);
    const auj = new Date(); auj.setHours(0, 0, 0, 0);
    const du = new Date(auj.getFullYear(), auj.getMonth(), auj.getDate() - (n - 1)).getTime();
    popup.querySelector("[data-bord='du']").value = inputDepuisMs(du);
    popup.querySelector("[data-bord='au']").value = "";
    majFiltreModif();
    croixListe.style.display = "";
  }));
  popup.querySelectorAll(".case-filtre-liste-refbrm").forEach(cb => {
    cb.addEventListener("change", () => {
      filtreRefBrmRenseigne = cb.checked;
      afficherListe();
      mettreAJourIconesFiltreListe();
    });
  });
  popup.querySelectorAll(".case-filtre-liste-statut").forEach(cb => {
    cb.addEventListener("change", () => {
      if (cb.checked) filtreStatutSelection.add(cb.value);
      else filtreStatutSelection.delete(cb.value);
      afficherListe();
      mettreAJourIconesFiltreListe();
    });
  });
  popup.querySelectorAll(".case-filtre-liste-priorite").forEach(cb => {
    cb.addEventListener("change", () => {
      if (cb.checked) filtrePrioriteSelection.add(cb.value);
      else filtrePrioriteSelection.delete(cb.value);
      afficherListe();
      mettreAJourIconesFiltreListe();
    });
  });
  popup.querySelectorAll(".case-filtre-liste-typologie").forEach(cb => {
    cb.addEventListener("change", () => {
      if (cb.checked) filtreTypologieSelection.add(cb.value);
      else filtreTypologieSelection.delete(cb.value);
      afficherListe();
      mettreAJourIconesFiltreListe();
    });
  });
  popup.querySelectorAll(".case-filtre-liste-cloturee").forEach(cb => {
    cb.addEventListener("change", () => {
      filtreArchivees = cb.checked ? cb.value : "incluses";
      popup.querySelectorAll(".case-filtre-liste-cloturee").forEach(o => { if (o !== cb) o.checked = false; }); // choix exclusifs
      afficherListe();
      mettreAJourIconesFiltreListe();
    });
  });
  popup.querySelectorAll(".case-filtre-liste-etat").forEach(cb => {
    cb.addEventListener("change", () => {
      if (cb.checked) filtreEtatSelection.add(cb.value);
      else filtreEtatSelection.delete(cb.value);
      afficherListe();
      mettreAJourIconesFiltreListe();
    });
  });
  popup.querySelectorAll(".case-filtre-liste-os").forEach(cb => {
    cb.addEventListener("change", () => {
      if (cb.checked) filtreOsSelection.add(cb.value);
      else filtreOsSelection.delete(cb.value);
      afficherListe();
      mettreAJourIconesFiltreListe();
    });
  });
  popup.querySelectorAll(".case-filtre-liste-tag").forEach(cb => {
    cb.addEventListener("change", () => {
      if (cb.checked) filtreTagSelection.add(cb.value);
      else filtreTagSelection.delete(cb.value);
      afficherListe();
      mettreAJourIconesFiltreListe();
    });
  });
  popup.querySelectorAll(".case-filtre-liste-organisation").forEach(cb => {
    cb.addEventListener("change", () => {
      if (cb.checked) filtreOrganisationSelection.add(cb.value);
      else filtreOrganisationSelection.delete(cb.value);
      afficherListe();
      mettreAJourIconesFiltreListe();
    });
  });
}

document.querySelectorAll("#table-liste thead .icone-filtre-action").forEach(icone => {
  icone.addEventListener("click", (e) => {
    e.stopPropagation();
    ouvrirPopupFiltreListeColonne(icone.closest("th"), icone);
  });
});
document.addEventListener("click", (e) => {
  if (!e.target.closest(".popup-filtre-liste-colonne") && !e.target.closest("#table-liste .icone-filtre-action")) {
    fermerPopupFiltreListeColonne();
    document.querySelectorAll("#table-liste .icone-filtre-action").forEach(i => i.classList.remove("filtre-popup-ouverte"));
  }
});

// Icône "✕" : masquer directement une colonne de la liste des demandes depuis son en-tête,
// sans passer par la popup de configuration (⚙) — équivalent à décocher sa case là-bas, et
// la case correspondante y est tenue à jour si elle est ouverte.
document.querySelectorAll("#table-liste thead .icone-masquer-colonne").forEach(icone => {
  icone.addEventListener("click", (e) => {
    e.stopPropagation();
    const th = icone.closest("th");
    const col = th.getAttribute("data-col");
    colonnesVisibles.delete(col);
    sauvegarderColonnesMasqueesDansStockage();
    appliquerVisibiliteColonnes();
    appliquerLargeursColonnes();
    const popupGear = document.getElementById("popup-config-colonnes");
    if (popupGear) {
      const caseCorrespondante = popupGear.querySelector(".case-config-colonne[value=\"" + col + "\"]");
      if (caseCorrespondante) caseCorrespondante.checked = false;
    }
  });
});


// v0.283 : Ctrl / ⌘ / Alt + clic sur une cellule de la liste = filtrer sur la valeur cliquée (même action une 2e fois = lève ce filtre).
// Capture sur le corps du tableau : passe avant l'édition en place et la sélection de ligne.
(function initFiltreParClicCellule() {
  const corps = document.getElementById("corps-tableau");
  if (!corps) return;
  const memeEnsemble = (set, vals) => set.size === vals.length && vals.every(v => set.has(v));
  const bascule = (set, vals) => { const deja = memeEnsemble(set, vals); set.clear(); if (!deja) vals.forEach(v => set.add(v)); };
  const basculeTexte = (courant, v) => (String(courant) === String(v) ? "" : String(v));
  corps.addEventListener("click", (e) => {
    if (!(e.ctrlKey || e.metaKey || e.altKey)) return;
    const td = e.target.closest("td[data-col]"), tr = td && td.closest("tr[data-id]");
    if (!td || !tr) return;
    const l = lignesEmergence.find(x => x.id === parseInt(tr.getAttribute("data-id"), 10));
    if (!l) return;
    const col = td.getAttribute("data-col");
    let fait = true;
    if (col === "Priorite") bascule(filtrePrioriteSelection, [l.Priorite || ""]);
    else if (col === "Statut") bascule(filtreStatutSelection, [l.Statut || ""]);
    else if (col === "Cloturee") filtreArchivees = (filtreArchivees !== "incluses") ? "incluses" : (estArchivee(l) ? "seules" : "masquees");
    else if (col === "Etat") {
      const ic = e.target.closest("[data-etat-id]"), ids = ic ? [ic.getAttribute("data-etat-id")] : (etatsDeLigne(l).map(x => x.id).slice(0, 1).concat([]));
      bascule(filtreEtatSelection, ids.length ? ids : [""]);
    }
    else if (col === "Organisation") bascule(filtreOrganisationSelection, [l.Organisation || ""]);
    else if (col === "Sponsor") filtreSponsorTexte = basculeTexte(filtreSponsorTexte, nomActeur(l.Sponsor));
    else if (col === "Porteurs") filtrePorteurTexte = basculeTexte(filtrePorteurTexte, l.Porteurs || "");
    else if (col === "Titre") filtreTitreTexte = basculeTexte(filtreTitreTexte, l.Titre || "");
    else if (col === "Typologie_de_la_demande") bascule(filtreTypologieSelection, typologiesDeLigne(l));
    else if (col === "Tag") bascule(filtreTagSelection, tagsDeLigne(l));
    else if (col === "Offres_Services") bascule(filtreOsSelection, osDeLigne(l));
    else if (col === "Parties_prenantes_concernees") filtrePartiePrenanteTexte = basculeTexte(filtrePartiePrenanteTexte, nomActeur(l.Parties_prenantes_concernees));
    else if (col === "Ref_BRM") filtreRefBrmRenseigne = !filtreRefBrmRenseigne;
    else fait = false;
    if (!fait) return;
    e.stopPropagation(); e.preventDefault();
    fermerPopupFiltreListeColonne();
    afficherListe();
    mettreAJourIconesFiltreListe();
  }, true);
})();
// v0.277 : clic sur « +N masqués par les filtres » = on lève tous les filtres sauf la recherche.
function leverFiltresListeSaufRecherche() {
  filtreStatutSelection = new Set(); filtrePrioriteSelection = new Set(); filtreTypologieSelection = new Set();
  filtreArchivees = "incluses";
  filtreTagSelection = new Set(); filtreOsSelection = new Set(); filtreEtatSelection = new Set(); filtreOrganisationSelection = new Set();
  filtreSponsorTexte = ""; filtrePorteurTexte = ""; filtrePartiePrenanteTexte = ""; filtreTitreTexte = "";
  filtreRefBrmRenseigne = false; filtreModifDu = null; filtreModifAu = null;
  fermerPopupFiltreListeColonne();
  afficherListe();
  mettreAJourIconesFiltreListe();
}
{ const b = document.getElementById("compteur-masques-recherche-globale"); if (b) { b.style.cursor = "pointer"; b.addEventListener("click", leverFiltresListeSaufRecherche); } }
// v0.280 : « Mes demandes » = filtre Porteur positionné sur l'utilisateur connecté (rebasculer pour l'enlever).
function nomUtilisateurPourFiltre() { return porteurParDefautRida || nomActeurParEmail(emailUtilisateurConnecte) || ""; }
function majBoutonMesDemandes() {
  const b = document.getElementById("btn-mes-demandes"); if (!b) return;
  const nom = nomUtilisateurPourFiltre();
  b.classList.toggle("actif", !!nom && filtrePorteurTexte === nom);
}
{ const b = document.getElementById("btn-mes-demandes"); if (b) b.addEventListener("click", () => {
  const nom = nomUtilisateurPourFiltre();
  if (!nom) { b.title = "Utilisateur non identifié : son nom n'a pas été trouvé dans Emergence_Acteurs (via son e-mail)."; b.textContent = "👤 Mes demandes ?"; return; }
  filtrePorteurTexte = (filtrePorteurTexte === nom) ? "" : nom;
  fermerPopupFiltreListeColonne(); afficherListe(); mettreAJourIconesFiltreListe(); majBoutonMesDemandes();
}); }
document.getElementById("btn-reset-filtres").addEventListener("click", () => {
  filtreStatutSelection = new Set(STATUTS_ACTIFS_PAR_DEFAUT);
  filtrePrioriteSelection = new Set();
  filtreTypologieSelection = new Set();
  filtreArchivees = "masquees";
  filtreTagSelection = new Set();
  filtreOsSelection = new Set();
  filtreEtatSelection = new Set();
  filtreOrganisationSelection = new Set();
  filtreSponsorTexte = "";
  filtrePorteurTexte = "";
  filtrePartiePrenanteTexte = "";
  filtreTitreTexte = "";
  filtreRefBrmRenseigne = false;
  filtreModifDu = null;
  filtreModifAu = null;
  rechercheGlobaleTexte = "";
  const champRechercheGlobale = document.getElementById("champ-recherche-globale");
  if (champRechercheGlobale) champRechercheGlobale.value = "";
  fermerPopupFiltreListeColonne();
  afficherListe();
  mettreAJourIconesFiltreListe();
});

// ===================== Vues enregistrées de la liste des demandes (v1.20) =====================
// Une vue = filtres + colonnes (ordre et colonnes masquées). Enregistrées PAR UTILISATEUR (clé = e-mail) dans Emergence_Parametres
// (donc retrouvées d'un poste à l'autre) ; repli sur le stockage du navigateur si la table des paramètres est indisponible.
const VUES_PREFIXE = "vues_demandes:";
function vuesCle() { return VUES_PREFIXE + (String(emailUtilisateurConnecte || "").trim().toLowerCase() || "anonyme"); }
function vuesLire() {
  const l = parametresDisponibles ? lireParametreJson(vuesCle(), null) : null;
  if (Array.isArray(l)) return l;
  try { const b = JSON.parse(window.localStorage.getItem("emergence_" + vuesCle()) || "[]"); return Array.isArray(b) ? b : []; } catch (e) { return []; }
}
async function vuesEcrire(liste) {
  if (parametresDisponibles) {
    try { await ecrireParametreJson(vuesCle(), liste, "Vues enregistrées de la liste des demandes (" + (emailUtilisateurConnecte || "anonyme") + ")"); return; }
    catch (e) { console.error("Vues : écriture dans les paramètres impossible, repli navigateur :", e); }
  }
  try { window.localStorage.setItem("emergence_" + vuesCle(), JSON.stringify(liste)); } catch (e) { /* non mémorisé */ }
}
function vuesCapturer() {
  const S = (x) => Array.from(x);
  return {
    f: { statut: S(filtreStatutSelection), priorite: S(filtrePrioriteSelection), typologie: S(filtreTypologieSelection), etat: S(filtreEtatSelection), os: S(filtreOsSelection), tag: S(filtreTagSelection),
      organisation: S(filtreOrganisationSelection), sponsor: filtreSponsorTexte, porteur: filtrePorteurTexte, pp: filtrePartiePrenanteTexte, titre: filtreTitreTexte, refBrm: filtreRefBrmRenseigne,
      modifDu: filtreModifDu, modifAu: filtreModifAu, archivees: filtreArchivees, recherche: rechercheGlobaleTexte },
    c: { ordre: ORDRE_COLONNES.slice(), masquees: ORDRE_COLONNES.filter(c => !colonnesVisibles.has(c)) }
  };
}
function vuesAppliquer(v) {
  if (!v || !v.f || !v.c) return;
  const f = v.f, A = (x) => new Set(Array.isArray(x) ? x : []);
  filtreStatutSelection = A(f.statut); filtrePrioriteSelection = A(f.priorite); filtreTypologieSelection = A(f.typologie); filtreEtatSelection = A(f.etat);
  filtreOsSelection = A(f.os); filtreTagSelection = A(f.tag); filtreOrganisationSelection = A(f.organisation);
  filtreSponsorTexte = f.sponsor || ""; filtrePorteurTexte = f.porteur || ""; filtrePartiePrenanteTexte = f.pp || ""; filtreTitreTexte = f.titre || "";
  filtreRefBrmRenseigne = !!f.refBrm; filtreModifDu = f.modifDu == null ? null : f.modifDu; filtreModifAu = f.modifAu == null ? null : f.modifAu;
  filtreArchivees = ["masquees", "incluses", "seules"].includes(f.archivees) ? f.archivees : "masquees";
  // colonnes : ordre enregistré (les colonnes apparues depuis sont ajoutées à la fin) et colonnes masquées
  const ordre = (v.c.ordre || []).filter(c => ORDRE_COLONNES_DEFAUT.includes(c));
  ORDRE_COLONNES_DEFAUT.forEach(c => { if (!ordre.includes(c)) ordre.push(c); });
  ORDRE_COLONNES.splice(0, ORDRE_COLONNES.length, ...ordre);
  const masq = new Set(v.c.masquees || []);
  colonnesVisibles = new Set(ORDRE_COLONNES.filter(c => !masq.has(c)));
  sauvegarderOrdreColonnes(); sauvegarderColonnesMasqueesDansStockage();
  rechercheGlobaleTexte = f.recherche || "";
  const champ = document.getElementById("champ-recherche-globale");
  if (champ) { champ.value = rechercheGlobaleTexte; champ.dispatchEvent(new Event("input")); }
  fermerPopupFiltreListeColonne();
  reordonnerColonnesListe(); appliquerLargeursColonnes(); appliquerVisibiliteColonnes(); construirePopupConfigColonnes();
  afficherListe(); mettreAJourIconesFiltreListe();
}
// Vue active : elle repasse sur « Vues » dès que filtres, colonnes ou ordre des colonnes ne correspondent plus à la vue appliquée.
let vueActive = "", vueSignature = "", vuesEnApplication = false;
function vuesVerifierSelection() {
  if (!vueActive || vuesEnApplication) return;
  if (JSON.stringify(vuesCapturer()) !== vueSignature) { vueActive = ""; vuesRafraichirListe(); }
}
function vuesRafraichirListe() {
  const btn = document.getElementById("btn-vues"), pop = document.getElementById("popup-vues"); if (!btn || !pop) return;
  const liste = vuesLire();
  if (vueActive && !liste.some(v => v.nom === vueActive)) vueActive = "";
  btn.textContent = "📑 " + (vueActive || "Vues" + (liste.length ? " (" + liste.length + ")" : "")) + " ▾";
  btn.classList.toggle("actif", !!vueActive);
  pop.innerHTML = liste.length ? liste.map(v => "<div class='vue-item" + (v.nom === vueActive ? " vue-courante" : "") + "' data-nom=\"" + escapeHtml(v.nom) + "\"><span class='vue-nom'>" + escapeHtml(v.nom) + "</span><button type='button' class='vue-suppr' title='Supprimer cette vue'>🗑</button></div>").join("")
    : "<div class='vue-vide'>Aucune vue enregistrée.<br>Réglez filtres et colonnes puis cliquez sur 💾.</div>";
}
(function initVuesDemandes() {
  const $ = (id) => document.getElementById(id);
  if (!$("btn-vues")) return;
  const zone = $("vue-nom-zone"), champ = $("vue-nom"), pop = $("popup-vues");
  const fermer = () => { pop.style.display = "none"; };
  $("btn-vues").addEventListener("click", (e) => { e.stopPropagation(); vuesRafraichirListe(); pop.style.display = pop.style.display === "none" ? "" : "none"; });
  document.addEventListener("click", (e) => { if (!e.target.closest("#conteneur-vues")) fermer(); });
  pop.addEventListener("click", async (e) => {
    const item = e.target.closest(".vue-item"); if (!item) return;
    const nom = item.getAttribute("data-nom");
    if (e.target.closest(".vue-suppr")) {
      const b = e.target.closest(".vue-suppr");
      if (!b.classList.contains("confirmer")) { b.classList.add("confirmer"); b.textContent = "Supprimer ?"; setTimeout(() => { if (b.isConnected) { b.classList.remove("confirmer"); b.textContent = "🗑"; } }, 3000); return; }
      await vuesEcrire(vuesLire().filter(v => v.nom !== nom)); if (vueActive === nom) vueActive = ""; vuesRafraichirListe(); return;
    }
    const v = vuesLire().find(x => x.nom === nom); if (!v) return;
    fermer(); vuesEnApplication = true;
    try { vuesAppliquer(v); } finally { vuesEnApplication = false; }
    vueActive = nom; vueSignature = JSON.stringify(vuesCapturer()); vuesRafraichirListe();
  });
  $("btn-vue-enregistrer").addEventListener("click", () => { zone.style.display = ""; champ.value = vueActive || ""; champ.focus(); champ.select(); });
  $("vue-nom-annuler").addEventListener("click", () => { zone.style.display = "none"; });
  const valider = async () => {
    const nom = champ.value.trim().slice(0, 40); if (!nom) { champ.focus(); return; }
    const liste = vuesLire().filter(v => v.nom !== nom); liste.push(Object.assign({ nom }, vuesCapturer()));
    liste.sort((a, b) => a.nom.localeCompare(b.nom, "fr"));
    await vuesEcrire(liste); zone.style.display = "none";
    vueActive = nom; vueSignature = JSON.stringify(vuesCapturer()); vuesRafraichirListe();
  };
  $("vue-nom-ok").addEventListener("click", valider);
  champ.addEventListener("keydown", (e) => { if (e.key === "Enter") valider(); else if (e.key === "Escape") zone.style.display = "none"; });
})();

// Champ de recherche globale : déclenché à partir de 3 caractères (légère temporisation pour ne pas
// recalculer à chaque frappe), Échap ou ✕ pour effacer.
(function initRechercheGlobale() {
  const champ = document.getElementById("champ-recherche-globale");
  const btn = document.getElementById("btn-effacer-recherche-globale");
  if (!champ) return;
  let minuteur = null;
  const appliquer = () => {
    const etaitActive = rechercheGlobaleEstActive();
    rechercheGlobaleTexte = champ.value;
    if (etaitActive || rechercheGlobaleEstActive()) afficherListe(); // en dessous du seuil : liste inchangée
    else mettreAJourCompteurRechercheGlobale(0);
  };
  champ.addEventListener("input", () => {
    clearTimeout(minuteur);
    minuteur = setTimeout(appliquer, 150);
  });
  champ.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && champ.value) { champ.value = ""; clearTimeout(minuteur); appliquer(); e.stopPropagation(); }
  });
  if (btn) btn.addEventListener("click", () => { champ.value = ""; clearTimeout(minuteur); appliquer(); champ.focus(); });
})();

// --- Liste ---
// Dernière modification d'une demande = la plus récente date de modification parmi ses lignes
// RIDA (une ligne RIDA jamais horodatée compte pour la date par défaut). Index recalculé
// seulement quand la table RIDA est rechargée.
let indexDerniereModifDemande = { rida: null, map: new Map() };
function epochDerniereModifDemande(ligneId) {
  if (indexDerniereModifDemande.rida !== ridaToutes) {
    const map = new Map();
    ridaToutes.forEach(r => {
      const id = idDepuisRef(r.ID2);
      const t = (typeof r[COLONNE_DATE_MODIF_RIDA] === "number" && r[COLONNE_DATE_MODIF_RIDA]) || DATE_MODIF_RIDA_PAR_DEFAUT;
      if (!map.has(id) || t > map.get(id)) map.set(id, t);
    });
    indexDerniereModifDemande = { rida: ridaToutes, map };
  }
  const tRida = indexDerniereModifDemande.map.has(ligneId) ? indexDerniereModifDemande.map.get(ligneId) : null;
  // Date de modification de la fiche elle-même (colonne de la table Emergence), si renseignée.
  const l = lignesEmergence.find(x => x.id === ligneId);
  const tFiche = l && typeof l[COLONNE_DATE_MODIF_EMERGENCE] === "number" && l[COLONNE_DATE_MODIF_EMERGENCE] ? l[COLONNE_DATE_MODIF_EMERGENCE] : null;
  if (tRida === null) return tFiche;
  return tFiche !== null && tFiche > tRida ? tFiche : tRida;
}

function formaterDerniereModifDemande(ligneId) {
  const t = epochDerniereModifDemande(ligneId);
  if (t === null) return "";
  return t === DATE_MODIF_RIDA_PAR_DEFAUT ? formaterDate(t) : formaterDateHeure(t);
}

function trierLignes(lignes) {
  const copie = [...lignes];
  if (colonneTri === "Activite_rida") activiteRidaCache = activiteRidaParDemande();
  copie.sort((a, b) => {
    let vA = a[colonneTri], vB = b[colonneTri];

    // Sponsor est une référence : on trie sur le nom résolu, pas l'id brut
    if (colonneTri === "Sponsor") {
      vA = nomActeur(vA);
      vB = nomActeur(vB);
    }
    // Parties prenantes : trier sur le texte concaténé des noms
    if (colonneTri === "Parties_prenantes_concernees") {
      vA = nomActeur(vA);
      vB = nomActeur(vB);
    }
    // Priorité : une demande sans priorité passe après P3 (équivaut à "P9") pour le tri
    if (colonneTri === "Priorite") {
      vA = rangPriorite(a.Priorite);
      vB = rangPriorite(b.Priorite);
    }
    if (colonneTri === "Activite_rida") {
      const x = activiteRidaCache.get(a.id) || { sem: 0, mois: 0, avant: 0 }, y = activiteRidaCache.get(b.id) || { sem: 0, mois: 0, avant: 0 };
      vA = x.sem * 1e6 + x.mois * 1e3 + x.avant;
      vB = y.sem * 1e6 + y.mois * 1e3 + y.avant;
    }
    if (colonneTri === "Delai_SD" || colonneTri === "Delai_MAD") {
      const na = delaiListe(a, colonneTri).n, nb = delaiListe(b, colonneTri).n; vA = na === null ? -1 : na; vB = nb === null ? -1 : nb; // sans délai : regroupés en tête (tri croissant)
    }
    if (colonneTri === "Date_1er_atelier") {
      vA = datePremierAtelier(a.id);
      vB = datePremierAtelier(b.id);
    }
    if (colonneTri === "Date_de_derniere_modification") {
      vA = epochDerniereModifDemande(a.id);
      vB = epochDerniereModifDemande(b.id);
    }
    if (colonneTri === COLONNE_TYPOLOGIE) {
      vA = typologiesDeLigne(a).join(", ");
      vB = typologiesDeLigne(b).join(", ");
    }
    if (colonneTri === COLONNE_TAG) {
      vA = tagsDeLigne(a).join(", ");
      vB = tagsDeLigne(b).join(", ");
    }
    if (colonneTri === COLONNE_OS) {
      vA = osDeLigne(a).join(", ");
      vB = osDeLigne(b).join(", ");
    }
    if (colonneTri === "Cloturee") { vA = estArchivee(a) ? 1 : 0; vB = estArchivee(b) ? 1 : 0; }
    if (colonneTri === "Etat") {
      vA = etatsDeLigne(a).map(e => e.libelle).join(", ");
      vB = etatsDeLigne(b).map(e => e.libelle).join(", ");
    }
    if (colonneTri === "Statut") {
      vA = rangStatut(a.Statut);
      vB = rangStatut(b.Statut);
    }
    if (colonneTri === "Ref_Emergence") {
      vA = a.id;
      vB = b.id;
    }
    if (colonneTri === "Ref_BRM") {
      vA = refBrm(a);
      vB = refBrm(b);
    }
    // RIDA : colonne calculée, pas une propriété directe de la ligne
    if (colonneTri === "Action_ouverte") {
      vA = epochRidaAAfficherDansListe(a.id);
      vB = epochRidaAAfficherDansListe(b.id);
    }

    if (vA == null) vA = "";
    if (vB == null) vB = "";
    if (typeof vA === "number" && typeof vB === "number") return sensTri === "asc" ? vA - vB : vB - vA;
    vA = String(vA).toLowerCase(); vB = String(vB).toLowerCase();
    if (vA < vB) return sensTri === "asc" ? -1 : 1;
    if (vA > vB) return sensTri === "asc" ? 1 : -1;
    return 0;
  });
  return copie;
}

// Nom de la dernière colonne actuellement visible : on ne lui impose pas de largeur fixe,
// ce qui lui permet (via table-layout: fixed + #table-liste { width: 100% }) d'absorber
// automatiquement tout l'espace restant — plus d'espace vide à droite du tableau, et plus
// besoin de recalculer/étirer les autres largeurs à la main.
function derniereColonneVisible() {
  const visibles = ORDRE_COLONNES.filter(c => colonnesVisibles.has(c));
  return visibles.length ? visibles[visibles.length - 1] : null;
}

function appliquerLargeursColonnes() {
  const table = document.getElementById("table-liste");
  const colonneElastique = derniereColonneVisible();
  const ths = table.querySelectorAll("thead th");
  ths.forEach((th) => {
    const nomCol = th.getAttribute("data-col");
    if (nomCol === colonneElastique) {
      th.style.width = "";
      th.style.minWidth = "120px";
      th.style.maxWidth = "";
      return;
    }
    const largeur = largeursColonnes[nomCol];
    if (largeur) {
      th.style.width = largeur + "px";
      th.style.minWidth = largeur + "px";
      th.style.maxWidth = largeur + "px";
    }
  });
  const lignesTr = table.querySelectorAll("tbody tr");
  lignesTr.forEach(tr => {
    const tds = tr.querySelectorAll("td");
    tds.forEach((td, index) => {
      const nomCol = td.getAttribute("data-col") || ORDRE_COLONNES[index];
      if (nomCol === colonneElastique) {
        td.style.width = "";
        td.style.minWidth = "120px";
        td.style.maxWidth = "";
        return;
      }
      const largeur = largeursColonnes[nomCol];
      if (largeur) {
        td.style.width = largeur + "px";
        td.style.minWidth = largeur + "px";
        td.style.maxWidth = largeur + "px";
      }
    });
  });
}

// Icône de priorité pour la liste des demandes (colonne "Priorité") : pastille de couleur,
// avec le libellé complet en info-bulle. Valeurs : P1 - HAUTE, P2- MOYENNE, P3- BASSE.
function iconePriorite(priorite) {
  if (!priorite) return "<span style='color:#bbb;'>—</span>";
  return "<span class='icone-priorite' title=\"" + escapeHtml(priorite) + "\"><span class='pastille-prio' style='background:" + couleurPriorite(priorite) + "'></span></span>";
}

// Infobulle (survol) de la liste des demandes : l'objet de la demande, sinon le titre.
function infobulleObjetDemande(ligne) {
  const objet = String(ligne.Objet_de_la_demande || "").trim();
  return objet ? "Objet de la demande :\n" + objet : (ligne.Titre || "");
}

let activiteRidaCache = new Map();
function afficherListe() {
  try { vuesVerifierSelection(); } catch (e) { /* non bloquant */ }
  try { majLegendePriorites(); } catch (e) { /* non bloquant */ }
  setTimeout(() => { try { migrerAnciensStatutsSiAdmin(); } catch (e) { /* non bloquant */ } }, 0);
  clearTimeout(timerEditionListe);
  const corps = document.getElementById("corps-tableau");
  const lignesFiltrees = appliquerFiltres(lignesEmergence);
  activiteRidaCache = activiteRidaParDemande();
  const lignesTriees = trierLignes(lignesFiltrees);
  mettreAJourCompteurRechercheGlobale(lignesTriees.length);

  if (lignesTriees.length === 0) {
    corps.innerHTML = "<tr><td colspan='20' class='chargement'>Aucune ligne trouvée.</td></tr>";
    return;
  }
  let html = "";
  for (const ligne of lignesTriees) {
    const sel = ligne.id === ligneSelectionneeId ? "selectionnee" : "";
    const sponsorNom = nomActeur(ligne.Sponsor);
    const porteurTexte = ligne.Porteurs || ""; // Choix unique : valeur texte directe, pas de résolution
    const partiesPrenantesTexte = nomActeur(ligne.Parties_prenantes_concernees);
    // Colonne "RIDA" : la plus ancienne Action encore ouverte, sinon la ligne RIDA la plus
    // récente (quel que soit son type ou son état), avec une icône I/A/D et un repère "Clos"
    // quand l'élément affiché (faute d'action ouverte) est déjà fait.
    const elementRida = ridaAAfficherDansListe(ligne.id);
    let celluleRida;
    if (elementRida) {
      const estClos = elementRida.RIDA === "A" && !!elementRida.Fait_le; // « Clos » ne concerne que les Actions
      const dateRida = formaterDate(elementRida.Pour_le);
      const descriptionRida = elementRida.Description || "";
      const porteurRida = elementRida.Porteur || "";
      // Couleur de l'icône selon l'urgence (pas selon le type) : grise par défaut, orange si
      // l'échéance tombe dans les 7 prochains jours, rouge si elle est dépassée. Une ligne déjà
      // faite (estClos) reste toujours grise, même règle que classeUrgenceAction pour l'onglet Actions.
      const urgenceRida = classeUrgenceAction(elementRida);
      const classeCouleurBadge = urgenceRida === "action-retard" ? "badge-rida-retard" :
        urgenceRida === "action-proche" ? "badge-rida-proche" : "badge-rida-gris";
      const badgeType = "<span class='badge-rida-type " + classeCouleurBadge +
        "' title=\"" + escapeHtml(LIBELLES_TYPE_RIDA[elementRida.RIDA] || "") + "\">" +
        escapeHtml(elementRida.RIDA || "?") + "</span>";
      celluleRida =
        "<div class='cellule-action-ouverte'>" +
        "<div class='ligne-entete-action-ouverte'>" + badgeType +
        "<span class='date-action-ouverte'>" + escapeHtml(dateRida) +
        (porteurRida ? " (" + escapeHtml(porteurRida) + ")" : "") + "</span>" +
        (estClos ? "<span class='etiquette-rida-clos'>Clos</span>" : "") +
        "</div>" +
        (descriptionRida ? "<div class='description-action-ouverte' title=\"" + escapeHtml(descriptionRida) + "\">" + escapeHtml(descriptionRida) + "</div>" : "") +
        "</div>";
    } else {
      celluleRida = "<span style='color:#bbb;'>—</span>";
    }
    html += "<tr class='" + sel + "' data-id='" + ligne.id + "'>" +
      "<td class='cellule-ppt'>" + boutonsExportHtml(ligne.id, "btn-ppt-ligne") + "</td>" +
      "<td class='cellule-ref-emergence' title=\"" + escapeHtml(refDemande(ligne.id)) + "\">" + escapeHtml(refDemande(ligne.id)) + "</td>" +
      "<td class='cellule-priorite cellule-liste-editable' data-edit='priorite' title='Cliquer sur l\'icône pour modifier la priorité'><span class='texte-cellule-edit'>" + iconePriorite(ligne.Priorite) + "</span></td>" +
      "<td class='cellule-statut-modifiable' title='Cliquer pour changer le statut'>" + badgeStatut(ligne.Statut) + "</td>" +
      "<td class='cellule-cloturee' style='text-align:center;'>" + (estArchivee(ligne) ? "<span class='badge-cloture' title='Demande clôturée" + (ligne[COLONNE_STATUT_CLOTURE] ? " : " + escapeHtml(ligne[COLONNE_STATUT_CLOTURE]) : "") + "'>🗄 Clos</span>" : "<span style='color:#bbb;'>—</span>") + "</td>" +
      celluleEtatHtml(ligne) +
      "<td class='cellule-derniere-modif' title='Dernière modification de la demande (fiche ou lignes RIDA)'>" + (formaterDerniereModifDemande(ligne.id) || "—") + "</td>" +
      "<td class='cellule-activite'>" + activiteRidaHtml(activiteRidaCache.get(ligne.id)) + "</td>" +
      "<td class='cellule-liste-editable' data-edit='date' data-champ='Date_de_soumission' title=\"" + escapeHtml(formaterDate(ligne.Date_de_soumission) || "") + " (cliquer pour modifier)\"><span class='texte-cellule-edit'>" + (formaterDate(ligne.Date_de_soumission) || "—") + "</span></td>" +
      "<td class='cellule-liste-editable' data-edit='date' data-champ='Date_Proposition' title=\"" + escapeHtml(formaterDate(ligne.Date_Proposition) || "") + " (cliquer pour modifier)\"><span class='texte-cellule-edit'>" + (formaterDate(ligne.Date_Proposition) || "—") + "</span></td>" +
      "<td class='cellule-liste-editable' data-edit='date' data-champ='Date_Go_NoGo_SDID' title=\"" + escapeHtml(formaterDate(ligne.Date_Go_NoGo_SDID) || "") + " (cliquer pour modifier)\"><span class='texte-cellule-edit'>" + (formaterDate(ligne.Date_Go_NoGo_SDID) || "—") + "</span></td>" +
      "<td class='cellule-derniere-modif' title='Date du premier atelier (première ligne RIDA de type atelier)'>" + (formaterDate(datePremierAtelier(ligne.id)) || "—") + "</td>" +
      "<td class='cellule-liste-editable' data-edit='date' data-champ='Date_MVP_previsionnelle' title=\"" + escapeHtml(formaterDate(ligne.Date_MVP_previsionnelle) || "") + " (cliquer pour modifier)\"><span class='texte-cellule-edit'>" + (formaterDate(ligne.Date_MVP_previsionnelle) || "—") + "</span></td>" +
      "<td class='cellule-liste-editable' data-edit='date' data-champ='Date_MVP_realisee' title=\"" + escapeHtml(formaterDate(ligne.Date_MVP_realisee) || "") + " (cliquer pour modifier)\"><span class='texte-cellule-edit'>" + (formaterDate(ligne.Date_MVP_realisee) || "—") + "</span></td>" +
      celluleDelaiHtml(ligne, "Delai_SD") + celluleDelaiHtml(ligne, "Delai_MAD") +
      "<td class='cellule-liste-editable' data-edit='organisation' title=\"" + escapeHtml(ligne.Organisation || "") + " (cliquer pour modifier)\"><span class='texte-cellule-edit'>" + escapeHtml(ligne.Organisation || "—") + "</span></td>" +
      "<td class='cellule-liste-editable' data-edit='sponsor' title=\"" + escapeHtml(sponsorNom) + " (cliquer pour modifier)\"><span class='texte-cellule-edit'>" + (escapeHtml(sponsorNom) || "—") + "</span></td>" +
      "<td class='cellule-liste-editable' data-edit='porteur' title=\"" + escapeHtml(porteurTexte) + " (cliquer pour modifier)\"><span class='texte-cellule-edit'>" + (escapeHtml(porteurTexte) || "—") + "</span></td>" +
      "<td class='cellule-titre-objet cellule-liste-editable' data-edit='titre' title=\"" + escapeHtml(infobulleObjetDemande(ligne)) + "\"><span class='texte-cellule-edit'>" + escapeHtml(ligne.Titre || "—") + "</span></td>" +
      "<td class='cellule-ref-brm-editable' title=\"" + escapeHtml(refBrm(ligne)) + (cleRefBrm(ligne) ? " (cliquer pour modifier)" : "") + "\">" + (escapeHtml(refBrm(ligne)) || "—") + "</td>" +
      "<td class='cellule-liste-editable' data-edit='typologie' title=\"" + escapeHtml(typologiesDeLigne(ligne).join(", ")) + " (cliquer pour modifier)\"><span class='texte-cellule-edit'>" + (escapeHtml(typologiesDeLigne(ligne).join(", ")) || "—") + "</span></td>" +
      "<td class='cellule-liste-editable' data-edit='tag' title=\"" + escapeHtml(tagsDeLigne(ligne).join(", ")) + " (cliquer pour modifier)\"><span class='texte-cellule-edit'>" + (escapeHtml(tagsDeLigne(ligne).join(", ")) || "—") + "</span></td>" +
      "<td class='cellule-liste-editable' data-edit='os' title=\"" + escapeHtml(osDeLigne(ligne).join(", ")) + " (cliquer pour modifier)\"><span class='texte-cellule-edit'>" + (escapeHtml(osDeLigne(ligne).join(", ")) || "—") + "</span></td>" +
      "<td class='cellule-liste-editable' data-edit='pp' title=\"" + escapeHtml(partiesPrenantesTexte) + " (cliquer pour modifier)\"><span class='texte-cellule-edit'>" + (escapeHtml(partiesPrenantesTexte) || "—") + "</span></td>" +
      "<td>" + celluleRida + "</td>" +
      "</tr>";
  }
  corps.innerHTML = html;
  // Boutons PPT / PDF / MD : gérés par le gestionnaire global [data-export] (stopPropagation : la ligne n'est pas sélectionnée).
  corps.querySelectorAll("tr[data-id]").forEach(tr => {
    tr.addEventListener("click", () => {
      const id = parseInt(tr.getAttribute("data-id"), 10);
      const maintenant = Date.now();
      const estDoubleClic = id === dernierClicId && (maintenant - dernierClicTemps) < DELAI_DOUBLE_CLIC_MS;
      selectionnerLigne(id, !estDoubleClic); // 1er clic : aperçu ; double-clic : fiche complète (liste masquée)
      if (estDoubleClic) {
        dernierClicId = null;
      } else {
        dernierClicId = id;
        dernierClicTemps = maintenant;
      }
    });
  });
  // Clic sur la Ref BRM : champ de saisie dans la cellule (Entrée / perte de focus = enregistre, Échap = annule).
  corps.querySelectorAll("tr[data-id] td.cellule-ref-brm-editable").forEach(td => {
    td.addEventListener("click", (e) => {
      e.stopPropagation(); // ne change pas la fiche sélectionnée
      if (td.querySelector("input")) return;
      const ligneId = parseInt(td.closest("tr").getAttribute("data-id"), 10);
      const ligne = lignesEmergence.find(l => l.id === ligneId);
      const cle = cleRefBrm(ligne);
      if (!cle) return; // colonne absente de la table Emergence
      const valeurInitiale = refBrm(ligne);
      td.innerHTML = "<input type='text' class='input-ref-brm-liste' value=\"" + escapeHtml(valeurInitiale) + "\" placeholder='Ref BRM'>";
      const input = td.querySelector("input");
      input.focus();
      input.select();
      let termine = false;
      const terminer = async (enregistrer) => {
        if (termine) return;
        termine = true;
        const valeur = input.value.trim();
        if (!enregistrer || valeur === valeurInitiale) { afficherListe(); return; }
        try {
          await appliquerActions([["UpdateRecord", TABLE_PRINCIPALE, ligneId, { [cle]: valeur }]]);
          await rechargerEmergenceEtRafraichir(ligneId === ligneSelectionneeId ? ligneId : null);
        } catch (err) {
          alert("Erreur lors de l'enregistrement de la Ref BRM : " + err.message);
          afficherListe();
        }
      };
      input.addEventListener("click", (ev) => ev.stopPropagation());
      input.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter") terminer(true);
        else if (ev.key === "Escape") terminer(false);
      });
      input.addEventListener("blur", () => terminer(true));
    });
  });
  // Clic sur le statut : liste déroulante pour le modifier directement depuis la liste.
  corps.querySelectorAll("tr[data-id] td.cellule-statut-modifiable").forEach(td => {
    td.addEventListener("click", (e) => {
      e.stopPropagation(); // ne change pas la fiche sélectionnée
      ouvrirPopupStatutListe(td, parseInt(td.closest("tr").getAttribute("data-id"), 10));
    });
  });
  activerEditionCellulesListe(corps);
  mettreAJourFleches();
  reordonnerColonnesListe();
  appliquerLargeursColonnes();
  appliquerVisibiliteColonnes();
}

// Réordonne en-têtes et cellules selon ORDRE_COLONNES (les cellules sont générées dans l'ordre par défaut ;
// on les repère par data-col pour pouvoir les replacer).
function reordonnerColonnesListe() {
  try { vuesVerifierSelection(); } catch (e) { /* non bloquant */ }
  const table = document.getElementById("table-liste");
  if (!table) return;
  const rangEntete = table.querySelector("thead tr");
  if (rangEntete) {
    const parCol = {};
    [...rangEntete.children].forEach(th => { const c = th.getAttribute("data-col"); if (c) parCol[c] = th; });
    ORDRE_COLONNES.forEach(c => { if (parCol[c]) rangEntete.appendChild(parCol[c]); });
  }
  table.querySelectorAll("tbody tr[data-id]").forEach(tr => {
    const tds = [...tr.children];
    if (tds.length !== ORDRE_COLONNES_DEFAUT.length) return;
    tds.forEach((td, i) => { if (!td.hasAttribute("data-col")) td.setAttribute("data-col", ORDRE_COLONNES_DEFAUT[i]); });
    const parCol = {};
    tds.forEach(td => { parCol[td.getAttribute("data-col")] = td; });
    ORDRE_COLONNES.forEach(c => { if (parCol[c]) tr.appendChild(parCol[c]); });
  });
}

// Glisser-déposer des en-têtes pour changer l'ordre des colonnes.
(function initDeplacementColonnes() {
  const ths = document.querySelectorAll("#table-liste thead th[data-col]");
  let colDeplacee = null;
  const nettoyer = () => ths.forEach(t => t.classList.remove("th-deplace", "th-cible-gauche", "th-cible-droite"));
  ths.forEach(th => {
    th.setAttribute("draggable", "true");
    th.addEventListener("dragstart", (e) => {
      if (th.dataset.enTrainDeRedimensionner === "1" || (e.target && e.target.classList && e.target.classList.contains("poignee"))) { e.preventDefault(); return; }
      colDeplacee = th.getAttribute("data-col");
      e.dataTransfer.effectAllowed = "move";
      try { e.dataTransfer.setData("text/plain", colDeplacee); } catch (err) { /* ignoré */ }
      th.classList.add("th-deplace");
    });
    th.addEventListener("dragend", () => { colDeplacee = null; nettoyer(); });
    th.addEventListener("dragover", (e) => {
      if (!colDeplacee || colDeplacee === th.getAttribute("data-col")) return;
      e.preventDefault();
      const r = th.getBoundingClientRect(), gauche = e.clientX < r.left + r.width / 2;
      th.classList.toggle("th-cible-gauche", gauche);
      th.classList.toggle("th-cible-droite", !gauche);
    });
    th.addEventListener("dragleave", () => th.classList.remove("th-cible-gauche", "th-cible-droite"));
    th.addEventListener("drop", (e) => {
      e.preventDefault();
      const cible = th.getAttribute("data-col");
      if (!colDeplacee || colDeplacee === cible) { nettoyer(); return; }
      const r = th.getBoundingClientRect(), avant = e.clientX < r.left + r.width / 2;
      deplacerColonneListe(colDeplacee, cible, avant);
      colDeplacee = null; nettoyer();
    });
  });
})();
function deplacerColonneListe(col, cible, avant) {
  const i = ORDRE_COLONNES.indexOf(col);
  if (i < 0 || ORDRE_COLONNES.indexOf(cible) < 0) return;
  ORDRE_COLONNES.splice(i, 1);
  let j = ORDRE_COLONNES.indexOf(cible);
  if (!avant) j++;
  ORDRE_COLONNES.splice(j, 0, col);
  sauvegarderOrdreColonnes();
  reordonnerColonnesListe();
  appliquerLargeursColonnes();
  appliquerVisibiliteColonnes();
  construirePopupConfigColonnes();
}
function reinitialiserOrdreColonnes() {
  ORDRE_COLONNES.splice(0, ORDRE_COLONNES.length, ...ORDRE_COLONNES_DEFAUT);
  sauvegarderOrdreColonnes();
  reordonnerColonnesListe();
  appliquerLargeursColonnes();
  appliquerVisibiliteColonnes();
  construirePopupConfigColonnes();
}

// ---------- Édition en place des cellules de la liste des demandes ----------
// Un clic sur une cellule éditable fait apparaître le champ de saisie (liste déroulante, date,
// texte avec suggestions) ; Entrée / perte de focus / choix = enregistre, Échap = annule.
// Statut et Ref BRM ont leur propre éditeur ; « Dernière modif » et « RIDA » sont calculées
// (issues des lignes RIDA) et ne sont donc pas éditables ici.
async function enregistrerTypologie(ligneId, liste) {
  try {
    await appliquerActions([["UpdateRecord", TABLE_PRINCIPALE, ligneId, { [COLONNE_TYPOLOGIE]: valeurTypologiePourEcriture(liste) }]]);
    await rechargerEmergenceEtRafraichir(ligneId === ligneSelectionneeId ? ligneId : null);
  } catch (err) {
    alert("Erreur lors de l'enregistrement de la typologie : " + err.message);
  }
}

function fermerPopupTypologie() {
  const p = document.getElementById("popup-typologie");
  if (p) p.remove();
}

// --- Recherche au clavier dans les popups de listes + assistance IA pour les points de douleurs (v0.201) ---
// Ajoute en tête du popup un champ de recherche : on tape quelques lettres, les choix se filtrent, Entrée coche le premier choix visible.
function ajouterRecherchePopup(popup, conteneurChoix, placeholder) {
  const champ = document.createElement("input");
  champ.type = "text"; champ.className = "popup-recherche"; champ.autocomplete = "off";
  champ.placeholder = placeholder || "Taper quelques lettres… (Entrée = choisir)";
  popup.insertBefore(champ, popup.firstChild);
  const libelles = () => [...conteneurChoix.querySelectorAll("label")];
  const filtrer = () => {
    const q = normaliserTexteRecherche(champ.value);
    libelles().forEach(l => { l.style.display = !q || normaliserTexteRecherche(l.textContent).includes(q) ? "" : "none"; });
  };
  champ.addEventListener("input", filtrer);
  champ.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const premier = libelles().find(l => l.style.display !== "none");
    const cb = premier && premier.querySelector("input");
    if (cb && !cb.checked) cb.click();
    champ.value = ""; filtrer(); champ.focus();
  });
  setTimeout(() => champ.focus(), 0);
  return champ;
}
function ajouterLibelleChoixPopup(popup, valeur, coche) {
  const cont = popup.querySelector(".popup-choix");
  const existant = [...cont.querySelectorAll("input")].find(i => i.value === valeur);
  if (existant) { existant.checked = coche; return; }
  const l = document.createElement("label");
  l.innerHTML = "<input type='checkbox' name='typologie-popup' value=\"" + escapeHtml(valeur) + "\"" + (coche ? " checked" : "") + ">" + escapeHtml(valeur);
  cont.appendChild(l);
}
async function suggererDouleursPourDemande(ligne, popup) {
  const zone = popup.querySelector(".popup-ia-zone");
  const btn = popup.querySelector(".popup-ia-btn");
  if (!llmEstConfigure()) { zone.innerHTML = "<div class='popup-typologie-note'>Assistant IA non configuré (Paramètres → Assistant IA : URL et modèle).</div>"; return; }
  btn.disabled = true;
  zone.innerHTML = "<div class='popup-typologie-note'>🤖 Analyse de la demande…</div>";
  try {
    const existants = listeDefinie(LISTES_CONFIGURABLES.typo), courant = typologiesDeLigne(ligne);
    const systeme = promptDouleursCourant() + "\n\nPOINTS DE DOULEUR EXISTANTS : " + (existants.length ? existants.map(v => "« " + v + " »").join(", ") : "(aucun)") + FORMAT_REPONSE_DOULEURS;
    const utilisateur = texteDemandePourDouleurs(ligne) + (courant.length ? "\n\nPoints de douleur déjà retenus : " + courant.join(", ") + " (ne propose que des points complémentaires)." : "");
    const rep = await appelerLlm([{ role: "system", content: systeme }, { role: "user", content: utilisateur }]);
    const points = [...new Set(extraireJsonTableau(rep).flatMap(e => e && Array.isArray(e.points) ? e.points : []).map(p => String(p).trim()).filter(Boolean))].filter(p => !courant.includes(p));
    zone.innerHTML = points.length
      ? "<div style='font-size:0.85em;color:#777;margin-bottom:3px;'>🤖 Suggestions (cliquer pour retenir) :</div>" + points.map(p => {
          const nouveau = !existants.includes(p);
          return "<button type='button' class='popup-sugg" + (nouveau ? " popup-sugg-nouveau" : "") + "' data-p=\"" + escapeHtml(p) + "\" title=\"" + (nouveau ? (estAdmin() ? "Nouvelle valeur : sera ajoutée à la liste" : "Nouvelle valeur : seul un admin peut l'ajouter à la liste") : "Valeur existante") + "\">＋ " + escapeHtml(p) + (nouveau ? " <i>(nouveau)</i>" : "") + "</button>";
        }).join(" ")
      : "<div class='popup-typologie-note'>Aucune suggestion complémentaire.</div>";
    zone.querySelectorAll(".popup-sugg").forEach(b => b.addEventListener("click", async () => {
      const p = b.getAttribute("data-p");
      try {
        if (!existants.includes(p)) {
          if (!estAdmin()) { alert("Seul un administrateur peut ajouter une nouvelle valeur à la liste des points de douleurs."); return; }
          await ecrireParametreJson(PARAM_TYPOLOGIES, listeDefinie(LISTES_CONFIGURABLES.typo).concat([p]), LISTES_CONFIGURABLES.typo.descParam);
        }
        const actuelle = lignesEmergence.find(l => l.id === ligne.id) || ligne;
        ajouterLibelleChoixPopup(popup, p, true);
        b.remove();
        await enregistrerTypologie(ligne.id, typologiesDeLigne(actuelle).concat([p]));
      } catch (err) { alert("Erreur : " + err.message); }
    }));
  } catch (err) {
    zone.innerHTML = "<div class='popup-typologie-note' style='color:#b00020;'>Assistance IA indisponible : " + escapeHtml(err.message) + "</div>";
  } finally { btn.disabled = false; }
}

// Popup de choix de la typologie (cases à cocher si la colonne est une Choice List, sinon choix unique).
function ouvrirPopupTypologie(ancre, ligneId) {
  fermerPopupTypologie();
  const ligne = lignesEmergence.find(l => l.id === ligneId);
  if (!ligne) return;
  const multiple = typologieMultiple();
  let selection = typologiesDeLigne(ligne);
  const choix = choixTypologieActuels();
  selection.forEach(t => { if (!choix.includes(t)) choix.push(t); });
  const popup = document.createElement("div");
  popup.id = "popup-typologie";
  popup.className = "popup-typologie";
  popup.innerHTML = "<div class='popup-choix'>" + choix.map(v =>
    "<label><input type='" + (multiple ? "checkbox" : "radio") + "' name='typologie-popup' value=\"" + escapeHtml(v) + "\"" +
    (selection.includes(v) ? " checked" : "") + ">" + escapeHtml(v) + "</label>").join("") +
    (multiple ? "" : "<label><input type='radio' name='typologie-popup' value=''>—</label>" +
      "<div class='popup-typologie-note'>Colonne à valeur unique : passez-la en « Choice List » dans Grist pour cumuler plusieurs typologies.</div>") + "</div>" +
    "<div class='popup-ia-zone'></div>";
  ajouterRecherchePopup(popup, popup.querySelector(".popup-choix"), "Rechercher un point de douleur…");
  const btnIa = document.createElement("button");
  btnIa.type = "button"; btnIa.className = "popup-ia-btn btn-secondaire"; btnIa.textContent = "🤖 Suggérer"; btnIa.title = "Demander à l'assistant IA des points de douleurs pour cette demande";
  btnIa.addEventListener("click", () => suggererDouleursPourDemande(lignesEmergence.find(l => l.id === ligneId) || ligne, popup));
  popup.querySelector(".popup-recherche").insertAdjacentElement("afterend", btnIa);
  document.body.appendChild(popup);
  const r = ancre.getBoundingClientRect();
  const largeur = popup.offsetWidth, hauteur = popup.offsetHeight;
  popup.style.left = Math.max(4, Math.min(r.left, window.innerWidth - largeur - 8)) + "px";
  const dessous = r.bottom + 4;
  popup.style.top = (dessous + hauteur > window.innerHeight - 8 ? Math.max(4, r.top - hauteur - 4) : dessous) + "px";
  popup.addEventListener("change", async (ev) => {
    if (ev.target.classList && ev.target.classList.contains("popup-recherche")) return;
    const cochees = [...popup.querySelectorAll("input:checked")].map(i => i.value).filter(Boolean);
    selection = cochees;
    if (!multiple) fermerPopupTypologie();
    await enregistrerTypologie(ligneId, selection);
  });
  const fermer = (e) => {
    if (e.type === "keydown" ? e.key === "Escape" : !popup.contains(e.target) && e.target !== ancre) {
      fermerPopupTypologie();
      document.removeEventListener("mousedown", fermer, true);
      document.removeEventListener("keydown", fermer, true);
    }
  };
  setTimeout(() => { document.addEventListener("mousedown", fermer, true); document.addEventListener("keydown", fermer, true); }, 0);
}

async function enregistrerChampListe(ligneId, champ, valeur) {
  try {
    await appliquerActions([["UpdateRecord", TABLE_PRINCIPALE, ligneId, { [champ]: valeur }]]);
    await rechargerEmergenceEtRafraichir(ligneId === ligneSelectionneeId ? ligneId : null);
  } catch (err) {
    alert("Erreur lors de l'enregistrement : " + err.message);
    afficherListe();
  }
}

function assurerDatalistActeursListe() {
  let dl = document.getElementById("datalist-liste-acteurs");
  if (!dl) { dl = document.createElement("datalist"); dl.id = "datalist-liste-acteurs"; document.body.appendChild(dl); }
  dl.innerHTML = acteursTriesParNom.map(a => "<option value=\"" + escapeHtml(a.label) + "\"></option>").join("");
}

function activerEditionCellulesListe(corps) {
  corps.querySelectorAll("tr[data-id] td[data-edit]").forEach(td => {
    const demarrerEdition = () => {
      if (!td.isConnected || td.querySelector("input, select")) return;
      const type = td.getAttribute("data-edit");
      const ligneId = parseInt(td.closest("tr").getAttribute("data-id"), 10);
      const ligne = lignesEmergence.find(l => l.id === ligneId);
      if (!ligne) return;
      if (type === "pp") { ouvrirPopupPartiesPrenantesListe(td, ligneId); return; }
      if (type === "typologie") { ouvrirPopupTypologie(td, ligneId); return; }
      if (type === "etat") { ouvrirPopupEtats(td, ligneId); return; }
      if (type === "tag") { ouvrirPopupTags(td, ligneId); return; }
      if (type === "os") { ouvrirPopupOs(td, ligneId); return; }
      let champ, valeurInitiale, element;
      let termine = false;
      const finir = (valeurEnregistree, aChange) => {
        if (termine) return;
        termine = true;
        if (!aChange) { afficherListe(); return; }
        enregistrerChampListe(ligneId, champ, valeurEnregistree);
      };
      if (type === "priorite") {
        champ = "Priorite";
        valeurInitiale = ligne[champ] || "";
        let choix = choixPriorite();
        if (valeurInitiale && !choix.includes(valeurInitiale)) choix.push(valeurInitiale);
        element = document.createElement("select");
        element.className = "select-liste-edition";
        element.innerHTML = "<option value=''>—</option>" + choix.map(v =>
          "<option value=\"" + escapeHtml(v) + "\"" + (v === valeurInitiale ? " selected" : "") + ">" + escapeHtml(v) + "</option>").join("");
        element.addEventListener("change", () => finir(element.value || null, element.value !== valeurInitiale));
        element.addEventListener("blur", () => finir(null, false));
      } else if (type === "date") {
        champ = td.getAttribute("data-champ") || "Date_de_soumission";
        valeurInitiale = dateEpochVersInput(ligne[champ]);
        element = document.createElement("input");
        element.type = "date";
        element.className = "input-ref-brm-liste";
        element.value = valeurInitiale;
        element.addEventListener("change", () => finir(inputVersDateEpoch(element.value), element.value !== valeurInitiale));
        element.addEventListener("blur", () => finir(null, false));
      } else {
        // texte : Titre, Organisation ; texte avec suggestions : Sponsor (référence), Porteur (choix libre)
        champ = { titre: "Titre", organisation: "Organisation", sponsor: "Sponsor", porteur: "Porteurs" }[type];
        valeurInitiale = type === "sponsor" ? nomActeur(ligne.Sponsor) : String(ligne[champ] || "");
        element = document.createElement("input");
        element.type = "text";
        element.className = "input-ref-brm-liste";
        element.value = valeurInitiale;
        if (type === "sponsor" || type === "porteur") { assurerDatalistActeursListe(); element.setAttribute("list", "datalist-liste-acteurs"); }
        const valider = () => {
          const texte = element.value.trim();
          if (texte === valeurInitiale) { finir(null, false); return; }
          if (type === "sponsor") {
            if (!texte) { finir(null, true); return; }
            const cand = acteursTriesParNom.find(a => normaliserTexteRecherche(a.label) === normaliserTexteRecherche(texte));
            if (!cand) { termine = true; alert("Aucun acteur ne correspond à « " + texte + " »."); afficherListe(); return; }
            finir(cand.id, true);
          } else if (type === "porteur") {
            const cand = acteursTriesParNom.find(a => normaliserTexteRecherche(a.label) === normaliserTexteRecherche(texte));
            finir(texte ? (cand ? cand.label : texte) : null, true);
          } else {
            finir(texte, true);
          }
        };
        element.addEventListener("keydown", (ev) => {
          if (ev.key === "Enter") valider();
          else if (ev.key === "Escape") finir(null, false);
        });
        element.addEventListener("blur", valider);
      }
      element.addEventListener("click", (ev) => ev.stopPropagation());
      if (element.tagName === "SELECT") element.addEventListener("keydown", (ev) => { if (ev.key === "Escape") finir(null, false); });
      td.textContent = "";
      td.appendChild(element);
      element.focus();
      if (element.tagName === "INPUT" && element.type === "text") element.select();
    };
    // Clic sur le TEXTE de la cellule : édition en place (après un court délai, pour laisser le temps
    // d'un double clic). Clic ailleurs dans la cellule : comportement normal de la ligne (sélection,
    // double clic = ouverture de la fiche). Double clic sur le texte : ouvre la fiche, sans édition.
    td.addEventListener("click", (e) => {
      if (td.querySelector("input, select")) { e.stopPropagation(); return; }
      if (!(e.target.closest && e.target.closest(".texte-cellule-edit"))) return;
      e.stopPropagation(); // ne change pas la fiche sélectionnée
      clearTimeout(timerEditionListe);
      timerEditionListe = setTimeout(demarrerEdition, DELAI_DOUBLE_CLIC_MS);
    });
    td.addEventListener("dblclick", (e) => {
      if (!(e.target.closest && e.target.closest(".texte-cellule-edit"))) return;
      clearTimeout(timerEditionListe);
      fermerPopupFiltreListeColonne();
      const id = parseInt(td.closest("tr").getAttribute("data-id"), 10);
      dernierClicId = null;
      selectionnerLigne(id);
    });
  });
}

// Popup « Parties prenantes » d'une demande : retirer une personne (✕) ou en ajouter une.
function ouvrirPopupPartiesPrenantesListe(cellule, ligneId) {
  const dejaOuverte = document.querySelector(".popup-pp-liste");
  fermerPopupFiltreListeColonne();
  if (dejaOuverte && dejaOuverte.getAttribute("data-ligne-id") === String(ligneId)) return;
  const ligne = lignesEmergence.find(l => l.id === ligneId);
  if (!ligne) return;
  assurerDatalistActeursListe();
  const ids = nettoyerIdsActeurs(refListVersIds(ligne.Parties_prenantes_concernees).map(Number));
  const popup = document.createElement("div");
  popup.className = "popup-filtre-action-colonne popup-filtre-liste-colonne popup-pp-liste";
  popup.setAttribute("data-ligne-id", String(ligneId));
  popup.innerHTML =
    "<div class='pp-liste-chips'>" + (ids.length ? ids.map(id =>
      "<span class='chip-pp-liste'>" + escapeHtml(nomActeurParId(id)) + " <button type='button' class='pp-liste-retirer' data-id='" + id + "' title='Retirer'>✕</button></span>").join("")
      : "<em style='color:#888;'>Aucune partie prenante</em>") + "</div>" +
    "<input type='text' class='pp-liste-ajout' list='datalist-liste-acteurs' placeholder='Ajouter (tapez un nom, Entrée)'>";
  document.body.appendChild(popup);
  const rect = cellule.getBoundingClientRect();
  popup.style.top = (rect.bottom + 2) + "px";
  let gauche = rect.left;
  const largeur = popup.offsetWidth || 260;
  if (gauche + largeur > window.innerWidth - 8) gauche = Math.max(8, window.innerWidth - 8 - largeur);
  popup.style.left = gauche + "px";
  popup.addEventListener("click", (e) => e.stopPropagation());
  popup.addEventListener("pointerdown", (e) => e.stopPropagation());
  const sauver = async (nouveauxIds) => {
    try {
      await appliquerActions([["UpdateRecord", TABLE_PRINCIPALE, ligneId, { Parties_prenantes_concernees: ["L"].concat(nouveauxIds) }]]);
      await rechargerEmergenceEtRafraichir(ligneId === ligneSelectionneeId ? ligneId : null);
      const td = document.querySelector('#corps-tableau tr[data-id="' + ligneId + '"] td[data-edit="pp"]');
      if (td) ouvrirPopupPartiesPrenantesListe(td, ligneId); // rouvre avec la liste à jour
    } catch (err) {
      alert("Erreur lors de l'enregistrement : " + err.message);
    }
  };
  popup.querySelectorAll(".pp-liste-retirer").forEach(b => b.addEventListener("click", () => {
    const idARetirer = parseInt(b.getAttribute("data-id"), 10);
    fermerPopupFiltreListeColonne();
    sauver(ids.filter(i => i !== idARetirer));
  }));
  const champ = popup.querySelector(".pp-liste-ajout");
  champ.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    const texte = champ.value.trim();
    if (!texte) return;
    const cand = acteursTriesParNom.find(a => !ids.includes(a.id) && normaliserTexteRecherche(a.label) === normaliserTexteRecherche(texte));
    if (!cand) { alert("Aucun acteur (non déjà présent) ne correspond à « " + texte + " »."); return; }
    fermerPopupFiltreListeColonne();
    sauver(ids.concat([cand.id]));
  });
  champ.focus();
}

// Popup de choix du statut d'une demande, ouverte depuis la liste. Un second clic sur la même
// cellule la referme ; un clic ailleurs aussi (même mécanisme que les filtres de colonnes).
function ouvrirPopupStatutListe(cellule, ligneId) {
  const dejaOuverte = cellule.classList.contains("statut-popup-ouvert");
  fermerPopupFiltreListeColonne();
  document.querySelectorAll("#table-liste .statut-popup-ouvert").forEach(c => c.classList.remove("statut-popup-ouvert"));
  document.querySelectorAll("#table-liste .icone-filtre-action").forEach(i => i.classList.remove("filtre-popup-ouverte"));
  if (dejaOuverte) return;
  const ligne = lignesEmergence.find(l => l.id === ligneId);
  if (!ligne) return;

  const popup = document.createElement("div");
  popup.className = "popup-filtre-action-colonne popup-filtre-liste-colonne popup-statut-liste";
  popup.innerHTML = Object.keys(COULEURS_STATUT).map(st =>
    "<button type='button' class='option-statut-liste" + (st === ligne.Statut ? " option-courante" : "") +
    "' data-statut=\"" + escapeHtml(st) + "\">" + badgeStatut(st) + (st === ligne.Statut ? " ✓" : "") + "</button>"
  ).join("");
  document.body.appendChild(popup);
  cellule.classList.add("statut-popup-ouvert");

  const rect = cellule.getBoundingClientRect();
  popup.style.top = (rect.bottom + 2) + "px";
  let gauche = rect.left;
  const largeur = popup.offsetWidth || 180;
  if (gauche + largeur > window.innerWidth - 8) gauche = Math.max(8, window.innerWidth - 8 - largeur);
  popup.style.left = gauche + "px";
  popup.addEventListener("click", (e) => e.stopPropagation());
  popup.addEventListener("pointerdown", (e) => e.stopPropagation());

  popup.querySelectorAll(".option-statut-liste").forEach(btn => {
    btn.addEventListener("click", async () => {
      const nouveau = btn.getAttribute("data-statut");
      fermerPopupFiltreListeColonne();
      cellule.classList.remove("statut-popup-ouvert");
      if (nouveau === ligne.Statut) return;
      try {
        await appliquerActions([["UpdateRecord", TABLE_PRINCIPALE, ligneId, { Statut: nouveau }]]);
        await rechargerEmergenceEtRafraichir(ligneId === ligneSelectionneeId ? ligneId : null);
      } catch (err) {
        alert("Erreur lors du changement de statut : " + err.message);
      }
    });
  });
}

// --- Navigation clavier entre les fiches (onglet Demandes) : ↑/← fiche précédente, ↓/→ fiche
// suivante, dans l'ordre de la liste affichée (filtres et tri actuels). Sans effet quand le focus
// est dans un champ de saisie, quand une fenêtre modale est ouverte, ou hors de l'onglet Demandes.
function naviguerFicheClavier(sens) {
  const lignes = trierLignes(appliquerFiltres(lignesEmergence));
  if (lignes.length === 0) return;
  const index = lignes.findIndex(l => l.id === ligneSelectionneeId);
  let cible;
  if (index === -1) cible = sens > 0 ? lignes[0] : lignes[lignes.length - 1];
  else cible = lignes[index + sens]; // aux extrémités : on reste sur place (pas de bouclage)
  if (!cible || cible.id === ligneSelectionneeId) return;
  selectionnerLigne(cible.id, modeApercu);
  const tr = document.querySelector('#corps-tableau tr[data-id="' + cible.id + '"]');
  if (tr && typeof tr.scrollIntoView === "function") tr.scrollIntoView({ block: "nearest" });
}

document.addEventListener("keydown", (e) => {
  if (vueActuelle !== "demandes") return;
  if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  const touches = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 };
  if (!(e.key in touches)) return;
  const cible = e.target;
  if (cible && cible.closest && cible.closest("input, textarea, select, [contenteditable=''], [contenteditable='true']")) return;
  const modaleOuverte = [...document.querySelectorAll(".modale-fond")].some(m => m.style.display !== "none");
  if (modaleOuverte || document.querySelector(".popup-filtre-liste-colonne, .popup-filtre-action-colonne")) return;
  e.preventDefault();
  naviguerFicheClavier(touches[e.key]);
});

// apercu = true : simple aperçu sous la liste (clic sur une ligne) ; sinon fiche complète, la liste est masquée.
function selectionnerLigne(id, apercu) {
  ligneSelectionneeId = id;
  const ligne = lignesEmergence.find(l => l.id === id);
  curseurEmis.set(id, Date.now());
  grist.setCursorPos({ rowId: id }).catch(() => {});
  afficherListe();
  modeApercu = !!apercu;
  if (!ligne) return;
  if (modeApercu) { afficherZoneListe(); document.getElementById("fiche-container").innerHTML = ""; afficherApercu(ligne); } // l'aperçu va toujours avec la liste visible
  else { masquerApercuVolet(); afficherFiche(ligne); masquerZoneListe(); }
}

function mettreAJourFleches() {
  document.querySelectorAll("thead th").forEach(th => {
    const f = th.querySelector(".fleche");
    if (!f) return;
    f.textContent = th.getAttribute("data-col") === colonneTri ? (sensTri === "asc" ? "▲" : "▼") : "";
  });
}

document.querySelectorAll("thead th").forEach(th => {
  th.addEventListener("click", (e) => {
    if (e.target.classList.contains("poignee") || e.target.classList.contains("icone-filtre-action") ||
      e.target.classList.contains("icone-masquer-colonne") || th.dataset.enTrainDeRedimensionner === "1") return;
    const col = th.getAttribute("data-col");
    if (th.hasAttribute("data-non-triable")) return;
    if (colonneTri === col) sensTri = sensTri === "asc" ? "desc" : "asc";
    else { colonneTri = col; sensTri = "asc"; }
    afficherListe();
  });
});

// --- Redimensionnement des colonnes ---
(function initRedimensionnement() {
  document.querySelectorAll("#table-liste thead .poignee").forEach(poignee => {
    poignee.addEventListener("pointerdown", (e) => {
      const th = poignee.closest("th");
      const colName = th.getAttribute("data-col");
      if (colName === derniereColonneVisible()) return; // colonne élastique : non redimensionnable
      e.preventDefault();
      e.stopPropagation();
      poignee.setPointerCapture(e.pointerId);

      const rectTh = th.getBoundingClientRect();

      th.dataset.enTrainDeRedimensionner = "1";

      const etaitDeplacable = th.getAttribute("draggable") === "true"; // un glisser-déposer natif supprimerait « pointerup »

      if (etaitDeplacable) th.setAttribute("draggable", "false");

      let termine = false;
      poignee.classList.add("active-resize");
      document.body.style.userSelect = "none";
      document.body.style.cursor = "col-resize";

      function onPointerMove(ev) {
        if (ev.buttons === 0) { onPointerUp(ev); return; } // bouton relâché sans évènement de fin
        const nouvelleLargeur = Math.max(50, Math.round(ev.clientX - rectTh.left));
        largeursColonnes[colName] = nouvelleLargeur;
        appliquerLargeursColonnes();
      }

      function onPointerUp(ev) {
        if (termine) return; termine = true;
        try { poignee.releasePointerCapture(ev.pointerId); } catch (err) { /* ignoré */ }
        poignee.removeEventListener("pointermove", onPointerMove);
        ["pointerup", "pointercancel", "lostpointercapture"].forEach(n => poignee.removeEventListener(n, onPointerUp));
        document.removeEventListener("pointerup", onPointerUp);
        if (etaitDeplacable) th.setAttribute("draggable", "true");
        poignee.classList.remove("active-resize");
        document.body.style.userSelect = "";
        document.body.style.cursor = "";
        setTimeout(() => { th.dataset.enTrainDeRedimensionner = "0"; }, 50);
      }

      poignee.addEventListener("pointermove", onPointerMove);
      ["pointerup", "pointercancel", "lostpointercapture"].forEach(n => poignee.addEventListener(n, onPointerUp));
      document.addEventListener("pointerup", onPointerUp);
    });
  });
})();

// --- Redimensionnement vertical de la liste / masquage-affichage ---
(function initRedimensionnementListe() {
  const zoneListeComplete = document.getElementById("zone-liste-complete");
  const conteneurListe = document.getElementById("conteneur-liste");
  const poigneeToggle = document.getElementById("poignee-toggle");
  const poigneeIcone = document.getElementById("poignee-icone");
  const zonesGlisser = document.querySelectorAll("#barre-redimension .barre-glisser");

  let listeMasquee = false;
  let hauteurAvantMasquage = Math.max(150, window.innerHeight - 110);
  conteneurListe.style.height = hauteurAvantMasquage + "px";

  function masquer() {
    if (listeMasquee) return;
    hauteurAvantMasquage = conteneurListe.offsetHeight;
    zoneListeComplete.style.display = "none";
    poigneeIcone.textContent = "▼";
    listeMasquee = true;
    auMasquageListe();
  }

  function afficher() {
    if (!listeMasquee) return;
    zoneListeComplete.style.display = "";
    conteneurListe.style.height = hauteurAvantMasquage + "px";
    poigneeIcone.textContent = "▲";
    listeMasquee = false;
    auRetourListe();
  }

  function basculerAffichageListe() {
    if (listeMasquee) afficher(); else masquer();
  }

  poigneeToggle.addEventListener("click", () => { if (listeMasquee) afficher(); else basculerApercu(); }); // la poignée gère l'aperçu ; la liste se masque en ouvrant une fiche

  // Exposée pour permettre au double-clic sur une ligne de la liste de la masquer.
  masquerZoneListe = masquer;
  afficherZoneListe = afficher;

  zonesGlisser.forEach(zone => {
    zone.addEventListener("pointerdown", (e) => {
      if (listeMasquee) return;
      e.preventDefault();
      zone.setPointerCapture(e.pointerId);

      const hauteurDepart = conteneurListe.offsetHeight;
      const yDepart = e.clientY;
      document.body.style.userSelect = "none";
      document.body.style.cursor = "row-resize";

      function onPointerMove(ev) {
        if (ev.buttons === 0) { onPointerUp(ev); return; } // bouton relâché sans évènement de fin
        const hauteurMax = Math.max(200, window.innerHeight - 40);
        const nouvelleHauteur = Math.max(60, Math.min(hauteurMax, hauteurDepart + (ev.clientY - yDepart)));
        conteneurListe.style.height = nouvelleHauteur + "px";
      }

      function onPointerUp(ev) {
        zone.releasePointerCapture(ev.pointerId);
        zone.removeEventListener("pointermove", onPointerMove);
        zone.removeEventListener("pointerup", onPointerUp);
        document.body.style.userSelect = "";
        document.body.style.cursor = "";
        hauteurAvantMasquage = conteneurListe.offsetHeight;
      }

      zone.addEventListener("pointermove", onPointerMove);
      zone.addEventListener("pointerup", onPointerUp);
    });
  });
})();

// --- Parties prenantes éditables (puces) ---
// Au-delà de SEUIL_REPLI_PP puces, on n'en montre que PP_VISIBLES_REPLIEES + une puce « +N autres ».
const SEUIL_REPLI_PP = 6;
const PP_VISIBLES_REPLIEES = 5;
let ppDeplieesBandeau = false;
function genererPartiesPrenantesHtml(ligne) {
  const idsActuels = nettoyerIdsActeurs(refListVersIds(ligne.Parties_prenantes_concernees).map(Number));

  let chipsHtml = "";
  if (idsActuels.length === 0) {
    chipsHtml = "<div class='pp-vide'>Aucune partie prenante</div>";
  } else {
    const replier = idsActuels.length > SEUIL_REPLI_PP;
    chipsHtml = "<div class='chips-conteneur" + (replier && !ppDeplieesBandeau ? " pp-replie" : "") + "' id='pp-chips'>";
    idsActuels.forEach((id, i) => {
      chipsHtml += "<span class='chip" + (replier && i >= PP_VISIBLES_REPLIEES ? " chip-replie" : "") + "' data-acteur-id='" + id + "'>" +
        "<button class='chip-modifier' type='button' data-acteur-id='" + id + "' title='Modifier la fiche de cette personne'>👤</button>" +
        "<span class='chip-texte'>" + escapeHtml(ligneActeur(id)) + "</span>" +
        "<button class='chip-retirer' type='button' data-acteur-id='" + id + "' title='Retirer'>×</button>" +
        "</span>";
    });
    if (replier) {
      chipsHtml += "<button type='button' class='chip-plus-autres' id='pp-plus-autres' data-nb='" + (idsActuels.length - PP_VISIBLES_REPLIEES) + "'>" +
        (ppDeplieesBandeau ? "réduire" : "+" + (idsActuels.length - PP_VISIBLES_REPLIEES) + " autres") + "</button>";
    }
    chipsHtml += "</div>";
  }

  const optionsDisponibles = acteursTriesParNom.filter(a => !idsActuels.includes(a.id));
  const datalistOptionsHtml = optionsDisponibles.map(a =>
    "<option value=\"" + escapeHtml(a.label) + "\"></option>"
  ).join("");

  const ajoutHtml =
    "<div class='ajout-pp-conteneur'>" +
    "<input type='text' id='input-ajouter-pp' list='datalist-ajouter-pp' placeholder='Tapez un nom...'>" +
    "<datalist id='datalist-ajouter-pp'>" + datalistOptionsHtml + "</datalist>" +
    "<button id='btn-ajouter-pp' type='button'>Ajouter</button>" +
    "<button id='btn-nouvel-acteur-pp' type='button' title='Créer un nouvel acteur'>+</button>" +
    "</div>" +
    "<span class='msg-sauvegarde' id='msg-pp'></span>";

  return chipsHtml + ajoutHtml;
}

// --- Sponsor (puce unique, Ref vers Emergence_Acteurs) ---
function genererSponsorChipHtml(sponsorId) {
  let interieur;
  if (sponsorId) {
    interieur = "<span class='chip' data-acteur-id='" + sponsorId + "'>" +
      "<button class='chip-modifier' type='button' data-acteur-id='" + sponsorId + "' title='Modifier la fiche de cette personne'>👤</button>" +
      "<span class='chip-texte'>" + escapeHtml(ligneActeur(sponsorId)) + "</span>" +
      "<button class='chip-retirer' type='button' id='btn-effacer-sponsor' title='Retirer le sponsor'>×</button>" +
      "</span>";
  } else {
    interieur = "<span class='pp-vide' style='margin-bottom:0;'>Aucun sponsor</span>";
  }
  const datalistOptionsHtml = sponsorsCandidats.map(a =>
    "<option value=\"" + escapeHtml(a.label) + "\"></option>"
  ).join("");
  return (
    "<div class='chips-conteneur chip-champ-unique' id='sponsor-chip-zone'>" + interieur + "</div>" +
    "<div class='ajout-pp-conteneur'>" +
    "<input type='text' id='sponsor-input' list='datalist-sponsor' placeholder='Tapez un nom...'>" +
    "<datalist id='datalist-sponsor'>" + datalistOptionsHtml + "</datalist>" +
    "<button id='btn-nouvel-acteur-sponsor' type='button' title='Créer un nouvel acteur'>+</button>" +
    "</div>" +
    "<span class='msg-sauvegarde' id='msg-sponsor'></span>"
  );
}

// --- Porteurs (puce unique, Choix texte libre — pas une référence à Emergence_Acteurs) ---
function genererPorteursChipHtml(texteActuel) {
  let interieur;
  if (texteActuel) {
    // Si le texte correspond exactement à un acteur connu, on propose l'icône d'édition.
    const candidat = sponsorsCandidats.find(a => normaliserTexteRecherche(a.label) === normaliserTexteRecherche(texteActuel));
    const idPourEdition = candidat ? candidat.id : null;
    interieur = "<span class='chip'" + (idPourEdition ? " data-acteur-id='" + idPourEdition + "'" : "") + ">" +
      (idPourEdition ? "<button class='chip-modifier' type='button' data-acteur-id='" + idPourEdition + "' title='Modifier la fiche de cette personne'>👤</button>" : "") +
      "<span class='chip-texte'>" + escapeHtml(texteActuel) + "</span>" +
      "<button class='chip-retirer' type='button' id='btn-effacer-porteurs' title='Effacer'>×</button>" +
      "</span>";
  } else {
    interieur = "<span class='pp-vide' style='margin-bottom:0;'>Aucun porteur</span>";
  }
  const datalistOptionsHtml = sponsorsCandidats.map(a =>
    "<option value=\"" + escapeHtml(a.label) + "\"></option>"
  ).join("");
  return (
    "<div class='chips-conteneur chip-champ-unique' id='porteurs-chip-zone'>" + interieur + "</div>" +
    "<div class='ajout-pp-conteneur'>" +
    "<input type='text' id='porteurs-input' list='datalist-porteurs' placeholder='Tapez un nom...'>" +
    "<datalist id='datalist-porteurs'>" + datalistOptionsHtml + "</datalist>" +
    "<button id='btn-nouvel-acteur-porteurs' type='button' title='Créer un nouvel acteur'>+</button>" +
    "</div>" +
    "<span class='msg-sauvegarde' id='msg-porteurs'></span>"
  );
}

// --- RIDA éditable ---
function optionsRidaTypeHtml(valeurActuelle) {
  const choix = ["I", "D", "A"];
  let html = "<option value=''" + (!valeurActuelle ? " selected" : "") + ">—</option>";
  choix.forEach(v => {
    html += "<option value=\"" + v + "\"" + (v === valeurActuelle ? " selected" : "") + ">" + v + "</option>";
  });
  return html;
}

function ajusterHauteurTextarea(textarea) {
  textarea.style.height = "22px";
  const nouvelleHauteur = Math.max(22, textarea.scrollHeight);
  textarea.style.height = nouvelleHauteur + "px";
}

// Cellules de la fiche RIDA (type, dates, description) : texte en lecture, zone d'édition seulement au clic (v0.170).
document.addEventListener("click", (e) => {
  const td = e.target.closest && e.target.closest(".tableau-rida-editable td.rida-cell-edit");
  if (!td || td.classList.contains("rida-cell-fixe") || td.classList.contains("editing")) return;
  td.classList.add("editing");
  const champ = td.querySelector("textarea, select, input");
  if (!champ) return;
  const ta = td.querySelector("textarea");
  if (ta) { ajusterHauteurTextarea(ta); majBarreFlags(ta); }
  champ.focus();
  if (ta) ta.setSelectionRange(ta.value.length, ta.value.length);
  else if (champ.tagName === "SELECT") { try { champ.showPicker(); } catch (err) { /* non supporté */ } }
});
document.addEventListener("focusout", (e) => {
  const td = e.target.closest && e.target.closest(".tableau-rida-editable td.rida-cell-edit.editing");
  if (!td) return;
  if (e.relatedTarget && td.contains(e.relatedTarget)) return;
  setTimeout(() => { if (td.isConnected && !td.contains(document.activeElement)) td.classList.remove("editing"); }, 0);
});

function genererLigneRidaEditable(r) {
  if (estLigneChangementEtat(r)) return genererLigneRidaVerrouillee(r);
  // Pour une ligne RIDA de type "I" (Information), "Fait le" suit toujours "Pour le" : le champ
  // est verrouillé (lecture seule, pas de croix pour l'effacer séparément).
  const estInformation = r.RIDA === "I";
  const valeurFaitLe = estInformation ? r.Pour_le : r.Fait_le;
  return "<tr data-rida-id='" + r.id + "'>" +
    "<td class='rida-cell-edit' title='Cliquer pour modifier'><span class='rida-aff'>" + escapeHtml(r.RIDA || "—") + "</span><div class='rida-editeur'><select class='rida-input' data-field='RIDA'>" + optionsRidaTypeHtml(r.RIDA) + "</select></div></td>" +
    "<td>" + genererCelluleRidaPorteurHtml(r) + "</td>" +
    "<td class='rida-impliques'>" + boutonParticipantsRidaHtml(r) + "</td>" +
    "<td class='rida-cell-edit' title='Cliquer pour modifier'><span class='rida-aff'>" + escapeHtml(r.Pour_le ? formaterDate(r.Pour_le) : "—") + "</span><div class='rida-editeur'><div class='champ-avec-effacer'>" +
    "<input type='date' class='rida-input' data-field='Pour_le' value=\"" + dateEpochVersInput(r.Pour_le) + "\">" +
    "<button type='button' class='btn-effacer-date-rida' data-field='Pour_le' title='Effacer la date'>✕</button>" +
    "</div></div></td>" +
    "<td class='rida-cell-edit" + (estInformation ? " rida-cell-fixe" : "") + "' title='" + (estInformation ? "Pour un RIDA de type I, Fait le est automatiquement aligné sur Pour le" : "Cliquer pour modifier") + "'><span class='rida-aff'>" + escapeHtml(valeurFaitLe ? formaterDate(valeurFaitLe) : "—") + "</span><div class='rida-editeur'><div class='champ-avec-effacer'>" +
    "<input type='date' class='rida-input rida-fait-le' data-field='Fait_le' value=\"" + dateEpochVersInput(valeurFaitLe) + "\"" +
    (estInformation ? " disabled title='Pour un RIDA de type I, Fait le est automatiquement aligné sur Pour le'" : "") + ">" +
    (estInformation ? "" : "<button type='button' class='btn-effacer-date-rida' data-field='Fait_le' title='Effacer la date'>✕</button>") +
    "</div></div></td>" +
    "<td class='rida-date-modif'>" + escapeHtml(formaterDateModifRida(r)) + "</td>" +
    "<td class='rida-cell-edit' title='Cliquer pour modifier'><span class='rida-aff rida-aff-desc'>" + (r.Description ? escapeHtml(r.Description) : "<i class='rida-aff-vide'>(sans description)</i>") + "</span><div class='rida-editeur'><div class='rida-desc-wrap'>" + barreFlagsRidaHtml() + "<textarea class='rida-input rida-description' data-field='Description'>" + escapeHtml(r.Description) + "</textarea></div></div></td>" +
    "<td class='rida-actions'>" +
    "<button class='btn-rida-delete' type='button' title='Supprimer cette ligne'>🗑</button>" +
    "</td>" +
    "</tr>";
}

// Ligne RIDA de changement d'état : lecture seule, mais supprimable (🗑).
function genererLigneRidaVerrouillee(r) {
  return "<tr data-rida-id='" + r.id + "' class='rida-verrouillee' title='Ligne automatique : non modifiable (suppression possible)'>" +
    "<td>I</td>" +
    "<td>" + escapeHtml(r.Porteur || "") + "</td>" +
    "<td></td>" +
    "<td>" + escapeHtml(formaterDate(r.Pour_le)) + "</td>" +
    "<td>" + escapeHtml(formaterDate(r.Pour_le)) + "</td>" +
    "<td class='rida-date-modif'>" + escapeHtml(formaterDateModifRida(r)) + "</td>" +
    "<td><span class='rida-description-verrou'>🔒 " + escapeHtml(r.Description || "") + "</span></td>" +
    "<td class='rida-actions'><button class='btn-rida-delete' type='button' title='Supprimer cette ligne'>🗑</button></td></tr>";
}

// Porteur d'une ligne RIDA : puce bleue (comme Sponsor/Porteurs/Parties prenantes) quand
// une valeur est définie, sinon champ de saisie avec autocomplétion. Texte libre accepté
// (Porteur n'est pas une référence vers Emergence_Acteurs), mais si le texte correspond à
// un acteur connu, l'icône 👤 permet d'ouvrir sa fiche.
function genererCelluleRidaPorteurHtml(r) {
  const texteActuel = r.Porteur || "";
  let interieur;
  if (texteActuel) {
    const candidat = acteursTriesParNom.find(a => normaliserTexteRecherche(nomActeurParId(a.id)) === normaliserTexteRecherche(texteActuel));
    const idPourEdition = candidat ? candidat.id : null;
    interieur = "<span class='chip'" + (idPourEdition ? " data-acteur-id='" + idPourEdition + "'" : "") + ">" +
      (idPourEdition ? "<button class='chip-modifier' type='button' data-acteur-id='" + idPourEdition + "' title='Modifier la fiche de cette personne'>👤</button>" : "") +
      "<span class='chip-texte'>" + escapeHtml(texteActuel) + "</span>" +
      "<button class='chip-retirer btn-effacer-rida-porteur' type='button' data-rida-id='" + r.id + "' title='Effacer'>×</button>" +
      "</span>";
  } else {
    interieur = "";
  }
  const datalistId = "datalist-rida-porteur-" + r.id;
  const optionsActeurs = [...new Set(
    acteursTriesParNom.map(a => nomActeurParId(a.id)).filter(Boolean)
  )].sort((a, b) => a.localeCompare(b))
    .map(nom => "<option value=\"" + escapeHtml(nom) + "\"></option>")
    .join("");
  const ajoutHtml = texteActuel ? "" : (
    "<div class='ajout-pp-conteneur ajout-pp-conteneur-compact'>" +
    "<input type='text' class='rida-porteur-ajout-input' data-rida-id='" + r.id + "' list='" + datalistId + "' placeholder='Tapez un nom...'>" +
    "<datalist id='" + datalistId + "'>" + optionsActeurs + "</datalist>" +
    "<button type='button' class='btn-nouvel-acteur-rida' data-rida-id='" + r.id + "' title='Créer un nouvel acteur'>+</button>" +
    "</div>"
  );
  return (
    "<div class='chips-conteneur chip-champ-unique chip-champ-compact'>" + interieur + "</div>" +
    ajoutHtml
  );
}

// Largeurs (px) des colonnes du tableau RIDA de la fiche ; "Description" prend le reste.
const CLE_STOCKAGE_LARGEURS_RIDA_FICHE = "emergence_largeurs_rida_fiche";
const LARGEURS_RIDA_FICHE_DEFAUT = { RIDA: 80, Porteur: 150, Impliques: 90, Pour_le: 140, Fait_le: 140, Date_de_modification: 120 };
let largeursRidaFiche = Object.assign({}, LARGEURS_RIDA_FICHE_DEFAUT);
try {
  const brut = window.localStorage.getItem(CLE_STOCKAGE_LARGEURS_RIDA_FICHE);
  if (brut) {
    const o = JSON.parse(brut);
    Object.keys(LARGEURS_RIDA_FICHE_DEFAUT).forEach(k => { if (Number.isFinite(o[k]) && o[k] >= 50) largeursRidaFiche[k] = o[k]; });
  }
} catch (e) { /* valeurs par défaut */ }

function appliquerLargeursRidaFiche() {
  document.querySelectorAll("col[data-col-rida-w]").forEach(col => {
    const l = largeursRidaFiche[col.getAttribute("data-col-rida-w")];
    if (l) col.style.width = l + "px";
  });
}

function sauvegarderLargeursRidaFiche() {
  try { window.localStorage.setItem(CLE_STOCKAGE_LARGEURS_RIDA_FICHE, JSON.stringify(largeursRidaFiche)); } catch (e) { /* non mémorisé */ }
}

// v0.185 : la colonne « Modifié le » du RIDA de la fiche peut être masquée (choix mémorisé dans le navigateur).
const CLE_STOCKAGE_RIDA_SANS_MODIF = "emergence_rida_fiche_sans_modif";
let ridaFicheSansModif = false;
try { ridaFicheSansModif = window.localStorage.getItem(CLE_STOCKAGE_RIDA_SANS_MODIF) === "1"; } catch (e) { /* non mémorisé */ }
function basculerRidaSansModif(masquer) {
  ridaFicheSansModif = masquer;
  try { window.localStorage.setItem(CLE_STOCKAGE_RIDA_SANS_MODIF, masquer ? "1" : "0"); } catch (e) { /* non mémorisé */ }
  document.querySelectorAll(".tableau-rida-editable").forEach(t => t.classList.toggle("rida-sans-modif", masquer));
  document.querySelectorAll(".btn-afficher-modif-rida").forEach(b => { b.style.display = masquer ? "" : "none"; });
}
document.addEventListener("click", (e) => {
  if (e.target.closest(".rida-masquer-modif")) { e.stopPropagation(); basculerRidaSansModif(true); }
  else if (e.target.closest(".btn-afficher-modif-rida")) basculerRidaSansModif(false);
}, true);
function genererTableauRidaEditable(ridaLies) {
  let lignesHtml = "";
  // Liseré rouge entre le réalisé (« Fait le » renseigné ; les informations le sont d'office) et ce qui reste à faire.
  // Chaque groupe garde l'ordre courant (tri sur « Pour le » compris) ; pas de liseré si l'un des groupes est vide.
  const faites = ridaLies.filter(r => r.Fait_le || r.RIDA === "I"), aFaire = ridaLies.filter(r => !(r.Fait_le || r.RIDA === "I"));
  // v0.248 : tri décroissant → l'« à faire » (le plus récent) vient en premier, puis le liseré, puis le réalisé : l'ordre reste chronologique de bout en bout.
  const decroit = triRidaColonne === "Pour_le" && triRidaSens === "desc";
  const deuxGroupes = faites.length && aFaire.length;
  const ordonnees = deuxGroupes ? (decroit ? aFaire.concat(faites) : faites.concat(aFaire)) : ridaLies;
  const coupure = deuxGroupes ? (decroit ? aFaire.length : faites.length) : -1;
  ordonnees.forEach((r, i) => {
    if (i === coupure) {
      lignesHtml += "<tr class='rida-separateur' aria-hidden='true'><td colspan='8'><span>" + (decroit ? "▼ réalisé" : "▼ à faire") + "</span></td></tr>";
    }
    lignesHtml += genererLigneRidaEditable(r);
  });
  const col = (k) => "<col data-col-rida-w='" + k + "' style='width:" + largeursRidaFiche[k] + "px;'>";
  const poignee = "<span class='poignee-rida'></span>";

  return (
    "<table class='tableau-fiche tableau-rida-editable" + (ridaFicheSansModif ? " rida-sans-modif" : "") + "'>" +
    "<colgroup>" + col("RIDA") + col("Porteur") + col("Impliques") + col("Pour_le") + col("Fait_le") + col("Date_de_modification") + "<col><col style='width:60px;'></colgroup>" +
    "<thead><tr><th data-col-rida-w='RIDA'>RIDA" + poignee + "</th><th data-col-rida-w='Porteur'>Porteur" + poignee + "</th>" +
    "<th data-col-rida-w='Impliques' title='Personnes impliquées par la ligne'>Impliqués" + poignee + "</th>" +
    "<th data-col-rida='Pour_le' data-col-rida-w='Pour_le' class='rida-th-triable'>Pour le <span class='fleche-rida'></span>" + poignee + "</th>" +
    "<th data-col-rida-w='Fait_le'>Fait le" + poignee + "</th>" +
    "<th data-col-rida-w='Date_de_modification'><span class='rida-masquer-modif icone-masquer-colonne' title='Masquer la colonne « Modifié le »'>✕</span> Modifié le" + poignee + "</th>" +
    "<th>Description</th><th></th></tr></thead>" +
    "<tbody id='rida-tbody'>" + lignesHtml + "</tbody>" +
    "</table>" +
    "<button id='btn-ajouter-rida' class='btn-ajouter-rida' type='button'>+ Ajouter une ligne RIDA</button>" +
    "<button type='button' class='btn-afficher-modif-rida btn-secondaire' style='" + (ridaFicheSansModif ? "" : "display:none;") + "margin-left:8px;' title='Réafficher la colonne « Modifié le »'>Afficher « Modifié le »</button>" +
    "<span class='msg-sauvegarde' id='msg-rida'></span>"
  );
}

// ===================== Duplicates (v0.238) =====================
// « Duplicate » n'est plus un statut ni une action de la fiche : c'est un statut de clôture (catégorie « ignoré » dans les statistiques).
// La colonne Duplicate_de (Ref:Emergence, v0.186) n'est plus éditée ; elle reste lue pour l'aperçu des demandes qui en ont encore une.
const COLONNE_DUPLICATE = "Duplicate_de";
function idDuplicateDe(l) { const v = l && l[COLONNE_DUPLICATE]; return typeof v === "number" && v > 0 ? v : null; }

// --- Fiche détaillée ---
// ===================== Aperçu (volet de synthèse) et exports PDF / Markdown (v0.173) =====================
// Clic sur une ligne de la liste : aperçu en lecture seule sous la liste (volet inspiré de la vue Synthèse).
// Double-clic, bouton « Ouvrir la fiche » ou tout lien vers une demande : fiche complète, la liste est alors masquée.

function personnesTexte(v) {
  if (Array.isArray(v) && v[0] === "L") return nomActeur(v);
  if (typeof v === "number") return nomActeurParId(v);
  return v == null ? "" : String(v).trim();
}
function lienifierApercu(t) { return escapeHtml(t).replace(/(https?:\/\/[^\s<]+)/g, "<a href='$1' target='_blank' rel='noopener'>lien</a>"); }
function texteChamp(l, c) { const v = l[c]; return typeof v === "string" ? v.trim() : (v == null ? "" : String(v)); }
function ridaPourApercu(ligne) {
  const dr = r => (typeof r.Fait_le === "number" && r.Fait_le) ? r.Fait_le : (Number(r.Pour_le) || 0);
  const lies = ridaToutes.filter(r => idDepuisRef(r.ID2) === ligne.id && !(r.RIDA === "I" && REGEX_LIGNE_JOURNAL.test(String(r.Description || ""))));
  const ouvertes = lies.filter(r => r.RIDA === "A" && !r.Fait_le && typeof r.Pour_le === "number").sort((a, b) => a.Pour_le - b.Pour_le);
  const autres = lies.filter(r => !ouvertes.includes(r)).sort((a, b) => (dr(b) - dr(a)) || (b.id - a.id));
  return ouvertes.concat(autres);
}
// Zones de l'aperçu : toutes modifiables d'un clic (data-ap-*) ; l'enregistrement passe par enregistrerChampListe.
function zoneApercu(l, champ, titre, existeSeulementSiColonne) {
  if (existeSeulementSiColonne && !(champ in l)) return "";
  const t = texteChamp(l, champ);
  return "<div class='ap-zone ap-editable' data-ap-champ='" + champ + "' data-ap-type='texte' title='Cliquer pour modifier'>" + (titre ? "<span class='ap-zt'>" + escapeHtml(titre) + "</span>" : "") +
    (t ? "<p class='ap-texte ap-clamp'>" + lienifierApercu(t) + "</p>" : "<p class='ap-vide'>—</p>") + "</div>";
}
function chipsApercu(l, cls) { return l.length ? "<div class='ap-chips'>" + l.map(x => "<span class='ap-chip " + (cls || "") + "'>" + escapeHtml(x) + "</span>").join("") + "</div>" : ""; }
function kvApercu(k, v, edit) { // edit = { type, champ } ou null
  const att = edit ? " ap-editable' data-ap-type='" + edit.type + "' data-ap-champ='" + (edit.champ || "") + "' title='Cliquer pour modifier" : "";
  return "<div class='ap-kv'><span>" + escapeHtml(k) + "</span><span class='ap-v" + att + "'>" + (v || "<span class='ap-vide'>—</span>") + "</span></div>";
}
// Jalons = les mêmes dates, avec les mêmes noms que dans la fiche de la demande.
const JALONS_APERCU = [
  { lib: "Date d'entrée", col: "Date_de_soumission" }, { lib: "Proposition", col: "Date_Proposition" }, { lib: "GO/NOGO", col: "Date_Go_NoGo_SDID" }, { lib: "1er atelier", col: null },
  { lib: "MVP prévu", col: "Date_MVP_previsionnelle" }, { lib: "MVP réalisé", col: "Date_MVP_realisee" }, { lib: "Clôture", col: "Date_de_cloture" }
];
function serpentinApercu(d, lectureSeule) {
  // 7 jalons en serpentin : 4 sur la première ligne (gauche → droite), 3 sur la seconde (droite → gauche)
  const PAS = 72, X = [40, 40 + PAS, 40 + 2 * PAS, 40 + 3 * PAS], P = [[X[0], 5], [X[1], 5], [X[2], 5], [X[3], 5], [X[3], 60], [X[2], 60], [X[1], 60]];
  const dates = JALONS_APERCU.map(j => j.col ? ((typeof d[j.col] === "number" && d[j.col]) ? d[j.col] : 0) : (datePremierAtelier(d.id) || 0));
  let dernier = -1; dates.forEach((v, i) => { if (v) dernier = i; });
  const on = i => i <= dernier ? " on" : "";
  let h = "<div class='ap-serp'>";
  h += [1, 2, 3].map(k => "<span class='ap-tr" + on(k) + "' style='left:" + X[k - 1] + "px;top:9px;width:" + PAS + "px'></span>").join("");
  h += "<span class='ap-virage" + on(4) + "' style='left:" + X[3] + "px'></span>";
  h += [5, 6].map(k => "<span class='ap-tr" + on(k) + "' style='left:" + X[6 - k + 1] + "px;top:64px;width:" + PAS + "px'></span>").join("");
  JALONS_APERCU.forEach((j, i) => {
    const edit = (j.col && lectureSeule) ? "' title='Modifiable dans le bandeau de la fiche" : j.col ? " ap-editable' data-ap-type='date' data-ap-champ='" + j.col + "' title='Cliquer pour modifier" : "' title='Calculé d\\'après les lignes RIDA « atelier » (texte « tenue d\\'un atelier » ou flag 🛠️)";
    h += "<span class='ap-pt" + (dates[i] ? " on" : "") + "' style='left:" + (P[i][0] - 5) + "px;top:" + P[i][1] + "px'></span>";
    h += "<span class='ap-et' style='left:" + (P[i][0] - PAS / 2) + "px;top:" + (P[i][1] + 14) + "px;width:" + PAS + "px'>" + escapeHtml(j.lib) + "<b class='ap-v" + edit + "'>" + (formaterDate(dates[i]) || "—") + "</b></span>";
  });
  return h + "</div>";
}
const AP_MAX_RIDA = 6;
function ligneSuiviApercu(r) {
  const auj = Math.floor(Date.UTC(new Date().getFullYear(), new Date().getMonth(), new Date().getDate()) / 1000);
  const ouverte = r.RIDA === "A" && !r.Fait_le && typeof r.Pour_le === "number";
  const retard = ouverte && r.Pour_le < auj, proche = ouverte && !retard && r.Pour_le <= auj + 7 * 86400;
  const date = ouverte || !r.Fait_le ? r.Pour_le : r.Fait_le;
  const desc = texteChamp(r, "Description"), qui = personnesTexte(r.Porteur);
  return "<div class='ap-rl' title=\"" + escapeHtml((desc || "") + (qui ? " — " + qui : "")) + "\"><span class='ap-type" + (retard ? " retard" : proche ? " proche" : "") + "'>" + escapeHtml(r.RIDA || "?") + "</span>" +
    "<span class='ap-date" + (retard ? " retard" : "") + "'>" + (formaterDate(date) || "—") + "</span>" +
    "<span class='ap-rl-desc'>" + (desc ? escapeHtml(desc) : "<span class='ap-vide'>(sans description)</span>") + "</span>" +
    "<span class='ap-qui'>" + escapeHtml(qui) + (retard ? "<span class='ap-etat retard'>En retard</span>" : proche ? "<span class='ap-etat proche'>7 j</span>" : "") + "</span></div>";
}
function boutonsExportHtml(id, cls) {
  return "<button type='button' class='" + cls + "' data-export='ppt' data-id='" + id + "' title='Générer la diapo PowerPoint de cette fiche'>PPT</button>" +
    "<button type='button' class='" + cls + "' data-export='pdf' data-id='" + id + "' title='Exporter le dossier complet de cette fiche en PDF'>PDF</button>" +
    "<button type='button' class='" + cls + "' data-export='md' data-id='" + id + "' title='Exporter le dossier complet de cette fiche en Markdown'>MD</button>";
}
function afficherApercu(ligne) {
  const v = document.getElementById("apercu-container");
  if (!v) return;
  ajusterHauteurListe(); majBoutonApercu();
  if (!apercuActif) { v.style.display = "none"; v.innerHTML = ""; return; }
  const d = ligne, toutes = ridaPourApercu(d), rida = toutes.slice(0, AP_MAX_RIDA);
  const nature = "<div class='ap-editable' data-ap-type='typologie' title='Cliquer pour modifier les points de douleurs'>" + (chipsApercu(typologiesDeLigne(d)) || "<span class='ap-vide'>Points de douleurs —</span>") + "</div>" +
    zoneApercu(d, "Perimetre_d_impact2", "Périmètre d’impact", true) + zoneApercu(d, "Causes_racines_de_l_irritant", "Causes racines", true);
  const reform = zoneApercu(d, "Synthese_reformulation_de_l_irritant_et_etat_de_son_traitement", "", true);
  const offres = "<div class='ap-editable' data-ap-type='os' title='Cliquer pour modifier les offres &amp; services proposés'>" + (chipsApercu(osDeLigne(d), "vert") || "<span class='ap-vide'>Offres &amp; services —</span>") + "</div>";
  const solution = offres + zoneApercu(d, "Piste_de_communs", "Piste de communs", true) + zoneApercu(d, "Detail_de_la_demande", "Détail de la demande", true);
  const pp = nettoyerIdsActeurs(refListVersIds(d.Parties_prenantes_concernees).map(Number)).map(ligneActeur);
  const ds = texteChamp(d, "Lien_vers_fiche_DS");
  const plus = toutes.length - rida.length;
  v.setAttribute("data-id", d.id);
  v.innerHTML =
    "<div class='ap-tete'><span class='ap-ref'>" + escapeHtml(refDemande(d.id)) + "</span>" +
      "<h2 class='ap-editable' data-ap-type='ligne' data-ap-champ='Titre' title='Cliquer pour modifier le titre'>" + (texteChamp(d, "Titre") ? escapeHtml(texteChamp(d, "Titre")) : "(sans titre)") + "</h2>" +
      "<span class='ap-badge ap-editable' data-ap-type='statut' title='Cliquer pour changer le statut'>" + escapeHtml(d.Statut || "Statut ?") + "</span>" +
      etatsApercuHtml(d) +
      "<span class='ap-badge prio ap-editable' data-ap-type='priorite' style='" + (d.Priorite ? "background:" + fondPriorite(couleurPriorite(d.Priorite)) + ";color:" + couleurPriorite(d.Priorite) + ";border:1px solid " + couleurPriorite(d.Priorite) + ";" : "") + "' title='Cliquer pour changer la priorité'>" + escapeHtml(d.Priorite ? codePriorite(d.Priorite) : "P ?") + "</span>" +
      "<span class='ap-droite'>" + boutonsExportHtml(d.id, "ap-btn-exp") +
      "<button type='button' class='ap-btn' data-action='ouvrir-fiche' data-id='" + d.id + "'>Ouvrir la fiche ↗</button>" +
      "<button type='button' class='ap-x' data-action='fermer-apercu' title='Masquer l’aperçu' aria-label='Masquer l’aperçu'>✕</button></span></div>" +
    "<div class='ap-corps'><div class='ap-rangee'>" +
      "<div class='ap-bloc' style='flex:1.25 1 250px'><h3><em>1</em>Demande initiale</h3>" + zoneApercu(d, "Objet_de_la_demande", "", false) + "</div>" +
      "<div class='ap-bloc' style='flex:1 1 230px'><h3><em>2</em>Nature de la problématique</h3>" + nature + "</div>" +
      "<div class='ap-bloc' style='flex:1 1 220px'><h3><em>3</em>Problématique retravaillée</h3>" + reform + "</div>" +
      "<div class='ap-bloc' style='flex:1 1 210px'><h3><em>4</em>Solution proposée</h3>" + solution + "</div>" +
      ("Gains_esperes" in d ? "<div class='ap-bloc' style='flex:.8 1 170px'><h3><em>5</em>Gains espérés</h3>" + zoneApercu(d, "Gains_esperes", "", false) + "</div>" : "") +
    "</div><div class='ap-rangee ap-pilotage'>" +
      "<div class='ap-bloc' style='flex:0 0 300px'><h3>Jalons et moyens</h3>" + serpentinApercu(d) +
        zoneApercu(d, "Moyens_engages", "Moyens engagés", true) + zoneApercu(d, "Contributeurs_SDID", "Contributeurs SDID", true) + "</div>" +
      "<div class='ap-bloc' style='flex:999 1 380px'><h3>Suivi · RIDA, " + toutes.length + " ligne" + (toutes.length > 1 ? "s" : "") + "</h3>" +
        (rida.length ? rida.map(ligneSuiviApercu).join("") : "<p class='ap-vide'>Aucune ligne de suivi</p>") +
        (plus > 0 ? "<button type='button' class='ap-suite' data-action='ouvrir-fiche' data-id='" + d.id + "'>+ " + plus + " autre" + (plus > 1 ? "s" : "") + " dans la fiche complète ↗</button>" : "") + "</div>" +
      "<div class='ap-bloc' style='flex:1 1 360px'><h3>Fiche</h3><div class='ap-fiche'>" +
        kvApercu("Organisation", escapeHtml(texteChamp(d, "Organisation")), { type: "ligne", champ: "Organisation" }) + kvApercu("Territoire", escapeHtml(texteChamp(d, "Territoire")), "Territoire" in d ? { type: "ligne", champ: "Territoire" } : null) +
        kvApercu("Demandeur", escapeHtml(personnesTexte(d.Sponsor)), { type: "sponsor", champ: "Sponsor" }) + kvApercu("Porteur", escapeHtml(personnesTexte(d.Porteurs)), { type: "ligne", champ: "Porteurs" }) +
        kvApercu("Parties prenantes", pp.map(escapeHtml).join(", "), { type: "pp" }) + kvApercu("Tags", chipsApercu(tagsDeLigne(d)), { type: "tag" }) + kvApercu("Offres & Services", chipsApercu(osDeLigne(d)), { type: "os" }) +
        (cleRefBrm(d) && refBrm(d) ? kvApercu("Ref BRM", escapeHtml(refBrm(d))) : "") +
        (ds ? kvApercu("Démarches simplifiées", /^https?:\/\//.test(ds) ? "<a href='" + escapeHtml(ds) + "' target='_blank' rel='noopener'>Ouvrir le dossier</a>" : escapeHtml(ds)) : "") +
        (idDuplicateDe(d) ? kvApercu("Duplicate de", escapeHtml(refDemande(idDuplicateDe(d)) + " — " + titreDemande(idDuplicateDe(d)))) : "") + kvApercu("Modifié le", escapeHtml(formaterDate(d.Date_de_modification))) +
      "</div></div></div></div>";
  v.style.display = "";
  if (document.scrollingElement) document.scrollingElement.scrollTop = 0;
  // Hauteur = celle du contenu (pas de défilement) ; plafonnée à l'espace restant sous la liste.
  v.style.height = "auto"; v.style.maxHeight = Math.max(220, window.innerHeight - v.getBoundingClientRect().top - 6) + "px";
}

// --- Édition d'un clic dans l'aperçu ---
function terminerEditionApercu() { const l = lignesEmergence.find(x => x.id === ligneSelectionneeId); if (l && modeApercu) afficherApercu(l); }
document.addEventListener("click", (e) => {
  const el = e.target.closest && e.target.closest("#apercu-container .ap-editable");
  if (!el || el.classList.contains("ap-en-edition") || e.target.closest("a")) return;
  const v = document.getElementById("apercu-container"), id = parseInt(v.getAttribute("data-id"), 10);
  const ligne = lignesEmergence.find(l => l.id === id);
  if (!ligne) return;
  const type = el.getAttribute("data-ap-type"), champ = el.getAttribute("data-ap-champ");
  if (type === "pp") { ouvrirPopupPartiesPrenantesListe(el, id); return; }
  if (type === "typologie") { ouvrirPopupTypologie(el, id); return; }
  if (type === "tag") { ouvrirPopupTags(el, id); return; }
  if (type === "os") { ouvrirPopupOs(el, id); return; }
  if (type === "statut") { ouvrirPopupStatutListe(el, id); return; }
  let champEff = champ, init, input;
  let fini = false;
  const finir = (valeur, change) => { if (fini) return; fini = true; if (!change) { terminerEditionApercu(); return; } enregistrerChampListe(id, champEff, valeur); };
  if (type === "priorite") {
    champEff = "Priorite"; init = ligne.Priorite || "";
    const choix = choixPriorite(); if (init && !choix.includes(init)) choix.push(init);
    input = document.createElement("select");
    input.innerHTML = "<option value=''>—</option>" + choix.map(c => "<option value=\"" + escapeHtml(c) + "\"" + (c === init ? " selected" : "") + ">" + escapeHtml(c) + "</option>").join("");
    input.addEventListener("change", () => finir(input.value || null, input.value !== init));
    input.addEventListener("blur", () => finir(null, false));
  } else if (type === "date") {
    init = dateEpochVersInput(ligne[champ]); input = document.createElement("input"); input.type = "date"; input.value = init;
    input.addEventListener("change", () => finir(inputVersDateEpoch(input.value), input.value !== init));
    input.addEventListener("blur", () => finir(null, false));
  } else if (type === "texte") {
    init = texteChamp(ligne, champ); input = document.createElement("textarea"); input.value = init; input.rows = 5;
    input.addEventListener("blur", () => { const t = input.value.replace(/\s+$/, ""); finir(t, t !== init); });
    input.addEventListener("keydown", (ev) => { if (ev.key === "Escape") finir(null, false); });
  } else { // ligne (Titre, Organisation, Territoire, Porteurs) ou sponsor (référence à un acteur)
    init = type === "sponsor" ? nomActeur(ligne.Sponsor) : texteChamp(ligne, champ);
    input = document.createElement("input"); input.type = "text"; input.value = init;
    if (type === "sponsor" || champ === "Porteurs") { assurerDatalistActeursListe(); input.setAttribute("list", "datalist-liste-acteurs"); }
    const valider = () => {
      const t = input.value.trim();
      if (t === init) { finir(null, false); return; }
      const cand = acteursTriesParNom.find(a => normaliserTexteRecherche(a.label) === normaliserTexteRecherche(t));
      if (type === "sponsor") {
        if (!t) { finir(null, true); return; }
        if (!cand) { fini = true; alert("Aucun acteur ne correspond à « " + t + " »."); terminerEditionApercu(); return; }
        finir(cand.id, true);
      } else if (champ === "Porteurs") finir(t ? (cand ? cand.label : t) : null, true);
      else finir(t, true);
    };
    input.addEventListener("keydown", (ev) => { if (ev.key === "Enter") valider(); else if (ev.key === "Escape") finir(null, false); });
    input.addEventListener("blur", valider);
  }
  input.className = "ap-input";
  if (champ === "Titre") input.maxLength = LIMITE_TITRE; else if (champ === "Objet_de_la_demande") input.maxLength = LIMITE_OBJET;
  el.classList.add("ap-en-edition");
  el.innerHTML = ""; el.appendChild(input);
  input.addEventListener("click", (ev) => ev.stopPropagation());
  input.focus();
  if (input.tagName === "INPUT" && input.type === "text") input.select();
  if (input.tagName === "SELECT") { try { input.showPicker(); } catch (err) { /* non supporté */ } }
});

// Liste de hauteur fixe au-dessus de l'aperçu (défilement interne) ; pleine hauteur quand l'aperçu est masqué.
function ajusterHauteurListe() {
  const cl = document.getElementById("conteneur-liste");
  if (!cl) return;
  cl.style.height = apercuActif ? Math.max(150, Math.round(window.innerHeight * 0.36)) + "px" : Math.max(150, window.innerHeight - 110) + "px";
}
function masquerApercuVolet() {
  const v = document.getElementById("apercu-container");
  if (v) { v.style.display = "none"; v.innerHTML = ""; }
}
function majBoutonApercu() { const i = document.getElementById("poignee-icone"); if (i && modeApercu) i.textContent = apercuActif ? "▼" : "▲"; }
// La poignée sous la liste masque / démasque l'aperçu (liste en mode aperçu) ; la liste n'est jamais masquée par elle.
function basculerApercu() {
  apercuActif = !apercuActif; majBoutonApercu(); ajusterHauteurListe();
  const l = lignesEmergence.find(x => x.id === ligneSelectionneeId);
  if (apercuActif && l) afficherApercu(l); else masquerApercuVolet();
}
// Retour à la liste (poignée) : la fiche complète est refermée, la demande courante repasse en aperçu.
function auRetourListe() {
  modeApercu = true; majBoutonApercu();
  const bar = document.getElementById("barre-redimension"); if (bar) bar.style.display = "";
  const f = document.getElementById("fiche-container"); if (f) f.innerHTML = "";
  const l = lignesEmergence.find(x => x.id === ligneSelectionneeId);
  if (l) afficherApercu(l);
}
function auMasquageListe() { masquerApercuVolet(); const bar = document.getElementById("barre-redimension"); if (bar) bar.style.display = "none"; }

document.addEventListener("click", (e) => {
  const o = e.target.closest && e.target.closest("[data-action='ouvrir-fiche']");
  if (o) { e.stopPropagation(); selectionnerLigne(parseInt(o.getAttribute("data-id"), 10)); return; }
  if (e.target.closest && e.target.closest("[data-action='fermer-apercu']")) { basculerApercu(); return; }
  const x = e.target.closest && e.target.closest("[data-export]");
  if (x) { e.stopPropagation(); exporterDossier(x.getAttribute("data-export"), parseInt(x.getAttribute("data-id"), 10), x); }
});


// --- Export du dossier complet d'une demande (PDF / Markdown) ---
function emojiFlagsVersTexte(t) { // PDF : les flags (émoticônes) deviennent « [libellé] » ; les autres émoticônes sont retirées
  let s = String(t || "");
  flagsRida().forEach(f => { s = s.split(f.emoji).join("[" + (f.label || "flag") + "]"); });
  return s;
}
async function collecterDossier(ligne) {
  const dt = (c) => formaterDate(ligne[c]);
  const champs = [
    ["Statut", ligne.Statut], ["Priorité", ligne.Priorite], ["Organisation", ligne.Organisation], ["Territoire", ligne.Territoire],
    ["Demandeur", personnesTexte(ligne.Sponsor)], ["Porteurs", personnesTexte(ligne.Porteurs)],
    ["Parties prenantes", nettoyerIdsActeurs(refListVersIds(ligne.Parties_prenantes_concernees).map(Number)).map(ligneActeur).join(" ; ")],
    ["Points de douleurs", typologiesDeLigne(ligne).join(", ")], ["Tags", tagsDeLigne(ligne).join(", ")], ["Offres & Services", osDeLigne(ligne).join(", ")],
    ["Ref BRM", cleRefBrm(ligne) ? refBrm(ligne) : ""], ["Lien fiche DS", ligne.Lien_vers_fiche_DS], ["Vecteur de remontée terrain", ligne.Vecteur_de_remontee_terrain],
    ["Demandeurs", ligne.Nom_Prenom_demandeurs], ["Orientation", ligne.Orientation], ["Problématique transverse", ligne.Problematique_transverse],
    ["Politique publique concernée", Array.isArray(ligne.Politique_Publique_concernee) ? ligne.Politique_Publique_concernee.filter(x => x !== "L").join(", ") : ligne.Politique_Publique_concernee],
    ["Date d'entrée", dt("Date_de_soumission")], ["Proposition", dt("Date_Proposition")], ["GO/NOGO", dt("Date_Go_NoGo_SDID")], ["MVP prévu", dt("Date_MVP_previsionnelle")], ["MVP réalisé", dt("Date_MVP_realisee")],
    ["En instruction", dt("Date_instruction")], ["Expérimentation", dt("Date_experimentation")], ["Réorientation proposée", dt("Date_reorientation")],
    ["Clôture", dt("Date_de_cloture")], ["Modifiée le", dt("Date_de_modification")]
  ].map(([k, v]) => [k, v == null ? "" : String(v).trim()]).filter(([, v]) => v);
  const sections = [
    ["Objet de la demande", "Objet_de_la_demande"], ["Détail de la demande", "Detail_de_la_demande"], ["Synthèse de la demande", "Synthese_de_la_demande"],
    ["Synthèse reformulation", "Synthese_reformulation_de_l_irritant_et_etat_de_son_traitement"], ["Périmètre d'impact", "Perimetre_d_impact2"],
    ["Causes racines de l'irritant", "Causes_racines_de_l_irritant"], ["Piste de communs", "Piste_de_communs"], ["Gains espérés", "Gains_esperes"],
    ["Moyens engagés", "Moyens_engages"], ["Contributeurs SDID", "Contributeurs_SDID"], ["Main courante", "Main_courante"]
  ].map(([t, c]) => [t, texteChamp(ligne, c)]).filter(([, v]) => v);
  const rida = ridaToutes.filter(r => idDepuisRef(r.ID2) === ligne.id).sort((a, b) => (Number(a.Pour_le) || 0) - (Number(b.Pour_le) || 0) || a.id - b.id).map(r => ({
    type: r.RIDA || "?", pour: formaterDate(r.Pour_le), fait: formaterDate(r.Fait_le), porteur: personnesTexte(r.Porteur),
    participants: Array.isArray(r.Participants) ? nomActeur(r.Participants) : "", description: String(r.Description || "").trim()
  }));
  let messages = [];
  try {
    if (!messagesCharges && !messagesErreur) await chargerMessages();
    messages = messagesBrut.filter(m => m.demandes.includes(ligne.id)).sort((a, b) => a.recu - b.recu).map(m => ({
      date: dateMessage(m.recu), sens: m.sens === "sortant" ? "Envoyé" : "Reçu", expediteur: m.expediteur, destinataires: m.destinataires, sujet: m.sujet, contenu: String(m.message || "").replace(/<[^>]+>/g, " ").replace(/[ \t]+/g, " ").trim()
    }));
  } catch (e) { messages = []; }
  return { id: ligne.id, ref: refDemande(ligne.id), titre: texteChamp(ligne, "Titre") || "(sans titre)", champs, sections, rida, messages };
}
function dossierVersMarkdown(D) {
  const L = [];
  L.push("# " + D.ref + " — " + D.titre, "", "_Dossier exporté le " + formaterDate(Math.floor(Date.now() / 1000)) + "_", "");
  if (D.champs.length) { L.push("## Fiche", ""); D.champs.forEach(([k, v]) => L.push("- **" + k + "** : " + v.replace(/\n+/g, " "))); L.push(""); }
  D.sections.forEach(([t, v]) => L.push("## " + t, "", v, ""));
  L.push("## Suivi RIDA (" + D.rida.length + ")", "");
  if (!D.rida.length) L.push("_Aucune ligne._", "");
  D.rida.forEach(r => L.push("- **[" + r.type + "]** pour le " + (r.pour || "—") + (r.fait ? ", fait le " + r.fait : "") + (r.porteur ? " — " + r.porteur : "") + (r.participants ? " (avec " + r.participants + ")" : "") + " : " + r.description.replace(/\n+/g, " ")));
  if (D.rida.length) L.push("");
  if (D.messages.length) {
    L.push("## Messages liés (" + D.messages.length + ")", "");
    D.messages.forEach(m => { L.push("### " + m.date + " — " + m.sens + " : " + (m.sujet || "(sans sujet)"), "", "De : " + m.expediteur + "  ", "À : " + m.destinataires, "", m.contenu.split("\n").map(x => "> " + x).join("\n"), ""); });
  }
  return L.join("\n");
}
// Mini-générateur PDF (texte, Helvetica / Helvetica-Bold, A4, encodage WinAnsi) — sans bibliothèque.
const PDF_LARGEURS = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const PDF_CP1252 = { "€": 128, "‚": 130, "ƒ": 131, "„": 132, "…": 133, "†": 134, "‡": 135, "ˆ": 136, "‰": 137, "Š": 138, "‹": 139, "Œ": 140, "Ž": 142, "‘": 145, "’": 146, "“": 147, "”": 148, "•": 149, "–": 150, "—": 151, "˜": 152, "™": 153, "š": 154, "›": 155, "œ": 156, "ž": 158, "Ÿ": 159 };
function pdfCodes(t) {
  const out = [];
  for (const ch of String(t).normalize("NFC")) {
    const c = ch.codePointAt(0);
    if (ch === "→") out.push(45, 62);
    else if (ch === " " || ch === " ") out.push(32);
    else if (c === 9) out.push(32, 32);
    else if (c >= 32 && c <= 126) out.push(c);
    else if (c >= 160 && c <= 255) out.push(c);
    else if (PDF_CP1252[ch]) out.push(PDF_CP1252[ch]);
    else if (c > 255 && !/[‍️]/.test(ch) && c < 0x2000) out.push(63); // autres caractères : « ? » ; émoticônes ignorées
  }
  return out;
}
function pdfLargeur(codes, taille, gras) { let w = 0; codes.forEach(c => { w += (c >= 32 && c <= 126 ? PDF_LARGEURS[c - 32] : 556); }); return w * taille / 1000 * (gras ? 1.06 : 1); }
function pdfEchapper(codes) { return codes.map(c => c === 40 || c === 92 || c === 41 ? "\\" + String.fromCharCode(c) : (c > 126 ? "\\" + c.toString(8).padStart(3, "0") : String.fromCharCode(c))).join(""); }
function pdfEnvelopper(texte, taille, gras, largeurMax) {
  const lignes = [];
  String(texte).split(/\r?\n/).forEach(para => {
    const mots = para.split(/(\s+)/).filter(x => x !== "");
    let cur = [];
    mots.forEach(mot => {
      const codes = pdfCodes(mot);
      if (!codes.length) return;
      if (cur.length && pdfLargeur(cur.concat(codes), taille, gras) > largeurMax && !/^\s+$/.test(mot)) { lignes.push(cur); cur = codes; }
      else cur = cur.concat(codes);
      while (pdfLargeur(cur, taille, gras) > largeurMax && cur.length > 1) { // mot plus large que la ligne
        let n = cur.length - 1; while (n > 1 && pdfLargeur(cur.slice(0, n), taille, gras) > largeurMax) n--;
        lignes.push(cur.slice(0, n)); cur = cur.slice(n);
      }
    });
    lignes.push(cur);
  });
  return lignes;
}
function dossierVersPdf(D) {
  const W = 595, H = 842, M = 50, UTILE = W - 2 * M;
  const pages = []; let flux = [], y = H - M;
  const nouvellePage = () => { pages.push(flux.join("\n")); flux = []; y = H - M; };
  const ecrire = (texte, taille, gras, retrait, couleur) => {
    pdfEnvelopper(emojiFlagsVersTexte(texte), taille, gras, UTILE - (retrait || 0)).forEach(codes => {
      if (y - taille * 1.3 < M) nouvellePage();
      y -= taille * 1.3;
      if (codes.length) flux.push((couleur || "0.12 0.14 0.2") + " rg BT /" + (gras ? "F2" : "F1") + " " + taille + " Tf " + (M + (retrait || 0)) + " " + y.toFixed(1) + " Td (" + pdfEchapper(codes) + ") Tj ET");
    });
  };
  const espace = (n) => { y -= n; };
  const titre = (t) => { if (y - 40 < M) nouvellePage(); espace(10); ecrire(t, 12, true, 0, "0.1 0.2 0.5"); flux.push("0.1 0.2 0.5 RG " + M + " " + (y - 3).toFixed(1) + " m " + (W - M) + " " + (y - 3).toFixed(1) + " l 0.5 w S"); espace(4); };
  ecrire(D.ref, 10, false, 0, "0.4 0.4 0.4");
  ecrire(D.titre, 17, true);
  ecrire("Dossier exporté le " + formaterDate(Math.floor(Date.now() / 1000)), 9, false, 0, "0.4 0.4 0.4");
  if (D.champs.length) { titre("Fiche"); D.champs.forEach(([k, v]) => ecrire(k + " : " + v.replace(/\n+/g, " "), 10, false)); }
  D.sections.forEach(([t, v]) => { titre(t); ecrire(v, 10, false); });
  titre("Suivi RIDA (" + D.rida.length + ")");
  if (!D.rida.length) ecrire("Aucune ligne.", 10, false);
  D.rida.forEach(r => { ecrire("[" + r.type + "]  pour le " + (r.pour || "-") + (r.fait ? "  -  fait le " + r.fait : "") + (r.porteur ? "  -  " + r.porteur : "") + (r.participants ? " (avec " + r.participants + ")" : ""), 9.5, true); ecrire(r.description || "(sans description)", 10, false, 14); espace(3); });
  if (D.messages.length) {
    titre("Messages liés (" + D.messages.length + ")");
    D.messages.forEach(m => { ecrire(m.date + "  -  " + m.sens + " : " + (m.sujet || "(sans sujet)"), 9.5, true); ecrire("De : " + m.expediteur + "   A : " + m.destinataires, 9, false, 14, "0.4 0.4 0.4"); ecrire(m.contenu, 9.5, false, 14); espace(4); });
  }
  pages.push(flux.join("\n"));
  // Objets : 1 catalogue, 2 pages, 3-4 polices, puis (contenu, page) par page
  const obj = []; const n = pages.length;
  obj[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  obj[2] = "<< /Type /Pages /Kids [" + pages.map((_, i) => (6 + 2 * i) + " 0 R").join(" ") + "] /Count " + n + " >>";
  obj[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
  obj[4] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>";
  obj[5] = "<< /Producer (Emergence) >>";
  pages.forEach((c, i) => {
    const flux2 = c + "\n0.5 g BT /F1 8 Tf " + (W / 2 - 20) + " 25 Td (Page " + (i + 1) + " / " + n + ") Tj ET";
    obj[7 + 2 * i] = "<< /Length " + flux2.length + " >>\nstream\n" + flux2 + "\nendstream";
    obj[6 + 2 * i] = "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + W + " " + H + "] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents " + (7 + 2 * i) + " 0 R >>";
  });
  let pdf = "%PDF-1.4\n"; const offs = [];
  for (let i = 1; i < obj.length; i++) { offs[i] = pdf.length; pdf += i + " 0 obj\n" + obj[i] + "\nendobj\n"; }
  const xref = pdf.length;
  pdf += "xref\n0 " + obj.length + "\n0000000000 65535 f \n" + offs.slice(1).map(o => String(o).padStart(10, "0") + " 00000 n ").join("\n") + "\ntrailer\n<< /Size " + obj.length + " /Root 1 0 R /Info 5 0 R >>\nstartxref\n" + xref + "\n%%EOF";
  const octets = new Uint8Array(pdf.length); for (let i = 0; i < pdf.length; i++) octets[i] = pdf.charCodeAt(i) & 255;
  return new Blob([octets], { type: "application/pdf" });
}
async function exporterDossier(type, id, bouton) {
  if (type === "ppt") { ouvrirModalePpt(id); return; }
  const ligne = lignesEmergence.find(l => l.id === id);
  if (!ligne) return;
  const ancien = bouton && bouton.textContent;
  if (bouton) { bouton.disabled = true; bouton.textContent = "…"; }
  try {
    const D = await collecterDossier(ligne);
    const base = D.ref + "_" + String(D.titre).replace(/[^\p{L}\p{N}]+/gu, "_").replace(/^_+|_+$/g, "").slice(0, 50);
    if (type === "pdf") telechargerBlob(dossierVersPdf(D), base + ".pdf");
    else telechargerBlob(new Blob([dossierVersMarkdown(D)], { type: "text/markdown;charset=utf-8" }), base + ".md");
  } catch (e) { console.error("Export du dossier impossible :", e); }
  finally { if (bouton) { bouton.disabled = false; bouton.textContent = ancien; } }
}

// Selon le mode : aperçu sous la liste, ou fiche complète.
// ----- Onglet « Pièces jointes » de la fiche (v1.22, tableau + type + ligne RIDA v1.23) -----
// Table Emergence_PJ (ID2 → demande, Titre, Lien = colonne Attachments, Type = colonne créée au besoin). Dépôt par l'API
// d'attachements du document Grist (même serveur que le document : jeton fourni par grist.docApi.getAccessToken, aucune adresse externe).
// Chaque dépôt ajoute à la demande UNE seule ligne RIDA (information) par jour, complétée si d'autres fichiers sont déposés le même jour.
const TABLE_PJ = "Emergence_PJ";
const PREFIXE_RIDA_PJ = "Pièces jointes ajoutées : ";
let pjEnAttente = [];   // { fichier, idPj, erreur, etat, termine } — fichiers choisis, pas encore envoyés
let pjEnvoiEnCours = false, pjDemandeId = null, pjMessage = { texte: "", erreur: false }, pjTypeSaisi = "", pjColonneTypeTentee = false, pjTypesConnus = [];
function pjTaille(o) { return o < 1024 ? o + " o" : o < 1048576 ? Math.round(o / 1024) + " Ko" : (o / 1048576).toFixed(1).replace(".", ",") + " Mo"; }
function pjDateHeure(t) { if (!t) return "—"; const d = new Date((t > 1e11 ? t : t * 1000)); return d.toLocaleDateString("fr-FR") + " " + d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }); }
function pjAfficherMessage(texte, erreur) { pjMessage = { texte: texte || "", erreur: !!erreur }; const m = document.getElementById("pj-msg"); if (m) { m.textContent = pjMessage.texte; m.className = "pj-msg" + (erreur ? " erreur" : ""); } }
async function pjLire(idDemande) {
  let t;
  try { t = await grist.docApi.fetchTable(TABLE_PJ); } catch (e) { return { absente: true, lignes: [] }; }
  if (!("Type" in t) && !pjColonneTypeTentee) { // colonne « Type » absente : créée une fois (texte libre)
    pjColonneTypeTentee = true;
    try { await grist.docApi.applyUserActions([["AddColumn", TABLE_PJ, "Type", { type: "Text", isFormula: false, label: "Type" }]]); t = await grist.docApi.fetchTable(TABLE_PJ); } catch (e) { console.error("Création de la colonne Type (Emergence_PJ) impossible :", e); }
  }
  pjColonneTypeAbsente = !("Type" in t);
  let meta = null;
  try { meta = await grist.docApi.fetchTable("_grist_Attachments"); } catch (e) { /* métadonnées illisibles : noms seulement */ }
  pjTypesConnus = Array.from(new Set((t.Type || []).map(x => String(x || "").trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b, "fr"));
  const lignes = [];
  (t.id || []).forEach((id, i) => {
    if (idDepuisRef(t.ID2 && t.ID2[i]) !== idDepuisRef(idDemande)) return;
    const liste = Array.isArray(t.Lien && t.Lien[i]) ? t.Lien[i].filter(x => typeof x === "number") : [];
    const fichiers = liste.map(att => { const k = meta ? meta.id.indexOf(att) : -1; return { att, nom: k >= 0 ? meta.fileName[k] : "fichier " + att, taille: k >= 0 ? meta.fileSize[k] : 0, date: k >= 0 ? meta.timeUploaded[k] : 0 }; });
    lignes.push({ id, titre: t.Titre ? t.Titre[i] : "", type: t.Type ? String(t.Type[i] || "") : "", sansType: !t.Type, fichiers });
  });
  lignes.sort((a, b) => ((b.fichiers[0] && b.fichiers[0].date) || 0) - ((a.fichiers[0] && a.fichiers[0].date) || 0) || b.id - a.id);
  return { absente: false, lignes };
}
async function rafraichirOngletPj() {
  const zone = document.getElementById("fiche-pj"); if (!zone) return;
  const id = ligneSelectionneeId;
  if (pjDemandeId !== id) { pjEnAttente = []; pjDemandeId = id; pjMessage = { texte: "", erreur: false }; }
  const { absente, lignes } = await pjLire(id);
  if (id !== ligneSelectionneeId || !document.getElementById("fiche-pj")) return;
  const btnTab = document.getElementById("tab-btn-pj-fiche"); if (btnTab) btnTab.textContent = "Pièces jointes" + (lignes.length ? " (" + lignes.length + ")" : "");
  if (absente) {
    zone.innerHTML = "<div class='pj-aide'>La table <b>" + TABLE_PJ + "</b> n'existe pas dans ce document. <button type='button' id='pj-creer-table' class='btn-secondaire'>Créer la table</button><span id='pj-msg' class='pj-msg'></span></div>";
    document.getElementById("pj-creer-table").addEventListener("click", async (e) => {
      e.target.disabled = true;
      try { await grist.docApi.applyUserActions([["AddTable", TABLE_PJ, [{ id: "ID2", type: "Ref:Emergence", label: "ID" }, { id: "Titre", type: "Text" }, { id: "Lien", type: "Attachments" }, { id: "Type", type: "Text" }]]]); pjColonneTypeTentee = true; rafraichirOngletPj(); }
      catch (err) { e.target.disabled = false; pjAfficherMessage("Création impossible : " + err.message, true); }
    });
    return;
  }
  const listeTypes = "<datalist id='pj-types'>" + pjTypesConnus.map(t => "<option value=\"" + escapeHtml(t) + "\"></option>").join("") + "</datalist>";
  const att = pjEnAttente.map((f, i) => "<div class='pj-att-ligne'><span>" + escapeHtml(f.fichier.name) + " <i>· " + pjTaille(f.fichier.size) + "</i></span><span class='pj-att-etat" + (f.erreur ? " erreur" : "") + "'>" + escapeHtml(f.erreur || f.etat || "") + "</span>" +
    "<button type='button' class='pj-retirer' data-pj-retirer='" + i + "' title='Retirer' " + (pjEnvoiEnCours ? "disabled" : "") + ">✕</button></div>").join("");
  const lignesHtml = lignes.map(l => {
    const f = l.fichiers[0];
    return "<tr data-pj='" + l.id + "'><td class='pj-date'>" + escapeHtml(pjDateHeure(f && f.date)) + "</td>" +
      "<td>" + (f ? "<a class='pj-ouvrir' href='#' data-att='" + f.att + "' title='Ouvrir / télécharger'>" + escapeHtml(f.nom) + "</a> <span class='pj-taille'>" + pjTaille(f.taille) + "</span>" : "<i>fichier absent</i>") + "</td>" +
      "<td>" + (l.sansType ? "—" : "<input type='text' class='pj-type' data-pj-type='" + l.id + "' list='pj-types' maxlength='60' value=\"" + escapeHtml(l.type) + "\" placeholder='—' title='Type de la pièce (Entrée pour valider)'>") + "</td>" +
      "<td class='pj-col-act'><button type='button' class='pj-suppr' data-pj-suppr='" + l.id + "' title='Supprimer cette pièce jointe'>🗑</button></td></tr>";
  }).join("");
  zone.innerHTML = listeTypes + "<div class='pj-depot'><label class='pj-zone' id='pj-zone'><input type='file' id='pj-fichiers' multiple><strong>Choisir des fichiers</strong> ou les déposer ici</label>" +
    "<div class='pj-type-envoi'><label>Type <input type='text' id='pj-type-saisi' list='pj-types' maxlength='60' placeholder='ex. Cadrage, Compte rendu…' value=\"" + escapeHtml(pjTypeSaisi) + "\" " + (pjEnvoiEnCours ? "disabled" : "") + "></label>" +
    (att ? "<button type='button' id='pj-envoyer' class='btn-secondaire' " + (pjEnvoiEnCours ? "disabled" : "") + ">⬆ Envoyer (" + pjEnAttente.length + ")</button>" : "") + "<span id='pj-msg' class='pj-msg" + (pjMessage.erreur ? " erreur" : "") + "'>" + escapeHtml(pjMessage.texte) + "</span></div>" +
    (att ? "<div class='pj-att'>" + att + "</div>" : "") + "</div>" +
    (lignes.length ? "<table class='pj-table'><thead><tr><th>Date d'upload</th><th>Nom du fichier</th><th>Type</th><th></th></tr></thead><tbody>" + lignesHtml + "</tbody></table>" : "<div class='pj-vide'>Aucune pièce jointe.</div>");
}
function pjAjouter(liste) {
  if (pjEnvoiEnCours) return;
  Array.from(liste || []).forEach(fichier => pjEnAttente.push({ fichier, erreur: "", etat: "" }));
  pjAfficherMessage("");
  rafraichirOngletPj();
}
async function pjTeleverser(fichier) {
  const acces = await grist.docApi.getAccessToken({ readOnly: false });
  const donnees = new FormData(); donnees.append("upload", fichier, fichier.name);
  const reponse = await fetch(acces.baseUrl + "/attachments?auth=" + encodeURIComponent(acces.token), { method: "POST", body: donnees, headers: { "X-Requested-With": "XMLHttpRequest" } });
  if (!reponse.ok) {
    if (reponse.status === 413) throw new Error("fichier trop volumineux pour ce serveur Grist");
    const detail = await reponse.json().catch(() => ({}));
    throw new Error(detail.error || "erreur HTTP " + reponse.status);
  }
  return (await reponse.json())[0];
}
// Une seule ligne RIDA « Pièces jointes ajoutées » par demande et par jour : créée au premier dépôt, complétée ensuite.
async function pjJournaliserRida(idDemande, noms) {
  try { ridaToutes = tableVersLignes(await grist.docApi.fetchTable(TABLE_RIDA)); } catch (e) { /* cache existant */ }
  const ajd = aujourdHuiEpoch();
  const existante = ridaToutes.find(r => idDepuisRef(r.ID2) === idDemande && r.RIDA === "I" && Number(r.Fait_le) === ajd && String(r.Description || "").startsWith(PREFIXE_RIDA_PJ));
  if (existante) {
    const deja = String(existante.Description).slice(PREFIXE_RIDA_PJ.length).split(", ").filter(Boolean);
    const tous = deja.concat(noms.filter(n => !deja.includes(n)));
    if (tous.length === deja.length) return;
    await appliquerActions([["UpdateRecord", TABLE_RIDA, existante.id, { Description: PREFIXE_RIDA_PJ + tous.join(", ") }]]);
  } else {
    await appliquerActions([["AddRecord", TABLE_RIDA, null, { ID2: idDemande, RIDA: "I", Pour_le: ajd, Fait_le: ajd, Description: PREFIXE_RIDA_PJ + noms.join(", ") }]]);
  }
}
async function pjEnvoyer() {
  if (pjEnvoiEnCours || !pjEnAttente.length) return;
  const idDemande = ligneSelectionneeId, type = pjTypeSaisi.trim(); pjEnvoiEnCours = true; const envoyes = [];
  try {
    for (const f of pjEnAttente) {
      f.erreur = ""; f.etat = "Envoi en cours…"; await rafraichirOngletPj();
      try {
        if (!f.idPj) f.idPj = await pjTeleverser(f.fichier); // id conservé : un échec de création de ligne ne renvoie pas le fichier
        const champs = { ID2: idDemande, Titre: f.fichier.name.slice(0, 120), Lien: ["L", f.idPj] };
        if (type && !pjColonneTypeAbsente) champs.Type = type;
        await appliquerActions([["AddRecord", TABLE_PJ, null, champs]]);
        f.termine = true; envoyes.push(f.fichier.name);
      } catch (err) { f.etat = ""; f.erreur = err.message; }
    }
    pjEnAttente = pjEnAttente.filter(f => !f.termine);
    let msgRida = "";
    if (envoyes.length) { try { await pjJournaliserRida(idDemande, envoyes); } catch (err) { msgRida = " (journal RIDA non mis à jour : " + err.message + ")"; } }
    pjAfficherMessage((pjEnAttente.length ? envoyes.length + " envoyée(s), " + pjEnAttente.length + " en échec" : (envoyes.length > 1 ? envoyes.length + " pièces jointes ajoutées" : "Pièce jointe ajoutée")) + msgRida, pjEnAttente.length > 0 || !!msgRida);
  } finally {
    pjEnvoiEnCours = false;
    if (envoyes.length) { const l = lignesEmergence.find(x => x.id === idDemande); if (l && ligneSelectionneeId === idDemande) afficherFiche(l); else rafraichirOngletPj(); } else rafraichirOngletPj();
  }
}
let pjColonneTypeAbsente = false;
(function initOngletPj() {
  const racine = document.getElementById("fiche-container"); if (!racine) return;
  racine.addEventListener("change", (e) => { if (e.target.id === "pj-fichiers") { pjAjouter(e.target.files); e.target.value = ""; } });
  racine.addEventListener("input", (e) => { if (e.target.id === "pj-type-saisi") pjTypeSaisi = e.target.value; });
  racine.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.getAttribute && e.target.getAttribute("data-pj-type")) e.target.blur(); });
  racine.addEventListener("focusout", async (e) => { // type d'une pièce déjà déposée : enregistré à la sortie du champ
    const idp = e.target.getAttribute && e.target.getAttribute("data-pj-type"); if (!idp) return;
    const v = e.target.value.trim().slice(0, 60);
    if (e.target.defaultValue === e.target.value) return;
    try { await appliquerActions([["UpdateRecord", TABLE_PJ, Number(idp), { Type: v }]]); e.target.defaultValue = e.target.value; } catch (err) { pjAfficherMessage("Type non enregistré : " + err.message, true); }
  });
  racine.addEventListener("click", async (e) => {
    const t = e.target;
    if (t.closest("#pj-envoyer")) { pjEnvoyer(); return; }
    const ret = t.closest("[data-pj-retirer]"); if (ret) { if (!pjEnvoiEnCours) { pjEnAttente.splice(Number(ret.getAttribute("data-pj-retirer")), 1); rafraichirOngletPj(); } return; }
    const ouv = t.closest(".pj-ouvrir");
    if (ouv) { e.preventDefault(); const url = await urlAttachment(Number(ouv.getAttribute("data-att"))); window.open(url, "_blank", "noopener"); return; }
    const sup = t.closest("[data-pj-suppr]");
    if (sup) {
      if (!sup.classList.contains("confirmer")) { sup.classList.add("confirmer"); sup.textContent = "Supprimer ?"; setTimeout(() => { if (sup.isConnected) { sup.classList.remove("confirmer"); sup.textContent = "🗑"; } }, 3000); return; }
      sup.disabled = true;
      try { await appliquerActions([["RemoveRecord", TABLE_PJ, Number(sup.getAttribute("data-pj-suppr"))]]); pjAfficherMessage("Pièce jointe supprimée"); }
      catch (err) { pjAfficherMessage("Suppression impossible : " + err.message, true); }
      rafraichirOngletPj();
    }
  });
  // dépôt par glisser-déposer sur la zone (un fichier lâché ailleurs ne doit pas remplacer la page du widget)
  document.addEventListener("dragover", (e) => { const z = document.getElementById("pj-zone"); if (!z) return; e.preventDefault(); z.classList.toggle("survol", z.contains(e.target)); });
  document.addEventListener("dragleave", (e) => { const z = document.getElementById("pj-zone"); if (z && !e.relatedTarget) z.classList.remove("survol"); });
  document.addEventListener("drop", (e) => { const z = document.getElementById("pj-zone"); if (!z) return; e.preventDefault(); z.classList.remove("survol"); if (z.contains(e.target)) pjAjouter(e.dataTransfer.files); });
})();

// ----- Onglet « Historique » de la fiche (v1.1) -----
let histoFiltreAuteur = "", histoFiltreChamp = "";
async function rafraichirOngletHistorique() {
  const zone = document.getElementById("fiche-historique"); if (!zone) return;
  const idDemande = ligneSelectionneeId;
  let lignes = [], absente = false;
  try {
    const t = await grist.docApi.fetchTable(TABLE_HISTORIQUE);
    const ids = t.id || [];
    for (let i = 0; i < ids.length; i++) if (t.Demande[i] === idDemande) lignes.push({ id: ids[i], quand: t.Quand[i], auteur: t.Auteur[i] || "", objet: t.Objet[i] || "", operation: t.Operation[i] || "", champ: t.Champ[i] || "", avant: t.Avant[i] || "", apres: t.Apres[i] || "" });
  } catch (e) { absente = true; }
  if (idDemande !== ligneSelectionneeId || !document.getElementById("fiche-historique")) return;
  lignes.sort((a, b) => (b.quand || 0) - (a.quand || 0) || b.id - a.id);
  if (!lignes.length) { zone.innerHTML = "<div class='histo-vide'>" + (absente ? "Aucune modification enregistrée pour l'instant (l'historique démarre à la prochaine modification faite depuis le widget)." : "Aucune modification enregistrée pour cette demande.") + "</div>"; return; }
  const auteurs = [...new Set(lignes.map(l => l.auteur))].sort(), champs = [...new Set(lignes.map(l => l.champ || l.objet.replace(/ #\d+$/, "")).filter(Boolean))].sort();
  if (histoFiltreAuteur && !auteurs.includes(histoFiltreAuteur)) histoFiltreAuteur = "";
  if (histoFiltreChamp && !champs.includes(histoFiltreChamp)) histoFiltreChamp = "";
  const visibles = lignes.filter(l => (!histoFiltreAuteur || l.auteur === histoFiltreAuteur) && (!histoFiltreChamp || (l.champ || l.objet.replace(/ #\d+$/, "")) === histoFiltreChamp));
  const heure = (e) => { if (!e) return ""; const d = new Date(e * 1000); const p = (n) => String(n).padStart(2, "0"); return p(d.getDate()) + "-" + p(d.getMonth() + 1) + "-" + d.getFullYear() + " " + p(d.getHours()) + ":" + p(d.getMinutes()); };
  zone.innerHTML = "<div class='histo-barre'><label>Auteur <select id='histo-f-auteur'><option value=''>Tous</option>" + auteurs.map(a => "<option value=\"" + escapeHtml(a) + "\"" + (a === histoFiltreAuteur ? " selected" : "") + ">" + escapeHtml(a) + "</option>").join("") + "</select></label>" +
    "<label>Champ <select id='histo-f-champ'><option value=''>Tous</option>" + champs.map(c => "<option value=\"" + escapeHtml(c) + "\"" + (c === histoFiltreChamp ? " selected" : "") + ">" + escapeHtml(c) + "</option>").join("") + "</select></label>" +
    "<span class='histo-nb'>" + visibles.length + " / " + lignes.length + " modification(s)</span></div>" +
    "<div class='histo-defile'><table class='histo-table'><thead><tr><th>Quand</th><th>Auteur</th><th>Objet</th><th>Champ</th><th>Avant</th><th>Après</th></tr></thead><tbody>" +
    visibles.map(l => "<tr class='histo-" + (l.operation === "Création" ? "cre" : l.operation === "Suppression" ? "sup" : "mod") + "'><td class='histo-quand'>" + escapeHtml(heure(l.quand)) + "</td><td>" + escapeHtml(l.auteur) + "</td>" +
      "<td>" + escapeHtml(l.objet) + (l.operation !== "Modification" ? " <span class='histo-op'>" + escapeHtml(l.operation) + "</span>" : "") + "</td><td>" + escapeHtml(l.champ) + "</td>" +
      "<td><div class='histo-val histo-avant'>" + escapeHtml(l.avant) + "</div></td><td><div class='histo-val'>" + escapeHtml(l.apres) + "</div></td></tr>").join("") + "</tbody></table></div>";
  const fa = document.getElementById("histo-f-auteur"), fc = document.getElementById("histo-f-champ");
  if (fa) fa.addEventListener("change", () => { histoFiltreAuteur = fa.value; rafraichirOngletHistorique(); });
  if (fc) fc.addEventListener("change", () => { histoFiltreChamp = fc.value; rafraichirOngletHistorique(); });
  zone.querySelectorAll(".histo-val").forEach(d => d.addEventListener("click", () => d.classList.toggle("ouvert")));
}

// ----- ⚙️ Paramètres › Historique : toutes les modifications, avec filtres (v1.4) -----
let hgLignes = [], hgNbAffiche = 500;
const hgFiltres = { auteur: "", objet: "", operation: "", champ: "", demande: "", du: "", au: "", texte: "" };
const hgHeure = (e) => { if (!e) return ""; const d = new Date(e * 1000), p = (n) => String(n).padStart(2, "0"); return p(d.getDate()) + "-" + p(d.getMonth() + 1) + "-" + d.getFullYear() + " " + p(d.getHours()) + ":" + p(d.getMinutes()); };
const hgTypeObjet = (l) => l.objet.replace(/ #\d+$/, "");
function hgTitreDemande(id) { const l = lignesEmergence.find(x => x.id === id); return l ? refDemande(id) + " — " + (l.Titre || "Sans titre") : refDemande(id) + " (supprimée ?)"; }
async function hgCharger() {
  const zone = document.getElementById("hg-zone"); if (!zone) return;
  zone.innerHTML = "<div class='histo-vide'>Lecture de l'historique…</div>";
  hgLignes = [];
  try {
    const t = await grist.docApi.fetchTable(TABLE_HISTORIQUE), ids = t.id || [];
    for (let i = 0; i < ids.length; i++) hgLignes.push({ id: ids[i], demande: t.Demande[i], quand: t.Quand[i], auteur: t.Auteur[i] || "", objet: t.Objet[i] || "", operation: t.Operation[i] || "", champ: t.Champ[i] || "", avant: t.Avant[i] || "", apres: t.Apres[i] || "" });
  } catch (e) { zone.innerHTML = "<div class='histo-vide'>Aucune modification enregistrée pour l'instant (la table « " + TABLE_HISTORIQUE + " » est créée à la première modification faite depuis le widget).</div>"; return; }
  hgLignes.sort((a, b) => (b.quand || 0) - (a.quand || 0) || b.id - a.id);
  const opt = (liste, cle) => "<option value=''>Tous</option>" + liste.map(v => "<option value=\"" + escapeHtml(v) + "\"" + (v === hgFiltres[cle] ? " selected" : "") + ">" + escapeHtml(v) + "</option>").join("");
  const uniques = (f) => [...new Set(hgLignes.map(f).filter(Boolean))].sort((a, b) => a.localeCompare(b, "fr"));
  zone.innerHTML = "<div class='histo-barre hg-barre'>" +
    "<label>Auteur <select data-hg='auteur'>" + opt(uniques(l => l.auteur), "auteur") + "</select></label>" +
    "<label>Objet <select data-hg='objet'>" + opt(uniques(hgTypeObjet), "objet") + "</select></label>" +
    "<label>Opération <select data-hg='operation'>" + opt(uniques(l => l.operation), "operation") + "</select></label>" +
    "<label>Champ <select data-hg='champ'>" + opt(uniques(l => l.champ), "champ") + "</select></label>" +
    "<label>Demande <input type='text' data-hg='demande' placeholder='EMG-0012 ou titre' value=\"" + escapeHtml(hgFiltres.demande) + "\" style='width:150px;'></label>" +
    "<label>Du <input type='date' data-hg='du' value='" + hgFiltres.du + "'></label><label>au <input type='date' data-hg='au' value='" + hgFiltres.au + "'></label>" +
    "<label>Texte <input type='text' data-hg='texte' placeholder='dans avant / après' value=\"" + escapeHtml(hgFiltres.texte) + "\" style='width:150px;'></label>" +
    "<button type='button' id='hg-reset' class='btn-secondaire'>✕ Réinitialiser</button><button type='button' id='hg-actualiser' class='btn-secondaire'>↻ Actualiser</button><button type='button' id='hg-csv' class='btn-secondaire'>⬇ CSV</button>" +
    "<span class='histo-nb' id='hg-nb'></span></div><div id='hg-table'></div>";
  zone.querySelectorAll("[data-hg]").forEach(el => el.addEventListener(el.tagName === "SELECT" || el.type === "date" ? "change" : "input", () => { hgFiltres[el.getAttribute("data-hg")] = el.value; hgNbAffiche = 500; hgRendre(); }));
  document.getElementById("hg-reset").addEventListener("click", () => { Object.keys(hgFiltres).forEach(k => { hgFiltres[k] = ""; }); hgNbAffiche = 500; hgCharger(); });
  document.getElementById("hg-actualiser").addEventListener("click", hgCharger);
  document.getElementById("hg-csv").addEventListener("click", hgExporterCsv);
  hgRendre();
}
function hgFiltrer() {
  const f = hgFiltres, norm = normaliserTexteRecherche, dem = norm(f.demande), txt = norm(f.texte);
  const du = f.du ? new Date(f.du + "T00:00:00").getTime() / 1000 : 0, au = f.au ? new Date(f.au + "T23:59:59").getTime() / 1000 : Infinity;
  return hgLignes.filter(l => (!f.auteur || l.auteur === f.auteur) && (!f.objet || hgTypeObjet(l) === f.objet) && (!f.operation || l.operation === f.operation) && (!f.champ || l.champ === f.champ) &&
    (l.quand || 0) >= du && (l.quand || 0) <= au && (!dem || norm(hgTitreDemande(l.demande)).indexOf(dem) !== -1) && (!txt || norm(l.avant + " " + l.apres).indexOf(txt) !== -1));
}
function hgRendre() {
  const zt = document.getElementById("hg-table"); if (!zt) return;
  const liste = hgFiltrer(), vis = liste.slice(0, hgNbAffiche);
  document.getElementById("hg-nb").textContent = liste.length + " / " + hgLignes.length + " modification(s)";
  zt.innerHTML = "<div class='histo-defile hg-defile'><table class='histo-table'><thead><tr><th>Quand</th><th>Auteur</th><th>Demande</th><th>Objet</th><th>Champ</th><th>Avant</th><th>Après</th></tr></thead><tbody>" +
    (vis.length ? vis.map(l => "<tr class='histo-" + (l.operation === "Création" ? "cre" : l.operation === "Suppression" ? "sup" : "mod") + "'><td class='histo-quand'>" + escapeHtml(hgHeure(l.quand)) + "</td><td>" + escapeHtml(l.auteur) + "</td>" +
      "<td><a href='#' class='hg-lien' data-demande='" + l.demande + "'>" + escapeHtml(hgTitreDemande(l.demande)) + "</a></td>" +
      "<td>" + escapeHtml(l.objet) + (l.operation !== "Modification" ? " <span class='histo-op'>" + escapeHtml(l.operation) + "</span>" : "") + "</td><td>" + escapeHtml(l.champ) + "</td>" +
      "<td><div class='histo-val histo-avant'>" + escapeHtml(l.avant) + "</div></td><td><div class='histo-val'>" + escapeHtml(l.apres) + "</div></td></tr>").join("") : "<tr><td colspan='7' class='histo-vide'>Aucune modification ne correspond aux filtres.</td></tr>") +
    "</tbody></table></div>" + (liste.length > vis.length ? "<div style='margin:6px 0;'><button type='button' id='hg-plus' class='btn-secondaire'>Afficher 500 de plus (" + (liste.length - vis.length) + " restantes)</button></div>" : "");
  zt.querySelectorAll(".histo-val").forEach(d => d.addEventListener("click", () => d.classList.toggle("ouvert")));
  zt.querySelectorAll(".hg-lien").forEach(a => a.addEventListener("click", (e) => {
    e.preventDefault(); const id = parseInt(a.getAttribute("data-demande"), 10); if (!lignesEmergence.some(l => l.id === id)) return;
    const f = document.getElementById("modale-parametres-fond"); if (f) f.style.display = "none";
    basculerVue("demandes"); selectionnerLigne(id);
  }));
  const plus = document.getElementById("hg-plus"); if (plus) plus.addEventListener("click", () => { hgNbAffiche += 500; hgRendre(); });
}
function hgExporterCsv() {
  const liste = hgFiltrer(), lignes = [["Quand", "Auteur", "Demande", "Objet", "Opération", "Champ", "Avant", "Après"].map(echapperCsv).join(";")];
  liste.forEach(l => lignes.push([hgHeure(l.quand), l.auteur, hgTitreDemande(l.demande), l.objet, l.operation, l.champ, l.avant, l.apres].map(echapperCsv).join(";")));
  const d = new Date(), p = (n) => String(n).padStart(2, "0");
  telechargerBlob(new Blob(["\uFEFF" + lignes.join("\r\n")], { type: "text/csv;charset=utf-8" }), "historique_emergence_" + d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + ".csv");
}

// Délai en jours ouvrés entre deux dates d'une demande ; début renseigné sans fin = calcul jusqu'à aujourd'hui (enCours).
// Limite en mois : dépassée (depasse) si la fin est postérieure au début + N mois. Utilisé par le schéma BRM et la liste.
const DELAIS_BRM = {
  Delai_SD: { debut: "Date_de_soumission", fin: "Date_Proposition", mois: 2, libelle: "Délai réponse", titre: "Délai Date d'entrée → Proposition (réponse de la SD), limite 2 mois" },
  Delai_MAD: { debut: "Date_Go_NoGo_SDID", fin: "Date_MVP_realisee", mois: 6, libelle: "Délai réal.", titre: "Délai GO/NOGO → MVP réalisé (mise à disposition), limite 6 mois" }
};
function delaiBrmDemande(ligne, c1, c2, mois) {
  const a = Number(ligne[c1]) || 0; let b = Number(ligne[c2]) || 0, enCours = false;
  if (a && !b) { b = aujourdHuiEpoch(); enCours = true; }
  const n = joursOuvresEntre(a, b);
  if (n === null) return { n: null, enCours: false, depasse: false, incoherent: !!(a && b), fin: b };
  const d = new Date(a * 1000), limite = Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + mois, d.getUTCDate()) / 1000);
  return { n, enCours, depasse: b > limite, incoherent: false, fin: b };
}
function delaiListe(ligne, col) { const d = DELAIS_BRM[col]; return delaiBrmDemande(ligne, d.debut, d.fin, d.mois); }
function celluleDelaiHtml(ligne, col) {
  const r = delaiListe(ligne, col), d = DELAIS_BRM[col];
  if (r.n === null) return "<td class='cellule-delai' style='text-align:right;color:#bbb;' title=\"" + escapeHtml(d.titre + (r.incoherent ? " : dates incohérentes" : " : date de début non renseignée")) + "\">" + (r.incoherent ? "⚠" : "—") + "</td>";
  return "<td class='cellule-delai " + (r.enCours ? "delai-cours" : "delai-fini") + "' style='text-align:right;' title=\""  + escapeHtml(d.titre + " : " + r.n + " jours ouvrés" + (r.enCours ? " (en cours, calculé jusqu'à aujourd'hui)" : "") + (r.depasse ? " — limite dépassée" : "")) + "\">" + r.n + " j</td>";
}

// ----- Onglet « BRM » de la fiche : délais + schéma du processus (v1.5) -----
// Schéma du parcours d'une demande BRM ; les repères reliés à une date de la fiche affichent cette date et
// l'indiquent au survol : Transmission à la SD = date d'entrée ; Réponse de la SD = Proposition ; Go client = GO/NOGO ;
// Mise à disposition = MVP réalisé. La flèche « ≤ 6 mois » va du Go client à la Mise à disposition.
function schemaBrmHtml(ligne) {
  const MARINE = "#000091", ROSE = "#ff6b9d", GRIS = "#374151";
  const dt = (c) => formaterDate(ligne[c]) || "";
  const rep = [
    { id: "transmission", x: 180, bas: true, lib: "Transmission à la SD", champ: "Date d'entrée", date: dt("Date_de_soumission") },
    { id: "reponse", x: 422, bas: true, lib: "Réponse de la SD", champ: "Proposition", date: dt("Date_Proposition") },
    { id: "go", x: 451, bas: false, lib: "Go client", champ: "GO/NOGO", date: dt("Date_Go_NoGo_SDID") },
    { id: "mad", x: 765, bas: true, lib: "Mise à disposition", champ: "MVP réalisé", date: dt("Date_MVP_realisee") }
  ];
  const libres = [{ x: 158, bas: false, lib: "Entrée au BRM" }, { x: 800, bas: false, lib: "Confirmation client mise à disposition" }];
  const texte = (x, y, t, o) => "<text x='" + x + "' y='" + y + "' text-anchor='" + ((o && o.ancre) || "middle") + "' font-size='" + ((o && o.taille) || 17) + "' fill='" + ((o && o.fill) || GRIS) + "'" + ((o && o.gras) ? " font-weight='700'" : "") + ">" + escapeHtml(t) + "</text>";
  let g = "<svg class='schema-brm' viewBox='0 0 930 295' xmlns='http://www.w3.org/2000/svg' role='img' aria-label='Schéma du parcours BRM' style='width:100%;max-width:930px;height:auto;font-family:inherit;'>";
  g += "<defs><marker id='sb-pointe' markerUnits='userSpaceOnUse' markerWidth='14' markerHeight='14' refX='13' refY='7' orient='auto'><path d='M0,1 L14,7 L0,13 z' fill='" + ROSE + "'/></marker><marker id='sb-inutile' markerWidth='1' markerHeight='1'><path d='M0,0 L10,5 L0,10 z' fill='" + ROSE + "'/></marker></defs>";
  g += "<line x1='118' y1='128' x2='866' y2='128' stroke='" + MARINE + "' stroke-width='5'/><path d='M858,116 L880,128 L858,140 z' fill='" + MARINE + "'/>";
  libres.forEach(r => { g += "<line x1='" + r.x + "' y1='46' x2='" + r.x + "' y2='128' stroke='" + MARINE + "' stroke-width='3'/>" + (r.lib.length > 20 ? texte(925, 32, r.lib, { ancre: "end" }) : texte(r.x, 32, r.lib)); });
  // flèches de délai
  // Délai réel (jours ouvrés, comme les tuiles), en gros caractères : vert si la limite en mois est respectée, rouge sinon.
  // Début renseigné sans fin : calcul jusqu'à aujourd'hui, signalé « en cours ».
  const delai = (c1, c2, mois, libDe, libA) => {
    const r = delaiBrmDemande(ligne, c1, c2, mois);
    if (r.n === null) return { txt: "—", fill: "#9ca3af", enCours: false, tip: "Délai " + libDe + " → " + libA + " : " + (r.incoherent ? "dates incohérentes" : "date de début non renseignée") };
    return { txt: r.n + " j ouvrés", fill: r.depasse ? "#b91c1c" : "#15803d", enCours: r.enCours,
      tip: "Délai " + libDe + " → " + libA + " : " + r.n + " jours ouvrés" + (r.enCours ? " (en cours : calculé jusqu'à aujourd'hui, " + formaterDate(r.fin) + ", " + libA + " non renseignée)" : "") + " — " + (r.depasse ? "au-delà de" : "dans") + " la limite de " + mois + " mois" };
  };
  const d2 = delai("Date_de_soumission", "Date_Proposition", 2, "Transmission à la SD (date d'entrée)", "Réponse de la SD (Proposition)");
  const d6 = delai("Date_Go_NoGo_SDID", "Date_MVP_realisee", 6, "Go client (GO/NOGO)", "Mise à disposition (MVP réalisé)");
  const gros = (x, y, d, ancre) => "<text x='" + x + "' y='" + y + "' text-anchor='" + ancre + "' font-size='26' font-weight='700' fill='" + d.fill + "'>" + escapeHtml(d.txt) + "</text>";
  const encours = (x, y, d) => d.enCours ? "<text x='" + x + "' y='" + y + "' text-anchor='end' font-size='14' font-weight='700' font-style='italic' fill='" + d.fill + "'>en cours…</text>" : "";
  g += "<g><title>" + escapeHtml(d2.tip) + "</title><line x1='192' y1='142' x2='408' y2='142' stroke='" + ROSE + "' stroke-width='3' marker-end='url(#sb-pointe)'/>" + texte(192, 164, "≤ 2 mois", { fill: ROSE, taille: 16, ancre: "start" }) + gros(412, 192, d2, "end") + encours(412, 164, d2) + "</g>";
  g += "<g><title>" + escapeHtml(d6.tip) + "</title><line x1='468' y1='104' x2='761' y2='104' stroke='" + ROSE + "' stroke-width='3' marker-end='url(#sb-pointe)'/>" + texte(596, 66, "≤ 6 mois", { fill: ROSE, taille: 16, ancre: "start" }) + gros(761, 92, d6, "end") + encours(761, 66, d6) + "</g>";
  g += "<line x1='765' y1='104' x2='765' y2='128' stroke='" + ROSE + "' stroke-width='2' stroke-dasharray='3 3'/>";
  // bandeaux bleus
  g += "<path d='M462,58 L566,58 L580,74 L566,90 L462,90 z' fill='" + MARINE + "'/>" + texte(521, 70, "Mise à", { fill: "#fff", taille: 12, gras: true }) + texte(521, 84, "disposition", { fill: "#fff", taille: 12, gras: true });
  g += "<path d='M204,200 L342,200 L356,212 L342,224 L204,224 z' fill='" + MARINE + "'/>" + texte(273, 217, "Emergence", { fill: "#fff", taille: 12, gras: true });
  g += "<path d='M381,182 l5,12 13,1 -10,8 3,13 -11,-7 -11,7 3,-13 -10,-8 13,-1 z' fill='" + ROSE + "' transform='translate(0,12)'/>";
  // repères reliés aux dates (survol = correspondance + date)
  rep.forEach(r => {
    const y1 = r.bas ? 128 : 60, y2 = r.bas ? 236 : 128, ty = r.bas ? 258 : 32, info = r.lib + " = " + r.champ + (r.date ? " : " + r.date : " : non renseignée");
    g += "<g class='sb-rep' tabindex='0'><title>" + escapeHtml(info) + "</title>" +
      "<rect x='" + (r.x - (r.lib.length * 4.6)) + "' y='" + (r.bas ? 128 : 14) + "' width='" + (r.lib.length * 9.2) + "' height='" + (r.bas ? 160 : 114) + "' fill='transparent'/>" +
      "<line x1='" + r.x + "' y1='" + y1 + "' x2='" + r.x + "' y2='" + y2 + "' stroke='" + MARINE + "' stroke-width='3'/>" +
      texte(r.x, ty, r.lib) + (r.date ? texte(r.x, ty + 20, r.date, { fill: MARINE, taille: 15, gras: true }) : texte(r.x, ty + 20, "—", { fill: "#9ca3af", taille: 15 })) + "</g>";
  });
  return g + "</svg>";
}

function afficherFiche(ligne) {
  if (modeApercu) afficherApercu(ligne); else afficherFicheComplete(ligne);
}

function afficherFicheComplete(ligne) {
  const conteneur = document.getElementById("fiche-container");

  const sponsorId = ligne.Sponsor || null;
  const partiesPrenantesEditableHtml = genererPartiesPrenantesHtml(ligne);
  const nbPartiesPrenantes = nettoyerIdsActeurs(refListVersIds(ligne.Parties_prenantes_concernees).map(Number)).length;

  const champsRestants = [
    ["Orientation", ligne.Orientation],
    ["Lien vers fiche DS", ligne.Lien_vers_fiche_DS],
    ["Porteurs2", ligne.Porteurs2],
    ["Vecteur de remontée terrain", ligne.Vecteur_de_remontee_terrain],
    ["Nom Prénom demandeurs", ligne.Nom_Prenom_demandeurs],
    ["Territoire", ligne.Territoire],
    ["Problématique transverse", ligne.Problematique_transverse],
    ["ID Note", ligne.ID_Note],
    ["Piste de communs", ligne.Piste_de_communs],
    ["Périmètre d'impact", ligne.Perimetre_d_impact2],
    ["Causes racines de l'irritant", ligne.Causes_racines_de_l_irritant],
    ["Synthèse reformulation", ligne.Synthese_reformulation_de_l_irritant_et_etat_de_son_traitement],
    ["ID", ligne.ID2],
    ["Synthèse de la demande", ligne.Synthese_de_la_demande],
    ["Politique Publique concernée", ligne.Politique_Publique_concernee],
    ["Contributeurs SDID", ligne.Contributeurs_SDID],
    ["Organisation Id", ligne.Organisation_Id]
  ];
  const listeChamps = champsRestants.map(([label, val]) =>
    "<li><b>" + label + " :</b> " + valeurOuTiret(val) + "</li>"
  ).join("");

  const ridaLies = ridaToutes.filter(r => idDepuisRef(r.ID2) === ligne.id);
  if (triRidaColonne === "Pour_le") {
    ridaLies.sort((a, b) => {
      const vA = a.Pour_le || 0, vB = b.Pour_le || 0;
      return triRidaSens === "asc" ? vA - vB : vB - vA;
    });
  }
  const ridaContenu = genererFriseRidaHtml(ligne, ridaLies) + genererTableauRidaEditable(ridaLies);

  // --- Champ Sponsor (puce bleue, comme Parties prenantes — un seul acteur référencé) ---
  const sponsorChampHtml = genererSponsorChipHtml(sponsorId);

  // --- Champ Porteurs (puce bleue — Choix unique donc valeur texte libre, pas une référence) ---
  const porteursChampHtml = genererPorteursChipHtml(ligne.Porteurs || "");

  // --- Select Statut (coloré) ---
  const optionsStatut = Object.keys(COULEURS_STATUT).map(s =>
    "<option value=\"" + escapeHtml(s) + "\" title=\"" + escapeHtml(descriptionStatut(s)) + "\"" + (s === ligne.Statut ? " selected" : "") + ">" + escapeHtml(s) + "</option>"
  ).join("");
  const statutSelectHtml =
    "<select id='statut-select' title=\"" + escapeHtml(descriptionStatut(ligne.Statut)) + "\">" + optionsStatut + "</select>" +
    "<span class='info-statut' id='info-statut' title=\"" + escapeHtml(descriptionStatut(ligne.Statut)) + "\">ⓘ</span>" +
    "<span class='msg-sauvegarde' id='msg-statut'></span>";

  // --- Select Priorité ---
  const optionsPriorite = choixPriorite().map(p =>
    "<option value=\"" + escapeHtml(p) + "\"" + (p === ligne.Priorite ? " selected" : "") + ">" + escapeHtml(p) + "</option>"
  ).join("");
  const prioriteSelectHtml =
    "<select id='priorite-select'>" +
    "<option value=''" + (!ligne.Priorite ? " selected" : "") + ">—</option>" +
    optionsPriorite +
    "</select>" +
    "<span class='msg-sauvegarde' id='msg-priorite'></span>";

  // --- Typologie de la demande (puces du bandeau, multi-sélection par popup) ---
  const typologiesLigne = typologiesDeLigne(ligne);
  const douleursIa = douleursIaDeLigne(ligne);
  let typologieChampHtml = "<span class='chips-conteneur chips-typologie'>" +
    (douleursDeplieesLigne.has(ligne.id) ? typologiesLigne : typologiesLigne.slice(0, MAX_PUCES_TYPOLOGIE)).map(t => douleursIa.includes(t)
      ? "<span class='chip chip-typologie chip-ia' title=\"Proposé par l'IA, à valider : " + escapeHtml(t) + "\">" + "<span class='chip-texte'>🤖 " + escapeHtml(tronquerTexte(t, MAX_CAR_PUCE_TYPOLOGIE)) + "</span>" +
        "<button class='chip-valider-ia' type='button' data-typologie=\"" + escapeHtml(t) + "\" title='Valider ce point de douleur'>✓</button>" +
        "<button class='chip-retirer' type='button' data-typologie=\"" + escapeHtml(t) + "\" title='Refuser (retirer)'>×</button></span>"
      : "<span class='chip chip-typologie' title=\"" + escapeHtml(t) + "\">" + "<span class='chip-texte'>" + escapeHtml(tronquerTexte(t, MAX_CAR_PUCE_TYPOLOGIE)) + "</span>" +
      "<button class='chip-retirer' type='button' data-typologie=\"" + escapeHtml(t) + "\" title='Retirer'>×</button></span>").join("");
  if (typologiesLigne.length > MAX_PUCES_TYPOLOGIE) {
    typologieChampHtml += "<span class='chip chip-typologie chip-plus-douleurs' style='cursor:pointer;' title=\"" + (douleursDeplieesLigne.has(ligne.id) ? "Replier" : escapeHtml(typologiesLigne.slice(MAX_PUCES_TYPOLOGIE).join(", ")) + " (cliquer pour déplier)") + "\"><span class='chip-texte'>" +
      (douleursDeplieesLigne.has(ligne.id) ? "◂" : "+" + (typologiesLigne.length - MAX_PUCES_TYPOLOGIE)) + "</span></span>";
  }
  typologieChampHtml += "</span><button type='button' id='btn-typologie' class='btn-ajout-replie" + (typologiesLigne.length ? "" : " champ-vide") + "' title='Choisir les typologies'>" +
    (typologiesLigne.length ? "+" : "+ Point de douleur") + "</button><span class='msg-sauvegarde' id='msg-typologie'></span>";

  const tagsLigne = tagsDeLigne(ligne);
  const tagChampHtml = "<span class='chips-conteneur chips-tag'>" +
    tagsLigne.map(t => "<span class='chip chip-tag' title=\"" + escapeHtml(t) + "\"><span class='chip-texte'>" + escapeHtml(tronquerTexte(t, MAX_CAR_PUCE_TYPOLOGIE)) + "</span>" +
      "<button class='chip-retirer' type='button' data-tag=\"" + escapeHtml(t) + "\" title='Retirer'>×</button></span>").join("") +
    "</span><button type='button' id='btn-tag' class='btn-ajout-replie" + (tagsLigne.length ? "" : " champ-vide") + "' title='Choisir les tags'>" +
    (tagsLigne.length ? "+" : "+ Tag") + "</button>";

  const osLigne = osDeLigne(ligne);
  const osChampHtml = "<span class='chips-conteneur chips-os'>" +
    osLigne.map(t => "<span class='chip chip-os' title=\"" + escapeHtml(t) + "\"><span class='chip-texte'>" + escapeHtml(tronquerTexte(t, MAX_CAR_PUCE_TYPOLOGIE)) + "</span>" +
      "<button class='chip-retirer' type='button' data-os=\"" + escapeHtml(t) + "\" title='Retirer'>×</button></span>").join("") +
    "</span><button type='button' id='btn-os' class='btn-ajout-replie" + (osLigne.length ? "" : " champ-vide") + "' title='Choisir les offres et services'>" +
    (osLigne.length ? "+" : "+ Offres & Services") + "</button>";

  conteneur.innerHTML = `
    <div class="bandeau bandeau-compact">
      <div class="bandeau-ligne bandeau-ligne-titre">
        <div class="champ-editable-inline champ-titre-editable">
          <div class="titre-et-ref-brm">
            <button type="button" class="btn-retour-liste" id="btn-retour-liste" title="Retour à la liste">←</button>
            <span class="ref-emergence-bandeau" id="ref-emergence-bandeau" title="Référence de la demande — cliquer pour copier le lien direct vers cette fiche">${escapeHtml(refDemande(ligne.id))} 🔗</span>
            <input type="text" id="titre-input" maxlength="80" value="${escapeHtml(ligne.Titre || "")}" placeholder="Titre de la demande (80 caractères max.)">
            <span class="fiche-exports">${boutonsExportHtml(ligne.id, "btn-ppt-ligne")}</span>
            ${cleRefBrm(ligne) ? `<input type="text" id="ref-brm-input" class="ref-brm-bandeau" title="Référence BRM" placeholder="Ref BRM" value="${escapeHtml(refBrm(ligne))}">` : ""}
          </div>
          <span class="msg-sauvegarde" id="msg-titre"></span>
        </div>
      </div>
      <div class="bandeau-ligne bandeau-ligne-meta">
        <div class="champ-editable-inline champ-meta" title="Statut"><span class="champ-label">Statut</span>${statutSelectHtml}</div>
        <div class="champ-editable-inline champ-meta" title="Priorité"><span class="champ-label">Priorité</span>${prioriteSelectHtml}</div>
        <div class="champ-editable-inline champ-meta" title="Organisation qui émet la demande">
          <span class="champ-label">Organisation</span>
          <input type="text" id="organisation-input" class="input-organisation" placeholder="—" value="${escapeHtml(ligne.Organisation)}">
          <span class="msg-sauvegarde" id="msg-organisation"></span>
        </div>
        <div class="champ-editable-inline champ-meta" title="Date d'entrée de la demande">
          <span class="champ-label">Date d'entrée</span>
          <input type="date" id="date-soumission-input" value="${dateEpochVersInput(ligne.Date_de_soumission)}">
          <span class="msg-sauvegarde" id="msg-date-soumission"></span>
        </div>
        <div class="champ-editable-inline champ-meta" title="Date de la proposition">
          <span class="champ-label">Proposition</span>
          <input type="date" id="date-proposition-input" value="${dateEpochVersInput(ligne.Date_Proposition)}">
          <span class="msg-sauvegarde" id="msg-date-proposition"></span>
        </div>
        <div class="champ-editable-inline champ-meta" title="Date du GO/NOGO">
          <span class="champ-label">GO/NOGO</span>
          <input type="date" id="date-gonogo-input" value="${dateEpochVersInput(ligne.Date_Go_NoGo_SDID)}">
          <span class="msg-sauvegarde" id="msg-date-gonogo"></span>
        </div>
        <div class="champ-editable-inline champ-meta" title="Date du premier atelier (calculée d'après les lignes RIDA « tenue d'un atelier »)">
          <span class="champ-label">1er atelier</span>
          <input type="date" id="date-1er-atelier-input" value="${dateEpochVersInput(datePremierAtelier(ligne.id))}" disabled>
        </div>
        <div class="champ-editable-inline champ-meta" title="Mise à disposition du MVP (prévisionnelle)">
          <span class="champ-label">MVP prévu</span>
          <input type="date" id="date-mvp-prev-input" value="${dateEpochVersInput(ligne.Date_MVP_previsionnelle)}">
          <span class="msg-sauvegarde" id="msg-date-mvp-prev"></span>
        </div>
        <div class="champ-editable-inline champ-meta" title="Mise à disposition du MVP (réalisée)">
          <span class="champ-label">MVP réalisé</span>
          <input type="date" id="date-mvp-reel-input" value="${dateEpochVersInput(ligne.Date_MVP_realisee)}">
          <span class="msg-sauvegarde" id="msg-date-mvp-reel"></span>
        </div>
        <div class="champ-editable-inline champ-meta" title="Date de clôture">
          <span class="champ-label">Clôture</span>
          <input type="date" id="date-cloture-input" value="${dateEpochVersInput(ligne.Date_de_cloture)}">
          <span class="msg-sauvegarde" id="msg-date-cloture"></span>
        </div>
        <div class="champ-editable-inline champ-meta champ-archive${estArchivee(ligne) ? " est-archivee" : ""}" title="Une demande clôturée est archivée : elle disparaît de la liste par défaut et des statistiques en cours">
          <span class="champ-label">Clôturée</span>
          <label class="toggle-archive" title="Clôturer / rouvrir la demande"><input type="checkbox" id="toggle-archive"${estArchivee(ligne) ? " checked" : ""}><span class="toggle-piste"><span class="toggle-bouton"></span></span><span class="toggle-texte">${estArchivee(ligne) ? "Oui" : "Non"}</span></label>
          <select id="statut-cloture-select" title="Statut de clôture (liste gérée dans Paramètres → Listes)" style="${estArchivee(ligne) ? "" : "display:none;"}">
            <option value="">— statut de clôture —</option>${STATUTS_CLOTURE.concat(ligne[COLONNE_STATUT_CLOTURE] && !STATUTS_CLOTURE.some(s => s.nom === ligne[COLONNE_STATUT_CLOTURE]) ? [{ nom: ligne[COLONNE_STATUT_CLOTURE] }] : []).map(s => `<option value="${escapeHtml(s.nom)}"${s.nom === ligne[COLONNE_STATUT_CLOTURE] ? " selected" : ""}>${escapeHtml(s.nom)}</option>`).join("")}
          </select>
          <span class="msg-sauvegarde" id="msg-archive"></span>
        </div>
      </div>
      <div class="bandeau-ligne bandeau-ligne-personnes">
        <div class="champ-editable-inline champ-personnes" data-libelle-ajout="+ Demandeur">
          <span class="champ-label">Demandeur</span>
          ${sponsorChampHtml}
        </div>
        <div class="champ-editable-inline champ-personnes" data-libelle-ajout="+ Porteur">
          <span class="champ-label">Porteurs</span>
          ${porteursChampHtml}
        </div>
        <div class="champ-editable-inline champ-tag">
          <span class="champ-label">Tag</span>
          ${tagChampHtml}
        </div>
        <div class="champ-editable-inline champ-typologie">
          <span class="champ-label">Points de douleurs</span>
          ${typologieChampHtml}
        </div>
        <div class="champ-editable-inline champ-tag champ-os">
          <span class="champ-label">Offres &amp; Services</span>
          ${osChampHtml}
        </div>
      </div>
      <div class="bandeau-ligne bandeau-ligne-pp">
        <div class="champ-editable-inline champ-personnes champ-pp" data-libelle-ajout="+ Partie prenante">
          <span class="champ-label">Parties prenantes${nbPartiesPrenantes ? " (" + nbPartiesPrenantes + ")" : ""}</span>
          ${partiesPrenantesEditableHtml}
          <button type="button" id="btn-ouvrir-gestion-acteurs" class="btn-icone-gestion" title="Gérer la liste des acteurs">👥</button>
        </div>
      </div>
      ${satisfactionHtml(ligne)}
      <div class="bandeau-ligne bandeau-ligne-objet">
        <div class="champ-editable">
          <div class="champ-label">Objet de la demande</div>
          ${champMarkdownHtml("objet", ligne.Objet_de_la_demande, null, null)}
        </div>
      </div>
    </div>

    <div class="tabbar">
      <button class="tab-btn ${ongletActif === 'rida' ? 'active' : ''}" data-tab="rida">RIDA</button>
      <button class="tab-btn ${ongletActif === 'general' ? 'active' : ''}" data-tab="general">Général</button>
      <button class="tab-btn ${ongletActif === 'brm' ? 'active' : ''}" data-tab="brm">BRM</button>
      <button class="tab-btn ${ongletActif === 'main-courante' ? 'active' : ''}" data-tab="main-courante">Main courante</button>
      <button class="tab-btn ${ongletActif === 'autres' ? 'active' : ''}" data-tab="autres">Autres champs</button>
      <button class="tab-btn ${ongletActif === 'messages' ? 'active' : ''}" data-tab="messages" id="tab-btn-messages-fiche">Messages</button>
      <button class="tab-btn ${ongletActif === 'pj' ? 'active' : ''}" data-tab="pj" id="tab-btn-pj-fiche">Pièces jointes</button>
      <button class="tab-btn ${ongletActif === 'historique' ? 'active' : ''}" data-tab="historique" id="tab-btn-historique-fiche" title="Qui a modifié quoi, et quand">Historique</button>
      <button type="button" class="btn-secondaire" id="btn-mail-suivi" title="Préparer le mail de suivi au demandeur (rien ne part sans confirmation)">✉️ Envoyer le suivi</button>
    </div>
    <div class="tab-panel ${ongletActif === 'rida' ? 'active' : ''}" data-panel="rida">${ridaContenu}</div>
    <div class="tab-panel ${ongletActif === 'brm' ? 'active' : ''}" data-panel="brm">
      ${genererKpiFicheHtml(ligne)}
      <div class="kpi-bloc"><div class="champ-label">Parcours BRM</div>${schemaBrmHtml(ligne)}<div class="sb-aide">Survolez un repère pour voir la date de la fiche qui lui correspond (les flèches indiquent le délai en jours ouvrés, vert si la limite est respectée, « en cours » s'il n'y a pas encore de date de fin (calcul jusqu'à aujourd'hui)) : Transmission à la SD = date d'entrée, Réponse de la SD = Proposition, Go client = GO/NOGO, Mise à disposition = MVP réalisé.</div></div>
    </div>
    <div class="tab-panel ${ongletActif === 'general' ? 'active' : ''}" data-panel="general">
      <div class="kpi-bloc fiche-jalons"><div class="champ-label">Jalons</div>${serpentinApercu(ligne, true)}</div>
      <div class="champ-editable">
        <div class="champ-label">Détail de la demande</div>
        ${champMarkdownHtml("detail", ligne.Detail_de_la_demande, "textarea-pleine-hauteur", "boite-pleine-hauteur")}
      </div>
    </div>
    <div class="tab-panel ${ongletActif === 'main-courante' ? 'active' : ''}" data-panel="main-courante">
      <div class="champ-editable">
        ${champMarkdownHtml("main-courante", ligne.Main_courante, "textarea-pleine-hauteur", "boite-pleine-hauteur")}
      </div>
    </div>
    <div class="tab-panel ${ongletActif === 'autres' ? 'active' : ''}" data-panel="autres">
      <ul class="liste-champs">${listeChamps}</ul>
    </div>
    <div class="tab-panel ${ongletActif === 'messages' ? 'active' : ''}" data-panel="messages"><div id="fiche-messages"></div></div>
    <div class="tab-panel ${ongletActif === 'pj' ? 'active' : ''}" data-panel="pj"><div id="fiche-pj"></div></div>
    <div class="tab-panel ${ongletActif === 'historique' ? 'active' : ''}" data-panel="historique"><div id="fiche-historique"></div></div>
  `;
  rafraichirOngletMessagesFiche();
  if (ongletActif === "historique") rafraichirOngletHistorique();
  rafraichirOngletPj(); // charge aussi le compteur de l'onglet
  conteneur.querySelector("#btn-mail-suivi").addEventListener("click", () => ouvrirMailSuivi(ligne.id));

  conteneur.querySelectorAll(".tab-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      ongletActif = btn.getAttribute("data-tab");
      conteneur.querySelectorAll(".tab-btn").forEach(b => b.classList.remove("active"));
      conteneur.querySelectorAll(".tab-panel").forEach(p => p.classList.remove("active"));
      btn.classList.add("active");
      conteneur.querySelector(".tab-panel[data-panel='" + ongletActif + "']").classList.add("active");
      if (ongletActif === "historique") rafraichirOngletHistorique();
      if (ongletActif === "pj") rafraichirOngletPj();
    });
  });

  const btnRetour = document.getElementById("btn-retour-liste");
  if (btnRetour) btnRetour.addEventListener("click", () => afficherZoneListe());

  // --- Bandeau compact : champs d'ajout repliés derrière un bouton « + », repli des parties prenantes ---
  conteneur.querySelectorAll(".bandeau-compact .champ-personnes").forEach(bloc => {
    const ajout = bloc.querySelector(".ajout-pp-conteneur");
    if (!ajout) return;
    const vide = !!bloc.querySelector(".pp-vide");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn-ajout-replie" + (vide ? " champ-vide" : "");
    btn.textContent = vide ? (bloc.getAttribute("data-libelle-ajout") || "+") : "+";
    btn.title = vide ? "Ajouter" : "Ajouter / remplacer";
    ajout.classList.add("ajout-replie");
    ajout.parentNode.insertBefore(btn, ajout);
    const input = ajout.querySelector("input[type='text']");
    btn.addEventListener("click", () => {
      ajout.classList.remove("ajout-replie");
      btn.style.display = "none";
      if (input) input.focus();
    });
    if (input) input.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { input.value = ""; ajout.classList.add("ajout-replie"); btn.style.display = ""; }
    });
  });
  const btnPlusAutresPp = conteneur.querySelector("#pp-plus-autres");
  if (btnPlusAutresPp) {
    btnPlusAutresPp.addEventListener("click", () => {
      ppDeplieesBandeau = !ppDeplieesBandeau;
      const zone = conteneur.querySelector("#pp-chips");
      zone.classList.toggle("pp-replie", !ppDeplieesBandeau);
      btnPlusAutresPp.textContent = ppDeplieesBandeau ? "réduire" : "+" + btnPlusAutresPp.getAttribute("data-nb") + " autres";
    });
  }

  // --- Sauvegarde générique d'un champ simple de la table Emergence ---
  async function sauverChampEmergence(champ, valeur, msgEl) {
    msgEl.textContent = "";
    msgEl.className = "msg-sauvegarde";
    try {
      await appliquerActions([
        ["UpdateRecord", TABLE_PRINCIPALE, ligne.id, { [champ]: valeur }]
      ]);
      await rechargerEmergenceEtRafraichir(ligne.id);
    } catch (err) {
      msgEl.textContent = "Erreur : " + err.message;
      msgEl.className = "msg-sauvegarde erreur";
    }
  }

  // --- Ouverture de la modale "Gérer les acteurs" ---
  const btnOuvrirGestionActeurs = conteneur.querySelector("#btn-ouvrir-gestion-acteurs");
  if (btnOuvrirGestionActeurs) {
    btnOuvrirGestionActeurs.addEventListener("click", ouvrirModaleGestionActeurs);
  }

  // --- Objet / Détail / Main courante : rendu markdown avec bascule "Modifier" ---
  initChampMarkdown(conteneur, "objet", "Objet_de_la_demande", ligne.Objet_de_la_demande || "", ligne.id);
  initChampMarkdown(conteneur, "detail", "Detail_de_la_demande", ligne.Detail_de_la_demande || "", ligne.id);
  initChampMarkdown(conteneur, "main-courante", "Main_courante", ligne.Main_courante || "", ligne.id);
  ajusterHauteursPleines();

  // --- Édition du Titre (texte court, sauvegarde à la perte de focus) ---
  const titreInput = conteneur.querySelector("#titre-input");
  const msgTitre = conteneur.querySelector("#msg-titre");
  const valeurInitialeTitre = ligne.Titre || "";

  titreInput.addEventListener("blur", () => {
    if (titreInput.value !== valeurInitialeTitre) {
      sauverChampEmergence("Titre", titreInput.value, msgTitre);
    }
  });
  titreInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") titreInput.blur();
  });

  // --- Édition de la Ref BRM (bandeau : petit champ à côté du titre, sauvegarde à la perte de focus) ---
  const refEmgBandeau = conteneur.querySelector("#ref-emergence-bandeau");
  if (refEmgBandeau) refEmgBandeau.addEventListener("click", () => {
    const lien = lienDemande(ligne.id), texte = lien || refDemande(ligne.id);
    const ok = () => { refEmgBandeau.textContent = (lien ? "Lien copié ✓" : "Référence copiée ✓ (lien direct : renseigner la base du lien dans les Paramètres)"); setTimeout(() => { refEmgBandeau.textContent = refDemande(ligne.id) + " 🔗"; }, 2500); };
    try { navigator.clipboard.writeText(texte).then(ok, () => { copierTexteSecours(texte); ok(); }); } catch (e) { copierTexteSecours(texte); ok(); }
  });
  const refBrmInput = conteneur.querySelector("#ref-brm-input");
  if (refBrmInput) {
    const valeurInitialeRefBrm = refBrm(ligne);
    refBrmInput.addEventListener("blur", () => {
      if (refBrmInput.value.trim() !== valeurInitialeRefBrm) {
        sauverChampEmergence(cleRefBrm(ligne), refBrmInput.value.trim(), msgTitre);
      }
    });
    refBrmInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") refBrmInput.blur();
      else if (e.key === "Escape") { refBrmInput.value = valeurInitialeRefBrm; refBrmInput.blur(); }
    });
  }

  // --- Édition de l'Organisation (texte court, sauvegarde à la perte de focus) ---
  const organisationInput = conteneur.querySelector("#organisation-input");
  const msgOrganisation = conteneur.querySelector("#msg-organisation");
  const valeurInitialeOrganisation = ligne.Organisation || "";

  organisationInput.addEventListener("blur", () => {
    if (organisationInput.value !== valeurInitialeOrganisation) {
      sauverChampEmergence("Organisation", organisationInput.value, msgOrganisation);
    }
  });
  organisationInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !organisationInput.__sugActive) organisationInput.blur();
  });
  brancherSuggestionsOrganisation(organisationInput);

  // --- Édition du Sponsor (puce bleue + champ d'ajout avec autocomplétion) ---
  const sponsorInput = conteneur.querySelector("#sponsor-input");
  const msgSponsor = conteneur.querySelector("#msg-sponsor");

  sponsorInput.addEventListener("change", () => {
    const texteTape = sponsorInput.value.trim();
    if (!texteTape) return;
    const candidat = acteursTriesParNom.find(a => normaliserTexteRecherche(a.label) === normaliserTexteRecherche(texteTape)) || acteurExistantParMail(mailDeSaisie(texteTape), []);
    if (!candidat) {
      if (analyserTexteActeurColle(texteTape)) {
        // Texte au format "NOM Prénom - Organisation <mail>" : on ouvre directement la
        // création d'un nouvel acteur avec les champs pré-remplis plutôt que d'afficher une erreur.
        sponsorInput.value = "";
        ouvrirModaleActeur("sponsor", texteTape);
        return;
      }
      msgSponsor.textContent = "Aucune correspondance pour « " + texteTape + " ».";
      msgSponsor.className = "msg-sauvegarde erreur";
      return;
    }
    sponsorInput.value = "";
    sauverChampEmergence("Sponsor", candidat.id, msgSponsor);
  });
  conteneur.querySelector("#btn-nouvel-acteur-sponsor").addEventListener("click", () => {
    ouvrirModaleActeur("sponsor", sponsorInput.value.trim());
  });
  const sponsorChipZone = conteneur.querySelector("#sponsor-chip-zone");
  sponsorChipZone.addEventListener("click", (e) => {
    if (e.target.id === "btn-effacer-sponsor") {
      sauverChampEmergence("Sponsor", null, msgSponsor);
    } else if (e.target.classList.contains("chip-modifier")) {
      ouvrirModaleEditionActeur(parseInt(e.target.getAttribute("data-acteur-id"), 10));
    }
  });

  // --- Édition des Porteurs (puce bleue + champ d'ajout, valeur texte libre acceptée) ---
  const porteursInput = conteneur.querySelector("#porteurs-input");
  const msgPorteurs = conteneur.querySelector("#msg-porteurs");

  porteursInput.addEventListener("change", () => {
    const texteTape = porteursInput.value.trim();
    if (!texteTape) return;
    // Normalise sur la casse/l'orthographe d'un candidat existant si trouvé, sinon accepte le texte tel quel
    const candidat = sponsorsCandidats.find(a => normaliserTexteRecherche(a.label) === normaliserTexteRecherche(texteTape));
    if (!candidat && analyserTexteActeurColle(texteTape)) {
      // Texte au format "NOM Prénom - Organisation <mail>" : on propose de créer un acteur
      // à part entière plutôt que d'enregistrer le texte brut collé comme Porteur.
      porteursInput.value = "";
      ouvrirModaleActeur("porteurs", texteTape);
      return;
    }
    porteursInput.value = "";
    sauverChampEmergence("Porteurs", candidat ? candidat.label : texteTape, msgPorteurs);
  });
  conteneur.querySelector("#btn-nouvel-acteur-porteurs").addEventListener("click", () => {
    ouvrirModaleActeur("porteurs", porteursInput.value.trim());
  });
  const porteursChipZone = conteneur.querySelector("#porteurs-chip-zone");
  porteursChipZone.addEventListener("click", (e) => {
    if (e.target.id === "btn-effacer-porteurs") {
      sauverChampEmergence("Porteurs", null, msgPorteurs);
    } else if (e.target.classList.contains("chip-modifier")) {
      ouvrirModaleEditionActeur(parseInt(e.target.getAttribute("data-acteur-id"), 10));
    }
  });

  // --- Édition du Statut (select coloré, sauvegarde immédiate) ---
  const statutSelect = conteneur.querySelector("#statut-select");
  const msgStatut = conteneur.querySelector("#msg-statut");
  const infoStatut = conteneur.querySelector("#info-statut");
  statutSelect.addEventListener("change", () => {
    statutSelect.title = descriptionStatut(statutSelect.value);
    if (infoStatut) infoStatut.title = descriptionStatut(statutSelect.value);
    sauverChampEmergence("Statut", statutSelect.value, msgStatut);
  });

  // --- Édition de la Priorité (select, sauvegarde immédiate) ---
  const prioriteSelect = conteneur.querySelector("#priorite-select");
  const msgPriorite = conteneur.querySelector("#msg-priorite");
  prioriteSelect.addEventListener("change", () => {
    sauverChampEmergence("Priorite", prioriteSelect.value || null, msgPriorite);
  });

  // --- Édition de la Typologie de la demande (popup de choix multiple, retrait par ×) ---
  conteneur.querySelector("#btn-typologie").addEventListener("click", (e) => ouvrirPopupTypologie(e.currentTarget, ligne.id));
  conteneur.querySelectorAll(".chip-typologie .chip-retirer").forEach(b => b.addEventListener("click", () => {
    const t = b.getAttribute("data-typologie");
    enregistrerTypologie(ligne.id, typologiesDeLigne(ligne).filter(x => x !== t));
  }));

  const plusDouleurs = conteneur.querySelector(".chip-plus-douleurs");
  if (plusDouleurs) plusDouleurs.addEventListener("click", () => { if (douleursDeplieesLigne.has(ligne.id)) douleursDeplieesLigne.delete(ligne.id); else douleursDeplieesLigne.add(ligne.id); afficherFiche(ligne); });
  conteneur.querySelectorAll(".chip-valider-ia").forEach(b => b.addEventListener("click", () => validerDouleurIa(ligne, b.getAttribute("data-typologie"))));

  // --- Édition des Tags (liste gérée dans les paramètres, retrait par ×) ---
  conteneur.querySelector("#btn-tag").addEventListener("click", (e) => ouvrirPopupTags(e.currentTarget, ligne.id));
  conteneur.querySelectorAll(".chip-tag .chip-retirer").forEach(b => b.addEventListener("click", () => {
    const t = b.getAttribute("data-tag");
    enregistrerTags(ligne.id, tagsDeLigne(ligne).filter(x => x !== t));
  }));

  // --- Édition des Offres & Services (liste gérée dans les paramètres, retrait par ×) ---
  conteneur.querySelector("#btn-os").addEventListener("click", (e) => ouvrirPopupOs(e.currentTarget, ligne.id));
  conteneur.querySelectorAll(".chip-os .chip-retirer").forEach(b => b.addEventListener("click", () => {
    const t = b.getAttribute("data-os");
    enregistrerOs(ligne.id, osDeLigne(ligne).filter(x => x !== t));
  }));

  // --- Édition des dates de soumission et de clôture (sauvegarde immédiate au changement) ---
  const dateSoumissionInput = conteneur.querySelector("#date-soumission-input");
  const msgDateSoumission = conteneur.querySelector("#msg-date-soumission");
  dateSoumissionInput.addEventListener("change", () => {
    sauverChampEmergence("Date_de_soumission", inputVersDateEpoch(dateSoumissionInput.value), msgDateSoumission);
  });

  [["#date-proposition-input", "Date_Proposition", "#msg-date-proposition"], ["#date-gonogo-input", "Date_Go_NoGo_SDID", "#msg-date-gonogo"], ["#date-mvp-prev-input", "Date_MVP_previsionnelle", "#msg-date-mvp-prev"],
    ["#date-mvp-reel-input", "Date_MVP_realisee", "#msg-date-mvp-reel"]].forEach(([sel, champ, selMsg]) => {
    const inp = conteneur.querySelector(sel), msg = conteneur.querySelector(selMsg);
    inp.addEventListener("change", () => sauverChampEmergence(champ, inputVersDateEpoch(inp.value), msg));
  });

  const dateClotureInput = conteneur.querySelector("#date-cloture-input");
  const msgDateCloture = conteneur.querySelector("#msg-date-cloture");
  dateClotureInput.addEventListener("change", () => {
    sauverChampEmergence("Date_de_cloture", inputVersDateEpoch(dateClotureInput.value), msgDateCloture);
  });

  // --- Clôture (archivage) : boutons radio Ouverte / Clôturée + statut de clôture ---
  const msgArchive = conteneur.querySelector("#msg-archive");
  const selectCloture = conteneur.querySelector("#statut-cloture-select");
  const toggleArchive = conteneur.querySelector("#toggle-archive");
  toggleArchive.addEventListener("change", () => {
    if (toggleArchive.checked) {
      const aujourdhui = Math.floor(Date.now() / 86400000) * 86400;
      ecrireClotureDemande(ligne, { [COLONNE_ARCHIVEE]: true, Date_de_cloture: ligne.Date_de_cloture || aujourdhui }, msgArchive);
    } else ecrireClotureDemande(ligne, { [COLONNE_ARCHIVEE]: false, [COLONNE_STATUT_CLOTURE]: "", Date_de_cloture: null }, msgArchive);
  });
  selectCloture.addEventListener("change", () => ecrireClotureDemande(ligne, { [COLONNE_STATUT_CLOTURE]: selectCloture.value }, msgArchive));

  // --- Édition des parties prenantes (ajout / retrait) ---
  const msgPp = conteneur.querySelector("#msg-pp");

  async function sauverPartiesPrenantes(nouveauxIds) {
    msgPp.textContent = "";
    msgPp.className = "msg-sauvegarde";
    try {
      await appliquerActions([
        ["UpdateRecord", TABLE_PRINCIPALE, ligne.id, { Parties_prenantes_concernees: ["L"].concat(nouveauxIds) }]
      ]);
      await rechargerEmergenceEtRafraichir(ligne.id);
    } catch (err) {
      msgPp.textContent = "Erreur : " + err.message;
      msgPp.className = "msg-sauvegarde erreur";
    }
  }

  const inputAjouterPp = conteneur.querySelector("#input-ajouter-pp");
  const btnAjouterPp = conteneur.querySelector("#btn-ajouter-pp");
  if (inputAjouterPp && btnAjouterPp) {
    function tenterAjoutPartiePrenante() {
      const texteTape = inputAjouterPp.value.trim();
      if (!texteTape) return;
      const idsActuels = nettoyerIdsActeurs(refListVersIds(ligne.Parties_prenantes_concernees).map(Number));
      const candidat = acteursTriesParNom.find(a =>
        !idsActuels.includes(a.id) && normaliserTexteRecherche(a.label) === normaliserTexteRecherche(texteTape)
      ) || acteurExistantParMail(mailDeSaisie(texteTape), idsActuels);
      if (!candidat) {
        if (analyserTexteActeurColle(texteTape)) {
          // Texte au format "NOM Prénom - Organisation <mail>" : on ouvre directement la
          // création d'un nouvel acteur avec les champs pré-remplis plutôt que d'afficher une erreur.
          inputAjouterPp.value = "";
          ouvrirModaleActeur("partie-prenante", texteTape);
          return;
        }
        msgPp.textContent = "Aucune correspondance trouvée pour « " + texteTape + " ».";
        msgPp.className = "msg-sauvegarde erreur";
        return;
      }
      inputAjouterPp.value = "";
      sauverPartiesPrenantes(idsActuels.concat([candidat.id]));
    }
    btnAjouterPp.addEventListener("click", tenterAjoutPartiePrenante);
    inputAjouterPp.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); tenterAjoutPartiePrenante(); }
    });
  }
  const btnNouvelActeurPp = conteneur.querySelector("#btn-nouvel-acteur-pp");
  if (btnNouvelActeurPp) {
    btnNouvelActeurPp.addEventListener("click", () => {
      ouvrirModaleActeur("partie-prenante", inputAjouterPp ? inputAjouterPp.value.trim() : "");
    });
  }

  const chipsConteneur = conteneur.querySelector("#pp-chips");
  if (chipsConteneur) {
    chipsConteneur.addEventListener("click", (e) => {
      if (e.target.classList.contains("chip-retirer")) {
        const idARetirer = parseInt(e.target.getAttribute("data-acteur-id"), 10);
        const idsActuels = nettoyerIdsActeurs(refListVersIds(ligne.Parties_prenantes_concernees).map(Number));
        sauverPartiesPrenantes(idsActuels.filter(id => id !== idARetirer));
      }
      if (e.target.classList.contains("chip-modifier")) {
        ouvrirModaleEditionActeur(parseInt(e.target.getAttribute("data-acteur-id"), 10));
      }
    });
  }

  // --- Largeur des colonnes du tableau RIDA (poignées dans les en-têtes) ---
  conteneur.querySelectorAll(".tableau-rida-editable .poignee-rida").forEach(poignee => {
    poignee.addEventListener("click", (e) => e.stopPropagation()); // ne déclenche pas le tri
    poignee.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      poignee.setPointerCapture(e.pointerId);
      const th = poignee.closest("th");
      const cle = th.getAttribute("data-col-rida-w");
      const gauche = th.getBoundingClientRect().left;
      poignee.classList.add("active-resize");
      document.body.style.userSelect = "none";
      document.body.style.cursor = "col-resize";
      const onMove = (ev) => {
        largeursRidaFiche[cle] = Math.max(50, Math.round(ev.clientX - gauche));
        appliquerLargeursRidaFiche();
      };
      const onUp = (ev) => {
        try { poignee.releasePointerCapture(ev.pointerId); } catch (err) { /* ignoré */ }
        poignee.removeEventListener("pointermove", onMove);
        poignee.removeEventListener("pointerup", onUp);
        poignee.classList.remove("active-resize");
        document.body.style.userSelect = "";
        document.body.style.cursor = "";
        sauvegarderLargeursRidaFiche();
      };
      poignee.addEventListener("pointermove", onMove);
      poignee.addEventListener("pointerup", onUp);
    });
  });

  // --- Tri de la table RIDA sur "Pour le" ---
  const thPourLe = conteneur.querySelector("[data-col-rida='Pour_le']");
  if (thPourLe) {
    const flecheRida = thPourLe.querySelector(".fleche-rida");
    if (flecheRida) {
      flecheRida.textContent = triRidaColonne === "Pour_le" ? (triRidaSens === "asc" ? "▲" : "▼") : "";
    }
    thPourLe.addEventListener("click", () => {
      if (triRidaColonne === "Pour_le") triRidaSens = triRidaSens === "asc" ? "desc" : "asc";
      else { triRidaColonne = "Pour_le"; triRidaSens = "asc"; }
      afficherFiche(ligne);
    });
  }

  // --- Édition des lignes RIDA ---
  const ridaTbody = conteneur.querySelector("#rida-tbody");
  const msgRida = conteneur.querySelector("#msg-rida");

  if (ridaTbody) {
    // Ajuste la hauteur de chaque textarea Description à son contenu actuel au chargement
    ridaTbody.querySelectorAll(".rida-description").forEach(ajusterHauteurTextarea);

    // --- Sauvegarde automatique d'une ligne RIDA (plus de bouton "Enregistrer") ---
    async function sauvegarderLigneRida(tr) {
      const ridaId = parseInt(tr.getAttribute("data-rida-id"), 10);
      const champs = {};
      tr.querySelectorAll(".rida-input").forEach(input => {
        const field = input.getAttribute("data-field");
        if (field === "Pour_le" || field === "Fait_le") {
          champs[field] = inputVersDateEpoch(input.value);
        } else {
          champs[field] = input.value;
        }
      });
      // RIDA de type "I" (Information) : Fait le n'est jamais saisi séparément, il suit
      // toujours Pour le (y compris quand on vient de basculer le type sur "I", ou quand on
      // modifie Pour le alors que le type est déjà "I").
      if (champs.RIDA === "I") {
        champs.Fait_le = champs.Pour_le;
      }
      msgRida.textContent = "";
      msgRida.className = "msg-sauvegarde";
      try {
        await appliquerActions([
          ["UpdateRecord", TABLE_RIDA, ridaId, champs]
        ]);
        await rechargerRidaEtRafraichir(ligne.id);
      } catch (err) {
        msgRida.textContent = "Erreur : " + err.message;
        msgRida.className = "msg-sauvegarde erreur";
      }
    }

    ridaTbody.addEventListener("input", (e) => {
      if (e.target.classList.contains("rida-description")) {
        ajusterHauteurTextarea(e.target);
      }
    });

    // Select (type RIDA) et dates : sauvegarde dès la sélection/le changement.
    ridaTbody.addEventListener("change", (e) => {
      if (e.target.matches("select.rida-input, input[type='date'].rida-input")) {
        sauvegarderLigneRida(e.target.closest("tr"));
      }
    });

    // Texte libre (Porteur) et description : sauvegarde à la perte de focus.
    // "focusout" (contrairement à "blur") remonte jusqu'au tbody, pas besoin de capture.
    ridaTbody.addEventListener("focusout", (e) => {
      if (e.target.matches("input[type='text'].rida-input, textarea.rida-input")) {
        sauvegarderLigneRida(e.target.closest("tr"));
      }
    });

    // Sauvegarde du seul champ Porteur (puce bleue, pas un .rida-input générique)
    async function sauvegarderPorteurRida(ridaId, valeur) {
      msgRida.textContent = "";
      msgRida.className = "msg-sauvegarde";
      try {
        await appliquerActions([
          ["UpdateRecord", TABLE_RIDA, ridaId, { Porteur: valeur }]
        ]);
        await rechargerRidaEtRafraichir(ligne.id);
      } catch (err) {
        msgRida.textContent = "Erreur : " + err.message;
        msgRida.className = "msg-sauvegarde erreur";
      }
    }

    // Champ d'ajout du Porteur (texte + autocomplétion, valeur libre acceptée)
    ridaTbody.addEventListener("click", (e) => {
      const b = e.target.closest(".btn-rida-participants");
      if (b) ouvrirModaleParticipants(parseInt(b.getAttribute("data-rida-id"), 10), ligne.id);
    });
    ridaTbody.addEventListener("change", (e) => {
      if (e.target.classList.contains("rida-porteur-ajout-input")) {
        const ridaId = parseInt(e.target.getAttribute("data-rida-id"), 10);
        const texteTape = e.target.value.trim();
        if (!texteTape) return;
        const candidat = acteursTriesParNom.find(a => normaliserTexteRecherche(nomActeurParId(a.id)) === normaliserTexteRecherche(texteTape));
        sauvegarderPorteurRida(ridaId, candidat ? nomActeurParId(candidat.id) : texteTape);
      }
    });

    ridaTbody.addEventListener("click", async (e) => {
      // Effacer une date (Pour le / Fait le)
      if (e.target.classList.contains("btn-effacer-date-rida")) {
        const tr = e.target.closest("tr");
        const input = e.target.previousElementSibling;
        input.value = "";
        await sauvegarderLigneRida(tr);
        return;
      }

      // Effacer le Porteur (puce)
      if (e.target.classList.contains("btn-effacer-rida-porteur")) {
        const ridaId = parseInt(e.target.getAttribute("data-rida-id"), 10);
        await sauvegarderPorteurRida(ridaId, "");
        return;
      }

      // Modifier la fiche de l'acteur affiché comme Porteur
      if (e.target.classList.contains("chip-modifier")) {
        ouvrirModaleEditionActeur(parseInt(e.target.getAttribute("data-acteur-id"), 10));
        return;
      }

      // Supprimer une ligne RIDA
      if (e.target.classList.contains("btn-rida-delete")) {
        const tr = e.target.closest("tr");
        const ridaId = parseInt(tr.getAttribute("data-rida-id"), 10);
        if (!confirm("Supprimer cette ligne RIDA ?")) return;
        try {
          await appliquerActions([
            ["RemoveRecord", TABLE_RIDA, ridaId]
          ]);
          await rechargerRidaEtRafraichir(ligne.id);
        } catch (err) {
          msgRida.textContent = "Erreur lors de la suppression : " + err.message;
          msgRida.className = "msg-sauvegarde erreur";
        }
      }

      // Créer un nouvel acteur pour le Porteur de cette ligne RIDA
      if (e.target.classList.contains("btn-nouvel-acteur-rida")) {
        const ridaId = parseInt(e.target.getAttribute("data-rida-id"), 10);
        const inputPorteur = e.target.closest("tr").querySelector(".rida-porteur-ajout-input");
        ouvrirModaleActeur({ type: "rida-porteur", ridaId: ridaId }, inputPorteur ? inputPorteur.value.trim() : "");
      }
    });
  }

  const btnAjouterRida = conteneur.querySelector("#btn-ajouter-rida");
  if (btnAjouterRida) {
    btnAjouterRida.addEventListener("click", async () => {
      btnAjouterRida.disabled = true;
      try {
        await appliquerActions([
          ["AddRecord", TABLE_RIDA, null, {
            ID2: ligne.id,
            RIDA: "I",
            Pour_le: aujourdHuiEpoch(),
            Fait_le: aujourdHuiEpoch() // RIDA "I" : Fait le suit toujours Pour le, y compris à la création.
            // Porteur volontairement laissé vide à la création.
          }]
        ]);
        await rechargerRidaEtRafraichir(ligne.id);
      } catch (err) {
        msgRida.textContent = "Erreur lors de l'ajout : " + err.message;
        msgRida.className = "msg-sauvegarde erreur";
      } finally {
        btnAjouterRida.disabled = false;
      }
    });
  }

}

// --- Modale : gérer la liste complète des acteurs ---
let filtreGestionActeurNom = "";
let filtreGestionActeurOrg = "";
let triGestionActeurColonne = "Nom_et_Prenom";
let triGestionActeurSens = "asc";

function genererLigneGestionActeur(id) {
  const info = acteursParId[id] || {};
  return "<tr data-acteur-id='" + id + "'>" +
    "<td><input type='text' class='acteur-input' data-field='Nom_et_Prenom' value=\"" + escapeHtml(info.Nom_et_Prenom) + "\"></td>" +
    "<td><input type='text' class='acteur-input' data-field='Organisation' value=\"" + escapeHtml(info.Organisation) + "\"></td>" +
    "<td><input type='text' class='acteur-input' data-field='Organisation_Path' value=\"" + escapeHtml(info.Organisation_Path) + "\"></td>" +
    "<td><input type='text' class='acteur-input' data-field='Role' value=\"" + escapeHtml(info.Role) + "\"></td>" +
    "<td><input type='text' class='acteur-input' data-field='mail' value=\"" + escapeHtml(info.mail) + "\"></td>" +
    "<td><input type='text' class='acteur-input' data-field='Telephone' value=\"" + escapeHtml(info.Telephone) + "\"" +
      (colonneTelephoneActeursDisponible ? "" : " disabled title=\"Colonne Téléphone indisponible dans Grist\"") + "></td>" +
    "<td class='rida-actions'>" +
    "<button class='btn-rida-delete' type='button' title='Supprimer cet acteur'>🗑</button>" +
    "</td></tr>";
}

function rafraichirTableauGestionActeurs() {
  const tbody = document.getElementById("tbody-gestion-acteurs");
  let ids = Object.keys(acteursParId).map(Number);

  if (filtreGestionActeurNom) {
    const q = normaliserTexteRecherche(filtreGestionActeurNom);
    ids = ids.filter(id => normaliserTexteRecherche((acteursParId[id] && acteursParId[id].Nom_et_Prenom) || "").indexOf(q) !== -1);
  }
  if (filtreGestionActeurOrg) {
    const q = normaliserTexteRecherche(filtreGestionActeurOrg);
    ids = ids.filter(id => normaliserTexteRecherche((acteursParId[id] && acteursParId[id].Organisation) || "").indexOf(q) !== -1);
  }

  ids.sort((a, b) => {
    const vA = ((acteursParId[a] && acteursParId[a][triGestionActeurColonne]) || "").toLowerCase();
    const vB = ((acteursParId[b] && acteursParId[b][triGestionActeurColonne]) || "").toLowerCase();
    const cmp = vA.localeCompare(vB);
    return triGestionActeurSens === "asc" ? cmp : -cmp;
  });

  tbody.innerHTML = ids.length
    ? ids.map(id => genererLigneGestionActeur(id)).join("")
    : "<tr><td colspan='7' class='chargement'>Aucun acteur trouvé.</td></tr>";

  mettreAJourFlechesGestionActeurs();
}

function mettreAJourFlechesGestionActeurs() {
  document.querySelectorAll("#vue-contacts [data-col-acteur]").forEach(th => {
    const f = th.querySelector(".fleche-rida");
    if (!f) return;
    f.textContent = th.getAttribute("data-col-acteur") === triGestionActeurColonne
      ? (triGestionActeurSens === "asc" ? "▲" : "▼") : "";
  });
}

document.querySelectorAll("#vue-contacts [data-col-acteur]").forEach(th => {
  th.addEventListener("click", () => {
    const col = th.getAttribute("data-col-acteur");
    if (triGestionActeurColonne === col) triGestionActeurSens = triGestionActeurSens === "asc" ? "desc" : "asc";
    else { triGestionActeurColonne = col; triGestionActeurSens = "asc"; }
    rafraichirTableauGestionActeurs();
  });
});

document.getElementById("recherche-acteur-nom").addEventListener("input", (e) => {
  filtreGestionActeurNom = e.target.value;
  rafraichirTableauGestionActeurs();
});
document.getElementById("recherche-acteur-organisation").addEventListener("input", (e) => {
  filtreGestionActeurOrg = e.target.value;
  rafraichirTableauGestionActeurs();
});

// La gestion des acteurs était auparavant une modale ; c'est désormais l'onglet "Contacts"
// à part entière (voir basculerVue). Le bouton 👥 de la fiche y bascule directement.
function ouvrirModaleGestionActeurs() {
  basculerVue("contacts");
}

function chargerPageContacts() {
  filtreGestionActeurNom = "";
  filtreGestionActeurOrg = "";
  const champNom = document.getElementById("recherche-acteur-nom");
  const champOrg = document.getElementById("recherche-acteur-organisation");
  if (champNom) champNom.value = "";
  if (champOrg) champOrg.value = "";
  rafraichirTableauGestionActeurs();
  const msg = document.getElementById("modale-acteurs-msg");
  if (msg) msg.textContent = "";
}

async function rafraichirApresChangementActeur() {
  await chargerTablesAnnexes();
  rafraichirTableauGestionActeurs();
  const ligneCourante = lignesEmergence.find(l => l.id === ligneSelectionneeId);
  if (ligneCourante) afficherFiche(ligneCourante);
}

// Sauvegarde automatique à la perte de focus : à la sortie de n'importe quel champ de la
// ligne, on compare les valeurs saisies à celles enregistrées et on n'envoie que les champs
// réellement modifiés (pas d'appel si rien n'a changé).
document.getElementById("tbody-gestion-acteurs").addEventListener("focusout", async (e) => {
  if (!e.target.classList.contains("acteur-input")) return;
  const tr = e.target.closest("tr");
  const acteurId = parseInt(tr.getAttribute("data-acteur-id"), 10);
  const infoActuelle = acteursParId[acteurId] || {};
  const champs = {};
  tr.querySelectorAll(".acteur-input").forEach(input => {
    const champ = input.getAttribute("data-field");
    if (input.value !== (infoActuelle[champ] || "")) champs[champ] = input.value;
  });
  if (Object.keys(champs).length === 0) return;
  const msgEl = document.getElementById("modale-acteurs-msg");
  msgEl.textContent = "";
  try {
    await appliquerActions([["UpdateRecord", TABLE_ACTEURS, acteurId, champs]]);
    await rafraichirApresChangementActeur();
  } catch (err) {
    msgEl.textContent = "Erreur : " + err.message;
  }
});

document.getElementById("tbody-gestion-acteurs").addEventListener("click", async (e) => {
  const msgEl = document.getElementById("modale-acteurs-msg");

  if (e.target.classList.contains("btn-rida-delete")) {
    const tr = e.target.closest("tr");
    const acteurId = parseInt(tr.getAttribute("data-acteur-id"), 10);
    if (!confirm("Supprimer cet acteur ? Il sera retiré des fiches où il est référencé.")) return;
    try {
      await appliquerActions([["RemoveRecord", TABLE_ACTEURS, acteurId]]);
      await rafraichirApresChangementActeur();
    } catch (err) {
      msgEl.textContent = "Erreur lors de la suppression : " + err.message;
    }
  }
});

document.getElementById("btn-ajouter-acteur-gestion").addEventListener("click", () => {
  ouvrirModaleActeur("gestion-acteurs", "");
});

// ===== Import / export CSV des contacts (v0.166) =====
// Format compatible avec le fichier annuaire SDID :
// « Prénom;Nom;Nom affiché;Email;Email 2;Tél. bureau;Mobile;Organisation;Fonction;Notes;Divers 1;Divers 2;Divers 3;Divers 4 »
// (séparateur « ; », première ligne = en-têtes). « Divers 1..4 » reçoit à l'export les demandes liées au contact
// (sponsor, partie prenante ou porteur), au format « EMERGENCE-<ID>-<TITRE> », les 4 plus récemment modifiées.
const ENTETES_CSV_CONTACTS = ["Prénom", "Nom", "Nom affiché", "Email", "Email 2", "Tél. bureau", "Mobile", "Organisation", "Fonction", "Notes", "Divers 1", "Divers 2", "Divers 3", "Divers 4"];
const MAX_DEMANDES_CSV_CONTACT = 4;

// « NOM Prénom » -> { nom, prenom } : les premiers mots entièrement en majuscules forment le nom, le reste le prénom.
function separerNomPrenomActeur(nomEtPrenom) {
  const mots = String(nomEtPrenom || "").trim().split(/\s+/).filter(Boolean);
  let i = 0;
  while (i < mots.length && motEstMajuscule(mots[i])) i++;
  if (i === 0) return { nom: "", prenom: mots.join(" ") };
  return { nom: mots.slice(0, i).join(" "), prenom: mots.slice(i).join(" ") };
}

function cleTriMotsNom(texte) {
  return normaliserTexteRecherche(texte).split(/[^a-z0-9]+/).filter(Boolean).sort().join(" ");
}

// Demandes liées à un contact : sponsor, partie prenante concernée, ou porteur (texte libre, comparé sans tenir compte de l'ordre des mots).
function demandesDuContact(acteurId) {
  const cle = cleTriMotsNom(nomActeurParId(acteurId));
  return lignesEmergence.filter(l => {
    if (refListVersIds(l.Sponsor).map(Number).includes(Number(acteurId)) || Number(l.Sponsor) === Number(acteurId)) return true;
    if (refListVersIds(l.Parties_prenantes_concernees).map(Number).includes(Number(acteurId))) return true;
    if (!cle) return false;
    return String(l.Porteurs || "").split(/[;,]/).some(p => p.trim() && cleTriMotsNom(p) === cle);
  });
}

function libelleDemandeCsvContact(ligne) {
  const titre = String(ligne.Titre || "Sans titre").replace(/\s+/g, " ").trim();
  return "EMERGENCE-" + String(ligne.id).padStart(4, "0") + "-" + titre;
}

function quatreDemandesRecentes(acteurId) {
  const cle = l => { const t = epochDerniereModifDemande(l.id); return typeof t === "number" ? t : (typeof l.Date_de_soumission === "number" ? l.Date_de_soumission : 0); };
  return demandesDuContact(acteurId).sort((a, b) => cle(b) - cle(a) || b.id - a.id).slice(0, MAX_DEMANDES_CSV_CONTACT).map(libelleDemandeCsvContact);
}

function telephonesCsvActeur(tel) {
  const brut = String(tel || "").trim();
  if (!brut) return { bureau: "", mobile: "" };
  const parts = brut.split(/\s+\/\s+|\s*;\s*/).map(x => x.trim()).filter(Boolean);
  if (parts.length >= 2) return { bureau: parts[0], mobile: parts[1] };
  const chiffres = brut.replace(/[\s.\-]/g, "").replace(/^(\+33|0033)/, "0");
  return /^0[67]/.test(chiffres) ? { bureau: "", mobile: brut } : { bureau: brut, mobile: "" };
}

function idsActeursAffichesContacts() {
  let ids = Object.keys(acteursParId).map(Number);
  if (filtreGestionActeurNom) { const q = normaliserTexteRecherche(filtreGestionActeurNom); ids = ids.filter(id => normaliserTexteRecherche((acteursParId[id] && acteursParId[id].Nom_et_Prenom) || "").indexOf(q) !== -1); }
  if (filtreGestionActeurOrg) { const q = normaliserTexteRecherche(filtreGestionActeurOrg); ids = ids.filter(id => normaliserTexteRecherche((acteursParId[id] && acteursParId[id].Organisation) || "").indexOf(q) !== -1); }
  ids.sort((a, b) => String((acteursParId[a] && acteursParId[a].Nom_et_Prenom) || "").localeCompare(String((acteursParId[b] && acteursParId[b].Nom_et_Prenom) || ""), "fr"));
  return ids;
}

function construireCsvContacts() {
  const ids = idsActeursAffichesContacts();
  const rows = [ENTETES_CSV_CONTACTS.map(echapperCsv).join(";")];
  ids.forEach(id => {
    const a = acteursParId[id] || {};
    const { nom, prenom } = separerNomPrenomActeur(a.Nom_et_Prenom);
    const org = a.Organisation_Path || a.Organisation || "";
    const affiche = [a.Nom_et_Prenom || "", org.replace(/\//g, " ")].filter(Boolean).join(" ");
    const tel = telephonesCsvActeur(a.Telephone);
    const dem = quatreDemandesRecentes(id);
    const cells = [prenom, nom, affiche, a.mail || "", "", tel.bureau, tel.mobile, org, a.Role || "", a.Notes || "", dem[0] || "", dem[1] || "", dem[2] || "", dem[3] || ""];
    rows.push(cells.map(echapperCsv).join(";"));
  });
  return { texte: "﻿" + rows.join("\r\n"), nb: ids.length };
}

function exporterContactsCsv() {
  const msg = document.getElementById("modale-acteurs-msg");
  const { texte, nb } = construireCsvContacts();
  const d = new Date();
  const dateTxt = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  telechargerBlob(new Blob([texte], { type: "text/csv;charset=utf-8" }), "contacts_emergence_" + dateTxt + ".csv");
  if (msg) msg.textContent = nb + " contact(s) exporté(s).";
}

// Analyse un CSV (séparateur « ; », « , » ou tabulation, détecté sur la 1re ligne ; guillemets doublés gérés).
function analyserCsvTexte(texte) {
  let t = String(texte || "").replace(/^﻿/, "");
  const premiere = t.split(/\r?\n/, 1)[0] || "";
  const compte = c => (premiere.match(new RegExp(c === "\t" ? "\\t" : "\\" + c, "g")) || []).length;
  const sep = [";", "\t", ","].map(c => [c, compte(c)]).sort((a, b) => b[1] - a[1])[0][0];
  const lignes = []; let ligne = [], cell = "", entre = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (entre) {
      if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else entre = false; } else cell += c;
    } else if (c === '"') entre = true;
    else if (c === sep) { ligne.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && t[i + 1] === "\n") i++; ligne.push(cell); cell = ""; lignes.push(ligne); ligne = []; }
    else cell += c;
  }
  if (cell !== "" || ligne.length) { ligne.push(cell); lignes.push(ligne); }
  return lignes.filter(l => l.some(x => String(x).trim() !== ""));
}

function lireFichierTexteAvecEncodage(buffer) {
  try { return new TextDecoder("utf-8", { fatal: true }).decode(buffer); }
  catch (e) { return new TextDecoder("windows-1252").decode(buffer); }
}

// Transforme les lignes CSV en contacts { Nom_et_Prenom, Organisation, Organisation_Path, Role, mail, Telephone, Notes }.
// Une cellule qui répète son propre en-tête (ex. « Fonction » dans la colonne « Fonction ») est un gabarit : ignorée.
function contactsDepuisCsv(lignes) {
  if (lignes.length < 2) return [];
  const norm = x => normaliserTexteRecherche(x).replace(/[^a-z0-9]+/g, " ").trim();
  const idx = {}; lignes[0].forEach((h, i) => { idx[norm(h)] = i; });
  const col = (ligne, nom) => { const i = idx[norm(nom)]; if (i === undefined) return ""; const v = String(ligne[i] === undefined ? "" : ligne[i]).trim(); return norm(v) === norm(nom) ? "" : v; };
  const contacts = [];
  lignes.slice(1).forEach(ligne => {
    const nom = col(ligne, "Nom"), prenom = col(ligne, "Prénom"), affiche = col(ligne, "Nom affiché");
    let nomEtPrenom = [nom, prenom].filter(Boolean).join(" ");
    if (!nomEtPrenom) nomEtPrenom = affiche;
    const mail = col(ligne, "Email") || col(ligne, "Email 2");
    if (!nomEtPrenom && !mail) return;
    const org = col(ligne, "Organisation");
    const bureau = col(ligne, "Tél. bureau"), mobile = col(ligne, "Mobile");
    const c = { Nom_et_Prenom: nomEtPrenom || (nomPrenomDepuisEmail(mail) || {}).nomEtPrenom || mail };
    if (mail) c.mail = mail;
    if (org) { c.Organisation_Path = org; c.Organisation = org.split("/").pop().trim(); }
    if (col(ligne, "Fonction")) c.Role = col(ligne, "Fonction");
    if (bureau || mobile) c.Telephone = [bureau, mobile].filter(Boolean).join(" / ");
    if (col(ligne, "Notes")) c.Notes = col(ligne, "Notes");
    contacts.push(c);
  });
  return contacts;
}

// Rapproche un contact importé d'un contact existant : par e-mail, sinon par nom (ordre des mots indifférent).
function trouverActeurExistant(c) {
  const mail = String(c.mail || "").trim().toLowerCase();
  const ids = Object.keys(acteursParId);
  if (mail) { const id = ids.find(i => String(acteursParId[i].mail || "").trim().toLowerCase() === mail); if (id) return Number(id); }
  const cle = cleTriMotsNom(c.Nom_et_Prenom);
  if (cle) { const id = ids.find(i => cleTriMotsNom(acteursParId[i].Nom_et_Prenom) === cle); if (id) return Number(id); }
  return null;
}

// Import non destructif : un contact existant n'est que complété (champs vides), jamais écrasé.
function planImportContacts(contacts) {
  const creations = [], completions = []; let inchanges = 0;
  const dejaVus = new Set();
  contacts.forEach(c => {
    const cleDoublon = (String(c.mail || "").toLowerCase()) || cleTriMotsNom(c.Nom_et_Prenom);
    if (dejaVus.has(cleDoublon)) return; dejaVus.add(cleDoublon);
    const id = trouverActeurExistant(c);
    if (id === null) { creations.push(c); return; }
    const a = acteursParId[id], maj = {};
    Object.keys(c).forEach(k => { if (k !== "Nom_et_Prenom" && !String(a[k] || "").trim()) maj[k] = c[k]; });
    if (Object.keys(maj).length) completions.push({ id, maj }); else inchanges++;
  });
  return { creations, completions, inchanges };
}

async function importerContactsCsv(fichier) {
  const msg = document.getElementById("modale-acteurs-msg");
  try {
    const texte = lireFichierTexteAvecEncodage(await fichier.arrayBuffer());
    const contacts = contactsDepuisCsv(analyserCsvTexte(texte));
    if (!contacts.length) { if (msg) msg.textContent = "Import : aucun contact exploitable dans ce fichier (en-têtes attendus : Prénom;Nom;…;Email;…)."; return; }
    const plan = planImportContacts(contacts);
    const resume = plan.creations.length + " création(s), " + plan.completions.length + " contact(s) complété(s), " + plan.inchanges + " inchangé(s)";
    if (!plan.creations.length && !plan.completions.length) { if (msg) msg.textContent = "Import : rien à faire (" + resume + ")."; return; }
    if (!confirm("Importer " + contacts.length + " contact(s) ?\n" + resume + ".\nLes contacts existants sont seulement complétés (champs vides), jamais écrasés.")) return;
    const actions = plan.creations.map(c => ["AddRecord", TABLE_ACTEURS, null, c]).concat(plan.completions.map(x => ["UpdateRecord", TABLE_ACTEURS, x.id, x.maj]));
    for (let i = 0; i < actions.length; i += 100) await appliquerActions(actions.slice(i, i + 100));
    await chargerTablesAnnexes();
    rafraichirTableauGestionActeurs();
    if (msg) msg.textContent = "Import terminé : " + resume + ".";
  } catch (err) {
    console.error("Import CSV contacts :", err);
    if (msg) msg.textContent = "Erreur d'import : " + err.message;
  }
}

const btnExportContactsCsv = document.getElementById("btn-export-contacts-csv");
if (btnExportContactsCsv) btnExportContactsCsv.addEventListener("click", exporterContactsCsv);
const btnImportContactsCsv = document.getElementById("btn-import-contacts-csv");
const inputImportContactsCsv = document.getElementById("input-import-contacts-csv");
if (btnImportContactsCsv && inputImportContactsCsv) {
  btnImportContactsCsv.addEventListener("click", () => inputImportContactsCsv.click());
  inputImportContactsCsv.addEventListener("change", async () => {
    const f = inputImportContactsCsv.files && inputImportContactsCsv.files[0];
    inputImportContactsCsv.value = "";
    if (f) await importerContactsCsv(f);
  });
}

// Un "mot" est considéré entièrement en MAJUSCULES s'il contient au moins une lettre et aucune
// lettre minuscule (les chiffres/ponctuation comme "21/DIR" ne comptent pas contre lui).
function motEstMajuscule(mot) {
  return /\p{Lu}/u.test(mot) && !/\p{Ll}/u.test(mot);
}

// Détecte un texte collé au format "NOM Prénom - Organisation <mail>" ou "NOM Prénom
// ORGANISATION <mail>" (annuaire, signature de mail...) et en extrait le nom, l'organisation et
// le mail. Retourne null si le texte ne suit pas ce format (auquel cas on le traite comme un
// simple nom tapé à la main).
//
// Règles :
// - Un tiret isolé (entouré d'espaces) est, s'il est présent, le séparateur Nom/Prénom <-> Organisation.
// - Un tiret collé à l'intérieur d'un mot (ex. "SUD-EST") n'est PAS un séparateur : il fait partie
//   du mot (Nom ou Organisation) auquel il appartient, qu'il y ait ou non un tiret séparateur par ailleurs.
// - En l'absence de tiret séparateur isolé, on se fie à la casse : le(s) premier(s) mot(s) en
//   MAJUSCULES forment le Nom, le(s) mot(s) suivant(s) qui ne sont PAS entièrement en majuscules
//   forment le Prénom, et tout ce qui reste (à nouveau en MAJUSCULES) forme l'Organisation.
// v0.187 : formats avec adresse seule acceptés : « a.b@x.fr <a.b@x.fr> », « (a.b@x.fr <a.b@x.fr>) », « (a.b@x.fr) », « a.b@x.fr »,
// ou « Prénom Nom <a.b@x.fr> ». Le nom est déduit de l'adresse (prenom.nom@ → « NOM Prénom ») ; l'organisation reste à compléter.
const REGEX_MAIL_SIMPLE = /[^\s<>()",;]+@[^\s<>()",;]+\.[^\s<>()",;]+/;
function mailDeSaisie(texte) { const m = REGEX_MAIL_SIMPLE.exec(String(texte || "")); return m ? m[0].toLowerCase() : ""; }
function nomDepuisMail(mail) {
  const local = String(mail).split("@")[0].replace(/\+.*$/, "");
  const parts = local.split(/[._-]+/).filter(Boolean).map(x => x.replace(/\d+/g, "")).filter(Boolean);
  if (!parts.length) return "";
  const cap = (x) => x.charAt(0).toUpperCase() + x.slice(1).toLowerCase();
  if (parts.length === 1) return cap(parts[0]);
  return parts.slice(1).join(" ").toUpperCase() + " " + cap(parts[0]);
}
function analyserMailSeul(texte) {
  const t = String(texte || "").trim();
  const mail = mailDeSaisie(t);
  if (!mail) return null;
  const avant = t.replace(/^[\s(]+|[\s)]+$/g, "").replace(/<[^>]*>/g, " ").replace(/[()]/g, " ").replace(mail, "").replace(/\s+/g, " ").trim();
  const nom = avant && !/@/.test(avant) ? avant : nomDepuisMail(mail);
  return nom ? { nom, organisation: "", mail } : null;
}
function acteurExistantParMail(mail, exclusIds) {
  const cible = String(mail || "").trim().toLowerCase();
  if (!cible) return null;
  return acteursTriesParNom.find(a => !(exclusIds || []).includes(a.id) && String((acteursParId[a.id] || {}).mail || "").trim().toLowerCase() === cible) || null;
}
function analyserTexteActeurColle(texte) {
  return analyserTexteActeurCollePrincipal(texte) || analyserMailSeul(texte);
}
function analyserTexteActeurCollePrincipal(texte) {
  const matchMail = /^(.*?)\s*<\s*([^<>\s]+@[^<>\s]+)\s*>\s*$/.exec((texte || "").trim());
  if (!matchMail) return null;
  const avantMail = matchMail[1].trim();
  const mail = matchMail[2].trim();
  if (!avantMail) return null;

  const mots = avantMail.split(/\s+/).filter(Boolean);
  if (mots.length < 2) return null;

  let motsNomPrenom, motsOrganisation;
  const indexSeparateur = mots.findIndex(m => m === "-");

  if (indexSeparateur > 0 && indexSeparateur < mots.length - 1) {
    // Tiret isolé trouvé : séparateur explicite entre Nom Prénom et Organisation.
    motsNomPrenom = mots.slice(0, indexSeparateur);
    motsOrganisation = mots.slice(indexSeparateur + 1);
  } else {
    // Pas de tiret séparateur isolé : on avance tant que les mots sont en MAJUSCULES (le Nom),
    // puis tant qu'ils ne le sont pas (le Prénom) ; le reste (à nouveau en majuscules) est
    // l'Organisation.
    let i = 0;
    while (i < mots.length && motEstMajuscule(mots[i])) i++;
    const finNom = i;
    if (finNom === 0 || finNom >= mots.length) return null; // pas de Nom en majuscules, ou rien après
    while (i < mots.length && !motEstMajuscule(mots[i])) i++;
    if (i === finNom) return null; // pas de Prénom détecté (en minuscules) après le Nom
    motsNomPrenom = mots.slice(0, i);
    motsOrganisation = mots.slice(i);
  }

  const nom = motsNomPrenom.join(" ").trim();
  const organisation = motsOrganisation.join(" ").trim();
  if (!nom || !organisation) return null;
  return { nom, organisation, mail };
}

// --- Modale : créer / modifier un acteur ---
let contexteModaleActeur = null;

function ouvrirModaleActeur(contexte, nomPreRempli) {
  contexteModaleActeur = contexte;
  acteurEnEditionId = null;
  // Si le texte tapé/collé suit le format "NOM Prénom - Organisation <mail>", on pré-remplit
  // directement Nom, Organisation et Mail plutôt que de tout mettre dans le champ Nom.
  const infosExtraites = analyserTexteActeurColle(nomPreRempli);
  document.getElementById("modale-acteur-titre").textContent = "Créer un nouvel acteur";
  document.getElementById("modale-acteur-valider").textContent = "Créer";
  document.getElementById("modale-acteur-nom").value = infosExtraites ? infosExtraites.nom : (nomPreRempli || "");
  document.getElementById("modale-acteur-organisation").value = infosExtraites ? infosExtraites.organisation : "";
  document.getElementById("modale-acteur-organisation-path").value = "";
  document.getElementById("modale-acteur-role").value = "";
  document.getElementById("modale-acteur-mail").value = infosExtraites ? infosExtraites.mail : "";
  document.getElementById("modale-acteur-telephone").value = "";
  document.getElementById("modale-acteur-msg").textContent = "";
  document.getElementById("modale-acteur-fond").style.display = "flex";
}

// Ouvre la même modale en mode "modifier" pour un acteur existant (déclenché par
// l'icône 👤 sur une puce Sponsor/Porteurs/Parties prenantes).
function ouvrirModaleEditionActeur(acteurId) {
  const info = acteursParId[acteurId];
  if (!info) return;
  contexteModaleActeur = null;
  acteurEnEditionId = acteurId;
  document.getElementById("modale-acteur-titre").textContent = "Modifier l'acteur";
  document.getElementById("modale-acteur-valider").textContent = "Enregistrer";
  document.getElementById("modale-acteur-nom").value = info.Nom_et_Prenom || "";
  document.getElementById("modale-acteur-organisation").value = info.Organisation || "";
  document.getElementById("modale-acteur-organisation-path").value = info.Organisation_Path || "";
  document.getElementById("modale-acteur-role").value = info.Role || "";
  document.getElementById("modale-acteur-mail").value = info.mail || "";
  document.getElementById("modale-acteur-telephone").value = info.Telephone || "";
  document.getElementById("modale-acteur-msg").textContent = "";
  document.getElementById("modale-acteur-fond").style.display = "flex";
}

document.getElementById("modale-acteur-annuler").addEventListener("click", () => {
  acteurEnEditionId = null;
  document.getElementById("modale-acteur-fond").style.display = "none";
});

document.getElementById("modale-acteur-valider").addEventListener("click", async () => {
  const nom = document.getElementById("modale-acteur-nom").value.trim();
  const organisation = document.getElementById("modale-acteur-organisation").value.trim();
  const organisationPath = document.getElementById("modale-acteur-organisation-path").value.trim();
  const role = document.getElementById("modale-acteur-role").value.trim();
  const mail = document.getElementById("modale-acteur-mail").value.trim();
  const telephone = document.getElementById("modale-acteur-telephone").value.trim();
  const msgEl = document.getElementById("modale-acteur-msg");
  const btnValider = document.getElementById("modale-acteur-valider");

  if (!nom) {
    msgEl.textContent = "Le nom est obligatoire.";
    return;
  }

  btnValider.disabled = true;
  msgEl.textContent = "";

  // --- Mode édition d'un acteur existant (icône 👤 sur une puce) ---
  if (acteurEnEditionId) {
    try {
      await appliquerActions([
        ["UpdateRecord", TABLE_ACTEURS, acteurEnEditionId, {
          Nom_et_Prenom: nom,
          Organisation: organisation,
          Organisation_Path: organisationPath,
          Role: role,
          mail: mail,
          Telephone: telephone
        }]
      ]);
      await rafraichirApresChangementActeur();
      acteurEnEditionId = null;
      document.getElementById("modale-acteur-fond").style.display = "none";
    } catch (err) {
      msgEl.textContent = "Erreur : " + err.message;
    } finally {
      btnValider.disabled = false;
    }
    return;
  }

  try {
    // Si un acteur avec exactement ce Nom Prénom existe déjà, on complète sa fiche (en ne
    // remplissant que les champs encore vides, sans écraser ce qui est déjà renseigné) plutôt
    // que de créer un doublon.
    const nomNormalise = normaliserTexteRecherche(nom);
    const acteurExistant = acteursTriesParNom.find(a => {
      const infos = acteursParId[a.id];
      return infos && normaliserTexteRecherche((infos.Nom_et_Prenom || "").trim()) === nomNormalise;
    });

    let nouvelId;
    if (acteurExistant) {
      const infosActuelles = acteursParId[acteurExistant.id];
      const champsACompleter = {};
      if (!infosActuelles.Organisation && organisation) champsACompleter.Organisation = organisation;
      if (!infosActuelles.Organisation_Path && organisationPath) champsACompleter.Organisation_Path = organisationPath;
      if (!infosActuelles.Role && role) champsACompleter.Role = role;
      if (!infosActuelles.mail && mail) champsACompleter.mail = mail;
      if (!infosActuelles.Telephone && telephone) champsACompleter.Telephone = telephone;
      if (Object.keys(champsACompleter).length > 0) {
        await appliquerActions([
          ["UpdateRecord", TABLE_ACTEURS, acteurExistant.id, champsACompleter]
        ]);
      }
      nouvelId = acteurExistant.id;
    } else {
      const resultat = await appliquerActions([
        ["AddRecord", TABLE_ACTEURS, null, {
          Nom_et_Prenom: nom,
          Organisation: organisation,
          Organisation_Path: organisationPath,
          Role: role,
          mail: mail,
          Telephone: telephone
        }]
      ]);
      nouvelId = resultat && resultat.retValues ? resultat.retValues[0] : null;
    }

    // Recharge la table Acteurs pour connaître localement les infos à jour
    await chargerTablesAnnexes();

    const ligne = lignesEmergence.find(l => l.id === ligneSelectionneeId);

    if (contexteModaleActeur && typeof contexteModaleActeur === "object" && contexteModaleActeur.type === "rida-porteur") {
      if (nouvelId) {
        const nomSeul = nomActeurParId(nouvelId);
        await appliquerActions([
          ["UpdateRecord", TABLE_RIDA, contexteModaleActeur.ridaId, { Porteur: nomSeul }]
        ]);
        await rechargerRidaEtRafraichir(ligneSelectionneeId);
      }
    } else if (contexteModaleActeur === "gestion-acteurs") {
      // Ajout depuis la modale "Gérer les acteurs" : rien à assigner à une fiche,
      // on rafraîchit juste le tableau (chargerTablesAnnexes() ci-dessus l'a déjà mis à jour).
      rafraichirTableauGestionActeurs();
    } else if (ligne && nouvelId) {
      if (contexteModaleActeur === "sponsor") {
        await appliquerActions([
          ["UpdateRecord", TABLE_PRINCIPALE, ligne.id, { Sponsor: nouvelId }]
        ]);
      } else if (contexteModaleActeur === "porteurs") {
        const label = ligneActeur(nouvelId);
        await appliquerActions([
          ["UpdateRecord", TABLE_PRINCIPALE, ligne.id, { Porteurs: label }]
        ]);
      } else if (contexteModaleActeur === "partie-prenante") {
        const idsActuels = nettoyerIdsActeurs(refListVersIds(ligne.Parties_prenantes_concernees).map(Number));
        await appliquerActions([
          ["UpdateRecord", TABLE_PRINCIPALE, ligne.id, {
            Parties_prenantes_concernees: ["L"].concat(idsActuels.concat([nouvelId]))
          }]
        ]);
      }
      await rechargerEmergenceEtRafraichir(ligne.id);
    }

    document.getElementById("modale-acteur-fond").style.display = "none";
  } catch (err) {
    msgEl.textContent = "Erreur : " + err.message;
  } finally {
    btnValider.disabled = false;
  }
});

// --- Supprimer la fiche sélectionnée ---
// Éléments attachés en propre à une fiche : lignes RIDA (ID2), images collées (Emergence_Images.ID2). Les messages (e-mails) ne sont
// pas supprimés : ils peuvent concerner d'autres demandes, seul leur lien avec la fiche est retiré.
async function planSuppressionDemande(id) {
  const rida = ridaToutes.filter(r => idDepuisRef(r.ID2) === id).map(r => r.id);
  let images = [], pj = [];
  try {
    const t = await grist.docApi.fetchTable(TABLE_IMAGES);
    images = (t.id || []).filter((x, k) => Number(t.ID2 && t.ID2[k]) === id);
  } catch (e) { /* table images absente : rien à supprimer */ }
  try {
    const t = await grist.docApi.fetchTable(TABLE_PJ);
    pj = (t.id || []).filter((x, k) => idDepuisRef(t.ID2 && t.ID2[k]) === id);
  } catch (e) { /* table des pièces jointes absente : rien à supprimer */ }
  if (!messagesCharges) { try { await chargerMessages(); } catch (e) { /* ignoré */ } }
  const messages = messagesBrut.filter(m => m.demandes.includes(id));
  return { rida, images, pj, messages };
}
let planSuppr = null;
document.getElementById("btn-supprimer-demande").addEventListener("click", async () => {
  if (!ligneSelectionneeId || !estAdmin()) return;
  const id = ligneSelectionneeId;
  const ligne = lignesEmergence.find(l => l.id === id);
  planSuppr = await planSuppressionDemande(id);
  const n = (k, a, b) => k + " " + (k > 1 ? b : a);
  const elements = [];
  if (planSuppr.rida.length) elements.push(n(planSuppr.rida.length, "ligne RIDA", "lignes RIDA"));
  if (planSuppr.images.length) elements.push(n(planSuppr.images.length, "image", "images"));
  if (planSuppr.pj.length) elements.push(n(planSuppr.pj.length, "pièce jointe", "pièces jointes"));
  document.getElementById("modale-suppr-texte").textContent =
    "Voulez-vous vraiment supprimer la fiche « " + (ligne && ligne.Titre ? ligne.Titre : "Sans titre") + " » ?" +
    (elements.length ? " Seront aussi supprimés : " + elements.join(", ") + "." : "") +
    (planSuppr.messages.length ? " " + n(planSuppr.messages.length, "message lié sera conservé", "messages liés seront conservés") + " (simplement détaché" + (planSuppr.messages.length > 1 ? "s" : "") + ")." : "") +
    " Cette action est irréversible.";
  document.getElementById("modale-suppr-msg").textContent = "";
  document.getElementById("modale-suppr-fond").style.display = "flex";
});

document.getElementById("modale-suppr-annuler").addEventListener("click", () => {
  document.getElementById("modale-suppr-fond").style.display = "none";
});

document.getElementById("modale-suppr-valider").addEventListener("click", async () => {
  if (!ligneSelectionneeId || !estAdmin()) {
    document.getElementById("modale-suppr-fond").style.display = "none";
    return;
  }
  const btn = document.getElementById("modale-suppr-valider");
  const msgEl = document.getElementById("modale-suppr-msg");
  btn.disabled = true;
  msgEl.textContent = "";
  try {
    const plan = await planSuppressionDemande(ligneSelectionneeId);
    const actionsSuppression = [];
    if (plan.rida.length) actionsSuppression.push(["BulkRemoveRecord", TABLE_RIDA, plan.rida]);
    if (plan.images.length) actionsSuppression.push(["BulkRemoveRecord", TABLE_IMAGES, plan.images]);
    if (plan.pj.length) actionsSuppression.push(["BulkRemoveRecord", TABLE_PJ, plan.pj]);
    plan.messages.forEach(m => {
      const reste = m.demandes.filter(x => x !== ligneSelectionneeId);
      actionsSuppression.push(["UpdateRecord", TABLE_MESSAGES, m.id, { Demandes: reste.length ? ["L"].concat(reste) : null }]);
    });
    actionsSuppression.push(["RemoveRecord", TABLE_PRINCIPALE, ligneSelectionneeId]);
    await appliquerActions(actionsSuppression);
    plan.messages.forEach(m => { m.demandes = m.demandes.filter(x => x !== ligneSelectionneeId); });
    ligneSelectionneeId = null;
    document.getElementById("fiche-container").innerHTML = "";
    masquerApercuVolet(); modeApercu = true; afficherZoneListe();
    await chargerTablePrincipale();
    remplirOptionsFiltres();
    afficherListe();
    document.getElementById("modale-suppr-fond").style.display = "none";
  } catch (err) {
    msgEl.textContent = "Erreur : " + err.message;
  } finally {
    btn.disabled = false;
  }
});

// --- Créer une nouvelle demande vide ---
document.getElementById("btn-creer-demande").addEventListener("click", async () => {
  const btn = document.getElementById("btn-creer-demande");
  btn.disabled = true;
  try {
    const idsAvant = new Set(lignesEmergence.map(l => l.id));
    const resultat = await appliquerActions([
      ["AddRecord", TABLE_PRINCIPALE, null, { Statut: NOM_STATUT.nouveau }]
    ]);
    let nouvelId = resultat && resultat.retValues ? resultat.retValues[0] : null;
    if (Array.isArray(nouvelId)) nouvelId = nouvelId[0];
    if (typeof nouvelId !== "number") nouvelId = null;

    // Ligne RIDA "Information" automatique à la création de la demande, datée d'aujourd'hui (seulement si le journal automatique est coché dans les Paramètres).
    if (nouvelId && journalModificationsActif) {
      await appliquerActions([
        ["AddRecord", TABLE_RIDA, null, {
          ID2: nouvelId,
          RIDA: "I",
          Pour_le: aujourdHuiEpoch(),
          Fait_le: aujourdHuiEpoch(), // RIDA "I" : Fait le suit toujours Pour le
          Description: "Création"
        }]
      ]);
    }

    await chargerTablePrincipale();
    await chargerTablesAnnexes();
    remplirOptionsFiltres();
    // Si l'identifiant n'a pas été renvoyé par Grist, on retrouve la ligne ajoutée : c'est
    // celle dont l'id n'existait pas avant la création.
    if (!nouvelId) {
      const nouvelles = lignesEmergence.filter(l => !idsAvant.has(l.id));
      if (nouvelles.length) nouvelId = nouvelles[nouvelles.length - 1].id;
    }
    afficherListe();
    if (nouvelId) {
      if (vueActuelle !== "demandes") basculerVue("demandes");
      selectionnerLigne(nouvelId); // ouvre la fiche
      const ficheNouvelle = lignesEmergence.find(l => l.id === nouvelId);
      const conteneurFiche = document.getElementById("fiche-container");
      if (ficheNouvelle && conteneurFiche && !conteneurFiche.innerHTML.trim()) afficherFiche(ficheNouvelle);
      // La fiche s'affiche sous la liste : on l'amène à l'écran pour qu'elle soit bien visible
      // (sans cela, avec une longue liste, elle s'ouvre hors de la zone visible).
      const tr = document.querySelector('#corps-tableau tr[data-id="' + nouvelId + '"]');
      if (tr && typeof tr.scrollIntoView === "function") tr.scrollIntoView({ block: "nearest" });
      if (conteneurFiche && typeof conteneurFiche.scrollIntoView === "function") conteneurFiche.scrollIntoView({ block: "start" });
    }
  } catch (err) {
    alert("Erreur lors de la création de la demande : " + err.message);
  } finally {
    btn.disabled = false;
  }
});

// --- Vue Actions (tableau consolidé, tous dossiers confondus) ---
let filtreActionType = new Set(["I", "D", "A"]);           // vide ou taille 3 = pas de filtre
let filtreActionStatutSelection = new Set(STATUTS_ACTIFS_PAR_DEFAUT); // défaut : statuts 0 à 4
let filtreActionOrganisationSelection = new Set();           // vide = toutes les organisations
let filtreActionFaitLe = "tout";                             // "tout" | "vide"
let filtreActionSponsor = "";
let filtreActionPorteur = "";
let filtreActionTitre = "";
let filtreActionDescription = "";
let triActionColonne = "Pour_le";
let triActionSens = "desc";
let lignesActionsAffichees = []; // dernières lignes filtrées/triées rendues, pour l'export CSV

function nomDemandeParId2(valeurId2) {
  const id = idDepuisRef(valeurId2);
  const ligne = lignesEmergence.find(l => l.id === id);
  return {
    id: id,
    titre: ligne ? (ligne.Titre || "Sans titre") : "—",
    objet: ligne ? String(ligne.Objet_de_la_demande || "").replace(/\s+/g, " ").trim() : "",
    sponsor: ligne ? nomActeur(ligne.Sponsor) : "",
    sponsorId: ligne ? (ligne.Sponsor || null) : null,
    organisation: ligne ? (ligne.Organisation || "") : "",
    statut: ligne ? (ligne.Statut || "") : ""
  };
}

// Détermine si une ligne d'action est en retard (rouge) ou prévue dans la semaine (bleu).
// Une action déjà réalisée (Fait_le renseigné) n'est jamais mise en avant.
function classeUrgenceAction(r) {
  if (r.Fait_le) return "";
  if (!r.Pour_le || typeof r.Pour_le !== "number") return "";
  const maintenant = epochDateDuJour();
  const uneSemaine = 7 * 24 * 3600;
  if (r.Pour_le < maintenant) return "action-retard";
  if (r.Pour_le <= maintenant + uneSemaine) return "action-proche";
  return "";
}

// --- Config colonnes (afficher/masquer les colonnes du tableau Actions) ---
function construirePopupConfigColonnesActions() {
  const popup = document.getElementById("popup-config-colonnes-actions");
  if (!popup) return;
  popup.innerHTML = blocTailleTexteHtml() + ORDRE_COLONNES_ACTIONS.map(col =>
    "<label><input type='checkbox' class='case-config-colonne-actions' value=\"" + escapeHtml(col) + "\"" +
    (colonnesVisiblesActions.has(col) ? " checked" : "") + ">" + escapeHtml(LIBELLES_COLONNES_ACTIONS[col] || col) + "</label>"
  ).join("");
  brancherBoutonsTailleTexte(popup);
  popup.querySelectorAll(".case-config-colonne-actions").forEach(cb => {
    cb.addEventListener("change", () => {
      if (cb.checked) colonnesVisiblesActions.add(cb.value);
      else colonnesVisiblesActions.delete(cb.value);
      sauvegarderColonnesMasqueesActionsDansStockage();
      appliquerVisibiliteColonnesActions();
    });
  });
}

function appliquerVisibiliteColonnesActions() {
  const table = document.getElementById("table-actions");
  if (!table) return;
  table.querySelectorAll("thead th[data-col-action]").forEach(th => {
    const nomCol = th.getAttribute("data-col-action");
    th.style.display = colonnesVisiblesActions.has(nomCol) ? "" : "none";
  });
  table.querySelectorAll("tbody tr[data-demande-id]").forEach(tr => {
    const tds = tr.querySelectorAll("td");
    tds.forEach((td, index) => {
      const nomCol = ORDRE_COLONNES_ACTIONS[index];
      td.style.display = colonnesVisiblesActions.has(nomCol) ? "" : "none";
    });
  });
}

function appliquerLargeursColonnesActions() {
  const table = document.getElementById("table-actions");
  if (!table) return;
  table.querySelectorAll("thead th[data-col-action]").forEach(th => {
    const nomCol = th.getAttribute("data-col-action");
    const largeur = largeursColonnesActions[nomCol];
    if (largeur) {
      th.style.width = largeur + "px";
      th.style.minWidth = largeur + "px";
      th.style.maxWidth = largeur + "px";
    }
  });
  table.querySelectorAll("tbody tr[data-demande-id]").forEach(tr => {
    const tds = tr.querySelectorAll("td");
    tds.forEach((td, index) => {
      const nomCol = ORDRE_COLONNES_ACTIONS[index];
      const largeur = largeursColonnesActions[nomCol];
      if (largeur) {
        td.style.width = largeur + "px";
        td.style.minWidth = largeur + "px";
        td.style.maxWidth = largeur + "px";
      }
    });
  });
}

const btnConfigColonnesActions = document.getElementById("btn-config-colonnes-actions");
if (btnConfigColonnesActions) {
  btnConfigColonnesActions.addEventListener("click", (e) => {
    e.stopPropagation();
    const popup = document.getElementById("popup-config-colonnes-actions");
    popup.style.display = popup.style.display === "none" ? "block" : "none";
  });
  document.addEventListener("click", (e) => {
    const conteneur = btnConfigColonnesActions.closest(".filtre-multi-conteneur");
    if (conteneur && !conteneur.contains(e.target)) {
      document.getElementById("popup-config-colonnes-actions").style.display = "none";
    }
  });
}

// --- Filtres par colonne (icône 🔎 dans chaque en-tête du tableau Actions) ---
// Une seule popup à la fois, positionnée en absolu (position: fixed) sous l'icône cliquée,
// pour ne pas être rognée par l'overflow: hidden de l'en-tête (comme le serait un enfant du <th>).
function fermerPopupFiltreActionColonne() {
  const ancienne = document.querySelector(".popup-filtre-action-colonne");
  if (ancienne) ancienne.remove();
}

// Libellé/état "actif" affiché sur l'icône de filtre de chaque colonne, pour voir en un coup
// d'œil quelles colonnes ont un filtre appliqué.
function filtreActionColonneEstActif(champ) {
  if (champ === "titre") return !!filtreActionTitre;
  if (champ === "sponsor") return !!filtreActionSponsor;
  if (champ === "organisation") return filtreActionOrganisationSelection.size > 0;
  if (champ === "statut") return filtreActionStatutSelection.size > 0;
  if (champ === "RIDA") return filtreActionType.size > 0 && filtreActionType.size < 3;
  if (champ === "Porteur") return !!filtreActionPorteur;
  if (champ === "Fait_le") return filtreActionFaitLe !== "tout";
  if (champ === "Description") return !!filtreActionDescription;
  return false;
}

function mettreAJourIconesFiltreActions() {
  document.querySelectorAll("#table-actions thead .icone-filtre-action").forEach(icone => {
    const th = icone.closest("th");
    const champ = th.getAttribute("data-filtre-champ");
    icone.classList.toggle("filtre-actif", filtreActionColonneEstActif(champ));
  });
}

function effacerFiltreActionColonne(champ) {
  if (champ === "titre") filtreActionTitre = "";
  else if (champ === "sponsor") filtreActionSponsor = "";
  else if (champ === "organisation") filtreActionOrganisationSelection.clear();
  else if (champ === "statut") filtreActionStatutSelection.clear();
  else if (champ === "RIDA") ["I", "D", "A"].forEach(v => filtreActionType.add(v));
  else if (champ === "Porteur") filtreActionPorteur = "";
  else if (champ === "Fait_le") filtreActionFaitLe = "tout";
  else if (champ === "Description") filtreActionDescription = "";
}

function construireContenuPopupFiltreActionColonne(champ) {
  if (champ === "titre" || champ === "sponsor" || champ === "Porteur" || champ === "Description") {
    const valeurs = { titre: filtreActionTitre, sponsor: filtreActionSponsor, Porteur: filtreActionPorteur, Description: filtreActionDescription };
    return "<input type='text' class='champ-filtre-action-texte' data-champ=\"" + champ + "\" value=\"" +
      escapeHtml(valeurs[champ]) + "\" placeholder='Filtrer...'>";
  }
  if (champ === "RIDA") {
    return ["I", "D", "A"].map(v =>
      "<label><input type='checkbox' class='case-filtre-action-type' value=\"" + v + "\"" +
      (filtreActionType.has(v) ? " checked" : "") + ">" + v + "</label>"
    ).join("");
  }
  if (champ === "statut") {
    return Object.keys(COULEURS_STATUT).map(s =>
      "<label title=\"" + escapeHtml(descriptionStatut(s)) + "\"><input type='checkbox' class='case-filtre-action-statut' value=\"" + escapeHtml(s) + "\"" +
      (filtreActionStatutSelection.has(s) ? " checked" : "") + ">" + escapeHtml(s) + "</label>"
    ).join("");
  }
  if (champ === "organisation") {
    const organisations = [...new Set(lignesEmergence.map(l => l.Organisation).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    if (organisations.length === 0) return "<span style='font-size:12px;color:#888;'>Aucune organisation</span>";
    return organisations.map(o =>
      "<label><input type='checkbox' class='case-filtre-action-organisation' value=\"" + escapeHtml(o) + "\"" +
      (filtreActionOrganisationSelection.has(o) ? " checked" : "") + ">" + escapeHtml(o) + "</label>"
    ).join("");
  }
  if (champ === "Fait_le") {
    return "<select class='select-filtre-action-fait-le'>" +
      "<option value='tout'" + (filtreActionFaitLe === "tout" ? " selected" : "") + ">Tout</option>" +
      "<option value='vide'" + (filtreActionFaitLe === "vide" ? " selected" : "") + ">Vide (non fait)</option>" +
      "</select>";
  }
  return "";
}

function ouvrirPopupFiltreActionColonne(th, icone) {
  const champ = th.getAttribute("data-filtre-champ");
  if (!champ) return;
  const dejaOuvertePourCetteIcone = icone.classList.contains("filtre-popup-ouverte");
  fermerPopupFiltreActionColonne();
  document.querySelectorAll("#table-actions .icone-filtre-action").forEach(i => i.classList.remove("filtre-popup-ouverte"));
  if (dejaOuvertePourCetteIcone) return; // un second clic sur la même icône referme juste la popup

  const popup = document.createElement("div");
  popup.className = "popup-filtre-action-colonne";
  popup.innerHTML = construireContenuPopupFiltreActionColonne(champ);
  document.body.appendChild(popup);
  icone.classList.add("filtre-popup-ouverte");

  const rectIcone = icone.getBoundingClientRect();
  popup.style.top = (rectIcone.bottom + 4) + "px";
  let gauche = rectIcone.left;
  const largeurMax = popup.offsetWidth || 180;
  if (gauche + largeurMax > window.innerWidth - 8) gauche = Math.max(8, window.innerWidth - 8 - largeurMax);
  popup.style.left = gauche + "px";

  popup.addEventListener("click", (e) => e.stopPropagation());
  popup.addEventListener("pointerdown", (e) => e.stopPropagation());

  const croixAction = ajouterCroixSuppressionFiltre(popup,
    () => filtreActionColonneEstActif(champ),
    () => {
      effacerFiltreActionColonne(champ);
      if (champ === "RIDA") popup.querySelectorAll(".case-filtre-action-type").forEach(cb => { cb.checked = true; });
    },
    () => { afficherTableauActions(); mettreAJourIconesFiltreActions(); });
  popup.addEventListener("input", () => { croixAction.style.display = filtreActionColonneEstActif(champ) ? "" : "none"; });
  popup.addEventListener("change", () => { croixAction.style.display = filtreActionColonneEstActif(champ) ? "" : "none"; });

  const champTexte = popup.querySelector(".champ-filtre-action-texte");
  if (champTexte) {
    champTexte.addEventListener("input", (e) => {
      const c = e.target.getAttribute("data-champ");
      if (c === "titre") filtreActionTitre = e.target.value;
      else if (c === "sponsor") filtreActionSponsor = e.target.value;
      else if (c === "Porteur") filtreActionPorteur = e.target.value;
      else if (c === "Description") filtreActionDescription = e.target.value;
      afficherTableauActions();
      mettreAJourIconesFiltreActions();
    });
    champTexte.focus();
  }
  popup.querySelectorAll(".case-filtre-action-type").forEach(cb => {
    cb.addEventListener("change", () => {
      if (cb.checked) filtreActionType.add(cb.value);
      else filtreActionType.delete(cb.value);
      afficherTableauActions();
      mettreAJourIconesFiltreActions();
    });
  });
  popup.querySelectorAll(".case-filtre-action-statut").forEach(cb => {
    cb.addEventListener("change", () => {
      if (cb.checked) filtreActionStatutSelection.add(cb.value);
      else filtreActionStatutSelection.delete(cb.value);
      afficherTableauActions();
      mettreAJourIconesFiltreActions();
    });
  });
  popup.querySelectorAll(".case-filtre-action-organisation").forEach(cb => {
    cb.addEventListener("change", () => {
      if (cb.checked) filtreActionOrganisationSelection.add(cb.value);
      else filtreActionOrganisationSelection.delete(cb.value);
      afficherTableauActions();
      mettreAJourIconesFiltreActions();
    });
  });
  const selectFaitLe = popup.querySelector(".select-filtre-action-fait-le");
  if (selectFaitLe) {
    selectFaitLe.addEventListener("change", (e) => {
      filtreActionFaitLe = e.target.value;
      afficherTableauActions();
      mettreAJourIconesFiltreActions();
    });
  }
}

document.querySelectorAll("#table-actions thead .icone-filtre-action").forEach(icone => {
  icone.addEventListener("click", (e) => {
    e.stopPropagation();
    ouvrirPopupFiltreActionColonne(icone.closest("th"), icone);
  });
});
document.addEventListener("click", (e) => {
  if (!e.target.closest(".popup-filtre-action-colonne") && !e.target.closest(".icone-filtre-action")) {
    fermerPopupFiltreActionColonne();
    document.querySelectorAll("#table-actions .icone-filtre-action").forEach(i => i.classList.remove("filtre-popup-ouverte"));
  }
});

// --- Icône "✕" : masquer directement une colonne du tableau Actions depuis son en-tête,
// sans passer par la popup de configuration (⚙) — équivalent à décocher sa case là-bas, et
// la case correspondante y est tenue à jour si elle est ouverte.
document.querySelectorAll("#table-actions thead .icone-masquer-colonne").forEach(icone => {
  icone.addEventListener("click", (e) => {
    e.stopPropagation();
    const th = icone.closest("th");
    const col = th.getAttribute("data-col-action");
    colonnesVisiblesActions.delete(col);
    sauvegarderColonnesMasqueesActionsDansStockage();
    appliquerVisibiliteColonnesActions();
    const popupGear = document.getElementById("popup-config-colonnes-actions");
    if (popupGear) {
      const caseCorrespondante = popupGear.querySelector(".case-config-colonne-actions[value=\"" + col + "\"]");
      if (caseCorrespondante) caseCorrespondante.checked = false;
    }
  });
});

{ const b = document.getElementById("compteur-masques-recherche-actions"); if (b) {
  b.style.cursor = "pointer";
  b.addEventListener("click", () => {
    filtreActionType = new Set(["I", "D", "A"]); filtreActionStatutSelection = new Set(); filtreActionOrganisationSelection = new Set();
    filtreActionFaitLe = "tout"; filtreActionSponsor = ""; filtreActionPorteur = ""; filtreActionTitre = ""; filtreActionDescription = "";
    fermerPopupFiltreActionColonne(); afficherTableauActions(); mettreAJourIconesFiltreActions();
  });
} }
document.getElementById("btn-reset-filtres-actions").addEventListener("click", () => {
  filtreActionType = new Set(["I", "D", "A"]);
  filtreActionStatutSelection = new Set(STATUTS_ACTIFS_PAR_DEFAUT);
  filtreActionOrganisationSelection = new Set();
  filtreActionFaitLe = "tout";
  filtreActionSponsor = "";
  filtreActionPorteur = "";
  filtreActionTitre = "";
  filtreActionDescription = "";
  rechercheActionsTexte = "";
  const champRechercheActions = document.getElementById("champ-recherche-actions");
  if (champRechercheActions) champRechercheActions.value = "";
  triActionColonne = "Pour_le";
  triActionSens = "desc";
  fermerPopupFiltreActionColonne();
  afficherTableauActions();
  mettreAJourIconesFiltreActions();
});

document.querySelectorAll("#table-actions thead [data-col-action]").forEach(th => {
  th.addEventListener("click", (e) => {
    if (e.target.classList.contains("poignee") || e.target.classList.contains("icone-filtre-action") ||
      e.target.classList.contains("icone-masquer-colonne") || th.dataset.enTrainDeRedimensionner === "1") return;
    const col = th.getAttribute("data-col-action");
    if (triActionColonne === col) triActionSens = triActionSens === "asc" ? "desc" : "asc";
    else { triActionColonne = col; triActionSens = "asc"; }
    afficherTableauActions();
  });
});

function mettreAJourFlechesTableauActions() {
  document.querySelectorAll("#table-actions thead [data-col-action]").forEach(th => {
    const f = th.querySelector(".fleche-rida");
    if (!f) return;
    f.textContent = th.getAttribute("data-col-action") === triActionColonne
      ? (triActionSens === "asc" ? "▲" : "▼") : "";
  });
}

// --- Redimensionnement des colonnes (générique, réutilisé pour la liste des demandes et le
// tableau Actions) ---
function initRedimensionnementColonnes(selecteurPoignees, attributCol, largeursObj, fnAppliquer) {
  document.querySelectorAll(selecteurPoignees).forEach(poignee => {
    poignee.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      poignee.setPointerCapture(e.pointerId);

      const th = poignee.closest("th");
      const colName = th.getAttribute(attributCol);
      const rectTh = th.getBoundingClientRect();

      th.dataset.enTrainDeRedimensionner = "1";

      const etaitDeplacable = th.getAttribute("draggable") === "true"; // un glisser-déposer natif supprimerait « pointerup »

      if (etaitDeplacable) th.setAttribute("draggable", "false");

      let termine = false;
      poignee.classList.add("active-resize");
      document.body.style.userSelect = "none";
      document.body.style.cursor = "col-resize";

      function onPointerMove(ev) {
        if (ev.buttons === 0) { onPointerUp(ev); return; } // bouton relâché sans évènement de fin
        const nouvelleLargeur = Math.max(50, Math.round(ev.clientX - rectTh.left));
        largeursObj[colName] = nouvelleLargeur;
        fnAppliquer();
      }

      function onPointerUp(ev) {
        if (termine) return; termine = true;
        try { poignee.releasePointerCapture(ev.pointerId); } catch (err) { /* ignoré */ }
        poignee.removeEventListener("pointermove", onPointerMove);
        ["pointerup", "pointercancel", "lostpointercapture"].forEach(n => poignee.removeEventListener(n, onPointerUp));
        document.removeEventListener("pointerup", onPointerUp);
        if (etaitDeplacable) th.setAttribute("draggable", "true");
        poignee.classList.remove("active-resize");
        document.body.style.userSelect = "";
        document.body.style.cursor = "";
        setTimeout(() => { th.dataset.enTrainDeRedimensionner = "0"; }, 50);
      }

      poignee.addEventListener("pointermove", onPointerMove);
      ["pointerup", "pointercancel", "lostpointercapture"].forEach(n => poignee.addEventListener(n, onPointerUp));
      document.addEventListener("pointerup", onPointerUp);
    });
  });
}
initRedimensionnementColonnes("#table-actions thead .poignee", "data-col-action", largeursColonnesActions, appliquerLargeursColonnesActions);

// --- Onglet Rida : recherche globale et regroupement par demande (v86) ---
// La recherche porte sur tous les champs de la ligne RIDA (type, porteur, dates, description) ET de
// la demande liée (titre, objet, sponsor, parties prenantes, ...). Plusieurs mots = ET.
let rechercheActionsTexte = "";
let grouperActionsParDemande = false;
try { grouperActionsParDemande = window.localStorage.getItem("emergence_actions_grouper") === "1"; } catch (e) { /* stockage indisponible */ }
const groupesActionsReplies = new Set(); // ids de demandes dont le groupe est replié (session)
let cacheTexteDemandesActions = { lignes: null, acteurs: null, map: new Map() };

function rechercheActionsEstActive() {
  return (rechercheActionsTexte.trim().length >= RECHERCHE_GLOBALE_MIN_CAR || texteContientFlagRida(rechercheActionsTexte));
}

function texteRechercheDemandeSeule(demandeId) {
  const c = cacheTexteDemandesActions;
  if (c.lignes !== lignesEmergence || c.acteurs !== acteursParId) {
    cacheTexteDemandesActions = { lignes: lignesEmergence, acteurs: acteursParId, map: new Map() };
  }
  const map = cacheTexteDemandesActions.map;
  if (!map.has(demandeId)) {
    const l = lignesEmergence.find(x => x.id === demandeId);
    map.set(demandeId, l ? texteRechercheLigne(l, []) : "");
  }
  return map.get(demandeId);
}

function texteRechercheActionRida(r) {
  const morceaux = [LIBELLES_TYPE_RIDA[r.RIDA] || ""];
  for (const cle in r) {
    if (cleIgnoreeRecherche(cle) || cle === "ID2") continue;
    const t = valeurVersTexteRecherche(cle, r[cle]);
    if (t) morceaux.push(t);
  }
  return normaliserTexteRecherche(morceaux.join(" | ")) + " | " + texteRechercheDemandeSeule(idDepuisRef(r.ID2));
}

function mettreAJourCompteursRechercheActions(totalTrouvees, nbAffichees) {
  const compteur = document.getElementById("compteur-recherche-actions");
  const badge = document.getElementById("compteur-masques-recherche-actions");
  const btnEffacer = document.getElementById("btn-effacer-recherche-actions");
  if (!compteur) return;
  const saisie = rechercheActionsTexte.trim();
  if (btnEffacer) btnEffacer.style.display = saisie ? "" : "none";
  if (badge) { badge.style.display = "none"; badge.textContent = ""; }
  if (!saisie) { compteur.textContent = ""; return; }
  if (!rechercheActionsEstActive()) { compteur.textContent = RECHERCHE_GLOBALE_MIN_CAR + " caractères minimum"; return; }
  compteur.textContent = nbAffichees + " résultat" + (nbAffichees > 1 ? "s" : "");
  const masquees = totalTrouvees - nbAffichees;
  if (badge && masquees > 0) {
    badge.textContent = "+" + masquees + " masqué" + (masquees > 1 ? "s" : "") + " par les filtres";
    badge.title = masquees + " ligne" + (masquees > 1 ? "s" : "") + " de la recherche " + (masquees > 1 ? "sont écartées" : "est écartée") + " par les autres filtres actifs (type, statut, etc.) : clique pour les lever.";
    badge.style.display = "";
  }
}

function afficherTableauActions() {
  const corps = document.getElementById("corps-tableau-actions");
  let lignes = ridaToutes.map(r => {
    const demande = nomDemandeParId2(r.ID2);
    return Object.assign({}, r, {
      __titre: demande.titre,
      __objet: demande.objet,
      __demandeId: demande.id,
      __sponsor: demande.sponsor,
      __sponsorId: demande.sponsorId,
      __organisation: demande.organisation,
      __statut: demande.statut,
      // Ligne jamais horodatée : on affiche (et trie sur) la date par défaut du 30/09/2026.
      [COLONNE_DATE_MODIF_RIDA]: r[COLONNE_DATE_MODIF_RIDA] || DATE_MODIF_RIDA_PAR_DEFAUT,
      __dateModifParDefaut: !r[COLONNE_DATE_MODIF_RIDA]
    });
  });

  let totalTrouveesRecherche = lignes.length;
  if (rechercheActionsEstActive()) {
    const mots = normaliserTexteRecherche(rechercheActionsTexte).split(/\s+/).filter(Boolean);
    lignes = lignes.filter(r => {
      const texte = texteRechercheActionRida(r);
      return mots.every(m => texte.indexOf(m) !== -1);
    });
    totalTrouveesRecherche = lignes.length;
  }
  if (filtreActionType.size > 0 && filtreActionType.size < 3) {
    lignes = lignes.filter(r => filtreActionType.has(r.RIDA));
  }
  if (filtreActionStatutSelection.size > 0) {
    lignes = lignes.filter(r => filtreActionStatutSelection.has(r.__statut));
  }
  if (filtreActionFaitLe === "vide") {
    lignes = lignes.filter(r => !r.Fait_le);
  }
  if (filtreActionSponsor) {
    const q = normaliserTexteRecherche(filtreActionSponsor);
    lignes = lignes.filter(r => normaliserTexteRecherche(r.__sponsor || "").indexOf(q) !== -1);
  }
  if (filtreActionPorteur) {
    const q = normaliserTexteRecherche(filtreActionPorteur);
    lignes = lignes.filter(r => normaliserTexteRecherche(r.Porteur || "").indexOf(q) !== -1);
  }
  if (filtreActionTitre) {
    const q = normaliserTexteRecherche(filtreActionTitre);
    lignes = lignes.filter(r => normaliserTexteRecherche(r.__titre).indexOf(q) !== -1);
  }
  if (filtreActionDescription) {
    const q = normaliserTexteRecherche(filtreActionDescription);
    lignes = lignes.filter(r => normaliserTexteRecherche(r.Description || "").indexOf(q) !== -1);
  }
  if (filtreActionOrganisationSelection.size > 0) {
    lignes = lignes.filter(r => filtreActionOrganisationSelection.has(r.__organisation));
  }

  lignes.sort((a, b) => {
    let vA, vB;
    if (triActionColonne === "titre") { vA = a.__titre; vB = b.__titre; }
    else if (triActionColonne === "objet") { vA = a.__objet; vB = b.__objet; }
    else if (triActionColonne === "sponsor") { vA = a.__sponsor; vB = b.__sponsor; }
    else if (triActionColonne === "organisation") { vA = a.__organisation; vB = b.__organisation; }
    else if (triActionColonne === "statut") { vA = rangStatut(a.__statut); vB = rangStatut(b.__statut); }
    else { vA = a[triActionColonne]; vB = b[triActionColonne]; }
    if (vA == null) vA = "";
    if (vB == null) vB = "";
    if (typeof vA === "number" && typeof vB === "number") {
      return triActionSens === "asc" ? vA - vB : vB - vA;
    }
    vA = String(vA).toLowerCase(); vB = String(vB).toLowerCase();
    if (vA < vB) return triActionSens === "asc" ? -1 : 1;
    if (vA > vB) return triActionSens === "asc" ? 1 : -1;
    return 0;
  });

  lignesActionsAffichees = lignes; // mémorisé pour l'export CSV (reflète filtres + tri actuels)
  mettreAJourCompteursRechercheActions(totalTrouveesRecherche, lignes.length);

  if (lignes.length === 0) {
    corps.innerHTML = "<tr><td colspan='11' class='chargement'>Aucune action trouvée.</td></tr>";
  } else {
    const htmlLigne = (r, groupe) => {
      const classeUrgence = classeUrgenceAction(r);
      const estInformation = r.RIDA === "I";
      return "<tr data-demande-id='" + (r.__demandeId || "") + "'" + (classeUrgence ? " class='" + classeUrgence + "'" : "") + ">" +
        // En mode groupé, les informations de la demande sont dans l'en-tête du groupe : on ne les répète pas.
        (groupe ? "<td></td><td></td><td></td><td></td><td></td>" :
        "<td title=\"" + escapeHtml(r.__titre) + "\">" + escapeHtml(r.__titre) + "</td>" +
        "<td title=\"" + escapeHtml(r.__objet) + "\">" + (r.__objet ? escapeHtml(r.__objet) : "—") + "</td>" +
        "<td class='editable-action-cell sponsor-action-editable' data-demande-id=\"" + (r.__demandeId || "") + "\" title=\"" + escapeHtml(r.__sponsor) + " (cliquer pour modifier)\">" + (r.__sponsor ? escapeHtml(r.__sponsor) : "—") + "</td>" +
        "<td title=\"" + escapeHtml(r.__organisation) + "\">" + (r.__organisation ? escapeHtml(r.__organisation) : "—") + "</td>" +
        "<td>" + (r.__statut ? badgeStatut(r.__statut) : "—") + "</td>") +
        "<td>" + escapeHtml(r.RIDA || "—") + "</td>" +
        "<td class='editable-action-cell porteur-action-editable' data-rida-id=\"" + r.id + "\" title=\"" + escapeHtml(r.Porteur || "") + " (cliquer pour modifier)\">" + (r.Porteur ? escapeHtml(r.Porteur) : "—") + "</td>" +
        "<td class='editable-action-cell date-action-editable' data-rida-id=\"" + r.id + "\" data-champ=\"Pour_le\" title=\"Cliquer pour modifier\">" + formaterDate(r.Pour_le) + "</td>" +
        "<td class='editable-action-cell date-action-editable" + (estInformation ? " date-action-non-editable" : "") + "' data-rida-id=\"" + r.id + "\" data-champ=\"Fait_le\" title=\"" +
          (estInformation ? "Fait le suit automatiquement Pour le pour une ligne de type Information" : "Cliquer pour modifier") + "\">" + formaterDate(r.Fait_le) + "</td>" +
        "<td title=\"Date de dernière modification de la ligne (automatique)\">" + formaterDateModifRida(r) + "</td>" +
        "<td class='editable-action-cell desc-action-editable' data-rida-id=\"" + r.id + "\" title=\"" + escapeHtml(r.Description || "") + " (cliquer pour modifier)\">" + escapeHtml(r.Description || "") + "</td>" +
        "</tr>";
    };
    if (grouperActionsParDemande) {
      // Un en-tête par demande (dans l'ordre d'apparition du tri courant), lignes dessous.
      const ordre = [];
      const parDemande = new Map();
      lignes.forEach(r => {
        const k = r.__demandeId || 0;
        if (!parDemande.has(k)) { parDemande.set(k, []); ordre.push(k); }
        parDemande.get(k).push(r);
      });
      const nbCol = Math.max(1, colonnesVisiblesActions.size);
      corps.innerHTML = ordre.map(k => {
        const rows = parDemande.get(k);
        const replie = groupesActionsReplies.has(k);
        const premiere = rows[0];
        // Informations de la demande (colonnes visibles) affichées une seule fois, sous l'en-tête.
        const infos = [];
        if (colonnesVisiblesActions.has("objet") && premiere.__objet) infos.push("<span class='rida-groupe-objet'>" + escapeHtml(premiere.__objet) + "</span>");
        if (colonnesVisiblesActions.has("sponsor") && premiere.__sponsor) infos.push("<span><i>Demandeur</i> " + escapeHtml(premiere.__sponsor) + "</span>");
        if (colonnesVisiblesActions.has("organisation") && premiere.__organisation) infos.push("<span><i>Organisation</i> " + escapeHtml(premiere.__organisation) + "</span>");
        const ligneInfos = (!replie && infos.length)
          ? "<tr class='rida-groupe-info' data-groupe-id='" + k + "'><td colspan='" + nbCol + "'>" + infos.join("") + "</td></tr>" : "";
        return "<tr class='rida-groupe' data-groupe-id='" + k + "'><td colspan='" + nbCol + "'>" +
          "<span class='rida-groupe-fleche'>" + (replie ? "▸" : "▾") + "</span> " +
          "<b>" + escapeHtml(premiere.__titre) + "</b> " +
          (premiere.__statut && colonnesVisiblesActions.has("statut") ? badgeStatut(premiere.__statut) + " " : "") +
          "<span class='rida-groupe-nb'>" + rows.length + " ligne" + (rows.length > 1 ? "s" : "") + "</span>" +
          (k ? " <a class='rida-groupe-ouvrir' data-demande-id='" + k + "' title='Ouvrir la fiche de la demande'>↗ ouvrir</a>" : "") +
          "</td></tr>" + ligneInfos + (replie ? "" : rows.map(r => htmlLigne(r, true)).join(""));
      }).join("");
      corps.querySelectorAll("tr.rida-groupe").forEach(tr => {
        tr.addEventListener("click", (e) => {
          const lien = e.target.closest(".rida-groupe-ouvrir");
          if (lien) {
            basculerVue("demandes");
            selectionnerLigne(parseInt(lien.getAttribute("data-demande-id"), 10));
            return;
          }
          const k = parseInt(tr.getAttribute("data-groupe-id"), 10);
          if (groupesActionsReplies.has(k)) groupesActionsReplies.delete(k); else groupesActionsReplies.add(k);
          afficherTableauActions();
        });
      });
    } else {
      corps.innerHTML = lignes.map(r => htmlLigne(r, false)).join("");
    }

    corps.querySelectorAll("tr[data-demande-id]").forEach(tr => {
      tr.addEventListener("click", (e) => {
        if (e.target.closest(".editable-action-cell")) return; // géré séparément (édition)
        const id = parseInt(tr.getAttribute("data-demande-id"), 10);
        if (!id) return;
        basculerVue("demandes");
        selectionnerLigne(id);
      });
    });

    // --- Édition en place de la Description (zone de texte multi-lignes) ---
    corps.querySelectorAll(".desc-action-editable").forEach(td => {
      td.addEventListener("click", (e) => {
        e.stopPropagation();
        if (td.querySelector("textarea, input")) return; // déjà en cours d'édition
        const ridaId = parseInt(td.getAttribute("data-rida-id"), 10);
        const valeurActuelle = td.textContent === "—" ? "" : td.textContent;
        td.textContent = "";
        // Le td masque normalement son contenu en une ligne tronquée (overflow: hidden ;
        // white-space: nowrap) : on l'assouplit le temps de l'édition pour que la zone de
        // texte (multi-lignes) ne soit pas rognée.
        td.style.overflow = "visible";
        td.style.whiteSpace = "normal";
        const textarea = document.createElement("textarea");
        textarea.className = "desc-action-textarea";
        textarea.value = valeurActuelle;
        const wrapDesc = document.createElement("div");
        wrapDesc.className = "rida-desc-wrap";
        wrapDesc.innerHTML = barreFlagsRidaHtml();
        wrapDesc.appendChild(textarea);
        td.appendChild(wrapDesc);
        majBarreFlags(textarea);
        textarea.focus();
        textarea.setSelectionRange(textarea.value.length, textarea.value.length);

        textarea.addEventListener("click", (ev) => ev.stopPropagation());
        textarea.addEventListener("keydown", (ev) => {
          if (ev.key === "Escape") {
            ev.stopPropagation();
            afficherTableauActions(); // annule : redessine sans enregistrer
          }
        });
        textarea.addEventListener("focusout", () => {
          sauvegarderChampRidaListe(ridaId, "Description", textarea.value);
        });
      });
    });

    // --- Édition en place du Porteur (texte libre, avec suggestions des acteurs connus) ---
    corps.querySelectorAll(".porteur-action-editable").forEach(td => {
      td.addEventListener("click", (e) => {
        e.stopPropagation();
        if (td.querySelector("input")) return;
        const ridaId = parseInt(td.getAttribute("data-rida-id"), 10);
        const valeurActuelle = td.textContent === "—" ? "" : td.textContent;
        td.textContent = "";
        const input = document.createElement("input");
        input.type = "text";
        input.className = "action-edit-input";
        input.value = valeurActuelle;
        input.setAttribute("list", "datalist-actions-acteurs");
        td.appendChild(input);
        input.focus();

        input.addEventListener("click", (ev) => ev.stopPropagation());
        input.addEventListener("keydown", (ev) => {
          if (ev.key === "Escape") { ev.stopPropagation(); afficherTableauActions(); }
          if (ev.key === "Enter") { ev.preventDefault(); input.blur(); }
        });
        input.addEventListener("focusout", () => {
          sauvegarderChampRidaListe(ridaId, "Porteur", input.value.trim());
        });
      });
    });

    // --- Édition en place du Sponsor (référence vers un acteur existant, par nom exact) ---
    corps.querySelectorAll(".sponsor-action-editable").forEach(td => {
      td.addEventListener("click", (e) => {
        e.stopPropagation();
        if (td.querySelector("input")) return;
        const demandeId = parseInt(td.getAttribute("data-demande-id"), 10);
        const valeurActuelle = td.textContent === "—" ? "" : td.textContent;
        td.textContent = "";
        const input = document.createElement("input");
        input.type = "text";
        input.className = "action-edit-input";
        input.value = valeurActuelle;
        input.setAttribute("list", "datalist-actions-acteurs");
        td.appendChild(input);
        input.focus();

        input.addEventListener("click", (ev) => ev.stopPropagation());
        input.addEventListener("keydown", (ev) => {
          if (ev.key === "Escape") { ev.stopPropagation(); afficherTableauActions(); }
          if (ev.key === "Enter") { ev.preventDefault(); input.blur(); }
        });
        input.addEventListener("focusout", () => {
          const texte = input.value.trim();
          if (!texte) { sauvegarderSponsorActionListe(demandeId, null); return; }
          const candidat = acteursTriesParNom.find(a => normaliserTexteRecherche(nomActeurParId(a.id)) === normaliserTexteRecherche(texte));
          if (candidat) {
            sauvegarderSponsorActionListe(demandeId, candidat.id);
          } else {
            afficherTableauActions(); // aucune correspondance : on abandonne la saisie, sans enregistrer
          }
        });
      });
    });

    // --- Édition en place de Pour le / Fait le (sélecteur de date) ---
    corps.querySelectorAll(".date-action-editable:not(.date-action-non-editable)").forEach(td => {
      td.addEventListener("click", (e) => {
        e.stopPropagation();
        if (td.querySelector("input")) return;
        const ridaId = parseInt(td.getAttribute("data-rida-id"), 10);
        const champ = td.getAttribute("data-champ");
        const ligneRida = ridaToutes.find(r => r.id === ridaId);
        const input = document.createElement("input");
        input.type = "date";
        input.className = "action-edit-input";
        input.value = dateEpochVersInput(ligneRida ? ligneRida[champ] : null);
        td.textContent = "";
        td.appendChild(input);
        input.focus();

        input.addEventListener("click", (ev) => ev.stopPropagation());
        input.addEventListener("keydown", (ev) => {
          if (ev.key === "Escape") { ev.stopPropagation(); afficherTableauActions(); }
        });
        input.addEventListener("change", () => {
          sauvegarderChampRidaListe(ridaId, champ, inputVersDateEpoch(input.value));
        });
        input.addEventListener("focusout", () => {
          // Sortie sans changement de date (pas d'évènement "change") : on redessine simplement
          // pour revenir à l'affichage normal, sans appel réseau superflu.
          if (document.body.contains(input)) afficherTableauActions();
        });
      });
    });
  }

  mettreAJourFlechesTableauActions();
  mettreAJourIconesFiltreActions();
  appliquerLargeursColonnesActions();
  appliquerVisibiliteColonnesActions();
}

// Sauvegarde un champ d'une ligne RIDA modifié depuis la liste Actions (édition en place :
// Description, Porteur, Pour le, Fait le). Mise à jour optimiste de ridaToutes pour un
// réaffichage immédiat, sans attendre un rechargement complet depuis Grist.
async function sauvegarderChampRidaListe(ridaId, champ, valeur) {
  const ligneRida = ridaToutes.find(r => r.id === ridaId);
  if (estLigneChangementEtat(ligneRida)) { afficherTableauActions(); return; } // ligne automatique : non modifiable
  const champs = {};
  champs[champ] = valeur;
  // RIDA de type "I" (Information) : Fait le suit toujours Pour le (même règle qu'en fiche).
  if (champ === "Pour_le" && ligneRida && ligneRida.RIDA === "I") {
    champs.Fait_le = valeur;
  }
  if (ligneRida && Object.keys(champs).every(k => ligneRida[k] === champs[k])) {
    afficherTableauActions(); // rien n'a changé : on sort simplement du mode édition
    return;
  }
  try {
    await appliquerActions([
      ["UpdateRecord", TABLE_RIDA, ridaId, champs]
    ]);
    if (ligneRida) Object.assign(ligneRida, champs);
  } catch (err) {
    console.error("Erreur sauvegarde (liste Actions) :", err);
  }
  afficherTableauActions();
}

// Sauvegarde le Sponsor (référence vers Emergence_Acteurs) de la demande liée à une ligne
// d'action, modifié depuis la liste Actions.
async function sauvegarderSponsorActionListe(demandeId, nouvelId) {
  const ligneDemande = lignesEmergence.find(l => l.id === demandeId);
  const valeurActuelle = ligneDemande ? (ligneDemande.Sponsor || null) : null;
  if (valeurActuelle === nouvelId) {
    afficherTableauActions();
    return;
  }
  try {
    await appliquerActions([
      ["UpdateRecord", TABLE_PRINCIPALE, demandeId, { Sponsor: nouvelId }]
    ]);
    if (ligneDemande) ligneDemande.Sponsor = nouvelId;
  } catch (err) {
    console.error("Erreur sauvegarde Sponsor (liste Actions) :", err);
  }
  afficherTableauActions();
}

// --- Bascule entre la vue "Demandes" et la vue "Actions" ---
// Datalist partagée par l'édition en place du Sponsor et du Porteur dans la liste Actions
// (suggestions des acteurs connus, sans forcer une correspondance exacte pour le Porteur).
function remplirDatalistActeursActions() {
  const datalist = document.getElementById("datalist-actions-acteurs");
  if (!datalist) return;
  const noms = [...new Set(acteursTriesParNom.map(a => nomActeurParId(a.id)).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b));
  datalist.innerHTML = noms.map(nom => "<option value=\"" + escapeHtml(nom) + "\"></option>").join("");
}

// --- Export CSV de la liste Actions : exactement ce qui est affiché (filtres + tri +
// colonnes visibles actuels), pas la table RIDA complète. ---
function construireCsvActions() {
  const colonnes = ORDRE_COLONNES_ACTIONS.filter(c => colonnesVisiblesActions.has(c));
  const echapperCsv = (valeur) => {
    const s = valeur == null ? "" : String(valeur);
    if (/[;"\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  };
  const valeurColonne = (r, c) => {
    if (c === "titre") return r.__titre;
    if (c === "objet") return r.__objet;
    if (c === "sponsor") return r.__sponsor;
    if (c === "organisation") return r.__organisation;
    if (c === "statut") return r.__statut;
    if (c === "RIDA") return r.RIDA || "";
    if (c === "Porteur") return r.Porteur || "";
    if (c === "Pour_le") return formaterDate(r.Pour_le);
    if (c === "Fait_le") return formaterDate(r.Fait_le);
    if (c === "Date_de_modification") return formaterDateModifRida(r);
    if (c === "Description") return r.Description || "";
    return "";
  };
  const entetes = colonnes.map(c => echapperCsv(LIBELLES_COLONNES_ACTIONS[c] || c)).join(";");
  const lignesCsv = lignesActionsAffichees.map(r => colonnes.map(c => echapperCsv(valeurColonne(r, c))).join(";"));
  return [entetes].concat(lignesCsv).join("\r\n");
}

function exporterCsvActions() {
  const csv = construireCsvActions();
  try {
    const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const horodatage = new Date().toISOString().slice(0, 10);
    a.download = "actions_emergence_" + horodatage + ".csv";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (e) {
    console.error("Erreur export CSV :", e);
  }
}

// Champ de recherche globale + option « Grouper par demande » de l'onglet Rida.
(function initRechercheEtGroupeActions() {
  const champ = document.getElementById("champ-recherche-actions");
  const btn = document.getElementById("btn-effacer-recherche-actions");
  if (champ) {
    let minuteur = null;
    const appliquer = () => {
      rechercheActionsTexte = champ.value;
      afficherTableauActions();
    };
    champ.addEventListener("input", () => { clearTimeout(minuteur); minuteur = setTimeout(appliquer, 150); });
    champ.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && champ.value) { champ.value = ""; clearTimeout(minuteur); appliquer(); e.stopPropagation(); }
    });
    if (btn) btn.addEventListener("click", () => { champ.value = ""; clearTimeout(minuteur); appliquer(); champ.focus(); });
  }
  const chk = document.getElementById("chk-grouper-actions");
  const btnReplier = document.getElementById("btn-replier-groupes-actions");
  const majBoutonReplier = () => { if (btnReplier) btnReplier.style.display = grouperActionsParDemande ? "" : "none"; };
  if (chk) {
    chk.checked = grouperActionsParDemande;
    chk.addEventListener("change", () => {
      grouperActionsParDemande = chk.checked;
      try { window.localStorage.setItem("emergence_actions_grouper", grouperActionsParDemande ? "1" : "0"); } catch (e) { /* ignoré */ }
      majBoutonReplier();
      afficherTableauActions();
    });
  }
  if (btnReplier) {
    btnReplier.addEventListener("click", () => {
      const ids = [...new Set(lignesActionsAffichees.map(r => r.__demandeId || 0))];
      const toutReplie = ids.length > 0 && ids.every(k => groupesActionsReplies.has(k));
      if (toutReplie) groupesActionsReplies.clear(); else ids.forEach(k => groupesActionsReplies.add(k));
      btnReplier.textContent = toutReplie ? "⇕ Tout replier" : "⇕ Tout déplier";
      afficherTableauActions();
    });
  }
  majBoutonReplier();
})();

const btnExportCsvActions = document.getElementById("btn-export-csv-actions");
if (btnExportCsvActions) {
  btnExportCsvActions.addEventListener("click", exporterCsvActions);
}

let vueActuelle = "demandes";

function basculerVue(mode) {
  vueActuelle = mode;
  const vues = {
    demandes: document.getElementById("vue-demandes"),
    actions: document.getElementById("vue-actions"),
    contacts: document.getElementById("vue-contacts"),
    planning: document.getElementById("vue-planning"),
    reporting: document.getElementById("vue-reporting"),
    ia: document.getElementById("vue-ia"),
    messages: document.getElementById("vue-messages")
  };
  const tags = {
    demandes: document.getElementById("tag-demandes"),
    actions: document.getElementById("tag-actions"),
    contacts: document.getElementById("tag-contacts"),
    planning: document.getElementById("tag-planning"),
    reporting: document.getElementById("tag-reporting"),
    ia: document.getElementById("tag-ia"),
    messages: document.getElementById("tag-messages")
  };

  Object.keys(vues).forEach(cle => {
    if (!vues[cle]) return;
    vues[cle].style.display = cle === mode ? (cle === "demandes" ? "" : "block") : "none";
    if (tags[cle]) tags[cle].classList.toggle("active", cle === mode);
  });

  if (mode === "actions") {
    construirePopupConfigColonnesActions();
    remplirDatalistActeursActions();
    afficherTableauActions();
  } else if (mode === "contacts") {
    chargerPageContacts();
  } else if (mode === "planning") {
    afficherPlanning();
  } else if (mode === "reporting") {
    afficherSousOngletReporting();
  } else if (mode === "ia") {
    afficherIa();
  } else if (mode === "messages") {
    ouvrirOngletMessages();
  }
}

document.getElementById("tag-demandes").addEventListener("click", () => basculerVue("demandes"));
document.getElementById("tag-actions").addEventListener("click", () => basculerVue("actions"));
document.getElementById("tag-contacts").addEventListener("click", () => basculerVue("contacts"));
document.getElementById("tag-reporting").addEventListener("click", () => basculerVue("reporting"));
document.getElementById("tag-planning").addEventListener("click", () => basculerVue("planning"));
document.getElementById("tag-ia").addEventListener("click", () => basculerVue("ia"));
document.getElementById("tag-messages").addEventListener("click", () => basculerVue("messages"));

// --- Reporting : 3 sous-onglets (v0.166) ---
// « Cette semaine » = reporting hebdomadaire ; « Aujourd'hui » = situation à date (statuts, porteurs, kanbans) ;
// « Évolution » = évolution dans le temps (actions par semaine, délais de traitement). L'ancien onglet Activité est absorbé.
let sousOngletReporting = "aujourdhui";
// --- Actualisation du reporting BRM (v1.15) : relit RIDA + demandes puis réaffiche l'onglet BRM actif (tableau ou compil).
function brmEstVisible() { const pb = document.getElementById("reporting-pane-brm"); return !!pb && pb.offsetParent !== null; }
function brmRedessiner() { const pb = document.getElementById("reporting-pane-brm"); if (!pb) return; if (pb.getAttribute("data-brm-vue") === "compil") afficherCompil(); else afficherBrm(); }
let brmRechargeEnCours = false;
async function brmRecharger(avecMessage) {
  if (brmRechargeEnCours) return; brmRechargeEnCours = true;
  const btns = document.querySelectorAll(".btn-brm-actualiser"); btns.forEach(b => { b.disabled = true; });
  try {
    ridaToutes = tableVersLignes(await grist.docApi.fetchTable(TABLE_RIDA));
    await chargerTablePrincipale();
    if (typeof compilChargerHistorique === "function") await compilChargerHistorique();
    brmRedessiner();
  } catch (e) { console.error("Actualisation BRM :", e); }
  btns.forEach(b => { b.disabled = false; }); brmRechargeEnCours = false;
}
function brmApresEcriture() { if (brmEstVisible()) setTimeout(() => brmRecharger(), 300); }

function afficherSousOngletReporting(choix) {
  if (choix) sousOngletReporting = choix;
  const panneaux = { semaine: "reporting-pane-semaine", aujourdhui: "reporting-pane-aujourdhui", evolution: "reporting-pane-evolution", cartographie: "reporting-pane-cartographie", brm: "reporting-pane-brm" }; // (« reporting-aujourdhui » est déjà le bouton Semaine en cours)
  Object.keys(panneaux).forEach(k => { const el = document.getElementById(panneaux[k]); if (el) el.style.display = k === sousOngletReporting ? "" : "none"; });
  document.querySelectorAll("#sous-onglets-reporting .sous-onglet-reporting").forEach(b => b.classList.toggle("actif", b.getAttribute("data-sous-onglet") === sousOngletReporting));
  if (sousOngletReporting === "semaine") afficherReporting();
  else if (sousOngletReporting === "brm") { initialiserBrm(); brmRecharger(); const pb = document.getElementById("reporting-pane-brm"); if (pb && pb.getAttribute("data-brm-vue") === "compil") brmBasculerVue("compil"); else afficherBrm(); }
  else if (sousOngletReporting === "cartographie") { initialiserCartographie(); rendreStatutsCartographie(); afficherCartographie(); }
  else afficherActivite();
}
document.querySelectorAll("#sous-onglets-reporting .sous-onglet-reporting").forEach(b => b.addEventListener("click", () => afficherSousOngletReporting(b.getAttribute("data-sous-onglet"))));
document.querySelectorAll(".btn-brm-actualiser").forEach(b => b.addEventListener("click", () => brmRecharger()));

// --- Reporting › BRM (v0.260) ---
// Une ligne par demande ayant une Ref BRM (titre, porteur, demandeur) ; dessous, en petit : les éléments RIDA à venir (ou actions ouvertes en retard)
// et ceux de la semaine dernière (à défaut, le dernier élément RIDA). Section à part : les sujets dont la Ref BRM vaut 0 (à faire ajouter à la liste BRM).
let brmTexte = "", brmArchivees = false;
function brmAujourdhui() { const d = new Date(); return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 1000); }
function brmDateRida(r) { return (typeof r.Fait_le === "number" && r.Fait_le) ? r.Fait_le : (Number(r.Pour_le) || 0); }
function brmElementsRida(id, ajd) {
  const ceux = ridaToutes.filter(r => idDepuisRef(r.ID2) === id && !/^Changement d'état/i.test(String(r.Description || "")));
  const dernierLundi = lundiDeSemaineEpoch(ajd) - 7 * 86400, lundi = lundiDeSemaineEpoch(ajd);
  const ouvert = r => !(typeof r.Fait_le === "number" && r.Fait_le);
  const aVenir = ceux.filter(r => ouvert(r) && ((Number(r.Pour_le) || 0) >= ajd || r.RIDA === "A")).sort((a, b) => (Number(a.Pour_le) || 0) - (Number(b.Pour_le) || 0));
  const dejaVus = new Set(aVenir.map(r => r.id));
  const semaine = ceux.filter(r => !dejaVus.has(r.id) && brmDateRida(r) >= dernierLundi && brmDateRida(r) < lundi).sort((a, b) => brmDateRida(a) - brmDateRida(b));
  let dernier = null;
  if (!semaine.length) { const passes = ceux.filter(r => !dejaVus.has(r.id) && brmDateRida(r)).sort((a, b) => brmDateRida(b) - brmDateRida(a)); dernier = passes[0] || null; }
  return { aVenir, semaine, dernier, ajd };
}
function brmLigneRidaTexte(r, ajd) {
  const retard = r.RIDA === "A" && !(typeof r.Fait_le === "number" && r.Fait_le) && (Number(r.Pour_le) || 0) && (Number(r.Pour_le) || 0) < ajd;
  const date = formaterDate(brmDateRida(r)) || "sans date";
  return { type: r.RIDA || "I", date: date, porteur: personnesTexte(r.Porteur), description: String(r.Description || "").trim(), retard: !!retard, fait: !!(typeof r.Fait_le === "number" && r.Fait_le) };
}
function brmLigneRidaHtml(r, ajd) {
  const t = brmLigneRidaTexte(r, ajd), coul = t.type === "A" ? "#c2570c" : t.type === "D" ? "#6b21a8" : "#1e40af";
  return "<div class='brm-rida" + (t.retard ? " brm-rida-retard" : "") + (t.fait ? " brm-rida-fait" : "") + "'><span class='brm-rida-type' style='background:" + coul + "'>" + escapeHtml(t.type) + "</span> <b>" + escapeHtml(t.date) + "</b>" +
    (t.retard ? " <span class='brm-retard'>⏰ en retard</span>" : "") + (t.porteur ? " · " + escapeHtml(t.porteur) : "") + " — " + escapeHtml(t.description) + "</div>";
}
function brmLignesFiltrees() {
  const mots = normaliserTexteRecherche(brmTexte).split(/\s+/).filter(Boolean), textes = mots.length ? indexRechercheGlobaleAJour() : null;
  return lignesEmergence.filter(l => (brmArchivees || !estArchivee(l)) && (!textes || ligneCorrespondALaRechercheGlobale(l, textes, mots)));
}
const BRM_COLONNES_DATE = ["Date_de_soumission", "Date_Proposition", "Date_Go_NoGo_SDID", "Date_1er_atelier", "Date_MVP_previsionnelle", "Date_MVP_realisee"];
const BRM_COLONNES = [["Ref_BRM", "Ref BRM"], ["Statut", "Statut"], ["Titre", "Titre"], ["Objet_de_la_demande", "Objet de la demande"], ["Date_de_soumission", "Date d'entrée"], ["Date_Proposition", "Proposition"], ["Date_Go_NoGo_SDID", "GO/NOGO"], ["Date_1er_atelier", "1er atelier"], ["Date_MVP_previsionnelle", "MVP prévisionnel"], ["Date_MVP_realisee", "MVP réalisé"], ["Organisation", "Organisation"], ["Sponsor", "Demandeur"], ["Porteurs", "Porteur"], ["Offres_Services", "Offres & Services"], ["RIDA", "RIDA"]];
// Colonnes du tableau BRM : masquage, redimensionnement, permutation (mémorisés dans ce navigateur, localStorage si disponible).
const BRM_LARGEURS_DEFAUT = { Ref_BRM: 100, Statut: 135, Titre: 230, Objet_de_la_demande: 280, Date_de_soumission: 100, Date_Proposition: 100, Date_Go_NoGo_SDID: 100, Date_1er_atelier: 100, Date_MVP_previsionnelle: 110, Date_MVP_realisee: 100, Organisation: 140, Sponsor: 130, Porteurs: 150, Offres_Services: 160, RIDA: 560 };
const CLE_STOCKAGE_BRM = "emergence_brm_colonnes_v4"; // v4 : colonne Objet après Titre ; v3 : Ref BRM en premier, dates Go/noGo, atelier, MVP juste après la date d'entrée
let brmTri = { col: "Ref_BRM", dir: 1 }, brmFiltres = {};
let brmOrdre = BRM_COLONNES.map(c => c[0]), brmMasquees = new Set(), brmLargeurs = Object.assign({}, BRM_LARGEURS_DEFAUT);
(function chargerBrmColonnes() {
  try {
    const o = JSON.parse(window.localStorage.getItem(CLE_STOCKAGE_BRM) || "null"); if (!o) return;
    if (Array.isArray(o.ordre)) { // colonne ajoutée depuis (ex. Proposition) : placée après sa voisine de gauche par défaut
      const defaut = brmOrdre.slice(), ok = o.ordre.filter(c => defaut.includes(c));
      defaut.forEach((c, i) => { if (ok.includes(c)) return; let pos = 0; for (let k = i - 1; k >= 0; k--) { const ix = ok.indexOf(defaut[k]); if (ix >= 0) { pos = ix + 1; break; } } ok.splice(pos, 0, c); });
      brmOrdre = ok;
    }
    if (Array.isArray(o.masquees)) brmMasquees = new Set(o.masquees.filter(c => brmOrdre.includes(c)));
    if (o.largeurs && typeof o.largeurs === "object") Object.keys(o.largeurs).forEach(c => { if (BRM_LARGEURS_DEFAUT[c] && Number(o.largeurs[c]) >= 40) brmLargeurs[c] = Number(o.largeurs[c]); });
  } catch (e) { /* stockage indisponible : choix valable pour la session */ }
})();
function sauverBrmColonnes() { try { window.localStorage.setItem(CLE_STOCKAGE_BRM, JSON.stringify({ ordre: brmOrdre, masquees: [...brmMasquees], largeurs: brmLargeurs })); } catch (e) { /* ignoré */ } }
function brmColonnesVisibles() { return brmOrdre.filter(c => !brmMasquees.has(c)).map(c => BRM_COLONNES.find(x => x[0] === c)); }
function brmRidaSegments(l, ajd) {
  const e = brmElementsRida(l.id, ajd), out = [];
  e.aVenir.concat(e.semaine, e.dernier ? [e.dernier] : []).forEach(r => out.push(brmLigneRidaTexte(r, ajd)));
  return out;
}
function brmRidaTexteUneLigne(l, ajd) { return brmRidaSegments(l, ajd).map(t => t.type + " " + t.date + (t.retard ? " (en retard)" : "") + (t.porteur ? " " + t.porteur : "") + " — " + t.description).join("  ┃  "); }
function brmRidaHtmlUneLigne(l, ajd) {
  return brmRidaSegments(l, ajd).map(t => "<span class='brm-seg" + (t.retard ? " brm-rida-retard" : t.fait ? " brm-rida-fait" : "") + "'><span class='brm-rida-type' style='background:" + (t.type === "A" ? "#c2570c" : t.type === "D" ? "#6b21a8" : "#1e40af") + "'>" + escapeHtml(t.type) + "</span> <b>" + escapeHtml(t.date) + "</b>" + (t.retard ? " ⏰" : "") + (t.porteur ? " " + escapeHtml(t.porteur) : "") + " — " + escapeHtml(t.description) + "</span>").join("<span class='brm-sep'>┃</span>");
}
function brmCellule(l, col, ajd) { return col === "RIDA" ? brmRidaTexteUneLigne(l, ajd) : col === "Objet_de_la_demande" ? String(l.Objet_de_la_demande || "").replace(/\s+/g, " ").trim() : String(valeurCsvColonne(l, col) || ""); }
function brmCorps(liste, ajd) {
  const cols = brmColonnesVisibles();
  if (!liste.length) return "<tr><td colspan='" + cols.length + "' class='brm-vide'>Aucune demande.</td></tr>";
  return liste.map(l => "<tr data-id='" + l.id + "'" + (String(refBrm(l)).trim() === "0" ? " class='brm-ligne-ajouter'" : "") + ">" + cols.map(([col]) => {
    const v = brmCellule(l, col, ajd), tip = " title=\"" + escapeHtml(v) + "\"";
    if (col === "RIDA") return "<td class='brm-td-rida'" + tip + ">" + (brmRidaHtmlUneLigne(l, ajd) || "<span class='brm-vide'>—</span>") + "</td>";
    if (col === "Titre") return "<td class='brm-td-titre' data-ouvrir-brm='" + l.id + "'" + tip + ">" + escapeHtml(v) + "</td>";
    if (col === "Organisation") return "<td class='brm-td-org'" + tip + ">" + escapeHtml(v) + "</td>";
    if (col === "Ref_BRM") return "<td class='brm-td-ref'>" + (v === "0" ? "<span class='brm-aajouter'>0 · à ajouter</span>" : escapeHtml(v)) + "</td>";
    return "<td" + tip + ">" + escapeHtml(v) + "</td>";
  }).join("") + "</tr>").join("");
}
function brmTableau(liste, ajd) {
  const cols = brmColonnesVisibles(), total = cols.reduce((s, c) => s + brmLargeurs[c[0]], 0);
  return "<div class='brm-defile'><table class='brm-table' style='width:" + total + "px'><colgroup>" + cols.map(([c]) => "<col data-col='" + c + "' style='width:" + brmLargeurs[c] + "px'>").join("") + "</colgroup><thead><tr>" +
    cols.map(([c, lib]) => "<th draggable='true' data-col='" + c + "' title='Clic : trier · glisser : déplacer'>" + escapeHtml(lib) + (brmTri.col === c ? (brmTri.dir > 0 ? " ▲" : " ▼") : "") + "<span class='brm-poignee' data-col='" + c + "' title='Redimensionner'></span></th>").join("") + "</tr><tr class='brm-filtres'>" +
    cols.map(([c, lib]) => "<th class='brm-th-filtre'><input type='search' class='brm-filtre' data-col='" + c + "' placeholder='🔎' value=\"" + escapeHtml(brmFiltres[c] || "") + "\" title='Filtrer la colonne'></th>").join("") + "</tr></thead><tbody>" + brmCorps(liste, ajd) + "</tbody></table></div>";
}
function brmCompare(a, b) { return String(refBrm(a)).localeCompare(String(refBrm(b)), "fr", { numeric: true }) || a.id - b.id; }
function brmValeurTri(l, col, ajd) {
  const v = brmCellule(l, col, ajd);
  if (BRM_COLONNES_DATE.includes(col)) { const m = /^(\d\d)-(\d\d)-(\d{4})$/.exec(v); return m ? m[3] + m[2] + m[1] : ""; }
  return v;
}
// Liste unique du tableau : toutes les demandes ayant une Ref BRM (y compris 0 = à ajouter), filtres de colonnes puis tri.
function brmLignesTableau() {
  const ajd = brmAujourdhui(), filtres = Object.keys(brmFiltres).filter(c => brmFiltres[c]).map(c => [c, normaliserTexteRecherche(brmFiltres[c])]);
  let liste = brmLignesFiltrees().filter(l => String(refBrm(l) || "").trim() !== "");
  if (filtres.length) liste = liste.filter(l => filtres.every(([c, t]) => normaliserTexteRecherche(brmCellule(l, c, ajd)).indexOf(t) !== -1));
  if (brmTri.col) liste = liste.map(l => [l, brmValeurTri(l, brmTri.col, ajd)]).sort((a, b) => {
    const va = a[1], vb = b[1];
    if (!va && vb) return 1; if (va && !vb) return -1;
    return (String(va).localeCompare(String(vb), "fr", { numeric: true }) * brmTri.dir) || (a[0].id - b[0].id);
  }).map(x => x[0]);
  return liste;
}
function brmGroupes() {
  const toutes = brmLignesFiltrees();
  return {
    avecRef: toutes.filter(l => { const r = String(refBrm(l) || "").trim(); return r && r !== "0"; }).sort(brmCompare),
    aAjouter: toutes.filter(l => String(refBrm(l) || "").trim() === "0").sort((a, b) => a.id - b.id)
  };
}
function brmInfo(liste) { const n0 = liste.filter(l => String(refBrm(l)).trim() === "0").length; document.getElementById("brm-info").textContent = liste.length + " demande(s)" + (n0 ? " dont " + n0 + " à ajouter (Ref BRM 0)" : ""); }
function afficherBrm() {
  const zone = document.getElementById("brm-zone"); if (!zone) return;
  const ajd = brmAujourdhui(), liste = brmLignesTableau();
  const aColonne = lignesEmergence.some(l => cleRefBrm(l));
  brmInfo(liste);
  zone.innerHTML = (aColonne ? "" : "<div class='brm-vide'>La colonne « Ref BRM » n'existe pas dans la table Emergence.</div>") + brmTableau(liste, ajd);
  const th1 = zone.querySelector(".brm-table thead tr:first-child th"); if (th1) zone.style.setProperty("--brm-h1", th1.getBoundingClientRect().height + "px");
}
function majCorpsBrm() { const tb = document.querySelector("#brm-zone .brm-table tbody"); if (!tb) return afficherBrm(); const liste = brmLignesTableau(); brmInfo(liste); tb.innerHTML = brmCorps(liste, brmAujourdhui()); }
// Copie : texte tabulé (collable dans Excel / un mail), une ligne par demande.
function brmTexteCopie() {
  const ajd = brmAujourdhui(), cols = brmColonnesVisibles(), L = [cols.map(c => c[1]).join("\t")];
  brmLignesTableau().forEach(l => L.push(cols.map(([col]) => brmCellule(l, col, ajd).replace(/[\t\r\n]+/g, " ")).join("\t")));
  return L.join("\n");
}
// Export PDF du Reporting › BRM (v0.265) : mêmes données et même filtre que l'écran, paysage, une page par paquet de demandes.
function construirePdfBrm() {
  const pdf = creerEcrivainPdf(), L = pdf.LARGEUR, H = pdf.HAUTEUR, MARGE = 24, BAS = H - 34, GRIS = "#6b7280", ajd = brmAujourdhui();
  const d = new Date(), dateTexte = String(d.getDate()).padStart(2, "0") + "/" + String(d.getMonth() + 1).padStart(2, "0") + "/" + d.getFullYear();
  const liste = brmLignesTableau(), cols = brmColonnesVisibles(), sommeLarg = cols.reduce((s, c) => s + brmLargeurs[c[0]], 0), W = L - 2 * MARGE, LIBPDF = { Date_Proposition: "Proposition", Date_de_soumission: "Date d'entrée", Date_Go_NoGo_SDID: "GO/NOGO", Date_MVP_previsionnelle: "MVP prév.", Date_MVP_realisee: "MVP réalisé" }, larg = cols.map(c => brmLargeurs[c[0]] / sommeLarg * W), TAILLE = 6.3;
  let y = 0;
  const entete = (suite) => {
    pdf.nouvellePage(); pdf.rect(0, 0, L, 40, { fill: "#0f5f5a" });
    pdf.texte(MARGE, 26, "Émergence — Suivi BRM" + (suite ? " (suite)" : ""), { taille: 16, gras: true, couleur: "#ffffff" });
    pdf.texte(L - MARGE, 18, "Édité le " + dateTexte, { taille: 9, couleur: "#d1fae5", align: "right" });
    if (brmTexte.trim()) pdf.texte(L - MARGE, 31, "Filtre : " + brmTexte.trim(), { taille: 8, couleur: "#d1fae5", align: "right" });
    y = 50;
  };
  const enteteTableau = () => {
    pdf.rect(MARGE, y, W, 14, { fill: "#0f5f5a" }); let x = MARGE;
    cols.forEach((c, i) => { pdf.texte(x + 3, y + 9.5, LIBPDF[c[0]] || c[1], { taille: 6.6, gras: true, couleur: "#ffffff" }); x += larg[i]; }); y += 14;
  };
  const section = (titre, liste) => {
    if (y + 60 > BAS) entete(true);
    pdf.texte(MARGE, y + 10, titre, { taille: 10.5, gras: true, couleur: "#0f5f5a" }); y += 16;
    if (!liste.length) { pdf.texte(MARGE + 4, y + 8, "Aucune demande.", { taille: 8, couleur: GRIS }); y += 16; return; }
    enteteTableau();
    liste.forEach((l, n) => {
      const cellules = cols.map(([col], i) => {
        if (col === "RIDA") { // multiligne : un élément RIDA par paragraphe, retour à la ligne dans la cellule
          const out = []; brmRidaSegments(l, ajd).forEach(t => pdf.decouper(t.type + " " + t.date + (t.retard ? " (en retard)" : "") + (t.porteur ? " " + t.porteur : "") + " — " + t.description, larg[i] - 6, TAILLE, false, 6).forEach(s => out.push({ t: s, rouge: t.retard })));
          return out;
        }
        const v = col === "Ref_BRM" && brmCellule(l, col, ajd) === "0" ? "0 (à ajouter)" : brmCellule(l, col, ajd);
        return pdf.decouper(v, larg[i] - 6, TAILLE, col === "Titre", 8).map(s => ({ t: s }));
      });
      const h = Math.max(...cellules.map(c => c.length), 1) * 7.4 + 5;
      if (y + h > BAS) { entete(true); enteteTableau(); }
      if (n % 2) pdf.rect(MARGE, y, W, h, { fill: "#f5f8fa" });
      pdf.ligne(MARGE, y + h, MARGE + W, y + h, { couleur: "#e5e7eb", lw: 0.4 });
      let x = MARGE;
      cellules.forEach((c, i) => { c.forEach((s, k) => pdf.texte(x + 3, y + 8 + k * 7.4, s.t, { taille: TAILLE, gras: cols[i][0] === "Titre" || !!s.rouge, couleur: s.rouge ? "#b91c1c" : cols[i][0] === "Organisation" ? "#1d4ed8" : "#1f2937" })); x += larg[i]; });
      y += h;
    });
    y += 12;
  };
  entete(false);
  section("Demandes BRM (" + liste.length + ")" + (Object.values(brmFiltres).some(Boolean) ? " — filtrées" : ""), liste);
  const total = pdf.nombrePages();
  for (let i = 0; i < total; i++) { pdf.surPage(i); pdf.ligne(MARGE, H - 22, L - MARGE, H - 22, { couleur: "#d9dee7" }); pdf.texte(MARGE, H - 11, "Équipe Émergence", { taille: 7.5, couleur: GRIS }); pdf.texte(L - MARGE, H - 11, "Page " + (i + 1) + " / " + total, { taille: 7.5, couleur: GRIS, align: "right" }); }
  return pdf;
}
function exporterXlsxBrm() {
  const msg = document.getElementById("brm-msg"), ajd = brmAujourdhui(), cols = brmColonnesVisibles();
  try {
    const colonnes = cols.map(([c, lib]) => ({ titre: lib, largeur: c === "RIDA" ? 90 : Math.max(10, Math.round(brmLargeurs[c] / 6.5)) }));
    const serial = (txt) => { const m = /^(\d\d)-(\d\d)-(\d{4})$/.exec(txt); return m ? Date.UTC(+m[3], +m[2] - 1, +m[1]) / 86400000 + 25569 : null; };
    const lignes = brmLignesTableau().map(l => cols.map(([c]) => {
      if (BRM_COLONNES_DATE.includes(c)) { const s = serial(brmCellule(l, c, ajd)); return s === null ? { t: "s", v: "" } : { t: "d", v: s }; }
      if (c === "RIDA") return { t: "s", v: brmRidaSegments(l, ajd).map(t => t.type + " " + t.date + (t.retard ? " (en retard)" : "") + (t.porteur ? " " + t.porteur : "") + " — " + t.description).join("\n") };
      if (c === "Ref_BRM") { const v = brmCellule(l, c, ajd); return /^\d+$/.test(v) ? { t: "n", v: Number(v) } : { t: "s", v: v }; }
      return { t: "s", v: brmCellule(l, c, ajd) };
    }));
    telechargerBlob(new Blob([construireXlsx("Suivi BRM", colonnes, lignes)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), "suivi_brm_" + new Date().toISOString().slice(0, 10) + ".xlsx");
    msg.textContent = "✅ Excel généré";
  } catch (e) { console.error("Export Excel BRM :", e); msg.textContent = "⚠️ " + e.message; }
  setTimeout(() => { msg.textContent = ""; }, 3000);
}
// ===================== Import Excel BRM (v0.286) =====================
// Lit un .xlsx (même format que « Export Excel » du reporting BRM) puis affiche un tableau de revue : lignes nouvelles / modifiées surlignées,
// application sélective ligne par ligne. Lecteur .xlsx interne (zip + XML du navigateur) : aucune bibliothèque, aucun code externe.
const BRM_IMPORT_COLONNES = ["Ref_BRM", "Statut", "Titre", "Objet_de_la_demande", "Date_de_soumission", "Date_Proposition", "Date_Go_NoGo_SDID", "Date_MVP_previsionnelle", "Date_MVP_realisee", "Organisation"];
const BRM_IMPORT_DATES = ["Date_de_soumission", "Date_Proposition", "Date_Go_NoGo_SDID", "Date_MVP_previsionnelle", "Date_MVP_realisee"];
let brmImport = null; // { nomFichier, lignes:[...], masquerIdentiques, selection:Set }

async function inflaterBrut(octets) {
  if (typeof DecompressionStream === "undefined") throw new Error("Ce navigateur ne sait pas décompresser les fichiers Excel (DecompressionStream absent).");
  const flux = new Blob([octets]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(flux).arrayBuffer());
}
async function dezipper(buffer) {
  const u = new Uint8Array(buffer), dv = new DataView(buffer), fichiers = {};
  let eocd = -1;
  for (let i = u.length - 22; i >= Math.max(0, u.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("Ce fichier n'est pas un classeur Excel (.xlsx) valide.");
  const n = dv.getUint16(eocd + 10, true); let p = dv.getUint32(eocd + 16, true);
  const dec = new TextDecoder("utf-8");
  for (let k = 0; k < n; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const methode = dv.getUint16(p + 10, true), tc = dv.getUint32(p + 20, true), ln = dv.getUint16(p + 28, true), le = dv.getUint16(p + 30, true), lc = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
    const nom = dec.decode(u.subarray(p + 46, p + 46 + ln));
    if (/^xl\/(sharedStrings\.xml|worksheets\/sheet\d+\.xml|workbook\.xml)$/.test(nom)) {
      const dl = dv.getUint16(off + 26, true), de = dv.getUint16(off + 28, true), debut = off + 30 + dl + de, brut = u.subarray(debut, debut + tc);
      fichiers[nom] = dec.decode(methode === 0 ? brut : methode === 8 ? await inflaterBrut(brut) : (() => { throw new Error("Compression non gérée (" + methode + ")."); })());
    }
    p += 46 + ln + le + lc;
  }
  return fichiers;
}
async function lireXlsxPremiereFeuille(buffer) {
  const f = await dezipper(buffer), parser = new DOMParser();
  const feuilles = Object.keys(f).filter(k => /worksheets\/sheet\d+\.xml$/.test(k)).sort((a, b) => parseInt(a.match(/(\d+)\.xml/)[1], 10) - parseInt(b.match(/(\d+)\.xml/)[1], 10));
  if (!feuilles.length) throw new Error("Aucune feuille trouvée dans le classeur.");
  const texteNoeud = (el) => [...el.getElementsByTagName("t")].map(t => t.textContent).join("");
  const partages = [];
  if (f["xl/sharedStrings.xml"]) [...parser.parseFromString(f["xl/sharedStrings.xml"], "application/xml").getElementsByTagName("si")].forEach(si => partages.push(texteNoeud(si)));
  const doc = parser.parseFromString(f[feuilles[0]], "application/xml"), lignes = [];
  [...doc.getElementsByTagName("row")].forEach(row => {
    const cellules = [];
    [...row.getElementsByTagName("c")].forEach(c => {
      const ref = c.getAttribute("r") || "", m = /^([A-Z]+)/.exec(ref); if (!m) return;
      let idx = 0; for (const ch of m[1]) idx = idx * 26 + (ch.charCodeAt(0) - 64); idx -= 1;
      const t = c.getAttribute("t"), v = c.getElementsByTagName("v")[0];
      let val = "", num = false;
      if (t === "s") val = partages[parseInt(v ? v.textContent : "-1", 10)] || "";
      else if (t === "inlineStr") val = texteNoeud(c);
      else if (v) { if (t === "str" || t === "e") val = v.textContent; else if (t === "b") val = v.textContent === "1" ? "VRAI" : "FAUX"; else { val = Number(v.textContent); num = true; } }
      cellules[idx] = { v: val, num };
    });
    lignes.push(cellules);
  });
  return lignes;
}
function brmImportTexte(c) { return c === undefined || c === null || c.v === undefined ? "" : (c.num ? String(c.v) : String(c.v)).replace(/\r\n?/g, "\n").trim(); }
function brmImportDate(c) { // → { epoch|null, invalide:bool, texte }
  if (!c || c.v === "" || c.v === undefined) return { epoch: null, invalide: false, texte: "" };
  if (c.num) { const e = Math.round((c.v - 25569) * 86400); return { epoch: e, invalide: !(e > 0), texte: formaterDate(e) }; }
  const t = String(c.v).trim(); let m;
  if ((m = /^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})$/.exec(t))) { const e = Math.floor(Date.UTC(+m[3], +m[2] - 1, +m[1]) / 1000); return { epoch: e, invalide: false, texte: formaterDate(e) }; }
  if ((m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t))) { const e = Math.floor(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 1000); return { epoch: e, invalide: false, texte: formaterDate(e) }; }
  return { epoch: null, invalide: true, texte: t };
}
function brmImportColRef() { const l = lignesEmergence.find(x => Object.keys(x).some(k => k.replace(/_/g, "").toLowerCase() === "refbrm")); return l ? Object.keys(l).find(k => k.replace(/_/g, "").toLowerCase() === "refbrm") : "Ref_BRM"; }
function brmImportRefNumerique() { const k = brmImportColRef(); return lignesEmergence.some(l => typeof l[k] === "number" && l[k] !== 0) || lignesEmergence.every(l => l[k] === 0 || l[k] === null || typeof l[k] === "number"); }
function brmImportStatutValide(t) { const v = String(t || "").trim().toLowerCase(); const s = STATUTS.find(x => x.nom.toLowerCase() === v); return s ? s.nom : null; }
const brmImportNorm = (t) => normaliserTexteRecherche(String(t || "").replace(/\s+/g, " ").trim());

// Analyse : rapproche chaque ligne Excel d'une demande (1) par Ref BRM, sinon (2) par titre parmi les demandes sans Ref BRM (0 / vide), sinon « nouveau ».
function brmImportAnalyser(lignesXlsx, exclues) {
  exclues = exclues || new Set(); // v0.288 : colonnes exclues de la mise à jour
  if (!lignesXlsx.length) throw new Error("Le fichier est vide.");
  const entetes = (lignesXlsx[0] || []).map(c => brmImportNorm(brmImportTexte(c))), colIdx = {};
  BRM_COLONNES.forEach(([cle, lib]) => { const i = entetes.findIndex(h => h === brmImportNorm(lib) || h === brmImportNorm(cle) || (cle === "Date_Go_NoGo_SDID" && h === brmImportNorm("Go/noGo SDID"))); if (i >= 0) colIdx[cle] = i; });
  if (colIdx.Ref_BRM === undefined && colIdx.Titre === undefined) throw new Error("Colonnes « Ref BRM » et « Titre » introuvables : le fichier n'a pas le format de l'export BRM.");
  const colRef = brmImportColRef();
  const parRef = new Map(), sansRef = [];
  lignesEmergence.forEach(l => { const r = String(l[colRef] == null ? "" : l[colRef]).trim(); if (r && r !== "0") { if (!parRef.has(r)) parRef.set(r, []); parRef.get(r).push(l); } else sansRef.push(l); });
  const dejaPris = new Set(), res = [];
  lignesXlsx.slice(1).forEach((cells, i) => {
    const get = (c) => colIdx[c] === undefined ? undefined : cells[colIdx[c]];
    const vides = Object.values(colIdx).every(ix => brmImportTexte(cells[ix]) === "");
    if (!cells || vides) return;
    const valeurs = {}, alertes = [];
    BRM_IMPORT_COLONNES.forEach(c => {
      if (colIdx[c] === undefined) return;
      if (BRM_IMPORT_DATES.includes(c)) { const d = brmImportDate(get(c)); valeurs[c] = d; if (d.invalide) alertes.push("Date illisible dans « " + (BRM_COLONNES.find(x => x[0] === c) || [0, c])[1] + " » : « " + d.texte + " »"); }
      else valeurs[c] = brmImportTexte(get(c));
    });
    const ref = valeurs.Ref_BRM === undefined ? "" : String(valeurs.Ref_BRM).replace(/\.0+$/, "");
    const titre = valeurs.Titre === undefined ? "" : valeurs.Titre;
    let ligne = null;
    if (ref && ref !== "0") { const c = (parRef.get(ref) || []).filter(l => !dejaPris.has(l.id)); ligne = c.find(l => brmImportNorm(l.Titre) === brmImportNorm(titre)) || c[0] || null; }
    if (!ligne && titre) ligne = sansRef.find(l => !dejaPris.has(l.id) && brmImportNorm(l.Titre) === brmImportNorm(titre)) || null;
    if (ligne) dejaPris.add(ligne.id);
    const changes = {};
    if (ligne) {
      BRM_IMPORT_COLONNES.forEach(c => {
        if (!(c in valeurs) || exclues.has(c)) return;
        const nv = valeurs[c];
        if (c === "Ref_BRM") { const av = String(ligne[colRef] == null ? "" : ligne[colRef]).trim(); if (nv !== "" && nv !== av) changes[c] = { avant: av || "—", apres: nv, ecrire: nv }; return; }
        if (BRM_IMPORT_DATES.includes(c)) { if (nv.epoch !== null && nv.epoch !== (ligne[c] || null)) changes[c] = { avant: formaterDate(ligne[c]) || "—", apres: nv.texte, ecrire: nv.epoch }; return; }
        if (nv === "") return; // cellule vide dans l'Excel = pas de modification (rien n'est effacé)
        if (c === "Statut") { const ok = brmImportStatutValide(nv); if (!ok) { alertes.push("Statut inconnu : « " + nv + " » (ignoré)"); return; } if (ok !== normaliserStatut(ligne.Statut)) changes[c] = { avant: ligne.Statut || "—", apres: ok, ecrire: ok }; return; }
        if (brmImportNorm(nv) !== brmImportNorm(ligne[c])) changes[c] = { avant: String(ligne[c] || "—").replace(/\s+/g, " ").trim(), apres: nv.replace(/\s+/g, " ").trim(), ecrire: nv };
      });
    } else if (valeurs.Statut && !brmImportStatutValide(valeurs.Statut)) alertes.push("Statut inconnu : « " + valeurs.Statut + " » (« Nouveau » sera utilisé)");
    Object.values(changes).forEach(ch => { ch.creation = /^(—|0|)$/.test(String(ch.avant).trim()); }); // ancienne valeur vide ou 0 = création de la valeur
    res.push({ num: i + 2, ligne, valeurs, changes, alertes, etat: !ligne ? "nouveau" : Object.keys(changes).length ? "modifie" : "identique" });
  });
  return res;
}
function brmImportAppliquable(r) { return r.etat !== "identique" && (r.etat === "nouveau" ? !!(r.valeurs.Titre || r.valeurs.Ref_BRM) : true); }
function brmImportModale() {
  let fond = document.getElementById("brm-import-fond");
  if (!fond) {
    fond = document.createElement("div"); fond.id = "brm-import-fond"; fond.className = "modale-fond";
    fond.innerHTML = "<div class='modale-boite brm-import-boite'></div>";
    document.body.appendChild(fond);
    fond.addEventListener("click", brmImportClic); fond.addEventListener("change", brmImportChange);
  }
  fond.style.display = "flex"; return fond.querySelector(".brm-import-boite");
}
function brmImportRendre(message, erreur) {
  const b = brmImportModale(), st = brmImport, cols = BRM_IMPORT_COLONNES;
  // v0.290 : le rendu ne doit pas déplacer la vue → on mémorise les défilements et le focus, puis on les restaure
  const zD = b.querySelector(".bi-defile"), pos = { bx: b.scrollTop, bl: b.scrollLeft, dx: zD ? zD.scrollTop : 0, dl: zD ? zD.scrollLeft : 0 };
  const foc = document.activeElement && b.contains(document.activeElement) ? (document.activeElement.getAttribute("data-bi-i") !== null ? "[data-bi-i='" + document.activeElement.getAttribute("data-bi-i") + "']" : document.activeElement.getAttribute("data-bi-col") ? "[data-bi-col='" + document.activeElement.getAttribute("data-bi-col") + "']" : document.activeElement.id ? "#" + document.activeElement.id : null) : null;
  const nN = st.lignes.filter(r => r.etat === "nouveau").length, nM = st.lignes.filter(r => r.etat === "modifie").length, nI = st.lignes.length - nN - nM;
  const visibles = st.lignes.filter(r => !(st.masquerIdentiques && r.etat === "identique"));
  const lib = (c) => (BRM_COLONNES.find(x => x[0] === c) || [c, c])[1];
  const cellule = (r, c) => {
    const nv = r.valeurs[c], txt = nv === undefined ? "" : (BRM_IMPORT_DATES.includes(c) ? nv.texte : nv), ch = r.changes[c];
    if (st.exclues.has(c)) return "<td class='bi-exclue' title='Colonne exclue de la mise à jour'>" + escapeHtml(txt) + "</td>";
    if (r.etat === "nouveau") return "<td title=\"" + escapeHtml(txt) + "\">" + escapeHtml(txt) + "</td>";
    if (ch && ch.creation) return "<td class='bi-modif bi-cree' title='Valeur vide avant : création'><b>" + escapeHtml(ch.apres) + "</b><div class='bi-avant'>🆕 création (vide avant)</div></td>";
    if (ch) return "<td class='bi-modif' title=\"" + escapeHtml("Avant : " + ch.avant) + "\"><b>" + escapeHtml(ch.apres) + "</b><div class='bi-avant'>avant : " + escapeHtml(ch.avant) + "</div></td>";
    return "<td class='bi-egal' title=\"" + escapeHtml(txt) + "\">" + escapeHtml(txt) + "</td>";
  };
  b.innerHTML =
    "<div class='modale-titre'>📥 Import Excel BRM — revue des modifications <span style='font-weight:400;color:#777;font-size:0.8em;'>" + escapeHtml(st.nomFichier) + "</span></div>" +
    "<div class='bi-barre'><span class='bi-badge bi-n'>" + nN + " nouvelle(s)</span><span class='bi-badge bi-m'>" + nM + " modifiée(s)</span><span class='bi-badge bi-i'>" + nI + " identique(s)</span>" +
    "<button type='button' data-bi='tout'>☑ Tout sélectionner (nouvelles + modifiées)</button><button type='button' data-bi='rien'>☐ Tout désélectionner</button>" +
    "<button type='button' data-bi='appliquer' class='bi-appliquer'" + (st.selection.size ? "" : " disabled") + ">✔ Appliquer la sélection (" + st.selection.size + ")</button>" +
    "<button type='button' data-bi='fermer'>Fermer</button></div>" +
    "<div class='bi-aide'>Seules les colonnes Ref BRM, Statut, Titre, Objet, dates (entrée, proposition, GO/NOGO, MVP) et Organisation sont importées. Une cellule vide dans l'Excel n'efface rien. Décochez l'en-tête d'une colonne pour l'exclure de la mise à jour. Demandeur, Porteur, Offres &amp; Services, 1er atelier et RIDA ne sont pas modifiés.</div>" +
    "<div class='modale-msg" + (erreur ? " erreur" : "") + "' id='bi-msg'>" + escapeHtml(message || "") + "</div>" +
    "<div class='bi-defile'><table class='bi-table'><thead><tr><th></th><th>État</th><th>Demande</th>" + cols.map(c => "<th" + (st.exclues.has(c) ? " class='bi-th-exclue'" : "") + "><label title='Décocher pour exclure cette colonne de la mise à jour'><input type='checkbox' data-bi-col='" + c + "'" + (st.exclues.has(c) ? "" : " checked") + "> " + escapeHtml(lib(c)) + "</label></th>").join("") + "<th>Alertes</th></tr></thead><tbody>" +
    (visibles.length ? visibles.map(r => {
      const i = st.lignes.indexOf(r), ok = brmImportAppliquable(r);
      return "<tr class='bi-" + r.etat + "'><td><input type='checkbox' data-bi-i='" + i + "'" + (st.selection.has(i) ? " checked" : "") + (ok ? "" : " disabled") + "></td>" +
        "<td><span class='bi-etat bi-etat-" + r.etat + "'>" + (r.etat === "nouveau" ? "🆕 Nouveau" : r.etat === "modifie" ? "✏️ Modifié" : "= Identique") + "</span><div class='bi-avant'>Excel l." + r.num + "</div></td>" +
        "<td>" + (r.ligne ? escapeHtml(refDemande(r.ligne.id)) : "—") + "</td>" + cols.map(c => cellule(r, c)).join("") +
        "<td class='bi-alerte'>" + escapeHtml(r.alertes.join(" ; ")) + "</td></tr>";
    }).join("") : "<tr><td colspan='" + (cols.length + 4) + "' style='padding:14px;color:#777;'>Aucune ligne à modifier ni à créer : toutes les lignes du fichier sont identiques à Émergence.</td></tr>") + "</tbody></table></div>";
  const zD2 = b.querySelector(".bi-defile");
  b.scrollTop = pos.bx; b.scrollLeft = pos.bl; if (zD2) { zD2.scrollTop = pos.dx; zD2.scrollLeft = pos.dl; }
  if (foc) { const el = b.querySelector(foc); if (el) el.focus({ preventScroll: true }); }
}
function brmImportClic(e) {
  const st = brmImport; if (!st) return;
  const bt = e.target.closest("[data-bi]"); if (!bt) { if (e.target.id === "brm-import-fond") { /* clic hors boîte : on garde la revue ouverte */ } return; }
  const a = bt.getAttribute("data-bi");
  if (a === "fermer") { document.getElementById("brm-import-fond").style.display = "none"; brmImport = null; }
  else if (a === "tout") { st.selection = new Set(st.lignes.map((r, i) => brmImportAppliquable(r) ? i : -1).filter(i => i >= 0 && !(st.masquerIdentiques && st.lignes[i].etat === "identique"))); brmImportRendre(); }
  else if (a === "rien") { st.selection.clear(); brmImportRendre(); }
  else if (a === "appliquer") brmImportAppliquer();
}
function brmImportChange(e) {
  const st = brmImport; if (!st) return;
  if (e.target.id === "bi-masquer") { st.masquerIdentiques = e.target.checked; brmImportRendre(); return; }
  const col = e.target.getAttribute && e.target.getAttribute("data-bi-col");
  if (col) {
    if (e.target.checked) st.exclues.delete(col); else st.exclues.add(col);
    st.lignes = brmImportAnalyser(st.brutes, st.exclues);
    st.selection = new Set([...st.selection].filter(i => st.lignes[i] && brmImportAppliquable(st.lignes[i])));
    brmImportRendre(); return;
  }
  const i = e.target.getAttribute && e.target.getAttribute("data-bi-i");
  if (i !== null && i !== undefined) { if (e.target.checked) st.selection.add(Number(i)); else st.selection.delete(Number(i)); brmImportRendre(); }
}
async function brmImportAppliquer() {
  const st = brmImport; if (!st || !st.selection.size) return;
  const choisies = [...st.selection].map(i => st.lignes[i]).filter(r => r && brmImportAppliquable(r));
  const nN = choisies.filter(r => r.etat === "nouveau").length, nM = choisies.length - nN;
  if (!window.confirm("Appliquer " + nM + " modification(s) et créer " + nN + " nouvelle(s) demande(s) dans Émergence ?")) return;
  const colRef = brmImportColRef(), refNum = brmImportRefNumerique();
  const ecrireRef = (v) => refNum && /^\d+$/.test(String(v)) ? Number(v) : v;
  try {
    const maj = [];
    choisies.filter(r => r.etat === "modifie").forEach(r => {
      const champs = {}; Object.keys(r.changes).forEach(c => { champs[c === "Ref_BRM" ? colRef : c] = c === "Ref_BRM" ? ecrireRef(r.changes[c].ecrire) : r.changes[c].ecrire; });
      maj.push(["UpdateRecord", TABLE_PRINCIPALE, r.ligne.id, champs]);
    });
    if (maj.length) await appliquerActions(maj);
    for (const r of choisies.filter(x => x.etat === "nouveau")) {
      const v = Object.assign({}, r.valeurs); st.exclues.forEach(c => { delete v[c]; });
      const champs = { Statut: brmImportStatutValide(v.Statut) || NOM_STATUT.nouveau };
      if (v.Titre) champs.Titre = v.Titre;
      if (v.Objet_de_la_demande) champs.Objet_de_la_demande = v.Objet_de_la_demande;
      if (v.Organisation) champs.Organisation = v.Organisation;
      if (v.Ref_BRM) champs[colRef] = ecrireRef(v.Ref_BRM);
      BRM_IMPORT_DATES.forEach(c => { if (v[c] && v[c].epoch !== null) champs[c] = v[c].epoch; });
      if (!champs.Date_de_soumission) champs.Date_de_soumission = aujourdHuiEpoch();
      const resultat = await appliquerActions([["AddRecord", TABLE_PRINCIPALE, null, champs]]);
      let id = resultat && resultat.retValues ? resultat.retValues[0] : null; if (Array.isArray(id)) id = id[0];
      if (typeof id === "number" && journalModificationsActif) await appliquerActions([["AddRecord", TABLE_RIDA, null, { ID2: id, RIDA: "I", Pour_le: aujourdHuiEpoch(), Fait_le: aujourdHuiEpoch(), Description: "Création (import Excel BRM)" }]]);
    }
    await chargerTablePrincipale(); await chargerTablesAnnexes();
    if (typeof remplirOptionsFiltres === "function") remplirOptionsFiltres();
    afficherListe(); afficherBrm();
    st.lignes = brmImportAnalyser(st.brutes, st.exclues); st.selection = new Set();
    brmImportRendre("✅ " + nM + " modification(s) appliquée(s), " + nN + " demande(s) créée(s). Le tableau ci-dessous est recalculé : les lignes traitées sont maintenant identiques.");
  } catch (err) { console.error("Import BRM :", err); brmImportRendre("⚠️ Échec : " + err.message, true); }
}
async function brmImportFichier(fichier) {
  const msg = document.getElementById("brm-msg");
  try {
    msg.textContent = "Lecture du fichier…";
    const brutes = await lireXlsxPremiereFeuille(await fichier.arrayBuffer());
    brmImport = { nomFichier: fichier.name, brutes, exclues: new Set(), lignes: brmImportAnalyser(brutes), masquerIdentiques: true, selection: new Set() };
    msg.textContent = "";
    brmImportRendre();
  } catch (e) { console.error("Import Excel BRM :", e); msg.textContent = "⚠️ " + e.message; setTimeout(() => { msg.textContent = ""; }, 8000); }
}
(function initImportBrm() {
  const bouton = document.getElementById("brm-importer"), saisie = document.getElementById("brm-import-fichier");
  if (!bouton || !saisie) return;
  bouton.addEventListener("click", () => { saisie.value = ""; saisie.click(); });
  saisie.addEventListener("change", () => { if (saisie.files && saisie.files[0]) brmImportFichier(saisie.files[0]); });
})();

function exporterPdfBrm() {
  const msg = document.getElementById("brm-msg");
  try { const octets = construirePdfBrm().finir("Émergence — Suivi BRM"); telechargerBlob(new Blob([octets], { type: "application/pdf" }), "suivi_brm_" + new Date().toISOString().slice(0, 10) + ".pdf"); msg.textContent = "✅ PDF généré"; }
  catch (e) { console.error("Export PDF BRM :", e); msg.textContent = "⚠️ " + e.message; }
  setTimeout(() => { msg.textContent = ""; }, 3000);
}
function initialiserColonnesBrm() {
  const zone0 = document.getElementById("brm-zone");
  zone0.addEventListener("input", (e) => { const f = e.target.closest && e.target.closest(".brm-filtre"); if (!f) return; brmFiltres[f.getAttribute("data-col")] = f.value; majCorpsBrm(); });
  zone0.addEventListener("click", (e) => {
    if (e.target.closest(".brm-poignee") || e.target.closest(".brm-filtres")) return;
    const th = e.target.closest("thead th[data-col]"); if (!th) return;
    const c = th.getAttribute("data-col");
    if (brmTri.col !== c) brmTri = { col: c, dir: 1 }; else if (brmTri.dir > 0) brmTri.dir = -1; else brmTri = { col: null, dir: 1 };
    afficherBrm();
  });
  const zone = document.getElementById("brm-zone"), btn = document.getElementById("brm-colonnes"), popup = document.getElementById("brm-popup-colonnes");
  const majPopup = () => { popup.innerHTML = BRM_COLONNES.map(([c, lib]) => "<label><input type='checkbox' value='" + c + "'" + (brmMasquees.has(c) ? "" : " checked") + ">" + escapeHtml(lib) + "</label>").join("") + "<button type='button' id='brm-col-reset'>Réinitialiser</button>"; };
  btn.addEventListener("click", (e) => { e.stopPropagation(); majPopup(); popup.style.display = popup.style.display === "block" ? "none" : "block"; });
  document.addEventListener("click", (e) => { if (!popup.contains(e.target) && e.target !== btn) popup.style.display = "none"; });
  popup.addEventListener("change", (e) => {
    const cb = e.target; if (cb.type !== "checkbox") return;
    if (!cb.checked && BRM_COLONNES.length - brmMasquees.size <= 1) { cb.checked = true; return; }
    if (cb.checked) brmMasquees.delete(cb.value); else brmMasquees.add(cb.value);
    sauverBrmColonnes(); afficherBrm();
  });
  popup.addEventListener("click", (e) => { if (e.target.id === "brm-col-reset") { brmOrdre = BRM_COLONNES.map(c => c[0]); brmMasquees = new Set(); brmLargeurs = Object.assign({}, BRM_LARGEURS_DEFAUT); sauverBrmColonnes(); afficherBrm(); majPopup(); } });
  // redimensionnement (poignée au bord droit de l'en-tête)
  zone.addEventListener("mousedown", (e) => {
    const p = e.target.closest(".brm-poignee"); if (!p) return;
    e.preventDefault(); e.stopPropagation();
    const col = p.getAttribute("data-col"), x0 = e.clientX, w0 = brmLargeurs[col];
    const bouge = (ev) => { brmLargeurs[col] = Math.max(50, w0 + ev.clientX - x0); zone.querySelectorAll("col[data-col='" + col + "']").forEach(c => { c.style.width = brmLargeurs[col] + "px"; }); const tot = brmColonnesVisibles().reduce((s, c) => s + brmLargeurs[c[0]], 0); zone.querySelectorAll(".brm-table").forEach(t => { t.style.width = tot + "px"; }); };
    const fin = () => { document.removeEventListener("mousemove", bouge); document.removeEventListener("mouseup", fin); sauverBrmColonnes(); };
    document.addEventListener("mousemove", bouge); document.addEventListener("mouseup", fin);
  });
  // permutation par glisser-déposer des en-têtes
  let source = null;
  zone.addEventListener("dragstart", (e) => { const th = e.target.closest && e.target.closest("th[data-col]"); if (!th) return; source = th.getAttribute("data-col"); e.dataTransfer.effectAllowed = "move"; try { e.dataTransfer.setData("text/plain", source); } catch (x) { /* ignoré */ } });
  zone.addEventListener("dragover", (e) => { if (source && e.target.closest("th[data-col]")) e.preventDefault(); });
  zone.addEventListener("drop", (e) => {
    const th = e.target.closest("th[data-col]"); if (!source || !th) return; e.preventDefault();
    const cible = th.getAttribute("data-col"); if (cible !== source) { const o = brmOrdre.filter(c => c !== source); o.splice(o.indexOf(cible) + (brmOrdre.indexOf(source) < brmOrdre.indexOf(cible) ? 1 : 0), 0, source); brmOrdre = o; sauverBrmColonnes(); afficherBrm(); }
    source = null;
  });
  zone.addEventListener("dragend", () => { source = null; });
}
// ===================== Reporting › BRM › « Compil du mercredi » (v1.11) =====================
// Aide à la compilation hebdomadaire (le mercredi) : une carte par demande BRM avec ce qui a bougé depuis la compil précédente
// (lignes RIDA faites ou ajoutées, modifications de la fiche lues dans Emergence_Historique), ce qui reste à faire (actions ouvertes,
// en retard), les jalons et délais, de quoi répondre aux questions, et un formulaire pour indiquer une nouvelle en séance.
let compilDecalage = 0, compilHistorique = [];
const compilFiltres = { texte: "", nouveautes: false, archivees: false, statut: "", porteur: "", demandeur: "", organisation: "" };
const compilListeNoms = (txt) => String(txt || "").split(/[;,\n]+/).map(x => x.trim()).filter(Boolean);
const compilOuvertes = new Set();
function compilDates() {
  const ajd = brmAujourdhui(), dow = new Date(ajd * 1000).getUTCDay();
  const compil = ajd + ((3 - dow + 7) % 7) * 86400 + compilDecalage * 7 * 86400; // mercredi : aujourd'hui si c'en est un, sinon le prochain
  return { ajd, compil, debut: compil - 7 * 86400 };
}
const compilJourLocal = (sec) => { const d = new Date(sec * 1000); return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 1000); };
async function compilChargerHistorique() {
  try {
    const t = await grist.docApi.fetchTable(TABLE_HISTORIQUE), ids = t.id || [];
    compilHistorique = ids.map((id, i) => ({ id, demande: t.Demande[i], quand: t.Quand[i], auteur: t.Auteur[i] || "", objet: t.Objet[i] || "", operation: t.Operation[i] || "", champ: t.Champ[i] || "", avant: t.Avant[i] || "", apres: t.Apres[i] || "" }));
  } catch (e) { compilHistorique = []; }
}
function compilDonnees(l, d) {
  const lignes = ridaToutes.filter(r => idDepuisRef(r.ID2) === l.id && !estLigneJournalAuto(r));
  const dans = (t) => t > d.debut && t <= d.compil;
  const dateEvt = (r) => r.RIDA === "A" ? (Number(r.Fait_le) || 0) : (Number(r.Fait_le) || Number(r.Pour_le) || 0);
  // Seules les actions faites depuis la compil précédente sont retenues (v1.12)
  const nouvelles = [];
  lignes.forEach(r => { if (r.RIDA !== "A" || !r.Fait_le) return; const t = Number(r.Fait_le) || 0; if (t && dans(t)) nouvelles.push({ r, t, genre: "Action terminée" }); });
  nouvelles.sort((a, b) => b.t - a.t);
  const fin = d.compil + 7 * 86400; // semaine à venir : ]compil, compil+7j] ; les actions ouvertes échues avant la compil sont reprises « en retard »
  const avenir = lignes.filter(r => r.RIDA === "A" && !r.Fait_le && Number(r.Pour_le) && Number(r.Pour_le) <= fin).sort((a, b) => Number(a.Pour_le) - Number(b.Pour_le));
  // Rien dans la semaine à venir : on indique au moins les 2 prochaines actions ouvertes (datées d'abord, puis sans date)
  const prochaines = avenir.length ? [] : lignes.filter(r => r.RIDA === "A" && !r.Fait_le).sort((a, b) => (Number(a.Pour_le) || 9e15) - (Number(b.Pour_le) || 9e15)).slice(0, 2);
  const ouvertes = lignes.filter(r => r.RIDA === "A" && !r.Fait_le).sort((a, b) => (Number(a.Pour_le) || 9e12) - (Number(b.Pour_le) || 9e12));
  const retard = ouvertes.filter(r => Number(r.Pour_le) && Number(r.Pour_le) < d.ajd);
  const changements = [];
  const recents = [];
  return { nouvelles, ouvertes, retard, changements, recents, avenir, prochaines, nb: nouvelles.length + changements.length };
}
function compilLignesFiltrees() {
  const mots = normaliserTexteRecherche(compilFiltres.texte).split(/\s+/).filter(Boolean);
  let liste = lignesEmergence.filter(l => String(refBrm(l) || "").trim() !== "" && true);
  if (mots.length) liste = liste.filter(l => { const f = normaliserTexteRecherche([refBrm(l), refDemande(l.id), l.Titre, l.Organisation, personnesTexte(l.Sponsor), personnesTexte(l.Porteurs), l.Statut].join(" ")); return mots.every(m => f.indexOf(m) !== -1); });
  const F = compilFiltres;
  if (F.statut) liste = liste.filter(l => (l.Statut || "") === F.statut);
  if (F.organisation) liste = liste.filter(l => (l.Organisation || "") === F.organisation);
  if (F.demandeur) liste = liste.filter(l => personnesTexte(l.Sponsor) === F.demandeur);
  if (F.porteur) liste = liste.filter(l => compilListeNoms(personnesTexte(l.Porteurs)).includes(F.porteur));
  return liste.sort(brmCompare);
}
function compilMajSelecteurs() {
  const base = lignesEmergence.filter(l => String(refBrm(l) || "").trim() !== "");
  const uniq = (f) => Array.from(new Set(base.flatMap(f).filter(Boolean))).sort((a, b) => a.localeCompare(b, "fr"));
  const defs = [["compil-f-statut", "statut", "Tous statuts", uniq(l => [l.Statut || ""])], ["compil-f-organisation", "organisation", "Toutes organisations", uniq(l => [l.Organisation || ""])],
    ["compil-f-demandeur", "demandeur", "Tous demandeurs", uniq(l => [personnesTexte(l.Sponsor)])], ["compil-f-porteur", "porteur", "Tous porteurs", uniq(l => compilListeNoms(personnesTexte(l.Porteurs)))]];
  defs.forEach(([id, cle, tous, valeurs]) => {
    const sel = document.getElementById(id); if (!sel) return;
    if (compilFiltres[cle] && !valeurs.includes(compilFiltres[cle])) valeurs.push(compilFiltres[cle]);
    sel.innerHTML = "<option value=''>" + tous + "</option>" + valeurs.map(v => "<option value=\"" + escapeHtml(v) + "\"" + (v === compilFiltres[cle] ? " selected" : "") + ">" + escapeHtml(v) + "</option>").join("");
    sel.classList.toggle("filtre-actif", !!compilFiltres[cle]);
  });
}
function compilLigneRidaHtml(it) {
  const r = it.r, qui = String(r.Porteur || "").trim();
  return "<div class='cp-ligne'><span class='cp-date'>" + escapeHtml(formaterDate(it.t).slice(0, 5)) + "</span><span class='cp-type cp-type-" + escapeHtml(r.RIDA || "") + "' title='" + escapeHtml(it.genre || "") + "'>" + escapeHtml(r.RIDA || "?") + "</span>" +
    "<span class='cp-desc'>" + escapeHtml(r.Description || "(sans description)") + (qui ? " <span class='cp-qui'>(" + escapeHtml(qui) + ")</span>" : "") + "</span>" + "</div>";
}
function compilLigneAvenirHtml(r, d) {
  const late = !!Number(r.Pour_le) && Number(r.Pour_le) <= d.compil, qui = String(r.Porteur || "").trim();
  return "<div class='cp-ligne" + (late ? " cp-retard" : "") + "'><span class='cp-date'>" + escapeHtml((Number(r.Pour_le) ? formaterDate(r.Pour_le).slice(0, 5) : "") || "—") + "</span><span class='cp-type cp-type-A'>A</span><span class='cp-desc'>" + escapeHtml(r.Description || "(sans description)") + (qui ? " <span class='cp-qui'>(" + escapeHtml(qui) + ")</span>" : "") + (late ? " <i class='cp-genre'>en retard</i>" : "") + "</span>" + "</div>";
}
function compilCarteHtml(l, d, x) {
  // Rapport d'activité : titre + actions faites sur la période, rien d'autre (le détail est dans la fiche).
  return "<div class='cp-carte ouvert' data-id='" + l.id + "'><div class='cp-tete'>" +
    "<span class='cp-ref'>" + escapeHtml(String(refBrm(l))) + "</span><span class='cp-emg'>" + escapeHtml(refDemande(l.id)) + "</span>" +
    "<b class='cp-titre'><a style='color:inherit;text-decoration:none;' href='#' data-cp='fiche' title=\"" + escapeHtml(String(l.Objet_de_la_demande || "").trim() || "Ouvrir la fiche") + "\">" + escapeHtml(l.Titre || "Sans titre") + "</a></b>" + badgeStatut(l.Statut) + "</div>" +
    "<div class='cp-corps'>" +
    (x.nouvelles.length ? "<div class='cp-bloc'><div class='cp-bloc-titre'>✅ Actions faites</div>" + x.nouvelles.map(compilLigneRidaHtml).join("") + "</div>" : "") +
    (x.avenir.length ? "<div class='cp-bloc'><div class='cp-bloc-titre'>📅 Actions de la semaine à venir</div>" + x.avenir.map(r => compilLigneAvenirHtml(r, d)).join("") + "</div>" : "") +
    (x.prochaines.length ? "<div class='cp-bloc'><div class='cp-bloc-titre'>📅 Rien la semaine à venir — prochaines actions</div>" + x.prochaines.map(r => compilLigneAvenirHtml(r, d)).join("") + "</div>" : "") + "</div></div>";
}
function compilCartesAffichees() {
  const d = compilDates();
  const liste = compilLignesFiltrees().map(l => ({ l, x: compilDonnees(l, d) })).filter(e => e.x.nb > 0 || e.x.avenir.length > 0); // sans avancement : masquée
  return { d, liste };
}
function afficherCompil() {
  const zone = document.getElementById("compil-zone"); if (!zone) return;
  compilMajSelecteurs();
  const { d, liste } = compilCartesAffichees();
  const lib = document.getElementById("compil-libelle"); if (lib) lib.textContent = "Compil du mercredi " + formaterDate(d.compil) + (compilDecalage === 0 ? "" : compilDecalage < 0 ? " (passée)" : " (à venir)") + " — actions faites depuis le " + formaterDate(d.debut) + ", à venir jusqu'au " + formaterDate(d.compil + 7 * 86400);
  const nbNouv = liste.filter(e => e.x.nb).length, nbRet = liste.reduce((s, e) => s + e.x.retard.length, 0);
  const info = document.getElementById("compil-info"); if (info) info.textContent = liste.length + " demande(s) · " + liste.reduce((s, e) => s + e.x.nb, 0) + " action(s) faite(s) · " + liste.reduce((s, e) => s + e.x.avenir.length, 0) + " à venir";
  const dl = null; if (dl) dl.innerHTML = (typeof acteursTriesParNom !== "undefined" ? acteursTriesParNom : []).map(a => "<option value=\"" + escapeHtml(nomActeurParId(a.id)) + "\"></option>").join("");
  zone.innerHTML = liste.length ? liste.map(e => compilCarteHtml(e.l, d, e.x)).join("") : "<div class='brm-vide'>Aucune action faite ni à venir.</div>";
}
function compilTexteCopie() {
  const { d, liste } = compilCartesAffichees(), L = ["Compil du mercredi " + formaterDate(d.compil) + " — actions faites depuis le " + formaterDate(d.debut), ""];
  liste.forEach(({ l, x }) => {
    L.push("■ " + refBrm(l) + " · " + refDemande(l.id) + " · " + (l.Titre || "Sans titre") + " (" + (l.Statut || "—") + ")");
    if (x.nouvelles.length) L.push("  Faites :");
    x.nouvelles.forEach(n => L.push("  - " + formaterDate(n.t) + " [" + (LIBELLES_TYPE_RIDA[n.r.RIDA] || n.r.RIDA) + "] " + (n.r.Description || "") + (n.r.Porteur ? " (" + n.r.Porteur + ")" : "")));
    x.changements.forEach(c => L.push("  - " + formaterDate(compilJourLocal(c.quand)) + " [Fiche] " + c.champ + " : " + (c.avant || "—") + " → " + (c.apres || "—")));
        if (x.avenir.length) L.push("  À venir :");
    x.avenir.forEach(r => L.push("  - " + formaterDate(r.Pour_le) + " " + (r.Description || "") + (r.Porteur ? " (" + r.Porteur + ")" : "") + (Number(r.Pour_le) <= d.compil ? " [en retard]" : "")));
    if (x.prochaines.length) L.push("  Rien la semaine à venir — prochaines actions :");
    x.prochaines.forEach(r => L.push("  - " + (Number(r.Pour_le) ? formaterDate(r.Pour_le) : "sans date") + " " + (r.Description || "") + (r.Porteur ? " (" + r.Porteur + ")" : "")));
    L.push("");
  });
  return L.join("\n").trim();
}
function brmBasculerVue(v) {
  const pane = document.getElementById("reporting-pane-brm"); if (!pane) return;
  pane.setAttribute("data-brm-vue", v);
  document.querySelectorAll("#brm-onglets .brm-onglet").forEach(b => b.classList.toggle("actif", b.getAttribute("data-brm-onglet") === v));
  if (v === "compil") { afficherCompil(); brmRecharger(); }
  else afficherBrm();
}
(function initCompil() {
  const pane = document.getElementById("reporting-pane-brm"); if (!pane) return;
  document.querySelectorAll("#brm-onglets .brm-onglet").forEach(b => b.addEventListener("click", () => brmBasculerVue(b.getAttribute("data-brm-onglet"))));
  const $ = (id) => document.getElementById(id);
  $("compil-prec").addEventListener("click", () => { compilDecalage--; afficherCompil(); });
  $("compil-suiv").addEventListener("click", () => { compilDecalage++; afficherCompil(); });
  $("compil-aujourdhui").addEventListener("click", () => { compilDecalage = 0; afficherCompil(); });
  [["compil-f-statut", "statut"], ["compil-f-organisation", "organisation"], ["compil-f-demandeur", "demandeur"], ["compil-f-porteur", "porteur"]].forEach(([id, cle]) => $(id).addEventListener("change", (e) => { compilFiltres[cle] = e.target.value; afficherCompil(); }));
  $("compil-reinit").addEventListener("click", () => { Object.keys(compilFiltres).forEach(k => { if (typeof compilFiltres[k] === "string") compilFiltres[k] = ""; }); $("compil-recherche").value = ""; afficherCompil(); });
  $("compil-recherche").addEventListener("input", (e) => { compilFiltres.texte = e.target.value; afficherCompil(); });
  $("compil-copier").addEventListener("click", async () => {
    const m = $("compil-msg"), t = compilTexteCopie();
    try { await navigator.clipboard.writeText(t); m.textContent = "✅ Copié"; } catch (e) { copierTexteSecours(t); m.textContent = "✅ Copié"; }
    setTimeout(() => { m.textContent = ""; }, 2500);
  });
  const zone = $("compil-zone");
  zone.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-cp]"); if (!b) return;
    const carte = b.closest(".cp-carte"), id = carte ? parseInt(carte.getAttribute("data-id"), 10) : 0, act = b.getAttribute("data-cp");
    if (act === "fiche") { e.preventDefault(); basculerVue("demandes"); selectionnerLigne(id); }
  });
})();

function initialiserBrm() {
  const rech = document.getElementById("brm-recherche"); if (!rech || rech.getAttribute("data-init")) return;
  rech.setAttribute("data-init", "1");
  rech.addEventListener("input", () => { brmTexte = rech.value; afficherBrm(); });
  document.getElementById("brm-archivees").addEventListener("change", (e) => { brmArchivees = e.target.checked; afficherBrm(); });
  document.getElementById("brm-pdf").addEventListener("click", exporterPdfBrm);
  document.getElementById("brm-xlsx").addEventListener("click", exporterXlsxBrm);
  initialiserColonnesBrm();
  document.getElementById("brm-copier").addEventListener("click", async () => {
    const t = brmTexteCopie(), msg = document.getElementById("brm-msg");
    try { await navigator.clipboard.writeText(t); msg.textContent = "✅ Copié"; }
    catch (e) { const ta = document.createElement("textarea"); ta.value = t; document.body.appendChild(ta); ta.select(); try { document.execCommand("copy"); msg.textContent = "✅ Copié"; } catch (e2) { msg.textContent = "⚠️ Copie impossible"; } ta.remove(); }
    setTimeout(() => { msg.textContent = ""; }, 2500);
  });
  document.getElementById("brm-zone").addEventListener("click", (e) => { const o = e.target.closest("[data-ouvrir-brm]"); if (o) { basculerVue("demandes"); selectionnerLigne(Number(o.getAttribute("data-ouvrir-brm"))); } });
}

// --- Reporting › Cartographie (v0.203, cartes de format fixe et glisser-déposer v0.238) ---
// Chaque demande = une carte de même format (hauteur × largeur identiques) ; les cartes sont regroupées dans des boîtes
// (par statut, porteur, organisation…). Les boîtes sont des rectangles emballés sur toute la largeur disponible (algorithme « skyline »
// qui teste plusieurs formes par boîte), puis agrandies pour combler les vides : l'ensemble forme un rectangle dense. On défile vers le bas.
// Une carte glissée dans une autre boîte modifie la valeur correspondante de la demande (statut, porteur, organisation…).
let CARTO_LARGEUR_CARTE = 168, CARTO_HAUTEUR_CARTE = 68; const CARTO_ENTETE = 22, CARTO_PAD = 4, CARTO_ECART = 4, CARTO_GOUTTIERE = 6;
let cartoGroupe = "statut";
let cartoCompact = false; // cartes réduites : petit carré avec le seul numéro de la demande
const cartoPriorites = new Set(); // filtre P1 / P2 / P3 (vide = toutes) ; « P1 » saisi dans le filtre global compte aussi
let cartoMouvement = null; // dernier déplacement (départ / arrivée mis en évidence) : { libelle, depart, arrivee, annuler, groupe, defiler }
const cartoTeintes = new Map(); // teinte (couleur) stable de chaque boîte de premier niveau
const CARTO_PALETTE = [212, 142, 28, 280, 350, 174, 48, 320, 100, 240, 10, 190];
function cartoAppliquerMode() { if (cartoCompact) { CARTO_LARGEUR_CARTE = 42; CARTO_HAUTEUR_CARTE = 24; } else { CARTO_LARGEUR_CARTE = 168; CARTO_HAUTEUR_CARTE = 68; } }
function cartoTeinte(racine) {
  const k = cartoGroupe + "|" + racine;
  if (!cartoTeintes.has(k)) cartoTeintes.set(k, CARTO_PALETTE[cartoTeintes.size % CARTO_PALETTE.length]);
  return cartoTeintes.get(k);
}
let cartoTexte = "";
let cartoArchivees = "masquees"; // demandes clôturées : masquees | incluses | seules
let cartoModifDebut = "", cartoModifFin = ""; // filtre sur la date de dernière modification (AAAA-MM-JJ)
let cartoStatuts = null; // Set des statuts affichés (défaut : statuts actifs par défaut)
const CARTO_SANS = new Set(["Sans porteur", "Sans organisation", "Sans demandeur", "Sans priorité", "Sans point de douleur", "Sans offre", "Sans tag", "—"]);
const CARTO_GROUPES = {
  statut: { libelle: "Statut", cles: l => [normaliserStatut(l.Statut) || "—"] },
  porteur: { libelle: "Porteur", cles: l => [String(l.Porteurs || "").trim() || "Sans porteur"] },
  organisation: { libelle: "Organisation", cles: l => [String(l.Organisation || "").trim() || "Sans organisation"] },
  demandeur: { libelle: "Demandeur", cles: l => [personnesTexte(l.Sponsor) || "Sans demandeur"] },
  priorite: { libelle: "Priorité", cles: l => [String(l.Priorite || "").trim() || "Sans priorité"] },
  douleur: { libelle: "Point de douleur", multiple: true, cles: l => { const v = typologiesDeLigne(l); return v.length ? v : ["Sans point de douleur"]; } },
  os: { libelle: "Offre & service", multiple: true, cles: l => { const v = osDeLigne(l); return v.length ? v : ["Sans offre"]; } },
  tag: { libelle: "Tag", multiple: true, cles: l => { const v = tagsDeLigne(l); return v.length ? v : ["Sans tag"]; } }
};
function cartoStatutsAffiches() {
  if (!cartoStatuts) cartoStatuts = new Set(STATUTS_ACTIFS_PAR_DEFAUT);
  return cartoStatuts;
}
function cartoLignesFiltrees() {
  const statuts = cartoStatutsAffiches();
  const tous = normaliserTexteRecherche(cartoTexte).split(/\s+/).filter(Boolean);
  const prios = new Set([...cartoPriorites]);
  const codesPrio = new Set(prioritesDefinies().map(p => p.code.toLowerCase()));
  tous.forEach(m => { if (codesPrio.has(m)) prios.add(m.toUpperCase()); });
  const mots = tous.filter(m => !codesPrio.has(m));
  const priorite = (l) => { if (!prios.size) return true; const v = String(l.Priorite || "").trim() ? codePriorite(l.Priorite) : ""; return prios.has(v || "∅"); };
  const textes = mots.length ? indexRechercheGlobaleAJour() : null;
  const t0 = cartoModifDebut ? Date.parse(cartoModifDebut + "T00:00:00Z") / 1000 : null;
  const t1 = cartoModifFin ? Date.parse(cartoModifFin + "T00:00:00Z") / 1000 + 86400 : null; // fin incluse
  const dansIntervalle = (l) => {
    if (t0 === null && t1 === null) return true;
    const t = l[COLONNE_DATE_MODIF_EMERGENCE];
    if (typeof t !== "number" || !t) return false;
    return (t0 === null || t >= t0) && (t1 === null || t < t1);
  };
  return lignesEmergence.filter(l => (cartoArchivees === "masquees" ? !estArchivee(l) : cartoArchivees === "seules" ? estArchivee(l) : true) && statuts.has(normaliserStatut(l.Statut)) && priorite(l) && dansIntervalle(l) && (!textes || ligneCorrespondALaRechercheGlobale(l, textes, mots)));
}
// Pièce = boîte (feuille ou boîte contenant d'autres boîtes) ou « bloc » de cartes propres d'une boîte parente. Toutes ont une forme à choisir parmi plusieurs.
// Taille extérieure d'une pièce = taille de la boîte + gouttière CARTO_GOUTTIERE.
function cartoFormesCartes(n, W, cadre) {
  const U = CARTO_LARGEUR_CARTE + CARTO_ECART, V = CARTO_HAUTEUR_CARTE + CARTO_ECART;
  const fw = cadre ? 2 * CARTO_PAD : 0, fh = cadre ? CARTO_ENTETE + 2 * CARTO_PAD : 0;
  const maxC = Math.max(1, Math.floor((W - CARTO_GOUTTIERE - fw + CARTO_ECART) / U));
  const vues = new Set(), formes = [];
  const ajouter = (c, r) => formes.push({ c, r, w: c * U - CARTO_ECART + fw + CARTO_GOUTTIERE, h: fh + r * V - CARTO_ECART + CARTO_GOUTTIERE });
  for (let r = 1; r <= n; r++) {
    const c = Math.ceil(n / r);
    if (c > maxC || vues.has(c)) continue;
    vues.add(c); ajouter(c, r);
  }
  if (!formes.length) ajouter(maxC, Math.ceil(n / maxC));
  return formes;
}
const CARTO_LARGEUR_REDUITE = 124, CARTO_HAUTEUR_REDUITE = 30; // petite tuile : nom + nombre de demandes
const cartoReduites = new Set(); // boîtes réduites (clé = regroupement|chemin) : seul l'en-tête reste visible
function cartoEstReduite(p) { return !p.bloc && cartoReduites.has(cartoGroupe + "|" + p.cle); }
function cartoFormesPiece(piece, W) {
  const cle = Math.round(W);
  piece.cache = piece.cache || {};
  if (piece.cache[cle]) return piece.cache[cle];
  let res;
  if (cartoEstReduite(piece)) res = [{ w: CARTO_LARGEUR_REDUITE + CARTO_GOUTTIERE, h: CARTO_ENTETE + CARTO_HAUTEUR_REDUITE + CARTO_GOUTTIERE, reduite: true }];
  else if (piece.bloc) res = cartoFormesCartes(piece.lignes.length, W, false);
  else if (!piece.enfants.length) res = cartoFormesCartes(piece.lignes.length, W, true);
  else {
    const pieces = piece.enfants.slice();
    if (piece.lignes.length) pieces.push({ bloc: true, lignes: piece.lignes, enfants: [] });
    const Wmax = Math.max(W - 2 * CARTO_PAD - CARTO_GOUTTIERE, 1);
    const minW = pieces.reduce((m, p) => Math.max(m, Math.min.apply(null, cartoFormesPiece(p, Wmax).map(f => f.w))), 0);
    const U = CARTO_LARGEUR_CARTE + CARTO_ECART;
    const candidats = [];
    for (let Wi = Math.min(minW, Wmax); Wi <= Wmax + 0.01; Wi += U / 2) candidats.push(Wi);
    if (candidats[candidats.length - 1] < Wmax - 0.01) candidats.push(Wmax);
    const formes = [];
    candidats.forEach(Wi => {
      const essais = [cartoEmballer(pieces, Wi, false), cartoEmballer(pieces, Wi, true)].filter(e => e.places.length === pieces.length);
      if (!essais.length) return;
      const e = essais.sort((a, b) => a.H - b.H || a.vide - b.vide)[0];
      const wu = e.places.reduce((m, p) => Math.max(m, p.x + p.w), 0);
      formes.push({ w: wu + 2 * CARTO_PAD + CARTO_GOUTTIERE, h: CARTO_ENTETE + e.H + 2 * CARTO_PAD + CARTO_GOUTTIERE, interne: { places: e.places, W: wu, H: e.H } });
    });
    // on garde les formes non dominées
    res = formes.filter((f, i) => !formes.some((g, j) => j !== i && g.w <= f.w + 0.01 && g.h <= f.h + 0.01 && (g.w < f.w - 0.01 || g.h < f.h - 0.01 || j < i)));
    if (!res.length) res = formes;
  }
  piece.cache[cle] = res;
  return res;
}
// Emballage « skyline » : chaque pièce est posée à l'endroit et sous la forme qui minimise la hauteur atteinte (puis le vide laissé dessous).
function cartoEmballer(ordre, W, prioriteVide) {
  let sky = [{ x: 0, w: W, y: 0 }];
  const places = [];
  const liste = ordre.slice().sort((a, b) => (cartoEstReduite(a) ? 1 : 0) - (cartoEstReduite(b) ? 1 : 0) || cartoPoids(b) - cartoPoids(a)); // les tuiles réduites en dernier : elles comblent les creux
  liste.forEach(b => {
    let meilleur = null;
    cartoFormesPiece(b, W).forEach(f => {
      for (let i = 0; i < sky.length; i++) {
        const x = sky[i].x;
        if (x + f.w > W + 0.01) break;
        let y = 0, vide = 0;
        for (let j = i; j < sky.length && sky[j].x < x + f.w - 0.01; j++) y = Math.max(y, sky[j].y);
        for (let j = i; j < sky.length && sky[j].x < x + f.w - 0.01; j++) {
          const gauche = Math.max(sky[j].x, x), droite = Math.min(sky[j].x + sky[j].w, x + f.w);
          vide += (y - sky[j].y) * (droite - gauche);
        }
        const fin = y + f.h;
        const cle = prioriteVide ? [vide, fin, x] : [fin, vide, x];
        if (!meilleur || cle[0] < meilleur.cle[0] - 0.01 || (Math.abs(cle[0] - meilleur.cle[0]) <= 0.01 && (cle[1] < meilleur.cle[1] - 0.01 || (Math.abs(cle[1] - meilleur.cle[1]) <= 0.01 && cle[2] < meilleur.cle[2])))) meilleur = { cle, f, x, y, vide };
      }
    });
    if (!meilleur) return;
    const { f, x, y } = meilleur;
    places.push({ b, forme: f, x, y, w: f.w, h: f.h, vide: meilleur.vide });
    const nouveau = [];
    sky.forEach(s => {
      const fin = s.x + s.w;
      if (fin <= x + 0.01 || s.x >= x + f.w - 0.01) { nouveau.push(s); return; }
      if (s.x < x - 0.01) nouveau.push({ x: s.x, w: x - s.x, y: s.y });
      if (fin > x + f.w + 0.01) nouveau.push({ x: x + f.w, w: fin - (x + f.w), y: s.y });
    });
    nouveau.push({ x, w: f.w, y: y + f.h });
    nouveau.sort((a, c) => a.x - c.x);
    sky = nouveau.reduce((acc, s) => { const d = acc[acc.length - 1]; if (d && Math.abs(d.y - s.y) < 0.01 && Math.abs(d.x + d.w - s.x) < 0.01) d.w += s.w; else acc.push(Object.assign({}, s)); return acc; }, []);
  });
  const H = places.reduce((m, p) => Math.max(m, p.y + p.h), 0);
  return { places, H, vide: places.reduce((s, p) => s + p.vide, 0) };
}
function cartoPoids(p) { return p.bloc ? p.lignes.length : (p.total || p.lignes.length); }
// Agrandit chaque pièce vers la droite puis vers le bas jusqu'à la pièce voisine (ou au bord) : plus aucun vide dans le rectangle.
function cartoCombler(places, W, H) {
  const chevauche = (a0, a1, b0, b1) => a0 < b1 - 0.01 && b0 < a1 - 0.01;
  for (let passe = 0; passe < 2; passe++) {
    places.slice().sort((a, b) => a.x - b.x || a.y - b.y).forEach(p => {
      let limite = W;
      places.forEach(q => { if (q !== p && q.x >= p.x + p.w - 0.01 && chevauche(p.y, p.y + p.h, q.y, q.y + q.h)) limite = Math.min(limite, q.x); });
      p.w = Math.max(p.w, limite - p.x);
    });
    places.slice().sort((a, b) => a.y - b.y || a.x - b.x).forEach(p => {
      let limite = H;
      places.forEach(q => { if (q !== p && q.y >= p.y + p.h - 0.01 && chevauche(p.x, p.x + p.w, q.x, q.x + q.w)) limite = Math.min(limite, q.y); });
      p.h = Math.max(p.h, limite - p.y);
    });
  }
  // les tuiles réduites s'ajustent aussi vers la gauche et vers le haut jusqu'aux blocs voisins
  places.filter(p => p.forme && p.forme.reduite).forEach(p => {
    let g = 0, h = 0;
    places.forEach(q => { if (q !== p && q.x + q.w <= p.x + 0.01 && chevauche(p.y, p.y + p.h, q.y, q.y + q.h)) g = Math.max(g, q.x + q.w); });
    p.w += p.x - g; p.x = g;
    places.forEach(q => { if (q !== p && q.y + q.h <= p.y + 0.01 && chevauche(p.x, p.x + p.w, q.x, q.x + q.w)) h = Math.max(h, q.y + q.h); });
    p.h += p.y - h; p.y = h;
  });
}
// Arbre des boîtes : pour le regroupement par organisation, « SG/DEPAFI » est une boîte DEPAFI imbriquée dans la boîte SG.
function cartoConstruireArbre(lignes, groupe) {
  const racines = new Map();
  const nouveau = (cle, nom, profondeur) => ({ cle, nom, profondeur, lignes: [], enfants: new Map() });
  lignes.forEach(l => groupe.cles(l).forEach(k => {
    const segments = cartoGroupe === "organisation" && !CARTO_SANS.has(k) ? String(k).split("/").map(s => s.trim()).filter(Boolean) : [k];
    let niveau = racines, noeud = null, chemin = [];
    (segments.length ? segments : [k]).forEach((seg, i) => {
      chemin.push(seg);
      const cle = chemin.join("/");
      if (!niveau.has(cle)) { const nn = nouveau(cle, seg, i); nn.racine = segments[0]; niveau.set(cle, nn); }
      noeud = niveau.get(cle); niveau = noeud.enfants;
    });
    noeud.lignes.push(l);
  }));
  const ordreStatut = new Map(STATUTS.map((s, i) => [s.nom, i]));
  const finaliser = (m) => [...m.values()].map(n => {
    n.lignes.sort((a, b) => ((ordreStatut.get(a.Statut) ?? 99) - (ordreStatut.get(b.Statut) ?? 99)) || a.id - b.id);
    n.enfants = finaliser(n.enfants);
    n.total = n.lignes.length + n.enfants.reduce((s, e) => s + e.total, 0);
    n.nbBoites = 1 + n.enfants.reduce((s, e) => s + e.nbBoites, 0);
    return n;
  }).sort((a, b) => b.total - a.total || String(a.cle).localeCompare(String(b.cle), "fr"));
  return finaliser(racines);
}
function cartoHtmlCartes(lignes, cle, cols, ox, oy) {
  const U = CARTO_LARGEUR_CARTE + CARTO_ECART, V = CARTO_HAUTEUR_CARTE + CARTO_ECART;
  return lignes.map((l, i) => {
    const cx = ox + (i % cols) * U, cy = oy + Math.floor(i / cols) * V;
    const dem = personnesTexte(l.Sponsor) || "";
    const infoBulle = refDemande(l.id) + " — " + (l.Titre || "") + "\nStatut : " + normaliserStatut(l.Statut) + (dem ? "\nDemandeur : " + dem : "") + (l.Organisation ? "\nOrganisation : " + l.Organisation : "") + (l.Porteurs ? "\nPorteur : " + l.Porteurs : "") + (l.Priorite ? "\nPriorité : " + l.Priorite : "") + "\n(glisser vers une autre boîte pour modifier)";
    const geo = "left:" + cx + "px;top:" + cy + "px;width:" + CARTO_LARGEUR_CARTE + "px;height:" + CARTO_HAUTEUR_CARTE + "px;";
    const attrs = "draggable='true' data-id='" + l.id + "' data-cle=\"" + escapeHtml(String(cle)) + "\" title=\"" + escapeHtml(infoBulle) + "\" style='" + geo + "'";
    if (cartoCompact) return "<div class='carto-carte carto-carte-mini' " + attrs + ">" + escapeHtml(String(l.id)) + "</div>";
    return "<div class='carto-carte' " + attrs + ">" +
      "<div class='carto-carte-ref'>" + "<span class='carto-carte-refid'>" + escapeHtml(refDemande(l.id)) + "</span>" + (l.Organisation ? "<span class='carto-carte-org'><bdi dir='ltr'>" + escapeHtml(l.Organisation) + "</bdi></span>" : "") + "</div>" + // v0.279 : organisation tronquée au début (…) pour garder la fin // v0.278 : organisation à la place de la priorité (la priorité reste dans l'infobulle)
      "<div class='carto-carte-titre'>" + escapeHtml(l.Titre || "Sans titre") + "</div>" +
      "<div class='carto-carte-dem'>" + (dem ? "👤 " + escapeHtml(dem) : "") + "</div></div>";
  }).join("");
}
// Couleurs d'une boîte : une teinte par boîte de premier niveau, barre de titre foncée, de plus en plus claire avec la profondeur.
function cartoCouleurBoite(p) {
  if (cartoGroupe === "statut") { const c = COULEURS_STATUT[p.cle] || { fond: "#eef0f4", texte: "#374151" }; return { fond: c.fond, bord: c.texte + "88", barre: c.fond, texte: c.texte }; }
  const h = cartoTeinte(p.racine || p.cle), d = p.profondeur || 0, L = Math.min(26 + d * 12, 66), F = Math.max(97 - d * 7, 78);
  return { fond: "hsl(" + h + ",72%," + F + "%)", bord: "hsl(" + h + ",58%," + Math.max(L - 6, 20) + "%)", barre: "hsl(" + h + ",62%," + L + "%)", texte: L <= 52 ? "#fff" : "#1f2937" };
}
// Dessine une pièce dans son parent (coordonnées relatives au parent) ; x, y, w, h = taille extérieure, gouttière comprise.
function cartoHtmlPiece(p, forme, x, y, w, h) {
  const U = CARTO_LARGEUR_CARTE + CARTO_ECART, g = CARTO_GOUTTIERE / 2;
  const bx = x + g, by = y + g, bw = w - CARTO_GOUTTIERE, bh = h - CARTO_GOUTTIERE;
  if (p.bloc) return cartoHtmlCartes(p.lignes, p.cleBloc, Math.min(p.lignes.length, Math.max(forme.c, Math.floor((bw + CARTO_ECART) / U))), bx, by);
  const couleur = cartoCouleurBoite(p);
  const orgModif = cartoGroupe === "organisation" && !CARTO_SANS.has(p.cle), reduite = cartoEstReduite(p);
  let html = "<div class='carto-boite" + (reduite ? " carto-reduite" : "") + "' data-cle=\"" + escapeHtml(String(p.cle)) + "\" style='left:" + bx.toFixed(1) + "px;top:" + by.toFixed(1) + "px;width:" + bw.toFixed(1) + "px;height:" + bh.toFixed(1) + "px;background:" + couleur.fond + ";border-width:2px;border-color:" + couleur.bord + ";'>" +
    "<div class='carto-boite-titre" + (orgModif ? " carto-titre-modifiable" : "") + "'" + (orgModif ? " draggable='true'" : "") + " style='background:" + couleur.barre + ";color:" + couleur.texte + ";height:" + CARTO_ENTETE + "px;' title=\"" + escapeHtml((cartoGroupe === "organisation" && significationSigle(p.nom) ? p.nom + " — " + significationSigle(p.nom) + "\n" : "") + String(p.cle)) + (orgModif ? "\n(cliquer pour renommer · glisser vers une autre boîte pour l'y placer)" : "") + "\"><button type='button' class='carto-toggle' title='" + (reduite ? "Agrandir" : "Réduire") + " cette boîte'>" + (reduite ? "▸" : "▾") + "</button><span class='carto-boite-nom'>" + escapeHtml(String(p.nom)) + "</span>" + "<span class='carto-boite-nb'>" + p.total + "</span></div>";
  if (reduite) html += "<div class='carto-reduite-nb' style='color:#1f2937;'><span class='carto-boite-nb'>" + p.total + "</span></div>";
  else if (!p.enfants.length) html += cartoHtmlCartes(p.lignes, p.cle, Math.min(p.lignes.length, Math.max(forme.c, Math.floor((bw - 2 * CARTO_PAD + CARTO_ECART) / U))), CARTO_PAD, CARTO_ENTETE + CARTO_PAD);
  else {
    const iw = bw - 2 * CARTO_PAD, ih = bh - CARTO_ENTETE - 2 * CARTO_PAD;
    const places = forme.interne.places.map(q => Object.assign({}, q));
    cartoCombler(places, iw, ih);
    places.forEach(q => {
      if (q.b.bloc) q.b.cleBloc = p.cle;
      html += cartoHtmlPiece(q.b, q.forme, CARTO_PAD + q.x, CARTO_ENTETE + CARTO_PAD + q.y, q.w, q.h);
    });
  }
  return html + "</div>";
}
function afficherCartographie() {
  const zone = document.getElementById("carto-zone");
  if (!zone) return;
  cartoAppliquerMode();
  const groupe = CARTO_GROUPES[cartoGroupe] || CARTO_GROUPES.statut;
  const lignes = cartoLignesFiltrees();
  const racines = cartoConstruireArbre(lignes, groupe);
  const info = document.getElementById("carto-info");
  const nbCartes = racines.reduce((s, b) => s + b.total, 0);
  const nbBoites = racines.reduce((s, b) => s + b.nbBoites, 0);
  if (info) info.textContent = lignes.length + " demande" + (lignes.length > 1 ? "s" : "") + " · " + nbBoites + " boîte" + (nbBoites > 1 ? "s" : "") +
    (groupe.multiple && nbCartes !== lignes.length ? " · une demande apparaît dans chacune de ses boîtes (" + nbCartes + " cartes)" : "") +
    (cartoGroupe === "organisation" && racines.some(r => r.enfants.length) ? " · « SG/DEPAFI » = boîte DEPAFI dans la boîte SG" : "");
  if (!racines.length) { cartoAfficherMouvement(); zone.style.height = "auto"; zone.innerHTML = "<div style='color:#777;padding:12px;'>Aucune demande avec ces filtres.</div>"; return; }
  const W = Math.max(zone.clientWidth, 2 * (CARTO_LARGEUR_CARTE + CARTO_PAD * 2 + CARTO_GOUTTIERE));
  racines.forEach(function purge(n) { n.cache = null; n.enfants.forEach(purge); });
  const essais = [cartoEmballer(racines, W, false), cartoEmballer(racines, W, true),
    cartoEmballer(racines.slice().reverse(), W, false)].filter(e => e.places.length === racines.length);
  const emb = essais.sort((a, b) => a.H - b.H || a.vide - b.vide)[0];
  const H = Math.ceil(emb.H);
  cartoCombler(emb.places, W, H);
  zone.style.height = H + "px";
  zone.innerHTML = emb.places.map(q => cartoHtmlPiece(q.b, q.forme, q.x, q.y, q.w, q.h)).join("");
  cartoAfficherMouvement();
}
// Renommage d'une organisation depuis sa boîte : le segment est remplacé dans toutes les demandes dont l'organisation commence par le chemin de la boîte.
function editerNomOrganisationCartographie(boite) {
  if (!boite) return;
  const chemin = boite.getAttribute("data-cle"), nom = boite.querySelector(".carto-boite-nom");
  if (!nom || nom.querySelector("input")) return;
  const segs = chemin.split("/"), ancien = segs[segs.length - 1];
  const nb = lignesEmergence.filter(l => cartoOrgSousChemin(l, segs)).length;
  nom.innerHTML = "";
  const titre = boite.querySelector(":scope > .carto-boite-titre"); if (titre) titre.removeAttribute("draggable");
  const input = document.createElement("input");
  input.type = "text"; input.value = ancien; input.className = "carto-renommer-input";
  input.title = "Entrée pour valider (" + nb + " demande(s) concernée(s), toutes demandes confondues), Échap pour annuler";
  nom.appendChild(input); input.focus(); input.select();
  let fini = false;
  const finir = (ok) => {
    if (fini) return; fini = true;
    if (ok && input.value.trim() && input.value.trim() !== ancien) renommerOrganisationCartographie(chemin, input.value);
    else afficherCartographie();
  };
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); finir(true); } else if (e.key === "Escape") finir(false); });
  input.addEventListener("blur", () => finir(true));
  input.addEventListener("click", (e) => e.stopPropagation());
}
function cartoSegmentsOrg(l) { return String((l && l.Organisation) || "").split("/").map(s => s.trim()).filter(Boolean); }
function cartoOrgSousChemin(l, segs) { const s = cartoSegmentsOrg(l); return s.length >= segs.length && segs.every((x, i) => s[i] === x); }
// Remplace, dans toutes les demandes, le préfixe d'organisation « chemin » par « nouveauChemin » (les segments suivants sont conservés).
async function changerCheminOrganisation(chemin, nouveauChemin) {
  const segs = chemin.split("/"), nouv = nouveauChemin.split("/");
  if (nouveauChemin === chemin) { afficherCartographie(); return; }
  const actions = lignesEmergence.filter(l => cartoOrgSousChemin(l, segs))
    .map(l => ["UpdateRecord", TABLE_PRINCIPALE, l.id, { Organisation: nouv.concat(cartoSegmentsOrg(l).slice(segs.length)).join("/") }]);
  if (!actions.length) { afficherCartographie(); return; }
  try {
    await appliquerActions(actions);
    await rechargerEmergenceEtRafraichir(null);
    afficherCartographie();
    const info = document.getElementById("carto-info");
    if (info) info.textContent = "« " + chemin + " » devient « " + nouveauChemin + " » : " + actions.length + " demande" + (actions.length > 1 ? "s" : "") + " mise" + (actions.length > 1 ? "s" : "") + " à jour.";
  } catch (err) { alert("Modification impossible : " + err.message); afficherCartographie(); }
}
async function renommerOrganisationCartographie(chemin, saisie) {
  const nouveau = saisie.split("/").map(s => s.trim()).filter(Boolean).join("/");
  if (!nouveau) { alert("Le nom de l'organisation ne peut pas être vide."); afficherCartographie(); return; }
  const parent = chemin.split("/").slice(0, -1);
  await changerCheminOrganisation(chemin, parent.concat([nouveau]).join("/"));
}
// Déplacer une boîte dans une autre (ou à la racine si cible vide) : DGEF glissée dans SG => SG/DGEF dans toutes ses demandes.
async function deplacerBoiteOrganisation(chemin, cible, annulation) {
  const dernier = chemin.split("/").pop();
  const nouveau = (cible ? cible + "/" : "") + dernier, parent = chemin.split("/").slice(0, -1).join("/");
  if (!annulation) cartoMouvement = { libelle: "Boîte « " + dernier + " »", depart: parent, arrivee: nouveau, groupe: cartoGroupe, defiler: true,
    annuler: () => changerCheminOrganisation(nouveau, chemin), texteDepart: parent ? "« " + parent + " »" : "la racine", texteArrivee: "« " + nouveau + " »" };
  await changerCheminOrganisation(chemin, nouveau);
}
// Glisser-déposer : applique à la demande la valeur de la boîte cible (en retirant celle de la boîte d'origine pour les listes).
async function deplacerCarteCartographie(id, source, cible, annulation) {
  if (source === cible) return;
  const l = lignesEmergence.find(x => x.id === id);
  if (!l) return;
  const sans = CARTO_SANS.has(cible);
  const maj = (champs) => appliquerActions([["UpdateRecord", TABLE_PRINCIPALE, id, champs]]);
  try {
    if (cartoGroupe === "statut") { if (sans) return; await maj({ Statut: cible }); }
    else if (cartoGroupe === "porteur") await maj({ Porteurs: sans ? null : cible });
    else if (cartoGroupe === "organisation") await maj({ Organisation: sans ? null : cible });
    else if (cartoGroupe === "priorite") await maj({ Priorite: sans ? null : cible });
    else if (cartoGroupe === "demandeur") {
      const acteur = sans ? null : acteursTriesParNom.find(a => a.label === cible);
      if (!sans && !acteur) { alert("Aucun acteur ne correspond à « " + cible + " »."); return; }
      await maj({ Sponsor: acteur ? acteur.id : 0 });
    } else {
      const lire = { douleur: typologiesDeLigne, tag: tagsDeLigne, os: osDeLigne }[cartoGroupe];
      const ecrire = { douleur: enregistrerTypologie, tag: enregistrerTags, os: enregistrerOs }[cartoGroupe];
      let valeurs = lire(l).filter(v => v !== source);
      if (!sans && !valeurs.includes(cible)) valeurs = valeurs.concat([cible]);
      await ecrire(id, valeurs);
    }
    if (annulation) cartoMouvement = null;
    else cartoMouvement = { libelle: refDemande(id) + " — " + String(l.Titre || "").substring(0, 50), id, depart: source, arrivee: cible, groupe: cartoGroupe, defiler: true,
      annuler: () => deplacerCarteCartographie(id, cible, source, true), texteDepart: "« " + source + " »", texteArrivee: "« " + cible + " »" };
    await rechargerEmergenceEtRafraichir(null);
    afficherCartographie();
  } catch (err) { alert("Déplacement impossible : " + err.message); }
}
// Met en évidence le départ (orange) et l'arrivée (vert) du dernier déplacement, avec un bandeau pour les retrouver ou annuler.
function cartoAfficherMouvement() {
  const zone = document.getElementById("carto-zone"), ban = document.getElementById("carto-mouvement");
  if (!zone || !ban) return;
  zone.querySelectorAll(".carto-depart, .carto-arrivee, .carto-carte-deplacee").forEach(x => { x.classList.remove("carto-depart", "carto-arrivee", "carto-carte-deplacee"); x.removeAttribute("data-mv"); });
  const m = cartoMouvement;
  if (!m || m.groupe !== cartoGroupe) { cartoMouvement = null; ban.style.display = "none"; ban.innerHTML = ""; return; }
  const boite = (cle) => cle === "" ? null : zone.querySelector(".carto-boite[data-cle=\"" + String(cle).replace(/\\/g, "\\\\").replace(/"/g, "\\\"") + "\"]");
  const bd = boite(m.depart), ba = boite(m.arrivee);
  if (bd) { bd.classList.add("carto-depart"); bd.setAttribute("data-mv", "DÉPART"); }
  if (ba) { ba.classList.add("carto-arrivee"); ba.setAttribute("data-mv", "ARRIVÉE"); }
  if (m.id) { const c = zone.querySelector(".carto-carte[data-id=\"" + m.id + "\"][data-cle=\"" + String(m.arrivee).replace(/"/g, "\\\"") + "\"]"); if (c) c.classList.add("carto-carte-deplacee"); }
  ban.style.display = "";
  ban.innerHTML = "<b>↔ " + escapeHtml(m.libelle) + "</b> déplacé : <span class='mv-depart'>départ " + escapeHtml(m.texteDepart) + (bd ? "" : " (boîte vidée)") + "</span> ➜ <span class='mv-arrivee'>arrivée " + escapeHtml(m.texteArrivee) + "</span> " +
    (bd ? "<button type='button' id='mv-voir-depart'>Voir le départ</button>" : "") + (ba ? "<button type='button' id='mv-voir-arrivee'>Voir l'arrivée</button>" : "") +
    "<button type='button' id='mv-annuler'>↩ Annuler</button><button type='button' id='mv-fermer' title='Masquer'>✕</button>";
  const aller = (el) => { if (el) el.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" }); };
  const b1 = document.getElementById("mv-voir-depart"); if (b1) b1.addEventListener("click", () => aller(bd));
  const b2 = document.getElementById("mv-voir-arrivee"); if (b2) b2.addEventListener("click", () => aller(ba));
  document.getElementById("mv-annuler").addEventListener("click", async () => { const f = m.annuler; cartoMouvement = null; if (f) await f(); });
  document.getElementById("mv-fermer").addEventListener("click", () => { cartoMouvement = null; cartoAfficherMouvement(); });
  if (m.defiler) { m.defiler = false; aller(ba || bd); }
}
// Export PDF de la cartographie (v0.276) : les boîtes et cartes affichées sont redessinées en vectoriel d'après leur position à l'écran, sur une page A3 qui s'adapte à la forme de la cartographie.
function couleurCssVersHex(css) {
  const m = /rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:[ ,\/]+([\d.]+%?))?\s*\)/.exec(css || ""); if (!m) return null;
  let a = m[4] === undefined ? 1 : (String(m[4]).endsWith("%") ? parseFloat(m[4]) / 100 : parseFloat(m[4]));
  const c = [m[1], m[2], m[3]].map(v => Math.round(255 - (255 - parseFloat(v)) * a));
  return "#" + c.map(v => Math.max(0, Math.min(255, v)).toString(16).padStart(2, "0")).join("");
}
function construirePdfCartographie() {
  const zone = document.getElementById("carto-zone"); if (!zone || !zone.querySelector(".carto-boite, .carto-carte")) throw new Error("Rien à exporter : cartographie vide.");
  const zr = zone.getBoundingClientRect(), zW = Math.max(zone.scrollWidth, zr.width), zH = Math.max(zone.scrollHeight, zr.height);
  const paysage = zW >= zH, PW = paysage ? 1191 : 842, PH = paysage ? 842 : 1191, M = 24, ENTETE = 52;
  const pdf = creerEcrivainPdf(PW, PH), s = Math.min((PW - 2 * M) / zW, (PH - 2 * M - ENTETE) / zH), ox = M + ((PW - 2 * M) - zW * s) / 2, oy = M + ENTETE;
  const d = new Date(), dateTexte = String(d.getDate()).padStart(2, "0") + "/" + String(d.getMonth() + 1).padStart(2, "0") + "/" + d.getFullYear();
  pdf.nouvellePage();
  pdf.rect(0, 0, PW, 40, { fill: "#0f5f5a" });
  pdf.texte(M, 26, "Émergence — Cartographie (par " + ((CARTO_GROUPES[cartoGroupe] || {}).libelle || cartoGroupe).toLowerCase() + ")", { taille: 16, gras: true, couleur: "#ffffff" });
  pdf.texte(PW - M, 17, "Édité le " + dateTexte, { taille: 9, couleur: "#d1fae5", align: "right" });
  const info = (document.getElementById("carto-info") || {}).textContent || ""; if (info) pdf.texte(PW - M, 31, info.replace(/«|»/g, '"').slice(0, 140), { taille: 7.5, couleur: "#d1fae5", align: "right" });
  const rel = (el) => { const r = el.getBoundingClientRect(); return { x: ox + (r.left - zr.left) * s, y: oy + (r.top - zr.top) * s, w: r.width * s, h: r.height * s }; };
  const taille = (el, min) => Math.max(min || 3, parseFloat(getComputedStyle(el).fontSize) * s);
  const TXT = (el) => String(el.textContent || "").replace(/\s+/g, " ").trim();
  zone.querySelectorAll(".carto-boite, .carto-carte").forEach(el => {
    const r = rel(el), cs = getComputedStyle(el);
    if (el.classList.contains("carto-boite")) {
      const bord = couleurCssVersHex(cs.borderTopColor) || "#999999", fond = couleurCssVersHex(cs.backgroundColor) || "#f3f4f6";
      pdf.rect(r.x, r.y, r.w, r.h, { fill: fond, stroke: bord, lw: Math.max(0.5, 2 * s) });
      const titre = el.querySelector(":scope > .carto-boite-titre");
      if (titre) {
        const t = rel(titre), cb = couleurCssVersHex(getComputedStyle(titre).backgroundColor) || bord, ct = couleurCssVersHex(getComputedStyle(titre).color) || "#1f2937";
        pdf.rect(t.x, t.y, t.w, t.h, { fill: cb });
        const nom = titre.querySelector(".carto-boite-nom"), nb = titre.querySelector(".carto-boite-nb"), tz = taille(nom || titre, 4);
        const wNb = nb ? pdf.largeurTexte(TXT(nb), tz, true) + 8 * s : 0;
        if (nb) { pdf.rect(t.x + t.w - wNb - 3 * s, t.y + t.h * 0.18, wNb, t.h * 0.64, { fill: "#ffffff" }); pdf.texte(t.x + t.w - wNb / 2 - 3 * s, t.y + t.h * 0.68, TXT(nb), { taille: tz, gras: true, couleur: "#1f2937", align: "center" }); }
        if (nom) pdf.texte(t.x + 6 * s, t.y + t.h * 0.7, pdf.decouper(TXT(nom), Math.max(10, t.w - wNb - 14 * s), tz, true, 1)[0] || "", { taille: tz, gras: true, couleur: ct });
      }
      const rn = el.querySelector(":scope > .carto-reduite-nb");
      if (rn) pdf.texte(r.x + r.w / 2, r.y + r.h * 0.72, TXT(rn), { taille: Math.max(5, taille(rn, 5)), gras: true, couleur: "#1f2937", align: "center" });
    } else {
      pdf.rect(r.x, r.y, r.w, r.h, { fill: "#ffffff", stroke: "#9aa5b4", lw: Math.max(0.3, s) });
      if (el.classList.contains("carto-carte-mini")) { pdf.texte(r.x + r.w / 2, r.y + r.h * 0.68, TXT(el), { taille: Math.max(4, taille(el, 4)), gras: true, align: "center" }); return; }
      const ref = el.querySelector(".carto-carte-ref"), tit = el.querySelector(".carto-carte-titre"), dem = el.querySelector(".carto-carte-dem");
      if (ref) {
        const q = rel(ref), tz = taille(ref), rid = TXT(ref.querySelector(".carto-carte-refid")), org = TXT(ref.querySelector(".carto-carte-org") || "");
        let o = org; const pref = rid + (o ? " · " : ""); // organisation tronquée au début, comme à l'écran
        while (o.length > 1 && pdf.largeurTexte(pref + (o === org ? o : "..." + o), tz, true) > q.w) o = o.slice(1);
        pdf.texte(q.x, q.y + q.h * 0.8, pref + (o === org ? o : "..." + o), { taille: tz, gras: true, couleur: "#0f5f5a" });
      }
      if (tit) { const q = rel(tit), tz = taille(tit), n = Math.max(1, Math.floor(q.h / (tz * 1.2))); pdf.decouper(TXT(tit), q.w, tz, true, n).forEach((l, k) => pdf.texte(q.x, q.y + tz * 0.95 + k * tz * 1.2, l, { taille: tz, gras: true })); }
      if (dem && TXT(dem)) { const q = rel(dem); pdf.texte(q.x, q.y + q.h * 0.8, pdf.decouper(TXT(dem).replace(/^\S*\s/, "Dem. "), q.w, taille(dem), false, 1)[0] || "", { taille: taille(dem), couleur: "#4b5563" }); }
    }
  });
  pdf.ligne(M, PH - 22, PW - M, PH - 22, { couleur: "#d9dee7" });
  pdf.texte(M, PH - 11, "Équipe Émergence", { taille: 7.5, couleur: "#6b7280" });
  return pdf;
}
function exporterPdfCartographie() {
  const msg = document.getElementById("carto-pdf-msg");
  try { const o = construirePdfCartographie().finir("Émergence — Cartographie"); telechargerBlob(new Blob([o], { type: "application/pdf" }), "cartographie_emergence_" + new Date().toISOString().slice(0, 10) + ".pdf"); if (msg) msg.textContent = "✅ PDF généré"; }
  catch (e) { console.error("Export PDF cartographie :", e); if (msg) msg.textContent = "⚠️ " + e.message; }
  if (msg) setTimeout(() => { msg.textContent = ""; }, 3500);
}
function initialiserCartographie() {
  const sel = document.getElementById("carto-groupe");
  if (!sel || sel.options.length) return;
  sel.innerHTML = Object.entries(CARTO_GROUPES).map(([k, g]) => "<option value='" + k + "'>" + escapeHtml(g.libelle) + "</option>").join("");
  sel.value = cartoGroupe;
  sel.addEventListener("change", () => { cartoGroupe = sel.value; cartoMouvement = null; afficherCartographie(); });
  document.getElementById("carto-pdf").addEventListener("click", exporterPdfCartographie);
  document.getElementById("carto-compact").addEventListener("change", (e) => { cartoCompact = e.target.checked; afficherCartographie(); });
  majLegendePriorites();
  const rech = document.getElementById("carto-recherche");
  rech.addEventListener("input", () => { cartoTexte = rech.value; afficherCartographie(); });
  document.getElementById("carto-archivees").addEventListener("change", (e) => { cartoArchivees = e.target.value; afficherCartographie(); });
  const dDeb = document.getElementById("carto-modif-debut"), dFin = document.getElementById("carto-modif-fin");
  const majDates = () => { cartoModifDebut = dDeb.value; cartoModifFin = dFin.value; afficherCartographie(); };
  dDeb.addEventListener("change", majDates); dFin.addEventListener("change", majDates);
  document.getElementById("carto-modif-raz").addEventListener("click", () => { dDeb.value = ""; dFin.value = ""; majDates(); });
  const zone = document.getElementById("carto-zone");
  const nettoyer = () => zone.querySelectorAll(".carto-glisse, .carto-cible").forEach(x => x.classList.remove("carto-glisse", "carto-cible"));
  let boiteGlissee = null; // chemin de l'organisation dont la boîte est en cours de déplacement
  const cibleBoiteValide = (cle) => !!boiteGlissee && !CARTO_SANS.has(cle) && cle !== boiteGlissee && !cle.startsWith(boiteGlissee + "/");
  zone.addEventListener("dragstart", (e) => {
    const t = e.target.closest && e.target.closest(".carto-titre-modifiable");
    if (t) {
      boiteGlissee = t.closest(".carto-boite").getAttribute("data-cle");
      e.dataTransfer.setData("text/plain", JSON.stringify({ boite: boiteGlissee }));
      e.dataTransfer.effectAllowed = "move";
      t.closest(".carto-boite").classList.add("carto-glisse");
      return;
    }
    const c = e.target.closest && e.target.closest(".carto-carte");
    if (!c) return;
    e.dataTransfer.setData("text/plain", JSON.stringify({ id: Number(c.getAttribute("data-id")), cle: c.getAttribute("data-cle") }));
    e.dataTransfer.effectAllowed = "move";
    c.classList.add("carto-glisse");
  });
  zone.addEventListener("dragend", () => { boiteGlissee = null; nettoyer(); });
  zone.addEventListener("dragover", (e) => {
    const bte = e.target.closest && e.target.closest(".carto-boite");
    if (boiteGlissee) {
      // déplacement d'une boîte : sur une autre boîte = l'y placer ; sur le fond = la remonter à la racine
      if (bte && !cibleBoiteValide(bte.getAttribute("data-cle"))) { zone.querySelectorAll(".carto-cible").forEach(x => x.classList.remove("carto-cible")); return; }
      e.preventDefault(); e.dataTransfer.dropEffect = "move";
      zone.querySelectorAll(".carto-cible").forEach(x => { if (x !== bte) x.classList.remove("carto-cible"); });
      if (bte) bte.classList.add("carto-cible");
      return;
    }
    if (!bte) return;
    e.preventDefault(); e.dataTransfer.dropEffect = "move";
    zone.querySelectorAll(".carto-cible").forEach(x => { if (x !== bte) x.classList.remove("carto-cible"); });
    bte.classList.add("carto-cible");
  });
  zone.addEventListener("drop", (e) => {
    const bte = e.target.closest && e.target.closest(".carto-boite");
    let d; try { d = JSON.parse(e.dataTransfer.getData("text/plain")); } catch (x) { d = null; }
    if (d && d.boite) {
      e.preventDefault(); boiteGlissee = null; nettoyer();
      const cible = bte ? bte.getAttribute("data-cle") : "";
      if (bte && (CARTO_SANS.has(cible) || cible === d.boite || cible.startsWith(d.boite + "/"))) return;
      deplacerBoiteOrganisation(d.boite, cible);
      return;
    }
    if (!bte) return;
    e.preventDefault();
    nettoyer();
    if (d && d.id) deplacerCarteCartographie(d.id, d.cle, bte.getAttribute("data-cle"));
  });
  zone.addEventListener("click", (e) => {
    if (e.target.closest(".carto-boite-titre input")) return;
    const tg = e.target.closest(".carto-toggle");
    if (tg) {
      const cle = cartoGroupe + "|" + tg.closest(".carto-boite").getAttribute("data-cle");
      if (cartoReduites.has(cle)) cartoReduites.delete(cle); else cartoReduites.add(cle);
      afficherCartographie();
      return;
    }
    const tt = e.target.closest(".carto-titre-modifiable");
    if (tt) { editerNomOrganisationCartographie(tt.closest(".carto-boite")); return; }
    const c = e.target.closest(".carto-carte");
    if (c) { basculerVue("demandes"); selectionnerLigne(Number(c.getAttribute("data-id"))); }
  });
  document.getElementById("carto-statuts-liste").addEventListener("change", (e) => {
    const cb = e.target; if (!cb.classList.contains("carto-statut-cb")) return;
    if (cb.checked) cartoStatutsAffiches().add(cb.value); else cartoStatutsAffiches().delete(cb.value);
    afficherCartographie();
  });
  let t = null;
  window.addEventListener("resize", () => { clearTimeout(t); t = setTimeout(() => { if (sousOngletReporting === "cartographie") afficherCartographie(); }, 150); });
}
function rendreStatutsCartographie() {
  const el = document.getElementById("carto-statuts-liste");
  if (!el) return;
  const sel = cartoStatutsAffiches();
  el.innerHTML = STATUTS.map(s => "<label class='dr-statut'><input type='checkbox' class='carto-statut-cb' value=\"" + escapeHtml(s.nom) + "\"" + (sel.has(s.nom) ? " checked" : "") + "> " + badgeStatut(s.nom) + "</label>").join(" ");
}

// --- Graphiques de synthèse (sous-onglets Aujourd'hui et Évolution) ---

// Lundi 00:00 (UTC) de la semaine contenant l'epoch (secondes) donné.
function lundiDeSemaineEpoch(epochSecondes) {
  const d = new Date(epochSecondes * 1000);
  const jourSemaine = d.getUTCDay(); // 0 = dimanche, 1 = lundi, ...
  const decalage = jourSemaine === 0 ? 6 : jourSemaine - 1;
  const lundi = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - decalage);
  return Math.floor(lundi / 1000);
}

function libelleSemaine(epochLundi) {
  const d = new Date(epochLundi * 1000);
  return String(d.getUTCDate()).padStart(2, "0") + "/" + String(d.getUTCMonth() + 1).padStart(2, "0");
}

const UNE_SEMAINE_SECONDES = 7 * 24 * 3600;
const NB_SEMAINES_MAX_GRAPHIQUE = 26; // fenêtre glissante pour garder le graphique lisible

// Calcule la fenêtre (continue, sans trou) de semaines à afficher sur le graphique
// hebdomadaire : toutes les semaines concernées par des données, mais toujours en gardant
// la semaine en cours dans la fenêtre (pour que la ligne "Aujourd'hui" soit toujours
// affichable), le tout limité à NB_SEMAINES_MAX_GRAPHIQUE semaines.
function calculerFenetreSemaines(semainesAvecDonnees, semaineAujourdhui) {
  let debut, fin;
  if (semainesAvecDonnees.length === 0) {
    debut = semaineAujourdhui;
    fin = semaineAujourdhui;
  } else {
    debut = Math.min(semainesAvecDonnees[0], semaineAujourdhui);
    fin = Math.max(semainesAvecDonnees[semainesAvecDonnees.length - 1], semaineAujourdhui);
  }
  const nbSemaines = Math.round((fin - debut) / UNE_SEMAINE_SECONDES) + 1;
  if (nbSemaines > NB_SEMAINES_MAX_GRAPHIQUE) {
    // Fenêtre de NB_SEMAINES_MAX_GRAPHIQUE semaines, centrée autant que possible sur la
    // semaine en cours, sans jamais déborder des bornes [debut, fin] d'origine.
    let nouveauDebut = semaineAujourdhui - Math.floor(NB_SEMAINES_MAX_GRAPHIQUE / 2) * UNE_SEMAINE_SECONDES;
    let nouveauFin = nouveauDebut + (NB_SEMAINES_MAX_GRAPHIQUE - 1) * UNE_SEMAINE_SECONDES;
    if (nouveauDebut < debut) { nouveauDebut = debut; nouveauFin = debut + (NB_SEMAINES_MAX_GRAPHIQUE - 1) * UNE_SEMAINE_SECONDES; }
    if (nouveauFin > fin) { nouveauFin = fin; nouveauDebut = fin - (NB_SEMAINES_MAX_GRAPHIQUE - 1) * UNE_SEMAINE_SECONDES; }
    debut = nouveauDebut;
    fin = nouveauFin;
  }
  const semaines = [];
  for (let s = debut; s <= fin; s += UNE_SEMAINE_SECONDES) semaines.push(s);
  return semaines;
}

function calculerDonneesActivite() {
  const semaineAujourdhui = lundiDeSemaineEpoch(Math.floor(Date.now() / 1000));

  // 1/ Nombre de demandes par statut (dans l'ordre d'affichage habituel des statuts).
  const statuts = Object.keys(COULEURS_STATUT);
  const comptagesStatuts = statuts.map(s => lignesEmergence.filter(l => l.Statut === s && !estArchivee(l)).length);
  const nbArchivees = lignesEmergence.filter(estArchivee).length;

  // 2/ Une seule barre par semaine (toutes les lignes RIDA, comme dans l'onglet Actions),
  // empilant : en bas, les lignes déjà faites cette semaine-là (Fait_le dans la semaine) ;
  // au-dessus, les lignes encore à faire prévues cette semaine-là (Pour_le dans la semaine,
  // Fait_le vide) — colorées selon que leur semaine est déjà passée (retard), en cours, ou
  // à venir par rapport à aujourd'hui.
  const faitesParSemaine = {};
  const nonFaitesParSemaine = {};
  ridaToutes.forEach(r => {
    if (typeof r.Fait_le === "number") {
      const s = lundiDeSemaineEpoch(r.Fait_le);
      faitesParSemaine[s] = (faitesParSemaine[s] || 0) + 1;
    } else if (typeof r.Pour_le === "number") {
      const s = lundiDeSemaineEpoch(r.Pour_le);
      nonFaitesParSemaine[s] = (nonFaitesParSemaine[s] || 0) + 1;
    }
  });
  const semainesAvecDonnees = [...new Set([...Object.keys(faitesParSemaine), ...Object.keys(nonFaitesParSemaine)])]
    .map(Number).sort((a, b) => a - b);
  const semaines = calculerFenetreSemaines(semainesAvecDonnees, semaineAujourdhui);
  const semainesLabels = semaines.map(libelleSemaine);
  const semainesFaites = semaines.map(s => faitesParSemaine[s] || 0);
  const semainesNonFaites = semaines.map(s => nonFaitesParSemaine[s] || 0);

  // 3/ Demandes « Nouveau » ou « Accompagnement » sans aucune ligne RIDA de type Action (A).
  const demandesSansAction = lignesEmergence.filter(l =>
    (l.Statut === NOM_STATUT.nouveau || l.Statut === NOM_STATUT.accompagnement) &&
    !ridaToutes.some(r => idDepuisRef(r.ID2) === l.id && r.RIDA === "A")
  ).length;

  // 4/ Nombre d'actions (RIDA de type "A") à faire, peu importe la date, par porteur —
  // en distinguant celles en retard (Pour_le dépassé, même définition que classeUrgenceAction)
  // de celles qui ne le sont pas (pas de date, ou date pas encore dépassée).
  const maintenantPorteurs = Math.floor(Date.now() / 1000);
  const parPorteurRetard = {};
  const parPorteurNonRetard = {};
  ridaToutes.forEach(r => {
    if (r.RIDA === "A" && !r.Fait_le) {
      const nom = (r.Porteur && String(r.Porteur).trim()) ? String(r.Porteur).trim() : "Non assigné";
      const enRetard = typeof r.Pour_le === "number" && r.Pour_le < maintenantPorteurs;
      if (enRetard) parPorteurRetard[nom] = (parPorteurRetard[nom] || 0) + 1;
      else parPorteurNonRetard[nom] = (parPorteurNonRetard[nom] || 0) + 1;
    }
  });
  const porteurs = Object.keys({ ...parPorteurRetard, ...parPorteurNonRetard })
    .sort((a, b) => {
      const totalA = (parPorteurRetard[a] || 0) + (parPorteurNonRetard[a] || 0);
      const totalB = (parPorteurRetard[b] || 0) + (parPorteurNonRetard[b] || 0);
      return totalB - totalA;
    });
  const comptagesPorteurs = porteurs.map(p => (parPorteurRetard[p] || 0) + (parPorteurNonRetard[p] || 0));
  const porteursRetard = porteurs.map(p => parPorteurRetard[p] || 0);
  const porteursNonRetard = porteurs.map(p => parPorteurNonRetard[p] || 0);

  return {
    statuts, comptagesStatuts, nbArchivees,
    semaines, semainesLabels, semainesFaites, semainesNonFaites, semaineAujourdhui,
    demandesSansAction,
    porteurs, comptagesPorteurs, porteursRetard, porteursNonRetard
  };
}

function echapperSvg(texte) {
  return String(texte == null ? "" : texte)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// Graphique en barres (une seule série), rendu en SVG inline, sans dépendance externe.
function construireGraphiqueBarresSimple(categories, valeurs, couleurs) {
  if (categories.length === 0) {
    return "<p style='font-size:12px;color:#888;margin:0;'>Aucune donnée disponible.</p>";
  }
  const largeurBarre = 46, espacement = 18, margeGauche = 34, margeBas = 36, margeHaut = 14;
  const hauteur = 190;
  const maxValeur = Math.max(1, ...valeurs);
  const largeur = margeGauche + categories.length * (largeurBarre + espacement) + espacement;
  const hauteurUtile = hauteur - margeHaut - margeBas;

  let svg = "<svg viewBox='0 0 " + largeur + " " + hauteur + "' width='" + largeur + "' height='" + hauteur + "' xmlns='http://www.w3.org/2000/svg'>";
  svg += "<line x1='" + margeGauche + "' y1='" + (hauteur - margeBas) + "' x2='" + largeur + "' y2='" + (hauteur - margeBas) + "' stroke='#ddd'/>";
  categories.forEach((cat, i) => {
    const v = valeurs[i];
    const h = Math.round((v / maxValeur) * hauteurUtile);
    const x = margeGauche + espacement + i * (largeurBarre + espacement);
    const y = hauteur - margeBas - h;
    svg += "<rect x='" + x + "' y='" + y + "' width='" + largeurBarre + "' height='" + h +
      "' rx='3' fill='" + (couleurs[i] || "#3b5bdb") + "'><title>" + echapperSvg(cat) + " : " + v + "</title></rect>";
    svg += "<text class='barre-svg-valeur' x='" + (x + largeurBarre / 2) + "' y='" + (y - 4) + "' text-anchor='middle'>" + v + "</text>";
    svg += "<text class='barre-svg-label' x='" + (x + largeurBarre / 2) + "' y='" + (hauteur - margeBas + 14) + "' text-anchor='middle'>" + echapperSvg(cat) + "</text>";
  });
  svg += "</svg>";
  return svg;
}

// Graphique en barres empilées à deux séries (une barre par catégorie : série du bas, puis
// série du haut), avec légende. Réutilisé pour "Actions à faire par porteur" (bas = à faire
// pas encore en retard, haut = en retard, en rouge).
function construireGraphiqueBarresEmpileesDeuxSeries(categories, serieBas, serieHaut, couleurBas, couleurHaut, labelBas, labelHaut) {
  if (categories.length === 0) {
    return "<p style='font-size:12px;color:#888;margin:0;'>Aucune donnée disponible.</p>";
  }
  const largeurBarre = 46, espacement = 18, margeGauche = 34, margeBas = 36, margeHaut = 30;
  const hauteur = 200;
  const maxValeur = Math.max(1, ...categories.map((_, i) => serieBas[i] + serieHaut[i]));
  const largeur = margeGauche + categories.length * (largeurBarre + espacement) + espacement;
  const hauteurUtile = hauteur - margeHaut - margeBas;

  let svg = "<svg viewBox='0 0 " + largeur + " " + hauteur + "' width='" + largeur + "' height='" + hauteur + "' xmlns='http://www.w3.org/2000/svg'>";
  const legende = [[labelBas, couleurBas], [labelHaut, couleurHaut]];
  let xLegende = margeGauche;
  legende.forEach(([nom, couleur]) => {
    svg += "<rect x='" + xLegende + "' y='4' width='10' height='10' fill='" + couleur + "'/>";
    svg += "<text class='barre-svg-legende' x='" + (xLegende + 14) + "' y='13'>" + echapperSvg(nom) + "</text>";
    xLegende += 14 + nom.length * 6 + 18;
  });
  svg += "<line x1='" + margeGauche + "' y1='" + (hauteur - margeBas) + "' x2='" + largeur + "' y2='" + (hauteur - margeBas) + "' stroke='#ddd'/>";

  categories.forEach((cat, i) => {
    const x = margeGauche + espacement + i * (largeurBarre + espacement);
    const vBas = serieBas[i], vHaut = serieHaut[i];
    const hBas = Math.round((vBas / maxValeur) * hauteurUtile);
    const hHaut = Math.round((vHaut / maxValeur) * hauteurUtile);
    const yBase = hauteur - margeBas;
    const yBasHaut = yBase - hBas;
    const yHautHaut = yBasHaut - hHaut;

    if (vBas > 0) {
      svg += "<rect x='" + x + "' y='" + yBasHaut + "' width='" + largeurBarre + "' height='" + hBas +
        "' rx='3' fill='" + couleurBas + "'><title>" + echapperSvg(cat) + " — " + echapperSvg(labelBas) + " : " + vBas + "</title></rect>";
    }
    if (vHaut > 0) {
      svg += "<rect x='" + x + "' y='" + yHautHaut + "' width='" + largeurBarre + "' height='" + hHaut +
        "' rx='3' fill='" + couleurHaut + "'><title>" + echapperSvg(cat) + " — " + echapperSvg(labelHaut) + " : " + vHaut + "</title></rect>";
    }
    const total = vBas + vHaut;
    if (total > 0) {
      svg += "<text class='barre-svg-valeur' x='" + (x + largeurBarre / 2) + "' y='" + (yHautHaut - 4) + "' text-anchor='middle'>" + total + "</text>";
    }
    svg += "<text class='barre-svg-label' x='" + (x + largeurBarre / 2) + "' y='" + (hauteur - margeBas + 14) + "' text-anchor='middle'>" + echapperSvg(cat) + "</text>";
  });
  svg += "</svg>";
  return svg;
}

// Couleur de la portion "pas faite" d'une semaine, selon sa position par rapport à la
// semaine en cours : en retard (rouge), à faire cette semaine (orange), ou plus tard (bleu).
function couleurUrgenceSemaine(semaineEpoch, semaineAujourdhuiEpoch) {
  if (semaineEpoch < semaineAujourdhuiEpoch) return "#d64545";
  if (semaineEpoch === semaineAujourdhuiEpoch) return "#e07b1f";
  return "#3b5bdb";
}

// Graphique en barres empilées (une seule barre par semaine) : en bas, les lignes RIDA déjà
// faites cette semaine-là ; au-dessus, celles encore à faire prévues cette semaine-là,
// colorées selon l'urgence. Une ligne pointillée rouge marque la semaine en cours.
// Retourne { svg, xAujourdhui, largeurTotale } pour permettre de centrer le défilement
// horizontal sur "Aujourd'hui" à l'ouverture.
function construireGraphiqueBarresEmpileesSemaines(categories, semaines, faites, nonFaites, semaineAujourdhuiEpoch) {
  if (categories.length === 0) {
    return { svg: "<p style='font-size:12px;color:#888;margin:0;'>Aucune donnée disponible.</p>", xAujourdhui: null, largeurTotale: 0 };
  }
  const largeurBarre = 30, espacement = 16, margeGauche = 34, margeBas = 36, margeHaut = 34;
  const hauteur = 220;
  const maxValeur = Math.max(1, ...categories.map((_, i) => faites[i] + nonFaites[i]));
  const largeur = margeGauche + categories.length * (largeurBarre + espacement) + espacement;
  const hauteurUtile = hauteur - margeHaut - margeBas;

  let svg = "<svg viewBox='0 0 " + largeur + " " + hauteur + "' width='" + largeur + "' height='" + hauteur + "' xmlns='http://www.w3.org/2000/svg'>";
  // Légende
  const legende = [["Faites", "#1f9d5f"], ["En retard", "#d64545"], ["Cette semaine", "#e07b1f"], ["Plus tard", "#3b5bdb"]];
  let xLegende = margeGauche;
  legende.forEach(([nom, couleur]) => {
    svg += "<rect x='" + xLegende + "' y='4' width='10' height='10' fill='" + couleur + "'/>";
    svg += "<text class='barre-svg-legende' x='" + (xLegende + 14) + "' y='13'>" + echapperSvg(nom) + "</text>";
    xLegende += 14 + nom.length * 6 + 18;
  });
  svg += "<line x1='" + margeGauche + "' y1='" + (hauteur - margeBas) + "' x2='" + largeur + "' y2='" + (hauteur - margeBas) + "' stroke='#ddd'/>";

  let xAujourdhui = null;
  categories.forEach((cat, i) => {
    const x = margeGauche + espacement + i * (largeurBarre + espacement);
    const vFaites = faites[i], vNonFaites = nonFaites[i];
    const hFaites = Math.round((vFaites / maxValeur) * hauteurUtile);
    const hNonFaites = Math.round((vNonFaites / maxValeur) * hauteurUtile);
    const yBase = hauteur - margeBas;
    const yFaitesHaut = yBase - hFaites;
    const yNonFaitesHaut = yFaitesHaut - hNonFaites;
    const couleurNonFaites = couleurUrgenceSemaine(semaines[i], semaineAujourdhuiEpoch);

    if (vFaites > 0) {
      svg += "<rect x='" + x + "' y='" + yFaitesHaut + "' width='" + largeurBarre + "' height='" + hFaites +
        "' fill='#1f9d5f'><title>Semaine du " + echapperSvg(cat) + " — Faites : " + vFaites + "</title></rect>";
    }
    if (vNonFaites > 0) {
      svg += "<rect x='" + x + "' y='" + yNonFaitesHaut + "' width='" + largeurBarre + "' height='" + hNonFaites +
        "' fill='" + couleurNonFaites + "'><title>Semaine du " + echapperSvg(cat) + " — À faire : " + vNonFaites + "</title></rect>";
    }
    const total = vFaites + vNonFaites;
    if (total > 0) {
      svg += "<text class='barre-svg-valeur' x='" + (x + largeurBarre / 2) + "' y='" + (yNonFaitesHaut - 4) + "' text-anchor='middle'>" + total + "</text>";
    }
    svg += "<text class='barre-svg-label' x='" + (x + largeurBarre / 2) + "' y='" + (hauteur - margeBas + 14) + "' text-anchor='middle'>" + echapperSvg(cat) + "</text>";

    if (semaines[i] === semaineAujourdhuiEpoch) xAujourdhui = x + largeurBarre / 2;
  });

  if (xAujourdhui !== null) {
    svg += "<line x1='" + xAujourdhui + "' y1='" + margeHaut + "' x2='" + xAujourdhui + "' y2='" + (hauteur - margeBas) +
      "' stroke='#d64545' stroke-width='2' stroke-dasharray='4,3'/>";
    svg += "<text class='barre-svg-legende' x='" + xAujourdhui + "' y='" + (margeHaut - 6) + "' text-anchor='middle' fill='#d64545'>Aujourd'hui</text>";
  }
  svg += "</svg>";
  return { svg, xAujourdhui, largeurTotale: largeur };
}

// Parcours d'une demande (v0.192) : plan de métro « reporting ». Entrants → process Émergence (Nouveau, Contacté, Comité, Qualifié)
// → sorties a à e (adoption, produit sur étagère, transfert SDID, hors SDID, développement) ou f (Clôturé, retour au BRM).
// Les nombres affichés sont ceux des statuts : Nouveau, Contacté, Qualifié, Accompagnement (total du bloc « Accompagnement et adoption »),
// En cours de transfert et Clôturé. Coordonnées en pixels de la maquette (viewBox 1040 x 470, marge de 16 en haut pour le terminus de la ligne BRM).
// Sous-titre de la branche « Transfert » : nombre de demandes en transfert par offre/service, ex. « N8N (2), MirAI (1) ».
function sousTitreTransferts(defaut) {
  try {
    const def = LISTES_CONFIGURABLES.os, m = new Map();
    let sans = 0;
    lignesEmergence.filter(l => normaliserStatut(l.Statut) === NOM_STATUT.transfert).forEach(l => {
      const v = valeursListeLigne(def, l);
      if (!v.length) sans++; else v.forEach(x => m.set(x, (m.get(x) || 0) + 1));
    });
    const items = [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "fr")).map(([v, k]) => v + " (" + k + ")");
    if (sans) items.push("non précisé (" + sans + ")");
    return items.length ? items.join(", ") : defaut;
  } catch (e) { return defaut; }
}
function decouperSousTitre(txt, max) {
  const lignes = []; let cur = "";
  String(txt).split(", ").forEach(p => {
    if (cur && (cur + ", " + p).length > max) { lignes.push(cur + ","); cur = p; } else cur = cur ? cur + ", " + p : p;
  });
  if (cur) lignes.push(cur);
  return lignes;
}
function construireParcoursStatuts(statuts, comptages, nbArchivees) {
  const n = {}; statuts.forEach((st, i) => { n[st] = comptages[i] || 0; });
  const coul = st => COULEURS_STATUT[st] || { fond: "#eee", texte: "#444" };
  const INDIGO = "#1a1a9c", SLATE = "#1f2a44", AMB = "#c2570c", GRY = "#8b8fa0", OR = "#e6b000";
  const VERT = "#2e9e48", TEAL = "#14908a", VIO = "#7b2fbf", NOIR = "#1b1b1b", BLEU = "#1a3fa8";
  const t = (x, y, txt, o) => { o = o || {};
    return "<text x='" + x + "' y='" + y + "' text-anchor='" + (o.a || "middle") + "' dominant-baseline='central' font-size='" + (o.fs || 11) + "'" +
      (o.b ? " font-weight='700'" : "") + (o.i ? " font-style='italic'" : "") + " fill='" + (o.c || "#333") + "'" + (o.ls ? " letter-spacing='" + o.ls + "'" : "") + ">" + escapeHtml(txt) + "</text>"; };
  const pill = (cx, cy, v, fond) => "<rect x='" + (cx - 14) + "' y='" + (cy - 8.5) + "' width='28' height='17' rx='8.5' fill='" + fond + "'/>" + t(cx, cy, String(v), { fs: 10.5, b: 1, c: "#2b2b2b" });
  const ligne = (x1, y1, x2, y2, c, w, dash) => "<line x1='" + x1 + "' y1='" + y1 + "' x2='" + x2 + "' y2='" + y2 + "' stroke='" + c + "' stroke-width='" + w + "'" + (dash ? " stroke-dasharray='" + dash + "'" : "") + "/>";
  const rond = (x, y, r, c, w, fill) => "<circle cx='" + x + "' cy='" + y + "' r='" + r + "' fill='" + (fill || "#fff") + "' stroke='" + c + "' stroke-width='" + w + "'/>";
  const chemin = (d, c, w, dash) => "<path d='" + d + "' fill='none' stroke='" + c + "' stroke-width='" + w + "' stroke-linejoin='round' stroke-linecap='round'" + (dash ? " stroke-dasharray='" + dash + "'" : "") + "/>";
  let g = "<svg viewBox='0 -16 1040 486' width='100%' xmlns='http://www.w3.org/2000/svg' font-family='sans-serif' role='img' aria-label='Parcours d’une demande : entrants, process Émergence, sorties a à f, ligne BRM'>";
  // ligne BRM (haut)
  g += chemin("M103 98 L103 36 Q103 9 130 9 L930 9", SLATE, 6);
  for (let i = 0; i < 14; i++) g += rond(Math.round(207 + i * 49.5), 9, 4.5, AMB, 2, "#fff");
  g += "<rect x='129' y='0' width='70' height='18' rx='4' fill='" + SLATE + "'/>" + t(164, 9, "LIGNE BRM", { fs: 9.5, b: 1, c: "#fff" });
  g += rond(943, 9, 12, AMB, 5, "#fff") + "<circle cx='943' cy='9' r='5' fill='" + AMB + "'/>";
  // entrants
  g += t(53, 76, "ENTRANTS", { a: "middle", fs: 8.5, b: 1, c: GRY, ls: 1.5 });
  const entrants = [["BRM", 98], ["DN", 136], ["Mail Inno", 172], ["SDID", 208], ["MI & ATE", 244], ["Immersion", 281]];
  entrants.forEach(([nom, y]) => {
    g += chemin("M104 " + y + " C 150 " + y + ", 165 180, 207 180", SLATE, 5) + rond(104, y, 6, SLATE, 3) + t(92, y, nom, { a: "end", fs: 11, b: 1, c: SLATE });
  });
  // retour au BRM (pointillés)
  g += chemin("M672 348 L672 398 L7 398 L7 98 L48 98", GRY, 1.8, "6 4") + "<path d='M52 98 L44 93.5 L44 102.5 Z' fill='" + GRY + "'/>";
  g += t(340, 408, "retour au BRM, qui peut proposer une autre réponse", { fs: 9.5, i: 1, c: "#666b78" });
  // process
  g += "<rect x='194' y='38' width='366' height='338' rx='14' fill='#f6f7ff' stroke='" + INDIGO + "' stroke-width='1.2' stroke-dasharray='5 4'/>" + t(207, 54, "Process Émergence · qualification", { a: "start", fs: 12, b: 1, i: 1, c: INDIGO });
  const XN = 247, XC = 358, XG = 436, XQ = 511, Y = 180, YE = 334;
  // sortie vers Clôturé
  [XN, XC, XG, XQ].forEach(x => { g += ligne(x, 240, x, YE, GRY, 1.8, "6 4"); });
  g += ligne(XN, YE, 590, YE, "#b4b4c4", 4) + ligne(619, YE, 654, YE, "#b4b4c4", 4);
  [XN, XC, XG, XQ].forEach(x => { g += rond(x, YE, 4.5, "#b4b4c4", 2); });
  g += rond(605, YE, 7, "#b4b4c4", 0, "#b4b4c4") + t(605, YE, "f", { fs: 8.5, b: 1, c: "#fff" }) + t(592, 308, "sorties de", { fs: 8, i: 1, c: "#666b78" }) + t(592, 318, "« " + NOM_STATUT.qualifie + " »", { fs: 8, i: 1, c: "#666b78" });
  g += t(368, 356, "Sortie possible à chaque étape", { fs: 9.5, i: 1, c: "#666b78" });
  // ligne principale
  g += ligne(275, Y, XQ, Y, OR, 7);
  // sorties a à e
  const sorties = [
    { l: "a", y: 77, c: VERT, d: "M517 176 C 560 150, 560 77, 605 77 L 711 77", titre: "Adoption des produits IA", sous: "portail MirAI : iAssistant, chat, RAG…" },
    { l: "b", y: 128, c: TEAL, d: "M518 178 C 560 160, 565 128, 605 128 L 711 128", titre: "Accompagnement produit sur étagère", sous: "N8N, Grist, plugin, MirAI API…" },
    { l: "c", y: 180, c: VIO, d: "M522 180 L 711 180", titre: "Transfert vers une offre ou un service SDID", sous: sousTitreTransferts("N8N, MirAI, MirAI API, RAG…") },
    { l: "d", y: 231, c: NOIR, d: "M524 184 C 565 200, 565 231, 605 231 L 711 231", titre: "Services hors SDID", sous: "iAssistant, Albert…" },
    { l: "e", y: 285, c: BLEU, d: "M524 187 C 560 220, 560 285, 605 285 L 711 285", titre: "Développement", sous: "solution sur mesure ou évolution d'un produit" }
  ];
  // bloc « Accompagnement et adoption » (derrière les traits : dessiné avant)
  g += "<rect x='622' y='26' width='296' height='79' rx='10' fill='#f0fbf3' stroke='#4ab36a' stroke-width='1' stroke-dasharray='4 3'/>" +
    t(631, 40, "Accompagnement et adoption", { a: "start", fs: 11, b: 1, i: 1, c: VERT }) + pill(806, 40, n[NOM_STATUT.accompagnement] || 0, "#d4f0dc") +
    t(848, 40, "dont " + NOM_STATUT.support, { a: "start", fs: 9.5, i: 1, c: coul(NOM_STATUT.support).texte }) + pill(905, 40, n[NOM_STATUT.support] || 0, coul(NOM_STATUT.support).fond);
  sorties.forEach(s => { g += chemin(s.d, s.c, 5); });
  // jalons (losanges)
  [[XN, "Entrée", "soumission"], [XG, "GO/NOGO", "GO/NOGO"], [XQ, "1er atelier", "atelier RIDA"]].forEach(([x, titre, sous]) => {
    g += ligne(x, 130, x, 166, GRY, 1.2) + "<rect x='" + (x - 8) + "' y='109' width='16' height='16' fill='" + INDIGO + "' transform='rotate(45 " + x + " 117)'/>" +
      t(x, 98, titre, { fs: 10, b: 1, c: INDIGO }) + t(x, 86, sous, { fs: 8.5, i: 1, c: "#555a66" });
  });
  // étapes
  const cN = coul(NOM_STATUT.nouveau), cC = coul(NOM_STATUT.contacte), cQ = coul(NOM_STATUT.qualifie);
  g += "<rect x='209' y='164' width='76' height='32' rx='16' fill='#fff' stroke='" + cN.texte + "' stroke-width='4'/>" + t(247, Y, NOM_STATUT.nouveau, { fs: Math.min(12, Math.max(8, 74 / Math.max(NOM_STATUT.nouveau.length, 1) * 1.6)), b: 1, c: cN.texte }) + pill(XN, 227, n[NOM_STATUT.nouveau] || 0, cN.fond);
  g += rond(XC, Y, 11, cC.texte, 4) + t(XC, 205, NOM_STATUT.contacte, { fs: 10.5, b: 1, c: cC.texte }) + pill(XC, 227, n[NOM_STATUT.contacte] || 0, cC.fond);
  g += "<circle cx='" + XG + "' cy='" + Y + "' r='6.5' fill='" + INDIGO + "'/>" + t(XG, 205, "Comité", { fs: 10.5, b: 1, c: INDIGO }) + t(XG, 218, "Émergence", { fs: 10.5, b: 1, c: INDIGO });
  g += rond(XQ, Y, 11, cQ.texte, 4) + t(XQ - 14, 205, NOM_STATUT.qualifie, { fs: 10.5, b: 1, c: cQ.texte }) + pill(XQ, 227, n[NOM_STATUT.qualifie] || 0, cQ.fond);
  sorties.forEach(s => {
    g += rond(605, s.y, 7, s.c, 0, s.c) + t(605, s.y, s.l, { fs: 8.5, b: 1, c: "#fff" });
    g += rond(722, s.y, 11, s.c, 4) + "<circle cx='722' cy='" + s.y + "' r='" + (s.l === "e" || s.l === "d" ? 4.5 : 0) + "' fill='" + s.c + "'/>";
    g += t(741, s.y - 6, s.titre, { a: "start", fs: 11, b: 1, c: s.c }) + decouperSousTitre(s.sous, 58).slice(0, 3).map((ln, k) => t(741, s.y + 8 + k * 11, ln, { a: "start", fs: 8.5, c: "#666b78" })).join("");
  });
  g += rond(659, 285, 7, BLEU, 3.5) + t(659, 268, "MVP", { fs: 8.5, b: 1, c: BLEU });
  g += pill(1012, 177, n[NOM_STATUT.transfert] || 0, coul(NOM_STATUT.transfert).fond);
  // Clôturé
  g += rond(672, YE, 11, "#444", 4) + "<circle cx='672' cy='" + YE + "' r='4.5' fill='#444'/>" + t(690, 329, "Clôturée", { a: "start", fs: 11, b: 1, c: "#444" }) + t(690, 343, "renvoi au BRM", { a: "start", fs: 8.5, c: "#666b78" }) +
    pill(758, 329, nbArchivees || 0, "#e5e5e5");
  // légende
  const ly = 450;
  g += ligne(22, ly, 52, ly, OR, 6) + t(59, ly, "Parcours Émergence", { a: "start", fs: 9.5 }) + ligne(173, ly, 203, ly, "#b4b4c4", 4) + t(210, ly, "Sortie vers « Clôturée »", { a: "start", fs: 9.5 }) +
    ligne(333, ly, 360, ly, GRY, 1.8, "6 4") + t(367, ly, "Retour au BRM", { a: "start", fs: 9.5 }) +
    "<rect x='468' y='" + (ly - 8.5) + "' width='26' height='17' rx='8.5' fill='#e5e5e5'/>" + t(481, ly, "n", { fs: 9.5, b: 1, c: "#2b2b2b" }) + t(500, ly, "Nb de demandes par statut", { a: "start", fs: 9.5 });
  return g + "</svg>";
}

function afficherActivite() {
  const conteneurStatuts = document.getElementById("graphique-activite-statuts");
  const conteneurSemaines = document.getElementById("graphique-activite-semaines");
  const conteneurPorteurs = document.getElementById("graphique-activite-porteurs");
  const indicateur = document.getElementById("indicateur-activite-sans-action");
  if (!conteneurStatuts || !conteneurSemaines || !conteneurPorteurs || !indicateur) return;

  const donnees = calculerDonneesActivite();

  const couleursStatuts = donnees.statuts.map(s => (COULEURS_STATUT[s] && COULEURS_STATUT[s].texte) || "#3b5bdb");
  conteneurStatuts.innerHTML = construireGraphiqueBarresSimple(donnees.statuts, donnees.comptagesStatuts, couleursStatuts);
  const parcours = document.getElementById("parcours-statuts");
  if (parcours) parcours.innerHTML = construireParcoursStatuts(donnees.statuts, donnees.comptagesStatuts, donnees.nbArchivees);

  const resultatSemaines = construireGraphiqueBarresEmpileesSemaines(
    donnees.semainesLabels, donnees.semaines, donnees.semainesFaites, donnees.semainesNonFaites, donnees.semaineAujourdhui
  );
  conteneurSemaines.innerHTML = resultatSemaines.svg;
  // Positionne le défilement horizontal pour que "Aujourd'hui" soit visible dès l'ouverture.
  if (resultatSemaines.xAujourdhui != null) {
    conteneurSemaines.scrollLeft = Math.max(0, resultatSemaines.xAujourdhui - conteneurSemaines.clientWidth / 2);
  }

  conteneurPorteurs.innerHTML = construireGraphiqueBarresEmpileesDeuxSeries(
    donnees.porteurs, donnees.porteursNonRetard, donnees.porteursRetard,
    "#e07b1f", "#d64545", "À faire", "En retard"
  );

  indicateur.textContent = String(donnees.demandesSansAction);
  const totalStatuts = document.getElementById("activite-statuts-total");
  if (totalStatuts) { const t = donnees.comptagesStatuts.reduce((a, b) => a + b, 0); totalStatuts.textContent = "· " + t + " demande" + (t > 1 ? "s" : "") + " en cours" + (donnees.nbArchivees ? " (+ " + donnees.nbArchivees + " clôturée" + (donnees.nbArchivees > 1 ? "s" : "") + ")" : ""); }

  rafraichirKanban();
  afficherDelaisActivite();
  afficherResolutionDouleurs();
}

// Kanban des demandes : une colonne par statut (dans l'ordre de COULEURS_STATUT), une carte par
// demande (titre + porteur et organisation en petit), colorée selon la priorité.
function classePrioriteKanban(priorite) { return "kanban-prio"; } // couleurs : stylePrioriteKanban (priorités configurables)

// --- Filtres du kanban (icône 🔎 dans le titre) : colonnes affichées, priorités, organisations,
// partie prenante. Ils ne concernent que l'affichage du kanban (pas l'export PDF). ---
const kanbanColonnesMasquees = new Set();   // statuts masqués
const kanbanPrioritesMasquees = new Set();  // "P1" | "P2" | "P3" | "" (sans priorité) masquées
const kanbanOrganisationsMasquees = new Set(); // organisations masquées ("" = sans organisation)
let kanbanFiltrePartiePrenante = "";

function codePrioriteKanban(priorite) { const d = prioriteDef(priorite); return d ? d.code : ""; }
function kanbanFiltreActif() {
  return kanbanColonnesMasquees.size > 0 || kanbanPrioritesMasquees.size > 0 ||
    kanbanOrganisationsMasquees.size > 0 || !!kanbanFiltrePartiePrenante.trim();
}
function ligneCorrespondFiltreKanban(l) {
  if (estArchivee(l)) return false;
  if (kanbanPrioritesMasquees.has(codePrioriteKanban(l.Priorite))) return false;
  if (kanbanOrganisationsMasquees.has(l.Organisation || "")) return false;
  const q = normaliserTexteRecherche(kanbanFiltrePartiePrenante.trim());
  if (q) {
    const ids = nettoyerIdsActeurs(refListVersIds(l.Parties_prenantes_concernees).map(Number));
    if (!ids.some(id => normaliserTexteRecherche(ligneActeur(id)).indexOf(q) !== -1)) return false;
  }
  return true;
}
// Repli des kanban (v0.166) : seul le bandeau des colonnes (titre + compteur) reste visible.
const kanbansReplies = new Set(["kanban-activite", "kanban-jalons"]);   // repliés par défaut
function appliquerReplisKanban() {
  document.querySelectorAll(".btn-repli-kanban").forEach(b => {
    const cible = document.getElementById(b.dataset.cible);
    const replie = kanbansReplies.has(b.dataset.cible);
    if (cible) cible.classList.toggle("kanban-replie", replie);
    b.textContent = replie ? "▸" : "▾";
    b.setAttribute("aria-expanded", replie ? "false" : "true");
  });
}
document.querySelectorAll(".btn-repli-kanban").forEach(b => b.addEventListener("click", () => {
  if (kanbansReplies.has(b.dataset.cible)) kanbansReplies.delete(b.dataset.cible); else kanbansReplies.add(b.dataset.cible);
  appliquerReplisKanban();
}));

function rafraichirKanban() {
  const kanban = document.getElementById("kanban-activite");
  if (kanban) kanban.innerHTML = construireKanban();
  const jalons = document.getElementById("kanban-jalons");
  if (jalons) jalons.innerHTML = construireKanbanJalons();
  const btn = document.getElementById("btn-filtre-kanban");
  if (btn) btn.classList.toggle("filtre-actif", kanbanFiltreActif());
  const info = document.getElementById("kanban-filtre-info");
  if (info) {
    const total = lignesEmergence.length;
    const affichees = lignesEmergence.filter(ligneCorrespondFiltreKanban).length;
    info.textContent = kanbanFiltreActif() ? affichees + " / " + total + " demandes" : total + " demande" + (total > 1 ? "s" : "");
  }
  appliquerReplisKanban();
}

function fermerPopupFiltreKanban() {
  const p = document.querySelector(".popup-filtre-kanban");
  if (p) p.remove();
}

function contenuPopupFiltreKanban() {
  const cases = (classe, valeurs, estMasque, libelle) => valeurs.map(v =>
    "<label><input type='checkbox' class='" + classe + "' value=\"" + escapeHtml(v) + "\"" + (estMasque(v) ? "" : " checked") + ">" + libelle(v) + "</label>"
  ).join("");
  const organisations = [...new Set(lignesEmergence.map(l => l.Organisation || ""))].sort((a, b) => a.localeCompare(b));
  return "<button type='button' class='btn-supprimer-filtre kanban-reinit' style='display:" + (kanbanFiltreActif() ? "" : "none") + "'>✕ <span>Supprimer les filtres</span></button>" +
    "<div class='kanban-filtre-titre'>Colonnes affichées</div>" +
    cases("kf-colonne", Object.keys(COULEURS_STATUT), v => kanbanColonnesMasquees.has(v), v => "<span title=\"" + escapeHtml(descriptionStatut(v)) + "\">" + escapeHtml(v) + "</span>") +
    "<div class='kanban-filtre-titre'>Priorités affichées</div>" +
    cases("kf-priorite", prioritesDefinies().map(p => p.code).concat([""]), v => kanbanPrioritesMasquees.has(v), v => v || "Sans priorité") +
    "<div class='kanban-filtre-titre'>Organisations affichées</div>" +
    "<div class='kanban-filtre-liste'>" + cases("kf-organisation", organisations, v => kanbanOrganisationsMasquees.has(v), v => v ? escapeHtml(v) : "Sans organisation") + "</div>" +
    "<div class='kanban-filtre-titre'>Partie prenante</div>" +
    "<input type='text' class='kf-pp' list='datalist-filtre-pp' value=\"" + escapeHtml(kanbanFiltrePartiePrenante) + "\" placeholder='Filtrer par partie prenante...'>";
}

function ouvrirPopupFiltreKanban(btn) {
  const dejaOuverte = !!document.querySelector(".popup-filtre-kanban");
  fermerPopupFiltreKanban();
  if (dejaOuverte) return;
  const popup = document.createElement("div");
  popup.className = "popup-filtre-action-colonne popup-filtre-kanban";
  popup.innerHTML = contenuPopupFiltreKanban();
  document.body.appendChild(popup);
  const r = btn.getBoundingClientRect();
  popup.style.top = (r.bottom + 4) + "px";
  let gauche = r.left;
  const largeur = popup.offsetWidth || 240;
  if (gauche + largeur > window.innerWidth - 8) gauche = Math.max(8, window.innerWidth - 8 - largeur);
  popup.style.left = gauche + "px";
  popup.addEventListener("click", (e) => e.stopPropagation());
  popup.addEventListener("pointerdown", (e) => e.stopPropagation());
  const maj = () => {
    rafraichirKanban();
    const reinit = popup.querySelector(".kanban-reinit");
    if (reinit) reinit.style.display = kanbanFiltreActif() ? "" : "none";
  };
  const lierCases = (classe, ensemble) => popup.querySelectorAll("." + classe).forEach(cb => {
    cb.addEventListener("change", () => { if (cb.checked) ensemble.delete(cb.value); else ensemble.add(cb.value); maj(); });
  });
  lierCases("kf-colonne", kanbanColonnesMasquees);
  lierCases("kf-priorite", kanbanPrioritesMasquees);
  lierCases("kf-organisation", kanbanOrganisationsMasquees);
  popup.querySelector(".kf-pp").addEventListener("input", (e) => { kanbanFiltrePartiePrenante = e.target.value; maj(); });
  popup.querySelector(".kanban-reinit").addEventListener("click", () => {
    kanbanColonnesMasquees.clear(); kanbanPrioritesMasquees.clear(); kanbanOrganisationsMasquees.clear();
    kanbanFiltrePartiePrenante = "";
    popup.innerHTML = contenuPopupFiltreKanban();
    // les cases sont recréées : on referme la popup (réouverture = état à jour)
    fermerPopupFiltreKanban();
    rafraichirKanban();
  });
}

const btnFiltreKanban = document.getElementById("btn-filtre-kanban");
if (btnFiltreKanban) {
  btnFiltreKanban.addEventListener("click", (e) => { e.stopPropagation(); ouvrirPopupFiltreKanban(btnFiltreKanban); });
  document.addEventListener("click", (e) => {
    if (!e.target.closest(".popup-filtre-kanban")) fermerPopupFiltreKanban();
  });
}

function construireKanban() {
  const statuts = Object.keys(COULEURS_STATUT).filter(st => !kanbanColonnesMasquees.has(st));
  const connus = new Set(Object.keys(COULEURS_STATUT));
  const colonnes = statuts.map(st => ({ statut: st, lignes: [] }));
  const autres = { statut: "Autre / sans statut", lignes: [] };
  lignesEmergence.filter(ligneCorrespondFiltreKanban).forEach(l => {
    if (connus.has(l.Statut) && kanbanColonnesMasquees.has(l.Statut)) return;
    const col = colonnes.find(c => c.statut === l.Statut);
    (col || autres).lignes.push(l);
  });
  if (autres.lignes.length) colonnes.push(autres);
  const rang = (l) => rangPriorite(l.Priorite);
  return colonnes.map(col => {
    col.lignes.sort((a, b) => (rang(a) - rang(b)) || String(a.Titre || "").localeCompare(String(b.Titre || "")));
    const c = COULEURS_STATUT[col.statut] || { fond: "#f3f4f6", texte: "#374151" };
    const cartes = col.lignes.map(l => {
      const detail = [l.Porteurs, l.Organisation].filter(Boolean).join(" · ");
      return "<div class='kanban-carte' style='" + stylePrioriteKanban(l.Priorite) + "' data-id='" + l.id + "' title=\"" + escapeHtml((l.Titre || "Sans titre") + (l.Priorite ? " — " + l.Priorite : "")) + "\">" +
        "<div class='kanban-carte-titre'>" + escapeHtml(l.Titre || "Sans titre") + "</div>" +
        (detail ? "<div class='kanban-carte-detail'>" + escapeHtml(detail) + "</div>" : "") +
        "</div>";
    }).join("");
    return "<div class='kanban-colonne'>" +
      "<div class='kanban-colonne-titre' title=\"" + escapeHtml(descriptionStatut(col.statut)) + "\" style='background:" + c.fond + "; color:" + c.texte + ";'><span>" + escapeHtml(col.statut) + "</span><span>" + col.lignes.length + "</span></div>" +
      "<div class='kanban-cartes'>" + (cartes || "<div class='kanban-carte-detail' style='padding:4px;'>—</div>") + "</div></div>";
  }).join("");
}

// ===== Kanban par jalons (v0.166) =====
// Une demande = UNE colonne : celle du jalon le plus avancé atteint (Entrée → GO/NOGO → 1er atelier → MVP réalisée).
// Mêmes filtres que le kanban par statut. Sous chaque titre : durée moyenne / min / max (jours ouvrés) pour atteindre le
// jalon depuis le précédent, sur les demandes du périmètre ayant les deux dates (dates incohérentes ignorées).
const JALONS_KANBAN = [
  { cle: "entree", titre: "Entrée", sans: "sans GO/NOGO", fond: "#e0f2fe", texte: "#075985", de: null, vers: null },
  { cle: "gonogo", titre: "GO/NOGO", sans: "sans 1er atelier", fond: "#fef3c7", texte: "#92400e", de: "entree", vers: "gonogo" },
  { cle: "atelier", titre: "1er atelier", sans: "sans MVP", fond: "#ede9fe", texte: "#5b21b6", de: "gonogo", vers: "atelier" },
  { cle: "mvp", titre: "MVP réalisée", sans: "", fond: "#dcfce7", texte: "#166534", de: "atelier", vers: "mvp" }
];
function datesJalonsDemande(l) {
  return { entree: Number(l.Date_de_soumission) || 0, gonogo: Number(l.Date_Go_NoGo_SDID) || 0, atelier: Number(datePremierAtelier(l.id)) || 0, mvp: Number(l.Date_MVP_realisee) || 0 };
}
function jalonAtteint(d) { return d.mvp ? "mvp" : d.atelier ? "atelier" : d.gonogo ? "gonogo" : d.entree ? "entree" : null; }
function statsDureesJalon(lignes, de, vers) {
  const v = [];
  lignes.forEach(({ d }) => {
    // Sans date de 1er atelier mais avec une date de MVP : la durée se calcule depuis le GO/NOGO.
    const debut = (de === "atelier" && vers === "mvp" && !d.atelier) ? d.gonogo : d[de];
    if (debut && d[vers]) { const n = joursOuvresEntre(debut, d[vers]); if (n !== null) v.push(n); }
  });
  if (!v.length) return null;
  return { n: v.length, moy: v.reduce((a, b) => a + b, 0) / v.length, min: Math.min(...v), max: Math.max(...v) };
}
function construireKanbanJalons() {
  const perimetre = lignesEmergence.filter(l => !kanbanColonnesMasquees.has(l.Statut) && ligneCorrespondFiltreKanban(l)).map(l => ({ l, d: datesJalonsDemande(l) }));
  const sansDate = perimetre.filter(x => !jalonAtteint(x.d)).length;
  const info = document.getElementById("kanban-jalons-info");
  if (info) info.textContent = sansDate ? sansDate + " demande(s) sans aucune date, non affichée(s)" : "";
  const rang = (l) => rangPriorite(l.Priorite);
  const fmt = (x) => (Math.round(x * 10) / 10).toLocaleString("fr-FR");
  const colonnes = JALONS_KANBAN.map(j => {
    const lignes = perimetre.filter(x => jalonAtteint(x.d) === j.cle).map(x => x.l)
      .sort((a, b) => (rang(a) - rang(b)) || String(a.Titre || "").localeCompare(String(b.Titre || "")));
    const cartes = lignes.map(l => {
      const detail = [l.Porteurs, l.Organisation].filter(Boolean).join(" · ");
      return "<div class='kanban-carte' style='" + stylePrioriteKanban(l.Priorite) + "' data-id='" + l.id + "' title=\"" + escapeHtml((l.Titre || "Sans titre") + (l.Priorite ? " — " + l.Priorite : "")) + "\">" +
        "<div class='kanban-carte-titre'>" + escapeHtml(l.Titre || "Sans titre") + "</div>" +
        (detail ? "<div class='kanban-carte-detail'>" + escapeHtml(detail) + "</div>" : "") + "</div>";
    }).join("");
    return "<div class='kanban-colonne'><div class='kanban-colonne-titre kj-titre' style='background:" + j.fond + "; color:" + j.texte + ";'>" +
      "<div class='kj-titre-ligne'><span>" + escapeHtml(j.titre) + "</span><span>" + lignes.length + "</span></div>" +
      "<div class='kj-sans'>" + escapeHtml(j.sans) + "</div></div>" +
      "<div class='kanban-cartes'>" + (cartes || "<div class='kanban-carte-detail' style='padding:4px;'>—</div>") + "</div></div>";
  }).join("");
  // Durées de transition, « à cheval » sur la frontière entre deux colonnes (jalon précédent → jalon suivant).
  const ponts = JALONS_KANBAN.slice(1).map((j, k) => {
    const st = statsDureesJalon(perimetre, j.de, j.vers);
    const nomDe = JALONS_KANBAN[k].titre, nomVers = j.titre;
    const contenu = st
      ? "<b>⏱ moy. " + fmt(st.moy) + " j</b><span>min " + st.min + " · max " + st.max + " · " + st.n + " dem.</span>"
      : "<b>⏱</b><span>pas assez de dates</span>";
    return "<div class='kj-pont' style='left:calc((100% + 8px) * " + (k + 1) + " / 4 - 4px);' title=\"" + escapeHtml("Durée entre « " + nomDe + " » et « " + nomVers + " » (jours ouvrés, demandes ayant les deux dates" + (j.vers === "mvp" ? " ; sans date de 1er atelier, calcul depuis le GO/NOGO" : "") + ")") + "\">" + contenu + "</div>";
  }).join("");
  return "<div class='kj-interieur'><div class='kj-ponts'>" + ponts + "</div><div class='kj-grille'>" + colonnes + "</div></div>";
}

// ===================== Export PDF de l'activité =====================
// PDF généré sans bibliothèque externe : écrivain PDF minimal (texte Helvetica, rectangles, lignes),
// en vectoriel (texte sélectionnable, net à l'impression). Format A4 paysage.
const LARGEURS_HELVETICA = {"h": [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584, 761, 556, 761, 222, 556, 333, 1000, 556, 556, 333, 1000, 667, 333, 1000, 761, 611, 761, 761, 222, 222, 333, 333, 350, 556, 1000, 333, 1000, 500, 333, 944, 761, 500, 667, 278, 333, 556, 556, 556, 556, 260, 556, 333, 737, 370, 556, 584, 333, 737, 333, 400, 584, 333, 333, 333, 556, 537, 278, 333, 333, 365, 556, 834, 834, 834, 611, 667, 667, 667, 667, 667, 667, 1000, 722, 667, 667, 667, 667, 278, 278, 278, 278, 722, 722, 778, 778, 778, 778, 778, 584, 778, 722, 722, 722, 722, 667, 667, 611, 556, 556, 556, 556, 556, 556, 889, 500, 556, 556, 556, 556, 278, 278, 278, 278, 556, 556, 556, 556, 556, 556, 556, 584, 611, 556, 556, 556, 556, 500, 556, 500], "b": [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584, 761, 556, 761, 278, 556, 500, 1000, 556, 556, 333, 1000, 667, 333, 1000, 761, 611, 761, 761, 278, 278, 500, 500, 350, 556, 1000, 333, 1000, 556, 333, 944, 761, 500, 667, 278, 333, 556, 556, 556, 556, 280, 556, 333, 737, 370, 556, 584, 333, 737, 333, 400, 584, 333, 333, 333, 611, 556, 278, 333, 333, 365, 556, 834, 834, 834, 611, 722, 722, 722, 722, 722, 722, 1000, 722, 667, 667, 667, 667, 278, 278, 278, 278, 722, 722, 778, 778, 778, 778, 778, 584, 778, 722, 722, 722, 722, 667, 667, 611, 556, 556, 556, 556, 556, 556, 889, 556, 556, 556, 556, 556, 278, 278, 278, 278, 611, 611, 611, 611, 611, 611, 611, 584, 611, 611, 611, 611, 611, 556, 611, 556]};
const CORRESPONDANCE_WINANSI = {
  "€": 128, "‚": 130, "ƒ": 131, "„": 132, "…": 133, "†": 134, "‡": 135, "ˆ": 136, "‰": 137, "Š": 138,
  "‹": 139, "Œ": 140, "Ž": 142, "‘": 145, "’": 146, "“": 147, "”": 148, "•": 149, "–": 150, "—": 151,
  "˜": 152, "™": 153, "š": 154, "›": 155, "œ": 156, "ž": 158, "Ÿ": 159, " ": 32, " ": 32
};

function codeWinAnsi(caractere) {
  const c = caractere.charCodeAt(0);
  if (CORRESPONDANCE_WINANSI[caractere] !== undefined) return CORRESPONDANCE_WINANSI[caractere];
  if (c >= 32 && c <= 126) return c;
  if (c >= 160 && c <= 255) return c;
  if (c < 32) return 32;
  return 63; // caractère hors Latin-1 (emoji, etc.) : "?"
}

function creerEcrivainPdf(largeurPage, hauteurPage) {
  const LARGEUR = largeurPage || 842, HAUTEUR = hauteurPage || 595;
  const pages = [];
  let ops = null;

  const rvb = (hex) => {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || "#000000");
    const v = parseInt(m ? m[1] : "000000", 16);
    return [(v >> 16 & 255) / 255, (v >> 8 & 255) / 255, (v & 255) / 255].map(n => n.toFixed(3)).join(" ");
  };
  const nb = (n) => (Math.round(n * 100) / 100).toString();

  function largeurTexte(texte, taille, gras) {
    const table = LARGEURS_HELVETICA[gras ? "b" : "h"];
    let total = 0;
    for (const ch of String(texte)) total += (table[codeWinAnsi(ch) - 32] || 500);
    return total * taille / 1000;
  }

  function echapper(texte) {
    let s = "";
    for (const ch of String(texte)) {
      const c = codeWinAnsi(ch);
      if (c === 40 || c === 41 || c === 92) s += "\\" + String.fromCharCode(c);
      else if (c < 32 || c > 126) s += "\\" + ("00" + c.toString(8)).slice(-3);
      else s += String.fromCharCode(c);
    }
    return s;
  }

  // Découpe un texte en lignes qui tiennent dans largeurMax (retour à la ligne sur les espaces,
  // coupure des mots trop longs). Au-delà de maxLignes, la dernière ligne est tronquée par « … ».
  function decouper(texte, largeurMax, taille, gras, maxLignes) {
    const mots = String(texte == null ? "" : texte).replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
    const lignes = [];
    let courante = "";
    const pousser = () => { if (courante) lignes.push(courante); courante = ""; };
    mots.forEach(mot => {
      let morceau = mot;
      while (largeurTexte(morceau, taille, gras) > largeurMax) {
        let coupe = morceau.length - 1;
        while (coupe > 1 && largeurTexte(morceau.slice(0, coupe), taille, gras) > largeurMax) coupe--;
        pousser();
        lignes.push(morceau.slice(0, coupe));
        morceau = morceau.slice(coupe);
      }
      const essai = courante ? courante + " " + morceau : morceau;
      if (largeurTexte(essai, taille, gras) <= largeurMax) courante = essai;
      else { pousser(); courante = morceau; }
    });
    pousser();
    if (maxLignes && lignes.length > maxLignes) {
      lignes.length = maxLignes;
      let derniere = lignes[maxLignes - 1];
      while (derniere.length > 1 && largeurTexte(derniere + "…", taille, gras) > largeurMax) derniere = derniere.slice(0, -1);
      lignes[maxLignes - 1] = derniere + "…";
    }
    return lignes;
  }

  const api = {
    LARGEUR, HAUTEUR, largeurTexte, decouper,
    nouvellePage() { ops = []; pages.push(ops); },
    nombrePages() { return pages.length; },
    surPage(i) { ops = pages[i]; },
    rect(x, y, w, h, opt) {
      opt = opt || {};
      const yp = HAUTEUR - y - h;
      let o = "q ";
      if (opt.fill) o += rvb(opt.fill) + " rg ";
      if (opt.stroke) o += rvb(opt.stroke) + " RG " + nb(opt.lw || 0.5) + " w ";
      o += nb(x) + " " + nb(yp) + " " + nb(w) + " " + nb(h) + " re " + (opt.fill && opt.stroke ? "B" : opt.fill ? "f" : "S") + " Q";
      ops.push(o);
    },
    ligne(x1, y1, x2, y2, opt) {
      opt = opt || {};
      ops.push("q " + rvb(opt.couleur || "#cccccc") + " RG " + nb(opt.lw || 0.5) + " w " +
        (opt.tirets ? "[3 2] 0 d " : "") +
        nb(x1) + " " + nb(HAUTEUR - y1) + " m " + nb(x2) + " " + nb(HAUTEUR - y2) + " l S Q");
    },
    // (x, y) = point de départ de la ligne de base du texte, y mesuré depuis le haut de la page.
    texte(x, y, texte, opt) {
      opt = opt || {};
      const taille = opt.taille || 10;
      let xx = x;
      const l = largeurTexte(texte, taille, opt.gras);
      if (opt.align === "center") xx = x - l / 2;
      else if (opt.align === "right") xx = x - l;
      ops.push("BT " + rvb(opt.couleur || "#222222") + " rg /" + (opt.gras ? "F2" : "F1") + " " + nb(taille) + " Tf " +
        nb(xx) + " " + nb(HAUTEUR - y) + " Td (" + echapper(texte) + ") Tj ET");
    },
    finir(titre) {
      const objets = [];
      objets[1] = "<< /Type /Catalog /Pages 2 0 R >>";
      objets[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
      objets[4] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>";
      const kids = [];
      pages.forEach((contenu, i) => {
        const idPage = 5 + i * 2, idContenu = 6 + i * 2;
        kids.push(idPage + " 0 R");
        const flux = contenu.join("\n");
        objets[idPage] = "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + LARGEUR + " " + HAUTEUR + "] " +
          "/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents " + idContenu + " 0 R >>";
        objets[idContenu] = "<< /Length " + flux.length + " >>\nstream\n" + flux + "\nendstream";
      });
      objets[2] = "<< /Type /Pages /Kids [" + kids.join(" ") + "] /Count " + pages.length + " >>";
      const idInfo = 5 + pages.length * 2;
      objets[idInfo] = "<< /Title (" + echapper(titre || "") + ") /Creator (Widget Emergence) >>";
      let sortie = "%PDF-1.4\n";
      const offsets = [];
      for (let i = 1; i < objets.length; i++) {
        offsets[i] = sortie.length;
        sortie += i + " 0 obj\n" + objets[i] + "\nendobj\n";
      }
      const debutXref = sortie.length;
      sortie += "xref\n0 " + objets.length + "\n0000000000 65535 f \n";
      for (let i = 1; i < objets.length; i++) sortie += ("0000000000" + offsets[i]).slice(-10) + " 00000 n \n";
      sortie += "trailer\n<< /Size " + objets.length + " /Root 1 0 R /Info " + idInfo + " 0 R >>\nstartxref\n" + debutXref + "\n%%EOF\n";
      const octets = new Uint8Array(sortie.length);
      for (let i = 0; i < sortie.length; i++) octets[i] = sortie.charCodeAt(i) & 255;
      return octets;
    }
  };
  return api;
}

function couleursPrioritePdf(priorite) { const c = couleurPriorite(priorite); return { barre: c, fond: prioriteDef(priorite) ? fondPriorite(c) : "#ffffff" }; }

function construirePdfActivite() {
  const pdf = creerEcrivainPdf();
  const L = pdf.LARGEUR, H = pdf.HAUTEUR, MARGE = 28, BAS = H - 30;
  const donnees = calculerDonneesActivite();
  const maintenant = new Date();
  const dateTexte = String(maintenant.getDate()).padStart(2, "0") + "/" + String(maintenant.getMonth() + 1).padStart(2, "0") + "/" + maintenant.getFullYear();
  const BLEU = "#1a3a6b", GRIS = "#6b7280";

  function enTete(sousTitre) {
    pdf.rect(0, 0, L, 50, { fill: BLEU });
    pdf.texte(MARGE, 31, "Émergence — Activité", { taille: 19, gras: true, couleur: "#ffffff" });
    pdf.texte(L - MARGE, 22, "Édité le " + dateTexte, { taille: 9, couleur: "#dbe4f5", align: "right" });
    if (sousTitre) pdf.texte(L - MARGE, 36, sousTitre, { taille: 9, couleur: "#dbe4f5", align: "right" });
  }
  function carte(x, y, w, h, titre) {
    pdf.rect(x, y, w, h, { fill: "#ffffff", stroke: "#d9dee7", lw: 0.7 });
    pdf.texte(x + 10, y + 16, titre, { taille: 9.5, gras: true, couleur: BLEU });
  }

  // ---------- Page 1 : indicateurs et graphiques ----------
  pdf.nouvellePage();
  const actives = lignesEmergence.filter(l => STATUTS_ACTIFS_PAR_DEFAUT.includes(l.Statut)).length;
  const actionsAFaire = donnees.porteursNonRetard.reduce((a, b) => a + b, 0) + donnees.porteursRetard.reduce((a, b) => a + b, 0);
  const actionsRetard = donnees.porteursRetard.reduce((a, b) => a + b, 0);
  enTete(lignesEmergence.length + " demandes · " + ridaToutes.length + " lignes RIDA");

  const kpis = [
    ["Demandes", lignesEmergence.length, BLEU],
    ["Demandes actives (statuts 0 à 4)", actives, "#1e40af"],
    ["Actions à faire", actionsAFaire, "#e07b1f"],
    ["dont en retard", actionsRetard, "#d64545"],
    ["Nouvelles / en cours sans action", donnees.demandesSansAction, "#9d4de0"]
  ];
  const largeurKpi = (L - 2 * MARGE - 4 * 10) / 5;
  kpis.forEach(([nom, valeur, couleur], i) => {
    const x = MARGE + i * (largeurKpi + 10);
    pdf.rect(x, 62, largeurKpi, 52, { fill: "#f8fafc", stroke: "#d9dee7", lw: 0.7 });
    pdf.rect(x, 62, 4, 52, { fill: couleur });
    pdf.texte(x + 14, 90, String(valeur), { taille: 22, gras: true, couleur });
    const lignes = pdf.decouper(nom, largeurKpi - 20, 7.5, false, 2);
    lignes.forEach((t, k) => pdf.texte(x + 14, 102 + k * 9, t, { taille: 7.5, couleur: GRIS }));
  });

  // Demandes par statut (barres verticales)
  const yG = 126, hG = 190;
  const largeurStatuts = 440;
  carte(MARGE, yG, largeurStatuts, hG, "Demandes par statut");
  {
    const n = donnees.statuts.length;
    const zoneX = MARGE + 14, zoneL = largeurStatuts - 28;
    const base = yG + hG - 40, haut = yG + 40;
    const maxV = Math.max(1, ...donnees.comptagesStatuts);
    const pas = zoneL / n, lb = Math.min(34, pas - 10);
    pdf.ligne(zoneX, base, zoneX + zoneL, base, { couleur: "#d9dee7" });
    donnees.statuts.forEach((st, i) => {
      const v = donnees.comptagesStatuts[i];
      const h = Math.round((v / maxV) * (base - haut));
      const cx = zoneX + pas * i + pas / 2;
      const c = (COULEURS_STATUT[st] && COULEURS_STATUT[st].texte) || "#3b5bdb";
      if (h > 0) pdf.rect(cx - lb / 2, base - h, lb, h, { fill: c });
      pdf.texte(cx, base - h - 4, String(v), { taille: 8.5, gras: true, align: "center" });
      pdf.decouper(st, pas - 4, 6.8, false, 3).forEach((t, k) => pdf.texte(cx, base + 11 + k * 8, t, { taille: 6.8, align: "center", couleur: "#374151" }));
    });
  }

  // Actions à faire par porteur (barres horizontales empilées)
  const xP = MARGE + largeurStatuts + 12, wP = L - MARGE - xP;
  carte(xP, yG, wP, hG, "Actions à faire par porteur");
  {
    pdf.rect(xP + 10, yG + 24, 7, 7, { fill: "#e07b1f" });
    pdf.texte(xP + 20, yG + 30, "À faire", { taille: 7, couleur: GRIS });
    pdf.rect(xP + 58, yG + 24, 7, 7, { fill: "#d64545" });
    pdf.texte(xP + 68, yG + 30, "En retard", { taille: 7, couleur: GRIS });
    const MAXP = 9;
    let liste = donnees.porteurs.map((p, i) => ({ nom: p, ok: donnees.porteursNonRetard[i], retard: donnees.porteursRetard[i] }));
    if (liste.length > MAXP) {
      const reste = liste.slice(MAXP - 1);
      liste = liste.slice(0, MAXP - 1).concat([{ nom: "Autres (" + reste.length + ")", ok: reste.reduce((a, r) => a + r.ok, 0), retard: reste.reduce((a, r) => a + r.retard, 0) }]);
    }
    if (!liste.length) pdf.texte(xP + 10, yG + 60, "Aucune action à faire.", { taille: 8, couleur: GRIS });
    const maxT = Math.max(1, ...liste.map(r => r.ok + r.retard));
    const labelW = 112, zoneBarre = wP - 20 - labelW - 24;
    liste.forEach((r, i) => {
      const y = yG + 42 + i * 15;
      pdf.texte(xP + 10 + labelW - 4, y + 8, pdf.decouper(r.nom, labelW - 6, 7.5, false, 1)[0] || "", { taille: 7.5, align: "right", couleur: "#374151" });
      const wOk = Math.round(r.ok / maxT * zoneBarre), wRe = Math.round(r.retard / maxT * zoneBarre);
      if (wOk > 0) pdf.rect(xP + 10 + labelW, y, wOk, 10, { fill: "#e07b1f" });
      if (wRe > 0) pdf.rect(xP + 10 + labelW + wOk, y, wRe, 10, { fill: "#d64545" });
      pdf.texte(xP + 10 + labelW + wOk + wRe + 4, y + 8, String(r.ok + r.retard), { taille: 7.5, gras: true });
    });
  }

  // Actions faites / à faire par semaine
  const yS = yG + hG + 12, hS = BAS - yS - 4;
  carte(MARGE, yS, L - 2 * MARGE, hS, "Actions faites / à faire par semaine");
  {
    const leg = [["Faites", "#1f9d5f"], ["En retard", "#d64545"], ["Cette semaine", "#e07b1f"], ["Plus tard", "#3b5bdb"]];
    let xl = MARGE + 190;
    leg.forEach(([nom, c]) => {
      pdf.rect(xl, yS + 9, 7, 7, { fill: c });
      pdf.texte(xl + 10, yS + 15, nom, { taille: 7, couleur: GRIS });
      xl += 14 + pdf.largeurTexte(nom, 7, false) + 14;
    });
    const n = donnees.semaines.length;
    if (!n) pdf.texte(MARGE + 10, yS + 40, "Aucune donnée disponible.", { taille: 8, couleur: GRIS });
    else {
      const zoneX = MARGE + 14, zoneL = L - 2 * MARGE - 28;
      const base = yS + hS - 24, haut = yS + 34;
      const pas = zoneL / n, lb = Math.min(22, pas - 3);
      const maxV = Math.max(1, ...donnees.semaines.map((_, i) => donnees.semainesFaites[i] + donnees.semainesNonFaites[i]));
      pdf.ligne(zoneX, base, zoneX + zoneL, base, { couleur: "#d9dee7" });
      const chaque = Math.max(1, Math.ceil(24 / pas));
      let xAuj = null;
      donnees.semaines.forEach((s, i) => {
        const cx = zoneX + pas * i + pas / 2;
        const hF = Math.round(donnees.semainesFaites[i] / maxV * (base - haut));
        const hN = Math.round(donnees.semainesNonFaites[i] / maxV * (base - haut));
        if (hF > 0) pdf.rect(cx - lb / 2, base - hF, lb, hF, { fill: "#1f9d5f" });
        if (hN > 0) pdf.rect(cx - lb / 2, base - hF - hN, lb, hN, { fill: couleurUrgenceSemaine(s, donnees.semaineAujourdhui) });
        const total = donnees.semainesFaites[i] + donnees.semainesNonFaites[i];
        if (total > 0) pdf.texte(cx, base - hF - hN - 3, String(total), { taille: 6.5, gras: true, align: "center" });
        if (i % chaque === 0) pdf.texte(cx, base + 9, donnees.semainesLabels[i], { taille: 6, align: "center", couleur: GRIS });
        if (s === donnees.semaineAujourdhui) xAuj = cx;
      });
      if (xAuj !== null) {
        pdf.ligne(xAuj, haut - 4, xAuj, base, { couleur: "#d64545", lw: 1, tirets: true });
        pdf.texte(xAuj, haut - 13, "Aujourd'hui", { taille: 6.5, gras: true, align: "center", couleur: "#d64545" });
      }
    }
  }

  // ---------- Pages suivantes : kanban ----------
  const statuts = Object.keys(COULEURS_STATUT);
  const colonnes = statuts.map(st => ({ statut: st, lignes: [] }));
  const autres = { statut: "Autre / sans statut", lignes: [] };
  lignesEmergence.forEach(l => { (colonnes.find(c => c.statut === l.Statut) || autres).lignes.push(l); });
  if (autres.lignes.length) colonnes.push(autres);
  const rang = (l) => rangPriorite(l.Priorite);
  colonnes.forEach(c => c.lignes.sort((a, b) => (rang(a) - rang(b)) || String(a.Titre || "").localeCompare(String(b.Titre || ""))));
  colonnes.forEach(c => { c.suivant = 0; });

  const nbCol = colonnes.length, ecart = 6;
  const largeurCol = (L - 2 * MARGE - (nbCol - 1) * ecart) / nbCol;
  let premierePage = true;
  while (premierePage || colonnes.some(c => c.suivant < c.lignes.length)) {
    pdf.nouvellePage();
    enTete(premierePage ? "Kanban des demandes par statut" : "Kanban des demandes par statut (suite)");
    // légende des priorités
    let xl = MARGE;
    prioritesDefinies().map(p => [p.code, p.couleur]).concat([["Sans priorité", COULEUR_SANS_PRIORITE]]).forEach(([nom, coul]) => {
      pdf.rect(xl, 60, 8, 8, { fill: coul });
      pdf.texte(xl + 12, 67, nom, { taille: 7.5, couleur: GRIS });
      xl += 20 + pdf.largeurTexte(nom, 7.5, false) + 10;
    });
    const yTop = 76;
    colonnes.forEach((col, ci) => {
      const x = MARGE + ci * (largeurCol + ecart);
      const c = COULEURS_STATUT[col.statut] || { fond: "#f3f4f6", texte: "#374151" };
      pdf.rect(x, yTop, largeurCol, BAS - yTop, { fill: "#f3f4f6" });
      pdf.rect(x, yTop, largeurCol, 22, { fill: c.fond });
      const titreCol = pdf.decouper(col.statut, largeurCol - 26, 7.5, true, 1)[0];
      pdf.texte(x + 5, yTop + 14, titreCol, { taille: 7.5, gras: true, couleur: c.texte });
      pdf.texte(x + largeurCol - 5, yTop + 14, String(col.lignes.length), { taille: 7.5, gras: true, couleur: c.texte, align: "right" });
      let y = yTop + 28;
      while (col.suivant < col.lignes.length) {
        const l = col.lignes[col.suivant];
        const titreL = pdf.decouper(l.Titre || "Sans titre", largeurCol - 18, 7.2, true, 4);
        const detail = pdf.decouper([l.Porteurs, l.Organisation].filter(Boolean).join(" · "), largeurCol - 18, 6.3, false, 2);
        const hC = 8 + titreL.length * 8.6 + (detail.length ? 2 + detail.length * 7.4 : 0);
        if (y + hC > BAS - 4) break;
        const coul = couleursPrioritePdf(l.Priorite);
        pdf.rect(x + 4, y, largeurCol - 8, hC, { fill: coul.fond, stroke: "#e2e5ea", lw: 0.4 });
        pdf.rect(x + 4, y, 3, hC, { fill: coul.barre });
        titreL.forEach((t, k) => pdf.texte(x + 11, y + 9 + k * 8.6, t, { taille: 7.2, gras: true }));
        detail.forEach((t, k) => pdf.texte(x + 11, y + 9 + titreL.length * 8.6 + 2 + k * 7.4 - 1, t, { taille: 6.3, couleur: GRIS }));
        y += hC + 4;
        col.suivant++;
      }
    });
    premierePage = false;
  }

  // Pieds de page : numérotation, ajoutée une fois le nombre de pages connu.
  const total = pdf.nombrePages();
  for (let i = 0; i < total; i++) {
    pdf.surPage(i);
    pdf.ligne(MARGE, H - 22, L - MARGE, H - 22, { couleur: "#d9dee7" });
    pdf.texte(MARGE, H - 11, "Équipe Émergence", { taille: 7.5, couleur: GRIS });
    pdf.texte(L - MARGE, H - 11, "Page " + (i + 1) + " / " + total, { taille: 7.5, couleur: GRIS, align: "right" });
  }
  return { pdf, dateTexte };
}

function genererOctetsPdfActivite() {
  const { pdf, dateTexte } = construirePdfActivite();
  return pdf.finir("Émergence — Activité (" + dateTexte + ")");
}

async function exporterPdfActivite() {
  const btn = document.getElementById("btn-export-pdf-activite");
  const msg = document.getElementById("msg-export-pdf-activite");
  if (btn) btn.disabled = true;
  if (msg) msg.textContent = "Génération du PDF…";
  try {
    const octets = genererOctetsPdfActivite();
    telechargerBlob(new Blob([octets], { type: "application/pdf" }), "activite_emergence_" + new Date().toISOString().slice(0, 10) + ".pdf");
    if (msg) msg.textContent = "PDF généré.";
  } catch (e) {
    console.error("Export PDF :", e);
    if (msg) msg.textContent = "Erreur : " + e.message;
  } finally {
    if (btn) btn.disabled = false;
  }
}

function telechargerBlob(blob, nomFichier) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nomFichier;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ===== Export CSV de la liste des demandes (v0.166) =====
// Colonnes = colonnes affichées (dans l'ordre courant), lignes = demandes filtrées, dans l'ordre du tri.
// Séparateur « ; » + BOM UTF-8 pour une ouverture directe dans Excel français. Dates sans heure.
function echapperCsv(v) {
  const t = v === null || v === undefined ? "" : String(v);
  return /[";\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
}
function valeurCsvColonne(ligne, col) {
  switch (col) {
    case "Priorite": return ligne.Priorite || "";
    case "Statut": return ligne.Statut || "";
    case "Cloturee": return estArchivee(ligne) ? "Oui" : "Non";
    case "Etat": return etatsDeLigne(ligne).map(e => e.icone + " " + e.libelle).join(", ");
    case "Date_de_derniere_modification": { const t = epochDerniereModifDemande(ligne.id); return t === null ? "" : formaterDate(t); }
    case "Activite_rida": { const a = (activiteRidaCache && activiteRidaCache.get(ligne.id)) || { sem: 0, mois: 0, avant: 0 };
      return "7 j : " + a.sem + " / 8-30 j : " + a.mois + " / avant : " + a.avant; }
    case "Date_de_soumission": case "Date_Proposition": case "Date_Go_NoGo_SDID": case "Date_MVP_previsionnelle": case "Date_MVP_realisee":
      return formaterDate(ligne[col]) || "";
    case "Date_1er_atelier": return formaterDate(datePremierAtelier(ligne.id)) || "";
    case "Delai_SD": case "Delai_MAD": { const r = delaiListe(ligne, col); return r.n === null ? "" : r.n + " j" + (r.enCours ? " (en cours)" : ""); }
    case "Organisation": return ligne.Organisation || "";
    case "Sponsor": return nomActeur(ligne.Sponsor) || "";
    case "Porteurs": return ligne.Porteurs || "";
    case "Titre": return ligne.Titre || "";
    case "Ref_BRM": return refBrm(ligne) || "";
    case "Ref_Emergence": return refDemande(ligne.id);
    case "Typologie_de_la_demande": return typologiesDeLigne(ligne).join(", ");
    case "Tag": return tagsDeLigne(ligne).join(", ");
    case "Offres_Services": return osDeLigne(ligne).join(", ");
    case "Parties_prenantes_concernees": return nomActeur(ligne.Parties_prenantes_concernees) || "";
    case "Action_ouverte": {
      const r = ridaAAfficherDansListe(ligne.id);
      if (!r) return "";
      const clos = r.RIDA === "A" && !!r.Fait_le;
      return [r.RIDA || "?", formaterDate(r.Pour_le), r.Porteur ? "(" + r.Porteur + ")" : "", clos ? "[Clos]" : "", r.Description || ""].filter(Boolean).join(" ");
    }
    default: return "";
  }
}
function construireCsvListe() {
  const cols = ORDRE_COLONNES.filter(c => c !== "Ppt" && colonnesVisibles.has(c));
  activiteRidaCache = activiteRidaParDemande();
  const lignes = trierLignes(appliquerFiltres(lignesEmergence));
  const rows = [cols.map(c => echapperCsv(LIBELLES_COLONNES[c] || c)).join(";")];
  for (const l of lignes) rows.push(cols.map(c => echapperCsv(valeurCsvColonne(l, c))).join(";"));
  return { texte: "\uFEFF" + rows.join("\r\n"), nbLignes: lignes.length };
}
function exporterListeCsv() {
  const { texte } = construireCsvListe();
  const d = new Date();
  const dateTxt = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  telechargerBlob(new Blob([texte], { type: "text/csv;charset=utf-8" }), "demandes_emergence_" + dateTxt + ".csv");
}
const btnExportCsvListe = document.getElementById("btn-export-csv-liste");
if (btnExportCsvListe) btnExportCsvListe.addEventListener("click", exporterListeCsv);

const btnExportPdfActivite = document.getElementById("btn-export-pdf-activite");
if (btnExportPdfActivite) btnExportPdfActivite.addEventListener("click", exporterPdfActivite);



// ===================== Onglet Planning =====================
// Planning hebdomadaire (lundi → dimanche) des éléments RIDA, placés au jour de leur date
// « Pour le » (à défaut « Fait le »). Filtres : types, porteur, partie prenante, titre,
// organisation, recherche générale, actions non terminées. Navigation semaine par semaine.
let planningDecalage = 0; // 0 = semaine en cours
const planningFiltres = { types: new Set(["A", "I", "D"]), porteur: "", partiePrenante: "", titre: "", organisation: "", general: "", actionsOuvertes: false, flags: new Set() };
let planningMode = "rida"; // "rida" | "dem-passe" | "dem-dernier"
let planningEmpiler = "";                     // v0.289 : "" (aucun) | "porteur" | "demandeur" : empile les éléments dans chaque jour
const planningPilesDepliees = new Set();      // clés « jour|critère|valeur » dépliées (les piles sont repliées par défaut)
const JOURS_COURTS = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];

function datePlanningRida(r) {
  if (typeof r.Pour_le === "number" && r.Pour_le) return r.Pour_le;
  if (typeof r.Fait_le === "number" && r.Fait_le) return r.Fait_le;
  return null;
}

function nomsPartiesPrenantesDemande(demandeId) {
  const l = lignesEmergence.find(x => x.id === demandeId);
  if (!l) return [];
  return nettoyerIdsActeurs(refListVersIds(l.Parties_prenantes_concernees).map(Number)).map(nomActeurParId);
}

// En-tête des vignettes du planning : organisation (visible), puis sponsor dessous.
function enteteOrgSponsor(d) {
  const org = String(d.organisation || "").trim(), sp = String(d.sponsor || "").trim();
  return (org ? "<div class='planning-carte-org'>" + escapeHtml(org) + "</div>" : "") + (sp ? "<div class='planning-carte-sponsor'>" + escapeHtml(sp) + "</div>" : "");
}

function ridaPassePlanning(r) {
  const f = planningFiltres;
  if (estLigneJournalAuto(r)) return false;
  if (!f.types.has(r.RIDA)) return false;
  if (f.actionsOuvertes && r.RIDA === "A" && r.Fait_le) return false;
  if (f.flags.size) { const fl = flagEnTete(r.Description); if (!fl || !f.flags.has(fl.emoji)) return false; } // plusieurs flags : l'un ou l'autre
  if (f.porteur && (r.Porteur || "") !== f.porteur) return false;
  const demandeId = idDepuisRef(r.ID2);
  const d = nomDemandeParId2(r.ID2);
  const ligne = lignesEmergence.find(x => x.id === demandeId);
  const norm = normaliserTexteRecherche;
  if (f.organisation && ((ligne && ligne.Organisation) || "") !== f.organisation) return false;
  if (f.titre && norm(d.titre || "").indexOf(norm(f.titre)) === -1) return false;
  const pps = nomsPartiesPrenantesDemande(demandeId);
  if (f.partiePrenante && !pps.some(n => norm(n).indexOf(norm(f.partiePrenante)) !== -1)) return false;
  if (f.general) {
    const foin = norm([r.Description, r.Porteur, d.titre, d.objet, d.sponsor, d.organisation, d.statut, LIBELLES_TYPE_RIDA[r.RIDA]].concat(pps).join(" "));
    if (!f.general.split(/\s+/).filter(Boolean).every(mot => foin.indexOf(norm(mot)) !== -1)) return false;
  }
  return true;
}

function remplirListesFiltresPlanning() {
  const selP = document.getElementById("planning-porteur"), selO = document.getElementById("planning-organisation");
  const dl = document.getElementById("datalist-planning-pp");
  if (selP) {
    const porteurs = [...new Set(ridaToutes.map(r => r.Porteur).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    selP.innerHTML = "<option value=''>Tous les porteurs</option>" + porteurs.map(v => "<option value=\"" + escapeHtml(v) + "\"" + (v === planningFiltres.porteur ? " selected" : "") + ">" + escapeHtml(v) + "</option>").join("");
  }
  if (selO) {
    const orgs = [...new Set(lignesEmergence.map(l => l.Organisation).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    selO.innerHTML = "<option value=''>Toutes les organisations</option>" + orgs.map(v => "<option value=\"" + escapeHtml(v) + "\"" + (v === planningFiltres.organisation ? " selected" : "") + ">" + escapeHtml(v) + "</option>").join("");
  }
  const zf = document.getElementById("planning-flags");
  if (zf) {
    const fl = flagsRida();
    [...planningFiltres.flags].forEach(e => { if (!fl.some(f => f.emoji === e)) planningFiltres.flags.delete(e); });
    zf.innerHTML = fl.length ? "<span class='planning-flags-lib'>Flags :</span>" + fl.map(f => "<button type='button' class='planning-flag-btn" + (planningFiltres.flags.has(f.emoji) ? " actif" : "") + "' data-emoji=\"" + escapeHtml(f.emoji) + "\" title=\"" + escapeHtml(f.label) + "\">" + escapeHtml(f.emoji) + "</button>").join("") : "";
  }
  if (dl) dl.innerHTML = acteursTriesParNom.map(a => "<option value=\"" + escapeHtml(nomActeurParId(a.id)) + "\"></option>").join("");
}

function planningCarteDemande({ id, r }, masquerPorteur) {
        const d = nomDemandeParId2(r.ID2);
        return "<div class='planning-carte planning-carte-demande' data-demande-id='" + id + "' title=\"" + escapeHtml((d.titre || "") + "\nDernier RIDA : " + (LIBELLES_TYPE_RIDA[r.RIDA] || "") + " — " + (r.Description || "")) + "\">" +
          enteteOrgSponsor(d) +
          "<div class='planning-carte-tete'><span class='planning-carte-type'>" + escapeHtml(d.statut || "—") + "</span></div>" +
          "<div class='planning-carte-titre'><b>" + escapeHtml(d.titre || "—") + "</b></div>" +
          "<div class='planning-carte-desc'>" + escapeHtml((LIBELLES_TYPE_RIDA[r.RIDA] || "") + " : " + (r.Description || "(sans description)")) + "</div>" +
          (r.Porteur && !masquerPorteur ? "<div class='planning-carte-porteur'>" + escapeHtml(r.Porteur) + "</div>" : "") + "</div>";
}
function planningCarteRida(r, masquerPorteur) {
        const d = nomDemandeParId2(r.ID2);
        const fait = !!r.Fait_le && r.RIDA !== "I";
        return "<div class='planning-carte planning-type-" + escapeHtml(r.RIDA || "") + (fait ? " planning-fait" : "") + "' data-demande-id='" + (d.id || "") + "' title=\"" + escapeHtml((LIBELLES_TYPE_RIDA[r.RIDA] || "") + " — " + (d.titre || "") + (r.Porteur ? " — " + r.Porteur : "") + "\n" + (r.Description || "")) + "\">" +
          enteteOrgSponsor(d) +
          "<div class='planning-carte-tete'><span class='planning-carte-type'>" + escapeHtml(LIBELLES_TYPE_RIDA[r.RIDA] || r.RIDA || "—") + "</span>" + (fait ? "<span class='planning-carte-ok'>✓ fait</span>" : "") + "</div>" +
          // 2e ligne : titre de la demande (petit, gras) suivi du sponsor entre parenthèses ;
          // dernière ligne : porteur de la ligne RIDA.
          "<div class='planning-carte-titre'><b>" + escapeHtml(d.titre || "—") + "</b></div>" +
          "<div class='planning-carte-desc'>" + escapeHtml(r.Description || "(sans description)") + "</div>" +
          (r.Porteur && !masquerPorteur ? "<div class='planning-carte-porteur'>" + escapeHtml(r.Porteur) + "</div>" : "") + "</div>";
}
// Contenu d'un jour : liste simple, ou (option « Empiler par… ») une pile par porteur / demandeur.
// Pile repliée : la 1re fiche avec, derrière, des fiches légèrement décalées ; clic = déplier.
function planningHtmlJour(items, modeDemandes, jour) {
  const carte = (it, m) => modeDemandes ? planningCarteDemande(it, m) : planningCarteRida(it, m);
  const parDemandeur = planningEmpiler === "demandeur";
  const idDe = (it) => modeDemandes ? it.id : idDepuisRef(it.ID2);
  const cleDe = (it) => {
    if (!parDemandeur) return String((modeDemandes ? it.r : it).Porteur || "").trim() || "(sans porteur)";
    const l = lignesEmergence.find(x => x.id === idDe(it));
    return (l && personnesTexte(l.Sponsor)) || "(sans demandeur)";
  };
  if (!planningEmpiler) return items.map(it => carte(it, false)).join("");
  const piles = new Map();
  items.forEach(it => { const k = cleDe(it); if (!piles.has(k)) piles.set(k, []); piles.get(k).push(it); });
  return [...piles.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], "fr")).map(([nom, liste]) => {
    const cle = jour + "|" + planningEmpiler + "|" + nom, depliee = planningPilesDepliees.has(cle);
    const tete = "<div class='planning-pile-tete' data-pile=\"" + escapeHtml(cle) + "\" title='Cliquer pour " + (depliee ? "replier" : "déplier") + " la pile'>" +
      "<span class='planning-pile-fleche'>" + (depliee ? "▾" : "▸") + "</span> " + escapeHtml(nom) + " <span class='planning-nb'>" + liste.length + "</span></div>";
    if (liste.length === 1) return "<div class='planning-pile planning-pile-seule'>" + tete + carte(liste[0], true) + "</div>";
    if (depliee) return "<div class='planning-pile'>" + tete + liste.map(it => carte(it, true)).join("") + "</div>";
    const fantomes = Math.min(liste.length - 1, 3);
    let g = ""; for (let k = fantomes; k >= 1; k--) g += "<div class='planning-fantome' style='transform:translate(" + (k * 5) + "px," + (k * 5) + "px);z-index:" + (10 - k) + ";'></div>";
    return "<div class='planning-pile planning-pile-repliee'>" + tete +
      "<div class='planning-pile-tas' data-pile=\"" + escapeHtml(cle) + "\" style='margin:0 " + (fantomes * 5) + "px " + (fantomes * 5 + 4) + "px 0;' title='Cliquer pour déplier'>" + g +
      "<div class='planning-pile-dessus'>" + carte(liste[0], true) + "</div></div></div>";
  }).join("");
}

function afficherPlanning() {
  const grille = document.getElementById("planning-grille");
  if (!grille) return;
  remplirListesFiltresPlanning();
  const lundi = lundiDeSemaineEpoch(aujourdHuiEpoch()) + planningDecalage * 7 * 24 * 3600;
  const dimanche = lundi + 6 * 24 * 3600;
  const lib = document.getElementById("planning-libelle-semaine");
  if (lib) lib.textContent = libelleSemaineReporting(lundi, dimanche, numeroSemaineIso(lundi)) + (planningDecalage === 0 ? " (en cours)" : "");
  const aujourdhui = aujourdHuiEpoch();
  const retenus = ridaToutes.filter(ridaPassePlanning);
  const sansDate = retenus.filter(r => !datePlanningRida(r)).length;
  const ordreType = { A: 0, D: 1, I: 2 };
  // Mode « Demandes » : une carte par demande, placée à la date d'une de ses lignes RIDA
  // (lignes retenues par les filtres, hors lignes automatiques).
  const modeDemandes = planningMode !== "rida";
  const parDemande = new Map();
  if (modeDemandes) {
    const dates = new Map();
    retenus.forEach(r => {
      const dt = datePlanningRida(r), id = idDepuisRef(r.ID2);
      if (!dt || !id) return;
      if (planningMode === "dem-passe" && dt > aujourdhui) return;
      const cur = dates.get(id);
      if (!cur || dt > cur.dt) dates.set(id, { dt, r });
    });
    dates.forEach((v, id) => parDemande.set(id, v));
  }
  let total = 0;
  let html = "";
  for (let i = 0; i < 7; i++) {
    const jour = lundi + i * 24 * 3600;
    const demJour = modeDemandes ? [...parDemande.entries()].filter(([, v]) => v.dt === jour).map(([id, v]) => ({ id, r: v.r })).sort((a, b) => a.id - b.id) : [];
    const items = modeDemandes ? demJour : retenus.filter(r => datePlanningRida(r) === jour)
      .sort((a, b) => (a.Fait_le ? 1 : 0) - (b.Fait_le ? 1 : 0) || (ordreType[a.RIDA] ?? 9) - (ordreType[b.RIDA] ?? 9) || String(nomDemandeParId2(a.ID2).titre).localeCompare(String(nomDemandeParId2(b.ID2).titre)));
    total += items.length;
    html += "<div class='planning-jour" + (jour === aujourdhui ? " planning-aujourdhui" : "") + (i >= 5 ? " planning-weekend" : "") + "'>" +
      "<div class='planning-jour-entete'>" + JOURS_COURTS[i] + " " + formaterDate(jour).slice(0, 5) + (items.length ? " <span class='planning-nb'>" + items.length + "</span>" : "") + "</div>" +
      (items.length ? planningHtmlJour(items, modeDemandes, jour) : "<div class='planning-vide'>—</div>") + "</div>";
  }
  grille.innerHTML = html;
  const nb = document.getElementById("planning-compteur");
  if (nb) nb.textContent = total + (modeDemandes ? " demande" : " élément") + (total > 1 ? "s" : "") + " cette semaine" + (modeDemandes ? "" : sansDate ? " · " + sansDate + " sans date (non affiché" + (sansDate > 1 ? "s" : "") + ")" : "");
  grille.querySelectorAll(".planning-pile-tete, .planning-pile-tas").forEach(el => el.addEventListener("click", (e) => {
    e.stopPropagation(); // un clic sur un tas replié le déplie (n'ouvre pas la demande)
    const cle = el.getAttribute("data-pile"); if (planningPilesDepliees.has(cle)) planningPilesDepliees.delete(cle); else planningPilesDepliees.add(cle);
    afficherPlanning();
  }, true));
  grille.querySelectorAll(".planning-carte[data-demande-id]").forEach(el => el.addEventListener("click", () => {
    const id = parseInt(el.getAttribute("data-demande-id"), 10);
    if (!id) return;
    basculerVue("demandes");
    selectionnerLigne(id);
  }));
}

(function initPlanning() {
  const $ = (id) => document.getElementById(id);
  if (!$("planning-grille")) return;
  $("planning-precedente").addEventListener("click", () => { planningDecalage--; afficherPlanning(); });
  $("planning-suivante").addEventListener("click", () => { planningDecalage++; afficherPlanning(); });
  $("planning-aujourdhui").addEventListener("click", () => { planningDecalage = 0; afficherPlanning(); });
  $("planning-flags").addEventListener("click", (e) => {
    const b = e.target.closest(".planning-flag-btn");
    if (!b) return;
    const em = b.getAttribute("data-emoji");
    if (planningFiltres.flags.has(em)) planningFiltres.flags.delete(em); else planningFiltres.flags.add(em);
    afficherPlanning();
  });
  $("planning-empiler").addEventListener("change", (e) => { planningEmpiler = e.target.value; afficherPlanning(); });
  $("planning-mode").addEventListener("change", (e) => { planningMode = e.target.value; afficherPlanning(); });
  document.querySelectorAll(".planning-type-chk").forEach(cb => cb.addEventListener("change", () => {
    if (cb.checked) planningFiltres.types.add(cb.value); else planningFiltres.types.delete(cb.value);
    afficherPlanning();
  }));
  const lier = (id, cle, evt) => $(id).addEventListener(evt || "input", (e) => { planningFiltres[cle] = e.target.value; afficherPlanning(); });
  lier("planning-porteur", "porteur", "change");
  lier("planning-organisation", "organisation", "change");
  lier("planning-pp", "partiePrenante");
  lier("planning-titre", "titre");
  lier("planning-general", "general");
  $("planning-actions-ouvertes").addEventListener("change", (e) => { planningFiltres.actionsOuvertes = e.target.checked; afficherPlanning(); });
  $("planning-reset").addEventListener("click", () => {
    Object.assign(planningFiltres, { types: new Set(["A", "I", "D"]), porteur: "", partiePrenante: "", titre: "", organisation: "", general: "", actionsOuvertes: false, flags: new Set() });
    document.querySelectorAll(".planning-type-chk").forEach(cb => { cb.checked = true; });
    ["planning-pp", "planning-titre", "planning-general"].forEach(id => { $(id).value = ""; });
    $("planning-actions-ouvertes").checked = false;
    afficherPlanning();
  });
})();

// ===================== Onglet Reporting hebdomadaire =====================
// Résumé d'une semaine (lundi → dimanche) : les lignes RIDA faites dans la semaine (Actions,
// Informations, Décisions) et les Actions / Décisions prévues la semaine suivante (Pour le dans la
// semaine suivante, pas encore faites). Les lignes automatiques du journal des modifications
// (« Champ « X » modifié ») sont exclues. Regroupé par demande, exportable en PDF.
const JOURS_SEMAINE_S = 7 * 24 * 3600;
let reportingDecalageSemaines = 0; // 0 = semaine en cours, -1 = précédente, +1 = suivante
let reportingPorteur = "";         // "" = tous les porteurs

function numeroSemaineIso(epochLundi) {
  const d = new Date(epochLundi * 1000);
  const jeudi = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 3));
  const debutAnnee = new Date(Date.UTC(jeudi.getUTCFullYear(), 0, 1));
  return Math.ceil((((jeudi - debutAnnee) / 86400000) + 1) / 7);
}

function lundiReporting() {
  return lundiDeSemaineEpoch(aujourdHuiEpoch()) + reportingDecalageSemaines * JOURS_SEMAINE_S;
}

function estLigneJournalAuto(r) {
  return r.RIDA === "I" && (REGEX_LIGNE_JOURNAL.test(String(r.Description || "")) || estLigneChangementEtat(r));
}

// Regroupe des lignes RIDA par demande (statut puis titre) ; chaque groupe : { demande, lignes }.
function grouperLignesParDemande(lignes, cleDate) {
  const groupes = new Map();
  lignes.forEach(r => {
    const d = nomDemandeParId2(r.ID2);
    const k = d.id || 0;
    if (!groupes.has(k)) groupes.set(k, { demande: d, lignes: [] });
    groupes.get(k).lignes.push(r);
  });
  const liste = [...groupes.values()];
  liste.forEach(g => g.lignes.sort((a, b) => (a[cleDate] || 0) - (b[cleDate] || 0) || String(a.RIDA).localeCompare(String(b.RIDA))));
  liste.sort((a, b) => rangStatut(a.demande.statut) - rangStatut(b.demande.statut) || String(a.demande.titre).localeCompare(String(b.demande.titre)));
  return liste;
}

function comptagesParType(lignes) {
  return { A: lignes.filter(r => r.RIDA === "A").length, I: lignes.filter(r => r.RIDA === "I").length, D: lignes.filter(r => r.RIDA === "D").length };
}

function libelleComptages(c) {
  const morceaux = [];
  if (c.A) morceaux.push(c.A + " action" + (c.A > 1 ? "s" : ""));
  if (c.I) morceaux.push(c.I + " information" + (c.I > 1 ? "s" : ""));
  if (c.D) morceaux.push(c.D + " décision" + (c.D > 1 ? "s" : ""));
  return morceaux.join(" · ");
}

function calculerReporting() {
  const lundi = lundiReporting();
  const dimanche = lundi + 6 * 24 * 3600;
  const lundiSuivant = lundi + JOURS_SEMAINE_S;
  const dimancheSuivant = lundiSuivant + 6 * 24 * 3600;
  const utiles = ridaToutes.filter(r => !estLigneJournalAuto(r));
  const dansPorteur = (r) => !reportingPorteur || (r.Porteur || "") === reportingPorteur;
  const faitesToutes = utiles.filter(r => typeof r.Fait_le === "number" && r.Fait_le >= lundi && r.Fait_le < lundiSuivant);
  const prevuesToutes = utiles.filter(r => (r.RIDA === "A" || r.RIDA === "D") && !r.Fait_le &&
    typeof r.Pour_le === "number" && r.Pour_le >= lundiSuivant && r.Pour_le < lundiSuivant + JOURS_SEMAINE_S);
  const porteurs = [...new Set(faitesToutes.concat(prevuesToutes).map(r => r.Porteur || "").filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const faites = faitesToutes.filter(dansPorteur);
  const prevues = prevuesToutes.filter(dansPorteur);
  return {
    lundi, dimanche, lundiSuivant, dimancheSuivant, porteurs,
    numero: numeroSemaineIso(lundi), numeroSuivant: numeroSemaineIso(lundiSuivant),
    faites, prevues,
    groupesFaites: grouperLignesParDemande(faites, "Fait_le"),
    groupesPrevues: grouperLignesParDemande(prevues, "Pour_le")
  };
}

function libelleSemaineReporting(debut, fin, numero) {
  return "Semaine " + numero + " · du " + formaterDate(debut) + " au " + formaterDate(fin);
}

function htmlGroupesReporting(groupes, cleDate, libelleDate) {
  if (!groupes.length) return "<div class='reporting-vide'>Aucune ligne.</div>";
  return groupes.map(g => {
    const d = g.demande;
    return "<div class='reporting-groupe'>" +
      "<div class='reporting-groupe-entete' data-demande-id='" + (d.id || "") + "' title='Ouvrir la fiche de la demande'>" +
      "<b>" + escapeHtml(d.titre) + "</b> " + (d.statut ? badgeStatut(d.statut) : "") +
      "<span class='reporting-groupe-meta'>" + escapeHtml([d.sponsor, d.organisation].filter(Boolean).join(" · ")) + "</span></div>" +
      "<table class='reporting-lignes'><tbody>" +
      g.lignes.map(r =>
        "<tr><td class='reporting-type reporting-type-" + escapeHtml(r.RIDA || "") + "'>" + escapeHtml(LIBELLES_TYPE_RIDA[r.RIDA] || r.RIDA || "—") + "</td>" +
        "<td class='reporting-date'>" + formaterDate(r[cleDate]) + "</td>" +
        "<td class='reporting-porteur'>" + (r.Porteur ? escapeHtml(r.Porteur) : "—") + "</td>" +
        "<td class='reporting-description'>" + escapeHtml(r.Description || "") + "</td></tr>"
      ).join("") + "</tbody></table></div>";
  }).join("");
}

// --- Mouvements de la semaine (v0.166) : kanban, une demande par ligne ---
// Fenêtre : 1 semaine, 3 semaines ou 1 mois (30 jours) se terminant aujourd'hui (semaine en cours) ou le dimanche de la semaine affichée.
// Une demande y figure si elle est nouvelle (date d'entrée dans la fenêtre) ou si son statut a changé (lignes RIDA
// « Changement d'état »). Elle est placée dans la colonne de son statut actuel ; une flèche part du statut d'origine
// (date du dernier changement sur la flèche).
let periodeMouvementsJours = 7; // 7 = 1 semaine, 21 = 3 semaines, 30 = 1 mois
function fenetreMouvementsReporting() {
  const fin = reportingDecalageSemaines === 0 ? aujourdHuiEpoch() : lundiReporting() + 6 * 24 * 3600;
  return { debut: fin - (periodeMouvementsJours - 1) * 24 * 3600, fin };
}
function dateCourteMouvement(epoch) {
  const d = new Date(epoch * 1000);
  return String(d.getUTCDate()).padStart(2, "0") + "/" + String(d.getUTCMonth() + 1).padStart(2, "0");
}
function calculerMouvementsSemaine() {
  const { debut, fin } = fenetreMouvementsReporting();
  const parDemande = new Map();
  ridaToutes.filter(r => estLigneChangementEtat(r) && typeof r.Pour_le === "number" && r.Pour_le >= debut && r.Pour_le <= fin)
    .sort((a, b) => a.Pour_le - b.Pour_le || a.id - b.id)
    .forEach(r => { const id = idDepuisRef(r.ID2); if (!parDemande.has(id)) parDemande.set(id, []); parDemande.get(id).push(r); });
  const mouvements = [];
  lignesEmergence.forEach(l => {
    const nouvelle = typeof l.Date_de_soumission === "number" && l.Date_de_soumission >= debut && l.Date_de_soumission <= fin;
    const lignes = parDemande.get(l.id) || [];
    const actuel = normaliserStatut(l.Statut) || NOM_STATUT.nouveau;
    let origine = null, dateChangement = null;
    if (lignes.length) {
      origine = normaliserStatut(REGEX_CHANGEMENT_ETAT.exec(lignes[0].Description)[1]);
      dateChangement = lignes[lignes.length - 1].Pour_le;
      if (origine === actuel) origine = null; // aller-retour : retour au point de départ
    }
    if (!nouvelle && !origine) return;
    mouvements.push({ ligne: l, nouvelle, origine, actuel, date: origine ? dateChangement : l.Date_de_soumission, dateEntree: l.Date_de_soumission });
  });
  mouvements.sort((a, b) => (b.date || 0) - (a.date || 0) || b.ligne.id - a.ligne.id);
  return { debut, fin, mouvements };
}
function detailsMouvement(m) {
  const l = m.ligne;
  const sponsor = nomActeurParId(Number(l.Sponsor)) || "";
  const parties = refListVersIds(l.Parties_prenantes_concernees).map(Number).map(nomActeurParId).filter(Boolean).join(", ");
  const rows = [refDemande(l.id) + " — " + (l.Titre || "Sans titre")];
  if (m.origine) rows.push("Statut : " + m.origine + " → " + m.actuel + " (le " + formaterDate(m.date) + ")"); else rows.push("Statut : " + m.actuel);
  if (m.nouvelle) rows.push("Nouvelle demande, entrée le " + formaterDate(m.dateEntree));
  if (l.Organisation) rows.push("Organisation : " + l.Organisation);
  if (sponsor) rows.push("Demandeur : " + sponsor);
  if (l.Porteurs) rows.push("Porteur(s) : " + String(l.Porteurs).trim());
  if (parties) rows.push("Parties prenantes : " + parties);
  if (l.Priorite) rows.push("Priorité : " + l.Priorite);
  const syn = String(l.Synthese_de_la_demande || "").replace(/\s+/g, " ").trim();
  if (syn) rows.push("Synthèse : " + (syn.length > 200 ? syn.slice(0, 197) + "…" : syn));
  return rows.join("\n");
}
function htmlMouvementsSemaine() {
  const { debut, fin, mouvements } = calculerMouvementsSemaine();
  const noms = STATUTS.map(st => st.nom);
  const n = noms.length;
  const entete = "<div class='rk-ligne rk-entete'>" + noms.map(nm => "<div class='rk-col-titre'>" + badgeStatut(nm) + "</div>").join("") + "</div>";
  const lignes = mouvements.map(m => {
    const col = Math.max(0, noms.indexOf(m.actuel));
    const coul = COULEURS_STATUT[m.actuel] || { fond: "#eee", texte: "#333" };
    let fleche = "";
    if (m.origine && noms.indexOf(m.origine) >= 0 && noms.indexOf(m.origine) !== col) {
      const de = noms.indexOf(m.origine);
      const k = Math.abs(col - de), part = 100 / (k + 1);
      const retour = de > col;
      const style = retour
        ? "grid-column:" + (col + 1) + " / " + (de + 2) + ";--rk-g:" + part + "%;--rk-d:" + (part / 2) + "%"
        : "grid-column:" + (de + 1) + " / " + (col + 2) + ";--rk-g:" + (part / 2) + "%;--rk-d:" + part + "%";
      const c = (COULEURS_STATUT[m.origine] || coul).texte;
      fleche = "<div class='rk-fleche" + (retour ? " rk-retour" : "") + "' style='" + style + ";color:" + coul.texte + "' title='" + escapeHtml(m.origine + " → " + m.actuel + " le " + formaterDate(m.date)) + "'>" +
        "<span class='rk-fleche-date'>" + dateCourteMouvement(m.date) + "</span></div>";
    }
    const info = (m.nouvelle ? "＋ " : "");
    const infoDate = (m.nouvelle && !fleche) ? "<span class='rk-carte-date'>" + dateCourteMouvement(m.dateEntree) + "</span>" : "";
    const titre = refDemande(m.ligne.id) + " " + (m.ligne.Titre || "Sans titre");
    return "<div class='rk-ligne'>" + fleche +
      "<div class='rk-carte' data-demande-id='" + m.ligne.id + "' style='grid-column:" + (col + 1) + ";background:" + coul.fond + ";color:" + coul.texte + "' title=\"" + escapeHtml(detailsMouvement(m)) + "\">" +
      "<span class='rk-carte-texte'>" + info + "<b>" + escapeHtml(refDemande(m.ligne.id)) + "</b> " + escapeHtml(m.ligne.Titre || "Sans titre") + "</span>" + infoDate + "</div></div>";
  }).join("");
  const nbNouv = mouvements.filter(m => m.nouvelle).length, nbChg = mouvements.filter(m => m.origine).length;
  const choix = [[7, "1 semaine"], [21, "3 semaines"], [30, "1 mois"]];
  const libPeriode = (choix.find(c => c[0] === periodeMouvementsJours) || choix[0])[1];
  return "<section class='reporting-section reporting-mouvements'>" +
    "<div class='rk-bandeau'><h2>Mouvements des demandes — " + libPeriode + "</h2>" +
    "<label class='rk-periode'>Période <select id='rk-periode'>" +
    choix.map(c => "<option value='" + c[0] + "'" + (c[0] === periodeMouvementsJours ? " selected" : "") + ">" + c[1] + "</option>").join("") + "</select></label>" +
    "<span class='rk-dates'>du " + formaterDate(debut) + " au " + formaterDate(fin) + "</span></div>" +
    "<div class='reporting-total'>" + mouvements.length + " demande" + (mouvements.length > 1 ? "s" : "") + " · " + nbNouv + " nouvelle" + (nbNouv > 1 ? "s" : "") + " · " + nbChg + " changement" + (nbChg > 1 ? "s" : "") + " d'état</div>" +
    (mouvements.length ? "<div class='rk' style='--rk-n:" + n + "'>" + entete + lignes + "</div>" : "<div class='reporting-vide'>Aucun mouvement sur la période.</div>") + "</section>" +
    "<div class='reporting-bloc-titre'>Liste des actions RIDA</div>";
}

function afficherReporting() {
  const conteneur = document.getElementById("contenu-reporting");
  if (!conteneur) return;
  const r = calculerReporting();
  const sel = document.getElementById("reporting-porteur");
  if (sel) {
    const valeurs = r.porteurs.slice();
    if (reportingPorteur && !valeurs.includes(reportingPorteur)) valeurs.push(reportingPorteur);
    sel.innerHTML = "<option value=''>Tous les porteurs</option>" +
      valeurs.map(v => "<option value=\"" + escapeHtml(v) + "\"" + (v === reportingPorteur ? " selected" : "") + ">" + escapeHtml(v) + "</option>").join("");
  }
  const lib = document.getElementById("reporting-libelle-semaine");
  if (lib) lib.textContent = libelleSemaineReporting(r.lundi, r.dimanche, r.numero) +
    (reportingDecalageSemaines === 0 ? " (en cours)" : "");
  const cF = libelleComptages(comptagesParType(r.faites));
  const cP = libelleComptages(comptagesParType(r.prevues));
  conteneur.innerHTML = htmlMouvementsSemaine() +
    "<section class='reporting-section'><h2>Réalisé — " + escapeHtml(libelleSemaineReporting(r.lundi, r.dimanche, r.numero)) + "</h2>" +
    "<div class='reporting-total'>" + (cF || "Rien de réalisé cette semaine") + " · " + r.groupesFaites.length + " demande" + (r.groupesFaites.length > 1 ? "s" : "") + "</div>" +
    htmlGroupesReporting(r.groupesFaites, "Fait_le") + "</section>" +
    "<section class='reporting-section'><h2>Prévu — " + escapeHtml(libelleSemaineReporting(r.lundiSuivant, r.dimancheSuivant, r.numeroSuivant)) + "</h2>" +
    "<div class='reporting-total'>" + (cP || "Rien de prévu la semaine suivante") + " · " + r.groupesPrevues.length + " demande" + (r.groupesPrevues.length > 1 ? "s" : "") + "</div>" +
    htmlGroupesReporting(r.groupesPrevues, "Pour_le") + "</section>";
  afficherSyntheseReporting();
  const selPeriode = document.getElementById("rk-periode");
  if (selPeriode) selPeriode.addEventListener("change", () => { periodeMouvementsJours = parseInt(selPeriode.value, 10) || 7; afficherReporting(); });
  conteneur.querySelectorAll(".rk-carte[data-demande-id"+"], .reporting-groupe-entete[data-demande-id]").forEach(el => {
    el.addEventListener("click", () => {
      const id = parseInt(el.getAttribute("data-demande-id"), 10);
      if (!id) return;
      basculerVue("demandes");
      selectionnerLigne(id);
    });
  });
}

(function initReporting() {
  const prec = document.getElementById("reporting-precedente");
  const suiv = document.getElementById("reporting-suivante");
  const auj = document.getElementById("reporting-aujourdhui");
  const sel = document.getElementById("reporting-porteur");
  if (prec) prec.addEventListener("click", () => { reportingDecalageSemaines--; afficherReporting(); });
  if (suiv) suiv.addEventListener("click", () => { reportingDecalageSemaines++; afficherReporting(); });
  if (auj) auj.addEventListener("click", () => { reportingDecalageSemaines = 0; afficherReporting(); });
  if (sel) sel.addEventListener("change", () => { reportingPorteur = sel.value; afficherReporting(); });
  const btnPdf = document.getElementById("btn-export-pdf-reporting");
  if (btnPdf) btnPdf.addEventListener("click", exporterPdfReporting);
  const btnSynth = document.getElementById("reporting-synthese-btn");
  if (btnSynth) btnSynth.addEventListener("click", genererSyntheseReporting);
})();

function construirePdfReporting() {
  const donnees = calculerReporting();
  const pdf = creerEcrivainPdf();
  const L = pdf.LARGEUR, H = pdf.HAUTEUR, MARGE = 28, BAS = H - 34;
  const BLEU = "#1a3a6b", GRIS = "#6b7280";
  const maintenant = new Date();
  const dateTexte = formaterDate(Math.floor(Date.UTC(maintenant.getFullYear(), maintenant.getMonth(), maintenant.getDate()) / 1000));
  const sousTitre = libelleSemaineReporting(donnees.lundi, donnees.dimanche, donnees.numero) +
    (reportingPorteur ? " · Porteur : " + reportingPorteur : "");
  const X_TYPE = MARGE + 8, X_DATE = MARGE + 78, X_PORTEUR = MARGE + 142, X_DESC = MARGE + 282;
  const W_DESC = L - MARGE - 8 - X_DESC, W_PORTEUR = X_DESC - X_PORTEUR - 8;
  const TAILLE = 8.5, INTERLIGNE = 10.5;
  let y = 0;

  function nouvellePage(suite) {
    pdf.nouvellePage();
    pdf.rect(0, 0, L, 50, { fill: BLEU });
    pdf.texte(MARGE, 31, "Émergence — Reporting hebdomadaire" + (suite ? " (suite)" : ""), { taille: 18, gras: true, couleur: "#ffffff" });
    pdf.texte(L - MARGE, 22, "Édité le " + dateTexte, { taille: 9, couleur: "#dbe4f5", align: "right" });
    pdf.texte(L - MARGE, 36, sousTitre, { taille: 9, couleur: "#dbe4f5", align: "right" });
    y = 66;
  }
  function assurerPlace(hauteur, titreSection) {
    if (y + hauteur > BAS) {
      nouvellePage(true);
      if (titreSection) { pdf.texte(MARGE, y + 10, titreSection + " (suite)", { taille: 10.5, gras: true, couleur: BLEU }); y += 20; }
    }
  }
  function section(titre, sousLibelle, groupes, cleDate) {
    assurerPlace(60, null);
    pdf.rect(MARGE, y, L - 2 * MARGE, 20, { fill: "#e8edfb" });
    pdf.texte(MARGE + 8, y + 14, titre, { taille: 11, gras: true, couleur: BLEU });
    pdf.texte(L - MARGE - 8, y + 14, sousLibelle, { taille: 8.5, couleur: GRIS, align: "right" });
    y += 28;
    if (!groupes.length) {
      pdf.texte(MARGE + 8, y + 8, "Aucune ligne.", { taille: 9, couleur: "#9ca3af" });
      y += 22;
      return;
    }
    groupes.forEach(g => {
      const d = g.demande;
      const enteteH = 17;
      const lignesPrep = g.lignes.map(r => ({
        r,
        desc: pdf.decouper(r.Description || "", W_DESC, TAILLE, false, 8),
        porteur: pdf.decouper(r.Porteur || "—", W_PORTEUR, TAILLE, false, 2)
      }));
      const hauteurLigne = (l) => Math.max(l.desc.length, l.porteur.length, 1) * INTERLIGNE + 5;
      assurerPlace(enteteH + hauteurLigne(lignesPrep[0]), titre);
      pdf.rect(MARGE, y, L - 2 * MARGE, enteteH, { fill: "#f3f4f6" });
      const titreGroupe = pdf.decouper(d.titre, 430, 9.5, true, 1)[0] || "";
      pdf.texte(MARGE + 8, y + 12, titreGroupe, { taille: 9.5, gras: true });
      const c = COULEURS_STATUT[d.statut];
      const meta = [d.statut, d.sponsor, d.organisation].filter(Boolean).join(" · ");
      pdf.texte(L - MARGE - 8, y + 12, pdf.decouper(meta, 330, 8, false, 1)[0] || "", { taille: 8, couleur: c ? c.texte : GRIS, align: "right" });
      y += enteteH;
      lignesPrep.forEach(l => {
        const h = hauteurLigne(l);
        assurerPlace(h, titre);
        const typeCouleur = l.r.RIDA === "A" ? "#c2570c" : l.r.RIDA === "D" ? "#6b21a8" : "#1e40af";
        pdf.texte(X_TYPE, y + 11, LIBELLES_TYPE_RIDA[l.r.RIDA] || l.r.RIDA || "—", { taille: TAILLE, gras: true, couleur: typeCouleur });
        pdf.texte(X_DATE, y + 11, formaterDate(l.r[cleDate]), { taille: TAILLE });
        l.porteur.forEach((t, i) => pdf.texte(X_PORTEUR, y + 11 + i * INTERLIGNE, t, { taille: TAILLE }));
        l.desc.forEach((t, i) => pdf.texte(X_DESC, y + 11 + i * INTERLIGNE, t, { taille: TAILLE }));
        pdf.ligne(MARGE, y + h, L - MARGE, y + h, { couleur: "#e5e7eb", lw: 0.4 });
        y += h;
      });
      y += 8;
    });
  }

  nouvellePage(false);
  if (reportingSynthese.texte && reportingSynthese.cle === cleReportingCourante()) {
    pdf.rect(MARGE, y, L - 2 * MARGE, 20, { fill: "#ede9fe" });
    pdf.texte(MARGE + 8, y + 14, "Synthèse", { taille: 11, gras: true, couleur: "#5b21b6" });
    y += 28;
    reportingSynthese.texte.split(/\r?\n/).forEach(par => {
      const lignes = par.trim() ? pdf.decouper(par, L - 2 * MARGE - 16, 9, false, 40) : [""];
      lignes.forEach(t => {
        assurerPlace(13, null);
        if (t) pdf.texte(MARGE + 8, y + 9, t, { taille: 9 });
        y += 12.5;
      });
    });
    y += 10;
  }
  const cF = libelleComptages(comptagesParType(donnees.faites));
  const cP = libelleComptages(comptagesParType(donnees.prevues));
  section("Réalisé — " + libelleSemaineReporting(donnees.lundi, donnees.dimanche, donnees.numero),
    cF || "Rien de réalisé", donnees.groupesFaites, "Fait_le");
  section("Prévu — " + libelleSemaineReporting(donnees.lundiSuivant, donnees.dimancheSuivant, donnees.numeroSuivant),
    cP || "Rien de prévu", donnees.groupesPrevues, "Pour_le");

  const n = pdf.nombrePages();
  for (let i = 0; i < n; i++) {
    pdf.surPage(i);
    pdf.texte(L - MARGE, H - 14, "Page " + (i + 1) + " / " + n, { taille: 8, couleur: GRIS, align: "right" });
  }
  return { pdf, dateTexte, donnees };
}

function genererOctetsPdfReporting() {
  const { pdf, donnees } = construirePdfReporting();
  return pdf.finir("Émergence — Reporting semaine " + donnees.numero);
}

function exporterPdfReporting() {
  const btn = document.getElementById("btn-export-pdf-reporting");
  const msg = document.getElementById("msg-export-pdf-reporting");
  if (btn) btn.disabled = true;
  if (msg) msg.textContent = "Génération du PDF…";
  try {
    const octets = genererOctetsPdfReporting();
    const d = calculerReporting();
    const nom = "reporting_emergence_S" + String(d.numero).padStart(2, "0") + "_" + new Date(d.lundi * 1000).toISOString().slice(0, 10) + ".pdf";
    telechargerBlob(new Blob([octets], { type: "application/pdf" }), nom);
    if (msg) msg.textContent = "PDF généré.";
  } catch (e) {
    console.error("Export PDF reporting :", e);
    if (msg) msg.textContent = "Erreur : " + e.message;
  } finally {
    if (btn) btn.disabled = false;
  }
}




// ===================== Images collées dans les champs markdown =====================
// Ctrl+V d'une image (ou glisser-déposer d'un fichier image) dans un champ markdown : l'image réduite
// est enregistrée en base64 dans la table Emergence_Images et insérée dans le texte sous la forme
// ![image](image:ID). Si l'enregistrement échoue, l'erreur est affichée et le base64 dans le texte est
// proposé (bouton). Les anciennes images ![image](attachment:ID) restent affichées.
let jetonAttachments = null; // { token, base, exp }

async function obtenirJetonAttachments(forcer) {
  if (!forcer && jetonAttachments && jetonAttachments.exp > Date.now() + 15000) return jetonAttachments;
  const r = await grist.docApi.getAccessToken({ readOnly: true });
  jetonAttachments = { token: r.token, base: r.baseUrl, exp: Date.now() + (r.ttlMsecs || 60000) };
  return jetonAttachments;
}

async function urlAttachment(id, forcerJeton) {
  try {
    const j = await obtenirJetonAttachments(forcerJeton);
    return j.base + "/attachments/" + id + "/download?auth=" + encodeURIComponent(j.token);
  } catch (e) {
    // repli : dernière adresse de l'API connue (même document que le jeton), session du navigateur
    return (jetonAttachments && jetonAttachments.base ? jetonAttachments.base : "") + "/attachments/" + id + "/download";
  }
}

// Images de la table Emergence_Images : chargée une fois (mise en cache), rechargée si un id manque.
let imagesCache = null;
let imagesChargement = null;
function chargerImagesTable(forcer) {
  if (!forcer && imagesCache) return Promise.resolve(imagesCache);
  if (imagesChargement) return imagesChargement;
  imagesChargement = (async () => {
    const t = await grist.docApi.fetchTable(TABLE_IMAGES);
    const m = new Map();
    (t.id || []).forEach((id, i) => m.set(id, (t.Donnees || [])[i]));
    imagesCache = m;
    return m;
  })().finally(() => { imagesChargement = null; });
  return imagesChargement;
}

async function resoudreImageTable(img) {
  const id = Number(img.getAttribute("data-img"));
  try {
    let m = await chargerImagesTable(false);
    if (!m.has(id)) m = await chargerImagesTable(true);
    if (m.has(id) && m.get(id)) { img.src = m.get(id); return; }
    img.alt = img.alt || "image introuvable"; img.title = "Image " + id + " introuvable dans " + TABLE_IMAGES;
  } catch (e) {
    img.title = "Table " + TABLE_IMAGES + " illisible : " + e.message;
  }
}

async function resoudreImagesAttachments(racine) {
  const imgs = (racine || document).querySelectorAll("img[data-att]:not([data-resolu]), img[data-img]:not([data-resolu])");
  for (const img of imgs) {
    img.setAttribute("data-resolu", "1");
    if (img.hasAttribute("data-img")) { resoudreImageTable(img); continue; }
    const id = img.getAttribute("data-att");
    let reessaye = false;
    img.addEventListener("error", async () => {
      if (reessaye) return;
      reessaye = true; // jeton expiré : un seul nouvel essai avec un jeton frais
      img.src = await urlAttachment(id, true);
    });
    img.src = await urlAttachment(id, false);
  }
}
new MutationObserver((mutations) => {
  if (mutations.some(m => m.addedNodes.length)) resoudreImagesAttachments(document);
}).observe(document.body, { childList: true, subtree: true });

function agrandirImageMarkdown(img) {
  const fond = document.createElement("div");
  fond.className = "lightbox-image-md";
  fond.innerHTML = "<img>";
  fond.querySelector("img").src = img.src;
  fond.addEventListener("click", () => fond.remove());
  document.body.appendChild(fond);
}

// Réduit une image trop grande (> 1600 px de large) en JPEG ; sans canvas ou si déjà raisonnable : fichier d'origine.
async function reduireImage(fichier) {
  try {
    if (!fichier.type.startsWith("image/") || fichier.type === "image/gif") return fichier;
    const url = URL.createObjectURL(fichier);
    const img = await new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = url; });
    URL.revokeObjectURL(url);
    const MAX = 1600;
    if (img.width <= MAX && fichier.size < 1500000) return fichier;
    const k = Math.min(1, MAX / img.width);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.width * k); canvas.height = Math.round(img.height * k);
    canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(ok => canvas.toBlob(ok, "image/jpeg", 0.85));
    return blob ? new File([blob], (fichier.name || "image").replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : fichier;
  } catch (e) { return fichier; }
}

// Envoi d'un fichier dans les pièces jointes du document : l'API des widgets Grist n'a pas de méthode
// d'envoi, on passe par l'API REST avec un jeton d'accès en écriture (POST {baseUrl}/attachments,
// champ multipart « upload »). Si le runtime fournit uploadAttachment, il est utilisé en priorité.
function fichierVersDataUrl(fichier) {
  return new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = ko; r.readAsDataURL(fichier); });
}

function insererTexteDansTextarea(ta, texte) {
  const d = ta.selectionStart, f = ta.selectionEnd;
  ta.value = ta.value.slice(0, d) + texte + ta.value.slice(f);
  ta.selectionStart = ta.selectionEnd = d + texte.length;
}

// Enregistre l'image (déjà réduite) dans la table Emergence_Images et renvoie l'id de la ligne.
async function enregistrerImageDansTable(reduit, nom, ligneId) {
  try {
    const tables = await grist.docApi.listTables();
    if (Array.isArray(tables) && !tables.includes(TABLE_IMAGES)) throw new Error("absente");
  } catch (e) {
    if (e.message === "absente") throw new Error("la table " + TABLE_IMAGES + " n'existe pas : lancez l'outil « Création de la table Emergence_Images »");
  }
  const dataUrl = await fichierVersDataUrl(reduit);
  const r = await grist.docApi.applyUserActions([["AddRecord", TABLE_IMAGES, null, {
    ID2: ligneId, Nom: nom, Type: reduit.type, Date_ajout: aujourdHuiEpoch(), Donnees: dataUrl
  }]]);
  const id = r && r.retValues && r.retValues[0];
  if (!Number.isInteger(id)) throw new Error("identifiant de l'image non renvoyé par Grist");
  if (imagesCache) imagesCache.set(id, dataUrl);
  return id;
}

async function ajouterImageDansChamp(textarea, fichier, ligneId, msgEl) {
  const date = formaterDate(aujourdHuiEpoch());
  if (msgEl) { msgEl.textContent = "Envoi de l'image…"; msgEl.className = "msg-sauvegarde"; }
  const reduit = await reduireImage(fichier);
  const nom = reduit.name && reduit.name !== "image.png" ? reduit.name : "image-" + date + (reduit.type === "image/jpeg" ? ".jpg" : ".png");
  let texte = null;
  let erreur = null;
  // Table Emergence_Images (image en base64 dans une table dédiée, lien image:ID dans le texte)
  {
    try {
      const imgId = await enregistrerImageDansTable(reduit, nom, ligneId);
      texte = "![image](image:" + imgId + ")";
    } catch (e) { erreur = e; }
  }
  if (!texte) {
    console.error("Envoi de l'image impossible :", erreur);
    if (msgEl) {
      msgEl.className = "msg-sauvegarde erreur";
      msgEl.textContent = "Image non ajoutée — " + erreur.message + ". ";
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = "Intégrer l'image dans le texte (base64)";
      btn.addEventListener("click", async () => {
        try {
          const petite = await reduireImage(fichier);
          textarea.focus();
          insererTexteDansTextarea(textarea, "\n![image](" + await fichierVersDataUrl(petite) + ")\n");
          textarea.dispatchEvent(new Event("input", { bubbles: true }));
          msgEl.textContent = "";
        } catch (e2) { msgEl.textContent = "Erreur : image non ajoutée (" + e2.message + ")"; }
      });
      msgEl.appendChild(btn);
    }
    return;
  }
  textarea.focus();
  insererTexteDansTextarea(textarea, "\n" + texte + "\n");
  textarea.dispatchEvent(new Event("input", { bubbles: true }));
  if (msgEl) msgEl.textContent = "";
}

function brancherCollageImage(textarea, ligneId, msgEl) {
  if (!textarea) return;
  const imagesDe = (dt) => dt ? [...(dt.files || [])].filter(f => f.type && f.type.startsWith("image/")) : [];
  textarea.addEventListener("paste", (e) => {
    let fichiers = [...((e.clipboardData && e.clipboardData.items) || [])].filter(i => i.kind === "file" && i.type.startsWith("image/")).map(i => i.getAsFile()).filter(Boolean);
    if (!fichiers.length) fichiers = imagesDe(e.clipboardData);
    if (!fichiers.length) return; // collage de texte : comportement normal
    e.preventDefault();
    fichiers.forEach(f => ajouterImageDansChamp(textarea, f, ligneId, msgEl));
  });
  textarea.addEventListener("dragover", (e) => { if (e.dataTransfer && [...(e.dataTransfer.types || [])].includes("Files")) e.preventDefault(); });
  textarea.addEventListener("drop", (e) => {
    const fichiers = imagesDe(e.dataTransfer);
    if (!fichiers.length) return;
    e.preventDefault();
    fichiers.forEach(f => ajouterImageDansChamp(textarea, f, ligneId, msgEl));
  });
}

// ===================== Suggestions de titres pour les lignes RIDA =====================
// Quand on commence à saisir la description d'une ligne RIDA (fiche ou onglet Rida), une liste de
// titres types est proposée ; {demandeur} (ou {sponsor}) = demandeur de la demande, {date} = date du jour.
const MODELES_TITRE_RIDA_DEFAUT = [
  "Tenue d'un atelier avec {demandeur} le {date}",
  "Réunion avec {demandeur} le {date}",
  "Demande de prise de contact avec {demandeur}",
  "Attribution d'un compte N8N à {demandeur}",
  "Mail de communication envoyé à {demandeur}"
];
// --- Flags de description RIDA (v0.169) : un emoji en tête du texte (réunion tél., présentiel, hackathon, appel…).
// Stocké dans la description elle-même (aucune colonne en plus) ; liste configurable (param « flags_rida »).
const PARAM_FLAGS_RIDA = "flags_rida";
const FLAGS_RIDA_DEFAUT = [
  { emoji: "🎧", label: "Réunion téléphonique" }, { emoji: "🏢", label: "Réunion en présentiel" },
  { emoji: "🚀", label: "Hackathon" }, { emoji: "📞", label: "Appel téléphonique" },
  { emoji: "🛠️", label: "Atelier" }, { emoji: "🧭", label: "Immersion métier" }, { emoji: "⚠️", label: "Important" }
];
function flagsRida() {
  const l = lireParametreJson(PARAM_FLAGS_RIDA, null);
  if (!Array.isArray(l)) return FLAGS_RIDA_DEFAUT.map(f => ({ ...f }));
  const liste = l.filter(f => f && String(f.emoji || "").trim()).map(f => ({ emoji: String(f.emoji).trim(), label: String(f.label || "").trim() }));
  // Atelier, Immersion métier et Important sont toujours proposés, même si la liste enregistrée est antérieure à leur ajout.
  FLAGS_RIDA_DEFAUT.slice(4).forEach(d => { if (!liste.some(f => f.emoji.startsWith(d.emoji.slice(0, 2)) || f.label.toLowerCase() === d.label.toLowerCase())) liste.push({ ...d }); });
  return liste;
}
function flagEnTete(texte) {
  const t = String(texte || "");
  return flagsRida().filter(f => t.startsWith(f.emoji)).sort((a, b) => b.emoji.length - a.emoji.length)[0] || null;
}
function sansFlag(texte) {
  const t = String(texte || ""), f = flagEnTete(t);
  return f ? t.slice(f.emoji.length).replace(/^\s+/, "") : t;
}
function prefixeFlag(texte) { const f = flagEnTete(texte); return f ? f.emoji + " " : ""; }
function appliquerFlagTexte(texte, emoji) {
  const cur = flagEnTete(texte), base = sansFlag(texte);
  return cur && cur.emoji === emoji ? base : emoji + " " + base; // re-cliquer le flag actif le retire
}
function barreFlagsRidaHtml() {
  const fl = flagsRida();
  if (!fl.length) return "";
  return "<div class='rida-flags'>" + fl.map(f => "<button type='button' class='btn-flag-rida' data-emoji=\"" + escapeHtml(f.emoji) + "\" title=\"" + escapeHtml(f.label) + "\">" + escapeHtml(f.emoji) + "</button>").join("") + "</div>";
}
function majBarreFlags(textarea) {
  const wrap = textarea.closest(".rida-desc-wrap");
  if (!wrap) return;
  const cur = flagEnTete(textarea.value);
  wrap.querySelectorAll(".btn-flag-rida").forEach(b => b.classList.toggle("actif", !!cur && b.getAttribute("data-emoji") === cur.emoji));
}
function texteContientFlagRida(t) { t = String(t || ""); return flagsRida().some(f => t.includes(f.emoji)); }

// Zones de recherche (demandes, RIDA, planning) : la liste des flags est proposée pendant la saisie ;
// un clic ajoute (ou retire) l'émoticône dans le champ, ce qui filtre les descriptions qui la portent.
const CHAMPS_RECHERCHE_FLAGS = ["champ-recherche-globale", "champ-recherche-actions", "planning-general"];
let popupFlagsRecherche = null;
function fermerPopupFlagsRecherche() { if (popupFlagsRecherche) { popupFlagsRecherche.el.remove(); popupFlagsRecherche = null; } }
function ouvrirPopupFlagsRecherche(champ) {
  fermerPopupFlagsRecherche();
  const html = barreFlagsRidaHtml();
  if (!html) return;
  const el = document.createElement("div");
  el.className = "popup-flags-recherche";
  el.innerHTML = html;
  document.body.appendChild(el);
  const r = champ.getBoundingClientRect();
  el.style.top = (r.bottom + 2) + "px";
  el.style.left = Math.max(4, Math.min(r.left, window.innerWidth - el.offsetWidth - 4)) + "px";
  popupFlagsRecherche = { el, champ };
  majPopupFlagsRecherche();
}
function majPopupFlagsRecherche() {
  if (!popupFlagsRecherche) return;
  const { el, champ } = popupFlagsRecherche;
  el.querySelectorAll(".btn-flag-rida").forEach(b => b.classList.toggle("actif", champ.value.includes(b.getAttribute("data-emoji"))));
}
document.addEventListener("focusin", (e) => { if (e.target.id && CHAMPS_RECHERCHE_FLAGS.includes(e.target.id)) ouvrirPopupFlagsRecherche(e.target); });
document.addEventListener("focusout", (e) => { if (e.target.id && CHAMPS_RECHERCHE_FLAGS.includes(e.target.id)) setTimeout(() => { if (popupFlagsRecherche && popupFlagsRecherche.champ === e.target && document.activeElement !== e.target) fermerPopupFlagsRecherche(); }, 0); });
document.addEventListener("input", (e) => { if (popupFlagsRecherche && e.target === popupFlagsRecherche.champ) majPopupFlagsRecherche(); });
window.addEventListener("resize", fermerPopupFlagsRecherche);

document.addEventListener("mousedown", (e) => { if (e.target.closest && e.target.closest(".btn-flag-rida")) e.preventDefault(); }); // garde le focus du champ
document.addEventListener("click", (e) => {
  const b = e.target.closest && e.target.closest(".btn-flag-rida");
  if (!b) return;
  e.stopPropagation();
  if (b.closest(".popup-flags-recherche")) {
    const ch = popupFlagsRecherche.champ, em = b.getAttribute("data-emoji");
    ch.value = ch.value.includes(em) ? ch.value.split(em).join("").replace(/\s{2,}/g, " ").trim() : (em + " " + ch.value).trim() + " ";
    ch.dispatchEvent(new Event("input", { bubbles: true }));
    ch.focus();
    return;
  }
  const wrap = b.closest(".rida-desc-wrap"), ta = wrap && wrap.querySelector("textarea");
  if (!ta) return;
  ta.value = appliquerFlagTexte(ta.value, b.getAttribute("data-emoji"));
  ta.dispatchEvent(new Event("input", { bubbles: true }));
  ta.focus();
  ta.setSelectionRange(ta.value.length, ta.value.length);
});
document.addEventListener("focusin", (e) => { if (e.target.matches && e.target.matches("textarea.rida-description, textarea.desc-action-textarea")) majBarreFlags(e.target); });
document.addEventListener("input", (e) => { if (e.target.matches && e.target.matches("textarea.rida-description, textarea.desc-action-textarea")) majBarreFlags(e.target); });

let popupSuggestionsRida = null; // { el, textarea, items, index }

// Phrases types : liste partagée de la table Emergence_Parametres (clé « phrases_rida »), sinon liste d'origine.
function modelesTitreRida() {
  const l = lireParametreJson(PARAM_PHRASES_RIDA, null);
  return Array.isArray(l) ? l.map(String).filter(s => s.trim()) : MODELES_TITRE_RIDA_DEFAUT.slice();
}

function sponsorPourLigneRida(ridaId) {
  const r = ridaToutes.find(x => x.id === ridaId);
  const demande = r ? lignesEmergence.find(l => l.id === idDepuisRef(r.ID2)) : null;
  const ids = demande ? refListVersIds(demande.Sponsor) : [];
  return ids.length ? nomActeurParId(Number(ids[0])) : "";
}

function resoudreModeleTitreRida(modele, sponsor) {
  return modele.replace(/\{(?:sponsor|demandeur)\}/g, sponsor || "<Demandeur>").replace("{date}", formaterDate(aujourdHuiEpoch()));
}

function fermerSuggestionsRida() {
  if (popupSuggestionsRida) { popupSuggestionsRida.el.remove(); popupSuggestionsRida = null; }
}

function suggestionsRidaPour(textarea, uniquementSiSaisie) {
  const fp = prefixeFlag(textarea.value);
  const saisie = sansFlag(textarea.value).trim();
  if (uniquementSiSaisie && !saisie) return [];
  const conteneur = textarea.closest("[data-rida-id]");
  const ridaId = conteneur ? parseInt(conteneur.getAttribute("data-rida-id"), 10) : NaN;
  const sponsor = sponsorPourLigneRida(ridaId);
  const q = normaliserTexteRecherche(saisie);
  const candidats = modelesTitreRida().map(m => resoudreModeleTitreRida(m, sponsor));
  const avecFlag = (l) => l.map(c => fp + c);
  if (!q) return avecFlag(candidats);
  const debut = candidats.filter(c => normaliserTexteRecherche(c).startsWith(q));
  const contient = candidats.filter(c => !debut.includes(c) && normaliserTexteRecherche(c).includes(q));
  return avecFlag(debut.concat(contient).filter(c => normaliserTexteRecherche(c) !== q));
}

function afficherSuggestionsRida(textarea, uniquementSiSaisie) {
  fermerSuggestionsRida();
  const items = suggestionsRidaPour(textarea, uniquementSiSaisie);
  if (!items.length) return;
  const el = document.createElement("div");
  el.className = "popup-suggestions-rida";
  el.innerHTML = items.map((t, i) => "<div class='suggestion-rida' data-i='" + i + "'>" + escapeHtml(t) + "</div>").join("");
  document.body.appendChild(el);
  popupSuggestionsRida = { el, textarea, items, index: -1, saisieOrigine: textarea.value };
  positionnerSuggestionsRida();
  // mousedown + preventDefault : le champ garde le focus (sinon la perte de focus enregistrerait la saisie partielle)
  el.addEventListener("mousedown", (e) => {
    e.preventDefault();
    const cible = e.target.closest(".suggestion-rida");
    if (cible) accepterSuggestionRida(parseInt(cible.getAttribute("data-i"), 10));
  });
}

// Place la liste sous le champ, ou au-dessus s'il n'y a pas assez de place dessous ; elle reste
// toujours entièrement dans la fenêtre visible (et défile en interne si elle est très haute).
function positionnerSuggestionsRida() {
  if (!popupSuggestionsRida) return;
  const { el, textarea } = popupSuggestionsRida;
  const rect = textarea.getBoundingClientRect();
  const MARGE = 6, hauteurFenetre = window.innerHeight, largeurFenetre = window.innerWidth;
  el.style.maxHeight = Math.max(80, hauteurFenetre - 2 * MARGE) + "px";
  el.style.overflowY = "auto";
  el.style.minWidth = Math.min(Math.max(rect.width, 280), largeurFenetre - 2 * MARGE) + "px";
  const h = el.offsetHeight, l = el.offsetWidth;
  const placeDessous = hauteurFenetre - rect.bottom - MARGE, placeDessus = rect.top - MARGE;
  let top = (h <= placeDessous || placeDessous >= placeDessus) ? rect.bottom + 2 : rect.top - h - 2;
  top = Math.min(Math.max(MARGE, top), Math.max(MARGE, hauteurFenetre - h - MARGE));
  const left = Math.min(Math.max(MARGE, rect.left), Math.max(MARGE, largeurFenetre - l - MARGE));
  el.style.top = top + "px";
  el.style.left = left + "px";
}
window.addEventListener("resize", () => positionnerSuggestionsRida());
window.addEventListener("scroll", () => positionnerSuggestionsRida(), true);

function accepterSuggestionRida(i) {
  if (!popupSuggestionsRida) return;
  const { textarea, items } = popupSuggestionsRida;
  fermerSuggestionsRida();
  textarea.value = items[i];
  ajusterHauteurTextarea(textarea);
  textarea.focus();
  textarea.setSelectionRange(textarea.value.length, textarea.value.length);
}

function surlignerSuggestionRida() {
  if (!popupSuggestionsRida) return;
  [...popupSuggestionsRida.el.children].forEach((c, k) => c.classList.toggle("suggestion-active", k === popupSuggestionsRida.index));
}

(function initSuggestionsRida() {
  const estChampTitre = (el) => el && el.matches && el.matches("textarea.rida-description, textarea.desc-action-textarea");
  document.addEventListener("focusin", (e) => { if (estChampTitre(e.target)) afficherSuggestionsRida(e.target, false); });
  document.addEventListener("input", (e) => { if (estChampTitre(e.target)) afficherSuggestionsRida(e.target, false); });
  document.addEventListener("focusout", (e) => { if (estChampTitre(e.target)) setTimeout(fermerSuggestionsRida, 0); });
  document.addEventListener("keydown", (e) => {
    if (!popupSuggestionsRida || e.target !== popupSuggestionsRida.textarea) return;
    const n = popupSuggestionsRida.items.length;
    // ↑/↓ : le titre sélectionné est inséré dans le champ (la liste reste ouverte pour changer de choix) ;
    // Entrée / Tab le valide, et on peut ensuite le compléter à la main. Échap restaure la saisie d'origine.
    const choisir = (k) => {
      popupSuggestionsRida.index = k;
      popupSuggestionsRida.textarea.value = popupSuggestionsRida.items[k];
      ajusterHauteurTextarea(popupSuggestionsRida.textarea);
      const l = popupSuggestionsRida.textarea.value.length;
      popupSuggestionsRida.textarea.setSelectionRange(l, l);
      surlignerSuggestionRida();
    };
    if (e.key === "ArrowDown") { e.preventDefault(); choisir((popupSuggestionsRida.index + 1) % n); }
    else if (e.key === "ArrowUp") { e.preventDefault(); choisir((popupSuggestionsRida.index - 1 + n) % n); }
    else if ((e.key === "Enter" || e.key === "Tab") && popupSuggestionsRida.index >= 0) { e.preventDefault(); accepterSuggestionRida(popupSuggestionsRida.index); }
    else if (e.key === "Escape") {
      if (popupSuggestionsRida.index >= 0) { e.stopPropagation(); popupSuggestionsRida.textarea.value = popupSuggestionsRida.saisieOrigine; ajusterHauteurTextarea(popupSuggestionsRida.textarea); }
      fermerSuggestionsRida();
    }
  }, true);
})();

// ===================== Paramètres généraux + assistant IA (LLM) =====================
// Configuration d'un LLM compatible API OpenAI (/chat/completions) : MirAI, Albert (DINUM) ou
// service général. Elle est enregistrée dans le navigateur de l'utilisateur (localStorage) et
// jamais dans le document Grist : la clé d'API reste donc personnelle.
const CLE_STOCKAGE_LLM = "emergence_llm_config_v1";
const PROMPT_SYNTHESE_DEFAUT =
  "Tu es l'assistant de l'équipe Émergence (ministère de l'Intérieur). À partir des éléments RIDA " +
  "(Actions, Informations, Décisions) réalisés pendant la semaine et de ceux prévus la semaine suivante, " +
  "rédige en français une synthèse hebdomadaire concise destinée à la direction, structurée ainsi : " +
  "faits marquants et décisions ; actions réalisées ; points d'attention ; prévu pour la semaine suivante. " +
  "Texte brut sans mise en forme markdown (tirets simples pour les listes), 20 lignes maximum. " +
  "N'invente aucune information absente des éléments fournis.";
const FOURNISSEURS_LLM = {
  mirai:   { libelle: "MirAI",   url: "https://api.mirai.interieur.gouv.fr/v1", modele: "",
             lienCle: "https://acces.api.mirai.interieur.gouv.fr/pats", texteCle: "Récupérer une clé MirAI (jeton d'accès personnel)" },
  albert:  { libelle: "Albert (API DINUM)", url: "https://albert.api.etalab.gouv.fr/v1", modele: "albert-large",
             lienCle: "https://albert.playground.etalab.gouv.fr/keys", texteCle: "Récupérer une clé Albert" },
  general: { libelle: "Général (compatible OpenAI)", url: "", modele: "", lienCle: "", texteCle: "" }
};
// Types de modèles (champ « type » renvoyé par /models, ex. Albert) utilisables pour générer du texte.
const TYPES_MODELES_LLM = ["text-generation", "image-text-to-text", "chat", "llm"];
const REGEX_MODELES_NON_LLM = /embed|whisper|rerank|tts|speech|moderation|classif|ocr|transcri|stable-diffusion|dall-e/i;

// Ne garde que les modèles « LLM » d'une réponse /models : par le champ type/task quand il existe,
// sinon (réponse type OpenAI sans cette info) en écartant les identifiants manifestement non génératifs.
function filtrerModelesLlm(reponse) {
  const liste = Array.isArray(reponse) ? reponse : (reponse && Array.isArray(reponse.data) ? reponse.data : []);
  const total = liste.length;
  const retenus = liste.filter(m => {
    const type = String((m && (m.type || m.task || m.pipeline_tag)) || "").toLowerCase();
    if (type) return TYPES_MODELES_LLM.includes(type);
    return !REGEX_MODELES_NON_LLM.test(String((m && m.id) || ""));
  }).map(m => m.id).filter(Boolean);
  return { ids: [...new Set(retenus)].sort((a, b) => a.localeCompare(b)), total };
}

async function listerModelesLlm(cfg) {
  if (!cfg.url) throw new Error("Renseignez d'abord l'URL de l'API.");
  const entetes = {};
  if (cfg.cle) entetes["Authorization"] = "Bearer " + cfg.cle;
  const reponse = await fetch(String(cfg.url).replace(/\/+$/, "") + "/models", { method: "GET", headers: entetes });
  if (!reponse.ok) throw new Error("Erreur " + reponse.status);
  return filtrerModelesLlm(await reponse.json());
}
let configLlmMemoire = null; // repli si localStorage est indisponible

function configLlmParDefaut() {
  return { fournisseur: "albert", url: FOURNISSEURS_LLM.albert.url, modele: FOURNISSEURS_LLM.albert.modele, cle: "", temperature: 0.2, prompt: PROMPT_SYNTHESE_DEFAUT };
}

function chargerConfigLlm() {
  let brut = null;
  try { brut = window.localStorage.getItem(CLE_STOCKAGE_LLM); } catch (e) { /* stockage indisponible */ }
  if (brut) {
    try { return Object.assign(configLlmParDefaut(), JSON.parse(brut)); } catch (e) { /* config corrompue */ }
  }
  return Object.assign(configLlmParDefaut(), configLlmMemoire || {});
}

function sauverConfigLlm(cfg) {
  configLlmMemoire = cfg;
  try { window.localStorage.setItem(CLE_STOCKAGE_LLM, JSON.stringify(cfg)); return true; } catch (e) { return false; }
}

function llmEstConfigure(cfg) {
  const c = cfg || chargerConfigLlm();
  return !!(c.url && c.modele);
}

// Appel « chat completions » ; renvoie le texte de la réponse.
async function appelerLlm(messages, cfgOptionnelle) {
  const cfg = cfgOptionnelle || chargerConfigLlm();
  if (!llmEstConfigure(cfg)) throw new Error("Assistant IA non configuré (Paramètres généraux : URL et modèle).");
  const url = String(cfg.url).replace(/\/+$/, "") + "/chat/completions";
  const entetes = { "Content-Type": "application/json" };
  if (cfg.cle) entetes["Authorization"] = "Bearer " + cfg.cle;
  const reponse = await fetch(url, {
    method: "POST",
    headers: entetes,
    body: JSON.stringify({ model: cfg.modele, messages, temperature: Number(cfg.temperature) || 0, stream: false })
  });
  if (!reponse.ok) {
    let detail = "";
    try { detail = (await reponse.text()).slice(0, 300); } catch (e) { /* ignore */ }
    throw new Error("Erreur " + reponse.status + (detail ? " : " + detail : ""));
  }
  const json = await reponse.json();
  const texte = json && json.choices && json.choices[0] && json.choices[0].message && json.choices[0].message.content;
  if (!texte) throw new Error("Réponse vide ou inattendue du service.");
  return String(texte).trim();
}

function ouvrirParametres() {
  if (window.__majVerifier) window.__majVerifier();
  const fond = document.getElementById("modale-parametres-fond");
  if (!fond) return;
  if (!estAdmin()) return;
  const cfg = chargerConfigLlm();
  document.getElementById("param-version").textContent = "v" + VERSION_WIDGET;
  document.getElementById("param-journal-rida").checked = journalModificationsActif;
  const caMaj = document.getElementById("param-maj-auto"); if (caMaj) caMaj.checked = lireParametreJson("maj_auto", false) === true;
  const champHook = document.getElementById("param-mail-webhook"); if (champHook) champHook.value = String(lireParametreJson(PARAM_MAIL_WEBHOOK, "") || "");
  const champGen = document.getElementById("param-mail-generation"); if (champGen) champGen.value = String(lireParametreJson(PARAM_MAIL_GENERATION, "") || "");
  const champModele = document.getElementById("param-mail-modele"); if (champModele) champModele.value = modeleMail();
  const champJeton = document.getElementById("param-mail-jeton"); if (champJeton) champJeton.value = lireJetonMail();
  const champLien = document.getElementById("param-lien-base"); if (champLien) champLien.value = String(lireParametreJson(PARAM_LIEN_BASE, "") || "");
  document.getElementById("param-llm-fournisseur").value = FOURNISSEURS_LLM[cfg.fournisseur] ? cfg.fournisseur : "general";
  document.getElementById("param-llm-url").value = cfg.url || "";
  document.getElementById("param-llm-modele").value = cfg.modele || "";
  document.getElementById("param-llm-cle").value = cfg.cle || "";
  document.getElementById("param-llm-temperature").value = cfg.temperature;
  document.getElementById("param-llm-prompt").value = cfg.prompt || PROMPT_SYNTHESE_DEFAUT;
  document.getElementById("param-llm-msg").textContent = "";
  mettreAJourLienCleLlm();
  initialiserEditeurPhrases();
  initialiserEditeurQuestionsIa();
  initialiserAnalyseDouleurs();
  initialiserEditeurStatuts();
  chargerMetaTypologie().then(initialiserGestionnairesListes);
  chargerParametres().then(() => { initialiserGestionnairesListes(); initialiserEditeurPhrases(); initialiserEditeurFlags(); initialiserEditeurQuestionsIa(); afficherQuestionsTypesIa(); initialiserAnalyseDouleurs(); initialiserEditeurStatuts(); initialiserEditeurStatutsCloture(); majDroitsUI(); });
  fond.style.display = "flex";
}

let planifierParametresGeneraux = () => {};

function mettreAJourLienCleLlm() {
  const f = FOURNISSEURS_LLM[document.getElementById("param-llm-fournisseur").value] || FOURNISSEURS_LLM.general;
  const lien = document.getElementById("param-llm-lien-cle");
  if (!lien) return;
  if (f.lienCle) { lien.href = f.lienCle; lien.textContent = "🔑 " + f.texteCle + " ↗"; lien.style.display = "inline"; }
  else { lien.removeAttribute("href"); lien.style.display = "none"; }
}

function lireFormulaireParametres() {
  return {
    fournisseur: document.getElementById("param-llm-fournisseur").value,
    url: document.getElementById("param-llm-url").value.trim(),
    modele: document.getElementById("param-llm-modele").value.trim(),
    cle: document.getElementById("param-llm-cle").value.trim(),
    temperature: parseFloat(document.getElementById("param-llm-temperature").value) || 0,
    prompt: document.getElementById("param-llm-prompt").value.trim() || PROMPT_SYNTHESE_DEFAUT
  };
}

(function initParametres() {
  const fond = document.getElementById("modale-parametres-fond");
  const btn = document.getElementById("btn-parametres");
  if (!fond || !btn) return;
  const msg = document.getElementById("param-llm-msg");
  const fermer = () => { fond.style.display = "none"; };
  btn.addEventListener("click", ouvrirParametres);
  document.getElementById("param-annuler").addEventListener("click", fermer);
  fond.addEventListener("mousedown", (e) => { if (e.target === fond) fermer(); });
  document.getElementById("param-llm-fournisseur").addEventListener("change", (e) => {
    // Applique le préréglage (URL, modèle) du fournisseur choisi si les champs sont vides ou égaux à un préréglage.
    const preset = FOURNISSEURS_LLM[e.target.value] || FOURNISSEURS_LLM.general;
    const url = document.getElementById("param-llm-url"), modele = document.getElementById("param-llm-modele");
    const estPreset = (v, cle) => !v || Object.values(FOURNISSEURS_LLM).some(f => f[cle] === v);
    if (estPreset(url.value.trim(), "url")) url.value = preset.url;
    if (estPreset(modele.value.trim(), "modele")) modele.value = preset.modele;
    mettreAJourLienCleLlm();
    planifierParametresGeneraux();
  });
  document.getElementById("param-llm-lister").addEventListener("click", async () => {
    msg.className = "modale-msg";
    msg.textContent = "Récupération des modèles…";
    try {
      const { ids, total } = await listerModelesLlm(lireFormulaireParametres());
      document.getElementById("datalist-llm-modeles").innerHTML = ids.map(i => "<option value=\"" + escapeHtml(i) + "\"></option>").join("");
      const champ = document.getElementById("param-llm-modele");
      if (!champ.value.trim() && ids.length) { champ.value = ids[0]; planifierParametresGeneraux(); }
      msg.textContent = ids.length + " modèle(s) LLM disponible(s)" + (total > ids.length ? " (" + (total - ids.length) + " non génératif(s) masqué(s))" : "") +
        " — cliquez dans le champ Modèle pour choisir.";
      if (ids.length) champ.focus();
    } catch (e) {
      msg.className = "modale-msg erreur";
      msg.textContent = "Liste des modèles indisponible : " + e.message + " (vous pouvez saisir le modèle à la main).";
    }
  });
  document.getElementById("param-llm-prompt-defaut").addEventListener("click", () => {
    document.getElementById("param-llm-prompt").value = PROMPT_SYNTHESE_DEFAUT;
    planifierParametresGeneraux();
  });
  // Enregistrement automatique : plus de bouton « Appliquer », chaque modification est prise en compte après une courte pause.
  const appliquerParametresGeneraux = () => {
    journalModificationsActif = document.getElementById("param-journal-rida").checked;
    sauverOptionsGenerales({ journalRida: journalModificationsActif });
    const ok = sauverConfigLlm(lireFormulaireParametres());
    msg.className = "modale-msg";
    msg.textContent = ok ? "Enregistré automatiquement." : "Pris en compte pour cette session seulement (stockage du navigateur indisponible).";
    afficherReporting();
  };
  let timerAutoGeneral = null;
  planifierParametresGeneraux = () => { clearTimeout(timerAutoGeneral); timerAutoGeneral = setTimeout(appliquerParametresGeneraux, 500); };
  ["input", "change"].forEach(ev => document.getElementById("param-panneaux").addEventListener(ev, (e) => {
    const id = e.target && e.target.id || "";
    if (id === "param-journal-rida" || id.indexOf("param-llm-") === 0) planifierParametresGeneraux();
  }));
  document.getElementById("param-llm-tester").addEventListener("click", async () => {
    msg.className = "modale-msg";
    msg.textContent = "Test en cours…";
    try {
      const rep = await appelerLlm([{ role: "user", content: "Réponds uniquement par le mot : OK" }], lireFormulaireParametres());
      msg.textContent = "Connexion réussie. Réponse : « " + rep.slice(0, 80) + " »";
    } catch (e) {
      msg.className = "modale-msg erreur";
      msg.textContent = "Échec : " + e.message;
    }
  });
})();

// ----- Synthèse IA du Reporting -----
let reportingSynthese = { cle: "", texte: "" };

function cleReportingCourante() { return lundiReporting() + "|" + reportingPorteur; }

function ligneReportingPourLlm(r, cleDate) {
  const desc = String(r.Description || "").replace(/\s+/g, " ").trim().slice(0, 400);
  return "  - " + (LIBELLES_TYPE_RIDA[r.RIDA] || r.RIDA) + " (" + formaterDate(r[cleDate]) + (r.Porteur ? ", " + r.Porteur : "") + ") : " + desc;
}

function textePourLlmReporting(d) {
  const bloc = (groupes, cleDate) => groupes.length ? groupes.map(g =>
    "- Demande « " + g.demande.titre + " »" + (g.demande.statut ? " [statut : " + g.demande.statut + "]" : "") +
    (g.demande.organisation ? " [" + g.demande.organisation + "]" : "") + "\n" +
    g.lignes.map(r => ligneReportingPourLlm(r, cleDate)).join("\n")).join("\n") : "(rien)";
  const texte =
    libelleSemaineReporting(d.lundi, d.dimanche, d.numero) + (reportingPorteur ? " — porteur : " + reportingPorteur : "") + "\n\n" +
    "RÉALISÉ CETTE SEMAINE :\n" + bloc(d.groupesFaites, "Fait_le") + "\n\n" +
    "PRÉVU LA SEMAINE SUIVANTE (" + libelleSemaineReporting(d.lundiSuivant, d.dimancheSuivant, d.numeroSuivant) + ") :\n" + bloc(d.groupesPrevues, "Pour_le");
  return texte.length > 24000 ? texte.slice(0, 24000) + "\n[… tronqué]" : texte;
}

async function genererSyntheseReporting() {
  const btn = document.getElementById("reporting-synthese-btn");
  const msg = document.getElementById("reporting-synthese-msg");
  if (!llmEstConfigure()) {
    if (msg) msg.textContent = "Configurez d'abord l'assistant IA (⚙ Paramètres généraux).";
    return;
  }
  const d = calculerReporting();
  if (!d.faites.length && !d.prevues.length) { if (msg) msg.textContent = "Rien à synthétiser pour cette période."; return; }
  if (btn) btn.disabled = true;
  if (msg) msg.textContent = "Génération de la synthèse…";
  try {
    const cfg = chargerConfigLlm();
    const texte = await appelerLlm([
      { role: "system", content: cfg.prompt || PROMPT_SYNTHESE_DEFAUT },
      { role: "user", content: textePourLlmReporting(d) }
    ], cfg);
    reportingSynthese = { cle: cleReportingCourante(), texte };
    if (msg) msg.textContent = "";
  } catch (e) {
    console.error("Synthèse IA :", e);
    if (msg) msg.textContent = "Erreur : " + e.message;
  } finally {
    if (btn) btn.disabled = false;
    afficherSyntheseReporting();
  }
}

function afficherSyntheseReporting() {
  const zone = document.getElementById("reporting-synthese-zone");
  if (!zone) return;
  if (reportingSynthese.cle !== cleReportingCourante()) reportingSynthese = { cle: "", texte: "" };
  if (!reportingSynthese.texte) { zone.style.display = "none"; zone.innerHTML = ""; return; }
  zone.style.display = "block";
  zone.innerHTML =
    "<div class='reporting-synthese-titre'>✨ Synthèse IA <span class='reporting-synthese-aide'>(modifiable ; incluse en tête du PDF)</span>" +
    "<button type='button' id='reporting-synthese-copier'>Copier</button><button type='button' id='reporting-synthese-effacer'>Effacer</button></div>" +
    "<textarea id='reporting-synthese-texte' rows='9'></textarea>";
  const ta = zone.querySelector("#reporting-synthese-texte");
  ta.value = reportingSynthese.texte;
  ta.addEventListener("input", () => { reportingSynthese.texte = ta.value; });
  zone.querySelector("#reporting-synthese-effacer").addEventListener("click", () => { reportingSynthese = { cle: "", texte: "" }; afficherSyntheseReporting(); });
  zone.querySelector("#reporting-synthese-copier").addEventListener("click", () => {
    try { navigator.clipboard.writeText(ta.value); } catch (e) { ta.select(); document.execCommand("copy"); }
  });
}

// ===================== Export Excel (zip) de toutes les tables Emergence =====================
// Fichiers .xlsx et archive .zip générés sans bibliothèque externe (zip en mode « stocké »).
const TABLE_CRC32 = (function () {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(octets) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < octets.length; i++) c = TABLE_CRC32[(c ^ octets[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

function versUtf8(texte) {
  const sortie = [];
  for (const ch of String(texte)) {
    const c = ch.codePointAt(0);
    if (c < 0x80) sortie.push(c);
    else if (c < 0x800) sortie.push(0xC0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) sortie.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else sortie.push(0xF0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return Uint8Array.from(sortie);
}

// fichiers : [{ nom, octets }] -> Uint8Array de l'archive zip.
function creerZip(fichiers) {
  const maintenant = new Date();
  const heureDos = (maintenant.getHours() << 11) | (maintenant.getMinutes() << 5) | (maintenant.getSeconds() >> 1);
  const dateDos = ((maintenant.getFullYear() - 1980) << 9) | ((maintenant.getMonth() + 1) << 5) | maintenant.getDate();
  const morceaux = [];
  const centrale = [];
  let decalage = 0;
  const u16 = (n) => [n & 255, (n >> 8) & 255];
  const u32 = (n) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
  fichiers.forEach(f => {
    const nom = versUtf8(f.nom);
    const crc = crc32(f.octets);
    const taille = f.octets.length;
    const entete = Uint8Array.from([].concat(
      u32(0x04034b50), u16(20), u16(0x0800), u16(0), u16(heureDos), u16(dateDos),
      u32(crc), u32(taille), u32(taille), u16(nom.length), u16(0)));
    morceaux.push(entete, nom, f.octets);
    centrale.push(Uint8Array.from([].concat(
      u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(0), u16(heureDos), u16(dateDos),
      u32(crc), u32(taille), u32(taille), u16(nom.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(decalage))), nom);
    decalage += entete.length + nom.length + taille;
  });
  const tailleCentrale = centrale.reduce((a, b) => a + b.length, 0);
  const fin = Uint8Array.from([].concat(
    u32(0x06054b50), u16(0), u16(0), u16(fichiers.length), u16(fichiers.length), u32(tailleCentrale), u32(decalage), u16(0)));
  const tout = morceaux.concat(centrale, [fin]);
  const resultat = new Uint8Array(tout.reduce((a, b) => a + b.length, 0));
  let pos = 0;
  tout.forEach(m => { resultat.set(m, pos); pos += m.length; });
  return resultat;
}

function echapperXml(texte) {
  return String(texte)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function lettreColonneExcel(index) {
  let n = index + 1, s = "";
  while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

// colonnes : [{ titre, largeur }], lignes : tableaux de cellules { v, t } avec t = "s" (texte),
// "n" (nombre), "d" (date), "dt" (date et heure), "b" (booléen) ; v = null pour une cellule vide.
function construireXlsx(nomFeuille, colonnes, lignes) {
  let xmlLignes = "";
  const cellEntete = (c, i) => '<c r="' + lettreColonneExcel(i) + '1" t="inlineStr" s="1"><is><t xml:space="preserve">' + echapperXml(c.titre) + "</t></is></c>";
  xmlLignes += '<row r="1" ht="22" customHeight="1">' + colonnes.map(cellEntete).join("") + "</row>";
  lignes.forEach((ligne, r) => {
    let xml = '<row r="' + (r + 2) + '">';
    ligne.forEach((cell, i) => {
      if (!cell || cell.v === null || cell.v === undefined || cell.v === "") return;
      const ref = lettreColonneExcel(i) + (r + 2);
      if (cell.t === "n") xml += '<c r="' + ref + '"><v>' + cell.v + "</v></c>";
      else if (cell.t === "b") xml += '<c r="' + ref + '" t="b"><v>' + (cell.v ? 1 : 0) + "</v></c>";
      else if (cell.t === "d") xml += '<c r="' + ref + '" s="2"><v>' + cell.v + "</v></c>";
      else if (cell.t === "dt") xml += '<c r="' + ref + '" s="3"><v>' + cell.v + "</v></c>";
      else xml += '<c r="' + ref + '" t="inlineStr" s="4"><is><t xml:space="preserve">' + echapperXml(String(cell.v).slice(0, 32000)) + "</t></is></c>";
    });
    xmlLignes += xml + "</row>";
  });
  const derniereCol = lettreColonneExcel(Math.max(0, colonnes.length - 1));
  const feuille = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
    "<cols>" + colonnes.map((c, i) => '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + (c.largeur || 18) + '" customWidth="1"/>').join("") + "</cols>" +
    "<sheetData>" + xmlLignes + "</sheetData>" +
    '<autoFilter ref="A1:' + derniereCol + (lignes.length + 1) + '"/>' +
    "</worksheet>";
  const styles = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<numFmts count="2"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy hh:mm"/></numFmts>' +
    '<fonts count="2"><font><sz val="10"/><name val="Arial"/></font><font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Arial"/></font></fonts>' +
    '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FF1A3A6B"/><bgColor indexed="64"/></patternFill></fill></fills>' +
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="5">' +
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
    '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>' +
    '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top" horizontal="left"/></xf>' +
    '<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top" horizontal="left"/></xf>' +
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>' +
    '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
  const nomSafe = echapperXml(String(nomFeuille).replace(/[\\\/\?\*\[\]:]/g, "_").slice(0, 31));
  const fichiers = [
    { nom: "[Content_Types].xml", octets: versUtf8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>') },
    { nom: "_rels/.rels", octets: versUtf8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>') },
    { nom: "xl/workbook.xml", octets: versUtf8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="' + nomSafe + '" sheetId="1" r:id="rId1"/></sheets></workbook>') },
    { nom: "xl/_rels/workbook.xml.rels", octets: versUtf8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>') },
    { nom: "xl/styles.xml", octets: versUtf8(styles) },
    { nom: "xl/worksheets/sheet1.xml", octets: versUtf8(feuille) }
  ];
  return creerZip(fichiers);
}

// Valeur brute Grist (fetchTable) -> texte lisible.
function texteValeurGrist(v, resoudreRef) {
  if (v === null || v === undefined) return "";
  if (Array.isArray(v)) {
    const code = v[0];
    if (code === "L") return v.slice(1).map(x => texteValeurGrist(x, resoudreRef)).join(", ");
    if (code === "E") return "#ERREUR";
    if (code === "U" || code === "P") return String(v[1] == null ? "" : v[1]);
    return v.map(x => texteValeurGrist(x, resoudreRef)).join(", ");
  }
  if (typeof v === "object") { try { return JSON.stringify(v); } catch (e) { return String(v); } }
  return String(v);
}

const COLONNES_EXCLUES_EXPORT = new Set(["manualSort", "html_fiche"]);
const LIBELLES_REFERENCES = ["Complet", "Nom_et_Prenom", "Titre", "Objet_de_la_demande"];

async function construireExportExcelZip(progression) {
  const tablesMeta = await grist.docApi.fetchTable("_grist_Tables");
  const colonnesMeta = await grist.docApi.fetchTable("_grist_Tables_column");
  const nomParIdTable = {};
  tablesMeta.id.forEach((id, i) => { nomParIdTable[id] = tablesMeta.tableId[i]; });
  const noms = tablesMeta.tableId.filter(n => /^Emergence/.test(n)).sort();
  if (!noms.length) throw new Error("aucune table Emergence trouvée");

  const donnees = {};
  const colonnes = {};
  for (const nom of noms) {
    if (progression) progression("Lecture de " + nom + "…");
    donnees[nom] = await grist.docApi.fetchTable(nom);
    colonnes[nom] = [];
    colonnesMeta.id.forEach((id, i) => {
      if (nomParIdTable[colonnesMeta.parentId[i]] !== nom) return;
      const colId = colonnesMeta.colId[i];
      if (COLONNES_EXCLUES_EXPORT.has(colId) || /^gristHelper_/.test(colId)) return;
      if (!(colId in donnees[nom])) return;
      colonnes[nom].push({ colId, label: colonnesMeta.label[i] || colId, type: String(colonnesMeta.type[i] || "Any") });
    });
  }

  // Libellé lisible d'une ligne d'une table cible (pour les colonnes Référence).
  const libelleLigne = (table, id) => {
    const d = donnees[table];
    if (!d) return String(id);
    const idx = d.id.indexOf(id);
    if (idx === -1) return id ? String(id) : "";
    for (const cle of LIBELLES_REFERENCES) {
      if (cle in d && d[cle][idx]) return String(d[cle][idx]);
    }
    return String(id);
  };
  const aujourdhui = new Date();
  const fichiers = [];
  for (const nom of noms) {
    if (progression) progression("Création de " + nom + ".xlsx…");
    const d = donnees[nom];
    const cols = colonnes[nom];
    const entetes = cols.map(c => ({ titre: c.label, largeur: /^(Text|Any)/.test(c.type) ? 36 : /^(Date|DateTime)/.test(c.type) ? 18 : /^Ref/.test(c.type) ? 28 : 20 }));
    const lignes = d.id.map((idLigne, r) => cols.map(c => {
      const v = d[c.colId][r];
      if (v === null || v === undefined || v === "") return null;
      const type = c.type;
      if (/^Date:/.test(type) || type === "Date") {
        return typeof v === "number" ? { t: "d", v: v / 86400 + 25569 } : { t: "s", v: texteValeurGrist(v) };
      }
      if (/^DateTime/.test(type)) {
        return typeof v === "number" ? { t: "dt", v: (v * 1000 - new Date(v * 1000).getTimezoneOffset() * 60000) / 86400000 + 25569 } : { t: "s", v: texteValeurGrist(v) };
      }
      if (type === "Int" || type === "Numeric" || type === "Id") return typeof v === "number" ? { t: "n", v } : { t: "s", v: texteValeurGrist(v) };
      if (type === "Bool") return typeof v === "boolean" ? { t: "b", v } : { t: "s", v: texteValeurGrist(v) };
      const refm = /^Ref(List)?:(\w+)/.exec(type);
      if (refm) {
        const ids = Array.isArray(v) ? (v[0] === "L" ? v.slice(1) : v) : [v];
        return { t: "s", v: ids.filter(x => x).map(x => libelleLigne(refm[2], x)).join(" ; ") };
      }
      if (type === "Attachments") {
        const ids = Array.isArray(v) ? (v[0] === "L" ? v.slice(1) : v) : [v];
        return { t: "s", v: ids.map(x => "Fichier " + x).join(", ") };
      }
      return { t: "s", v: texteValeurGrist(v) };
    }));
    fichiers.push({ nom: nom + ".xlsx", octets: construireXlsx(nom, entetes, lignes) });
  }
  return creerZip(fichiers);
}

async function exporterExcelZip() {
  const btn = document.getElementById("btn-export-excel-zip");
  const msg = document.getElementById("msg-export-excel");
  if (btn) btn.disabled = true;
  const dire = (t, erreur) => { if (msg) { msg.textContent = t; msg.style.color = erreur ? "#b91c1c" : "#555"; } };
  try {
    dire("Préparation de l'export…");
    const octets = await construireExportExcelZip(dire);
    telechargerBlob(new Blob([octets], { type: "application/zip" }), "export_emergence_" + new Date().toISOString().slice(0, 10) + ".zip");
    dire("Export terminé.");
  } catch (e) {
    console.error("Export Excel :", e);
    dire("Erreur : " + e.message, true);
  } finally {
    if (btn) btn.disabled = false;
  }
}

// Clic sur une tuile du kanban : ouvre la fiche de la demande dans l'onglet Demandes.
const kanbanJalonsConteneur = document.getElementById("kanban-jalons");
if (kanbanJalonsConteneur) kanbanJalonsConteneur.addEventListener("click", (e) => {
  const carte = e.target.closest(".kanban-carte[data-id]");
  if (carte) { basculerVue("demandes"); selectionnerLigne(Number(carte.getAttribute("data-id"))); }
});
const kanbanConteneur = document.getElementById("kanban-activite");
if (kanbanConteneur) {
  kanbanConteneur.addEventListener("click", (e) => {
    const carte = e.target.closest(".kanban-carte[data-id]");
    if (!carte) return;
    const id = parseInt(carte.getAttribute("data-id"), 10);
    basculerVue("demandes");
    selectionnerLigne(id);
    const tr = document.querySelector('#corps-tableau tr[data-id="' + id + '"]');
    if (tr && typeof tr.scrollIntoView === "function") tr.scrollIntoView({ block: "nearest" });
    const fiche = document.getElementById("fiche-container");
    if (fiche && typeof fiche.scrollIntoView === "function") fiche.scrollIntoView({ block: "start" });
  });
}

// Initialisation
(async function init() {
  await chargerTablesAnnexes();
  await chargerTablePrincipale();
  verifierTablesEmergence();
  migDetecter();
  remplirOptionsFiltres();
  afficherListe();

  // Sélectionne automatiquement la première ligne à l'ouverture
  const premiereLigneTr = document.querySelector("#corps-tableau tr[data-id]");
  // Aucune sélection automatique : on arrive sur la liste (aperçu masqué par défaut).

  // Utilisateur connecté : e-mail affiché en haut à droite ; contact créé s'il n'existe pas encore.
  initialiserPorteurParDefaut();
})();


// ===================== Migration de la structure intégrée (v1.3) =====================
// Compare le document au modèle attendu par le widget et crée ce qui manque (tables facultatives, colonnes). Ne supprime
// jamais rien. Détection au démarrage : un bandeau (administrateurs seulement) signale les éléments manquants et ouvre
// l'écran de migration (aussi accessible depuis ⚙️ Paramètres → Général). Remplace l'outil séparé « migration-structure ».
// creer:true = table créée si elle manque ; auto:true = créée toute seule par le widget à l'usage (non signalée au démarrage).
const MIG_STRUCTURE = [
  { table: "Emergence", colonnes: [
    ["Titre", "Text"], ["Ref_BRM", "Text"], ["Objet_de_la_demande", "Text"], ["Detail_de_la_demande", "Text"],
    ["Main_courante", "Text"], ["Organisation", "Text"], ["Sponsor", "Ref:Emergence_Acteurs"],
    ["Parties_prenantes_concernees", "RefList:Emergence_Acteurs"], ["Porteurs", "Choice"], ["Statut", "Choice"],
    ["Priorite", "Choice"], ["Date_de_soumission", "Date"], ["Date_de_cloture", "Date"],
    ["Date_de_modification", "Date", "Date de modification"],
    ["Tag", "ChoiceList", "Tag"], ["Offres_Services", "ChoiceList", "Offres & Services"], ["Ref_Emergence", "Text", "Réf.", '"EMG-%04d" % $id', "formule"],
    ["Date_Proposition", "Date", "Proposition"], ["Date_Go_NoGo_SDID", "Date", "GO/NOGO"], ["Date_MVP_previsionnelle", "Date", "MVP (prévisionnel)"], ["Date_MVP_realisee", "Date", "MVP (réalisé)"]
  ] },
  { table: "Emergence_Acteurs", colonnes: [["Nom_et_Prenom", "Text"], ["Organisation", "Text"], ["mail", "Text"], ["Role", "Text"]] },
  { table: "Emergence_Rida", colonnes: [
    ["ID2", "Ref:Emergence"], ["RIDA", "Text"], ["Porteur", "Text"], ["Pour_le", "Date"], ["Description", "Text"],
    ["Fait_le", "Date"], ["Date_de_modification", "Date", "Date de modification"], ["Participants", "RefList:Emergence_Acteurs", "Participants"]
  ] },
  { table: "Emergence_Images", creer: true, colonnes: [["ID2", "Ref:Emergence", "ID"], ["Nom", "Text"], ["Type", "Text"], ["Date_ajout", "Date", "Date d'ajout"], ["Donnees", "Text", "Données (base64)"]] },
  { table: "Emergence_Parametres", creer: true, colonnes: [["Cle", "Text", "Clé"], ["Valeur", "Text"], ["Description", "Text"]] },
  { table: "Emergence_Templates", creer: true, colonnes: [["titre", "Text"], ["Fichier", "Attachments"]] },
  { table: "Emergence_BalInno", creer: true, colonnes: [
    ["Recu", "DateTime:Europe/Paris", "Reçu"], ["Expediteur", "Text", "Expéditeur"], ["Destinataires", "Text"], ["Sujet", "Text"], ["Message", "Text"], ["UID", "Numeric"],
    ["Demandes", "RefList:Emergence", "Demandes"], ["BAL", "Text", "$BAL"]
  ] },
  { table: "Emergence_Historique", creer: true, auto: true, colonnes: [
    ["Demande", "Int", "Demande (id)"], ["Quand", "DateTime:Europe/Paris", "Quand"], ["Auteur", "Text"], ["Objet", "Text"], ["Operation", "Text", "Opération"],
    ["Champ", "Text"], ["Avant", "Text"], ["Apres", "Text", "Après"]
  ] },
  { table: "Emergence_Session", creer: true, auto: true, colonnes: [["Email", "Text", "Email", "user.Email"]] }
];
const MIG_CONVERSION = { table: "Emergence", colonne: "Typologie_de_la_demande", type: "ChoiceList" };
let migPlan = [], migResultat = null, migNbManquants = 0;
const migBaseType = (t) => String(t || "").split(":")[0];

async function migLireMeta() {
  const tables = await grist.docApi.fetchTable("_grist_Tables"), cols = await grist.docApi.fetchTable("_grist_Tables_column");
  const parTable = {}, refVersTable = {};
  (tables.id || []).forEach((id, i) => { parTable[tables.tableId[i]] = { ref: id, colonnes: {} }; refVersTable[id] = tables.tableId[i]; });
  (cols.id || []).forEach((id, i) => { const t = refVersTable[cols.parentId[i]]; if (t) parTable[t].colonnes[cols.colId[i]] = { type: cols.type[i], options: cols.widgetOptions[i] || "", formule: !!(cols.isFormula && cols.isFormula[i]) }; });
  return parTable;
}
async function migAnalyser() {
  const meta = await migLireMeta(), lignes = [], alertes = [];
  for (const def of MIG_STRUCTURE) {
    if (!meta[def.table]) {
      if (def.creer) {
        lignes.push({ cle: "table:" + def.table, libelle: "Table " + def.table, detail: "à créer (" + def.colonnes.length + " colonnes)", etat: "a-faire", auto: !!def.auto,
          actions: [["AddTable", def.table, def.colonnes.map(c => { const o = { id: c[0], type: c[1], label: c[2] || c[0], isFormula: false }; if (c[3]) o.formula = c[3]; return o; })]] });
      } else {
        alertes.push("La table « " + def.table + " » est introuvable : elle est indispensable au widget et ne peut pas être créée par la migration (ce n'est peut-être pas le bon document).");
        lignes.push({ cle: "table:" + def.table, libelle: "Table " + def.table, detail: "introuvable", etat: "alerte", actions: [] });
      }
      continue;
    }
    lignes.push({ cle: "table:" + def.table, libelle: "Table " + def.table, detail: "présente", etat: "ok", actions: [] });
    for (const [id, type, label, formule, pure] of def.colonnes) {
      const col = meta[def.table].colonnes[id], refCible = /^Ref(List)?:(.+)$/.exec(type), nom = def.table + "." + id;
      if (!col) {
        if (refCible && !meta[refCible[2]] && !MIG_STRUCTURE.some(x => x.table === refCible[2] && x.creer)) { lignes.push({ cle: nom, libelle: nom, detail: "référence vers " + refCible[2] + " (introuvable)", etat: "alerte", actions: [] }); continue; }
        lignes.push({ cle: nom, libelle: nom, detail: "colonne à créer (" + type + ")", etat: "a-faire",
          actions: [["AddColumn", def.table, id, pure ? { type, label: label || id, isFormula: true, formula: formule } : { type, label: label || id, isFormula: false }]] });
      } else if (migBaseType(col.type) !== migBaseType(type) && !col.formule) lignes.push({ cle: nom, libelle: nom, detail: "type " + col.type + " (attendu " + migBaseType(type) + ") — non modifié", etat: "alerte", actions: [] });
      else lignes.push({ cle: nom, libelle: nom, detail: col.type, etat: "ok", actions: [] });
    }
  }
  const c = MIG_CONVERSION, colT = meta[c.table] && meta[c.table].colonnes[c.colonne];
  if (colT && colT.type === "Choice") lignes.push({ cle: "conversion", libelle: c.table + "." + c.colonne, detail: "Choice → Choice List (sélection multiple) ; valeurs existantes conservées", etat: "a-faire", conversion: true, optionnel: true, actions: [] });
  else if (colT) lignes.push({ cle: "conversion", libelle: c.table + "." + c.colonne, detail: colT.type === "ChoiceList" ? "déjà en Choice List" : "type " + colT.type + " — non modifié", etat: colT.type === "ChoiceList" ? "ok" : "alerte", actions: [] });
  return { lignes, alertes, meta };
}
// Détection au démarrage : nombre d'éléments réellement manquants (hors tables créées à l'usage et conversion facultative).
async function migDetecter() {
  try {
    const r = await migAnalyser();
    migNbManquants = r.lignes.filter(l => l.etat === "a-faire" && !l.auto && !l.optionnel).length;
  } catch (e) { migNbManquants = 0; console.error("Détection de la structure impossible :", e); }
  migAfficherBandeau();
}
function migAfficherBandeau() {
  const z = document.getElementById("bandeau-migration"); if (!z) return;
  const montrer = migNbManquants > 0 && estAdmin();
  z.style.display = montrer ? "flex" : "none";
  if (!montrer) return;
  z.innerHTML = "<span>🛠 Structure du document incomplète : <b>" + migNbManquants + "</b> élément(s) manquant(s) (tables ou colonnes attendues par le widget).</span><button type='button' id='btn-ouvrir-migration' class='btn-secondaire'>Ouvrir la migration</button>";
  document.getElementById("btn-ouvrir-migration").addEventListener("click", () => migOuvrir());
}
function migModale() {
  let fond = document.getElementById("mig-structure-fond");
  if (!fond) {
    fond = document.createElement("div"); fond.id = "mig-structure-fond"; fond.className = "modale-fond";
    fond.innerHTML = "<div class='modale-boite mig-boite'></div>"; document.body.appendChild(fond);
    fond.addEventListener("click", (e) => {
      const a = e.target.getAttribute && e.target.getAttribute("data-mig");
      if (a === "fermer" || e.target === fond) fond.style.display = "none";
      else if (a === "actualiser") migOuvrir();
      else if (a === "appliquer") migAppliquer();
    });
  }
  fond.style.display = "flex"; return fond.querySelector(".mig-boite");
}
async function migOuvrir(message, erreur) {
  if (!estAdmin()) return;
  const b = migModale();
  b.innerHTML = "<div class='modale-titre'>🛠 Migration de la structure</div><div class='modale-msg'>Lecture de la structure…</div>";
  try {
    const res = await migAnalyser(); migPlan = res.lignes;
    const nb = migPlan.filter(l => l.etat === "a-faire").length;
    migNbManquants = migPlan.filter(l => l.etat === "a-faire" && !l.auto && !l.optionnel).length; migAfficherBandeau();
    b.innerHTML = "<div class='modale-titre'>🛠 Migration de la structure</div>" +
      "<div class='bi-aide'>Compare le document au modèle attendu par le widget et crée ce qui manque. Rien n'est écrit tant que vous n'avez pas coché puis cliqué sur « Appliquer ». <b>Faites une copie du document avant.</b> Aucune colonne ni donnée n'est supprimée.</div>" +
      "<div class='modale-msg" + (erreur ? " erreur" : "") + "'>" + escapeHtml(message || (nb ? nb + " élément(s) à créer ou convertir." : "La structure est à jour. Rien à faire.")) + "</div>" +
      res.alertes.map(a => "<div class='mig-alerte'>" + escapeHtml(a) + "</div>").join("") +
      "<div class='mig-defile'><table class='mig-table'><thead><tr><th></th><th>Élément</th><th>Détail</th><th>État</th></tr></thead><tbody>" +
      migPlan.map((l, i) => "<tr><td>" + (l.etat === "a-faire" ? "<input type='checkbox' data-mig-i='" + i + "'" + (l.optionnel ? "" : " checked") + ">" : "") + "</td><td>" + escapeHtml(l.libelle) + "</td><td>" + escapeHtml(l.detail) + (l.auto ? " <i>(créée automatiquement à l'usage)</i>" : "") + "</td><td class='mig-" + l.etat + "'>" + (l.etat === "ok" ? "✓ OK" : l.etat === "a-faire" ? "À faire" : "⚠ À vérifier") + "</td></tr>").join("") + "</tbody></table></div>" +
      "<div class='bi-barre'><button type='button' data-mig='actualiser'>↻ Actualiser</button><button type='button' data-mig='appliquer' class='bi-appliquer'" + (nb ? "" : " disabled") + ">✔ Appliquer la sélection</button><button type='button' data-mig='fermer'>Fermer</button></div>";
  } catch (e) { b.innerHTML = "<div class='modale-titre'>🛠 Migration de la structure</div><div class='modale-msg erreur'>Erreur : " + escapeHtml(e.message) + "</div><div class='bi-barre'><button type='button' data-mig='fermer'>Fermer</button></div>"; }
}
async function migConvertirTypologie(meta) {
  const c = MIG_CONVERSION, lire = async () => { const t = await grist.docApi.fetchTable(c.table); return (t.id || []).map((id, i) => ({ id, valeur: t[c.colonne] ? t[c.colonne][i] : null })); };
  const avant = await lire(), options = meta[c.table].colonnes[c.colonne].options, params = { type: c.type };
  if (options) params.widgetOptions = options;
  await grist.docApi.applyUserActions([["ModifyColumn", c.table, c.colonne, params]]);
  const parId = new Map((await lire()).map(r => [r.id, r.valeur])), corr = [];
  avant.forEach(r => {
    const ini = Array.isArray(r.valeur) ? null : (r.valeur == null || r.valeur === "" ? null : String(r.valeur)); if (ini === null) return;
    const cur = parId.get(r.id); if (!(Array.isArray(cur) && cur[0] === "L" && cur.length > 1)) corr.push(["UpdateRecord", c.table, r.id, { [c.colonne]: ["L", ini] }]);
  });
  if (corr.length) await grist.docApi.applyUserActions(corr);
  return { total: avant.length, corrigees: corr.length };
}
async function migAppliquer() {
  if (!estAdmin()) return;
  const coches = [...document.querySelectorAll("#mig-structure-fond input[data-mig-i]:checked")].map(c => migPlan[Number(c.getAttribute("data-mig-i"))]);
  if (!coches.length) { migOuvrir("Rien n'est coché.", true); return; }
  if (!window.confirm("Appliquer " + coches.length + " modification(s) de structure ? Pensez à avoir fait une copie du document.")) return;
  const journal = [];
  try {
    const meta = await migLireMeta();
    for (const l of coches.filter(x => x.cle.startsWith("table:"))) { await grist.docApi.applyUserActions(l.actions); journal.push(l.libelle + " créée"); }
    for (const l of coches.filter(x => !x.cle.startsWith("table:") && !x.conversion)) { await grist.docApi.applyUserActions(l.actions); journal.push(l.libelle + " créée"); }
    if (coches.some(x => x.conversion)) { const r = await migConvertirTypologie(meta); journal.push("Typologie convertie en Choice List (" + r.total + " fiche(s), " + r.corrigees + " valeur(s) réécrite(s))"); }
    historiqueTablePrete = false; historiqueRefuse = false; creationPropositionRefusee = false;
    try { await chargerTablesAnnexes(); await chargerTablePrincipale(); await chargerParametres(); } catch (e) { /* rechargement non bloquant */ }
    await migOuvrir("Terminé : " + journal.join(" ; ") + ".");
  } catch (e) { await migOuvrir("Erreur : " + e.message + (journal.length ? " (déjà fait : " + journal.join(" ; ") + ")" : ""), true); }
}
(function initMigrationStructure() {
  const b = document.getElementById("param-migration-structure");
  if (b) b.addEventListener("click", () => { const f = document.getElementById("modale-parametres-fond"); if (f) f.style.display = "none"; migOuvrir(); });
})();

// ===================== Onglet IA : questions sur le référentiel =====================
// Principe : le périmètre (filtres) et les champs cochés sont assemblés en un contexte texte (fiches +
// statistiques calculées ici, jamais « comptées » par le LLM), envoyé avec la question au service IA configuré
// (Paramètres généraux). Le LLM doit répondre uniquement à partir de ce contexte et citer les fiches [#id].
const MAX_CARACTERES_IA = 400000;   // ≈ 110 000 jetons : au-delà, il faut réduire le périmètre
const TRONQUE_CHAMP_IA = 1500;      // caractères conservés par champ de fiche
const GROUPES_CHAMPS_IA = [
  { cle: "personnes", libelle: "Personnes (sponsor, porteurs, parties prenantes — sans les mails)", champs: [] },
  { cle: "objet", libelle: "Objet et détail de la demande", champs: ["Objet_de_la_demande", "Detail_de_la_demande"] },
  { cle: "painpoints", libelle: "Problématique, causes racines, synthèse de l'irritant", champs: ["Problematique_transverse", "Causes_racines_de_l_irritant", "Synthese_reformulation_de_l_irritant_et_etat_de_son_traitement"] },
  { cle: "solutions", libelle: "Pistes et solutions (piste de communs, périmètre d'impact, synthèse, orientation, politique publique)", champs: ["Piste_de_communs", "Perimetre_d_impact2", "Synthese_de_la_demande", "Orientation", "Politique_Publique_concernee"] },
  { cle: "courante", libelle: "Main courante", champs: ["Main_courante"] },
  { cle: "rida", libelle: "Lignes RIDA (informations, décisions, actions)", champs: [] }
];
const QUESTIONS_TYPES_IA_DEFAUT = [
  "Quels sont les pain points principaux remontés ?",
  "Quelles solutions sont envisagées ?",
  "Quels thèmes reviennent dans plusieurs organisations ?",
  "Quelles demandes semblent bloquées ou en retard, et pourquoi ?",
  "Quelles actions restent à faire, et pour qui ?"
];
// Questions types : liste partagée de la table Emergence_Parametres (clé « questions_ia »), sinon liste d'origine.
function questionsTypesIa() {
  const l = lireParametreJson(PARAM_QUESTIONS_IA, null);
  return Array.isArray(l) ? l.map(String).filter(s => s.trim()) : QUESTIONS_TYPES_IA_DEFAUT.slice();
}
function afficherQuestionsTypesIa() {
  const zone = document.getElementById("ia-questions");
  if (!zone) return;
  zone.innerHTML = questionsTypesIa().map((q, i) =>
    "<button type='button' class='ia-question-type' data-i='" + i + "'>" + escapeHtml(q) + "</button>").join("");
}
const PROMPT_SYSTEME_IA =
  "Tu es l'assistant du référentiel des demandes de l'équipe Émergence (ministère de l'Intérieur). " +
  "Réponds en français, uniquement à partir des fiches et des statistiques fournies ci-dessous.\n" +
  "Règles :\n" +
  "- N'invente rien. Si une information n'est pas renseignée dans les fiches, écris « non renseigné ».\n" +
  "- Cite les fiches qui appuient chaque affirmation sous la forme [#id] (exemples : [#12] ou [#12, #15]).\n" +
  "- Pour tout comptage, utilise uniquement les STATISTIQUES fournies (calculées, ne recompte pas).\n" +
  "- Indique en une phrase sur combien de fiches repose ta réponse.\n" +
  "- Réponse structurée et concise (titres courts, puces) ; regroupe les thèmes similaires.\n" +
  "- Les fiches portent aussi leur référence EMG-nnnn ; la date du jour est donnée dans les statistiques.";

let iaChampsActifs = new Set(GROUPES_CHAMPS_IA.map(g => g.cle));
let iaFiltres = { statut: "", typologie: "", organisation: "", tag: "", refBrm: "", du: "", au: "" }; // refBrm : "" = toutes, "oui" = renseignée, "non" = vide
let iaMessages = [];     // { role: "user" | "assistant", content }
let iaEnCours = false;
let iaInitialise = false;

function iaFichesDansPerimetre() {
  const du = iaFiltres.du ? inputVersDateEpoch(iaFiltres.du) : null;
  const au = iaFiltres.au ? inputVersDateEpoch(iaFiltres.au) : null;
  return lignesEmergence.filter(l => {
    if (iaFiltres.statut && l.Statut !== iaFiltres.statut) return false;
    if (iaFiltres.typologie && !typologiesDeLigne(l).includes(iaFiltres.typologie)) return false;
    if (iaFiltres.organisation && l.Organisation !== iaFiltres.organisation) return false;
    if (iaFiltres.tag && !tagsDeLigne(l).includes(iaFiltres.tag)) return false;
    if (iaFiltres.refBrm) { const a = !!String(refBrm(l) || "").trim(); if ((iaFiltres.refBrm === "oui") !== a) return false; }
    if (du !== null && !(Number(l.Date_de_soumission) >= du)) return false;
    if (au !== null && !(Number(l.Date_de_soumission) <= au)) return false;
    return true;
  });
}

// Texte d'un champ pour le LLM : une seule ligne, images retirées (le base64 ferait exploser le volume), tronqué.
function iaTexteChamp(v) {
  if (v === null || v === undefined) return "";
  let t = Array.isArray(v) ? typologiesDeValeur(v).join(", ") : String(v);
  t = t.replace(/!\[[^\]]*\]\([^)]*\)/g, "[image]").replace(/\s+/g, " ").trim();
  return t.length > TRONQUE_CHAMP_IA ? t.slice(0, TRONQUE_CHAMP_IA) + " […tronqué]" : t;
}

function iaCompter(valeurs) {
  const m = new Map();
  valeurs.forEach(v => { const k = v || "(non renseigné)"; m.set(k, (m.get(k) || 0) + 1); });
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}

function iaStatistiques(fiches) {
  const ids = new Set(fiches.map(f => f.id));
  const rida = ridaToutes.filter(r => ids.has(idDepuisRef(r.ID2)) && !estLigneJournalAuto(r));
  const ligne = (titre, paires, max) => "- " + titre + " : " + (paires.slice(0, max || 20).map(([k, n]) => k + " = " + n).join(" ; ") || "aucune");
  const actions = rida.filter(r => r.RIDA === "A");
  return [
    "Date du jour : " + formaterDate(Math.floor(Date.now() / 1000)),
    "Nombre de fiches dans le périmètre : " + fiches.length,
    ligne("Par statut", iaCompter(fiches.map(f => f.Statut))),
    ligne("Par priorité", iaCompter(fiches.map(f => f.Priorite))),
    ligne("Par typologie (une fiche peut en avoir plusieurs)", iaCompter(fiches.flatMap(f => typologiesDeLigne(f).length ? typologiesDeLigne(f) : [""]))),
    ligne("Par organisation", iaCompter(fiches.map(f => f.Organisation)), 15),
    "- Lignes RIDA (hors journal automatique) : " + rida.length + " (Informations " + rida.filter(r => r.RIDA === "I").length +
      ", Décisions " + rida.filter(r => r.RIDA === "D").length + ", Actions " + actions.length +
      " dont " + actions.filter(r => !r.Fait_le).length + " non terminées)"
  ].join("\n");
}

// Construit le contexte envoyé au LLM. Renvoie { texte, nbFiches, nbCar }.
function iaConstruireContexte(fiches) {
  const actifs = iaChampsActifs;
  const ridaParDemande = new Map();
  if (actifs.has("rida")) ridaToutes.forEach(r => {
    if (estLigneJournalAuto(r)) return;
    const id = idDepuisRef(r.ID2);
    if (!ridaParDemande.has(id)) ridaParDemande.set(id, []);
    ridaParDemande.get(id).push(r);
  });
  const blocs = fiches.map(f => {
    const l = [];
    l.push("### Fiche #" + f.id + " (" + refDemande(f.id) + ") — " + (iaTexteChamp(f.Titre) || "Sans titre"));
    const meta = [
      "Statut : " + (f.Statut || "—"), "Priorité : " + (f.Priorite || "—"), "Organisation : " + (f.Organisation || "—"),
      "Points de douleurs : " + (typologiesDeLigne(f).join(", ") || "—"),
      "Date d'entrée : " + (formaterDate(f.Date_de_soumission) || "—"), "Clôturée le : " + (formaterDate(f.Date_de_cloture) || "—")
    ];
    l.push(meta.join(" | "));
    if (actifs.has("personnes")) {
      const pp = refListVersIds(f.Parties_prenantes_concernees).map(Number).filter(id => acteursParId[id]).map(id => nomActeurParId(id)).join(", ");
      l.push("Demandeur : " + (nomActeur(f.Sponsor) || "—") + " | Porteurs : " + (iaTexteChamp(f.Porteurs) || "—") + " | Parties prenantes : " + (pp || "—"));
    }
    GROUPES_CHAMPS_IA.filter(g => actifs.has(g.cle)).forEach(g => g.champs.forEach(c => {
      const t = iaTexteChamp(f[c]);
      if (t) l.push(libelleChampJournal(c) + " : " + t);
    }));
    (ridaParDemande.get(f.id) || []).forEach(r => {
      const d = iaTexteChamp(r.Description);
      l.push("RIDA [" + (LIBELLES_TYPE_RIDA[r.RIDA] || r.RIDA || "?") + "]" + (r.Porteur ? " porteur : " + r.Porteur : "") +
        (r.Pour_le ? " pour le " + formaterDate(r.Pour_le) : "") + (r.Fait_le ? " fait le " + formaterDate(r.Fait_le) : "") + (d ? " — " + d : ""));
    });
    return l.join("\n");
  });
  const texte = "PÉRIMÈTRE ET STATISTIQUES (calculées) :\n" + iaStatistiques(fiches) + "\n\nFICHES :\n" + blocs.join("\n\n");
  return { texte, nbFiches: fiches.length, nbCar: texte.length };
}

function iaResumeFournisseur() {
  const cfg = chargerConfigLlm();
  let hote = cfg.url || "";
  try { hote = new URL(cfg.url).host; } catch (e) { /* garde l'URL telle quelle */ }
  return { hote, modele: cfg.modele || "" };
}

function iaMettreAJourVolume() {
  const zone = document.getElementById("ia-volume");
  if (!zone) return;
  const fiches = iaFichesDansPerimetre();
  const ctx = iaConstruireContexte(fiches);
  const f = iaResumeFournisseur();
  const trop = ctx.nbCar > MAX_CARACTERES_IA;
  zone.className = "ia-volume" + (trop ? " ia-volume-erreur" : "");
  zone.textContent = ctx.nbFiches + " fiche(s) · ≈ " + Math.round(ctx.nbCar / 1000) + " k caractères (~" + Math.round(ctx.nbCar / 3.5 / 1000) + " k jetons) · envoyé à " +
    (f.hote || "(service non configuré)") + (f.modele ? " (" + f.modele + ")" : "") +
    (trop ? " — trop volumineux : réduisez le périmètre ou décochez des champs." : "");
  const btn = document.getElementById("ia-envoyer");
  const qIa = document.getElementById("ia-question"), citeFiche = !!(qIa && iaDemandesCitees(qIa.value).length); // v0.281 : une question citant EMG-nnnn ignore le périmètre
  if (btn) btn.disabled = iaEnCours || (!citeFiche && (trop || ctx.nbFiches === 0));
  const aperçu = document.getElementById("ia-apercu-texte");
  if (aperçu && document.getElementById("ia-apercu-zone").style.display !== "none") aperçu.textContent = ctx.texte;
}

function iaRemplirFiltres() {
  const remplir = (id, valeurs, libelleTous) => {
    const sel = document.getElementById(id);
    if (!sel) return; // HTML plus ancien que le JS
    const courant = sel.value;
    sel.innerHTML = "<option value=''>" + libelleTous + "</option>" + valeurs.map(v => "<option value=\"" + escapeHtml(v) + "\">" + escapeHtml(v) + "</option>").join("");
    sel.value = valeurs.includes(courant) ? courant : "";
  };
  const uniques = (f) => [...new Set(lignesEmergence.flatMap(f).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  remplir("ia-statut", uniques(l => [l.Statut]), "Tous les statuts");
  remplir("ia-typologie", uniques(l => typologiesDeLigne(l)), "Toutes les typologies");
  remplir("ia-organisation", uniques(l => [l.Organisation]), "Toutes les organisations");
  remplir("ia-tag", [...new Set([...listeTagsDefinis(), ...lignesEmergence.flatMap(l => tagsDeLigne(l))])].filter(Boolean).sort((a, b) => a.localeCompare(b)), "Tous les tags");
  iaFiltres.statut = document.getElementById("ia-statut").value;
  iaFiltres.typologie = document.getElementById("ia-typologie").value;
  iaFiltres.organisation = document.getElementById("ia-organisation").value;
  iaFiltres.tag = (document.getElementById("ia-tag") || {}).value || "";
  iaFiltres.refBrm = (document.getElementById("ia-refbrm") || {}).value || "";
}

function iaLierCitations(html) {
  return html.replace(/\[((?:#\d+\s*[,;]?\s*)+)\]/g, (m, interieur) => "[" + interieur.replace(/#(\d+)/g, (m2, id) => {
    const l = lignesEmergence.find(x => x.id === Number(id));
    return l ? "<a href='#' class='ia-ref' data-id='" + id + "' title=\"" + escapeHtml(l.Titre || "Fiche " + id) + "\">#" + id + "</a>" : "#" + id;
  }) + "]");
}

function iaRendreConversation() {
  const zone = document.getElementById("ia-conversation");
  if (!zone) return;
  zone.innerHTML = "";
  iaMessages.forEach((m, i) => {
    const div = document.createElement("div");
    div.className = "ia-msg ia-msg-" + m.role;
    if (m.role === "user") div.textContent = m.content;
    else {
      div.innerHTML = iaLierCitations(markdownToHtml(m.content)) + "<div class='ia-msg-actions'><button type='button' class='ia-copier' data-i='" + i + "'>Copier</button></div>";
    }
    zone.appendChild(div);
  });
  if (iaEnCours) {
    const att = document.createElement("div");
    att.className = "ia-msg ia-msg-attente";
    att.textContent = "Analyse du référentiel en cours…";
    zone.appendChild(att);
  }
  zone.scrollTop = zone.scrollHeight;
}


// ---- Mode « fiche » (v0.281) : si la question contient un numéro de demande (EMG-0185, emg 185, #185), seule cette
// fiche (complète : jalons, RIDA datées, contenu des messages liés) est envoyée au moteur, avec un prompt de synthèse.
const PROMPT_SYNTHESE_FICHE =
  "Tu es l'assistant de l'équipe Émergence (ministère de l'Intérieur). On te fournit UNE SEULE demande, complète : métadonnées, jalons, lignes RIDA " +
  "(Informations, Décisions, Actions) et contenu des messages échangés. Réponds en français, uniquement à partir de ces éléments.\n" +
  "Règles :\n" +
  "- N'invente rien ; si une information manque, écris « non renseigné ». Si l'objet de la demande est vide, déduis le sujet des échanges (RIDA, messages) et précise « (déduit des échanges) ».\n" +
  "- La date du jour est fournie : une action non faite dont l'échéance est dépassée est « en retard », sinon « planifiée ».\n" +
  "- Sauf si la question demande autre chose, réponds avec exactement ces rubriques : **Sujet** (2 lignes max), **Avancement** (statut, jalons atteints, derniers échanges datés), " +
  "**Reste à faire** (actions ouvertes avec porteur et échéance, points en attente), **Planifié** (échéances et dates futures : actions, atelier, MVP prévu).\n" +
  "- Sois concis (puces courtes) ; cite les dates au format jj/mm/aaaa.";
const MAX_CAR_MESSAGE_FICHE = 3500;
function iaDemandesCitees(q) {
  const ids = new Set();
  const re = new RegExp(PREFIXE_REF_DEMANDE.replace(/[^A-Za-z]/g, "") + "[\\s\\-_]*0*(\\d{1,6})\\b|#\\s*(\\d{1,6})\\b", "gi");
  let m; while ((m = re.exec(String(q || "")))) ids.add(Number(m[1] || m[2]));
  return [...ids];
}
function iaContexteFiche(f) {
  const ajd = Math.floor(Date.now() / 1000);
  const long = (v, max) => { let t = Array.isArray(v) ? typologiesDeValeur(v).join(", ") : String(v === null || v === undefined ? "" : v); t = t.replace(/!\[[^\]]*\]\([^)]*\)/g, "[image]").replace(/\s+/g, " ").trim(); return t.length > max ? t.slice(0, max) + " […tronqué]" : t; };
  const j = datesJalonsDemande(f), d = (v) => formaterDate(v) || "—";
  const L = [];
  L.push("Date du jour : " + d(ajd));
  L.push("### " + refDemande(f.id) + " (#" + f.id + ") — " + (long(f.Titre, 300) || "Sans titre"));
  L.push("Statut : " + (f.Statut || "—") + " | Priorité : " + (f.Priorite || "—") + " | Organisation : " + (f.Organisation || "—") + " | Réf BRM : " + (refBrm(f) || "—"));
  L.push("Points de douleurs : " + (typologiesDeLigne(f).join(", ") || "—") + " | Offres & Services : " + (long(f.Offres_Services, 300) || "—"));
  try { const e = etatsDeLigne(f).map(x => x.libelle); L.push("États : " + (e.join(", ") || "aucun")); } catch (e) { /* états indisponibles */ }
  L.push("Jalons — Entrée : " + d(j.entree) + " | Proposition : " + d(f.Date_Proposition) + " | GO/NOGO : " + d(j.gonogo) + " | 1er atelier : " + d(j.atelier) + " | MVP prévisionnel : " + d(f.Date_MVP_previsionnelle) + " | MVP réalisé : " + d(j.mvp) + " | Clôture : " + d(f.Date_de_cloture));
  const pp = refListVersIds(f.Parties_prenantes_concernees).map(Number).filter(id => acteursParId[id]).map(id => nomActeurParId(id)).join(", ");
  L.push("Demandeur : " + (nomActeur(f.Sponsor) || "—") + " | Porteurs : " + (long(f.Porteurs, 300) || "—") + " | Parties prenantes : " + (pp || "—"));
  GROUPES_CHAMPS_IA.forEach(g => g.champs.forEach(c => { const t = long(f[c], 6000); if (t) L.push(libelleChampJournal(c) + " : " + t); }));
  const rida = ridaToutes.filter(r => idDepuisRef(r.ID2) === f.id && !estLigneJournalAuto(r)).sort((a, b) => Number(a.Fait_le || a.Pour_le || 0) - Number(b.Fait_le || b.Pour_le || 0));
  L.push("\nLIGNES RIDA (" + rida.length + ", ordre chronologique) :");
  rida.forEach(r => {
    let st = "";
    if (r.RIDA === "A") st = r.Fait_le ? " — FAITE le " + d(r.Fait_le) : (Number(r.Pour_le) && Number(r.Pour_le) < ajd - 86400 ? " — OUVERTE, EN RETARD (échéance " + d(r.Pour_le) + ")" : " — OUVERTE" + (r.Pour_le ? ", échéance " + d(r.Pour_le) : ""));
    else st = (r.Pour_le ? " pour le " + d(r.Pour_le) : "") + (r.Fait_le ? " fait le " + d(r.Fait_le) : "");
    L.push("- [" + (LIBELLES_TYPE_RIDA[r.RIDA] || r.RIDA || "?") + "]" + (r.Porteur ? " porteur : " + (typeof r.Porteur === "number" ? nomActeurParId(r.Porteur) : (typeof r.Porteur === "object" ? refListVersIds(r.Porteur).map(Number).map(nomActeurParId).join(", ") : r.Porteur)) : "") + st + " — " + long(r.Description, 3000));
  });
  const msgs = (messagesBrut || []).filter(m => (m.demandes || []).includes(f.id)).sort((a, b) => a.recu - b.recu);
  L.push("\nMESSAGES LIÉS (" + msgs.length + ") :");
  msgs.forEach(m => {
    const corps = nettoyerCorpsPourVecteurComplet(m.message);
    L.push("- " + (m.sens === "sortant" ? "ENVOYÉ" : "REÇU") + " le " + d(m.recu) + " — " + (m.sens === "sortant" ? "à : " + nomCorrespondantExport(m.destinataires) : "de : " + nomCorrespondantExport(m.expediteur)) +
      " — objet : " + long(m.sujet || "(sans sujet)", 200) + (corps ? "\n  Contenu : " + corps.slice(0, MAX_CAR_MESSAGE_FICHE) + (corps.length > MAX_CAR_MESSAGE_FICHE ? " […tronqué]" : "") : ""));
  });
  const texte = L.join("\n");
  return { texte, nbCar: texte.length, nbRida: rida.length, nbMessages: msgs.length };
}
// Même nettoyage que nettoyerCorpsPourVecteur (HTML → texte, citations retirées) mais sans la coupe à 1000 caractères.
function nettoyerCorpsPourVecteurComplet(brut) {
  let t = String(brut || "");
  if (messageEstHtml(t)) t = t.replace(/<(style|script)[\s\S]*?<\/\1>/gi, " ").replace(/<br\s*\/?>|<\/(p|div|tr|li)>/gi, "\n").replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#?\w+;/g, " ");
  const coupe = t.search(/\n\s*(Le .{5,80} a écrit\s*:|De ?:\s|From:\s|-{3,}\s*(Message d'origine|Original Message))/i);
  if (coupe > 40) t = t.slice(0, coupe);
  return t.split(/\r?\n/).filter(l => !/^\s*>/.test(l)).join(" ").replace(/\s+/g, " ").trim();
}
async function iaPoserQuestion(question) {
  const q = String(question || "").trim();
  const msg = document.getElementById("ia-msg");
  msg.textContent = "";
  if (!q || iaEnCours) return;
  if (!llmEstConfigure()) { msg.textContent = "Configurez d'abord l'assistant IA (⚙ Paramètres généraux)."; return; }
  // Mode fiche : la question cite une ou plusieurs demandes → on n'envoie que ces fiches (hors filtres de l'onglet).
  const citees = iaDemandesCitees(q);
  let modeFiche = null;
  if (citees.length) {
    const trouvees = citees.map(id => lignesEmergence.find(x => x.id === id)).filter(Boolean);
    const inconnues = citees.filter(id => !lignesEmergence.some(x => x.id === id));
    if (inconnues.length) { msg.textContent = "Demande introuvable : " + inconnues.map(refDemande).join(", ") + "."; return; }
    if (!messagesCharges) { try { await chargerMessages(); } catch (e) { /* sans messages */ } }
    const ctxs = trouvees.map(iaContexteFiche);
    modeFiche = { texte: ctxs.map(c => c.texte).join("\n\n======\n\n"), nbCar: ctxs.reduce((n, c) => n + c.nbCar, 0), seule: trouvees.length === 1, resume: trouvees.map((f, i) => refDemande(f.id) + " : " + ctxs[i].nbRida + " RIDA, " + ctxs[i].nbMessages + " message(s)").join(" · ") };
    if (modeFiche.nbCar > MAX_CARACTERES_IA) { msg.textContent = "Fiche(s) trop volumineuse(s) pour être envoyée(s)."; return; }
    msg.textContent = "Mode fiche — " + modeFiche.resume + " · ≈ " + Math.round(modeFiche.nbCar / 1000) + " k caractères envoyés";
  }
  const fiches = modeFiche ? [] : iaFichesDansPerimetre();
  const ctx = modeFiche ? { texte: modeFiche.texte } : iaConstruireContexte(fiches);
  if (!modeFiche && !fiches.length) { msg.textContent = "Aucune fiche dans le périmètre choisi."; return; }
  if (!modeFiche && ctx.nbCar > MAX_CARACTERES_IA) { msg.textContent = "Périmètre trop volumineux : réduisez les filtres ou décochez des champs."; return; }
  iaEnCours = true;
  iaMessages.push({ role: "user", content: q });
  document.getElementById("ia-question").value = "";
  iaRendreConversation();
  iaMettreAJourVolume();
  try {
    const cfg = chargerConfigLlm();
    const historique = iaMessages.slice(0, -1).slice(-6).map(m => ({ role: m.role, content: m.content }));
    const reponse = await appelerLlm([
      { role: "system", content: (modeFiche ? (modeFiche.seule ? PROMPT_SYNTHESE_FICHE : PROMPT_SYSTEME_IA) : PROMPT_SYSTEME_IA) + "\n\n" + ctx.texte },
      ...historique,
      { role: "user", content: q }
    ], cfg);
    iaMessages.push({ role: "assistant", content: reponse });
  } catch (e) {
    console.error("Onglet IA :", e);
    msg.textContent = "Erreur : " + e.message;
    iaMessages.pop(); // la question reste à ressaisir
    document.getElementById("ia-question").value = q;
  } finally {
    iaEnCours = false;
    iaRendreConversation();
    iaMettreAJourVolume();
  }
}

function afficherIa() {
  if (!iaInitialise) {
    iaInitialise = true;
    document.getElementById("ia-champs-liste").innerHTML = GROUPES_CHAMPS_IA.map(g =>
      "<label><input type='checkbox' class='ia-champ' value='" + g.cle + "' checked> " + escapeHtml(g.libelle) + "</label>").join("");
    afficherQuestionsTypesIa();
    { const qi = document.getElementById("ia-question"); if (qi) qi.addEventListener("input", iaMettreAJourVolume); }
    document.getElementById("ia-champs-liste").addEventListener("change", (e) => {
      if (!e.target.classList.contains("ia-champ")) return;
      if (e.target.checked) iaChampsActifs.add(e.target.value); else iaChampsActifs.delete(e.target.value);
      iaMettreAJourVolume();
    });
    ["ia-statut", "ia-typologie", "ia-organisation", "ia-tag", "ia-refbrm"].forEach(id => { const el = document.getElementById(id); if (el) el.addEventListener("change", () => {
      const val = (i) => (document.getElementById(i) || {}).value || "";
      iaFiltres = { ...iaFiltres, statut: val("ia-statut"), typologie: val("ia-typologie"), organisation: val("ia-organisation"), tag: val("ia-tag"), refBrm: val("ia-refbrm") };
      iaMettreAJourVolume();
    }); });
    ["ia-du", "ia-au"].forEach(id => document.getElementById(id).addEventListener("change", () => {
      iaFiltres.du = document.getElementById("ia-du").value; iaFiltres.au = document.getElementById("ia-au").value;
      iaMettreAJourVolume();
    }));
    document.getElementById("ia-reset").addEventListener("click", () => {
      ["ia-statut", "ia-typologie", "ia-organisation", "ia-tag", "ia-refbrm", "ia-du", "ia-au"].forEach(id => { const el = document.getElementById(id); if (el) el.value = ""; });
      iaFiltres = { statut: "", typologie: "", organisation: "", tag: "", refBrm: "", du: "", au: "" };
      iaMettreAJourVolume();
    });
    document.getElementById("ia-questions").addEventListener("click", (e) => {
      const b = e.target.closest(".ia-question-type");
      if (b) iaPoserQuestion(questionsTypesIa()[Number(b.getAttribute("data-i"))]);
    });
    document.getElementById("ia-envoyer").addEventListener("click", () => iaPoserQuestion(document.getElementById("ia-question").value));
    document.getElementById("ia-question").addEventListener("keydown", (e) => {
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); iaPoserQuestion(e.target.value); }
    });
    document.getElementById("ia-effacer").addEventListener("click", () => { iaMessages = []; document.getElementById("ia-msg").textContent = ""; iaRendreConversation(); });
    document.getElementById("ia-apercu").addEventListener("click", () => {
      const z = document.getElementById("ia-apercu-zone");
      z.style.display = z.style.display === "none" ? "block" : "none";
      iaMettreAJourVolume();
    });
    document.getElementById("ia-conversation").addEventListener("click", (e) => {
      const ref = e.target.closest(".ia-ref");
      if (ref) { e.preventDefault(); basculerVue("demandes"); selectionnerLigne(Number(ref.getAttribute("data-id"))); return; }
      const cp = e.target.closest(".ia-copier");
      if (cp) {
        const texte = (iaMessages[Number(cp.getAttribute("data-i"))] || {}).content || "";
        if (navigator.clipboard) navigator.clipboard.writeText(texte).then(() => { cp.textContent = "Copié"; setTimeout(() => { cp.textContent = "Copier"; }, 1500); }).catch(() => {});
      }
    });
  }
  iaRemplirFiltres();
  iaRendreConversation();
  iaMettreAJourVolume();
}


// ===================== Export Markdown de toute la base (pour un LLM externe) =====================
// Un seul fichier .md structuré : consignes d'usage, statistiques, index des demandes, puis chaque fiche
// (tous les champs renseignés + lignes RIDA), les lignes RIDA sans fiche et les acteurs. Pas de mails,
// de téléphones ni d'images (remplacées par « [image] »).
const CHAMPS_EXPORT_IGNORES = new Set(["id", "manualSort", "html_fiche", "Titre", "Ref_Emergence", "Date_de_modification"]);
const CHAMPS_EXPORT_DATES = new Set(["Date_de_soumission", "Date_Proposition", "Date_Go_NoGo_SDID", "Date_MVP_previsionnelle", "Date_MVP_realisee", "Date_de_cloture"]);

function exportTexteMarkdown(v) {
  // Texte libre conservé tel quel (markdown de l'utilisateur), mais : images retirées, titres rétrogradés en gras
  // (pour ne pas casser la hiérarchie du document), lignes vides multiples réduites.
  return String(v)
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "[image]")
    .replace(/^\s{0,3}#{1,6}\s+(.*)$/gm, "**$1**")
    .replace(/\r\n?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function exportValeurChamp(cle, v) {
  if (v === null || v === undefined || v === "" || v === false) return "";
  if (cle === "Sponsor") return refListVersIds(v).map(Number).filter(id => acteursParId[id]).map(ligneActeur).join(", ");
  if (cle === "Parties_prenantes_concernees") return refListVersIds(v).map(Number).filter(id => acteursParId[id]).map(ligneActeur).join(", ");
  if (CHAMPS_EXPORT_DATES.has(cle)) return typeof v === "number" ? formaterDate(v) : "";
  if (Array.isArray(v)) return typologiesDeValeur(v).join(", ");
  if (typeof v === "object") return "";
  if (typeof v === "number") return /date|_le$/i.test(cle) ? formaterDate(v) : String(v);
  return exportTexteMarkdown(v);
}

function exportLigneRida(r) {
  const type = LIBELLES_TYPE_RIDA[r.RIDA] || r.RIDA || "?";
  const d = r.Description ? exportTexteMarkdown(r.Description).replace(/\n+/g, " ") : "";
  return "- **" + type + "**" + (r.Porteur ? " — porteur : " + r.Porteur : "") +
    (r.Pour_le ? " — pour le " + formaterDate(r.Pour_le) : "") + (r.Fait_le ? " — fait le " + formaterDate(r.Fait_le) : "") +
    (idsParticipantsRida(r).length || estAtelierRida(r) ? " — " + (estAtelierRida(r) ? "participants" : "personnes concernées") + " (" + idsParticipantsRida(r).length + ")" + (idsParticipantsRida(r).length ? " : " + nomsParticipantsRida(r).join(", ") : "") : "") +
    (estLigneJournalAuto(r) ? " *(journal automatique)*" : "") + (d ? " : " + d : "");
}

// Correspondant d'un message pour l'export : nom connu (acteur), sinon nom affiché, sinon « inconnu@domaine » (jamais l'adresse complète).
function nomCorrespondantExport(texte) {
  return String(texte || "").split(/[;,]/).map(x => x.trim()).filter(Boolean).map(x => {
    const mail = emailsDeTexte(x)[0];
    const acteur = mail ? Object.values(acteursParId).find(a => String(a.mail || "").trim().toLowerCase() === mail) : null;
    if (acteur && acteur.Nom_et_Prenom) return acteur.Nom_et_Prenom;
    const nom = x.replace(/<[^>]*>/g, "").replace(/["']/g, "").trim();
    if (nom && !/@/.test(nom)) return nom;
    return mail ? "inconnu@" + mail.split("@")[1] : (nom || "?");
  }).join(", ");
}
const MAX_CAR_MESSAGE_EXPORT = 4000;
function exportBlocMessage(m) {
  const corps = (typeof nettoyerCorpsPourVecteur === "function" ? nettoyerCorpsPourVecteur.call(null, m.message) : "").trim();
  const entete = "- **" + (m.sens === "sortant" ? "Message envoyé" : "Message reçu") + "** le " + formaterDate(m.recu) + " — " +
    (m.sens === "sortant" ? "à : " + nomCorrespondantExport(m.destinataires) : "de : " + nomCorrespondantExport(m.expediteur)) +
    " — objet : " + String(m.sujet || "(sans sujet)").replace(/\s+/g, " ");
  return corps ? entete + "\n  > " + corps.slice(0, MAX_CAR_MESSAGE_EXPORT) + (corps.length > MAX_CAR_MESSAGE_EXPORT ? " […]" : "") : entete;
}
async function genererMarkdownBase() {
  if (!messagesCharges) { try { await chargerMessages(); } catch (e) { /* export sans messages */ } }
  const fiches = lignesEmergence.slice().sort((a, b) => a.id - b.id);
  const ids = new Set(fiches.map(f => f.id));
  const ridaParFiche = new Map();
  const orphelines = [];
  ridaToutes.forEach(r => {
    const id = idDepuisRef(r.ID2);
    if (ids.has(id)) { if (!ridaParFiche.has(id)) ridaParFiche.set(id, []); ridaParFiche.get(id).push(r); }
    else orphelines.push(r);
  });
  const cleDate = (r) => Number(r.Fait_le || r.Pour_le || 0);
  const maintenant = new Date();
  const L = [];
  L.push("# Base documentaire Émergence — export du " + formaterDate(aujourdHuiEpoch()));
  L.push("");
  L.push("*Généré par le widget Émergence v" + VERSION_WIDGET + ". " + fiches.length + " demande(s), " + ridaToutes.length + " ligne(s) RIDA, " + Object.keys(acteursParId).length + " acteur(s).*");
  L.push("");
  L.push("## Consignes d'usage pour le LLM");
  L.push("");
  L.push("- Ce document est la base des demandes accompagnées par l'équipe Émergence (ministère de l'Intérieur). Réponds uniquement à partir de son contenu ; si une information n'y figure pas, indique « non renseigné ».");
  L.push("- Chaque demande est identifiée par sa référence `EMG-0123` (section « Fiche EMG-0123 »). Cite les fiches sous la forme [EMG-0123] pour appuyer tes affirmations.");
  L.push("- RIDA = Information, Décision ou Action. Une action sans date « fait le » est non terminée. Les lignes « journal automatique » sont des traces de modification, sans contenu métier.");
  L.push("- Les statistiques ci-dessous sont calculées : utilise-les pour les comptages plutôt que de recompter.");
  L.push("- Les messages (mails reçus/envoyés) sont listés par fiche, corps nettoyé (citations et signatures retirées) et tronqué à " + MAX_CAR_MESSAGE_EXPORT + " caractères. Les adresses mail, téléphones et images ne sont pas inclus (images remplacées par « [image] »).");
  L.push("");
  L.push("## Statistiques");
  L.push("");
  L.push(iaStatistiques(fiches));
  L.push("");
  L.push("## Index des demandes");
  L.push("");
  L.push("| Réf. | Titre | Statut | Priorité | Points de douleurs | Organisation | Date d'entrée |");
  L.push("|---|---|---|---|---|---|---|");
  const cellule = (t) => String(t || "—").replace(/\|/g, "\\|").replace(/\s+/g, " ");
  fiches.forEach(f => L.push("| " + refDemande(f.id) + " | " + cellule(f.Titre) + " | " + cellule(f.Statut) + " | " + cellule(f.Priorite) + " | " +
    cellule(typologiesDeLigne(f).join(", ")) + " | " + cellule(f.Organisation) + " | " + (formaterDate(f.Date_de_soumission) || "—") + " |"));
  L.push("");
  L.push("## Fiches");
  fiches.forEach(f => {
    L.push("");
    L.push("### Fiche " + refDemande(f.id) + " — " + (String(f.Titre || "Sans titre").replace(/\s+/g, " ")));
    L.push("");
    const simples = [], longs = [];
    Object.keys(f).forEach(cle => {
      if (CHAMPS_EXPORT_IGNORES.has(cle)) return;
      const v = exportValeurChamp(cle, f[cle]);
      if (!v) return;
      (v.indexOf("\n") !== -1 || v.length > 160 ? longs : simples).push([libelleChampJournal(cle), v]);
    });
    if (f.Date_de_modification) simples.push(["Dernière modification", formaterDateHeure(f.Date_de_modification)]);
    simples.forEach(([l, v]) => L.push("- **" + l + "** : " + v));
    longs.forEach(([l, v]) => { L.push(""); L.push("**" + l + "** :"); L.push(""); L.push(v); });
    const rida = (ridaParFiche.get(f.id) || []).slice().sort((a, b) => cleDate(a) - cleDate(b));
    if (rida.length) {
      L.push(""); L.push("**RIDA** :"); L.push("");
      rida.forEach(r => L.push(exportLigneRida(r)));
    }
    const msgsFiche = messagesBrut.filter(m => m.demandes.includes(f.id)).sort((a, b) => a.recu - b.recu);
    if (msgsFiche.length) {
      L.push(""); L.push("**Messages liés** (" + msgsFiche.length + ") :"); L.push("");
      msgsFiche.forEach(m => L.push(exportBlocMessage(m)));
    }
  });
  const msgsLibres = messagesBrut.filter(m => !m.demandes.some(id => ids.has(id))).sort((a, b) => a.recu - b.recu);
  if (msgsLibres.length) {
    L.push(""); L.push("## Messages non rattachés à une demande (" + msgsLibres.length + ")"); L.push("");
    msgsLibres.forEach(m => L.push(exportBlocMessage(m)));
  }
  if (orphelines.length) {
    L.push(""); L.push("## Lignes RIDA sans fiche"); L.push("");
    orphelines.forEach(r => L.push(exportLigneRida(r)));
  }
  L.push(""); L.push("## Acteurs"); L.push("");
  Object.keys(acteursParId).map(Number).sort((a, b) => a - b).forEach(id => {
    const a = acteursParId[id];
    const detail = [a.Organisation, a.Role].filter(Boolean).join(" — ");
    L.push("- " + (a.Nom_et_Prenom || "—") + (detail ? " (" + detail + ")" : ""));
  });
  return L.join("\n") + "\n";
}

async function telechargerBaseMarkdown(idMsg) {
  const msg = document.getElementById(typeof idMsg === "string" ? idMsg : "param-export-msg");
  try {
    if (msg) { msg.className = "modale-msg"; msg.textContent = "Préparation de l'export…"; }
    const texte = await genererMarkdownBase();
    const d = new Date();
    const nom = "base_emergence_" + d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0") + ".md";
    telechargerBlob(new Blob([texte], { type: "text/markdown;charset=utf-8" }), nom);
    msg.className = "modale-msg";
    msg.textContent = nom + " téléchargé — " + lignesEmergence.length + " demande(s), " + Math.round(texte.length / 1000) + " k caractères (~" + Math.round(texte.length / 3.5 / 1000) + " k jetons).";
  } catch (e) {
    console.error("Export Markdown :", e);
    msg.className = "modale-msg erreur";
    msg.textContent = "Échec de l'export : " + e.message;
  }
}
// Détection automatique de la page et de la section de ce widget : à partir de l'adresse du document Grist (sans ancre),
// on lit les tables système pour retrouver la section « widget personnalisé » liée à la table Emergence.
async function detecterLienBase(texteSaisi) {
  const m = /^(https?:\/\/[^\/\s]+\/o\/[^\/\s]+\/[^\/?#\s]+)/.exec(String(texteSaisi || "").trim());
  if (!m) throw new Error("collez d'abord l'adresse du document Grist (https://…/o/<équipe>/<identifiant du document>).");
  const tables = await grist.docApi.fetchTable("_grist_Tables");
  const iT = (tables.tableId || []).indexOf(TABLE_PRINCIPALE);
  if (iT < 0) throw new Error("table " + TABLE_PRINCIPALE + " introuvable.");
  const tableRef = tables.id[iT];
  const sections = await grist.docApi.fetchTable("_grist_Views_section");
  const candidats = (sections.id || []).map((id, i) => ({ id, vue: sections.parentId[i], table: sections.tableRef[i], type: sections.parentKey[i] }))
    .filter(x => x.table === tableRef && x.vue);
  const custom = candidats.filter(x => x.type === "custom");
  const choix = custom.length ? custom : candidats;
  if (!choix.length) throw new Error("aucune section liée à la table " + TABLE_PRINCIPALE + " trouvée.");
  return { lien: m[1] + "/p/" + choix[0].vue + "#a1.s" + choix[0].id + ".r1", nb: choix.length };
}
const champLienBase = document.getElementById("param-lien-base"); // absent si le HTML est plus ancien que le JS : ne doit pas bloquer le chargement
if (champLienBase) champLienBase.addEventListener("change", async (e) => {
  const msg = document.getElementById("param-lien-msg") || document.createElement("div");
  let v = e.target.value.trim();
  if (v && !/#a\d+\.s\d+/.test(v)) {
    msg.className = "modale-msg"; msg.textContent = "Adresse sans ancre : recherche automatique de la page et de la section…";
    try {
      const r = await detecterLienBase(v);
      v = r.lien; e.target.value = v;
      msg.textContent = "Page et section détectées" + (r.nb > 1 ? " (" + r.nb + " sections sur la table : la première a été retenue)" : "") + ". Vérifiez avec le bouton 🔗 d'une fiche.";
    } catch (err) {
      msg.className = "modale-msg erreur";
      msg.textContent = "Lien non reconnu et détection impossible (" + (err && err.message || err) + ") Dans Grist, clic droit sur une ligne de cette vue > « Copier le lien d'ancre », puis collez-le ici (il contient « #a1.s7… »).";
      return;
    }
  }
  try { await ecrireParametreJson(PARAM_LIEN_BASE, v, "Modèle de lien direct vers une fiche (lien d'ancre Grist)"); if (!msg.textContent.startsWith("Page et section")) { msg.className = "modale-msg"; msg.textContent = "Enregistré."; } else msg.textContent += " Enregistré."; }
  catch (err) { msg.className = "modale-msg erreur"; msg.textContent = "Échec : " + (err && err.message || err); }
});
document.getElementById("param-export-md").addEventListener("click", () => telechargerBaseMarkdown("param-export-msg"));

// ===================== Export PowerPoint d'une fiche (v0.114) =====================
// Icône « PPT » à gauche de chaque ligne de la liste : ouvre une modale (aperçu simplifié, textes modifiables)
// puis produit un .pptx d'une diapo à partir du modèle stocké en pièce jointe dans la table Emergence_Templates
// (colonne Fichier). Le modèle contient des balises <Organisation>, <objet de la demande>, <une ou deux dates clés>,
// <sponsors, porteurs, partie prenantes>, <synthèse de l'avancement en 3 phrases>, <type>, remplacées dans le XML de
// la diapo. Pas de bibliothèque : lecture/écriture zip avec DecompressionStream / CompressionStream (navigateur).
const PPT_DIM = { w: 12192000, h: 6858000 };
const PPT_ZONES = { // positions EMU lues dans le modèle (x, y, largeur, hauteur)
  org: [1879517, 316048, 5600000, 738472],
  contexte: [1206497, 1995516, 4387366, 2200000],
  dates: [6891138, 1935429, 4325549, 700000],
  participants: [6893122, 3086076, 4169935, 1100000],
  bilan: [1295397, 4974019, 9922008, 1000000],
  type: [9690005, 6318914, 1672164, 448914]
};
let pptEtat = null; // { ligneId, valeurs, enCours }

// ---------- Zip minimal ----------

async function fluxVersOctets(flux) { return new Uint8Array(await new Response(flux).arrayBuffer()); }
async function inflateBrut(u8) {
  if (typeof DecompressionStream === "undefined") throw new Error("Ce navigateur ne sait pas décompresser un .pptx (DecompressionStream absent).");
  return fluxVersOctets(new Blob([u8]).stream().pipeThrough(new DecompressionStream("deflate-raw")));
}
async function deflateBrut(u8) {
  if (typeof CompressionStream === "undefined") throw new Error("Ce navigateur ne sait pas compresser un .pptx (CompressionStream absent).");
  return fluxVersOctets(new Blob([u8]).stream().pipeThrough(new CompressionStream("deflate-raw")));
}

// Renvoie un tableau ordonné [{ nom, donnees: Uint8Array }]
async function lireZip(octets) {
  const u8 = octets instanceof Uint8Array ? octets : new Uint8Array(octets);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65600); i--) { if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; } }
  if (eocd < 0) throw new Error("Le fichier n'est pas un zip/pptx valide.");
  const nb = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const res = [];
  for (let k = 0; k < nb; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error("Zip corrompu (répertoire central).");
    const methode = dv.getUint16(p + 10, true), tailleC = dv.getUint32(p + 20, true);
    const ln = dv.getUint16(p + 28, true), le = dv.getUint16(p + 30, true), lc = dv.getUint16(p + 32, true);
    const decal = dv.getUint32(p + 42, true);
    const nom = dec.decode(u8.subarray(p + 46, p + 46 + ln));
    const ln2 = dv.getUint16(decal + 26, true), le2 = dv.getUint16(decal + 28, true);
    const brut = u8.subarray(decal + 30 + ln2 + le2, decal + 30 + ln2 + le2 + tailleC);
    if (!nom.endsWith("/")) res.push({ nom, donnees: methode === 0 ? brut.slice() : await inflateBrut(brut) });
    p += 46 + ln + le + lc;
  }
  return res;
}

async function ecrireZip(entrees) {
  const enc = new TextEncoder();
  const morceaux = [], central = [];
  let decal = 0;
  const u16 = (v) => [v & 255, (v >>> 8) & 255], u32 = (v) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
  for (const e of entrees) {
    const nom = enc.encode(e.nom), crc = crc32(e.donnees);
    const comp = await deflateBrut(e.donnees);
    const entete = new Uint8Array([...u32(0x04034b50), ...u16(20), ...u16(0x0800), ...u16(8), ...u16(0), ...u16(0x21),
      ...u32(crc), ...u32(comp.length), ...u32(e.donnees.length), ...u16(nom.length), ...u16(0)]);
    morceaux.push(entete, nom, comp);
    central.push(new Uint8Array([...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0x0800), ...u16(8), ...u16(0), ...u16(0x21),
      ...u32(crc), ...u32(comp.length), ...u32(e.donnees.length), ...u16(nom.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0),
      ...u32(0), ...u32(decal)]), nom);
    decal += entete.length + nom.length + comp.length;
  }
  const tailleCentral = central.reduce((s, m) => s + m.length, 0);
  const fin = new Uint8Array([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(entrees.length), ...u16(entrees.length),
    ...u32(tailleCentral), ...u32(decal), ...u16(0)]);
  return new Blob([...morceaux, ...central, fin], { type: "application/vnd.openxmlformats-officedocument.presentationml.presentation" });
}

// ---------- Modèle dans la table Emergence_Templates ----------
let pptTemplateCache = null; // entrées zip du modèle
async function chargerTemplatePptx(forcer) {
  if (pptTemplateCache && !forcer) return pptTemplateCache;
  let t;
  try { t = await grist.docApi.fetchTable(TABLE_TEMPLATES); }
  catch (e) { throw new Error("Table « " + TABLE_TEMPLATES + " » introuvable ou illisible (" + (e.message || e) + ")."); }
  const cleFichier = Object.keys(t).find(k => k.toLowerCase() === "fichier");
  if (!cleFichier) throw new Error("La table " + TABLE_TEMPLATES + " n'a pas de colonne « Fichier ».");
  // dernière ligne ayant une pièce jointe (la dernière pièce jointe de la cellule)
  let idPj = null;
  (t.id || []).forEach((id, i) => {
    const v = t[cleFichier][i];
    const ids = Array.isArray(v) ? v.filter(x => typeof x === "number") : [];
    if (ids.length) idPj = ids[ids.length - 1];
  });
  if (!idPj) throw new Error("Aucun fichier dans la colonne Fichier de " + TABLE_TEMPLATES + ".");
  let octets;
  try {
    let r = await fetch(await urlAttachment(idPj, false));
    if (!r.ok) r = await fetch(await urlAttachment(idPj, true));
    if (!r.ok) throw new Error("HTTP " + r.status);
    octets = await r.arrayBuffer();
  } catch (e) {
    throw new Error("Téléchargement du modèle impossible (" + (e.message || e) + ").");
  }
  const entrees = await lireZip(octets);
  const slides = entrees.filter(e => /^ppt\/slides\/slide\d+\.xml$/.test(e.nom));
  const dec = new TextDecoder();
  const cible = slides.filter(s => dec.decode(s.donnees).includes("&lt;Organisation&gt;"));
  if (slides.length !== 1 || cible.length !== 1) {
    throw new Error("Le modèle doit être un .pptx d'une seule diapo contenant la balise <Organisation> (trouvé : " + slides.length + " diapo(s), " + cible.length + " avec la balise).");
  }
  pptTemplateCache = entrees;
  return entrees;
}

// ---------- Ajustement de la taille du texte (réduit pour tenir dans la zone) ----------
// Estimation : largeur moyenne d'un caractère ≈ 0,5 × corps ; interligne 1,2. Corps de base → plancher 8 pt.
function pptTailleAjustee(lignes, cle, base) {
  const z = PPT_ZONES[cle];
  const largeur = z[2] - 182880, hauteur = z[3] - 91440; // marges internes
  const txt = (lignes || []).filter(Boolean);
  for (let pt = base / 100; pt >= 8; pt -= 0.5) {
    const cpl = Math.max(1, Math.floor(largeur / (pt * 12700 * 0.5)));
    const nb = txt.reduce((s, l) => s + Math.max(1, Math.ceil(String(l).length / cpl)), 0);
    if (nb * pt * 12700 * 1.2 <= hauteur) return Math.round(pt * 100);
  }
  return 800;
}
const PPT_TAILLE_BASE = { contexte: 1800, dates: 1800, participants: 1800, bilan: 1800 };

// ---------- Remplissage du XML de la diapo ----------
const NS_A = "http://schemas.openxmlformats.org/drawingml/2006/main";
function remplirSlideXml(xml, v) {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  if (doc.getElementsByTagName("parsererror").length) throw new Error("XML de la diapo illisible.");
  const sz = (txt, grand) => String(txt || "").length > (grand ? 28 : 9999) ? (String(txt).length > 40 ? 2200 : 2800) : null;
  const regles = [
    { test: t => t === "<Organisation>", lignes: [v.org], taille: sz(v.org, true) },
    { test: t => t === "<objet de la demande>", lignes: v.contexte, taille: pptTailleAjustee(v.contexte, "contexte", PPT_TAILLE_BASE.contexte) },
    { test: t => t === "<une ou deux dates clés>", lignes: v.dates, taille: pptTailleAjustee(v.dates, "dates", PPT_TAILLE_BASE.dates) },
    { test: t => t.startsWith("<sponsors"), lignes: v.participants, taille: pptTailleAjustee(v.participants, "participants", PPT_TAILLE_BASE.participants) },
    { test: t => t.startsWith("<synthèse"), lignes: v.bilan, taille: pptTailleAjustee(v.bilan, "bilan", PPT_TAILLE_BASE.bilan) },
    { test: t => t === "<type>", lignes: [v.type] }
  ];
  const paragraphes = Array.from(doc.getElementsByTagNameNS(NS_A, "p"));
  for (const p of paragraphes) {
    const runs = Array.from(p.getElementsByTagNameNS(NS_A, "r"));
    if (!runs.length) continue;
    const texte = runs.map(r => (r.getElementsByTagNameNS(NS_A, "t")[0] || {}).textContent || "").join("").replace(/\s+/g, " ").trim();
    const regle = regles.find(r => r.test(texte.replace("’", "'")) || r.test(texte));
    if (!regle) continue;
    let lignes = (regle.lignes || []).map(s => String(s == null ? "" : s)).filter(s => s.length);
    if (!lignes.length) lignes = [""];
    runs.slice(1).forEach(r => r.parentNode.removeChild(r));
    const run = runs[0];
    if (regle.taille) run.getElementsByTagNameNS(NS_A, "rPr")[0].setAttribute("sz", String(regle.taille));
    const gabarit = p.cloneNode(true);
    const poser = (para, txt) => { para.getElementsByTagNameNS(NS_A, "t")[0].textContent = txt; };
    poser(p, lignes[0]);
    let precedent = p;
    for (let i = 1; i < lignes.length; i++) {
      const c = gabarit.cloneNode(true);
      poser(c, lignes[i]);
      precedent.parentNode.insertBefore(c, precedent.nextSibling);
      precedent = c;
    }
  }
  return new XMLSerializer().serializeToString(doc);
}

async function genererPptx(valeurs) {
  const entrees = await chargerTemplatePptx(false);
  const dec = new TextDecoder(), enc = new TextEncoder();
  const sortie = entrees.map(e => /^ppt\/slides\/slide\d+\.xml$/.test(e.nom)
    ? { nom: e.nom, donnees: enc.encode(remplirSlideXml(dec.decode(e.donnees), valeurs)) } : e);
  sortie.sort((a, b) => (a.nom === "[Content_Types].xml" ? -1 : b.nom === "[Content_Types].xml" ? 1 : 0));
  return ecrireZip(sortie);
}

// ---------- Contenu issu de la fiche ----------
function pptTronquer(s, n) {
  s = String(s || "").replace(/\s+/g, " ").trim();
  return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, "") + "…" : s;
}
function pptLignesRida(ligne) {
  return ridaToutes.filter(r => idDepuisRef(r.ID2) === ligne.id && !estLigneJournalAuto(r))
    .sort((a, b) => Number(a.Pour_le || a.Fait_le || 0) - Number(b.Pour_le || b.Fait_le || 0));
}
function pptParticipants(ligne) {
  const L = [];
  const sp = nomActeur(ligne.Sponsor); if (sp) L.push("Demandeur : " + sp);
  if (ligne.Porteurs) L.push("Porteur : " + ligne.Porteurs);
  const pp = nomActeur(ligne.Parties_prenantes_concernees); if (pp) L.push("Parties prenantes : " + pp);
  return L;
}
function pptContenuBrut(ligne) {
  const dates = [];
  if (ligne.Date_de_soumission) dates.push(formaterDate(ligne.Date_de_soumission) + " : demande initiale");
  if (ligne.Date_de_cloture) dates.push(formaterDate(ligne.Date_de_cloture) + " : clôture");
  const lignesTexte = (v) => exportTexteMarkdown(v || "").split(/\n+/).map(s => s.trim()).filter(Boolean);
  const objet = lignesTexte(ligne.Objet_de_la_demande).concat(lignesTexte(ligne.Detail_de_la_demande));
  const bilan = lignesTexte(ligne.Synthese_de_la_demande || ligne.Synthese_reformulation_de_l_irritant_et_etat_de_son_traitement);
  return {
    org: ligne.Organisation || "",
    contexte: objet,
    dates: dates.slice(0, 2),
    participants: pptParticipants(ligne),
    bilan: bilan,
    type: typologiesDeLigne(ligne)[0] || ""
  };
}
function pptContexteLlm(ligne) {
  const L = [];
  const add = (k, v) => { const t = exportTexteMarkdown(v == null ? "" : v); if (t) L.push(k + " : " + pptTronquer(t, 2500)); };
  add("Organisation", ligne.Organisation); add("Titre", ligne.Titre); add("Statut", ligne.Statut);
  add("Objet de la demande", ligne.Objet_de_la_demande); add("Détail de la demande", ligne.Detail_de_la_demande);
  add("Synthèse de la demande", ligne.Synthese_de_la_demande);
  add("Synthèse de l'irritant et état de son traitement", ligne.Synthese_reformulation_de_l_irritant_et_etat_de_son_traitement);
  add("Main courante", ligne.Main_courante);
  if (ligne.Date_Proposition) L.push("Proposition : " + formaterDate(ligne.Date_Proposition));
  if (ligne.Date_Go_NoGo_SDID) L.push("GO/NOGO : " + formaterDate(ligne.Date_Go_NoGo_SDID));
  if (ligne.Date_MVP_previsionnelle) L.push("MVP prévisionnel : " + formaterDate(ligne.Date_MVP_previsionnelle));
  if (ligne.Date_MVP_realisee) L.push("MVP réalisé : " + formaterDate(ligne.Date_MVP_realisee));
  if (ligne.Date_de_soumission) L.push("Date d'entrée : " + formaterDate(ligne.Date_de_soumission));
  if (ligne.Date_de_cloture) L.push("Date de clôture : " + formaterDate(ligne.Date_de_cloture));
  const rida = pptLignesRida(ligne).slice(-12).map(exportLigneRida);
  if (rida.length) L.push("Lignes RIDA :\n" + rida.join("\n"));
  return L.join("\n");
}
const PROMPT_PPT = "Tu prépares une diapo de synthèse pour une direction du ministère de l'Intérieur. À partir de la fiche fournie, réponds UNIQUEMENT par un objet JSON " +
  "{\"contexte\": string, \"dates\": [string, string], \"bilan\": string} en français. contexte : l'objet et l'objectif de la demande, 2 à 3 phrases, 380 caractères maximum. " +
  "dates : 1 ou 2 dates clés au format « JJ/MM/AAAA : événement » (60 caractères maximum chacune), uniquement si elles figurent dans la fiche. " +
  "bilan : synthèse de l'avancement en 3 phrases maximum, 350 caractères maximum. N'invente rien ; pas de markdown.";
async function pptCondenserParIa(ligne) {
  const rep = await appelerLlm([{ role: "system", content: PROMPT_PPT }, { role: "user", content: pptContexteLlm(ligne) }]);
  const m = rep.match(/\{[\s\S]*\}/);
  if (!m) throw new Error("Réponse de l'IA non exploitable.");
  const j = JSON.parse(m[0]);
  return {
    contexte: j.contexte ? [pptTronquer(j.contexte, 450)] : null,
    dates: Array.isArray(j.dates) ? j.dates.filter(Boolean).slice(0, 2).map(d => pptTronquer(d, 70)) : null,
    bilan: j.bilan ? [pptTronquer(j.bilan, 420)] : null
  };
}

// ---------- Modale ----------
function pptPct(z) { return "left:" + (z[0] / PPT_DIM.w * 100) + "%;top:" + (z[1] / PPT_DIM.h * 100) + "%;width:" + (z[2] / PPT_DIM.w * 100) + "%;height:" + (z[3] / PPT_DIM.h * 100) + "%;"; }
function pptRendreScene(v) {
  const sc = document.getElementById("ppt-scene");
  const carte = (x, y, w, h) => "<div class='ppt-carte' style='" + pptPct([x, y, w, h]) + "'></div>";
  const titre = (txt, x, y) => "<div class='ppt-titre-zone' style='left:" + (x / PPT_DIM.w * 100) + "%;top:" + (y / PPT_DIM.h * 100) + "%'>" + txt + "</div>";
  const zone = (cle, cls) => "<div class='ppt-texte " + (cls || "") + "' contenteditable='true' data-ppt='" + cle + "' style='" + pptPct(PPT_ZONES[cle]) + "'></div>";
  sc.innerHTML = "<div class='ppt-bande'></div>" +
    carte(931329, 1340514, 5164664, 2942163) + carte(6347431, 1340514, 5164664, 2942163) + carte(1020231, 4439534, 10491865, 1572480) +
    titre("Contexte et objectifs", 1206496, 1514970) + titre("Dates clés", 6838498, 1514970) + titre("Participants", 6829623, 2657968) + titre("Bilan / Observations", 1298637, 4526456) +
    zone("org", "ppt-org") + zone("contexte") + zone("dates") + zone("participants") + zone("bilan") +
    "<div class='ppt-type' contenteditable='true' data-ppt='type' style='" + pptPct(PPT_ZONES.type) + "'></div>" +
    "<div class='ppt-pied'>Direction de la Transformation numérique</div>";
  pptPoserValeurs(v);
}
function pptPoserValeurs(v) {
  document.querySelectorAll("#ppt-scene [data-ppt]").forEach(el => {
    const cle = el.getAttribute("data-ppt");
    const val = v[cle];
    el.textContent = Array.isArray(val) ? val.join("\n") : (val || "");
    if (PPT_TAILLE_BASE[cle]) { // même ajustement que dans le .pptx (corps en pt → % de la largeur de diapo 13,33 in)
      const pt = pptTailleAjustee(Array.isArray(val) ? val : String(val || "").split("\n"), cle, PPT_TAILLE_BASE[cle]) / 100;
      el.style.fontSize = (pt / 960 * 100) + "cqw";
    }
  });
}
function pptLireValeurs() {
  const lire = (cle) => { const el = document.querySelector("#ppt-scene [data-ppt='" + cle + "']"); return el ? String(el.innerText !== undefined ? el.innerText : el.textContent).replace(/\u00a0/g, " ") : ""; };
  const lignes = (cle) => lire(cle).split(/\n+/).map(s => s.trim()).filter(Boolean);
  return { org: lire("org").replace(/\s+/g, " ").trim(), contexte: lignes("contexte"), dates: lignes("dates"),
    participants: lignes("participants"), bilan: lignes("bilan"), type: lire("type").trim() };
}
document.getElementById("ppt-scene").addEventListener("input", () => {
  if (!pptEtat) return;
  const v = pptLireValeurs();
  Object.keys(PPT_TAILLE_BASE).forEach(cle => {
    const el = document.querySelector("#ppt-scene [data-ppt='" + cle + "']");
    el.style.fontSize = (pptTailleAjustee(v[cle], cle, PPT_TAILLE_BASE[cle]) / 100 / 960 * 100) + "cqw";
  });
});
function pptMessage(t, ok) { const m = document.getElementById("ppt-msg"); m.textContent = t || ""; m.style.color = ok ? "#2b7a3d" : "#b03030"; }

async function pptLancerIa() {
  const ligne = lignesEmergence.find(l => l.id === pptEtat.ligneId);
  if (!ligne || pptEtat.enCours) return;
  if (!llmEstConfigure()) { pptMessage("Assistant IA non configuré (Paramètres généraux) : textes bruts conservés."); return; }
  pptEtat.enCours = true;
  pptMessage("Condensation par l'IA en cours…", true);
  try {
    const r = await pptCondenserParIa(ligne);
    const v = pptLireValeurs();
    if (r.contexte) v.contexte = r.contexte;
    if (r.dates && r.dates.length) v.dates = r.dates;
    if (r.bilan) v.bilan = r.bilan;
    pptPoserValeurs(v);
    pptMessage("Textes condensés par l'IA — à relire avant de télécharger.", true);
  } catch (e) {
    pptMessage("Condensation IA impossible : " + (e.message || e) + " (textes bruts conservés).");
  } finally { pptEtat.enCours = false; }
}

function ouvrirModalePpt(ligneId) {
  const ligne = lignesEmergence.find(l => l.id === ligneId);
  if (!ligne) return;
  pptEtat = { ligneId, enCours: false };
  document.getElementById("ppt-sous-titre").textContent = (ligne.Organisation ? ligne.Organisation + " — " : "") + (ligne.Titre || "demande " + ligne.id);
  pptRendreScene(pptContenuBrut(ligne));
  pptMessage("");
  document.getElementById("modale-ppt-fond").style.display = "flex";
  chargerTemplatePptx(false).catch(e => pptMessage("Modèle : " + (e.message || e)));
}
document.getElementById("ppt-fermer").addEventListener("click", () => { document.getElementById("modale-ppt-fond").style.display = "none"; });
document.getElementById("ppt-regenerer").addEventListener("click", pptLancerIa);
document.getElementById("ppt-telecharger").addEventListener("click", async () => {
  try {
    pptMessage("Génération du fichier…", true);
    const ligne = lignesEmergence.find(l => l.id === pptEtat.ligneId) || {};
    const blob = await genererPptx(pptLireValeurs());
    const nom = "Emergence_" + String(ligne.Organisation || ("demande_" + pptEtat.ligneId)).replace(/[^\w\-]+/g, "_").slice(0, 40) + ".pptx";
    telechargerBlob(blob, nom);
    pptMessage("Fichier " + nom + " téléchargé.", true);
  } catch (e) { pptMessage("Génération impossible : " + (e.message || e)); }
});

// ===================== Droits (v0.180) : administrateurs =====================
// Liste des administrateurs dans Emergence_Parametres (clé « admins », JSON : e-mails). L'administrateur d'origine ne peut pas
// être retiré. L'e-mail de l'utilisateur vient de la table technique Emergence_Session (voir plus haut).
// ATTENTION : contrôle côté widget uniquement (masque les boutons) ; pour un verrouillage réel, ajouter une règle d'accès Grist.
const PARAM_ADMINS = "admins";
const ADMIN_ORIGINE = "mathieu.pichon@interieur.gouv.fr";
function listeAdmins() {
  const l = lireParametreJson(PARAM_ADMINS, []);
  const emails = (Array.isArray(l) ? l : []).map(x => String(x).trim().toLowerCase()).filter(Boolean);
  if (!emails.includes(ADMIN_ORIGINE)) emails.unshift(ADMIN_ORIGINE);
  return emails;
}
function estAdmin() {
  const e = String(emailUtilisateurConnecte || "").trim().toLowerCase();
  return !!e && listeAdmins().includes(e);
}
let admEdition = [];
function rendreEditeurAdmins(ok) {
  const zone = document.getElementById("param-admins-liste");
  zone.innerHTML = admEdition.map((e, i) =>
    "<div class='typo-ligne'><span style='flex:1;'>" + escapeHtml(e) + (e === ADMIN_ORIGINE ? " <span style='color:#777;font-size:0.85em;'>(administrateur d'origine)</span>" : "") + "</span>" +
    (e === ADMIN_ORIGINE ? "" : "<button type='button' class='typo-suppr' data-i='" + i + "' title='Retirer cet administrateur'" + (ok ? "" : " disabled") + ">🗑</button>") + "</div>").join("");
  zone.querySelectorAll(".typo-suppr").forEach(b => b.addEventListener("click", () => { admEdition.splice(parseInt(b.getAttribute("data-i"), 10), 1); rendreEditeurAdmins(true); }));
  document.getElementById("param-admins-saisie").disabled = !ok; document.getElementById("param-admins-ajouter").disabled = !ok;
}
function ajouterAdminSaisi() {
  const champ = document.getElementById("param-admins-saisie"), msg = document.getElementById("param-admins-msg");
  const e = champ.value.trim().toLowerCase();
  if (!e) return;
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) { msg.className = "modale-msg erreur"; msg.textContent = "Adresse invalide : " + e; return; }
  if (!admEdition.includes(e)) admEdition.push(e);
  champ.value = ""; msg.className = "modale-msg"; msg.textContent = "Cliquez sur « Enregistrer » pour appliquer."; rendreEditeurAdmins(true);
}
function majDroitsUI() {
  const bs = document.getElementById("param-onglet-sauvegarde"); if (bs) { bs.style.display = estAdmin() ? "" : "none"; if (!estAdmin() && bs.classList.contains("actif")) afficherOngletParametres("general"); }
  if (window.__majBandeau) window.__majBandeau();
  const b = document.getElementById("btn-supprimer-demande");
  if (b) b.style.display = estAdmin() ? "" : "none";
  setTimeout(() => { try { migrerAnciensStatutsSiAdmin(); } catch (e) { /* non bloquant */ } }, 0);
  afficherAvertissementTables();
  if (typeof migAfficherBandeau === "function") migAfficherBandeau();
  const bp = document.getElementById("btn-parametres"); // v0.188 : page Paramètres réservée aux administrateurs
  if (bp) bp.style.display = estAdmin() ? "" : "none";
  if (!estAdmin()) { const fp = document.getElementById("modale-parametres-fond"); if (fp) fp.style.display = "none"; }
  const zone = document.getElementById("param-admins-liste"), btn = document.getElementById("param-admins-enregistrer"), msg = document.getElementById("param-admins-msg");
  if (zone) {
    admEdition = listeAdmins();
    const ok = estAdmin() && parametresDisponibles;
    rendreEditeurAdmins(ok); if (btn) btn.disabled = !ok;
    if (msg && !msg.dataset.occupe) { msg.className = "modale-msg"; msg.textContent = ok ? "" : "Réservé aux administrateurs."; }
  }
  const eu = document.getElementById("utilisateur-connecte");
  if (eu && emailUtilisateurConnecte) eu.textContent = "👤 " + emailUtilisateurConnecte + (estAdmin() ? " (admin)" : "");
}
async function enregistrerAdmins() {
  const msg = document.getElementById("param-admins-msg");
  if (!estAdmin()) { msg.className = "modale-msg erreur"; msg.textContent = "Réservé aux administrateurs."; return; }
  const liste = [...new Set(admEdition)];
  if (!liste.includes(ADMIN_ORIGINE)) liste.unshift(ADMIN_ORIGINE);
  msg.dataset.occupe = "1"; msg.className = "modale-msg"; msg.textContent = "Enregistrement…";
  try {
    await ecrireParametreJson(PARAM_ADMINS, liste, "Adresses e-mail des administrateurs (JSON)");
    delete msg.dataset.occupe; majDroitsUI();
    msg.className = "modale-msg"; msg.textContent = "Administrateurs enregistrés (" + liste.length + ").";
  } catch (e) { delete msg.dataset.occupe; msg.className = "modale-msg erreur"; msg.textContent = "Échec : " + e.message; }
}
document.getElementById("param-admins-enregistrer").addEventListener("click", enregistrerAdmins);
document.getElementById("param-admins-ajouter").addEventListener("click", ajouterAdminSaisi);
document.getElementById("param-admins-saisie").addEventListener("keydown", (e) => { if (e.key === "Enter") ajouterAdminSaisi(); });

// ===================== Tags (v0.116) : colonne Emergence.Tag + liste des tags dans Emergence_Parametres =====================
// Table Emergence_Parametres (Cle, Valeur, Description) : paramètres applicatifs partagés. Clé « tags » : liste JSON des tags.
// Colonne Emergence.Tag : Choice List (créée par l'outil de migration de structure).
const TABLE_PARAMETRES = "Emergence_Parametres";
const COLONNE_TAG = "Tag";
const PARAM_TAGS = "tags";
const PARAM_PHRASES_RIDA = "phrases_rida";
const PARAM_QUESTIONS_IA = "questions_ia";
let parametres = {};          // { cle: { id, valeur(texte), description } }
let parametresDisponibles = false; // la table Emergence_Parametres existe et a été lue

async function chargerParametres() {
  try {
    const t = await grist.docApi.fetchTable(TABLE_PARAMETRES);
    const cle = (n) => Object.keys(t).find(k => k.toLowerCase() === n.toLowerCase());
    const cC = cle("Cle"), cV = cle("Valeur"), cD = cle("Description");
    if (!cC || !cV) throw new Error("colonnes Cle / Valeur absentes");
    parametres = {};
    (t.id || []).forEach((id, i) => { if (t[cC][i]) parametres[String(t[cC][i])] = { id, valeur: t[cV][i] == null ? "" : String(t[cV][i]), description: cD ? t[cD][i] : "" }; });
    parametresDisponibles = true;
    try { if (typeof vuesRafraichirListe === "function") vuesRafraichirListe(); } catch (e) { /* non bloquant */ }
    appliquerStatutsParametres();
    appliquerStatutsClotureParametres();
  } catch (e) {
    parametres = {}; parametresDisponibles = false;
    console.error("Table " + TABLE_PARAMETRES + " illisible (lancer la migration de structure) :", e);
  }
}
function lireParametreJson(cle, defaut) {
  const p = parametres[cle];
  if (!p || !p.valeur) return defaut;
  try { const v = JSON.parse(p.valeur); return v == null ? defaut : v; } catch (e) { return defaut; }
}
async function ecrireParametreJson(cle, valeur, description) {
  const texte = JSON.stringify(valeur);
  const p = parametres[cle];
  const action = p ? ["UpdateRecord", TABLE_PARAMETRES, p.id, { Valeur: texte }]
    : ["AddRecord", TABLE_PARAMETRES, null, { Cle: cle, Valeur: texte, Description: description || "" }];
  await grist.docApi.applyUserActions([action]);
  await chargerParametres();
}

// ===================== Listes configurables : Tags et Offres & Services (v0.166) =====================
// Deux champs « liste de valeurs » (colonnes Choice List de la table Emergence) dont les valeurs proposées sont stockées
// dans Emergence_Parametres (JSON). Même mécanique pour les deux : choix dans la fiche / la liste, et gestionnaire en lot
// dans ⚙ Paramètres généraux → « Listes ».
const COLONNE_OS = "Offres_Services";
const PARAM_OS = "offres_services";
const PARAM_TYPOLOGIES = "typologies";
const LISTES_CONFIGURABLES = {
  tag: { cle: "tag", colonne: COLONNE_TAG, param: PARAM_TAGS, nom: "tag", pluriel: "tags", article: "un", descParam: "Liste des tags proposés pour les demandes (JSON)", champ: "tag" },
  typo: { cle: "typo", colonne: COLONNE_TYPOLOGIE, param: PARAM_TYPOLOGIES, nom: "typologie", pluriel: "typologies", article: "une", descParam: "Liste des typologies de demande proposées (JSON)", champ: "typologie", defaut: () => (typologieMeta && typologieMeta.choices && typologieMeta.choices.length ? typologieMeta.choices.slice() : CHOIX_TYPOLOGIE.slice()) },
  os:  { cle: "os",  colonne: COLONNE_OS,  param: PARAM_OS,   nom: "offre ou service", pluriel: "offres et services", article: "une", descParam: "Liste des offres et services proposés pour les demandes (JSON)", champ: "os" }
};
function valeursListeLigne(def, ligne) { return typologiesDeValeur(ligne && ligne[def.colonne]); }
function colonneListePresente(def) { return lignesEmergence.length === 0 ? true : def.colonne in lignesEmergence[0]; }
function listeDefinie(def) {
  const l = lireParametreJson(def.param, null);
  if (Array.isArray(l)) return l.map(String);
  // pas encore de liste enregistrée : valeurs d'origine (choix de la colonne Grist / liste intégrée pour les typologies)
  return def.defaut ? [...new Set(def.defaut().map(String))] : [];
}
function nbFichesListe(def, v) { return lignesEmergence.filter(l => valeursListeLigne(def, l).includes(v)).length; }
function valeursUtiliseesListe(def) { return [...new Set(lignesEmergence.flatMap(l => valeursListeLigne(def, l)))]; }
// Toutes les valeurs connues : définies (dans l'ordre de la liste), puis utilisées mais non définies (ordre alphabétique).
function valeursConnuesListe(def) {
  const definies = listeDefinie(def), set = new Set(definies);
  const orphelines = valeursUtiliseesListe(def).filter(v => !set.has(v)).sort((a, b) => a.localeCompare(b, "fr"));
  return definies.concat(orphelines);
}
function actionEcritureListe(def, ligneId, liste) {
  const valeur = def.cle === "typo" ? valeurTypologiePourEcriture(liste) : (liste.length ? ["L"].concat(liste) : null);
  return ["UpdateRecord", TABLE_PRINCIPALE, ligneId, { [def.colonne]: valeur }];
}
async function enregistrerValeursListe(def, ligneId, liste) {
  if (!colonneListePresente(def)) { alert("La colonne « " + def.colonne + " » n'existe pas dans la table Emergence : lancez d'abord l'outil de migration de structure."); return; }
  try {
    await appliquerActions([actionEcritureListe(def, ligneId, liste)]);
    await rechargerEmergenceEtRafraichir(ligneId === ligneSelectionneeId ? ligneId : null);
  } catch (err) { alert("Erreur lors de l'enregistrement (" + def.pluriel + ") : " + err.message); }
}
function fermerPopupListe() { document.querySelectorAll(".popup-liste-cfg").forEach(p => p.remove()); }
function ouvrirPopupListe(def, ancre, ligneId) {
  fermerPopupListe(); fermerPopupTypologie();
  const ligne = lignesEmergence.find(l => l.id === ligneId);
  if (!ligne) return;
  let selection = valeursListeLigne(def, ligne);
  const choix = listeDefinie(def);
  selection.forEach(t => { if (!choix.includes(t)) choix.push(t); });
  const popup = document.createElement("div");
  popup.id = "popup-" + def.cle; popup.className = "popup-typologie popup-liste-cfg";
  popup.innerHTML = choix.length
    ? choix.map(v => "<label><input type='checkbox' value=\"" + escapeHtml(v) + "\"" + (selection.includes(v) ? " checked" : "") + ">" + escapeHtml(v) + "</label>").join("")
    : "<div class='popup-typologie-note'>Aucune valeur définie : ajoutez-en dans ⚙ Paramètres généraux → Listes.</div>";
  { const cont = document.createElement("div"); cont.className = "popup-choix"; while (popup.firstChild) cont.appendChild(popup.firstChild); popup.appendChild(cont); ajouterRecherchePopup(popup, cont, "Rechercher " + def.article + " " + def.nom + "…"); }
  document.body.appendChild(popup);
  const r = ancre.getBoundingClientRect(), largeur = popup.offsetWidth, hauteur = popup.offsetHeight;
  popup.style.left = Math.max(4, Math.min(r.left, window.innerWidth - largeur - 8)) + "px";
  const dessous = r.bottom + 4;
  popup.style.top = (dessous + hauteur > window.innerHeight - 8 ? Math.max(4, r.top - hauteur - 4) : dessous) + "px";
  popup.addEventListener("change", async (ev) => {
    if (ev.target.classList && ev.target.classList.contains("popup-recherche")) return;
    selection = [...popup.querySelectorAll("input:checked")].map(i => i.value);
    await enregistrerValeursListe(def, ligneId, selection);
  });
  const fermer = (e) => {
    if (e.type === "keydown" ? e.key === "Escape" : !popup.contains(e.target) && e.target !== ancre) {
      fermerPopupListe();
      document.removeEventListener("mousedown", fermer, true);
      document.removeEventListener("keydown", fermer, true);
    }
  };
  setTimeout(() => { document.addEventListener("mousedown", fermer, true); document.addEventListener("keydown", fermer, true); }, 0);
}
// Raccourcis conservés pour le code existant (Tags)
function tagsDeLigne(ligne) { return valeursListeLigne(LISTES_CONFIGURABLES.tag, ligne); }
function osDeLigne(ligne) { return valeursListeLigne(LISTES_CONFIGURABLES.os, ligne); }
function colonneTagPresente() { return colonneListePresente(LISTES_CONFIGURABLES.tag); }
function listeTagsDefinis() { return listeDefinie(LISTES_CONFIGURABLES.tag); }
function listeOsDefinis() { return listeDefinie(LISTES_CONFIGURABLES.os); }
function fermerPopupTags() { fermerPopupListe(); }
function ouvrirPopupTags(ancre, ligneId) { ouvrirPopupListe(LISTES_CONFIGURABLES.tag, ancre, ligneId); }
function ouvrirPopupOs(ancre, ligneId) { ouvrirPopupListe(LISTES_CONFIGURABLES.os, ancre, ligneId); }
async function enregistrerTags(ligneId, liste) { return enregistrerValeursListe(LISTES_CONFIGURABLES.tag, ligneId, liste); }
async function enregistrerOs(ligneId, liste) { return enregistrerValeursListe(LISTES_CONFIGURABLES.os, ligneId, liste); }

// Applique en une fois, sur la liste définie et sur toutes les fiches : renommages / fusions (ancien -> nouveau) et suppressions.
// Un renommage vers un nom déjà existant fusionne les deux valeurs. Les nouveaux noms sont ajoutés à la liste définie.
function planifierGestionListe(def, renoms, suppressions, ajouts) {
  const cle = (v) => normaliserTexteRecherche(v);
  const definies = listeDefinie(def);
  let nouvelle = [];
  const vus = new Set();
  const pousser = (v) => { const k = cle(v); if (!v || vus.has(k)) return; vus.add(k); nouvelle.push(v); };
  definies.forEach(v => { if (suppressions.has(v)) return; pousser(renoms.has(v) ? renoms.get(v) : v); });
  renoms.forEach(nv => pousser(nv));
  (ajouts || []).forEach(pousser);
  // la graphie déjà présente dans la liste fait foi (« Cloud » vs « cloud »)
  const canon = new Map(nouvelle.map(v => [cle(v), v]));
  const actions = [];
  lignesEmergence.forEach(l => {
    const avant = valeursListeLigne(def, l);
    const apres = [...new Set(avant.filter(t => !suppressions.has(t)).map(t => { const n = renoms.has(t) ? renoms.get(t) : t; return canon.get(cle(n)) || n; }))];
    if (avant.join("\u0001") !== apres.join("\u0001")) actions.push(actionEcritureListe(def, l.id, apres));
  });
  return { nouvelle, actions };
}
async function executerGestionListe(def, renoms, suppressions, ajouts) {
  const plan = planifierGestionListe(def, renoms, suppressions, ajouts);
  await ecrireParametreJson(def.param, plan.nouvelle, def.descParam);
  if (plan.actions.length) await grist.docApi.applyUserActions(plan.actions);
  if (def.cle === "typo" && typologieMeta) {
    // meilleur effort : garder aussi les choix de la colonne Grist alignés (sans bloquer si droits insuffisants)
    try {
      const options = Object.assign({}, typologieMeta.options || {}, { choices: plan.nouvelle });
      await grist.docApi.applyUserActions([["ModifyColumn", TABLE_PRINCIPALE, COLONNE_TYPOLOGIE, { widgetOptions: JSON.stringify(options) }]]);
    } catch (e) { console.warn("Choix de la colonne Points de douleurs non synchronisés :", e); }
    await chargerMetaTypologie();
  }
  await chargerTablePrincipale();
  if (typeof remplirOptionsFiltres === "function") remplirOptionsFiltres();
  afficherListe();
  const courante = lignesEmergence.find(l => l.id === ligneSelectionneeId);
  if (courante) afficherFiche(courante);
  return plan.actions.length;
}

// --- Gestionnaire en lot (⚙ Paramètres généraux → Listes) ---
const etatGestionnaire = {}; // cle -> { selection:Set, filtre, tri, edition:bool }
function gestionnaireListeAfficher(def) {
  const zone = document.getElementById("gest-" + def.cle);
  if (!zone) return;
  const etat = etatGestionnaire[def.cle] || (etatGestionnaire[def.cle] = { selection: new Set(), filtre: "", tri: "ordre", edition: false });
  const ok = parametresDisponibles && colonneListePresente(def);
  const definies = new Set(listeDefinie(def));
  let valeurs = valeursConnuesListe(def).map(v => ({ v, nb: nbFichesListe(def, v), defini: definies.has(v) }));
  etat.selection.forEach(v => { if (!valeurs.some(x => x.v === v)) etat.selection.delete(v); });
  const q = normaliserTexteRecherche(etat.filtre);
  let visibles = valeurs.filter(x => !q || normaliserTexteRecherche(x.v).includes(q));
  if (etat.tri === "nom") visibles = visibles.slice().sort((a, b) => a.v.localeCompare(b.v, "fr"));
  else if (etat.tri === "nb") visibles = visibles.slice().sort((a, b) => b.nb - a.nb || a.v.localeCompare(b.v, "fr"));
  const nbSel = etat.selection.size;
  const nbSelOrphelins = valeurs.filter(x => etat.selection.has(x.v) && !x.defini).length;
  const totalFiches = lignesEmergence.filter(l => valeursListeLigne(def, l).length).length;
  const ordreModifiable = etat.tri === "ordre" && !q;
  zone.innerHTML =
    "<div class='gl-barre'>" +
      "<input type='search' class='gl-filtre' placeholder='Filtrer…' value=\"" + escapeHtml(etat.filtre) + "\">" +
      "<select class='gl-tri' title='Tri'><option value='ordre'" + (etat.tri === "ordre" ? " selected" : "") + ">Ordre de la liste</option><option value='nom'" + (etat.tri === "nom" ? " selected" : "") + ">Nom</option><option value='nb'" + (etat.tri === "nb" ? " selected" : "") + ">Nb de demandes ↓</option></select>" +
      "<input type='text' class='gl-nouveau-nom' placeholder='Nouveau : " + escapeHtml(def.nom) + "…'><button type='button' class='gl-nouveau btn-secondaire'" + (ok ? "" : " disabled") + ">+ Ajouter</button>" +
    "</div>" +
    "<div class='gl-actions'>" +
      "<label class='gl-tout'><input type='checkbox' class='gl-tout-cb'" + (visibles.length && visibles.every(x => etat.selection.has(x.v)) ? " checked" : "") + "> Tout (visibles)</label>" +
      "<span class='gl-nbsel'>" + nbSel + " sélectionné" + (nbSel > 1 ? "s" : "") + "</span>" +
      "<button type='button' class='gl-suppr btn-secondaire'" + (ok && nbSel ? "" : " disabled") + ">🗑 Supprimer</button>" +
      "<button type='button' class='gl-definir btn-secondaire'" + (ok && nbSelOrphelins ? "" : " disabled") + " title='Ajoute à la liste proposée les valeurs utilisées mais non définies'>＋ Ajouter à la liste</button>" +
      "<button type='button' class='gl-inutilises btn-secondaire' title='Sélectionne les valeurs utilisées par aucune demande'>Sélectionner les inutilisées</button>" +
    "</div>" +
    "<datalist id='gl-datalist-" + def.cle + "'>" + valeurs.map(x => "<option value=\"" + escapeHtml(x.v) + "\">").join("") + "</datalist>" +
    "<div class='gl-liste param-liste-scroll'>" +
    (visibles.length ? visibles.map(x => {
      const iDef = [...definies].indexOf(x.v);
      return "<div class='gl-ligne" + (etat.selection.has(x.v) ? " gl-selectionnee" : "") + "' data-v=\"" + escapeHtml(x.v) + "\">" +
        "<input type='checkbox' class='gl-cb' title='Sélectionner (suppression en lot)'" + (etat.selection.has(x.v) ? " checked" : "") + ">" +
        "<span class='gl-nom gl-nom-texte' title='Cliquer pour renommer (un nom déjà existant fusionne les deux valeurs)'>" + escapeHtml(x.v) + "</span>" +
        (x.defini ? "" : "<span class='gl-badge' title='Utilisé par des demandes mais absent de la liste proposée'>non défini</span>") +
        "<span class='gl-nb" + (x.nb ? "" : " gl-nb-zero") + "'>" + x.nb + " demande" + (x.nb > 1 ? "s" : "") + "</span>" +
        (ordreModifiable && x.defini ? "<button type='button' class='gl-haut' title='Monter'" + (iDef === 0 ? " disabled" : "") + ">↑</button><button type='button' class='gl-bas' title='Descendre'" + (iDef === definies.size - 1 ? " disabled" : "") + ">↓</button>" : "") +
        "</div>";
    }).join("") : "<div class='gl-vide'>" + (valeurs.length ? "Aucune valeur ne correspond au filtre." : "Aucun " + def.nom + " pour le moment.") + "</div>") +
    "</div>" +
    "<div class='gl-pied'>" + valeurs.length + " valeur" + (valeurs.length > 1 ? "s" : "") + " · " + totalFiches + " demande" + (totalFiches > 1 ? "s" : "") + " concernée" + (totalFiches > 1 ? "s" : "") + "</div>" +
    "<div class='modale-msg gl-msg" + (ok ? "" : " erreur") + "'>" + (ok ? "" : (!parametresDisponibles ? "Table « " + TABLE_PARAMETRES + " » absente : lancez l'outil de migration de structure." : "Colonne « " + def.colonne + " » absente de la table Emergence : lancez l'outil de migration de structure.")) + "</div>";
}
function gestionnaireListeMessage(def, texte, erreur) {
  const m = document.querySelector("#gest-" + def.cle + " .gl-msg");
  if (m) { m.className = "modale-msg gl-msg" + (erreur ? " erreur" : ""); m.textContent = texte; }
}
function nbFichesTouchees(def, valeurs) { const s = new Set(valeurs); return lignesEmergence.filter(l => valeursListeLigne(def, l).some(v => s.has(v))).length; }
async function gestionnaireListeAction(def, action, param) {
  const etat = etatGestionnaire[def.cle];
  const sel = [...etat.selection];
  try {
    if (action === "ajouter") {
      const nom = String(param || "").trim();
      if (!nom) return;
      if (listeDefinie(def).some(v => normaliserTexteRecherche(v) === normaliserTexteRecherche(nom))) { gestionnaireListeMessage(def, "« " + nom + " » existe déjà.", true); return; }
      await executerGestionListe(def, new Map(), new Set(), [nom]);
      gestionnaireListeAfficher(def); gestionnaireListeMessage(def, "« " + nom + " » ajouté.");
    } else if (action === "supprimer") {
      if (!sel.length) return;
      const nbF = nbFichesTouchees(def, sel);
      if (!window.confirm("Supprimer " + sel.length + " valeur(s) :\n• " + sel.join("\n• ") + "\n\n" + (nbF ? "Elles seront retirées de " + nbF + " demande(s)." : "Aucune demande n'est concernée.") + "\nContinuer ?")) return;
      const nb = await executerGestionListe(def, new Map(), new Set(sel));
      etat.selection.clear(); etat.edition = false;
      gestionnaireListeAfficher(def); gestionnaireListeMessage(def, sel.length + " valeur(s) supprimée(s)" + (nb ? " (" + nb + " demande(s) mises à jour)." : "."));
    } else if (action === "renommer") {
      const cible = String(param || "").trim();
      if (!sel.length) return;
      if (!cible) { gestionnaireListeMessage(def, "Indiquez le nouveau nom.", true); return; }
      const renoms = new Map(sel.filter(v => v !== cible).map(v => [v, cible]));
      if (!renoms.size) { etat.edition = false; gestionnaireListeAfficher(def); return; }
      const existe = valeursConnuesListe(def).find(v => normaliserTexteRecherche(v) === normaliserTexteRecherche(cible) && !sel.includes(v));
      const fusion = sel.length > 1 || !!existe;
      const nbF = nbFichesTouchees(def, sel);
      if (nbF && !window.confirm((fusion ? "Fusionner " : "Renommer ") + sel.map(v => "« " + v + " »").join(", ") + " en « " + (existe || cible) + " »" + (existe ? " (valeur existante)" : "") + " ?\n" + nbF + " demande(s) mises à jour.\nContinuer ?")) return;
      const nb = await executerGestionListe(def, renoms, new Set());
      etat.selection.clear(); etat.edition = false;
      gestionnaireListeAfficher(def); gestionnaireListeMessage(def, (fusion ? "Fusion" : "Renommage") + " effectué" + (nb ? " (" + nb + " demande(s) mises à jour)." : "."));
    } else if (action === "definir") {
      const defs = new Set(listeDefinie(def));
      const aAjouter = sel.filter(v => !defs.has(v));
      if (!aAjouter.length) return;
      await executerGestionListe(def, new Map(), new Set(), aAjouter);
      gestionnaireListeAfficher(def); gestionnaireListeMessage(def, aAjouter.length + " valeur(s) ajoutée(s) à la liste.");
    } else if (action === "deplacer") {
      const liste = listeDefinie(def), i = liste.indexOf(param.valeur), j = i + param.sens;
      if (i < 0 || j < 0 || j >= liste.length) return;
      liste.splice(j, 0, liste.splice(i, 1)[0]);
      await ecrireParametreJson(def.param, liste, def.descParam);
      gestionnaireListeAfficher(def);
    }
  } catch (e) { gestionnaireListeMessage(def, "Échec : " + e.message, true); }
}
function brancherGestionnaireListe(def) {
  const zone = document.getElementById("gest-" + def.cle);
  if (!zone || zone.dataset.branche) return;
  zone.dataset.branche = "1";
  const etat = () => etatGestionnaire[def.cle] || (etatGestionnaire[def.cle] = { selection: new Set(), filtre: "", tri: "ordre", edition: false });
  zone.addEventListener("input", (e) => {
    if (e.target.classList.contains("gl-filtre")) {
      etat().filtre = e.target.value; const pos = e.target.selectionStart;
      gestionnaireListeAfficher(def);
      const n = zone.querySelector(".gl-filtre"); n.focus(); try { n.setSelectionRange(pos, pos); } catch (x) { /* ignore */ }
    }
  });
  zone.addEventListener("change", (e) => {
    const t = e.target, st = etat();
    if (t.classList.contains("gl-tri")) { st.tri = t.value; gestionnaireListeAfficher(def); }
    else if (t.classList.contains("gl-cb")) { const v = t.closest(".gl-ligne").getAttribute("data-v"); if (t.checked) st.selection.add(v); else st.selection.delete(v); gestionnaireListeAfficher(def); }
    else if (t.classList.contains("gl-tout-cb")) {
      const visibles = [...zone.querySelectorAll(".gl-ligne")].map(r => r.getAttribute("data-v"));
      visibles.forEach(v => { if (t.checked) st.selection.add(v); else st.selection.delete(v); });
      gestionnaireListeAfficher(def);
    }
  });
  zone.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    if (e.target.classList.contains("gl-nouveau-nom")) { e.preventDefault(); gestionnaireListeAction(def, "ajouter", e.target.value); }
  });
  // v0.285 : renommage en cliquant sur le nom (plus de renommage « sur sélection »). Entrée / perte de focus = valider, Échap = annuler.
  zone.addEventListener("click", (e) => {
    const nom = e.target.closest(".gl-nom-texte");
    if (!nom || nom.querySelector("input")) return;
    const ligneEl = nom.closest(".gl-ligne"), ancien = ligneEl.getAttribute("data-v");
    const inp = document.createElement("input");
    inp.type = "text"; inp.className = "gl-nom-edit"; inp.value = ancien; inp.style.cssText = "width:100%;box-sizing:border-box;";
    inp.setAttribute("list", "gl-datalist-" + def.cle);
    nom.textContent = ""; nom.appendChild(inp); inp.focus(); inp.select();
    let fini = false;
    const terminer = (valider) => {
      if (fini) return; fini = true;
      const nouveau = inp.value.trim();
      if (!valider || !nouveau || nouveau === ancien) { gestionnaireListeAfficher(def); return; }
      etat().selection = new Set([ancien]);
      gestionnaireListeAction(def, "renommer", nouveau);
    };
    inp.addEventListener("keydown", (ev) => { if (ev.key === "Enter") { ev.preventDefault(); terminer(true); } else if (ev.key === "Escape") { ev.preventDefault(); terminer(false); } });
    inp.addEventListener("blur", () => terminer(true));
  });
  zone.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    const st = etat(), c = b.classList;
    if (c.contains("gl-nouveau")) gestionnaireListeAction(def, "ajouter", zone.querySelector(".gl-nouveau-nom").value);
    else if (c.contains("gl-suppr")) gestionnaireListeAction(def, "supprimer");
    else if (c.contains("gl-definir")) gestionnaireListeAction(def, "definir");
    else if (c.contains("gl-inutilises")) { valeursConnuesListe(def).filter(v => !nbFichesListe(def, v)).forEach(v => st.selection.add(v)); gestionnaireListeAfficher(def); }
    else if (c.contains("gl-haut") || c.contains("gl-bas")) gestionnaireListeAction(def, "deplacer", { valeur: b.closest(".gl-ligne").getAttribute("data-v"), sens: c.contains("gl-haut") ? -1 : 1 });
  });
}
function initialiserGestionnairesListes() {
  Object.values(LISTES_CONFIGURABLES).forEach(def => { brancherGestionnaireListe(def); gestionnaireListeAfficher(def); });
}


// ===================== Réponses au formulaire de satisfaction (v0.238) =====================
// Table Emergence_Satisfaction alimentée par un formulaire Grist natif (voir docs/formulaire-satisfaction-grist.md) : lecture seule dans la fiche.
const TABLE_SATISFACTION = "Emergence_Satisfaction";
let reponsesSatisfaction = [];
async function chargerSatisfactions() {
  try { reponsesSatisfaction = tableVersLignes(await grist.docApi.fetchTable(TABLE_SATISFACTION)); }
  catch (e) { reponsesSatisfaction = []; }
}
function satisfactionHtml(ligne) {
  const reps = reponsesSatisfaction.filter(r => idDepuisRef(r.Projet) === ligne.id);
  if (!reps.length) return "";
  const classe = { "Résolu": "etat-ok", "Partiellement résolu": "etat-part", "Non résolu": "etat-non" };
  return "<div class='bandeau-ligne bandeau-ligne-satisfaction'><span class='champ-label'>Satisfaction (" + reps.length + ")</span>" + reps.map(r => {
    const id = idDepuisRef(r.Demandeur), qui = id ? ligneActeur(id) : "", d = typeof r.Date_reponse === "number" && r.Date_reponse ? formaterDate(r.Date_reponse) : "";
    return "<span class='reponse-satisfaction' title=\"" + escapeHtml((qui || "—") + (d ? ", " + d : "")) + "\"><b class='" + (classe[r.Satisfaction] || "") + "'>" + escapeHtml(r.Satisfaction || "—") + "</b>" +
      (qui ? " · " + escapeHtml(qui) : "") + (d ? " · " + escapeHtml(d) : "") + (r.Irritants_non_resolus ? " — « " + escapeHtml(String(r.Irritants_non_resolus)) + " »" : "") + "</span>";
  }).join("") + "</div>";
}

// ===================== Clôture (archivage) des demandes et statuts de clôture (v0.238) =====================
// La clôture n'est plus un statut : c'est un état indépendant de la fiche (boutons radio Ouverte / Clôturée).
// Colonnes de Emergence (créées au premier usage) : Archivee (Bool) et Statut_cloture (Text, élément de la liste Paramètres « statuts de clôture »).
// Les statistiques de réponse aux points de douleurs se calculent sur les demandes clôturées, selon la catégorie de leur statut de clôture.
const COLONNE_ARCHIVEE = "Archivee", COLONNE_STATUT_CLOTURE = "Statut_cloture";
const PARAM_STATUTS_CLOTURE = "statuts_cloture";
const CATEGORIES_CLOTURE = { resolu: "Résolu", partiel: "Partiellement résolu", non: "Non résolu", ignore: "Ignoré dans les statistiques" };
const STATUTS_CLOTURE_DEFAUT = [
  { nom: "Résolu", categorie: "resolu" }, { nom: "Partiellement résolu", categorie: "partiel" },
  { nom: "Non résolu", categorie: "non" }, { nom: "Sans réponse du client", categorie: "ignore" }, { nom: "Duplicate", categorie: "ignore" }
];
const STATUT_CLOTURE_DUPLICATE = "Duplicate"; // statut de clôture système : non renommable, non supprimable, toujours ignoré dans les statistiques
let STATUTS_CLOTURE = STATUTS_CLOTURE_DEFAUT.map(s => Object.assign({}, s));
const douleursDeplieesLigne = new Set(); // fiches dont la puce « +N » a été dépliée
function appliquerStatutsClotureParametres() {
  const brut = lireParametreJson(PARAM_STATUTS_CLOTURE, null);
  const vus = new Set();
  const liste = Array.isArray(brut) ? brut.filter(s => s && typeof s.nom === "string" && s.nom.trim() && CATEGORIES_CLOTURE[s.categorie])
    .map(s => ({ nom: s.nom.trim(), categorie: s.categorie })).filter(s => !vus.has(s.nom) && vus.add(s.nom)) : [];
  STATUTS_CLOTURE = (liste.length ? liste : STATUTS_CLOTURE_DEFAUT).map(s => s.nom === STATUT_CLOTURE_DUPLICATE ? { nom: s.nom, categorie: "ignore" } : Object.assign({}, s));
  if (!STATUTS_CLOTURE.some(s => s.nom === STATUT_CLOTURE_DUPLICATE)) STATUTS_CLOTURE.push({ nom: STATUT_CLOTURE_DUPLICATE, categorie: "ignore" });
}
function estArchivee(l) { return !!(l && l[COLONNE_ARCHIVEE]); }
function categorieCloture(l) { const s = STATUTS_CLOTURE.find(x => x.nom === (l && l[COLONNE_STATUT_CLOTURE])); return s ? s.categorie : ""; }
async function assurerColonnesCloture() {
  const acts = [];
  if (!lignesEmergence.some(l => COLONNE_ARCHIVEE in l)) acts.push(["AddColumn", TABLE_PRINCIPALE, COLONNE_ARCHIVEE, { type: "Bool", label: "Archivée", isFormula: false }]);
  if (!lignesEmergence.some(l => COLONNE_STATUT_CLOTURE in l)) acts.push(["AddColumn", TABLE_PRINCIPALE, COLONNE_STATUT_CLOTURE, { type: "Text", label: "Statut de clôture", isFormula: false }]);
  if (acts.length) await grist.docApi.applyUserActions(acts);
}
async function ecrireClotureDemande(ligne, champs, msgEl) {
  try {
    await assurerColonnesCloture();
    await appliquerActions([["UpdateRecord", TABLE_PRINCIPALE, ligne.id, champs]]);
    await rechargerEmergenceEtRafraichir(ligne.id);
    try { afficherActivite(); } catch (e) { /* onglet absent */ }
  } catch (err) { if (msgEl) { msgEl.textContent = "Erreur : " + err.message; msgEl.style.color = "#b00020"; } else alert("Erreur : " + err.message); }
}
function nbDemandesStatutCloture(nom) { return lignesEmergence.filter(l => estArchivee(l) && l[COLONNE_STATUT_CLOTURE] === nom).length; }

// Reporting : taux de réponse aux points de douleurs. Sont comptés les points de douleurs des demandes clôturées dont le statut de clôture
// n'est pas de catégorie « ignoré » (ex. clôture faute de réponse du client) ; chaque point prend la catégorie du statut de clôture de sa demande.
function calculerResolutionDouleurs() {
  const items = []; let ignorees = 0, sansStatut = 0, demandes = 0;
  lignesEmergence.forEach(l => {
    if (!estArchivee(l)) return;
    const cat = categorieCloture(l);
    if (cat === "ignore") { ignorees++; return; }
    if (!cat) { sansStatut++; return; }
    demandes++;
    typologiesDeLigne(l).forEach(p => items.push({ ligne: l, point: p, cat, cloture: l[COLONNE_STATUT_CLOTURE] }));
  });
  return { items, ignorees, sansStatut, demandes };
}
function afficherResolutionDouleurs() {
  const zone = document.getElementById("douleurs-resolution");
  if (!zone) return;
  const calc = calculerResolutionDouleurs(), items = calc.items, total = items.length;
  const nb = c => items.filter(i => i.cat === c).length;
  const ok = nb("resolu"), part = nb("partiel"), non = nb("non");
  const pct = (n) => total ? Math.round(100 * n / total) : 0;
  const tot = document.getElementById("douleurs-resolution-total");
  if (tot) tot.textContent = "· " + total + " irritant" + (total > 1 ? "s" : "") + " sur " + new Set(items.map(i => i.ligne.id)).size + " demande(s) clôturée(s) ayant des points de douleurs";
  const note = "<div style='color:#555;font-size:0.9em;margin:2px 0 8px;'>Calculé sur les demandes <b>clôturées</b> d'après leur statut de clôture. " +
    "Ignorées : <b>" + calc.ignorees + "</b> demande(s) clôturée(s) dans un statut de catégorie « ignoré » (ex. sans réponse du client)" +
    (calc.sansStatut ? " · <b>" + calc.sansStatut + "</b> clôturée(s) sans statut de clôture (non comptées)" : "") + ".</div>";
  if (!total) { zone.innerHTML = note + "<div style='color:#777;'>Aucun point de douleur dans les demandes clôturées prises en compte.</div>"; return; }
  const seg = (n, cls) => n ? "<div class='dr-seg " + cls + "' style='flex:" + n + ";' title='" + n + "'>" + (pct(n) >= 8 ? pct(n) + " %" : "") + "</div>" : "";
  let h = note + "<div class='dr-global'><div class='dr-taux'>" + pct(ok) + " %</div><div><b>résolus</b> (" + ok + " / " + total + ")" +
    "<br><span style='color:#555;'>dont partiellement : " + part + " (" + pct(part) + " %) · non résolus : " + non + " (" + pct(non) + " %)</span></div></div>" +
    "<div class='dr-barre'>" + seg(ok, "etat-ok-fond") + seg(part, "etat-part-fond") + seg(non, "etat-non-fond") + "</div>";
  const parPoint = new Map();
  items.forEach(i => { const o = parPoint.get(i.point) || { t: 0, ok: 0, part: 0, non: 0 }; o.t++; if (i.cat === "resolu") o.ok++; else if (i.cat === "partiel") o.part++; else o.non++; parPoint.set(i.point, o); });
  h += "<details style='margin:8px 0;'><summary><b>Détail par point de douleur</b> (" + parPoint.size + ")</summary><table class='dl-table'><thead><tr><th>Point de douleur</th><th>Total</th><th>Résolus</th><th>Partiels</th><th>Non résolus</th><th>Taux</th></tr></thead><tbody>" +
    [...parPoint.entries()].sort((a, b) => b[1].t - a[1].t).map(([p, o]) => "<tr><td>" + escapeHtml(p) + "</td><td>" + o.t + "</td><td>" + o.ok + "</td><td>" + o.part + "</td><td>" + o.non + "</td><td>" + Math.round(100 * o.ok / o.t) + " %</td></tr>").join("") + "</tbody></table></details>";
  const ouverts = items.filter(i => i.cat !== "resolu").sort((a, b) => (a.cat === b.cat ? a.ligne.id - b.ligne.id : a.cat === "non" ? -1 : 1));
  const icone = { resolu: "✓", partiel: "◐", non: "○" }, classe = { resolu: "etat-ok", partiel: "etat-part", non: "etat-non" };
  h += "<details open><summary><b>Irritants non ou partiellement résolus</b> (" + ouverts.length + ")</summary><div class='param-liste-scroll' style='max-height:320px;'><table class='dl-table'><thead><tr><th>Demande</th><th>Point de douleur</th><th>Statut de clôture</th></tr></thead><tbody>" +
    ouverts.map(i => "<tr><td><a href='#' data-aller-demande-dr='" + i.ligne.id + "'>" + escapeHtml(refDemande(i.ligne.id) + " — " + tronquerTexte(i.ligne.Titre || "", 50)) + "</a></td><td>" + escapeHtml(i.point) +
      "</td><td><span class='" + classe[i.cat] + "'>" + icone[i.cat] + "</span> " + escapeHtml(i.cloture) + "</td></tr>").join("") + "</tbody></table></div></details>";
  zone.innerHTML = h;
}
document.addEventListener("click", (e) => {
  const a = e.target.closest && e.target.closest("[data-aller-demande-dr]");
  if (!a) return;
  e.preventDefault();
  basculerVue("demandes"); selectionnerLigne(Number(a.getAttribute("data-aller-demande-dr")));
});

// --- Paramètres : liste des statuts de clôture ---
let stcEdition = [];
function msgStc(t, erreur) { const m = document.getElementById("param-stc-msg"); if (m) { m.textContent = t || ""; m.style.color = erreur ? "#b00020" : ""; } }
function initialiserEditeurStatutsCloture() { stcEdition = STATUTS_CLOTURE.map(s => ({ orig: s.nom, nom: s.nom, categorie: s.categorie })); rendreEditeurStatutsCloture(); }
function rendreEditeurStatutsCloture() {
  const zone = document.getElementById("param-stc-liste");
  if (!zone) return;
  zone.innerHTML = "<table class='dl-table'><thead><tr><th></th><th>Statut de clôture</th><th title='Comment ce statut compte dans les statistiques de réponse aux points de douleurs'>Dans les statistiques</th><th>Dem.</th><th></th></tr></thead><tbody>" +
    stcEdition.map((s, i) => {
      const nb = s.orig ? nbDemandesStatutCloture(s.orig) : 0, verrou = s.orig === STATUT_CLOTURE_DUPLICATE;
      return "<tr data-i='" + i + "'><td style='white-space:nowrap;'><button type='button' class='stc-haut' title='Monter'>▲</button><button type='button' class='stc-bas' title='Descendre'>▼</button></td>" +
        "<td><input type='text' class='stc-nom' value=\"" + escapeHtml(s.nom) + "\" style='width:220px;'" + (verrou ? " readonly title='Statut de clôture système (remplace l&#39;ancien statut Duplicate) : non renommable'" : "") + "></td>" +
        "<td><select class='stc-cat'" + (verrou ? " disabled" : "") + ">" + Object.keys(CATEGORIES_CLOTURE).map(c => "<option value='" + c + "'" + (c === s.categorie ? " selected" : "") + ">" + escapeHtml(CATEGORIES_CLOTURE[c]) + "</option>").join("") + "</select></td>" +
        "<td style='text-align:right;'>" + nb + "</td>" +
        "<td><button type='button' class='stc-suppr' title=\"" + (verrou ? "Statut système : non supprimable" : nb ? "Utilisé par " + nb + " demande(s) : réaffectez-les d'abord" : "Supprimer") + "\"" + (nb || verrou ? " disabled" : "") + ">🗑</button></td></tr>";
    }).join("") + "</tbody></table>";
}
function lireChampsEditeurStatutsCloture() {
  document.querySelectorAll("#param-stc-liste tbody tr").forEach(tr => {
    const s = stcEdition[Number(tr.getAttribute("data-i"))]; if (!s) return;
    if (s.orig === STATUT_CLOTURE_DUPLICATE) return;
    s.nom = tr.querySelector(".stc-nom").value; s.categorie = tr.querySelector(".stc-cat").value;
  });
}
async function enregistrerStatutsCloture() {
  if (!estAdmin()) return;
  lireChampsEditeurStatutsCloture();
  const noms = stcEdition.map(s => s.nom.trim());
  if (!noms.length) { msgStc("La liste est vide.", true); return; }
  if (noms.some(n => !n)) { msgStc("Un statut de clôture n'a pas de nom.", true); return; }
  if (new Set(noms.map(n => n.toLowerCase())).size !== noms.length) { msgStc("Deux statuts de clôture portent le même nom.", true); return; }
  const renommes = stcEdition.filter(s => s.orig && s.orig !== s.nom.trim());
  try {
    await ecrireParametreJson(PARAM_STATUTS_CLOTURE, stcEdition.map(s => ({ nom: s.nom.trim(), categorie: s.categorie })), "Statuts de clôture des demandes (nom, catégorie dans les statistiques) (JSON)");
    const actions = [];
    renommes.forEach(s => lignesEmergence.filter(l => estArchivee(l) && l[COLONNE_STATUT_CLOTURE] === s.orig).forEach(l => actions.push(["UpdateRecord", TABLE_PRINCIPALE, l.id, { [COLONNE_STATUT_CLOTURE]: s.nom.trim() }])));
    if (actions.length) await appliquerActions(actions);
    appliquerStatutsClotureParametres();
    await rechargerEmergenceEtRafraichir(typeof ligneSelectionneeId !== "undefined" ? ligneSelectionneeId : null);
    try { afficherActivite(); } catch (e) { /* onglet absent */ }
    initialiserEditeurStatutsCloture();
    msgStc("Statuts de clôture enregistrés" + (actions.length ? " (" + actions.length + " demande(s) mise(s) à jour)" : "") + ".");
  } catch (err) { msgStc("Erreur : " + err.message, true); }
}
document.addEventListener("click", (e) => {
  const b = e.target.closest && e.target.closest("#param-stc-section button");
  if (!b) return;
  if (b.id === "param-stc-ajouter") { lireChampsEditeurStatutsCloture(); stcEdition.push({ orig: "", nom: "Nouveau statut de clôture", categorie: "non" }); rendreEditeurStatutsCloture(); }
  else if (b.id === "param-stc-enregistrer") enregistrerStatutsCloture();
  else if (b.id === "param-stc-defaut") {
    lireChampsEditeurStatutsCloture();
    const utilises = stcEdition.filter(s => s.orig && nbDemandesStatutCloture(s.orig) > 0 && !STATUTS_CLOTURE_DEFAUT.some(d => d.nom === s.orig));
    stcEdition = STATUTS_CLOTURE_DEFAUT.map(d => ({ orig: stcEdition.some(s => s.orig === d.nom) ? d.nom : "", nom: d.nom, categorie: d.categorie })).concat(utilises);
    rendreEditeurStatutsCloture(); msgStc("Valeurs d'origine rétablies (non enregistré).");
  } else {
    const tr = b.closest("tr"); if (!tr) return;
    lireChampsEditeurStatutsCloture();
    const i = Number(tr.getAttribute("data-i"));
    if (b.classList.contains("stc-haut") && i > 0) [stcEdition[i - 1], stcEdition[i]] = [stcEdition[i], stcEdition[i - 1]];
    else if (b.classList.contains("stc-bas") && i < stcEdition.length - 1) [stcEdition[i + 1], stcEdition[i]] = [stcEdition[i], stcEdition[i + 1]];
    else if (b.classList.contains("stc-suppr") && !b.disabled) stcEdition.splice(i, 1);
    rendreEditeurStatutsCloture();
  }
});

// ===================== Analyse IA des points de douleurs (v0.189) =====================
// Paramètres → « Analyse IA » : le LLM lit les demandes et propose des points de douleurs. Le prompt est un paramètre
// (Emergence_Parametres, clé « prompt_points_douleurs »). Rien n'est écrit sans validation dans le tableau de revue.
const COLONNE_DOULEURS_IA = "Points_douleurs_IA"; // ChoiceList (créée au premier usage) : valeurs affectées par l'IA et pas encore validées
function douleursIaDeLigne(l) {
  const ia = typologiesDeValeur(l && l[COLONNE_DOULEURS_IA]);
  return typologiesDeLigne(l).filter(v => ia.includes(v)); // une valeur retirée de la demande n'est plus « à valider »
}
async function validerDouleurIa(ligne, valeur) {
  const reste = douleursIaDeLigne(ligne).filter(v => v !== valeur);
  try {
    await appliquerActions([["UpdateRecord", TABLE_PRINCIPALE, ligne.id, { [COLONNE_DOULEURS_IA]: reste.length ? ["L"].concat(reste) : null }]]);
    await rechargerEmergenceEtRafraichir(ligne.id);
  } catch (err) { alert("Erreur lors de la validation : " + err.message); }
}
async function marquerTousDouleursAValider() {
  if (!estAdmin()) return;
  const cibles = lignesEmergence.filter(l => typologiesDeLigne(l).length);
  if (!cibles.length) { msgDouleurs("Aucune demande n'a de point de douleur.", true); return; }
  const nbPoints = cibles.reduce((n, l) => n + typologiesDeLigne(l).length, 0);
  if (!confirm(nbPoints + " point(s) de douleur sur " + cibles.length + " demande(s) seront marqués « à valider » (🤖) dans les fiches. Continuer ?")) return;
  const actions = cibles.map(l => ["UpdateRecord", TABLE_PRINCIPALE, l.id, { [COLONNE_DOULEURS_IA]: ["L"].concat(typologiesDeLigne(l)) }]);
  if (!lignesEmergence.some(l => COLONNE_DOULEURS_IA in l))
    actions.unshift(["AddColumn", TABLE_PRINCIPALE, COLONNE_DOULEURS_IA, { type: "ChoiceList", label: "Points de douleurs proposés par l'IA (à valider)", isFormula: false }]);
  try {
    await appliquerActions(actions);
    await rechargerEmergenceEtRafraichir(null);
    msgDouleurs(nbPoints + " point(s) de douleur marqué(s) « à valider » sur " + cibles.length + " demande(s).");
  } catch (err) { msgDouleurs("Erreur : " + err.message, true); }
}
const PARAM_PROMPT_DOULEURS = "prompt_points_douleurs";
const PROMPT_DOULEURS_DEFAUT =
  "Tu aides l'équipe Émergence (ministère de l'Intérieur) à identifier les POINTS DE DOULEUR : les problèmes typiques rencontrés " +
  "par les demandeurs (freins, irritants, manques), distincts des solutions ou offres proposées.\n" +
  "Pour chaque demande fournie, propose 0 à 3 points de douleur.\n" +
  "Règles :\n" +
  "- Privilégie les points de douleur déjà existants (liste fournie) quand ils correspondent.\n" +
  "- N'en crée un nouveau que s'il est récurrent ou clairement distinct ; nom court (2 à 6 mots), formulé comme un problème, pas comme une solution.\n" +
  "- N'invente rien : si la demande ne décrit pas de problème exploitable, ne propose rien.";
const FORMAT_REPONSE_DOULEURS =
  "\n\nFORMAT DE RÉPONSE OBLIGATOIRE : uniquement un tableau JSON, sans texte autour, de la forme " +
  "[{\"id\": 12, \"points\": [\"Point A\", \"Point B\"]}]. Une entrée par demande fournie (points: [] si rien). " +
  "Reprends exactement l'orthographe des points existants quand tu les réutilises.";
const BUDGET_LOT_DOULEURS = 12000;   // caractères de fiches par appel
const CHAMPS_DOULEURS = ["Objet_de_la_demande", "Detail_de_la_demande", "Problematique_transverse", "Causes_racines_de_l_irritant",
  "Synthese_reformulation_de_l_irritant_et_etat_de_son_traitement", "Main_courante"];
let analyseDouleurs = null;       // { propositions: Map id->[valeurs], noms: Map valeur->nom final, retenues: Set valeurs, annule }
let analyseDouleursEnCours = false;

function promptDouleursCourant() { const p = lireParametreJson(PARAM_PROMPT_DOULEURS, null); return typeof p === "string" && p.trim() ? p : PROMPT_DOULEURS_DEFAUT; }
function msgDouleurs(t, erreur) { const m = document.getElementById("param-dl-msg"); if (m) { m.textContent = t || ""; m.style.color = erreur ? "#b00020" : ""; } }
function initialiserAnalyseDouleurs() {
  const zone = document.getElementById("param-dl-prompt");
  if (zone) zone.value = promptDouleursCourant();
  rendreRevueDouleurs();
}
function demandesAAnalyser(portee) {
  return lignesEmergence.filter(l => {
    if (portee !== "toutes" && estDemandeFermee(l)) return false;
    if (portee === "sans" && typologiesDeLigne(l).length) return false;
    return true;
  });
}
function texteDemandePourDouleurs(l) {
  const parties = [];
  CHAMPS_DOULEURS.forEach(c => { const t = iaTexteChamp(l[c]); if (t) parties.push(libelleChampJournal(c) + " : " + t); });
  return "### #" + l.id + " — " + (iaTexteChamp(l.Titre) || "Sans titre") + "\n" + (parties.join("\n") || "(aucun détail renseigné)");
}
function decouperEnLots(demandes) {
  const lots = []; let cur = [], n = 0;
  demandes.forEach(l => {
    const t = texteDemandePourDouleurs(l);
    if (cur.length && n + t.length > BUDGET_LOT_DOULEURS) { lots.push(cur); cur = []; n = 0; }
    cur.push({ id: l.id, texte: t }); n += t.length;
  });
  if (cur.length) lots.push(cur);
  return lots;
}
function extraireJsonTableau(texte) {
  let t = String(texte || "").replace(/```(?:json)?/gi, "");
  const a = t.indexOf("["), b = t.lastIndexOf("]");
  if (a < 0 || b <= a) throw new Error("réponse non exploitable (pas de tableau JSON)");
  const v = JSON.parse(t.slice(a, b + 1));
  if (!Array.isArray(v)) throw new Error("réponse non exploitable");
  return v;
}
async function lancerAnalyseDouleurs() {
  if (!estAdmin() || analyseDouleursEnCours) return;
  if (!llmEstConfigure()) { msgDouleurs("Assistant IA non configuré : renseignez l'URL et le modèle dans l'onglet « Assistant IA ».", true); return; }
  const portee = document.getElementById("param-dl-portee").value;
  const demandes = demandesAAnalyser(portee);
  if (!demandes.length) { msgDouleurs("Aucune demande dans ce périmètre.", true); return; }
  const lots = decouperEnLots(demandes);
  if (!confirm(demandes.length + " demande(s) seront envoyées au service IA configuré, en " + lots.length + " appel(s). Continuer ?")) return;
  const existants = listeDefinie(LISTES_CONFIGURABLES.typo);
  const systeme = promptDouleursCourant() + "\n\nPOINTS DE DOULEUR EXISTANTS : " + (existants.length ? existants.map(v => "« " + v + " »").join(", ") : "(aucun)") + FORMAT_REPONSE_DOULEURS;
  const etat = { propositions: new Map(), noms: new Map(), retenues: new Set(), annule: false };
  analyseDouleurs = etat; analyseDouleursEnCours = true;
  const btn = document.getElementById("param-dl-lancer"), btnStop = document.getElementById("param-dl-annuler");
  btn.disabled = true; btnStop.style.display = "";
  const ids = new Set(demandes.map(d => d.id));
  let erreurs = 0;
  try {
    for (let i = 0; i < lots.length && !etat.annule; i++) {
      msgDouleurs("Analyse en cours : lot " + (i + 1) + " / " + lots.length + "…");
      try {
        const rep = await appelerLlm([{ role: "system", content: systeme }, { role: "user", content: lots[i].map(d => d.texte).join("\n\n") }]);
        extraireJsonTableau(rep).forEach(e => {
          const id = Number(e && e.id);
          if (!ids.has(id) || !Array.isArray(e.points)) return;
          const pts = [...new Set(e.points.map(p => String(p).trim()).filter(Boolean))];
          if (pts.length) etat.propositions.set(id, pts);
        });
      } catch (err) { erreurs++; console.error("Analyse points de douleurs, lot " + (i + 1) + " :", err); if (erreurs === 1) msgDouleurs("Lot " + (i + 1) + " en erreur : " + err.message, true); }
    }
  } finally { analyseDouleursEnCours = false; btn.disabled = false; btnStop.style.display = "none"; }
  etat.propositions.forEach(pts => pts.forEach(p => { if (!etat.noms.has(p)) { etat.noms.set(p, p); etat.retenues.add(p); } }));
  msgDouleurs((etat.annule ? "Analyse interrompue. " : "Analyse terminée. ") + etat.propositions.size + " demande(s) avec proposition" + (erreurs ? " (" + erreurs + " lot(s) en erreur)" : "") + ". Vérifiez puis appliquez.", erreurs > 0 && !etat.propositions.size);
  rendreRevueDouleurs();
}
function rendreRevueDouleurs() {
  const zone = document.getElementById("param-dl-revue");
  if (!zone) return;
  const a = analyseDouleurs;
  if (!a || !a.propositions.size) { zone.innerHTML = ""; return; }
  const existants = new Set(listeDefinie(LISTES_CONFIGURABLES.typo));
  const compte = new Map();
  a.propositions.forEach(pts => pts.forEach(p => compte.set(p, (compte.get(p) || 0) + 1)));
  const lignesValeurs = [...compte.entries()].sort((x, y) => y[1] - x[1]).map(([v, n]) => {
    const nom = a.noms.get(v);
    return "<tr><td><input type='checkbox' class='dl-val-ck' data-v=\"" + escapeHtml(v) + "\"" + (a.retenues.has(v) ? " checked" : "") + "></td>" +
      "<td><input type='text' class='dl-val-nom' data-v=\"" + escapeHtml(v) + "\" value=\"" + escapeHtml(nom) + "\" style='width:100%;'></td>" +
      "<td>" + (existants.has(nom) || existants.has(v) ? "existant" : "<b style='color:#0b6b2f;'>nouveau</b>") + "</td><td style='text-align:right;'>" + n + "</td></tr>";
  }).join("");
  const titres = new Map(lignesEmergence.map(l => [l.id, l.Titre]));
  const lignesDemandes = [...a.propositions.entries()].map(([id, pts]) =>
    "<tr><td>#" + id + "</td><td>" + escapeHtml(tronquerTexte(titres.get(id) || "", 70)) + "</td><td>" + pts.map(p => escapeHtml(a.noms.get(p) || p)).join(", ") + "</td></tr>").join("");
  zone.innerHTML =
    "<div style='font-weight:700;margin:10px 0 4px;'>Points de douleurs proposés</div>" +
    "<div style='font-size:0.85em;color:#777;'>Décochez ce que vous refusez, renommez si besoin (deux valeurs renommées pareil sont fusionnées). Les valeurs retenues sont ajoutées à la liste et affectées aux demandes (les points déjà présents sont conservés).</div>" +
    "<table class='dl-table'><thead><tr><th></th><th>Valeur</th><th>Statut</th><th>Demandes</th></tr></thead><tbody>" + lignesValeurs + "</tbody></table>" +
    "<div style='font-weight:700;margin:10px 0 4px;'>Affectations par demande</div>" +
    "<div class='param-liste-scroll' style='max-height:180px;'><table class='dl-table'><thead><tr><th>#</th><th>Titre</th><th>Proposé</th></tr></thead><tbody>" + lignesDemandes + "</tbody></table></div>" +
    "<div style='margin:8px 0;'><button type='button' id='param-dl-appliquer' class='btn-secondaire'>✅ Appliquer les valeurs retenues</button> " +
    "<button type='button' id='param-dl-ecarter' class='btn-secondaire'>Écarter l'analyse</button></div>";
}
async function appliquerAnalyseDouleurs() {
  const a = analyseDouleurs;
  if (!a || !estAdmin()) return;
  if (!colonneListePresente(LISTES_CONFIGURABLES.typo)) { msgDouleurs("La colonne « " + COLONNE_TYPOLOGIE + " » est absente de la table Emergence.", true); return; }
  const final = (v) => String(a.noms.get(v) || v).trim();
  const retenues = new Set([...a.retenues].map(final).filter(Boolean));
  const existants = listeDefinie(LISTES_CONFIGURABLES.typo);
  const aAjouter = [...retenues].filter(v => !existants.includes(v));
  const actions = [];
  a.propositions.forEach((pts, id) => {
    const ligne = lignesEmergence.find(l => l.id === id);
    if (!ligne) return;
    const courant = typologiesDeLigne(ligne);
    const nouveaux = [...new Set(pts.filter(p => a.retenues.has(p)).map(final).filter(Boolean))].filter(v => !courant.includes(v));
    if (!nouveaux.length) return;
    actions.push(actionEcritureListe(LISTES_CONFIGURABLES.typo, id, courant.concat(nouveaux)));
    // marque les valeurs ajoutées par l'IA comme « à valider »
    actions.push(["UpdateRecord", TABLE_PRINCIPALE, id, { [COLONNE_DOULEURS_IA]: ["L"].concat([...new Set(douleursIaDeLigne(ligne).concat(nouveaux))]) }]);
  });
  if (actions.length && !lignesEmergence.some(l => COLONNE_DOULEURS_IA in l))
    actions.unshift(["AddColumn", TABLE_PRINCIPALE, COLONNE_DOULEURS_IA, { type: "ChoiceList", label: "Points de douleurs proposés par l'IA (à valider)", isFormula: false }]);
  const nbDemandes = actions.filter(x => x[0] === "UpdateRecord" && x[3] && !(COLONNE_DOULEURS_IA in x[3])).length;
  if (!aAjouter.length && !actions.length) { msgDouleurs("Rien à appliquer.", true); return; }
  if (!confirm(aAjouter.length + " nouvelle(s) valeur(s) ajoutée(s) à la liste et " + nbDemandes + " demande(s) modifiée(s). Elles resteront marquées « proposé par l'IA » jusqu'à validation dans la fiche. Appliquer ?")) return;
  try {
    if (aAjouter.length) await ecrireParametreJson(PARAM_TYPOLOGIES, existants.concat(aAjouter), LISTES_CONFIGURABLES.typo.descParam);
    if (actions.length) await appliquerActions(actions);
    await rechargerEmergenceEtRafraichir(null);
    analyseDouleurs = null;
    msgDouleurs("Appliqué : " + aAjouter.length + " valeur(s) ajoutée(s), " + nbDemandes + " demande(s) mise(s) à jour (marquées « proposé par l'IA » dans la fiche).");
    rendreRevueDouleurs();
    initialiserGestionnairesListes();
  } catch (err) { msgDouleurs("Erreur : " + err.message, true); }
}
document.addEventListener("click", async (e) => {
  const t = e.target;
  if (!t || !t.id || !t.id.startsWith("param-dl-")) return;
  if (t.id === "param-dl-lancer") lancerAnalyseDouleurs();
  else if (t.id === "param-dl-tout-a-valider") marquerTousDouleursAValider();
  else if (t.id === "param-dl-annuler") { if (analyseDouleurs) analyseDouleurs.annule = true; }
  else if (t.id === "param-dl-appliquer") appliquerAnalyseDouleurs();
  else if (t.id === "param-dl-ecarter") { analyseDouleurs = null; msgDouleurs(""); rendreRevueDouleurs(); }
  else if (t.id === "param-dl-prompt-defaut") { document.getElementById("param-dl-prompt").value = PROMPT_DOULEURS_DEFAUT; await enregistrerPromptDouleurs("Prompt d'origine rétabli et enregistré."); }
});
// v0.285 : le prompt est enregistré automatiquement dès qu'il est modifié (perte de focus), plus de bouton Enregistrer.
async function enregistrerPromptDouleurs(message) {
  const v = document.getElementById("param-dl-prompt").value.trim();
  try { await ecrireParametreJson(PARAM_PROMPT_DOULEURS, v || PROMPT_DOULEURS_DEFAUT, "Prompt de l'analyse IA des points de douleurs"); msgDouleurs(message || "Prompt enregistré (partagé)."); }
  catch (err) { msgDouleurs("Erreur : " + err.message, true); }
}
document.addEventListener("change", (e) => { if (e.target && e.target.id === "param-dl-prompt") enregistrerPromptDouleurs(); });
document.addEventListener("change", (e) => {
  const t = e.target, a = analyseDouleurs;
  if (!a || !t || !t.classList) return;
  if (t.classList.contains("dl-val-ck")) { const v = t.getAttribute("data-v"); t.checked ? a.retenues.add(v) : a.retenues.delete(v); }
  else if (t.classList.contains("dl-val-nom")) { a.noms.set(t.getAttribute("data-v"), t.value.trim() || t.getAttribute("data-v")); rendreRevueDouleurs(); }
});


// ===================== Statuts gérables depuis les Paramètres (v0.195) =====================
// Liste des statuts stockée dans Emergence_Parametres (clé « statuts » : [{nom, fond, texte, actif, description}]).
// Les statuts « système » (utilisés par le code : parcours, clôture, doublons, transfert…) gardent leur nom mais
// peuvent être réordonnés, recolorés, décrits ou (dé)cochés « actif par défaut ». Les autres peuvent être créés, renommés, supprimés.
const PARAM_STATUTS = "statuts";
const STATUTS_SYSTEME_CLES = STATUTS_DEFAUT.map(s => s.cle);
function hexSur6(c, defaut) {
  c = String(c || "").trim();
  if (/^#[0-9a-fA-F]{6}$/.test(c)) return c.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(c)) return ("#" + c[1] + c[1] + c[2] + c[2] + c[3] + c[3]).toLowerCase();
  return defaut;
}
// Ancien statut « Clôturé » (avant v0.238) : tant que des demandes l'ont encore, il reste listé (comme statut ordinaire) pour pouvoir les réaffecter à la main.
function assurerStatutLegacyCloture() {
  [["Clôturé", "#e5e7eb", "#374151", "Ancien statut, remplacé par l'état « Clôturée » de la fiche"], ["Duplicate", "#fce7f3", "#9d174d", "Ancien statut, remplacé par le statut de clôture « Duplicate »"]].forEach(([nom, fond, texte, desc]) => {
    if (STATUTS.some(s => s.nom === nom) || !lignesEmergence.some(l => normaliserStatut(l.Statut) === nom)) return;
    const st = { cle: "", nom, fond, texte, actif: false, description: desc + " : réaffectez ces demandes puis supprimez ce statut (Paramètres → Listes)." };
    STATUTS.push(st); COULEURS_STATUT[nom] = { fond: st.fond, texte: st.texte }; DESCRIPTIONS_STATUT[nom] = st.description;
  });
}
function appliquerStatutsParametres() {
  const brut = lireParametreJson(PARAM_STATUTS, null);
  const cleDeNom = (nom) => { const d = STATUTS_DEFAUT.find(x => x.nom === ancienVersDefaut(nom)); return d ? d.cle : ""; };
  let liste = Array.isArray(brut) ? brut.filter(s => s && typeof s.nom === "string" && s.nom.trim()).map(s => {
    const nom = s.nom.trim(), cle = STATUTS_SYSTEME_CLES.includes(s.cle) ? s.cle : (cleDeNom(nom) || "");
    return { cle, nom: cle && !s.cle ? STATUTS_DEFAUT.find(x => x.cle === cle).nom : nom, fond: hexSur6(s.fond, "#f3f4f6"), texte: hexSur6(s.texte, "#374151"), actif: !!s.actif, description: String(s.description || "") };
  }) : [];
  const vus = new Set(); liste = liste.filter(s => !vus.has(s.nom) && vus.add(s.nom));
  const roles = new Set(); liste = liste.filter(s => !s.cle || (!roles.has(s.cle) && roles.add(s.cle)));
  STATUTS_DEFAUT.forEach(d => { if (!roles.has(d.cle) && !liste.some(s => s.cle === d.cle)) liste.push(Object.assign({}, d)); }); // un rôle système ne peut pas disparaître
  if (!Array.isArray(brut)) liste = STATUTS_DEFAUT.map(d => Object.assign({}, d));
  const avant = STATUTS_ACTIFS_PAR_DEFAUT.join("|");
  STATUTS.splice(0, STATUTS.length, ...liste);
  Object.keys(COULEURS_STATUT).forEach(k => delete COULEURS_STATUT[k]);
  Object.keys(DESCRIPTIONS_STATUT).forEach(k => delete DESCRIPTIONS_STATUT[k]);
  Object.keys(NOM_STATUT).forEach(k => delete NOM_STATUT[k]);
  Object.keys(ALIAS_STATUT).forEach(k => delete ALIAS_STATUT[k]);
  STATUTS.forEach(st => {
    COULEURS_STATUT[st.nom] = { fond: st.fond, texte: st.texte }; DESCRIPTIONS_STATUT[st.nom] = st.description;
    if (st.cle) { NOM_STATUT[st.cle] = st.nom; const d = STATUTS_DEFAUT.find(x => x.cle === st.cle); if (d && d.nom !== st.nom) ALIAS_STATUT[d.nom] = st.nom; }
  });
  STATUTS_ACTIFS_PAR_DEFAUT.splice(0, STATUTS_ACTIFS_PAR_DEFAUT.length, ...STATUTS.filter(st => st.actif).map(st => st.nom));
  if (STATUTS_ACTIFS_PAR_DEFAUT.join("|") !== avant) { // la définition des statuts actifs a changé : on repart des défauts
    filtreStatutSelection = new Set(STATUTS_ACTIFS_PAR_DEFAUT);
    filtreActionStatutSelection = new Set(STATUTS_ACTIFS_PAR_DEFAUT);
  }
  assurerStatutLegacyCloture();
}

// Colonne Statut de la table Emergence : si c'est une colonne « Choice » (liste fermée), ses choix et couleurs sont alignés sur la liste
// des statuts (les valeurs encore présentes dans les données sont conservées pour ne rien invalider). Renvoie un texte de compte rendu.
async function synchroniserChoixStatutGrist() {
  const tables = await grist.docApi.fetchTable("_grist_Tables");
  const iT = (tables.tableId || []).indexOf(TABLE_PRINCIPALE);
  if (iT < 0) throw new Error("table " + TABLE_PRINCIPALE + " introuvable");
  const cols = await grist.docApi.fetchTable("_grist_Tables_column");
  let idx = -1;
  (cols.id || []).forEach((id, i) => { if (cols.parentId[i] === tables.id[iT] && cols.colId[i] === "Statut") idx = i; });
  if (idx < 0) throw new Error("colonne Statut introuvable");
  if (cols.type[idx] !== "Choice") return "colonne Statut de type « " + cols.type[idx] + " » : rien à synchroniser";
  let opts = {}; try { opts = JSON.parse(cols.widgetOptions[idx] || "{}") || {}; } catch (e) { opts = {}; }
  const noms = STATUTS.map(s => s.nom);
  const encore = [...new Set(lignesEmergence.map(l => l.Statut).filter(v => typeof v === "string" && v && !noms.includes(v)))];
  const choices = noms.concat(encore);
  const choiceOptions = {};
  STATUTS.forEach(s => { choiceOptions[s.nom] = { fillColor: s.fond, textColor: s.texte }; });
  opts.choices = choices; opts.choiceOptions = choiceOptions;
  await grist.docApi.applyUserActions([["UpdateRecord", "_grist_Tables_column", cols.id[idx], { widgetOptions: JSON.stringify(opts) }]]);
  return "choix de la colonne Statut mis à jour dans Grist (" + choices.length + " valeurs)";
}

let migrationAnciensStatutsLancee = false;
async function migrerAnciensStatutsSiAdmin() {
  if (migrationAnciensStatutsLancee || !estAdmin() || !lignesEmergence.length) return;
  const actions = lignesEmergence.filter(l => typeof l.Statut === "string" && normaliserStatut(l.Statut) !== l.Statut && Object.prototype.hasOwnProperty.call({ "Contacter": 1, "Qualifier": 1, "Clôturer": 1 }, l.Statut))
    .map(l => ["UpdateRecord", TABLE_PRINCIPALE, l.id, { Statut: normaliserStatut(l.Statut) }]);
  migrationAnciensStatutsLancee = true;
  if (!actions.length) return;
  try {
    journalEtatSuspendu = true;
    try { await appliquerActions(actions); } finally { journalEtatSuspendu = false; }
    console.log("Statuts renommés dans les données (Contacté / Qualifié / Clôturé) :", actions.length, "demande(s)");
    try { console.log(await synchroniserChoixStatutGrist()); } catch (e) { console.warn("Choix de la colonne Statut non synchronisés :", e); }
    await rechargerEmergenceEtRafraichir(typeof ligneSelectionneeId !== "undefined" ? ligneSelectionneeId : null);
    try { afficherActivite(); } catch (e) { /* onglet absent */ }
  } catch (err) { console.error("Renommage des statuts impossible :", err); migrationAnciensStatutsLancee = false; }
}
let stEdition = [];
function msgStatuts(t, erreur) { const m = document.getElementById("param-st-msg"); if (m) { m.textContent = t || ""; m.style.color = erreur ? "#b00020" : ""; } }
function nbDemandesStatut(nom) { return lignesEmergence.filter(l => normaliserStatut(l.Statut) === nom).length; }
function initialiserEditeurStatuts() {
  stEdition = STATUTS.map(s => ({ cle: s.cle || "", orig: s.nom, nom: s.nom, fond: hexSur6(s.fond, "#f3f4f6"), texte: hexSur6(s.texte, "#374151"), actif: !!s.actif, description: s.description || "" }));
  rendreEditeurStatuts();
}
function rendreEditeurStatuts() {
  const zone = document.getElementById("param-st-liste");
  if (!zone) return;
  zone.innerHTML = "<table class='dl-table'><thead><tr><th></th><th>Nom</th><th title='Couleur de fond'>Fond</th><th title='Couleur du texte'>Texte</th><th title='Coché par défaut dans les filtres'>Actif</th><th>Description</th><th>Dem.</th><th></th></tr></thead><tbody>" +
    stEdition.map((s, i) => {
      const sys = !!s.cle, nb = s.orig ? nbDemandesStatut(s.orig) : 0;
      const peutSupprimer = !sys && nb === 0;
      return "<tr data-i='" + i + "'><td style='white-space:nowrap;'><button type='button' class='st-haut' title='Monter'>▲</button><button type='button' class='st-bas' title='Descendre'>▼</button></td>" +
        "<td><input type='text' class='st-nom' value=\"" + escapeHtml(s.nom) + "\"" + (sys ? " title='Statut système : renommable (les demandes suivent), mais non supprimable'" : "") + " style='width:150px;font-weight:700;color:" + escapeHtml(s.texte) + ";background:" + escapeHtml(s.fond) + ";'></td>" +
        "<td><input type='color' class='st-fond' value='" + s.fond + "'></td><td><input type='color' class='st-texte' value='" + s.texte + "'></td>" +
        "<td style='text-align:center;'><input type='checkbox' class='st-actif'" + (s.actif ? " checked" : "") + "></td>" +
        "<td><input type='text' class='st-desc' value=\"" + escapeHtml(s.description) + "\" style='width:100%;min-width:180px;'></td>" +
        "<td style='text-align:right;'>" + nb + "</td>" +
        "<td><button type='button' class='st-suppr' title=\"" + (sys ? "Statut système : non supprimable" : nb ? "Utilisé par " + nb + " demande(s) : réaffectez-les d'abord" : "Supprimer") + "\"" + (peutSupprimer ? "" : " disabled") + ">🗑</button></td></tr>";
    }).join("") + "</tbody></table>";
}
function lireChampsEditeurStatuts() {
  document.querySelectorAll("#param-st-liste tbody tr").forEach(tr => {
    const s = stEdition[Number(tr.getAttribute("data-i"))]; if (!s) return;
    const nom = tr.querySelector(".st-nom");
    if (nom) s.nom = nom.value;
    s.fond = tr.querySelector(".st-fond").value; s.texte = tr.querySelector(".st-texte").value;
    s.actif = tr.querySelector(".st-actif").checked; s.description = tr.querySelector(".st-desc").value;
  });
}
async function enregistrerStatuts() {
  if (!estAdmin()) return;
  lireChampsEditeurStatuts();
  const noms = stEdition.map(s => s.nom.trim());
  if (noms.some(n => !n)) { msgStatuts("Un statut n'a pas de nom.", true); return; }
  if (new Set(noms.map(n => n.toLowerCase())).size !== noms.length) { msgStatuts("Deux statuts portent le même nom.", true); return; }
  const renommes = stEdition.filter(s => s.orig && s.orig !== s.nom.trim());
  const nbRenommees = renommes.reduce((n, s) => n + nbDemandesStatut(s.orig), 0);
  if (renommes.length && !confirm(renommes.length + " statut(s) renommé(s) : " + nbRenommees + " demande(s) seront mises à jour. Continuer ?")) return;
  const liste = stEdition.map(s => ({ cle: s.cle || undefined, nom: s.nom.trim(), fond: s.fond, texte: s.texte, actif: s.actif, description: s.description.trim() }));
  try {
    await ecrireParametreJson(PARAM_STATUTS, liste, "Liste des statuts des demandes (nom, couleurs, actif par défaut, description) (JSON)");
    const actions = [];
    renommes.forEach(s => lignesEmergence.filter(l => normaliserStatut(l.Statut) === s.orig).forEach(l => actions.push(["UpdateRecord", TABLE_PRINCIPALE, l.id, { Statut: s.nom.trim() }])));
    if (actions.length) { journalEtatSuspendu = true; try { await appliquerActions(actions); } finally { journalEtatSuspendu = false; } }
    appliquerStatutsParametres();
    await rechargerEmergenceEtRafraichir(typeof ligneSelectionneeId !== "undefined" ? ligneSelectionneeId : null);
    try { afficherActivite(); } catch (e) { /* onglet absent */ }
    initialiserEditeurStatuts();
    let compteRendu = "";
    try { compteRendu = " ; " + await synchroniserChoixStatutGrist(); }
    catch (e) { compteRendu = " ; ⚠ choix de la colonne Statut non mis à jour dans Grist (" + e.message + ") : à ajuster à la main"; }
    msgStatuts("Statuts enregistrés" + (actions.length ? " (" + actions.length + " demande(s) mise(s) à jour)" : "") + compteRendu + ".");
  } catch (err) { msgStatuts("Erreur : " + err.message, true); }
}
document.addEventListener("click", (e) => {
  const b = e.target.closest && e.target.closest("#param-statuts-section button");
  if (!b) return;
  if (b.id === "param-st-ajouter") {
    lireChampsEditeurStatuts();
    stEdition.push({ orig: "", nom: "Nouveau statut", fond: "#f3f4f6", texte: "#374151", actif: true, description: "" }); rendreEditeurStatuts();
  } else if (b.id === "param-st-enregistrer") enregistrerStatuts();
  else if (b.id === "param-st-defaut") {
    if (!confirm("Rétablir les statuts d'origine (noms système, couleurs, descriptions) ? Les statuts ajoutés seront retirés de la liste s'ils ne sont plus utilisés.")) return;
    lireChampsEditeurStatuts();
    const extras = stEdition.filter(s => !s.cle);
    const origines = new Map(stEdition.filter(s => s.cle).map(s => [s.cle, s.orig]));
    stEdition = STATUTS_DEFAUT.map(d => ({ cle: d.cle, orig: origines.get(d.cle) || d.nom, nom: d.nom, fond: hexSur6(d.fond, "#f3f4f6"), texte: hexSur6(d.texte, "#374151"), actif: !!d.actif, description: d.description || "" }))
      .concat(extras.filter(s => nbDemandesStatut(s.orig || s.nom) > 0)); // un statut utilisé est conservé
    rendreEditeurStatuts(); msgStatuts("Valeurs d'origine rétablies (non enregistré).");
  } else {
    const tr = b.closest("tr"); if (!tr) return;
    lireChampsEditeurStatuts();
    const i = Number(tr.getAttribute("data-i"));
    if (b.classList.contains("st-haut") && i > 0) [stEdition[i - 1], stEdition[i]] = [stEdition[i], stEdition[i - 1]];
    else if (b.classList.contains("st-bas") && i < stEdition.length - 1) [stEdition[i + 1], stEdition[i]] = [stEdition[i], stEdition[i + 1]];
    else if (b.classList.contains("st-suppr") && !b.disabled) stEdition.splice(i, 1);
    rendreEditeurStatuts();
  }
});

// --- Paramètres : onglets (v0.118) ---
function afficherOngletParametres(nom) {
  if (nom === "sigles" && window.__chargerSigles) window.__chargerSigles();
  if (nom === "historique") hgCharger();
  if (nom === "etats") initialiserEditeurEtats();
  if (nom === "priorites") initialiserEditeurPriorites();
  if (nom === "messages" && window.__chargerBlacklist) window.__chargerBlacklist();
  document.querySelectorAll("#param-onglets .param-onglet-btn").forEach(b => b.classList.toggle("actif", b.getAttribute("data-onglet") === nom));
  document.querySelectorAll("#modale-parametres-fond .param-onglet-panneau").forEach(p => { p.style.display = p.getAttribute("data-onglet") === nom ? "" : "none"; });
}
document.getElementById("param-onglets").addEventListener("click", (e) => {
  const b = e.target.closest(".param-onglet-btn");
  if (b) afficherOngletParametres(b.getAttribute("data-onglet"));
});

// --- Paramètres : éditeur des phrases types de la description RIDA (Emergence_Parametres, clé phrases_rida) ---
let phrEdition = []; // textes en cours d'édition
function rendreEditeurPhrases() {
  const zone = document.getElementById("param-phr-liste");
  zone.innerHTML = "";
  phrEdition.forEach((r, i) => {
    const div = document.createElement("div");
    div.className = "typo-ligne";
    div.innerHTML = "<input type='text' value=\"" + escapeHtml(r.texte) + "\" placeholder='Ex. Réunion avec {demandeur} le {date}' style='flex:1;'>" +
      "<button type='button' class='typo-haut' title='Monter'" + (i === 0 ? " disabled" : "") + ">↑</button>" +
      "<button type='button' class='typo-bas' title='Descendre'" + (i === phrEdition.length - 1 ? " disabled" : "") + ">↓</button>" +
      "<button type='button' class='typo-suppr' title='Supprimer'>🗑</button>";
    div.querySelector("input").addEventListener("input", (e) => { r.texte = e.target.value; });
    div.querySelector(".typo-haut").addEventListener("click", () => { phrEdition.splice(i - 1, 0, phrEdition.splice(i, 1)[0]); rendreEditeurPhrases(); });
    div.querySelector(".typo-bas").addEventListener("click", () => { phrEdition.splice(i + 1, 0, phrEdition.splice(i, 1)[0]); rendreEditeurPhrases(); });
    div.querySelector(".typo-suppr").addEventListener("click", () => { phrEdition.splice(i, 1); rendreEditeurPhrases(); });
    zone.appendChild(div);
  });
}
function initialiserEditeurPhrases() {
  phrEdition = modelesTitreRida().map(t => ({ texte: t }));
  rendreEditeurPhrases();
  const msg = document.getElementById("param-phr-msg");
  const ok = parametresDisponibles;
  document.getElementById("param-phr-ajouter").disabled = !ok;
  document.getElementById("param-phr-enregistrer").disabled = !ok;
  msg.className = ok ? "modale-msg" : "modale-msg erreur";
  msg.textContent = ok ? "" : "Table « " + TABLE_PARAMETRES + " » absente : lancez l'outil de migration de structure (phrases d'origine affichées).";
  document.querySelector("#param-onglets [data-onglet='rida']").classList.toggle("alerte", !ok);
}
async function enregistrerListePhrases(auto) {
  const msg = document.getElementById("param-phr-msg");
  const liste = phrEdition.map(r => String(r.texte).trim()).filter(Boolean);
  if (new Set(liste.map(normaliserTexteRecherche)).size !== liste.length) { msg.className = "modale-msg erreur"; msg.textContent = "Doublon dans la liste."; return; }
  msg.className = "modale-msg"; msg.textContent = "Enregistrement…";
  try {
    await ecrireParametreJson(PARAM_PHRASES_RIDA, liste, "Phrases types proposées pour la description des lignes RIDA (JSON ; {demandeur}, {date})");
    if (!auto) initialiserEditeurPhrases();
    msg.textContent = "Phrases enregistrées (" + liste.length + ").";
  } catch (e) { msg.className = "modale-msg erreur"; msg.textContent = "Échec de l'enregistrement : " + e.message; }
}
document.getElementById("param-phr-ajouter").addEventListener("click", () => { phrEdition.push({ texte: "" }); rendreEditeurPhrases(); });
document.getElementById("param-phr-enregistrer").addEventListener("click", enregistrerListePhrases);
document.getElementById("param-phr-defaut").addEventListener("click", () => { phrEdition = MODELES_TITRE_RIDA_DEFAUT.map(t => ({ texte: t })); rendreEditeurPhrases(); document.getElementById("param-phr-msg").textContent = "Phrases d'origine rétablies : cliquez sur « Enregistrer les phrases » pour les appliquer."; });

// --- Paramètres : éditeur des flags de description RIDA (Emergence_Parametres, clé flags_rida) ---
let flgEdition = [];
function rendreEditeurFlags() {
  const zone = document.getElementById("param-flg-liste");
  zone.innerHTML = "";
  flgEdition.forEach((r, i) => {
    const div = document.createElement("div");
    div.className = "typo-ligne";
    div.innerHTML = "<input type='text' class='flg-emoji' value=\"" + escapeHtml(r.emoji) + "\" placeholder='😀' style='width:56px;text-align:center;font-size:1.2em;'>" +
      "<input type='text' class='flg-label' value=\"" + escapeHtml(r.label) + "\" placeholder='Libellé (infobulle)' style='flex:1;'>" +
      "<button type='button' class='typo-haut' title='Monter'" + (i === 0 ? " disabled" : "") + ">↑</button>" +
      "<button type='button' class='typo-bas' title='Descendre'" + (i === flgEdition.length - 1 ? " disabled" : "") + ">↓</button>" +
      "<button type='button' class='typo-suppr' title='Supprimer'>🗑</button>";
    div.querySelector(".flg-emoji").addEventListener("input", (e) => { r.emoji = e.target.value; });
    div.querySelector(".flg-label").addEventListener("input", (e) => { r.label = e.target.value; });
    div.querySelector(".typo-haut").addEventListener("click", () => { flgEdition.splice(i - 1, 0, flgEdition.splice(i, 1)[0]); rendreEditeurFlags(); });
    div.querySelector(".typo-bas").addEventListener("click", () => { flgEdition.splice(i + 1, 0, flgEdition.splice(i, 1)[0]); rendreEditeurFlags(); });
    div.querySelector(".typo-suppr").addEventListener("click", () => { flgEdition.splice(i, 1); rendreEditeurFlags(); });
    zone.appendChild(div);
  });
}
function initialiserEditeurFlags() {
  flgEdition = flagsRida();
  rendreEditeurFlags();
  const msg = document.getElementById("param-flg-msg"), ok = parametresDisponibles;
  document.getElementById("param-flg-ajouter").disabled = !ok;
  document.getElementById("param-flg-enregistrer").disabled = !ok;
  msg.className = ok ? "modale-msg" : "modale-msg erreur";
  msg.textContent = ok ? "" : "Table « " + TABLE_PARAMETRES + " » absente : lancez l'outil de migration de structure (flags d'origine affichés).";
}
async function enregistrerFlags() {
  const msg = document.getElementById("param-flg-msg");
  const liste = flgEdition.map(r => ({ emoji: String(r.emoji).trim(), label: String(r.label).trim() })).filter(r => r.emoji);
  if (new Set(liste.map(r => r.emoji)).size !== liste.length) { msg.className = "modale-msg erreur"; msg.textContent = "Émoticône en double."; return; }
  msg.className = "modale-msg"; msg.textContent = "Enregistrement…";
  try {
    await ecrireParametreJson(PARAM_FLAGS_RIDA, liste, "Flags (émoticônes) proposés pour la description des lignes RIDA (JSON : emoji, label)");
    initialiserEditeurFlags();
    msg.textContent = "Flags enregistrés (" + liste.length + ").";
  } catch (e) { msg.className = "modale-msg erreur"; msg.textContent = "Échec de l'enregistrement : " + e.message; }
}
document.getElementById("param-flg-ajouter").addEventListener("click", () => { flgEdition.push({ emoji: "", label: "" }); rendreEditeurFlags(); });
document.getElementById("param-flg-enregistrer").addEventListener("click", enregistrerFlags);
document.getElementById("param-flg-defaut").addEventListener("click", () => { flgEdition = FLAGS_RIDA_DEFAUT.map(f => ({ ...f })); rendreEditeurFlags(); document.getElementById("param-flg-msg").textContent = "Flags d'origine rétablis : cliquez sur « Enregistrer les flags » pour les appliquer."; });

// --- Paramètres : éditeur des questions types de l'onglet IA (Emergence_Parametres, clé questions_ia) ---
let qiaEdition = [];
function rendreEditeurQuestionsIa() {
  const zone = document.getElementById("param-qia-liste");
  zone.innerHTML = "";
  qiaEdition.forEach((r, i) => {
    const div = document.createElement("div");
    div.className = "typo-ligne";
    div.innerHTML = "<input type='text' value=\"" + escapeHtml(r.texte) + "\" placeholder='Ex. Quels sont les pain points principaux remontés ?' style='flex:1;'>" +
      "<button type='button' class='typo-haut' title='Monter'" + (i === 0 ? " disabled" : "") + ">↑</button>" +
      "<button type='button' class='typo-bas' title='Descendre'" + (i === qiaEdition.length - 1 ? " disabled" : "") + ">↓</button>" +
      "<button type='button' class='typo-suppr' title='Supprimer'>🗑</button>";
    div.querySelector("input").addEventListener("input", (e) => { r.texte = e.target.value; });
    div.querySelector(".typo-haut").addEventListener("click", () => { qiaEdition.splice(i - 1, 0, qiaEdition.splice(i, 1)[0]); rendreEditeurQuestionsIa(); });
    div.querySelector(".typo-bas").addEventListener("click", () => { qiaEdition.splice(i + 1, 0, qiaEdition.splice(i, 1)[0]); rendreEditeurQuestionsIa(); });
    div.querySelector(".typo-suppr").addEventListener("click", () => { qiaEdition.splice(i, 1); rendreEditeurQuestionsIa(); });
    zone.appendChild(div);
  });
}
function initialiserEditeurQuestionsIa() {
  qiaEdition = questionsTypesIa().map(t => ({ texte: t }));
  rendreEditeurQuestionsIa();
  const msg = document.getElementById("param-qia-msg");
  const ok = parametresDisponibles;
  document.getElementById("param-qia-ajouter").disabled = !ok;
  document.getElementById("param-qia-enregistrer").disabled = !ok;
  msg.className = ok ? "modale-msg" : "modale-msg erreur";
  msg.textContent = ok ? "" : "Table « " + TABLE_PARAMETRES + " » absente : lancez l'outil de migration de structure (questions d'origine affichées).";
}
async function enregistrerQuestionsIa(auto) {
  const msg = document.getElementById("param-qia-msg");
  const liste = qiaEdition.map(r => String(r.texte).trim()).filter(Boolean);
  if (new Set(liste.map(normaliserTexteRecherche)).size !== liste.length) { msg.className = "modale-msg erreur"; msg.textContent = "Doublon dans la liste."; return; }
  msg.className = "modale-msg"; msg.textContent = "Enregistrement…";
  try {
    await ecrireParametreJson(PARAM_QUESTIONS_IA, liste, "Questions types proposées dans l'onglet IA (JSON)");
    afficherQuestionsTypesIa();
    if (!auto) initialiserEditeurQuestionsIa();
    msg.textContent = "Questions enregistrées (" + liste.length + ").";
  } catch (e) { msg.className = "modale-msg erreur"; msg.textContent = "Échec de l'enregistrement : " + e.message; }
}
document.getElementById("param-qia-ajouter").addEventListener("click", () => { qiaEdition.push({ texte: "" }); rendreEditeurQuestionsIa(); });
document.getElementById("param-qia-enregistrer").addEventListener("click", enregistrerQuestionsIa);
document.getElementById("param-qia-defaut").addEventListener("click", () => { qiaEdition = QUESTIONS_TYPES_IA_DEFAUT.map(t => ({ texte: t })); rendreEditeurQuestionsIa(); document.getElementById("param-qia-msg").textContent = "Questions d'origine rétablies : cliquez sur « Enregistrer les questions » pour les appliquer."; });

// --- Paramètres : enregistrement automatique des listes (plus de bouton « Enregistrer ») ---
function creerAutoEnregistrement(fnEnregistrer, boutonId, delai) {
  let timer = null, enCours = false, rejouer = false;
  const lancer = async () => {
    if (enCours) { rejouer = true; return; }
    enCours = true;
    try { await fnEnregistrer(true); } finally { enCours = false; if (rejouer) { rejouer = false; lancer(); } }
  };
  return (immediat) => {
    clearTimeout(timer);
    if (document.getElementById(boutonId).disabled) return; // table / colonne absente : pas d'écriture
    timer = setTimeout(lancer, immediat ? 0 : delai);
  };
}
const autoPhrases = creerAutoEnregistrement(enregistrerListePhrases, "param-phr-enregistrer", 800);
const autoQuestionsIa = creerAutoEnregistrement(enregistrerQuestionsIa, "param-qia-enregistrer", 800);
(function brancherEnregistrementAutomatique() {
  const brancher = (zoneId, auto, surSaisie) => {
    const zone = document.getElementById(zoneId);
    zone.addEventListener("change", () => auto(true));   // fin de saisie (sortie du champ / Entrée)
    if (surSaisie) zone.addEventListener("input", () => auto(false)); // texte libre : enregistré après une pause
    zone.addEventListener("click", (e) => { if (e.target.closest && e.target.closest(".typo-haut, .typo-bas, .typo-suppr")) auto(true); });
  };
  brancher("param-phr-liste", autoPhrases, true);
  brancher("param-qia-liste", autoQuestionsIa, true);
  document.getElementById("param-phr-defaut").addEventListener("click", () => autoPhrases(true));
  document.getElementById("param-qia-defaut").addEventListener("click", () => autoQuestionsIa(true));
  // les boutons « Enregistrer / Appliquer » n'ont plus lieu d'être
  ["param-phr-enregistrer", "param-qia-enregistrer"].forEach(id => { document.getElementById(id).style.display = "none"; });
})();

// ===================== Ateliers : participants des lignes RIDA (v0.120) =====================
// Un atelier = ligne RIDA dont la description contient « tenue d'un atelier ». Les participants sont stockés dans
// Emergence_Rida.Participants (RefList vers Emergence_Acteurs, créée par l'outil de migration de structure v4).
const CHAINE_ATELIER = "tenue d'un atelier";
// ... ou dont la description commence par le flag « 🛠️ Atelier » (en plus du mécanisme par texte).
const FLAG_ATELIER = "🛠";
function estAtelierRida(r) {
  const d = String((r && r.Description) || "");
  return d.trimStart().startsWith(FLAG_ATELIER) || normaliserTexteRecherche(d).replace(/[’‘`]/g, "'").includes(CHAINE_ATELIER);
}
function colonneParticipantsPresente() { return ridaToutes.length === 0 ? true : "Participants" in ridaToutes[0]; }
function idsParticipantsRida(r) { return refListVersIds(r && r.Participants).map(Number).filter(Boolean); }
function nomsParticipantsRida(r) { return idsParticipantsRida(r).map(nomActeurParId).filter(Boolean); }
function boutonParticipantsRidaHtml(r) {
  if (estLigneJournalAuto(r)) return "";
  const noms = nomsParticipantsRida(r);
  return "<button type='button' class='btn-rida-participants' data-rida-id='" + r.id + "' title=\"" +
    escapeHtml(noms.length ? "Impliqués : " + noms.join(", ") + " — cliquer pour modifier" : "Aucune personne impliquée — cliquer pour en ajouter") + "\">👤 " + idsParticipantsRida(r).length + "</button>";
}

let modaleParticipants = null; // { ridaId, ligneId }
function rendreModaleParticipants() {
  const r = ridaToutes.find(x => x.id === modaleParticipants.ridaId);
  if (!r) return;
  const ids = idsParticipantsRida(r);
  document.getElementById("participants-titre").textContent = "Impliqués — " + (r.Description || "ligne RIDA");
  document.getElementById("participants-liste").innerHTML = ids.length
    ? ids.map(id => "<span class='chip'><span class='chip-texte'>" + escapeHtml(nomActeurParId(id) || ("#" + id)) + "</span>" +
        "<button class='chip-retirer' type='button' data-acteur-id='" + id + "' title='Retirer'>×</button></span>").join("")
    : "<span style='color:#888;'>Aucune personne impliquée (0)</span>";
  document.getElementById("participants-nb").textContent = ids.length + " personne" + (ids.length > 1 ? "s" : "");
  document.getElementById("participants-datalist").innerHTML = acteursTriesParNom.filter(a => !ids.includes(a.id))
    .map(a => "<option value=\"" + escapeHtml(a.label) + "\"></option>").join("");
}
async function enregistrerParticipantsRida(liste) {
  const msg = document.getElementById("participants-msg");
  if (!colonneParticipantsPresente()) { msg.className = "modale-msg erreur"; msg.textContent = "La colonne « Participants » n'existe pas dans Emergence_Rida : lancez l'outil de migration de structure."; return; }
  msg.className = "modale-msg"; msg.textContent = "";
  try {
    await appliquerActions([["UpdateRecord", TABLE_RIDA, modaleParticipants.ridaId, { Participants: liste.length ? ["L"].concat(liste) : null }]]);
    const rida = await grist.docApi.fetchTable(TABLE_RIDA);
    ridaToutes = tableVersLignes(rida);
    rendreModaleParticipants();
    const lc = lignesEmergence.find(l => l.id === modaleParticipants.ligneId);
    if (lc) afficherFiche(lc);
  } catch (e) { msg.className = "modale-msg erreur"; msg.textContent = "Erreur : " + e.message; }
}
function ajouterParticipantDepuisSaisie() {
  const inp = document.getElementById("participants-saisie");
  const texte = normaliserTexteRecherche(inp.value.trim());
  if (!texte) return;
  const msg = document.getElementById("participants-msg");
  const cand = acteursTriesParNom.find(a => normaliserTexteRecherche(a.label) === texte) ||
    acteursTriesParNom.find(a => normaliserTexteRecherche(nomActeurParId(a.id)) === texte);
  if (!cand) { msg.className = "modale-msg erreur"; msg.textContent = "Aucun acteur ne correspond à « " + inp.value.trim() + " »."; return; }
  const r = ridaToutes.find(x => x.id === modaleParticipants.ridaId);
  const ids = idsParticipantsRida(r);
  if (ids.includes(cand.id)) { msg.className = "modale-msg erreur"; msg.textContent = "Déjà dans la liste."; return; }
  inp.value = "";
  enregistrerParticipantsRida(ids.concat(cand.id));
}
function ouvrirModaleParticipants(ridaId, ligneId) {
  modaleParticipants = { ridaId, ligneId };
  document.getElementById("participants-msg").textContent = "";
  document.getElementById("participants-saisie").value = "";
  rendreModaleParticipants();
  document.getElementById("modale-participants-fond").style.display = "flex";
  document.getElementById("participants-saisie").focus();
}
document.getElementById("participants-fermer").addEventListener("click", () => { document.getElementById("modale-participants-fond").style.display = "none"; modaleParticipants = null; });
document.getElementById("participants-ajouter").addEventListener("click", ajouterParticipantDepuisSaisie);
document.getElementById("participants-saisie").addEventListener("keydown", (e) => { if (e.key === "Enter") ajouterParticipantDepuisSaisie(); });
document.getElementById("participants-saisie").addEventListener("change", ajouterParticipantDepuisSaisie);
document.getElementById("participants-liste").addEventListener("click", (e) => {
  const b = e.target.closest(".chip-retirer");
  if (!b || !modaleParticipants) return;
  const id = Number(b.getAttribute("data-acteur-id"));
  enregistrerParticipantsRida(idsParticipantsRida(ridaToutes.find(x => x.id === modaleParticipants.ridaId)).filter(x => x !== id));
});

// ===================== KPI de délais, histogrammes et frise (v0.120) =====================
// Jours ouvrés : lundi–vendredi hors jours fériés français. Durée entre A et B = nombre de jours ouvrés dans ]A ; B].
function joursFeriesFrance(annee) {
  const cle = (d) => d.toISOString().slice(0, 10);
  const S = new Set(["01-01", "05-01", "05-08", "07-14", "08-15", "11-01", "11-11", "12-25"].map(x => annee + "-" + x));
  // Pâques (algorithme de Meeus/Jones/Butcher)
  const a = annee % 19, b = Math.floor(annee / 100), c = annee % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), hh = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - hh - k) % 7, m = Math.floor((a + 11 * hh + 22 * l) / 451);
  const mois = Math.floor((hh + l - 7 * m + 114) / 31), jour = ((hh + l - 7 * m + 114) % 31) + 1;
  const paques = new Date(Date.UTC(annee, mois - 1, jour));
  [1, 39, 50].forEach(n => S.add(cle(new Date(paques.getTime() + n * 86400000)))); // lundi de Pâques, Ascension, lundi de Pentecôte
  return S;
}
const cacheFeries = {};
function estJourOuvre(jourUtcMs) {
  const d = new Date(jourUtcMs), dow = d.getUTCDay();
  if (dow === 0 || dow === 6) return false;
  const an = d.getUTCFullYear();
  if (!cacheFeries[an]) cacheFeries[an] = joursFeriesFrance(an);
  return !cacheFeries[an].has(d.toISOString().slice(0, 10));
}
// A, B : epoch en secondes. Retourne null si une date manque ou si B est antérieure à A.
function joursOuvresEntre(a, b) {
  if (!a || !b) return null;
  const jA = Math.floor(Number(a) / 86400), jB = Math.floor(Number(b) / 86400);
  if (!(jB >= jA) || jB - jA > 20000) return null;
  let n = 0;
  for (let jour = jA + 1; jour <= jB; jour++) if (estJourOuvre(jour * 86400000)) n++;
  return n;
}
// --- Activité RIDA par demande (mini-graphique de la vue liste) ---
// Trois périodes glissantes sans chevauchement : 7 derniers jours, 8 à 30 jours, avant.
// Lignes comptées : toutes sauf journal automatique, datées par « Fait le » sinon « Pour le ».
const PLAFOND_BARRE_ACTIVITE = 10;
function activiteRidaParDemande() {
  const auj = aujourdHuiEpoch(), j7 = auj - 6 * 86400, j30 = auj - 29 * 86400;
  const m = new Map();
  ridaToutes.forEach(r => {
    if (estLigneJournalAuto(r)) return;
    const id = idDepuisRef(r.ID2); if (!id) return;
    const t = Number(r.Fait_le || r.Pour_le) || 0;
    const a = m.get(id) || { sem: 0, mois: 0, avant: 0 };
    if (t >= j7) a.sem++; else if (t >= j30) a.mois++; else a.avant++;
    m.set(id, a);
  });
  return m;
}
function activiteRidaHtml(a) {
  a = a || { sem: 0, mois: 0, avant: 0 };
  const barre = (n, lib, cls) => "<div class='act-col' title='" + n + " RIDA — " + lib + "'><div class='act-nb'>" + (n || "") + "</div><div class='act-barre " + cls + "' style='height:" + (n ? Math.max(2, Math.round(Math.min(n, PLAFOND_BARRE_ACTIVITE) / PLAFOND_BARRE_ACTIVITE * 14)) : 1) + "px;'></div></div>";
  return "<div class='act-graph' title='Activité RIDA : avant (gauche) · 8 à 30 jours · 7 derniers jours (droite)'>" +
    barre(a.avant, "il y a plus de 30 jours", "act-ancien") + barre(a.mois, "entre 8 et 30 jours", "act-mois") + barre(a.sem, "7 derniers jours", "act-semaine") + "</div>";
}
function datePremierAtelier(demandeId) {
  const a = lignesAteliersDeDemande(demandeId);
  return a.length ? a[0].date : 0;
}
function lignesAteliersDeDemande(demandeId) {
  return ridaToutes.filter(r => idDepuisRef(r.ID2) === demandeId && !estLigneJournalAuto(r) && estAtelierRida(r))
    .map(r => ({ r, date: Number(r.Fait_le || r.Pour_le) || 0 })).filter(x => x.date)
    .sort((x, y) => x.date - y.date);
}
function kpisDemande(l) {
  const entree = Number(l.Date_de_soumission) || 0;
  const ateliers = lignesAteliersDeDemande(l.id);
  const premier = ateliers.length ? ateliers[0].date : 0;
  const inverse = (a, b) => !!(a && b && Math.floor(b / 86400) < Math.floor(a / 86400));
  return {
    gonogo: joursOuvresEntre(entree, Number(l.Date_Go_NoGo_SDID) || 0),
    mvp: joursOuvresEntre(entree, Number(l.Date_MVP_realisee) || 0),
    atelier: joursOuvresEntre(entree, premier),
    incoherent: { gonogo: inverse(entree, Number(l.Date_Go_NoGo_SDID)), mvp: inverse(entree, Number(l.Date_MVP_realisee)), atelier: inverse(entree, premier) },
    premierAtelier: premier
  };
}
const DEFINITIONS_KPI = [
  { cle: "gonogo", libelle: "Date d'entrée → GO/NOGO", couleur: "#3b5bdb" },
  { cle: "mvp", libelle: "Date d'entrée → MVP réalisé", couleur: "#2b9348" },
  { cle: "atelier", libelle: "Date d'entrée → 1er atelier", couleur: "#e07b1f" }
];
function genererKpiFicheHtml(ligne) {
  const k = kpisDemande(ligne);
  const tuile = (d) => {
    const v = k[d.cle];
    const txt = v != null ? v + " j" : (k.incoherent[d.cle] ? "dates incohérentes" : "—");
    return "<div class='kpi-tuile' title='Jours ouvrés (lundi–vendredi hors jours fériés français)'><div class='kpi-valeur' style='color:" + d.couleur + "'>" + txt + "</div>" +
      "<div class='kpi-libelle'>" + d.libelle + "</div></div>";
  };
  return "<div class='kpi-bloc'><div class='champ-label'>Délais (en jours ouvrés)</div><div class='kpi-tuiles'>" + DEFINITIONS_KPI.map(tuile).join("") + "</div></div>";
}

// --- Histogrammes (onglet Activité) : distribution des délais, période sur la Date d'entrée, filtre par tag ---
const TRANCHES_DELAIS = [
  { lib: "0–5 j", min: 0, max: 5 }, { lib: "6–10 j", min: 6, max: 10 }, { lib: "11–20 j", min: 11, max: 20 },
  { lib: "21–40 j", min: 21, max: 40 }, { lib: "41–60 j", min: 41, max: 60 }, { lib: "> 60 j", min: 61, max: Infinity }
];
function medianeDelais(t) { const s = t.slice().sort((a, b) => a - b), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; }
function delaisActivitePeriode() {
  const debutEl = document.getElementById("delais-debut"), moisEl = document.getElementById("delais-duree"), tagEl = document.getElementById("delais-tag");
  const debut = inputVersDateEpoch(debutEl.value), mois = Math.max(1, parseInt(moisEl.value, 10) || 12);
  let fin = null;
  if (debut) { const d = new Date(debut * 1000); fin = Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + mois, d.getUTCDate()) / 1000); }
  const tag = tagEl.value;
  return lignesEmergence.filter(l => {
    const e = Number(l.Date_de_soumission) || 0;
    if (!e) return false;
    if (debut && e < debut) return false;
    if (fin && e >= fin) return false;
    return !tag || tagsDeLigne(l).includes(tag);
  });
}
let delaisInitialise = false;
function afficherDelaisActivite() {
  const zone = document.getElementById("delais-histogrammes");
  if (!zone) return;
  if (!delaisInitialise) {
    delaisInitialise = true;
    const d = new Date(); const debut = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 11, 1));
    document.getElementById("delais-debut").value = debut.toISOString().slice(0, 10);
    ["delais-debut", "delais-duree", "delais-tag"].forEach(id => document.getElementById(id).addEventListener("change", afficherDelaisActivite));
  }
  const tagEl = document.getElementById("delais-tag"), tagActuel = tagEl.value;
  const tags = [...new Set(listeTagsDefinis().concat(...lignesEmergence.map(tagsDeLigne)))];
  tagEl.innerHTML = "<option value=''>Tous les tags</option>" + tags.map(t => "<option value=\"" + escapeHtml(t) + "\"" + (t === tagActuel ? " selected" : "") + ">" + escapeHtml(t) + "</option>").join("");
  const lignes = delaisActivitePeriode();
  const kpis = lignes.map(kpisDemande);
  document.getElementById("delais-resume").textContent = lignes.length + " demande" + (lignes.length > 1 ? "s" : "") + " entrée" + (lignes.length > 1 ? "s" : "") + " sur la période";
  zone.innerHTML = DEFINITIONS_KPI.map(def => {
    const valeurs = kpis.map(k => k[def.cle]).filter(v => v != null);
    const comptes = TRANCHES_DELAIS.map(t => valeurs.filter(v => v >= t.min && v <= t.max).length);
    const max = Math.max(1, ...comptes);
    const barres = TRANCHES_DELAIS.map((t, i) =>
      "<div class='histo-col' title='" + comptes[i] + " demande(s) : " + t.lib + "'><div class='histo-nb'>" + (comptes[i] || "") + "</div>" +
      "<div class='histo-barre' style='height:" + Math.round(comptes[i] / max * 100) + "%;background:" + def.couleur + ";'></div><div class='histo-lib'>" + t.lib + "</div></div>").join("");
    const moy = valeurs.length ? (valeurs.reduce((s, v) => s + v, 0) / valeurs.length) : null, med = medianeDelais(valeurs);
    return "<div class='histo-carte'><div class='histo-titre'>" + def.libelle + "</div><div class='histo-barres'>" + barres + "</div>" +
      "<div class='histo-stats'>" + (valeurs.length ? valeurs.length + " mesure(s) · médiane " + med + " j · moyenne " + (Math.round(moy * 10) / 10) + " j" : "Aucune mesure sur la période") + "</div></div>";
  }).join("");
}

// --- Frise chronologique en haut de la section RIDA de la fiche ---
function genererFriseRidaHtml(ligne, ridaLies) {
  const entree = Number(ligne.Date_de_soumission) || 0;
  const aujourdhui = aujourdHuiEpoch();
  const ateliers = lignesAteliersDeDemande(ligne.id);
  const datesRida = ridaLies.filter(x => !estLigneJournalAuto(x)).map(x => Number(x.Fait_le || x.Pour_le)).filter(Boolean);
  const debut = entree || (datesRida.length ? Math.min(...datesRida) : 0);
  if (!debut) return "";
  const cloture = Number(ligne.Date_de_cloture) || 0;
  const jalons = [{ t: debut, lib: "Entrée", cls: "debut" }];
  if (Number(ligne.Date_Proposition)) jalons.push({ t: Number(ligne.Date_Proposition), lib: "Proposition", cls: "gonogo" });
  if (Number(ligne.Date_Go_NoGo_SDID)) jalons.push({ t: Number(ligne.Date_Go_NoGo_SDID), lib: "GO/NOGO", cls: "gonogo" });
  if (Number(ligne.Date_MVP_previsionnelle)) jalons.push({ t: Number(ligne.Date_MVP_previsionnelle), lib: "MVP prévu", cls: "mvp-prev" });
  if (Number(ligne.Date_MVP_realisee)) jalons.push({ t: Number(ligne.Date_MVP_realisee), lib: "MVP réalisé", cls: "mvp-reel" });
  ateliers.forEach((a, i) => {
    const noms = nomsParticipantsRida(a.r);
    jalons.push({ t: a.date, lib: i === 0 ? "1er atelier" : "Atelier " + (i + 1), cls: "atelier",
      info: noms.length ? " — " + noms.length + " participant(s) : " + noms.join(", ") : " — aucun participant" });
  });
  jalons.push(cloture ? { t: cloture, lib: "Clôture", cls: "fin" } : { t: aujourdhui, lib: "Aujourd'hui", cls: "aujourdhui" });
  const fin = Math.max(...jalons.map(x => x.t), debut + 86400);
  const span = Math.max(fin - debut, 86400);
  const pct = (t) => Math.min(100, Math.max(0, (t - debut) / span * 100));
  jalons.sort((x, y) => x.t - y.t);
  const marques = jalons.map((x, i) =>
    "<div class='frise-jalon frise-" + x.cls + " " + (i % 2 ? "frise-bas" : "frise-haut") + "' style='left:" + pct(x.t) + "%;' title=\"" + escapeHtml(x.lib + " — " + formaterDate(x.t) + (x.info || "")) + "\">" +
    "<div class='frise-label'>" + escapeHtml(x.lib) + "<br><span>" + formaterDate(x.t) + "</span></div><div class='frise-point'></div></div>").join("");
  const progression = cloture ? 100 : pct(Math.min(aujourdhui, fin));
  // Points « jours d'action » : un petit point par jour comportant au moins une ligne RIDA
  const parJour = new Map();
  ridaLies.filter(x => !estLigneJournalAuto(x)).forEach(x => {
    const t = Number(x.Fait_le || x.Pour_le); if (!t) return;
    const j = Math.floor(t / 86400) * 86400;
    if (!parJour.has(j)) parJour.set(j, []);
    parJour.get(j).push(x);
  });
  const joursJalons = new Set(jalons.map(x => Math.floor(x.t / 86400) * 86400));
  const pointsAction = [...parJour.entries()].filter(([j]) => j >= debut - 86399 && j <= fin).sort((a, b) => a[0] - b[0]);
  const petitsPoints = pointsAction.filter(([j]) => !joursJalons.has(j)).map(([j, lignes]) => {
    const resume = lignes.map(x => (x.RIDA ? x.RIDA + " : " : "") + String(x.Description || "").replace(/\s+/g, " ").slice(0, 80)).join("\n");
    return "<div class='frise-jour' style='left:" + pct(j) + "%;' title=\"" + escapeHtml(formaterDate(j) + " — " + lignes.length + " action(s)\n" + resume) + "\"></div>";
  }).join("");
  // Délais (jours ouvrés) entre points consécutifs : jalons + jours d'action
  const tousTemps = [...new Set([...joursJalons, ...pointsAction.map(([j]) => j)])].sort((a, b) => a - b);
  let delais = "";
  for (let i = 1; i < tousTemps.length; i++) {
    const a = tousTemps[i - 1], b = tousTemps[i];
    const largeur = pct(b) - pct(a);
    const n = joursOuvresEntre(a, b);
    if (n == null || largeur < 4) continue;
    delais += "<div class='frise-delai' style='left:" + (pct(a) + largeur / 2) + "%;' title=\"" + n + " jour(s) ouvré(s) entre le " + formaterDate(a) + " et le " + formaterDate(b) + "\">" + n + " j</div>";
  }
  return "<div class='frise' title=\"Chronologie de la demande, de la date d'entrée " + (cloture ? "à la clôture" : "à aujourd'hui") + "\">" +
    "<div class='frise-piste'><div class='frise-progres' style='width:" + progression + "%;'></div>" + delais + petitsPoints + marques + "</div></div>";
}


// ===================== Onglet Messages (v0.166) : table Emergence_BalInno =====================
// Colonnes : Recu (DateTime), Expediteur, Destinataires, Sujet, Message, UID. La liste n'affiche pas le contenu ;
// un clic sur une ligne ouvre le message mis en forme. La date de réception est affichée sans l'heure.
const TABLE_MESSAGES = "Emergence_BalInno";
let messagesBrut = [];        // [{ id, recu (epoch s), expediteur, destinataires, sujet, message, uid }]
let messagesCharges = false;
let colonneDemandesMessagesPresente = true;
let colonnesTraitementMessagesPresentes = false;
let messagesErreur = "";
// Colonnes du tableau Messages : ordre et largeurs modifiables (en-têtes déplaçables / poignées), mémorisés dans le navigateur
const COLONNES_MESSAGES_DEFAUT = ["Recu", "Sens", "Expediteur", "Destinataires", "Sujet", "Demandes"];
const LARGEURS_MESSAGES_DEFAUT = { Recu: 110, Sens: 80, Expediteur: 220, Destinataires: 220, Sujet: 320, Demandes: 240 };
let ordreMessages = COLONNES_MESSAGES_DEFAUT.slice();
let largeursMessages = Object.assign({}, LARGEURS_MESSAGES_DEFAUT);
(function chargerDispositionMessages() {
  try {
    const o = JSON.parse(window.localStorage.getItem("emergence_ordre_messages") || "null");
    if (Array.isArray(o)) { const v = o.filter((c, i) => COLONNES_MESSAGES_DEFAUT.includes(c) && o.indexOf(c) === i); COLONNES_MESSAGES_DEFAUT.forEach(c => { if (!v.includes(c)) v.push(c); }); ordreMessages = v; }
    const l = JSON.parse(window.localStorage.getItem("emergence_largeurs_messages") || "null");
    if (l && typeof l === "object") Object.keys(l).forEach(k => { if (k in LARGEURS_MESSAGES_DEFAUT && Number(l[k]) >= 40) largeursMessages[k] = Number(l[k]); });
  } catch (e) { /* disposition par défaut */ }
})();
function sauvegarderDispositionMessages() {
  try { window.localStorage.setItem("emergence_ordre_messages", JSON.stringify(ordreMessages)); window.localStorage.setItem("emergence_largeurs_messages", JSON.stringify(largeursMessages)); } catch (e) { /* non mémorisé */ }
}
let colonnesVisiblesMessages = new Set(COLONNES_MESSAGES_DEFAUT);
(function chargerColonnesMasqueesMessages() {
  try {
    const m = JSON.parse(window.localStorage.getItem("emergence_colonnes_masquees_messages") || "[]");
    if (Array.isArray(m)) m.forEach(c => { if (COLONNES_MESSAGES_DEFAUT.includes(c) && colonnesVisiblesMessages.size > 1) colonnesVisiblesMessages.delete(c); });
  } catch (e) { /* toutes visibles */ }
})();
function sauvegarderColonnesMasqueesMessages() {
  try { window.localStorage.setItem("emergence_colonnes_masquees_messages", JSON.stringify(COLONNES_MESSAGES_DEFAUT.filter(c => !colonnesVisiblesMessages.has(c)))); } catch (e) { /* non mémorisé */ }
}
const LIBELLES_COLONNES_MESSAGES = { Recu: "Date", Sens: "Sens (reçu / envoyé)", Expediteur: "Expéditeur", Destinataires: "Destinataires", Sujet: "Sujet", Demandes: "Demandes liées" };
function colonnesMessagesVisiblesOrdonnees() { return ordreMessages.filter(c => colonnesVisiblesMessages.has(c)); }
function derniereColonneMessagesVisible() { const v = colonnesMessagesVisiblesOrdonnees(); return v.length ? v[v.length - 1] : null; }
// Comme dans la liste des demandes : la dernière colonne visible est « élastique » (prend la place restante, non redimensionnable),
// les autres ont une largeur fixe ; les colonnes masquées disparaissent de l'en-tête et des lignes.
function appliquerDispositionMessages() {
  const table = document.getElementById("table-messages");
  if (!table) return;
  const tr = table.querySelector("thead tr");
  // Réordonner les en-têtes seulement si l'ordre a changé : replacer un <th> dans le DOM pendant un redimensionnement
  // détacherait la poignée (le navigateur perd la capture du pointeur et la colonne « décroche »).
  const actuel = [...tr.querySelectorAll("th[data-col-msg]")].map(t => t.getAttribute("data-col-msg"));
  if (actuel.join() !== ordreMessages.join()) {
    ordreMessages.forEach(c => { const th = tr.querySelector("th[data-col-msg='" + c + "']"); if (th) tr.appendChild(th); });
    const fixe = tr.querySelector("th[data-fixe='corbeille']"); if (fixe) tr.insertBefore(fixe, tr.firstChild);
  }
  const elastique = derniereColonneMessagesVisible();
  tr.querySelectorAll("th[data-col-msg]").forEach(th => {
    const c = th.getAttribute("data-col-msg");
    th.style.display = colonnesVisiblesMessages.has(c) ? "" : "none";
    if (c === elastique) { th.style.width = ""; th.style.minWidth = "120px"; th.style.maxWidth = ""; }
    else { const w = largeursMessages[c]; th.style.width = w + "px"; th.style.minWidth = w + "px"; th.style.maxWidth = w + "px"; }
  });
  table.style.width = "100%";
  table.style.minWidth = "";
}
function construirePopupColonnesMessages() {
  const popup = document.getElementById("popup-config-colonnes-messages");
  if (!popup) return;
  popup.innerHTML = COLONNES_MESSAGES_DEFAUT.map(c =>
    "<label><input type='checkbox' class='case-config-colonne-messages' value='" + c + "'" + (colonnesVisiblesMessages.has(c) ? " checked" : "") + ">" + escapeHtml(LIBELLES_COLONNES_MESSAGES[c]) + "</label>").join("") +
    "<div class='bloc-export-excel'><button type='button' id='msg-reinit-colonnes' title=\"Remet les colonnes dans leur ordre, leurs largeurs et leur affichage d'origine (déplacer = glisser un en-tête ; redimensionner = bord droit de l'en-tête)\">↺ Réinitialiser les colonnes</button></div>";
  popup.querySelectorAll(".case-config-colonne-messages").forEach(cb => cb.addEventListener("change", () => {
    if (cb.checked) colonnesVisiblesMessages.add(cb.value);
    else if (colonnesVisiblesMessages.size > 1) colonnesVisiblesMessages.delete(cb.value);
    else cb.checked = true; // au moins une colonne reste affichée
    sauvegarderColonnesMasqueesMessages(); afficherMessages();
  }));
  popup.querySelector("#msg-reinit-colonnes").addEventListener("click", (e) => {
    e.stopPropagation();
    ordreMessages = COLONNES_MESSAGES_DEFAUT.slice(); largeursMessages = Object.assign({}, LARGEURS_MESSAGES_DEFAUT); colonnesVisiblesMessages = new Set(COLONNES_MESSAGES_DEFAUT);
    sauvegarderDispositionMessages(); sauvegarderColonnesMasqueesMessages(); afficherMessages(); construirePopupColonnesMessages();
  });
}
let filtresMessages = {};      // filtres par colonne (🔎 dans les en-têtes) : { Expediteur: "…", … }
let triMessages = { col: "Recu", sens: "desc" };
let messagesAffiches = [];    // liste filtrée + triée courante (pour ← →)
let indexMessageOuvert = -1;

// Liste noire d'expéditeurs (v0.243) : Emergence_Parametres, clé « messages_blacklist » (liste de motifs). Motif « x@y.fr » = adresse exacte,
// « @y.fr » = tout le domaine, autre texte = contenu dans l'expéditeur (nom ou adresse). Ces messages sont écartés de l'onglet Messages,
// des suggestions et du mapping automatique (ils restent dans la table Grist).
const PARAM_BLACKLIST = "messages_blacklist";
function blacklistMessages() { const l = lireParametreJson(PARAM_BLACKLIST, []); return Array.isArray(l) ? l.map(x => String(x || "").trim().toLowerCase()).filter(Boolean) : []; }
function expediteurExclu(expediteur, motifs) {
  const liste = motifs || blacklistMessages(); if (!liste.length) return false;
  const texte = String(expediteur || "").toLowerCase(), mails = emailsDeTexte(texte);
  return liste.some(p => p.startsWith("@") ? mails.some(a => a.endsWith(p)) : p.includes("@") ? mails.includes(p) : texte.includes(p));
}
let messagesExclusNb = 0;
async function chargerMessages() {
  messagesErreur = "";
  try {
    const t = await grist.docApi.fetchTable(TABLE_MESSAGES);
    const ids = t.id || [];
    // colonne « $BAL » (entrant / sortant) : son identifiant Grist est « BAL » (ou proche) ; vide = entrant
    const colBal = Object.keys(t).find(k => /^_*bal\d*$/i.test(k)) || "";
    messagesBrut = ids.map((id, i) => ({
      id, recu: Number(t.Recu && t.Recu[i]) || 0,
      expediteur: String((t.Expediteur && t.Expediteur[i]) || ""), destinataires: String((t.Destinataires && t.Destinataires[i]) || ""),
      sujet: String((t.Sujet && t.Sujet[i]) || ""), message: String((t.Message && t.Message[i]) || ""), uid: t.UID ? t.UID[i] : null,
      demandes: refListVersIds(t.Demandes ? t.Demandes[i] : null).map(Number).filter(Boolean),
      traite: !!(t.Traite && t.Traite[i]), traitePar: String((t.Traite_par && t.Traite_par[i]) || ""), traiteLe: Number(t.Traite_le && t.Traite_le[i]) || 0,
      historique: String((t.Historique_traitement && t.Historique_traitement[i]) || ""),
      sens: /sort|envoy|sent|out/i.test(String(colBal ? t[colBal][i] : "")) ? "sortant" : "entrant"
    }));
    { const motifs = blacklistMessages(), avant = messagesBrut.length; if (motifs.length) messagesBrut = messagesBrut.filter(m => !expediteurExclu(m.expediteur, motifs)); messagesExclusNb = avant - messagesBrut.length; }
    colonneDemandesMessagesPresente = "Demandes" in t;
    colonnesTraitementMessagesPresentes = "Traite" in t && "Traite_par" in t && "Traite_le" in t && "Historique_traitement" in t;
    messagesCharges = true;
  } catch (e) {
    messagesBrut = []; messagesCharges = false;
    messagesErreur = "Table « " + TABLE_MESSAGES + " » illisible : " + (e && e.message || e);
  }
}
// --- Lien messages ↔ demandes (colonne Emergence_BalInno.Demandes : RefList vers Emergence) ---
function titreDemande(id) {
  const l = lignesEmergence.find(x => x.id === id);
  return l ? (l.Titre || "Demande " + id) : "(demande supprimée #" + id + ")";
}
function emailsDeTexte(texte) {
  return [...new Set((String(texte || "").match(/[\w.+'-]+@[\w-]+(?:\.[\w-]+)+/g) || []).map(x => x.toLowerCase()))];
}
function acteursDeEmails(texte) {
  const mails = emailsDeTexte(texte);
  return Object.keys(acteursParId).filter(id => mails.includes(String(acteursParId[id].mail || "").trim().toLowerCase())).map(Number);
}
function acteurImpliqueDansDemande(l, ids) { // nombre d'acteurs de ids impliqués (sponsor, porteur, partie prenante)
  const noms = ids.map(id => normaliserTexteRecherche(nomActeurParId(id)));
  const pp = refListVersIds(l.Parties_prenantes_concernees).map(Number), sp = Number(idDepuisRef(l.Sponsor));
  return ids.filter((id, k) => id === sp || pp.includes(id) || (l.Porteurs && normaliserTexteRecherche(l.Porteurs) === noms[k])).length;
}
// ---------- Rattachement d'un message à une demande (v0.248) : cascade ordonnée ----------
// 1. référence « EMG-0123 » dans le sujet (puis dans le texte) : prévaut sur tout le reste ;
// 2. fil de discussion : un message du même fil (même sujet hors « Re: ») déjà rattaché à des demandes ;
// 3. titre : le sujet du mail est identique ou proche du titre (ou de l'objet) d'une demande ;
// 4. personnes : notation par demande (demandeur > porteur > partie prenante, organisation, ouverte/clôturée, mention du titre),
//    avec un seuil et un écart minimal avec la 2e : sinon « ambigu » (aucun lien posé automatiquement).
function refsDansTexte(texte) {
  const ids = [...new Set([...String(texte || "").matchAll(/\bEMG[\s_-]?(\d{1,6})\b/gi)].map(x => Number(x[1])))];
  return ids.filter(id => lignesEmergence.some(l => l.id === id));
}
function demandesParReference(m) {
  const sujet = refsDansTexte(m.sujet);
  return sujet.length ? sujet : refsDansTexte(m.message);
}
const MOTS_VIDES_TITRE = new Set("les des une aux par pour sur dans avec sans que qui est son ses leur leurs cette ces mise place projet demande besoin dune dun mon nos vos plus tres etre fait faire the and".split(" "));
function motsSignificatifs(texte) {
  return normaliserTexteRecherche(String(texte || "")).replace(/[^a-z0-9à-ÿ]+/g, " ").split(" ").filter(w => w.length >= 3 && !MOTS_VIDES_TITRE.has(w) && !/^\d+$/.test(w));
}
function sujetSansRef(m) { return String(m.sujet || "").replace(/\bEMG[\s_-]?\d{1,6}\b/gi, " "); }
// Similarité sujet ↔ titre : 1 = inclusion exacte, sinon coefficient de Dice sur les mots significatifs (≥ 2 mots communs).
function similariteTitre(sujet, titre) {
  const s = sujetConversation(sujet), t = normaliserTexteRecherche(titre || "").replace(/\s+/g, " ").trim();
  if (t.length >= 6 && s.length >= 6 && (s === t || s.includes(t) || (t.includes(s) && s.length >= 12))) return 1;
  const A = new Set(motsSignificatifs(s)), B = new Set(motsSignificatifs(t));
  if (A.size < 2 || B.size < 2) return 0;
  let c = 0; A.forEach(w => { if (B.has(w)) c++; });
  return c >= 2 ? (2 * c) / (A.size + B.size) : 0;
}
function demandesParFil(m) {
  const c = sujetConversation(m.sujet); if (!c || c.length < 6) return [];
  const ids = new Set();
  messagesBrut.forEach(x => { if (x.id !== m.id && x.demandes.length && sujetConversation(x.sujet) === c) x.demandes.forEach(d => ids.add(d)); });
  return [...ids].filter(id => lignesEmergence.some(l => l.id === id));
}
function demandesParTitre(m) {
  const sujet = sujetSansRef(m);
  const notes = lignesEmergence.map(l => ({ l, s: Math.max(similariteTitre(sujet, l.Titre), similariteTitre(sujet, l.Objet_de_la_demande) * 0.95) })).filter(x => x.s >= 0.6).sort((a, b) => b.s - a.s);
  if (!notes.length) return { ids: [], etat: "aucune" };
  const tete = notes.filter(x => x.s >= notes[0].s - 0.1), ouvertes = preferesOuvertes(tete.map(x => x.l));
  if (ouvertes.length === 1 || (notes[0].s === 1 && ouvertes.length <= 2)) return { ids: ouvertes.map(l => l.id), etat: "titre" };
  return { ids: [], etat: "ambigu", candidats: ouvertes.map(l => l.id) };
}
function segmentsOrganisation(o) { return new Set(String(o || "").split("/").map(x => normaliserTexteRecherche(x).trim()).filter(x => x.length >= 2 && x !== "mi")); }
function acteurInterne(id) { const a = acteursParId[id]; return !!a && /sdid/i.test(String(a.Organisation || "") + " " + String(a.Organisation_Path || "")); }
function suggestionParPersonnes(m) {
  const sortant = m.sens === "sortant";
  // v0.249 : les personnes de la SDID (équipe interne) sont exclues du calcul : présentes partout, elles ne discriminent aucune demande.
  const principaux = acteursDeEmails(sortant ? m.destinataires : m.expediteur).filter(id => !acteurInterne(id));
  const secondaires = acteursDeEmails(sortant ? "" : m.destinataires).filter(id => !principaux.includes(id) && !acteurInterne(id));
  if (!principaux.length && !secondaires.length) return { ids: [], etat: "inconnu" };
  const texte = normaliserTexteRecherche(m.sujet + " " + String(m.message || "").slice(0, 3000));
  const notes = lignesEmergence.map(l => {
    const sp = Number(idDepuisRef(l.Sponsor)), pp = refListVersIds(l.Parties_prenantes_concernees).map(Number);
    const noms = id => normaliserTexteRecherche(nomActeurParId(id));
    const poids = id => id === sp ? 4 : (l.Porteurs && normaliserTexteRecherche(l.Porteurs) === noms(id)) ? 3 : pp.includes(id) ? 2 : 0;
    let s = 0;
    principaux.forEach(id => { s += poids(id); });
    secondaires.forEach(id => { s += poids(id) * 0.5; });
    if (s <= 0) return { l, s: 0 };
    // organisation : un expéditeur dont l'organisation recoupe celle de la demande
    const segD = segmentsOrganisation(l.Organisation);
    if (segD.size && principaux.some(id => { const a = acteursParId[id]; return a && [...segmentsOrganisation((a.Organisation || "") + "/" + (a.Organisation_Path || ""))].some(x => segD.has(x)); })) s += 1;
    if (estDemandeFermee(l)) s -= 2; else s += 1.5;
    const t = normaliserTexteRecherche(l.Titre || ""), sim = (t.length >= 4 && texte.includes(t)) ? 1 : similariteTitre(m.sujet + " " + String(m.message || "").slice(0, 500), l.Titre);
    s += sim >= 0.6 ? 3 * sim : 0;
    return { l, s };
  }).filter(x => x.s > 0).sort((a, b) => b.s - a.s);
  if (!notes.length) return { ids: [], etat: "aucune" };
  const [premier, second] = notes;
  if (!second) return premier.s >= 2 ? { ids: [premier.l.id], etat: "unique" } : { ids: [], etat: "ambigu", candidats: [premier.l.id] };
  if (premier.s >= 3 && premier.s - second.s >= 1.5) return { ids: [premier.l.id], etat: "affine" };
  return { ids: [], etat: "ambigu", candidats: notes.filter(x => x.s >= premier.s - 1.5).slice(0, 6).map(x => x.l.id) };
}
function suggestionDemandesMessage(m) {
  const parRef = demandesParReference(m);
  if (parRef.length) return { ids: parRef, etat: "reference" };
  const parFil = demandesParFil(m);
  if (parFil.length) return { ids: parFil, etat: "fil" };
  const parTitre = demandesParTitre(m);
  if (parTitre.ids.length) return parTitre;
  const parPersonnes = suggestionParPersonnes(m);
  if (parPersonnes.ids.length) return parPersonnes;
  if (parTitre.etat === "ambigu") return parTitre; // titre proche de plusieurs demandes : on les propose
  return parPersonnes;
}
async function enregistrerDemandesMessage(msgId, ids) {
  await grist.docApi.applyUserActions([["UpdateRecord", TABLE_MESSAGES, msgId, { Demandes: ids.length ? ["L"].concat(ids) : null }]]);
  const m = messagesBrut.find(x => x.id === msgId);
  if (m) m.demandes = ids.slice();
}
async function modifierLiensMessage(msgId, fn) {
  const m = messagesBrut.find(x => x.id === msgId);
  if (!m) return;
  if (!colonneDemandesMessagesPresente) { alert("La colonne « Demandes » n'existe pas dans " + TABLE_MESSAGES + " (RefList vers Emergence) : lancez l'outil de migration de structure."); return; }
  const ids = [...new Set(fn(m.demandes.slice()))];
  await enregistrerDemandesMessage(msgId, ids);
  rafraichirApresChangementLiens();
}
async function supprimerMessage(msgId) {
  const m = messagesBrut.find(x => x.id === msgId);
  if (!m) return;
  const lib = (m.sens === "sortant" ? "envoyé à " + (m.destinataires || "?") : "reçu de " + (m.expediteur || "?")) + " — « " + (m.sujet || "sans sujet") + " »";
  if (!window.confirm("Supprimer définitivement ce message (" + lib + ") de la table " + TABLE_MESSAGES + " ?" + (m.demandes.length ? "\nIl disparaîtra aussi du RIDA des demandes liées." : ""))) return false;
  await grist.docApi.applyUserActions([["RemoveRecord", TABLE_MESSAGES, msgId]]);
  messagesBrut = messagesBrut.filter(x => x.id !== msgId);
  return true;
}
// --- Messages traités / non traités (v0.180) : colonnes Traite (Bool), Traite_par, Traite_le (Date), Historique_traitement (Text, une ligne par changement) ---
function libelleTraitementMessage(m) {
  return m.traite ? "Traité" + (m.traitePar ? " par " + m.traitePar : "") + (m.traiteLe ? " le " + dateMessage(m.traiteLe) : "") + " — cliquer pour repasser en non traité" : "Non traité — cliquer pour marquer comme traité";
}
function boutonTraiteHtml(m) {
  return "<span class='msg-traite-btn" + (m.traite ? " oui" : "") + "' data-msg-id='" + m.id + "' title=\"" + escapeHtml(libelleTraitementMessage(m)) + "\">" + (m.traite ? "✔" : "○") + "</span>";
}
async function assurerColonnesTraitementMessages() {
  if (colonnesTraitementMessagesPresentes) return true;
  const defs = [["Traite", { type: "Bool", label: "Traité" }], ["Traite_par", { type: "Text", label: "Traité par" }], ["Traite_le", { type: "Date", label: "Traité le" }], ["Historique_traitement", { type: "Text", label: "Historique du traitement" }]];
  const t = await grist.docApi.fetchTable(TABLE_MESSAGES);
  for (const [nom, infos] of defs) {
    if (nom in t) continue;
    await grist.docApi.applyUserActions([["AddColumn", TABLE_MESSAGES, nom, Object.assign({ isFormula: false }, infos)]]);
  }
  colonnesTraitementMessagesPresentes = true;
  return true;
}
async function basculerTraiteMessage(msgId) {
  const m = messagesBrut.find(x => x.id === msgId);
  if (!m) return false;
  try { await assurerColonnesTraitementMessages(); }
  catch (e) { window.alert("Impossible de créer les colonnes de suivi dans " + TABLE_MESSAGES + " (droits insuffisants ?) : " + (e && e.message || e)); return false; }
  const qui = porteurParDefautRida || emailUtilisateurConnecte || "inconnu";
  const maintenant = new Date();
  const jour = Math.floor(Date.UTC(maintenant.getFullYear(), maintenant.getMonth(), maintenant.getDate()) / 1000);
  const nouveau = !m.traite;
  const ligneHisto = dateMessage(jour) + " · " + qui + (emailUtilisateurConnecte && qui !== emailUtilisateurConnecte ? " <" + emailUtilisateurConnecte + ">" : "") + " · " + (nouveau ? "marqué traité" : "remis en non traité");
  const histo = (m.historique ? m.historique + "\n" : "") + ligneHisto;
  await grist.docApi.applyUserActions([["UpdateRecord", TABLE_MESSAGES, msgId, { Traite: nouveau, Traite_par: nouveau ? qui : "", Traite_le: nouveau ? jour : null, Historique_traitement: histo }]]);
  Object.assign(m, { traite: nouveau, traitePar: nouveau ? qui : "", traiteLe: nouveau ? jour : 0, historique: histo });
  return true;
}
function rendreTraitementMessageOuvert() {
  const m = messagesAffiches[indexMessageOuvert], z = document.getElementById("msg-detail-traitement");
  if (!m || !z) return;
  z.innerHTML = "<button type='button' id='msg-detail-traite' class='btn-secondaire'>" + (m.traite ? "✔ Traité — repasser en non traité" : "○ Marquer comme traité") + "</button>" +
    (m.traite ? " <span class='msg-meta-traite'>par " + escapeHtml(m.traitePar || "?") + (m.traiteLe ? " le " + escapeHtml(dateMessage(m.traiteLe)) : "") + "</span>" : "") +
    (m.historique ? "<details class='msg-histo'><summary>Historique du traitement (" + m.historique.split("\n").length + ")</summary><div>" + escapeHtml(m.historique).replace(/\n/g, "<br>") + "</div></details>" : "");
}
function rafraichirApresTraitement() {
  if (indexMessageOuvert >= 0 && document.getElementById("modale-message-fond").style.display !== "none") rendreTraitementMessageOuvert();
  if (ligneSelectionneeId != null && document.getElementById("fiche-messages")) rafraichirOngletMessagesFiche();
}
function rafraichirApresChangementLiens() {
  afficherMessages();
  if (indexMessageOuvert >= 0 && document.getElementById("modale-message-fond").style.display !== "none") rendreBlocDemandesMessage();
  if (ligneSelectionneeId != null) rafraichirOngletMessagesFiche();
}
function dateMessage(epoch) {
  if (!epoch) return "";
  const d = new Date(epoch * 1000);
  return String(d.getDate()).padStart(2, "0") + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + d.getFullYear();
}
function inputDateVersEpochDebut(v) { return v ? Math.floor(new Date(v + "T00:00:00").getTime() / 1000) : 0; }
function inputDateVersEpochFin(v) { return v ? Math.floor(new Date(v + "T23:59:59").getTime() / 1000) : 0; }

// Recherche avancée (v0.166) : dans l'onglet Messages d'une fiche demande. horsSdid = ne garder que les messages avec
// au moins un interlocuteur non SDID.
function messageHorsSdid(m) {
  // interlocuteurs = expéditeur (message reçu) ou destinataires (message envoyé) ; un acteur dont l'organisation contient « SDID » est interne
  const mails = emailsDeTexte(m.sens === "sortant" ? m.destinataires : m.expediteur);
  if (!mails.length) return true; // adresse illisible : on garde (non identifiable comme SDID)
  const sdid = new Set(Object.values(acteursParId).filter(a => /sdid/i.test(String(a.Organisation || "") + " " + String(a.Organisation_Path || ""))).map(a => String(a.mail || "").trim().toLowerCase()).filter(Boolean));
  return mails.some(x => !sdid.has(x));
}
function messagesFiltresTries() {
  const global = normaliserTexteRecherche(document.getElementById("msg-recherche").value || "");
  const sensFiltre = document.getElementById("msg-sens").value;
  const traiteFiltre = document.getElementById("msg-traite").value;
  const lienFiltre = document.getElementById("msg-lien").value;
  const debut = inputDateVersEpochDebut(document.getElementById("msg-date-debut").value);
  const fin = inputDateVersEpochFin(document.getElementById("msg-date-fin").value);
  const colonnes = {};
  Object.keys(filtresMessages).forEach(k => { const v = normaliserTexteRecherche(filtresMessages[k] || ""); if (v) colonnes[k] = v; });
  const champ = { Expediteur: "expediteur", Destinataires: "destinataires", Sujet: "sujet", Demandes: "demandesTexte" };
  messagesBrut.forEach(m => { m.demandesTexte = m.demandes.map(titreDemande).join(", "); });
  const liste = messagesBrut.filter(m => {
    if (sensFiltre && m.sens !== sensFiltre) return false;
    if (traiteFiltre === "oui" && !m.traite) return false;
    if (traiteFiltre === "non" && m.traite) return false;
    if (lienFiltre === "lie" && !m.demandes.length) return false;
    if (lienFiltre === "non" && m.demandes.length) return false;
    if (debut && m.recu < debut) return false;
    if (fin && m.recu > fin) return false;
    for (const k of Object.keys(colonnes)) if (!normaliserTexteRecherche(m[champ[k]]).includes(colonnes[k])) return false;
    if (global && !normaliserTexteRecherche(m.expediteur + " " + m.destinataires + " " + m.sujet + " " + m.message).includes(global)) return false;
    return true;
  });
  const cle = { Recu: "recu", Expediteur: "expediteur", Destinataires: "destinataires", Sujet: "sujet", Demandes: "demandesTexte", Sens: "sens" }[triMessages.col] || "recu";
  const sens = triMessages.sens === "asc" ? 1 : -1;
  liste.sort((a, b) => {
    const x = a[cle], y = b[cle];
    const c = typeof x === "number" ? x - y : String(x).localeCompare(String(y), "fr", { sensitivity: "base" });
    return c * sens || (b.recu - a.recu);
  });
  return liste;
}

function celluleDemandesMessageHtml(m) {
  if (m.demandes.length) {
    const noms = m.demandes.map(titreDemande);
    return "<td title=\"" + escapeHtml(noms.join("\n")) + "\"><span class='msg-lien-demande'>" + escapeHtml(noms.join(", ")) + "</span></td>";
  }
  const sg = suggestionDemandesMessage(m);
  if (sg.ids.length) return "<td class='msg-suggestion' title=\"" + ({ reference: "Référence EMG- trouvée dans le message", fil: "Même fil de discussion qu'un message déjà rattaché", titre: "Sujet proche du titre de la demande" }[sg.etat] || "Suggestion d'après l'expéditeur") + " (pas encore enregistrée)\">≈ " + escapeHtml(sg.ids.map(titreDemande).join(", ")) + "</td>";
  if (sg.etat === "ambigu") return "<td class='msg-suggestion' title=\"" + escapeHtml("Plusieurs demandes possibles :\n" + sg.candidats.map(titreDemande).join("\n")) + "\">? " + sg.candidats.length + " demandes possibles</td>";
  return "<td></td>";
}
function deplacerColonneMessages(col, cible, avant) {
  const i = ordreMessages.indexOf(col);
  if (i < 0 || ordreMessages.indexOf(cible) < 0) return;
  ordreMessages.splice(i, 1);
  let j = ordreMessages.indexOf(cible);
  if (!avant) j++;
  ordreMessages.splice(j, 0, col);
  sauvegarderDispositionMessages();
  afficherMessages();
}
function afficherMessages() {
  appliquerDispositionMessages();
  const corps = document.getElementById("corps-messages");
  messagesAffiches = appliquerModesMessages(messagesFiltresTries());
  [...msgSelection].forEach(id => { if (!messagesBrut.some(m => m.id === id)) msgSelection.delete(id); });
  majBarreSelectionMessages();
  document.querySelectorAll("#table-messages th[data-col-msg]").forEach(th => {
    const f = th.querySelector(".fleche");
    if (f) f.textContent = th.getAttribute("data-col-msg") === triMessages.col ? (triMessages.sens === "asc" ? "▲" : "▼") : "";
  });
  document.getElementById("msg-compteur").textContent = messagesErreur ? "" :
    messagesAffiches.length + " message" + (messagesAffiches.length > 1 ? "s" : "") + (messagesAffiches.length !== messagesBrut.length ? " sur " + messagesBrut.length : "") + (modeDoublonsMsg ? " · doublons : " + msgSelection.size + " copie(s) sélectionnée(s), un exemplaire conservé par groupe" : modeConversationMsg ? " · mode conversation (dernier message de chaque fil)" : "");
  if (messagesErreur) { corps.innerHTML = "<tr><td colspan='8' class='msg-vide'>" + escapeHtml(messagesErreur) + "</td></tr>"; return; }
  if (!messagesAffiches.length) { corps.innerHTML = "<tr><td colspan='8' class='msg-vide'>Aucun message.</td></tr>"; return; }
  corps.innerHTML = messagesAffiches.map((m, i) => {
    const cellules = {
      Recu: "<td>" + escapeHtml(dateMessage(m.recu)) + "</td>",
      Sens: "<td title='" + (m.sens === "sortant" ? "Message envoyé" : "Message reçu") + "' class='msg-sens msg-sens-" + m.sens + "'>" + (m.sens === "sortant" ? "↑ envoyé" : "↓ reçu") + "</td>",
      Expediteur: "<td title=\"" + escapeHtml(m.expediteur) + "\">" + escapeHtml(m.expediteur) + "</td>",
      Destinataires: "<td title=\"" + escapeHtml(m.destinataires) + "\">" + escapeHtml(m.destinataires) + "</td>",
      Sujet: "<td title=\"" + escapeHtml(m.sujet) + "\">" + badgeSujetMessage(m) + escapeHtml(m.sujet || "(sans sujet)") + "</td>",
      Demandes: celluleDemandesMessageHtml(m)
    };
    return "<tr data-msg-index='" + i + "'" + (m.traite || msgSelection.has(m.id) ? " class='" + (m.traite ? "msg-ligne-traitee" : "") + (msgSelection.has(m.id) ? " msg-ligne-selectionnee" : "") + "'" : "") + "><td class='msg-actions'><input type='checkbox' class='msg-case' title='Sélectionner (Maj + clic : plage)'" + (msgSelection.has(m.id) ? " checked" : "") + ">" + boutonTraiteHtml(m) + "<span class='msg-corbeille' title='Supprimer ce message'>🗑</span></td>" + colonnesMessagesVisiblesOrdonnees().map(c => cellules[c]).join("") + "</tr>";
  }).map((h, i) => messagesAffiches[i].convAncien ? h.replace("<tr ", "<tr data-ancien='1' ") : h).join("");
}

// --- Sélection multiple de messages (v0.183) : cases à cocher, Maj + clic pour une plage, actions groupées traité / non traité / supprimer ---
const msgSelection = new Set();
let msgDerniereCase = -1;
function majBarreSelectionMessages() {
  const barre = document.getElementById("msg-barre-selection"), n = msgSelection.size;
  barre.style.display = n ? "flex" : "none";
  document.getElementById("msg-selection-nb").textContent = n + " message" + (n > 1 ? "s" : "") + " sélectionné" + (n > 1 ? "s" : "");
  document.getElementById("msg-demandes-sel-datalist").innerHTML = n ? optionsDemandesDatalist() : "";
  const tout = document.getElementById("msg-case-tout");
  const visibles = messagesAffiches.filter(m => msgSelection.has(m.id)).length;
  tout.checked = messagesAffiches.length > 0 && visibles === messagesAffiches.length;
  tout.indeterminate = visibles > 0 && visibles < messagesAffiches.length;
}
async function marquerTraiteMessages(ids, nouveau) {
  const cibles = messagesBrut.filter(m => ids.has(m.id) && m.traite !== nouveau);
  if (!cibles.length) return true;
  try { await assurerColonnesTraitementMessages(); }
  catch (e) { window.alert("Impossible de créer les colonnes de suivi dans " + TABLE_MESSAGES + " : " + (e && e.message || e)); return false; }
  const qui = porteurParDefautRida || emailUtilisateurConnecte || "inconnu";
  const maintenant = new Date();
  const jour = Math.floor(Date.UTC(maintenant.getFullYear(), maintenant.getMonth(), maintenant.getDate()) / 1000);
  const suffixe = emailUtilisateurConnecte && qui !== emailUtilisateurConnecte ? " <" + emailUtilisateurConnecte + ">" : "";
  const maj = cibles.map(m => {
    const ligneHisto = dateMessage(jour) + " · " + qui + suffixe + " · " + (nouveau ? "marqué traité" : "remis en non traité") + " (sélection)";
    return { m, histo: (m.historique ? m.historique + "\n" : "") + ligneHisto };
  });
  await grist.docApi.applyUserActions(maj.map(({ m, histo }) => ["UpdateRecord", TABLE_MESSAGES, m.id, { Traite: nouveau, Traite_par: nouveau ? qui : "", Traite_le: nouveau ? jour : null, Historique_traitement: histo }]));
  maj.forEach(({ m, histo }) => Object.assign(m, { traite: nouveau, traitePar: nouveau ? qui : "", traiteLe: nouveau ? jour : 0, historique: histo }));
  return true;
}
async function supprimerMessagesSelection() {
  const cibles = messagesBrut.filter(m => msgSelection.has(m.id));
  if (!cibles.length) return;
  const liees = cibles.filter(m => m.demandes.length).length;
  if (!window.confirm("Supprimer définitivement " + cibles.length + " message" + (cibles.length > 1 ? "s" : "") + " de la table " + TABLE_MESSAGES + " ?" + (liees ? "\n" + liees + " lié" + (liees > 1 ? "s" : "") + " à des demandes : ils disparaîtront aussi du RIDA." : "") + "\nCette action est irréversible.")) return;
  await grist.docApi.applyUserActions([["BulkRemoveRecord", TABLE_MESSAGES, cibles.map(m => m.id)]]);
  const ids = new Set(cibles.map(m => m.id));
  messagesBrut = messagesBrut.filter(m => !ids.has(m.id));
  msgSelection.clear();
}
function rafraichirApresActionGroupee() {
  afficherMessages();
  if (document.getElementById("fiche-messages")) rafraichirOngletMessagesFiche();
  else if (ligneSelectionneeId != null && document.getElementById("rida-tbody")) insererMessagesDansRida(messagesBrut.filter(x => x.demandes.includes(ligneSelectionneeId)));
}

// ===================== Doublons et mode conversation (v0.247) =====================
// Doublons : même sens, même expéditeur, même sujet, même jour et même contenu. Dans chaque groupe on conserve un exemplaire
// (celui lié à une demande, puis traité, puis le plus ancien) ; les autres sont sélectionnés pour suppression.
// Conversation : ne garde que le dernier message de chaque fil (sujet sans « Re: / TR: / Fwd: »), le fil se déplie au clic sur 💬 n.
let modeDoublonsMsg = false, modeConversationMsg = false;
const conversationsDepliees = new Set();
function sujetConversation(s) {
  let t = String(s || "").trim();
  for (let i = 0; i < 6; i++) { const n = t.replace(/^\s*(re|tr|fw|fwd|réf|ref)\s*:\s*/i, "").replace(/^\s*\[[^\]]{1,30}\]\s*/, ""); if (n === t) break; t = n; }
  return normaliserTexteRecherche(t).replace(/\s+/g, " ").trim();
}
function groupesDoublonsMessages() {
  const g = new Map();
  messagesBrut.forEach(m => {
    const jour = Math.floor((m.recu || 0) / 86400);
    const cle = [m.sens, emailsDeTexte(m.expediteur).join(",") || normaliserTexteRecherche(m.expediteur), sujetConversation(m.sujet) + "|" + String(m.sujet || "").trim().toLowerCase().slice(0, 200), jour,
      String(m.message || "").replace(/\s+/g, " ").trim().slice(0, 3000)].join("¦");
    if (!g.has(cle)) g.set(cle, []); g.get(cle).push(m);
  });
  const res = [];
  g.forEach(l => {
    if (l.length < 2) return;
    l.sort((a, b) => (b.demandes.length - a.demandes.length) || (Number(b.traite) - Number(a.traite)) || (a.id - b.id));
    res.push({ garde: l[0], copies: l.slice(1), tous: l });
  });
  return res;
}
function appliquerModesMessages(liste) {
  messagesBrut.forEach(m => { m.dblGarde = undefined; m.convNb = 0; m.convAncien = false; m.convCle = ""; });
  if (modeDoublonsMsg) {
    const groupes = groupesDoublonsMessages(), ordre = new Map();
    groupes.forEach((gr, k) => gr.tous.forEach(m => { m.dblGarde = m === gr.garde; ordre.set(m.id, k * 10 + (m === gr.garde ? 0 : 1)); }));
    return liste.filter(m => ordre.has(m.id)).sort((a, b) => ordre.get(a.id) - ordre.get(b.id) || a.id - b.id);
  }
  if (modeConversationMsg) {
    const nb = new Map();
    messagesBrut.forEach(m => { const c = sujetConversation(m.sujet); m.convCle = c; if (c) nb.set(c, (nb.get(c) || 0) + 1); });
    const dernier = new Map();
    liste.forEach(m => { if (!m.convCle) return; const d = dernier.get(m.convCle); if (!d || m.recu > d.recu || (m.recu === d.recu && m.id > d.id)) dernier.set(m.convCle, m); });
    const sortie = [];
    liste.forEach(m => {
      if (!m.convCle) { sortie.push(m); return; }
      m.convNb = nb.get(m.convCle) || 1;
      if (dernier.get(m.convCle) === m) sortie.push(m);
      else if (conversationsDepliees.has(m.convCle)) { m.convAncien = true; sortie.push(m); }
    });
    // un fil déplié reste groupé : plus récent d'abord, suivi de ses messages plus anciens
    const parFil = new Map(); sortie.forEach(m => { if (m.convAncien) { if (!parFil.has(m.convCle)) parFil.set(m.convCle, []); parFil.get(m.convCle).push(m); } });
    const final = [];
    sortie.forEach(m => { if (m.convAncien) return; final.push(m); (parFil.get(m.convCle) || []).sort((a, b) => b.recu - a.recu).forEach(x => final.push(x)); });
    return final;
  }
  return liste;
}
function badgeSujetMessage(m) {
  if (modeDoublonsMsg && m.dblGarde !== undefined) return m.dblGarde ? "<span class='msg-dbl-garde' title='Exemplaire conservé'>✔ conservé</span>" : "<span class='msg-dbl-copie' title='Copie : sélectionnée pour suppression'>≈ doublon</span>";
  if (modeConversationMsg && m.convNb > 1 && !m.convAncien) return "<span class='msg-conv-badge' data-conv=\"" + escapeHtml(m.convCle) + "\" title='" + m.convNb + " messages dans ce fil — cliquer pour " + (conversationsDepliees.has(m.convCle) ? "replier" : "déplier") + "'>💬 " + m.convNb + (conversationsDepliees.has(m.convCle) ? " ▾" : " ▸") + "</span>";
  return "";
}
async function fusionnerLiensDoublons() { // avant suppression : la demande liée à une copie est reportée sur l'exemplaire conservé
  const actions = [];
  groupesDoublonsMessages().forEach(gr => {
    if (!gr.copies.some(c => msgSelection.has(c.id)) || msgSelection.has(gr.garde.id)) return;
    const union = [...new Set(gr.tous.flatMap(m => m.demandes))];
    if (union.length !== gr.garde.demandes.length) actions.push([gr.garde, union]);
  });
  if (!actions.length || !colonneDemandesMessagesPresente) return;
  await grist.docApi.applyUserActions(actions.map(([m, u]) => ["UpdateRecord", TABLE_MESSAGES, m.id, { Demandes: ["L"].concat(u) }]));
  actions.forEach(([m, u]) => { m.demandes = u.slice(); });
}
function basculerModeDoublons(actif) {
  modeDoublonsMsg = actif;
  if (actif) {
    modeConversationMsg = false;
    const gr = groupesDoublonsMessages();
    msgSelection.clear(); gr.forEach(g => g.copies.forEach(c => msgSelection.add(c.id)));
    if (!gr.length) { modeDoublonsMsg = false; document.getElementById("msg-compteur").textContent = "Aucun doublon détecté."; }
  }
  document.getElementById("msg-doublons").classList.toggle("actif-mode", modeDoublonsMsg);
  document.getElementById("msg-conv").classList.toggle("actif-mode", modeConversationMsg);
  afficherMessages();
  if (actif && !modeDoublonsMsg) document.getElementById("msg-compteur").textContent = "Aucun doublon détecté.";
}
document.getElementById("msg-doublons").addEventListener("click", () => basculerModeDoublons(!modeDoublonsMsg));
document.getElementById("msg-conv").addEventListener("click", () => {
  modeConversationMsg = !modeConversationMsg; if (modeConversationMsg) { modeDoublonsMsg = false; }
  document.getElementById("msg-doublons").classList.toggle("actif-mode", modeDoublonsMsg);
  document.getElementById("msg-conv").classList.toggle("actif-mode", modeConversationMsg);
  afficherMessages();
});
document.getElementById("corps-messages").addEventListener("click", (e) => {
  const b = e.target.closest(".msg-conv-badge"); if (!b) return;
  e.stopImmediatePropagation();
  const c = b.getAttribute("data-conv"); if (conversationsDepliees.has(c)) conversationsDepliees.delete(c); else conversationsDepliees.add(c);
  afficherMessages();
}, true);

document.getElementById("msg-case-tout").addEventListener("change", (e) => {
  if (e.target.checked) messagesAffiches.forEach(m => msgSelection.add(m.id)); else messagesAffiches.forEach(m => msgSelection.delete(m.id));
  afficherMessages();
});
document.getElementById("msg-sel-traite").addEventListener("click", async () => { if (await marquerTraiteMessages(msgSelection, true)) rafraichirApresActionGroupee(); });
document.getElementById("msg-sel-non-traite").addEventListener("click", async () => { if (await marquerTraiteMessages(msgSelection, false)) rafraichirApresActionGroupee(); });
document.getElementById("msg-sel-supprimer").addEventListener("click", async () => { if (modeDoublonsMsg) { try { await fusionnerLiensDoublons(); } catch (e) { /* liens non reportés */ } } await supprimerMessagesSelection(); if (modeDoublonsMsg && !groupesDoublonsMessages().length) { modeDoublonsMsg = false; document.getElementById("msg-doublons").classList.remove("actif-mode"); } rafraichirApresActionGroupee(); });
document.getElementById("msg-sel-annuler").addEventListener("click", () => { msgSelection.clear(); afficherMessages(); });

// Association en masse (v0.184) : ajoute une demande aux messages sélectionnés (les liens existants sont conservés).
async function associerMessagesSelection() {
  const champ = document.getElementById("msg-sel-demande"), id = demandeDepuisSaisie(champ.value);
  if (!id) { window.alert("Choisissez une demande dans la liste (titre ou n°)."); return; }
  if (!colonneDemandesMessagesPresente) { window.alert("La colonne « Demandes » n'existe pas dans " + TABLE_MESSAGES + " (RefList vers Emergence) : lancez l'outil de migration de structure."); return; }
  const cibles = messagesBrut.filter(m => msgSelection.has(m.id) && !m.demandes.includes(id));
  if (!cibles.length) { window.alert("Les messages sélectionnés sont déjà liés à cette demande."); return; }
  const dejaAutre = cibles.filter(m => m.demandes.length).length;
  if (!window.confirm("Associer " + cibles.length + " message" + (cibles.length > 1 ? "s" : "") + " à « " + titreDemande(id) + " » ?" + (dejaAutre ? "\n" + dejaAutre + " " + (dejaAutre > 1 ? "sont déjà liés" : "est déjà lié") + " à d'autres demandes (ces liens sont conservés)." : ""))) return;
  await grist.docApi.applyUserActions(cibles.map(m => ["UpdateRecord", TABLE_MESSAGES, m.id, { Demandes: ["L"].concat(m.demandes, [id]) }]));
  cibles.forEach(m => m.demandes = m.demandes.concat([id]));
  champ.value = "";
  rafraichirApresChangementLiens();
}
document.getElementById("msg-sel-associer").addEventListener("click", associerMessagesSelection);
document.getElementById("msg-sel-demande").addEventListener("keydown", (e) => { if (e.key === "Enter") associerMessagesSelection(); });

// --- Actualisation automatique des messages ---
// Interrogation périodique (30 s) tant que l'onglet Messages ou une fiche est affiché et que la page est visible, plus une
// actualisation immédiate à l'ouverture de l'onglet et au retour sur la page. L'affichage n'est refait que si la table a changé
// (messages ajoutés / supprimés, liens ou sens modifiés) et jamais pendant la lecture d'un message.
const INTERVALLE_ACTUALISATION_MESSAGES_MS = 30000;
let actualisationMessagesEnCours = false;
function signatureMessages(liste) { return liste.map(m => m.id + ":" + m.demandes.join("+") + ":" + (m.traite ? "T" : "N") + ":" + m.sens + ":" + m.recu + ":" + m.sujet.length).join("|"); }
async function actualiserMessagesSilencieusement() {
  if (actualisationMessagesEnCours || !messagesCharges) return;
  if (document.getElementById("modale-message-fond").style.display !== "none") return; // lecture en cours
  actualisationMessagesEnCours = true;
  try {
    const avant = signatureMessages(messagesBrut), brutAvant = messagesBrut;
    await chargerMessages();
    if (messagesErreur) { messagesBrut = brutAvant; messagesErreur = ""; messagesCharges = true; return; } // erreur passagère : on garde l'affichage
    if (signatureMessages(messagesBrut) !== avant) {
      if (document.getElementById("vue-messages").style.display !== "none") afficherMessages();
      if (document.getElementById("fiche-messages")) rafraichirOngletMessagesFiche();
      else if (ligneSelectionneeId != null && document.getElementById("rida-tbody")) insererMessagesDansRida(messagesBrut.filter(x => x.demandes.includes(ligneSelectionneeId)));
    }
  } finally { actualisationMessagesEnCours = false; }
}
setInterval(() => {
  if (document.visibilityState === "hidden") return;
  if (document.getElementById("vue-messages").style.display !== "none" || (ligneSelectionneeId != null && document.getElementById("rida-tbody"))) actualiserMessagesSilencieusement();
}, INTERVALLE_ACTUALISATION_MESSAGES_MS);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") actualiserMessagesSilencieusement(); });
// ===================== Recherche avancée des messages (v0.166) =====================
// 1) « Hors SDID » : messages échangés avec des personnes non SDID (organisation de l'acteur ; adresse inconnue = externe).
// 2) Corrélation IA avec une demande (ou un texte libre) : chaque message de la période est vectorisé UNE SEULE FOIS
//    (sujet + début du corps nettoyé, ~1000 car.) via /embeddings du fournisseur configuré ; les vecteurs restent en
//    mémoire pour la session et seuls les nouveaux messages sont envoyés ensuite. La recherche elle-même est une
//    similarité cosinus locale (0 token). Sans modèle d'embeddings disponible : repli TF-IDF local (mots-clés).
const TAILLE_LOT_EMBEDDINGS = 32;
const MAX_CAR_EMBEDDING = 1000;
const MAX_RESULTATS_RECHERCHE_IA = 50;
let cacheVecteursMessages = new Map();   // id message → { sig, vec } (session seulement)
let modeleEmbeddingsCache = "";          // modèle pour lequel le cache est valable
function nettoyerCorpsPourVecteur(brut) {
  let t = String(brut || "");
  if (messageEstHtml(t)) t = t.replace(/<(style|script)[\s\S]*?<\/\1>/gi, " ").replace(/<br\s*\/?>|<\/(p|div|tr|li)>/gi, "\n").replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#?\w+;/g, " ");
  const coupe = t.search(/\n\s*(Le .{5,80} a écrit\s*:|De ?:\s|From:\s|-{3,}\s*(Message d'origine|Original Message))/i);
  if (coupe > 40) t = t.slice(0, coupe);
  t = t.split(/\r?\n/).filter(l => !/^\s*>/.test(l)).join(" ").replace(/\s+/g, " ").trim();
  return t.slice(0, MAX_CAR_EMBEDDING);
}
function textePourVecteur(m) { return ((m.sujet || "") + " . " + nettoyerCorpsPourVecteur(m.message)).slice(0, MAX_CAR_EMBEDDING + 200); }
function signatureTexteMessage(m) { return m.recu + ":" + (m.sujet || "").length + ":" + (m.message || "").length; }
function urlLlm(cfg, chemin) { return String(cfg.url).replace(/\/+$/, "") + chemin; }
function entetesLlm(cfg) { const e = { "Content-Type": "application/json" }; if (cfg.cle) e["Authorization"] = "Bearer " + cfg.cle; return e; }
async function trouverModeleEmbeddings(cfg) {
  if (cfg.modeleEmbeddings) return cfg.modeleEmbeddings;
  const r = await fetch(urlLlm(cfg, "/models"), { headers: entetesLlm(cfg) });
  if (!r.ok) throw new Error("liste des modèles indisponible (" + r.status + ")");
  const j = await r.json();
  const liste = Array.isArray(j) ? j : (j && Array.isArray(j.data) ? j.data : []);
  const emb = liste.find(x => /embed|e5|bge|gte/i.test(String((x && (x.id || x.name)) || "") + " " + String((x && x.type) || "")));
  if (!emb) throw new Error("aucun modèle d'embeddings sur ce fournisseur");
  return String(emb.id || emb.name);
}
async function calculerEmbeddings(cfg, modele, textes) {
  const r = await fetch(urlLlm(cfg, "/embeddings"), { method: "POST", headers: entetesLlm(cfg), body: JSON.stringify({ model: modele, input: textes }) });
  if (!r.ok) { let d = ""; try { d = (await r.text()).slice(0, 200); } catch (e) { /* ignore */ } throw new Error("embeddings " + r.status + (d ? " : " + d : "")); }
  const j = await r.json();
  const data = (j && j.data || []).slice().sort((a, b) => (a.index || 0) - (b.index || 0));
  if (data.length !== textes.length || !data.every(d => Array.isArray(d.embedding))) throw new Error("réponse embeddings inattendue");
  return data.map(d => Float32Array.from(d.embedding));
}
function cosinus(a, b) {
  let p = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { p += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return na && nb ? p / Math.sqrt(na * nb) : 0;
}
const MOTS_VIDES_RECHERCHE = new Set("le la les un une des du de et en au aux ce ces son sa ses mon ma mes ton ta tes pour par sur dans avec sans que qui quoi est sont etre avoir bonjour cordialement merci bien votre vos notre nos je tu il elle nous vous ils elles ne pas plus the and for from this that re tr fw".split(" "));
function motsRecherche(t) { return normaliserTexteRecherche(t).split(/[^a-z0-9]+/).filter(w => w.length >= 3 && !MOTS_VIDES_RECHERCHE.has(w)); }
function scoresTfidf(requete, messages) {
  const docs = messages.map(m => { const mots = motsRecherche(textePourVecteur(m)); const f = new Map(); mots.forEach(w => f.set(w, (f.get(w) || 0) + 1)); return { m, f, n: mots.length || 1 }; });
  const df = new Map(); docs.forEach(d => d.f.forEach((_, w) => df.set(w, (df.get(w) || 0) + 1)));
  const N = docs.length || 1, idf = w => Math.log(1 + N / (1 + (df.get(w) || 0)));
  const q = new Map(); motsRecherche(requete).forEach(w => q.set(w, (q.get(w) || 0) + 1));
  const vec = f => { const v = new Map(); let n = 0; f.forEach((c, w) => { const x = (1 + Math.log(c)) * idf(w); v.set(w, x); n += x * x; }); return { v, n: Math.sqrt(n) }; };
  const vq = vec(q);
  const scores = new Map();
  docs.forEach(d => { const vd = vec(d.f); let p = 0; vq.v.forEach((x, w) => { if (vd.v.has(w)) p += x * vd.v.get(w); }); const s = vq.n && vd.n ? p / (vq.n * vd.n) : 0; if (s > 0) scores.set(d.m.id, s); });
  return scores;
}
function messagesDansProfondeur(mois, horsSdid, idDemandeExclue) {
  const limite = mois > 0 ? Math.floor(Date.now() / 1000) - mois * 30.5 * 86400 : 0;
  return messagesBrut.filter(m => (!limite || m.recu >= limite) && (!horsSdid || messageHorsSdid(m)) && !(idDemandeExclue && m.demandes.includes(idDemandeExclue)));
}
async function lancerRechercheIa(requete, mois, etat, horsSdid, idDemandeExclue) {
  const corpus = messagesDansProfondeur(mois, horsSdid, idDemandeExclue);
  if (!corpus.length) return { scores: new Map(), mode: "aucun", nbCorpus: 0, nbNouveaux: 0 };
  const cfg = chargerConfigLlm();
  let mode = "tfidf", raison = "";
  if (llmEstConfigure(cfg)) {
    try {
      const modele = await trouverModeleEmbeddings(cfg);
      if (modele !== modeleEmbeddingsCache) { cacheVecteursMessages = new Map(); modeleEmbeddingsCache = modele; }
      const aCalculer = corpus.filter(m => { const c = cacheVecteursMessages.get(m.id); return !c || c.sig !== signatureTexteMessage(m); });
      for (let i = 0; i < aCalculer.length; i += TAILLE_LOT_EMBEDDINGS) {
        const lot = aCalculer.slice(i, i + TAILLE_LOT_EMBEDDINGS);
        etat("Vectorisation des messages : " + Math.min(i + lot.length, aCalculer.length) + " / " + aCalculer.length + "…");
        const vecs = await calculerEmbeddings(cfg, modele, lot.map(textePourVecteur));
        lot.forEach((m, k) => cacheVecteursMessages.set(m.id, { sig: signatureTexteMessage(m), vec: vecs[k] }));
      }
      const [vq] = await calculerEmbeddings(cfg, modele, [requete.slice(0, MAX_CAR_EMBEDDING + 200)]);
      const scores = new Map();
      corpus.forEach(m => scores.set(m.id, cosinus(vq, cacheVecteursMessages.get(m.id).vec)));
      return { scores, mode: "embeddings", modele, nbCorpus: corpus.length, nbNouveaux: aCalculer.length };
    } catch (e) { raison = e && e.message || String(e); console.error("Recherche IA : embeddings indisponibles, repli TF-IDF :", e); }
  } else raison = "assistant IA non configuré";
  return { scores: scoresTfidf(requete, corpus), mode, raison, nbCorpus: corpus.length, nbNouveaux: 0 };
}
function retenirMeilleursScores(scores) {
  const tri = [...scores.entries()].sort((a, b) => b[1] - a[1]);
  if (!tri.length) return new Map();
  const max = tri[0][1];
  return new Map(tri.filter(([, v]) => v >= max * 0.6).slice(0, MAX_RESULTATS_RECHERCHE_IA));
}
function requeteDepuisDemande(id) {
  const l = lignesEmergence.find(x => x.id === id);
  if (!l) return "";
  return [l.Titre, l.Objet_de_la_demande, l.Synthese_de_la_demande].filter(Boolean).join(" . ");
}

async function ouvrirOngletMessages() {
  if (!messagesCharges) { document.getElementById("corps-messages").innerHTML = "<tr><td colspan='7' class='msg-vide'>Chargement…</td></tr>"; await chargerMessages(); }
  else actualiserMessagesSilencieusement(); // déjà chargé : affichage immédiat, puis mise à jour si la table a changé
  afficherMessages();
}

// --- Mise en forme du message ---
function messageEstHtml(t) { return /<\s*(html|body|div|p|br|table|span|a|img|ul|ol|li|h[1-6]|strong|b|i|blockquote)(\s|>|\/)/i.test(t || ""); }
function messageTexteVersHtml(t) {
  const lignes = String(t || "").replace(/\r\n?/g, "\n").split("\n");
  return lignes.map(l => {
    let h = escapeHtml(l).replace(/(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]])/g, "<a href=\"$1\" target=\"_blank\" rel=\"noopener noreferrer\">$1</a>")
      .replace(/([\w.+-]+@[\w-]+(?:\.[\w-]+)+)/g, (m0, a, off, str) => /href="[^"]*$/.test(str.slice(0, off)) || str.slice(off - 1, off) === ">" ? m0 : "<a href=\"mailto:" + a + "\">" + a + "</a>");
    return /^\s*>/.test(l) ? "<span class='msg-citation'>" + h + "</span>" : h + "\n";
  }).join("");
}
// v0.184 : les demandes non clôturées passent avant les clôturées (propositions de lien et suggestions automatiques).
function estDemandeFermee(l) { return estArchivee(l); }
function preferesOuvertes(liste) { const o = liste.filter(x => !estDemandeFermee(x)); return o.length ? o : liste; }
function optionsDemandesDatalist() {
  return lignesEmergence.slice().sort((a, b) => (estDemandeFermee(a) - estDemandeFermee(b)) || String(a.Titre || "").localeCompare(String(b.Titre || ""), "fr"))
    .map(l => "<option value=\"#" + l.id + " — " + escapeHtml(l.Titre || "") + (estDemandeFermee(l) ? " (clôturée)" : "") + "\"></option>").join("");
}
function demandeDepuisSaisie(v) {
  v = String(v || "").trim(); if (!v) return null;
  const mid = v.match(/^#(\d+)/);
  if (mid) return lignesEmergence.some(l => l.id === Number(mid[1])) ? Number(mid[1]) : null;
  const n = normaliserTexteRecherche(v);
  const ex = lignesEmergence.filter(l => normaliserTexteRecherche(l.Titre) === n);
  if (ex.length === 1) return ex[0].id;
  const part = lignesEmergence.filter(l => normaliserTexteRecherche(l.Titre).includes(n));
  return part.length === 1 ? part[0].id : null;
}
function rendreBlocDemandesMessage() {
  const m = messagesAffiches[indexMessageOuvert];
  const zone = document.getElementById("msg-detail-demandes");
  if (!m) { zone.innerHTML = ""; return; }
  const chips = m.demandes.length ? m.demandes.map(id =>
    "<span class='chip'><span class='chip-texte' data-ouvrir-demande='" + id + "' style='cursor:pointer;' title='Ouvrir la demande'>" + escapeHtml(titreDemande(id)) + "</span>" +
    "<button type='button' class='chip-retirer' data-retirer-demande='" + id + "' title='Supprimer ce lien'>×</button></span>").join("") : "<span style='color:#888;'>Aucune demande liée</span>";
  const sg = m.demandes.length ? { ids: [] } : suggestionDemandesMessage(m);
  const sug = sg.ids.length ? "<div class='msg-sugg'>" + ({ reference: "Référence EMG- citée dans le message : ", fil: "Même fil qu'un message déjà rattaché : ", titre: "Sujet proche du titre : " }[sg.etat] || "Suggestion d'après l'expéditeur : ") + sg.ids.map(id => "<button type='button' class='btn-secondaire' data-lier-demande='" + id + "'>+ " + escapeHtml(titreDemande(id)) + "</button>").join(" ") + "</div>"
    : (sg.etat === "ambigu" ? "<div class='msg-sugg'>Plusieurs demandes possibles pour cet expéditeur : " + sg.candidats.map(id => "<button type='button' class='btn-secondaire' data-lier-demande='" + id + "'>+ " + escapeHtml(titreDemande(id)) + "</button>").join(" ") + "</div>" : "");
  zone.innerHTML = "<div><b>Demandes liées</b> <span class='chips-conteneur' style='display:inline-flex;'>" + chips + "</span></div>" + sug +
    "<div class='ajout-pp-conteneur' style='margin-top:4px;'><input type='text' id='msg-demande-saisie' list='msg-demandes-datalist' placeholder='Lier à une demande (titre ou n°)…'><datalist id='msg-demandes-datalist'>" + optionsDemandesDatalist() + "</datalist><button type='button' id='msg-demande-ajouter' title='Ajouter ce lien'>+</button></div>";
}
function ouvrirMessage(index) {
  const m = messagesAffiches[index];
  if (!m) return;
  indexMessageOuvert = index;
  document.getElementById("msg-detail-sujet").textContent = m.sujet || "(sans sujet)";
  const ligneEnt = (lib, v) => v ? "<div><b>" + lib + "</b>" + escapeHtml(v) + "</div>" : "";
  document.getElementById("msg-detail-entete").innerHTML = ligneEnt("De", m.expediteur) + ligneEnt("À", m.destinataires) + ligneEnt(m.sens === "sortant" ? "Envoyé le" : "Reçu le", dateMessage(m.recu));
  const corps = document.getElementById("msg-detail-corps");
  corps.scrollTop = 0;
  if (messageEstHtml(m.message)) {
    // HTML : affiché dans un cadre isolé (aucun script, aucune connexion externe hors images)
    const doc = "<!doctype html><html><head><meta charset='utf-8'><meta http-equiv='Content-Security-Policy' content=\"default-src 'none'; img-src data: https: cid:; style-src 'unsafe-inline'\">" +
      "<base target='_blank'><style>body{font-family:Segoe UI,Arial,sans-serif;font-size:14px;line-height:1.5;color:#222;margin:0;word-wrap:break-word}img{max-width:100%;height:auto}</style></head><body>" + m.message + "</body></html>";
    corps.innerHTML = "";
    const fr = document.createElement("iframe");
    fr.setAttribute("sandbox", "allow-popups allow-popups-to-escape-sandbox");
    fr.setAttribute("referrerpolicy", "no-referrer");
    fr.srcdoc = doc;
    corps.appendChild(fr);
  } else {
    corps.innerHTML = "<div class='msg-texte'>" + messageTexteVersHtml(m.message) + "</div>";
  }
  rendreBlocDemandesMessage();
  rendreTraitementMessageOuvert();
  document.getElementById("msg-detail-prec").disabled = index <= 0;
  document.getElementById("msg-detail-suiv").disabled = index >= messagesAffiches.length - 1;
  document.getElementById("modale-message-fond").style.display = "flex";
}
(function brancherOngletMessages() {
  const re = () => afficherMessages();
  ["msg-recherche", "msg-date-debut", "msg-date-fin", "msg-sens", "msg-traite", "msg-lien"].forEach(id => { document.getElementById(id).addEventListener("input", re); document.getElementById(id).addEventListener("change", re); });
  // Redimensionnement (poignée) et déplacement (glisser-déposer) des colonnes
  document.querySelectorAll("#table-messages thead .poignee").forEach(poignee => poignee.addEventListener("pointerdown", (e) => {
    const th = poignee.closest("th"), col = th.getAttribute("data-col-msg"), x0 = th.getBoundingClientRect().left;
    e.preventDefault(); e.stopPropagation();
    if (col === derniereColonneMessagesVisible()) return; // colonne élastique : suit la largeur disponible
    try { poignee.setPointerCapture(e.pointerId); } catch (err) { /* ignoré */ }
    th.dataset.enTrainDeRedimensionner = "1"; poignee.classList.add("active-resize");
    th.setAttribute("draggable", "false"); // sinon le navigateur démarre un glisser-déposer et « pointerup » n'arrive jamais
    document.body.style.userSelect = "none"; document.body.style.cursor = "col-resize";
    let termine = false;
    const bouger = (ev) => {
      if (ev.buttons === 0) { fin(ev); return; } // bouton relâché sans évènement de fin : on arrête
      largeursMessages[col] = Math.max(50, Math.round(ev.clientX - x0)); appliquerDispositionMessages();
    };
    const fin = (ev) => {
      if (termine) return; termine = true;
      try { poignee.releasePointerCapture(ev.pointerId); } catch (err) { /* ignoré */ }
      poignee.removeEventListener("pointermove", bouger);
      ["pointerup", "pointercancel", "lostpointercapture"].forEach(n => poignee.removeEventListener(n, fin));
      document.removeEventListener("pointerup", fin);
      poignee.classList.remove("active-resize"); document.body.style.userSelect = ""; document.body.style.cursor = "";
      th.setAttribute("draggable", "true");
      sauvegarderDispositionMessages();
      setTimeout(() => { th.dataset.enTrainDeRedimensionner = "0"; }, 50);
    };
    poignee.addEventListener("pointermove", bouger);
    ["pointerup", "pointercancel", "lostpointercapture"].forEach(n => poignee.addEventListener(n, fin));
    document.addEventListener("pointerup", fin);
  }));
  (function () {
    const ths = document.querySelectorAll("#table-messages thead th[data-col-msg]");
    let deplacee = null;
    const nettoyer = () => ths.forEach(t => t.classList.remove("th-deplace", "th-cible-gauche", "th-cible-droite"));
    ths.forEach(th => {
      th.setAttribute("draggable", "true");
      th.addEventListener("dragstart", (e) => {
        if (th.dataset.enTrainDeRedimensionner === "1" || (e.target && e.target.classList && e.target.classList.contains("poignee"))) { e.preventDefault(); return; }
        deplacee = th.getAttribute("data-col-msg");
        e.dataTransfer.effectAllowed = "move";
        try { e.dataTransfer.setData("text/plain", deplacee); } catch (err) { /* ignoré */ }
        th.classList.add("th-deplace");
      });
      th.addEventListener("dragend", () => { deplacee = null; nettoyer(); });
      th.addEventListener("dragover", (e) => {
        if (!deplacee || deplacee === th.getAttribute("data-col-msg")) return;
        e.preventDefault();
        const r = th.getBoundingClientRect(), gauche = e.clientX < r.left + r.width / 2;
        th.classList.toggle("th-cible-gauche", gauche); th.classList.toggle("th-cible-droite", !gauche);
      });
      th.addEventListener("dragleave", () => th.classList.remove("th-cible-gauche", "th-cible-droite"));
      th.addEventListener("drop", (e) => {
        e.preventDefault();
        const cible = th.getAttribute("data-col-msg");
        if (!deplacee || deplacee === cible) { nettoyer(); return; }
        const r = th.getBoundingClientRect(), avant = e.clientX < r.left + r.width / 2;
        deplacerColonneMessages(deplacee, cible, avant);
        deplacee = null; nettoyer();
      });
    });
  })();
  // ⚙ colonnes (afficher / masquer, réinitialiser) et ✕ dans les en-têtes, comme dans la liste des demandes
  construirePopupColonnesMessages();
  document.getElementById("btn-config-colonnes-messages").addEventListener("click", (e) => {
    e.stopPropagation();
    const pop = document.getElementById("popup-config-colonnes-messages");
    pop.style.display = pop.style.display === "none" ? "block" : "none";
  });
  document.addEventListener("click", (e) => {
    if (!e.target.closest("#conteneur-config-colonnes-messages")) document.getElementById("popup-config-colonnes-messages").style.display = "none";
  });
  document.querySelectorAll("#table-messages thead .icone-masquer-colonne").forEach(ic => ic.addEventListener("click", (e) => {
    e.stopPropagation();
    const col = ic.closest("th").getAttribute("data-col-msg");
    if (colonnesVisiblesMessages.size <= 1) return;
    colonnesVisiblesMessages.delete(col);
    sauvegarderColonnesMasqueesMessages(); afficherMessages(); construirePopupColonnesMessages();
  }));
  // Filtres par colonne : icône 🔎 dans l'en-tête, comme dans la liste des demandes
  const fermerPopupFiltre = () => { const p = document.getElementById("popup-filtre-msg"); if (p) p.remove(); };
  const marquerFiltresActifs = () => document.querySelectorAll("#table-messages [data-filtre-msg-icone]").forEach(ic => ic.classList.toggle("filtre-actif", !!(filtresMessages[ic.getAttribute("data-filtre-msg-icone")] || "").trim()));
  document.querySelectorAll("#table-messages [data-filtre-msg-icone]").forEach(ic => ic.addEventListener("click", (e) => {
    e.stopPropagation();
    const col = ic.getAttribute("data-filtre-msg-icone"), deja = document.getElementById("popup-filtre-msg");
    fermerPopupFiltre();
    if (deja && deja.getAttribute("data-col") === col) return;
    const pop = document.createElement("div");
    pop.id = "popup-filtre-msg"; pop.className = "popup-filtre-msg"; pop.setAttribute("data-col", col);
    pop.innerHTML = "<input type='text' placeholder='Filtrer…'><button type='button' class='btn-secondaire' title='Effacer ce filtre'>✕</button>";
    const r = ic.closest("th").getBoundingClientRect();
    pop.style.top = (r.bottom + 4) + "px"; pop.style.left = Math.max(4, Math.min(r.left, window.innerWidth - 300)) + "px";
    document.body.appendChild(pop);
    const inp = pop.querySelector("input"); inp.value = filtresMessages[col] || ""; inp.focus();
    inp.addEventListener("input", () => { filtresMessages[col] = inp.value; marquerFiltresActifs(); afficherMessages(); });
    inp.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === "Escape") fermerPopupFiltre(); });
    pop.querySelector("button").addEventListener("click", () => { filtresMessages[col] = ""; inp.value = ""; marquerFiltresActifs(); afficherMessages(); inp.focus(); });
    pop.addEventListener("click", (ev) => ev.stopPropagation());
  }));
  document.addEventListener("click", (e) => { if (!e.target.closest("#popup-filtre-msg")) fermerPopupFiltre(); });
  document.getElementById("msg-reinit").addEventListener("click", () => {
    ["msg-recherche", "msg-date-debut", "msg-date-fin", "msg-sens", "msg-traite", "msg-lien"].forEach(id => { document.getElementById(id).value = ""; });
    filtresMessages = {};
    marquerFiltresActifs();
    afficherMessages();
  });
  document.getElementById("msg-actualiser").addEventListener("click", async () => { await chargerMessages(); afficherMessages(); });
  document.querySelectorAll("#table-messages th[data-col-msg]").forEach(th => th.addEventListener("click", (e) => {
    if (th.dataset.enTrainDeRedimensionner === "1" || e.target.closest("[data-filtre-msg-icone], .icone-masquer-colonne")) return;
    const c = th.getAttribute("data-col-msg");
    if (triMessages.col === c) triMessages.sens = triMessages.sens === "asc" ? "desc" : "asc"; else triMessages = { col: c, sens: c === "Recu" ? "desc" : "asc" };
    afficherMessages();
  }));
  document.getElementById("corps-messages").addEventListener("click", async (e) => {
    const tr = e.target.closest("tr[data-msg-index]");
    if (!tr) return;
    const m = messagesAffiches[parseInt(tr.getAttribute("data-msg-index"), 10)];
    if (e.target.closest(".msg-case")) { // case à cocher : sélection (Maj + clic = plage)
      const i = parseInt(tr.getAttribute("data-msg-index"), 10), coche = e.target.checked;
      if (e.shiftKey && msgDerniereCase >= 0) {
        const [a, b] = [Math.min(i, msgDerniereCase), Math.max(i, msgDerniereCase)];
        for (let k = a; k <= b; k++) { if (coche) msgSelection.add(messagesAffiches[k].id); else msgSelection.delete(messagesAffiches[k].id); }
      } else if (coche) msgSelection.add(m.id); else msgSelection.delete(m.id);
      msgDerniereCase = i;
      afficherMessages();
      return;
    }
    if (e.target.closest(".msg-traite-btn")) { // ○ / ✔ : change l'état traité / non traité
      if (m && await basculerTraiteMessage(m.id)) { afficherMessages(); rafraichirApresTraitement(); }
      return;
    }
    if (e.target.closest(".msg-corbeille")) { // 🗑 à gauche de la ligne : suppression directe
      if (m && await supprimerMessage(m.id)) {
        afficherMessages();
        if (document.getElementById("fiche-messages")) rafraichirOngletMessagesFiche();
        else if (ligneSelectionneeId != null && document.getElementById("rida-tbody")) insererMessagesDansRida(messagesBrut.filter(x => x.demandes.includes(ligneSelectionneeId)));
      }
      return;
    }
    ouvrirMessage(parseInt(tr.getAttribute("data-msg-index"), 10));
  });
  const fond = document.getElementById("modale-message-fond");
  const fermer = () => { fond.style.display = "none"; document.getElementById("msg-detail-corps").innerHTML = ""; };
  document.getElementById("msg-detail-fermer").addEventListener("click", fermer);
  const zoneDem = document.getElementById("msg-detail-demandes");
  const idMsgCourant = () => { const m = messagesAffiches[indexMessageOuvert]; return m ? m.id : null; };
  const ajouterDepuisSaisie = async () => {
    const champ = document.getElementById("msg-demande-saisie"), id = demandeDepuisSaisie(champ.value);
    if (!id) { champ.setCustomValidity && champ.setCustomValidity(""); champ.style.outline = "2px solid #c8472b"; return; }
    await modifierLiensMessage(idMsgCourant(), l => l.concat(id));
  };
  zoneDem.addEventListener("click", async (e) => {
    const r = e.target.closest("[data-retirer-demande]"), l = e.target.closest("[data-lier-demande]"), o = e.target.closest("[data-ouvrir-demande]");
    if (r) await modifierLiensMessage(idMsgCourant(), a => a.filter(x => x !== Number(r.getAttribute("data-retirer-demande"))));
    else if (l) await modifierLiensMessage(idMsgCourant(), a => a.concat(Number(l.getAttribute("data-lier-demande"))));
    else if (o) { fond.style.display = "none"; basculerVue("demandes"); selectionnerLigne(Number(o.getAttribute("data-ouvrir-demande"))); }
    else if (e.target.id === "msg-demande-ajouter") await ajouterDepuisSaisie();
  });
  zoneDem.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.id === "msg-demande-saisie") ajouterDepuisSaisie(); });
  zoneDem.addEventListener("change", (e) => { if (e.target.id === "msg-demande-saisie" && demandeDepuisSaisie(e.target.value) && /^#\d+ — /.test(e.target.value)) ajouterDepuisSaisie(); });
  document.getElementById("msg-mapping-auto").addEventListener("click", async () => {
    if (!colonneDemandesMessagesPresente) { alert("La colonne « Demandes » n'existe pas dans " + TABLE_MESSAGES + " : lancez l'outil de migration de structure."); return; }
    const aLier = messagesBrut.filter(m => !m.demandes.length).map(m => ({ m, sg: suggestionDemandesMessage(m) })).filter(x => x.sg.ids.length);
    if (!aLier.length) { alert("Aucun message sans demande ne peut être rattaché automatiquement (expéditeur inconnu des acteurs, ou plusieurs demandes possibles)."); return; }
    if (!window.confirm(aLier.length + " message(s) sans demande vont être rattachés selon, dans l'ordre : la référence EMG-xxxx, le fil de discussion, la proximité du sujet avec un titre de demande, puis les demandeurs / porteurs / parties prenantes (et leur organisation) ; les cas ambigus ne sont pas rattachés.\nLes messages déjà rattachés ne sont pas modifiés. Continuer ?")) return;
    await grist.docApi.applyUserActions(aLier.map(x => ["UpdateRecord", TABLE_MESSAGES, x.m.id, { Demandes: ["L"].concat(x.sg.ids) }]));
    aLier.forEach(x => { x.m.demandes = x.sg.ids.slice(); });
    rafraichirApresChangementLiens();
  });
  fond.addEventListener("mousedown", (e) => { if (e.target === fond) fermer(); });
  document.getElementById("msg-detail-traitement").addEventListener("click", async (e) => {
    if (!e.target.closest("#msg-detail-traite")) return;
    const m = messagesAffiches[indexMessageOuvert];
    if (m && await basculerTraiteMessage(m.id)) { rendreTraitementMessageOuvert(); afficherMessages(); if (ligneSelectionneeId != null && document.getElementById("fiche-messages")) rafraichirOngletMessagesFiche(); }
  });
  document.getElementById("msg-detail-supprimer").addEventListener("click", async () => {
    const m = messagesAffiches[indexMessageOuvert];
    if (!m) return;
    const faite = await supprimerMessage(m.id);
    if (!faite) return;
    const idx = indexMessageOuvert;
    afficherMessages();
    if (document.getElementById("fiche-messages")) rafraichirOngletMessagesFiche();
    else if (ligneSelectionneeId != null && document.getElementById("rida-tbody")) insererMessagesDansRida(messagesBrut.filter(x => x.demandes.includes(ligneSelectionneeId)));
    // la liste affichée (filtrée dans l'onglet, ou liée à la fiche) peut avoir changé : on passe au message suivant s'il existe, sinon on ferme
    messagesAffiches = messagesAffiches.filter(x => x.id !== m.id);
    if (messagesAffiches.length) ouvrirMessage(Math.min(idx, messagesAffiches.length - 1)); else fermer();
  });
  document.getElementById("msg-detail-prec").addEventListener("click", () => ouvrirMessage(indexMessageOuvert - 1));
  document.getElementById("msg-detail-suiv").addEventListener("click", () => ouvrirMessage(indexMessageOuvert + 1));
  document.addEventListener("keydown", (e) => {
    if (fond.style.display === "none") return;
    if (e.key === "Escape") fermer();
    else if (e.key === "ArrowLeft" && indexMessageOuvert > 0) ouvrirMessage(indexMessageOuvert - 1);
    else if (e.key === "ArrowRight" && indexMessageOuvert < messagesAffiches.length - 1) ouvrirMessage(indexMessageOuvert + 1);
  });
})();

// --- Fiche : onglet « Messages » (messages liés à la demande ; ajout / suppression de liens) ---
async function rafraichirOngletMessagesFiche() {
  const zone = document.getElementById("fiche-messages"), btn = document.getElementById("tab-btn-messages-fiche");
  if (!zone) return;
  const idDemande = ligneSelectionneeId;
  if (!messagesCharges && !messagesErreur) { zone.innerHTML = "<div class='msg-vide'>Chargement…</div>"; await chargerMessages(); }
  if (idDemande !== ligneSelectionneeId || !document.getElementById("fiche-messages")) return; // fiche changée entre-temps
  if (messagesErreur) { zone.innerHTML = "<div class='msg-vide'>" + escapeHtml(messagesErreur) + "</div>"; return; }
  const lies = messagesBrut.filter(m => m.demandes.includes(idDemande)).sort((a, b) => b.recu - a.recu);
  insererMessagesDansRida(lies);
  if (btn) btn.textContent = "Messages" + (lies.length ? " (" + lies.length + ")" : "");
  const lignes = lies.map(m =>
    "<tr data-msg-id='" + m.id + "'><td>" + escapeHtml(dateMessage(m.recu)) + "</td><td title=\"" + escapeHtml(m.sens === "sortant" ? m.destinataires : m.expediteur) + "\">" + (m.sens === "sortant" ? "↑ à " + escapeHtml(m.destinataires) : "↓ " + escapeHtml(m.expediteur)) + "</td>" +
    "<td title=\"" + escapeHtml(m.sujet) + "\">" + escapeHtml(m.sujet || "(sans sujet)") + "</td>" +
    "<td class='msg-fiche-actions'>" + boutonTraiteHtml(m) + "<button type='button' class='btn-fiche-msg-delier' data-msg-id='" + m.id + "' title='Supprimer le lien entre ce message et la demande'>✕</button></td></tr>").join("");
  const dejaLies = new Set(lies.map(m => m.id));
  const options = messagesBrut.filter(m => !dejaLies.has(m.id)).sort((a, b) => b.recu - a.recu)
    .map(m => "<option value=\"#" + m.id + " — " + escapeHtml(dateMessage(m.recu) + " · " + (m.expediteur || "?") + " · " + (m.sujet || "(sans sujet)")) + "\"></option>").join("");
  zone.innerHTML = (lies.length ? "<table class='tableau-fiche msg-fiche-table'><thead><tr><th style='width:100px;'>Date</th><th style='width:30%;'>Correspondant</th><th>Sujet</th><th style='width:64px;'></th></tr></thead><tbody>" + lignes + "</tbody></table>"
    : "<div class='msg-vide' style='text-align:left;'>Aucun message lié à cette demande.</div>") +
    "<div class='ajout-pp-conteneur' style='margin-top:8px;'><input type='text' id='fiche-msg-saisie' list='fiche-msg-datalist' placeholder='Lier un message (tapez l&#39;expéditeur, le sujet ou la date)…' style='min-width:340px;'><datalist id='fiche-msg-datalist'>" + options + "</datalist><button type='button' id='fiche-msg-ajouter' title='Lier ce message à la demande'>+</button></div>" +
    "<div class='modale-msg' id='fiche-msg-info'></div>" + htmlRechercheAvanceeFiche(idDemande);
}
// --- Fiche > Messages > 🔬 Recherche avancée : messages (non encore liés) proches de la demande, par corrélation IA ---
let rechercheFiche = { idDemande: null, ouvert: false, horsSdid: true, mois: 2, requete: "", resultats: null, etat: "", enCours: false };
function etatRechercheFiche(idDemande) {
  if (rechercheFiche.idDemande !== idDemande) rechercheFiche = { idDemande, ouvert: false, horsSdid: true, mois: 2, requete: requeteDepuisDemande(idDemande), resultats: null, etat: "", enCours: false };
  return rechercheFiche;
}
function htmlRechercheAvanceeFiche(idDemande) {
  const r = etatRechercheFiche(idDemande);
  let h = "<div style='margin-top:10px;'><button type='button' id='fiche-msg-avance-ouvrir' class='btn-secondaire' title='Retrouver des messages liés à cette demande : hors SDID, corrélation IA avec son objet'>🔬 Recherche avancée" + (r.ouvert ? " ▲" : " ▼") + "</button></div>";
  if (!r.ouvert) return h;
  h += "<div class='msg-avance' id='fiche-msg-avance' style='display:flex;'>" +
    "<label class='msg-avance-ligne'><input type='checkbox' id='fiche-msg-avance-hors-sdid'" + (r.horsSdid ? " checked" : "") + "> Uniquement les messages échangés avec des personnes hors SDID</label>" +
    "<div class='msg-avance-ligne'><select id='fiche-msg-avance-profondeur' title='Profondeur de recherche dans le temps'>" +
    [[1, "1 mois"], [2, "2 mois"], [6, "6 mois"], [0, "Tout"]].map(([v, l]) => "<option value='" + v + "'" + (r.mois === v ? " selected" : "") + ">" + l + "</option>").join("") + "</select>" +
    "<button type='button' id='fiche-msg-avance-chercher' class='btn-secondaire'" + (r.enCours ? " disabled" : "") + ">Rechercher (corrélation IA)</button></div>" +
    "<textarea id='fiche-msg-avance-requete' rows='2' placeholder='Objet de la demande ou texte libre à rapprocher du sujet et du corps des messages…'>" + escapeHtml(r.requete) + "</textarea>" +
    "<div class='msg-avance-etat' id='fiche-msg-avance-etat'>" + escapeHtml(r.etat) + "</div>";
  if (r.resultats) {
    const lignes = r.resultats.filter(x => { const m = messagesBrut.find(y => y.id === x.id); return m && !m.demandes.includes(idDemande); }).map(x => {
      const m = messagesBrut.find(y => y.id === x.id);
      return "<tr data-msg-id='" + m.id + "' class='ligne-resultat-avance'><td>" + escapeHtml(dateMessage(m.recu)) + "</td><td><span class='msg-score' title='Proximité avec la recherche'>" + Math.round(x.score * 100) + " %</span></td>" +
        "<td title=\"" + escapeHtml(m.sens === "sortant" ? m.destinataires : m.expediteur) + "\">" + (m.sens === "sortant" ? "↑ à " : "↓ de ") + escapeHtml(m.sens === "sortant" ? m.destinataires : m.expediteur) + "</td>" +
        "<td title=\"" + escapeHtml(m.sujet) + "\">" + escapeHtml(m.sujet || "(sans sujet)") + "</td>" +
        "<td class='msg-fiche-actions'><button type='button' class='btn-fiche-msg-lier' data-msg-id='" + m.id + "' title='Lier ce message à la demande'>+ Lier</button></td></tr>";
    }).join("");
    h += lignes ? "<table class='tableau-fiche msg-fiche-table'><thead><tr><th style='width:100px;'>Date</th><th style='width:60px;'>Score</th><th style='width:30%;'>Correspondant</th><th>Sujet</th><th style='width:70px;'></th></tr></thead><tbody>" + lignes + "</tbody></table>"
      : "<div class='msg-vide' style='text-align:left;'>Aucun message trouvé.</div>";
  }
  return h + "</div>";
}
document.getElementById("fiche-container").addEventListener("click", async (e) => {
  if (e.target.closest("#fiche-msg-avance-ouvrir")) { const r = etatRechercheFiche(ligneSelectionneeId); r.ouvert = !r.ouvert; rafraichirOngletMessagesFiche(); return; }
  const lier = e.target.closest(".btn-fiche-msg-lier");
  if (lier) { e.stopPropagation(); const idDemande = ligneSelectionneeId; await modifierLiensMessage(Number(lier.getAttribute("data-msg-id")), l => l.includes(idDemande) ? l : l.concat(idDemande)); return; }
  const ligneRes = e.target.closest(".ligne-resultat-avance");
  if (ligneRes) {
    const r = etatRechercheFiche(ligneSelectionneeId);
    messagesAffiches = (r.resultats || []).map(x => messagesBrut.find(y => y.id === x.id)).filter(Boolean);
    ouvrirMessage(messagesAffiches.findIndex(x => x.id === Number(ligneRes.getAttribute("data-msg-id"))));
    return;
  }
  if (e.target.id === "fiche-msg-avance-chercher") {
    const idDemande = ligneSelectionneeId, r = etatRechercheFiche(idDemande);
    r.requete = document.getElementById("fiche-msg-avance-requete").value.trim();
    r.mois = parseInt(document.getElementById("fiche-msg-avance-profondeur").value, 10) || 0;
    r.horsSdid = document.getElementById("fiche-msg-avance-hors-sdid").checked;
    if (r.requete.length < 3) { r.etat = "Saisir une requête."; rafraichirOngletMessagesFiche(); return; }
    r.enCours = true; r.etat = "Recherche…";
    const majEtat = (t) => { r.etat = t; const el = document.getElementById("fiche-msg-avance-etat"); if (el && rechercheFiche === r) el.textContent = t; };
    document.getElementById("fiche-msg-avance-chercher").disabled = true;
    try {
      const res = await lancerRechercheIa(r.requete, r.mois, majEtat, r.horsSdid, idDemande);
      r.resultats = [...retenirMeilleursScores(res.scores).entries()].map(([id, score]) => ({ id, score })).sort((a, b) => b.score - a.score);
      r.etat = r.resultats.length + " message(s) trouvé(s) sur " + res.nbCorpus + " analysé(s) · " +
        (res.mode === "embeddings" ? "IA (embeddings " + res.modele + ", " + res.nbNouveaux + " nouveau(x) vectorisé(s), gardés en mémoire pour la session)" :
          "mots-clés locaux (TF-IDF)" + (res.raison ? " — embeddings indisponibles : " + res.raison : ""));
    } catch (err) { r.etat = "Erreur : " + (err && err.message || err); } finally { r.enCours = false; }
    if (rechercheFiche === r && document.getElementById("fiche-messages") && idDemande === ligneSelectionneeId) rafraichirOngletMessagesFiche();
  }
});
document.getElementById("fiche-container").addEventListener("change", (e) => {
  if (e.target.id === "fiche-msg-avance-hors-sdid") { const r = etatRechercheFiche(ligneSelectionneeId); r.horsSdid = e.target.checked; r.resultats = null; r.etat = "Filtre modifié : relancer la recherche."; rafraichirOngletMessagesFiche(); }
  if (e.target.id === "fiche-msg-avance-profondeur") { const r = etatRechercheFiche(ligneSelectionneeId); r.mois = parseInt(e.target.value, 10) || 0; }
  if (e.target.id === "fiche-msg-avance-requete") { etatRechercheFiche(ligneSelectionneeId).requete = e.target.value; }
});
document.getElementById("fiche-container").addEventListener("click", async (e) => {
  const ouvrir = e.target.closest(".msg-fiche-table tbody tr");
  const delier = e.target.closest(".btn-fiche-msg-delier");
  const traiteBtn = e.target.closest(".msg-traite-btn");
  if (traiteBtn) {
    e.stopPropagation();
    if (await basculerTraiteMessage(Number(traiteBtn.getAttribute("data-msg-id")))) { afficherMessages(); rafraichirApresTraitement(); }
    return;
  }
  if (delier) {
    e.stopPropagation();
    const id = Number(delier.getAttribute("data-msg-id")), idDemande = ligneSelectionneeId;
    await modifierLiensMessage(id, l => l.filter(x => x !== idDemande));
    return;
  }
  if (e.target.id === "fiche-msg-ajouter") {
    const champ = document.getElementById("fiche-msg-saisie"), v = champ.value.trim(), mid = v.match(/^#(\d+)/);
    let m = mid ? messagesBrut.find(x => x.id === Number(mid[1])) : null;
    if (!m && v) { const n = normaliserTexteRecherche(v), c = messagesBrut.filter(x => normaliserTexteRecherche(x.expediteur + " " + x.sujet).includes(n)); if (c.length === 1) m = c[0]; }
    if (!m) { document.getElementById("fiche-msg-info").className = "modale-msg erreur"; document.getElementById("fiche-msg-info").textContent = "Choisissez un message dans la liste proposée."; return; }
    const idDemande = ligneSelectionneeId;
    await modifierLiensMessage(m.id, l => l.concat(idDemande));
    return;
  }
  if (ouvrir) {
    const m = messagesBrut.find(x => x.id === Number(ouvrir.getAttribute("data-msg-id")));
    if (!m) return;
    messagesAffiches = messagesBrut.filter(x => x.demandes.includes(ligneSelectionneeId)).sort((a, b) => b.recu - a.recu);
    ouvrirMessage(messagesAffiches.findIndex(x => x.id === m.id));
  }
});
document.getElementById("fiche-container").addEventListener("change", (e) => {
  if (e.target.id === "fiche-msg-saisie" && /^#\d+ — /.test(e.target.value)) document.getElementById("fiche-msg-ajouter").click();
});

// --- Fiche : messages liés affichés comme lignes d'information (non éditables) dans le tableau RIDA ---
function nomCourtMessage(texte) {
  const t = String(texte || "").trim();
  const sansMail = t.replace(/\s*<[^>]*>/g, "").replace(/^["']|["']$/g, "").trim();
  return sansMail || t;
}
function insererMessagesDansRida(lies) {
  const tbody = document.getElementById("rida-tbody");
  if (!tbody) return;
  tbody.querySelectorAll("tr.rida-message, tr.rida-separateur-msg").forEach(tr => tr.remove());
  const trie = triRidaColonne === "Pour_le";
  const croissant = !trie || triRidaSens === "asc";
  const dateLigne = (tr) => { const r = ridaToutes.find(x => x.id === Number(tr.getAttribute("data-rida-id"))); return r ? (Number(r.Pour_le) || 0) : 0; };
  const messages = lies.slice().sort((a, b) => croissant ? a.recu - b.recu : b.recu - a.recu);
  // Les messages sont du « réalisé » : s'il n'y a pas encore de liseré mais des lignes à faire, on le crée avant la 1re d'entre elles.
  const decroit = trie && triRidaSens === "desc";
  if (messages.length && !tbody.querySelector("tr.rida-separateur")) {
    const lignesRida = [...tbody.querySelectorAll("tr[data-rida-id]")];
    const premiereAFaire = lignesRida.find(tr => { const r = ridaToutes.find(x => x.id === Number(tr.getAttribute("data-rida-id"))); return r && !(r.Fait_le || r.RIDA === "I"); });
    if (premiereAFaire) {
      const sep = document.createElement("tr");
      sep.className = "rida-separateur rida-separateur-msg"; sep.setAttribute("aria-hidden", "true");
      sep.innerHTML = "<td colspan='8'><span>" + (decroit ? "▼ réalisé" : "▼ à faire") + "</span></td>";
      if (decroit) tbody.appendChild(sep); else tbody.insertBefore(sep, lignesRida[0]); // tout est « à faire » : liseré avant (croissant) ou après (décroissant)
    }
  }
  const separateur = tbody.querySelector("tr.rida-separateur");
  messages.forEach(m => {
    const tr = document.createElement("tr");
    tr.className = "rida-message " + (m.sens === "sortant" ? "rida-message-sortant" : "rida-message-entrant");
    tr.setAttribute("data-msg-id", m.id);
    tr.title = (m.sens === "sortant" ? "Message envoyé" : "Message reçu") + " — cliquer pour lire le contenu (ligne non modifiable)";
    const d = escapeHtml(dateMessage(m.recu));
    const correspondant = m.sens === "sortant" ? nomCourtMessage(m.destinataires) || "(destinataire inconnu)" : nomCourtMessage(m.expediteur) || "(expéditeur inconnu)";
    tr.innerHTML = "<td><span class='rida-message-type'>✉</span></td>" +
      "<td class='rida-message-porteur'><span class='rida-message-sens'>" + (m.sens === "sortant" ? "↑ envoyé" : "↓ reçu") + "</span></td><td></td>" +
      "<td>" + d + "</td><td></td><td></td>" +
      "<td class='rida-message-desc'><div class='rida-message-sujet'>" + escapeHtml(m.sujet || "(sans objet)") + "</div>" +
      "<div class='rida-message-meta'>" + (m.sens === "sortant" ? "à " : "de ") + escapeHtml(correspondant) + "</div></td>" +
      "<td class='rida-message-lire'>Lire ›</td>";
    // position : parmi le réalisé (avant le liseré « à faire »), selon la date « Pour le » (ordre courant du tableau)
    // croissant : le réalisé est avant le liseré ; décroissant : après le liseré (jusqu'à la fin du tableau)
    let ref = null;
    for (let ligne = decroit && separateur ? separateur.nextElementSibling : tbody.firstElementChild; ligne && ligne !== separateur; ligne = ligne.nextElementSibling) {
      if (!ligne.hasAttribute("data-rida-id")) continue;
      const dl = dateLigne(ligne);
      if (trie && (croissant ? dl > m.recu : dl < m.recu)) { ref = ligne; break; }
    }
    if (ref) tbody.insertBefore(tr, ref); else if (decroit) tbody.appendChild(tr); else tbody.insertBefore(tr, separateur);
  });
}
document.getElementById("fiche-container").addEventListener("click", (e) => {
  const tr = e.target.closest("tr.rida-message");
  if (!tr) return;
  const lies = messagesBrut.filter(x => x.demandes.includes(ligneSelectionneeId)).sort((a, b) => b.recu - a.recu);
  messagesAffiches = lies;
  ouvrirMessage(lies.findIndex(x => x.id === Number(tr.getAttribute("data-msg-id"))));
});




// ===================== États des demandes (v0.250) : colonne « État » de la liste =====================
// Icônes configurables (⚙ Paramètres → États, clé « etats_demandes » : { id, icone, libelle, statut }). Un état lié à un statut
// s'affiche automatiquement quand la demande a ce statut ; un état sans statut est posé à la main (clic sur la cellule), dans la
// colonne Choice List « Etats » de la table Emergence (créée au premier usage). Libellés et icônes sont inclus dans la recherche globale.
const PARAM_ETATS = "etats_demandes", COLONNE_ETATS = "Etats";
// v0.254 : « Action du demandeur / du porteur en cours » ne dépend plus du statut mais des lignes RIDA de type Action non closes (en retard ou non).
const STATUT_ACTION_DEMANDEUR = "@rida:demandeur", STATUT_ACTION_PORTEUR = "@rida:porteur";
const STATUT_RETARD = "@rida:retard";
const LIBELLES_LIENS_RIDA = { "@rida:demandeur": "Action RIDA ouverte du demandeur", "@rida:porteur": "Action RIDA ouverte du porteur", "@rida:retard": "Action RIDA ouverte en retard (échéance dépassée)" };
const LIENS_RIDA_ANCIENS = { "Action du demandeur en cours": "@rida:demandeur", "Action du porteur en cours": "@rida:porteur" };
let cacheActionsEtats = { rida: null, acteurs: null, lignes: null, map: null };
// Équipe SDID (v0.255) : organisation contenant « SDID », ou acteur lié à une demande comme porteur (Emergence_Porteurs), ou nommé dans le champ Porteurs d'une demande.
let cacheEquipeSdid = { acteurs: null, lignes: null, ids: null };
function equipeSdidIds() {
  const c = cacheEquipeSdid; if (c.acteurs === acteursParId && c.lignes === lignesEmergence) return c.ids;
  const porteursTxt = lignesEmergence.map(l => normaliserTexteRecherche(String(l.Porteurs || ""))).filter(Boolean).join(" | "), ids = new Set();
  Object.keys(acteursParId).forEach(k => {
    const a = acteursParId[k], nom = normaliserTexteRecherche(a.Nom_et_Prenom || "");
    if (acteurInterne(k) || refListVersIds(a.Emergence_Porteurs).length || /\(sdid\)/i.test(String(a.Complet || "")) || (nom.length > 4 && porteursTxt.indexOf(nom) !== -1)) ids.add(Number(k));
  });
  cacheEquipeSdid = { acteurs: acteursParId, lignes: lignesEmergence, ids: ids }; return ids;
}
function coteActionRida(r, ligne) {
  const equipe = equipeSdidIds(), ids = refListVersIds(r.Porteur).filter(id => acteursParId[id]);
  if (ids.length) { const interne = ids.some(id => equipe.has(Number(id))), externe = ids.some(id => !equipe.has(Number(id))); return { porteur: interne, demandeur: externe }; }
  // Porteur saisi en texte libre : on cherche les acteurs nommés ; sans correspondance, l'action est comptée côté porteur (équipe).
  const t = normaliserTexteRecherche(typeof r.Porteur === "string" ? r.Porteur : ""); if (!t) return { porteur: false, demandeur: false };
  let porteur = /sdid/.test(t), demandeur = false;
  const dem = normaliserTexteRecherche(personnesTexte(ligne && ligne.Sponsor));
  if (dem && (t === dem || dem.indexOf(t) !== -1 || t.indexOf(dem) !== -1)) demandeur = true;
  Object.keys(acteursParId).forEach(k => {
    const nom = normaliserTexteRecherche(acteursParId[k].Nom_et_Prenom || ""); if (nom.length < 4 || t.indexOf(nom) === -1) return;
    if (equipe.has(Number(k))) porteur = true; else demandeur = true;
  });
  if (!porteur && !demandeur) porteur = true;
  return { porteur: porteur, demandeur: demandeur };
}
function actionsOuvertesParDemande() {
  const c = cacheActionsEtats;
  if (c.rida === ridaToutes && c.acteurs === acteursParId && c.lignes === lignesEmergence) return c.map;
  const parId = new Map(lignesEmergence.map(l => [l.id, l])), map = new Map();
  ridaToutes.forEach(r => {
    if (r.RIDA !== "A" || r.Fait_le) return;
    const id = idDepuisRef(r.ID2), cote = coteActionRida(r, parId.get(id)), enRetard = classeUrgenceAction(r) === "action-retard";
    if (!cote.porteur && !cote.demandeur && !enRetard) return;
    const e = map.get(id) || { porteur: false, demandeur: false, retard: false, nbP: 0, nbD: 0 };
    if (enRetard) e.retard = true;
    if (cote.porteur) { e.porteur = true; e.nbP++; } if (cote.demandeur) { e.demandeur = true; e.nbD++; }
    map.set(id, e);
  });
  cacheActionsEtats = { rida: ridaToutes, acteurs: acteursParId, lignes: lignesEmergence, map: map };
  return map;
}
function etatAutoActif(d, l) {
  if (!d.statut) return false;
  if (d.statut.charAt(0) === "@") { const e = actionsOuvertesParDemande().get(l.id); return !!e && !!e[d.statut.slice(6)]; }
  return l.Statut === d.statut;
}
function libelleLienEtat(statut) { return LIBELLES_LIENS_RIDA[statut] || ("statut « " + statut + " »"); }
const ETAT_RETARD = { id: "retard", icone: "⏰", libelle: "Action en retard", statut: STATUT_RETARD };
const ETATS_DEFAUT = [
  { id: "action-demandeur", icone: "⏳", libelle: "Action demandeur en cours", statut: STATUT_ACTION_DEMANDEUR },
  { id: "action-porteur", icone: "⚠️", libelle: "Action porteur en cours", statut: STATUT_ACTION_PORTEUR },
  { id: "arbitrage", icone: "❓", libelle: "Demande d'arbitrage", statut: "" },
  ETAT_RETARD
];
function etatsDefinis() {
  const l = lireParametreJson(PARAM_ETATS, null), src = Array.isArray(l) ? l : ETATS_DEFAUT;
  const avecRetard = src.some(e => e && e.id === "retard") ? src : src.concat([ETAT_RETARD]);
  return avecRetard.filter(e => e && e.id).map(e => ({ id: String(e.id), icone: String(e.icone || ""), libelle: String(e.libelle || ""), statut: (e.id === "retard" ? STATUT_RETARD : e.id === "action-demandeur" ? STATUT_ACTION_DEMANDEUR : e.id === "action-porteur" ? STATUT_ACTION_PORTEUR : (LIENS_RIDA_ANCIENS[String(e.statut || "")] || String(e.statut || ""))) }));
}
function etatsManuelsIds(l) { return typologiesDeValeur(l && l[COLONNE_ETATS]); }
function etatsDeLigne(l) {
  const man = new Set(etatsManuelsIds(l));
  return etatsDefinis().map(d => { const auto = etatAutoActif(d, l), manuel = !d.statut && man.has(d.id); return (auto || manuel) ? Object.assign({}, d, { auto, manuel }) : null; }).filter(Boolean);
}
function celluleEtatHtml(l) {
  const e = etatsDeLigne(l), titre = e.length ? e.map(x => x.icone + " " + x.libelle + (x.auto ? " (selon le statut)" : "")).join("\n") : "Aucun état";
  return "<td class='cellule-etat cellule-liste-editable' data-edit='etat' title=\"" + escapeHtml(titre + "\n(cliquer pour modifier)") + "\"><span class='texte-cellule-edit'>" +
    (e.length ? e.map(x => "<span class='etat-icone" + (x.auto ? " etat-auto" : "") + "' data-etat-id=\"" + escapeHtml(x.id) + "\">" + escapeHtml(x.icone || "•") + "</span>").join("") : "<span style='color:#bbb;'>—</span>") + "</span></td>";
}
function etatsApercuHtml(d) {
  const e = etatsDeLigne(d); if (!e.length) return "";
  return "<span class='ap-etats' title=\"" + escapeHtml(e.map(x => x.icone + " " + x.libelle).join("\n")) + "\">" + e.map(x => escapeHtml(x.icone || "•")).join(" ") + "</span>";
}
function fermerPopupEtats() { document.querySelectorAll(".popup-etats").forEach(p => p.remove()); }
function ouvrirPopupEtats(ancre, ligneId) {
  fermerPopupEtats(); fermerPopupListe();
  const ligne = lignesEmergence.find(l => l.id === ligneId); if (!ligne) return;
  const defs = etatsDefinis(), man = new Set(etatsManuelsIds(ligne));
  const popup = document.createElement("div"); popup.className = "popup-typologie popup-etats";
  popup.innerHTML = defs.length ? defs.filter(d => !d.statut).map(d => {
    const auto = etatAutoActif(d, ligne);
    return "<label title=\"" + (d.statut ? "Automatique : " + escapeHtml(libelleLienEtat(d.statut)) : "État manuel") + "\"><input type='checkbox' value=\"" + escapeHtml(d.id) + "\"" + (auto || (!d.statut && man.has(d.id)) ? " checked" : "") + (d.statut ? " disabled" : "") + ">" +
      escapeHtml(d.icone) + " " + escapeHtml(d.libelle) + (d.statut ? " <span style='color:#888;font-size:11px;'>(automatique : " + escapeHtml(libelleLienEtat(d.statut)) + (auto ? " : actif" : "") + ")</span>" : "") + "</label>";
  }).join("") + (() => { const e = actionsOuvertesParDemande().get(ligne.id); return "<div class='popup-typologie-note'>Actions RIDA ouvertes détectées : porteur " + (e ? e.nbP : 0) + " · demandeur " + (e ? e.nbD : 0) + "</div>"; })() : "<div class='popup-typologie-note'>Aucun état défini : ⚙ Paramètres → États.</div>";
  document.body.appendChild(popup);
  const r = ancre.getBoundingClientRect(), l = popup.offsetWidth, h = popup.offsetHeight;
  popup.style.left = Math.max(4, Math.min(r.left, window.innerWidth - l - 8)) + "px";
  popup.style.top = (r.bottom + 4 + h > window.innerHeight - 8 ? Math.max(4, r.top - h - 4) : r.bottom + 4) + "px";
  popup.addEventListener("change", async () => {
    const ids = [...popup.querySelectorAll("input:checked:not(:disabled)")].map(i => i.value);
    const actions = [];
    if (!(COLONNE_ETATS in (lignesEmergence[0] || {}))) actions.push(["AddColumn", TABLE_PRINCIPALE, COLONNE_ETATS, { type: "ChoiceList", label: "États", isFormula: false }]);
    actions.push(["UpdateRecord", TABLE_PRINCIPALE, ligneId, { [COLONNE_ETATS]: ids.length ? ["L"].concat(ids) : null }]);
    try { await appliquerActions(actions); await rechargerEmergenceEtRafraichir(ligneId === ligneSelectionneeId ? ligneId : null); }
    catch (err) { alert("Erreur lors de l'enregistrement de l'état : " + err.message); }
  });
  const fermer = (e) => {
    if (e.type === "keydown" ? e.key === "Escape" : !popup.contains(e.target) && e.target !== ancre) {
      fermerPopupEtats(); document.removeEventListener("mousedown", fermer, true); document.removeEventListener("keydown", fermer, true);
    }
  };
  setTimeout(() => { document.addEventListener("mousedown", fermer, true); document.addEventListener("keydown", fermer, true); }, 0);
}
// --- Paramètres → Priorités (v0.253) ---
let prEdition = [];
function initialiserEditeurPriorites() { prEdition = prioritesDefinies().map(p => Object.assign({}, p)); rendreEditeurPriorites(); const m = document.getElementById("param-pr-msg"); if (m) m.textContent = ""; }
function rendreEditeurPriorites() {
  const zone = document.getElementById("param-pr-liste"); if (!zone) return;
  const dis = estAdmin() ? "" : " disabled";
  zone.innerHTML = "<table class='dl-table'><thead><tr><th></th><th>Couleur</th><th>Code court</th><th title='Texte enregistré dans la colonne Priorité'>Valeur</th><th>Demandes</th><th></th></tr></thead><tbody>" +
    prEdition.map((p, i) => {
      const nb = lignesEmergence.filter(l => String(l.Priorite || "").trim() === p.valeur).length;
      return "<tr data-i='" + i + "'><td style='white-space:nowrap;'><button type='button' class='pr-haut'" + dis + ">▲</button><button type='button' class='pr-bas'" + dis + ">▼</button></td>" +
        "<td><input type='color' class='pr-couleur' value='" + p.couleur + "'" + dis + "></td>" +
        "<td><input type='text' class='pr-code' value=\"" + escapeHtml(p.code) + "\" style='width:70px;'" + dis + "></td>" +
        "<td><input type='text' class='pr-valeur' value=\"" + escapeHtml(p.valeur) + "\" style='width:240px;'" + dis + "></td>" +
        "<td style='text-align:right;'>" + nb + "</td><td><button type='button' class='pr-suppr' title='Supprimer ce niveau (les demandes concernées gardent leur valeur, affichée en gris)'" + dis + ">✕</button></td></tr>";
    }).join("") + "</tbody></table>";
}
function lireChampsEditeurPriorites() {
  document.querySelectorAll("#param-pr-liste tbody tr").forEach(tr => {
    const p = prEdition[Number(tr.getAttribute("data-i"))]; if (!p) return;
    p.couleur = tr.querySelector(".pr-couleur").value; p.code = tr.querySelector(".pr-code").value.trim().toUpperCase(); p.valeur = tr.querySelector(".pr-valeur").value.trim();
  });
}
(function initEditeurPriorites() {
  const zone = document.getElementById("param-pr-liste"); if (!zone) return;
  const msg = (t, err) => { const m = document.getElementById("param-pr-msg"); m.textContent = t; m.className = "modale-msg" + (err ? " erreur" : ""); };
  zone.addEventListener("click", (ev) => {
    if (!estAdmin()) return; lireChampsEditeurPriorites();
    const tr = ev.target.closest("tr[data-i]"); if (!tr) return; const i = Number(tr.getAttribute("data-i"));
    if (ev.target.closest(".pr-haut") && i > 0) { [prEdition[i - 1], prEdition[i]] = [prEdition[i], prEdition[i - 1]]; rendreEditeurPriorites(); }
    else if (ev.target.closest(".pr-bas") && i < prEdition.length - 1) { [prEdition[i + 1], prEdition[i]] = [prEdition[i], prEdition[i + 1]]; rendreEditeurPriorites(); }
    else if (ev.target.closest(".pr-suppr")) { prEdition.splice(i, 1); rendreEditeurPriorites(); }
  });
  document.getElementById("param-pr-ajouter").addEventListener("click", () => { if (!estAdmin()) return; lireChampsEditeurPriorites(); const n = prEdition.length + 1; prEdition.push({ valeur: "P" + n + " - NOUVELLE", code: "P" + n, couleur: "#3b82f6" }); rendreEditeurPriorites(); });
  document.getElementById("param-pr-defaut").addEventListener("click", () => { if (!estAdmin()) return; prEdition = PRIORITES_DEFAUT.map(p => Object.assign({}, p)); rendreEditeurPriorites(); msg("Priorités d'origine rechargées : à enregistrer."); });
  document.getElementById("param-pr-enregistrer").addEventListener("click", async () => {
    if (!estAdmin()) return; lireChampsEditeurPriorites();
    if (!prEdition.length) { msg("Il faut au moins un niveau de priorité.", true); return; }
    if (prEdition.some(p => !p.valeur || !p.code)) { msg("Chaque niveau doit avoir un code et une valeur.", true); return; }
    if (new Set(prEdition.map(p => p.valeur)).size < prEdition.length || new Set(prEdition.map(p => p.code)).size < prEdition.length) { msg("Les codes et les valeurs doivent être uniques.", true); return; }
    try { await ecrireParametreJson(PARAM_PRIORITES, prEdition.map(p => ({ valeur: p.valeur, code: p.code, couleur: p.couleur })), "Niveaux de priorité (valeur, code court, couleur)");
      initialiserEditeurPriorites(); afficherListe(); try { afficherCartographie(); } catch (e) { /* onglet non affiché */ } msg("✅ Priorités enregistrées (" + prEdition.length + ")."); }
    catch (err) { msg("⚠️ " + err.message, true); }
  });
})();
// --- Paramètres → États ---
let etEdition = [];
function initialiserEditeurEtats() { etEdition = etatsDefinis(); rendreEditeurEtats(); const m = document.getElementById("param-et-msg"); if (m) m.textContent = ""; }
function rendreEditeurEtats() {
  const zone = document.getElementById("param-et-liste"); if (!zone) return;
  const adm = estAdmin(), noms = STATUTS.map(s => s.nom);
  zone.innerHTML = "<table class='dl-table'><thead><tr><th></th><th>Icône</th><th>Libellé</th><th title='L&#39;état est attribué automatiquement (non modifiable à la main) selon une action RIDA ouverte (en retard ou non) du demandeur ou du porteur, ou selon le statut ; sinon il se pose à la main'>Lié au statut</th><th>Demandes</th><th></th></tr></thead><tbody>" +
    etEdition.map((e, i) => {
      const nb = lignesEmergence.filter(l => etatsDeLigne(l).some(x => x.id === e.id)).length, dis = adm ? "" : " disabled";
      const opts = "<option value=''>— manuel —</option>" +
        "<optgroup label='Selon les actions RIDA ouvertes'>" + Object.keys(LIBELLES_LIENS_RIDA).map(n => "<option value=\"" + n + "\"" + (n === e.statut ? " selected" : "") + ">" + escapeHtml(LIBELLES_LIENS_RIDA[n]) + "</option>").join("") + "</optgroup>" +
        "<optgroup label='Selon le statut'>" + noms.concat(e.statut && e.statut.charAt(0) !== "@" && !noms.includes(e.statut) ? [e.statut] : []).map(n => "<option value=\"" + escapeHtml(n) + "\"" + (n === e.statut ? " selected" : "") + ">" + escapeHtml(n) + "</option>").join("") + "</optgroup>";
      return "<tr data-i='" + i + "'><td style='white-space:nowrap;'><button type='button' class='et-haut'" + dis + ">▲</button><button type='button' class='et-bas'" + dis + ">▼</button></td>" +
        "<td><input type='text' class='et-icone' value=\"" + escapeHtml(e.icone) + "\" style='width:56px;text-align:center;font-size:18px;'" + dis + "></td>" +
        "<td><input type='text' class='et-libelle' value=\"" + escapeHtml(e.libelle) + "\" style='width:240px;'" + dis + "></td>" +
        "<td><select class='et-statut'" + (/^(action-demandeur|action-porteur|retard)$/.test(e.id) ? " disabled title='Attribué automatiquement selon les actions RIDA ouvertes'" : dis) + ">" + opts + "</select></td><td style='text-align:right;'>" + nb + "</td>" +
        "<td><button type='button' class='et-suppr' title='Supprimer cet état (les demandes concernées le perdent)'" + (e.id === "retard" ? " disabled" : dis) + ">✕</button></td></tr>";
    }).join("") + "</tbody></table>";
}
function lireChampsEditeurEtats() {
  document.querySelectorAll("#param-et-liste tbody tr").forEach(tr => {
    const e = etEdition[Number(tr.getAttribute("data-i"))]; if (!e) return;
    e.icone = tr.querySelector(".et-icone").value.trim(); e.libelle = tr.querySelector(".et-libelle").value; e.statut = tr.querySelector(".et-statut").value;
  });
}
(function brancherEditeurEtats() {
  const zone = document.getElementById("param-et-liste"); if (!zone) return;
  const msg = (t, err) => { const m = document.getElementById("param-et-msg"); m.textContent = t; m.className = "modale-msg" + (err ? " erreur" : ""); };
  zone.addEventListener("click", (ev) => {
    const tr = ev.target.closest("tr[data-i]"); if (!tr || !estAdmin()) return;
    lireChampsEditeurEtats(); const i = Number(tr.getAttribute("data-i"));
    if (ev.target.closest(".et-haut") && i > 0) { [etEdition[i - 1], etEdition[i]] = [etEdition[i], etEdition[i - 1]]; rendreEditeurEtats(); }
    else if (ev.target.closest(".et-bas") && i < etEdition.length - 1) { [etEdition[i + 1], etEdition[i]] = [etEdition[i], etEdition[i + 1]]; rendreEditeurEtats(); }
    else if (ev.target.closest(".et-suppr")) { etEdition.splice(i, 1); rendreEditeurEtats(); }
  });
  document.getElementById("param-et-ajouter").addEventListener("click", () => { if (!estAdmin()) return; lireChampsEditeurEtats(); etEdition.push({ id: "e" + Date.now().toString(36), icone: "🔵", libelle: "", statut: "" }); rendreEditeurEtats(); });
  document.getElementById("param-et-defaut").addEventListener("click", () => { if (!estAdmin()) return; etEdition = ETATS_DEFAUT.map(e => Object.assign({}, e)); rendreEditeurEtats(); msg("États proposés rechargés : à enregistrer."); });
  document.getElementById("param-et-enregistrer").addEventListener("click", async () => {
    if (!estAdmin()) return; lireChampsEditeurEtats();
    if (etEdition.some(e => !e.icone || !e.libelle.trim())) { msg("Chaque état doit avoir une icône et un libellé.", true); return; }
    try { await ecrireParametreJson(PARAM_ETATS, etEdition.map(e => ({ id: e.id, icone: e.icone, libelle: e.libelle.trim(), statut: e.statut })), "États des demandes (icône, libellé, statut lié)");
      initialiserEditeurEtats(); afficherListe(); msg("✅ États enregistrés (" + etEdition.length + ")."); }
    catch (err) { msg("⚠️ " + err.message, true); }
  });
})();

// ===================== Paramètres : liste noire des expéditeurs (v0.243) =====================
(function initBlacklistMessages() {
  const zone = document.getElementById("bl-motifs"); if (!zone) return;
  const msg = (t, err) => { const m = document.getElementById("bl-msg"); m.textContent = t; m.className = "modale-msg" + (err ? " erreur" : ""); };
  window.__chargerBlacklist = () => {
    zone.value = blacklistMessages().join("\n"); zone.disabled = !estAdmin(); document.getElementById("bl-enregistrer").disabled = !estAdmin();
    msg(estAdmin() ? (messagesExclusNb ? messagesExclusNb + " message(s) actuellement exclu(s)." : "") : "Lecture seule : réservé aux administrateurs.");
  };
  document.getElementById("bl-enregistrer").addEventListener("click", async () => {
    if (!estAdmin()) return;
    const motifs = [...new Set(zone.value.split(/\n|;/).map(x => x.trim()).filter(Boolean))];
    try {
      await ecrireParametreJson(PARAM_BLACKLIST, motifs, "Expéditeurs exclus des messages (liste noire)");
      await chargerMessages();
      if (typeof afficherMessages === "function") { try { afficherMessages(); } catch (e) { /* onglet non affiché */ } }
      zone.value = motifs.join("\n"); msg("✅ Enregistré (" + motifs.length + " motif(s)) · " + messagesExclusNb + " message(s) exclu(s).");
    } catch (e) { msg("⚠️ " + e.message, true); }
  });
})();


// ===================== Suggestions d'organisations (v0.245) =====================
// Dans la fiche, après 3 lettres, propose les organisations déjà utilisées (chemins complets, ex. « MI/SG/DEPAFI ») qui
// correspondent ; la saisie libre reste possible pour créer une nouvelle organisation.
function organisationsExistantes() {
  const n = new Map();
  lignesEmergence.forEach(l => { const o = String(l.Organisation || "").trim(); if (o) n.set(o, (n.get(o) || 0) + 1); });
  return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "fr")).map(x => x[0]);
}
function brancherSuggestionsOrganisation(input) {
  let popup = null, index = -1, items = [];
  const fermer = () => { if (popup) popup.remove(); popup = null; index = -1; items = []; input.__sugActive = false; };
  const surligner = () => { if (popup) [...popup.children].forEach((c, k) => c.classList.toggle("suggestion-active", k === index)); };
  const choisir = (i) => { input.value = items[i]; fermer(); input.focus(); input.setSelectionRange(input.value.length, input.value.length); };
  const placer = () => {
    if (!popup) return; const r = input.getBoundingClientRect();
    popup.style.minWidth = Math.max(r.width, 220) + "px"; popup.style.maxHeight = "240px"; popup.style.overflowY = "auto";
    const h = popup.offsetHeight, dessous = window.innerHeight - r.bottom - 6;
    popup.style.top = ((h <= dessous || dessous >= r.top) ? r.bottom + 2 : Math.max(6, r.top - h - 2)) + "px";
    popup.style.left = Math.min(r.left, Math.max(6, window.innerWidth - popup.offsetWidth - 6)) + "px";
  };
  const ouvrir = () => {
    fermer();
    const saisie = input.value.trim(), q = normaliserTexteRecherche(saisie);
    if (q.length < 3) return;
    const tous = organisationsExistantes().filter(o => normaliserTexteRecherche(o) !== q);
    const debut = tous.filter(o => normaliserTexteRecherche(o).startsWith(q));
    const segment = tous.filter(o => !debut.includes(o) && normaliserTexteRecherche(o).split("/").some(s => s.startsWith(q)));
    const contient = tous.filter(o => !debut.includes(o) && !segment.includes(o) && normaliserTexteRecherche(o).includes(q));
    items = debut.concat(segment, contient).slice(0, 12);
    if (!items.length) return;
    popup = document.createElement("div"); popup.className = "popup-suggestions-rida";
    popup.innerHTML = items.map((t, i) => "<div class='suggestion-rida' data-i='" + i + "'>" + escapeHtml(t) + "</div>").join("") +
      "<div style='padding:3px 8px;font-size:11px;color:#888;border-top:1px solid #eee;'>Entrée pour valider la saisie telle quelle (nouvelle organisation)</div>";
    document.body.appendChild(popup); input.__sugActive = false; placer();
    popup.addEventListener("mousedown", (e) => { e.preventDefault(); const c = e.target.closest(".suggestion-rida"); if (c) choisir(Number(c.getAttribute("data-i"))); });
  };
  input.addEventListener("input", ouvrir);
  input.addEventListener("focus", () => { if (input.value.trim().length >= 3) ouvrir(); });
  input.addEventListener("blur", () => setTimeout(fermer, 0));
  input.addEventListener("keydown", (e) => {
    if (!popup) return;
    if (e.key === "ArrowDown") { e.preventDefault(); index = Math.min(index + 1, items.length - 1); input.__sugActive = true; surligner(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); index = Math.max(index - 1, 0); input.__sugActive = true; surligner(); }
    else if (e.key === "Enter" && index >= 0) { e.preventDefault(); choisir(index); input.blur(); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); fermer(); }
  }, true);
}

// ===================== Sigles des organisations (v0.240) =====================
const PARAM_SIGLES = "sigles_organisations";
function siglesOrganisations() { const l = lireParametreJson(PARAM_SIGLES, []); return Array.isArray(l) ? l.filter(x => x && x.s) : []; }
// Sigle de base : « DDT33 », « DDT 33 », « DDT-26 », « DDT 2A » → « DDT » (numéro de département retiré à la fin).
function sigleBase(segment) {
  const t = String(segment || "").trim(), b = t.replace(/[\s\-_.]*\d{1,3}[AB]?$/i, "").trim();
  return (b || t).toLowerCase();
}
function significationSigle(segment) {
  const s = sigleBase(segment); if (!s) return "";
  const x = siglesOrganisations().find(e => sigleBase(e.s) === s); return x ? x.m || "" : "";
}
(function initSigles() {
  const liste = document.getElementById("sg-liste"); if (!liste) return;
  let edition = [];
  const msg = (t, err) => { const m = document.getElementById("sg-msg"); m.textContent = t; m.className = "modale-msg" + (err ? " erreur" : ""); };
  const rendre = () => {
    const f = document.getElementById("sg-filtre").value.trim().toLowerCase(), adm = estAdmin();
    liste.innerHTML = "<table style='width:100%;border-collapse:collapse;'><tr><th style='text-align:left;width:22%'>Sigle</th><th style='text-align:left'>Signification</th><th></th></tr>" +
      edition.map((e, i) => (f && !(e.s + " " + e.m).toLowerCase().includes(f)) ? "" :
        "<tr><td><input type='text' data-i='" + i + "' data-k='s' value=\"" + escapeHtml(e.s) + "\" style='width:100%;box-sizing:border-box;'" + (adm ? "" : " disabled") + "></td>" +
        "<td><input type='text' data-i='" + i + "' data-k='m' value=\"" + escapeHtml(e.m) + "\" style='width:100%;box-sizing:border-box;'" + (adm ? "" : " disabled") + "></td>" +
        "<td><button type='button' data-sup='" + i + "' class='btn-secondaire'" + (adm ? "" : " disabled") + ">✕</button></td></tr>").join("") + "</table>";
    ["sg-ajouter", "sg-detecter", "sg-enregistrer", "sg-ia"].forEach(id => { document.getElementById(id).disabled = !adm; });
  };
  window.__chargerSigles = () => { edition = siglesOrganisations().map(e => ({ s: e.s, m: e.m || "" })); msg(estAdmin() ? "" : "Lecture seule : réservé aux administrateurs."); rendre(); };
  liste.addEventListener("input", (e) => { const i = e.target.getAttribute("data-i"); if (i != null) edition[Number(i)][e.target.getAttribute("data-k")] = e.target.value; });
  liste.addEventListener("click", (e) => { const b = e.target.closest("[data-sup]"); if (b) { edition.splice(Number(b.getAttribute("data-sup")), 1); rendre(); } });
  document.getElementById("sg-filtre").addEventListener("input", rendre);
  document.getElementById("sg-ajouter").addEventListener("click", () => { edition.push({ s: "", m: "" }); document.getElementById("sg-filtre").value = ""; rendre(); });
  document.getElementById("sg-detecter").addEventListener("click", () => {
    const connus = new Set(edition.map(e => sigleBase(e.s))), nouveaux = new Map(); // un seul sigle par base (DDT33, DDT 26… → DDT)
    lignesEmergence.forEach(l => String(l.Organisation || "").split("/").map(x => x.trim()).filter(Boolean).forEach(x => {
      const b = sigleBase(x); if (connus.has(b) || nouveaux.has(b)) return;
      nouveaux.set(b, x.replace(/[\s\-_.]*\d{1,3}[AB]?$/i, "").trim() || x);
    }));
    [...nouveaux.values()].sort((a, b) => a.localeCompare(b, "fr")).forEach(s => edition.push({ s, m: "" }));
    msg(nouveaux.size ? nouveaux.size + " sigle(s) ajouté(s) : renseigner leur signification puis enregistrer." : "Aucun nouveau sigle."); rendre();
    if (nouveaux.size && llmEstConfigure()) proposerParIa(true);
  });
  // L'assistant IA configuré propose la signification des sigles encore vides (organisations de l'État français) ; à vérifier avant d'enregistrer.
  async function proposerParIa(auto) {
    if (!estAdmin()) return;
    if (!llmEstConfigure()) { msg("Assistant IA non configuré (onglet « Assistant IA »).", true); return; }
    const vides = edition.filter(e => e.s.trim() && !e.m.trim()).map(e => e.s.trim());
    if (!vides.length) { if (!auto) msg("Aucun sigle sans signification."); return; }
    const btn = document.getElementById("sg-ia"); btn.disabled = true; let trouves = 0;
    try {
      for (let i = 0; i < vides.length; i += 30) {
        const lot = vides.slice(i, i + 30);
        msg("⏳ IA : recherche de " + Math.min(i + 30, vides.length) + "/" + vides.length + " sigle(s)…");
        const rep = await appelerLlm([
          { role: "system", content: "Tu connais les administrations et organismes de l'État français (ministères, directions, services déconcentrés comme les DDT, préfectures, opérateurs, agences). On te donne des sigles d'organisations, pour la plupart françaises et publiques (ministère de l'Intérieur en priorité). Réponds uniquement par un objet JSON {\"SIGLE\": \"signification complète en français\"}. Si tu n'es pas raisonnablement certain, mets une chaîne vide : n'invente rien. Les numéros de département ont été retirés des sigles." },
          { role: "user", content: JSON.stringify(lot) }]);
        const m = rep.match(/\{[\s\S]*\}/); if (!m) continue;
        let j; try { j = JSON.parse(m[0]); } catch (e) { continue; }
        edition.forEach(e => { const v = j[e.s.trim()]; if (!e.m.trim() && typeof v === "string" && v.trim()) { e.m = v.trim(); trouves++; } });
      }
      msg("🤖 " + trouves + " signification(s) proposée(s) sur " + vides.length + " : à vérifier, puis enregistrer.");
    } catch (e) { msg("⚠️ IA : " + e.message, true); }
    rendre();
  }
  document.getElementById("sg-ia").addEventListener("click", () => proposerParIa(false));
  document.getElementById("sg-enregistrer").addEventListener("click", async () => {
    if (!estAdmin()) return;
    const net = edition.map(e => ({ s: e.s.trim(), m: e.m.trim() })).filter(e => e.s);
    try { await ecrireParametreJson(PARAM_SIGLES, net, "Signification des sigles des organisations"); edition = net; msg("✅ Sigles enregistrés (" + net.length + ")."); rendre(); if (document.getElementById("carto-zone") && typeof afficherCartographie === "function") { try { afficherCartographie(); } catch (e) { /* onglet non affiché */ } } }
    catch (e) { msg("⚠️ " + e.message, true); }
  });
})();

// ===================== Sauvegarde / restitution 💾 (v0.239) — onglet « Sauvegarde » des Paramètres =====================
// Télécharge un fichier JSON (même format que l'outil sauvegarde-restauration/ : structure + données + pièces jointes
// des tables Émergence). La restitution se fait avec cet outil (voir docs/sauvegarde-restauration.md).
(function initSauvegarde() {
  const btn = document.getElementById("btn-sauvegarde");
  if (!btn) return;
  const msg = (t) => { const m = document.getElementById("param-sauvegarde-msg"); if (m) m.textContent = t; };
  const TABLES = ["Emergence", "Emergence_Acteurs", "Emergence_PJ", "Emergence_Rida", "Emergence_Images", "Emergence_Templates", "Emergence_Parametres", "Emergence_BalInno", "Emergence_Satisfaction", "Emergence_Session"];
  const versB64 = (buf) => { let s = ""; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
  async function structure(toutes) {
    const tabs = await grist.docApi.fetchTable("_grist_Tables"), cols = await grist.docApi.fetchTable("_grist_Tables_column");
    const nomTable = new Map(tabs.id.map((id, i) => [id, tabs.tableId[i]]));
    const col = new Map(cols.id.map((id, i) => [id, { table: nomTable.get(cols.parentId[i]), colId: cols.colId[i] }]));
    const res = new Map();
    cols.id.forEach((id, i) => {
      const t = nomTable.get(cols.parentId[i]), colId = cols.colId[i];
      if ((!toutes && !TABLES.includes(t)) || /^gristHelper_/.test(colId) || colId === "id" || (toutes && String(t).startsWith("_grist"))) return;
      if (!res.has(t)) res.set(t, []);
      const vis = cols.visibleCol && cols.visibleCol[i] ? col.get(cols.visibleCol[i]) : null;
      const deps = cols.recalcDeps && Array.isArray(cols.recalcDeps[i]) ? cols.recalcDeps[i].slice(1).map(r => (col.get(r) || {}).colId).filter(Boolean) : [];
      res.get(t).push({ colId, label: cols.label[i], type: cols.type[i], isFormula: !!cols.isFormula[i], formula: cols.formula[i] || "", widgetOptions: cols.widgetOptions[i] || "",
        description: cols.description ? cols.description[i] || "" : "", visibleCol: vis ? vis.colId : null, recalcWhen: cols.recalcWhen ? cols.recalcWhen[i] || 0 : 0, recalcDeps: deps, _pos: cols.parentPos ? cols.parentPos[i] : i });
    });
    res.forEach(l => l.sort((a, b) => a._pos - b._pos));
    return res;
  }
  btn.addEventListener("click", async () => {
    if (btn.dataset.occupe) return;
    btn.dataset.occupe = "1"; btn.disabled = true; msg("⏳ Sauvegarde en cours...");
    try {
      const st = await structure();
      const sortie = { format: "emergence-sauvegarde", version: 1, date: new Date().toISOString(), tables: [], pieces_jointes: [], widgets: [] };
      try {
        const sec = await grist.docApi.fetchTable("_grist_Views_section"), vues = await grist.docApi.fetchTable("_grist_Views"), tabs = await grist.docApi.fetchTable("_grist_Tables");
        sec.id.forEach((id, i) => { if (sec.parentKey[i] !== "custom") return; const ti = tabs.id.indexOf(sec.tableRef[i]), vi = vues.id.indexOf(sec.parentId[i]); if (ti >= 0 && vi >= 0) sortie.widgets.push({ table: tabs.tableId[ti], titre: sec.title[i] || "", page: vues.name[vi] || "", options: sec.options[i] || "" }); });
      } catch (e) { /* pages non sauvegardées */ }
      const idsPj = new Set();
      for (const [t, colonnes] of st) {
        const d = await grist.docApi.fetchTable(t), lignes = { id: d.id };
        colonnes.filter(c => !c.isFormula).forEach(c => { lignes[c.colId] = d[c.colId]; if (c.type === "Attachments") (d[c.colId] || []).forEach(v => { if (Array.isArray(v)) v.slice(1).forEach(x => idsPj.add(x)); }); });
        sortie.tables.push({ tableId: t, colonnes: colonnes.map(c => { const o = Object.assign({}, c); delete o._pos; return o; }), lignes });
      }
      let avert = "";
      if (idsPj.size && document.getElementById("sv-pj").checked) {
        try {
          const meta = await grist.docApi.fetchTable("_grist_Attachments"), { token, baseUrl } = await grist.docApi.getAccessToken({ readOnly: true });
          for (const id of idsPj) {
            const i = meta.id.indexOf(id); if (i < 0) continue;
            const r = await fetch(baseUrl + "/attachments/" + id + "/download?auth=" + token);
            if (r.ok) sortie.pieces_jointes.push({ id, nom: meta.fileName[i], type: meta.fileType[i], b64: versB64(await r.arrayBuffer()) }); else avert = " (pièces jointes incomplètes)";
          }
        } catch (e) { avert = " (pièces jointes non sauvegardées)"; }
      }
      const blob = new Blob([JSON.stringify(sortie)], { type: "application/json" });
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob);
      a.download = "sauvegarde-emergence-" + new Date().toISOString().slice(0, 10) + ".json"; a.click();
      msg("✅ Sauvegarde téléchargée (" + Math.round(blob.size / 1024) + " Ko, " + sortie.tables.length + " tables)" + avert);
    } catch (e) { msg("⚠️ Échec de la sauvegarde : " + e.message); }
    delete btn.dataset.occupe; btn.disabled = false;
  });
  const FORMAT = "emergence-sauvegarde", TAILLE_LOT = 300;
  const $ = (id) => document.getElementById(id);
  const journal = (t) => { const j = $("sv-journal"); j.textContent += t + "\n"; j.scrollTop = 1e9; };
  const statut = (id, t, cls) => { const e = $(id); e.textContent = t; e.style.color = cls === "erreur" ? "#b91c1c" : cls === "ok" ? "#166534" : "#444"; e.style.fontWeight = cls ? "700" : ""; };
  const estRef = (t) => /^(Ref|RefList):/.test(t || "");
  const depuisB64 = (b64) => Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  const jeton = (lectureSeule) => grist.docApi.getAccessToken({ readOnly: lectureSeule });
  const statutR = statut;
// ---------- restitution ----------
let sauvegarde = null;
$("sv-fichier").addEventListener("change", async (ev) => {
  const f = ev.target.files[0]; $("btn-restituer").disabled = true; if (!f) return;
  statut("sv-apercu", "Lecture de « " + f.name + " »...");
  try {
    sauvegarde = JSON.parse(await f.text());
    if (sauvegarde.format !== FORMAT) throw new Error("ce fichier n'est pas une sauvegarde Émergence");
    statut("sv-apercu", "Sauvegarde du " + String(sauvegarde.date || "").slice(0, 16).replace("T", " ") + " : " + sauvegarde.tables.map(t => t.tableId + " (" + t.lignes.id.length + ")").join(", ") + " · " + sauvegarde.pieces_jointes.length + " pièce(s) jointe(s) · " + (sauvegarde.widgets || []).length + " page(s) de widget (HTML/JS).");
    $("btn-restituer").disabled = false;
  } catch (e) { sauvegarde = null; statut("sv-apercu", "Fichier illisible : " + e.message, "erreur"); }
});
async function lots(table, ids, valeurs) {
  for (let i = 0; i < ids.length; i += TAILLE_LOT) {
    const cols = {}; Object.keys(valeurs).forEach(k => { cols[k] = valeurs[k].slice(i, i + TAILLE_LOT); });
    await grist.docApi.applyUserActions([["BulkAddRecord", table, ids.slice(i, i + TAILLE_LOT), cols]]);
  }
}
$("btn-restituer").addEventListener("click", async () => {
  if (!sauvegarde || !$("sv-confirme").checked) { statutR("sv-apercu", "Coche « Je confirme la restitution » avant de lancer.", "erreur"); return; }
  $("btn-restituer").disabled = true; $("sv-journal").textContent = "";
  try {
    const existantes = await structure(true);
    const remplacer = $("sv-remplacer").checked;
    const aCreer = [], aRemplir = [];
    for (const t of sauvegarde.tables) {
      if (existantes.has(t.tableId)) {
        if (remplacer) { aRemplir.push(t); journal("Table " + t.tableId + " existante : lignes remplacées."); } else journal("Table " + t.tableId + " existante : ignorée (cocher « vider » pour la remplacer).");
      } else { aCreer.push(t); aRemplir.push(t); }
    }
    // Pages déjà présentes : celles que Grist crée automatiquement avec les nouvelles tables seront retirées (seules les nouvelles).
    const pagesAvant = new Set((await grist.docApi.fetchTable("_grist_Pages")).id);
    // 1. tables + colonnes simples
    for (const t of aCreer) {
      const simples = t.colonnes.filter(c => c.colId !== "manualSort" && !c.isFormula && !estRef(c.type));
      await grist.docApi.applyUserActions([["AddTable", t.tableId, simples.map(c => ({ id: c.colId, type: c.type, label: c.label, widgetOptions: c.widgetOptions }))]]);
      journal("Table créée : " + t.tableId);
    }
    // 2. colonnes de référence (les tables cibles existent maintenant), puis formules
    for (const t of aCreer) for (const c of t.colonnes.filter(c => c.colId !== "manualSort" && !c.isFormula && estRef(c.type)))
      await grist.docApi.applyUserActions([["AddColumn", t.tableId, c.colId, { type: c.type, label: c.label, isFormula: false, widgetOptions: c.widgetOptions }]]);
    for (const t of aCreer) for (const c of t.colonnes.filter(c => c.isFormula))
      await grist.docApi.applyUserActions([["AddColumn", t.tableId, c.colId, { type: c.type, label: c.label, isFormula: true, formula: c.formula, widgetOptions: c.widgetOptions }]]);
    // 3. formules de déclenchement, descriptions et colonne affichée des références
    if (aCreer.length) {
      const cols = await grist.docApi.fetchTable("_grist_Tables_column"), tabs = await grist.docApi.fetchTable("_grist_Tables");
      const refCol = (table, colId) => { const ti = tabs.id[tabs.tableId.indexOf(table)]; return cols.id.find((id, i) => cols.parentId[i] === ti && cols.colId[i] === colId); };
      for (const t of aCreer) for (const c of t.colonnes.filter(c => c.colId !== "manualSort")) {
        const maj = {}; const id = refCol(t.tableId, c.colId); if (!id) continue;
        if (!c.isFormula && c.formula) { maj.formula = c.formula; maj.recalcWhen = c.recalcWhen; }
        if (c.description) maj.description = c.description;
        if (c.visibleCol && estRef(c.type)) {
          const cible = c.type.split(":")[1], vis = refCol(cible, c.visibleCol);
          if (vis) maj.visibleCol = vis; else journal("⚠ colonne affichée « " + c.visibleCol + " » introuvable dans " + cible + " (" + t.tableId + "." + c.colId + ")");
        }
        if (Object.keys(maj).length) try { await grist.docApi.applyUserActions([["UpdateRecord", "_grist_Tables_column", id, maj]]); } catch (e) { journal("⚠ " + t.tableId + "." + c.colId + " : " + e.message); }
      }
      journal("Structure restituée.");
    }
    // Retire les pages (vues) créées automatiquement avec les tables : les données restent accessibles dans « Données brutes ».
    try {
      const pg = await grist.docApi.fetchTable("_grist_Pages");
      const vues = [...new Set(pg.id.map((id, i) => pagesAvant.has(id) ? 0 : pg.viewRef[i]).filter(Boolean))];
      if (vues.length) { await grist.docApi.applyUserActions([["BulkRemoveRecord", "_grist_Views", vues]]); journal(vues.length + " page(s) créée(s) automatiquement retirée(s)."); }
    } catch (e) { journal("⚠ Pages automatiques non retirées : " + e.message); }
    // 4. pièces jointes (nouveaux identifiants)
    const mapPj = new Map();
    if (sauvegarde.pieces_jointes.length) {
      // Non bloquant : si le rechargement échoue (réseau, droits), les données sont restituées sans les fichiers joints.
      try {
        const { token, baseUrl } = await jeton(false);
        for (const p of sauvegarde.pieces_jointes) {
          const fd = new FormData(); fd.append("upload", new Blob([depuisB64(p.b64)], { type: p.type || "application/octet-stream" }), p.nom);
          const r = await fetch(baseUrl + "/attachments?auth=" + token, { method: "POST", body: fd });
          if (!r.ok) throw new Error("HTTP " + r.status);
          mapPj.set(p.id, (await r.json())[0]);
        }
        journal(mapPj.size + " pièce(s) jointe(s) rechargée(s).");
      } catch (e) {
        journal("⚠ Pièces jointes NON rechargées (" + e.message + ") : les données sont restituées sans les fichiers (modèles .pptx, PJ). À ré-attacher à la main.");
      }
    }
    // 5. données, avec leurs identifiants d'origine
    for (const t of aRemplir) {
      const ids = t.lignes.id;
      if (existantes.has(t.tableId)) {
        const cur = await grist.docApi.fetchTable(t.tableId);
        if (cur.id.length) await grist.docApi.applyUserActions([["BulkRemoveRecord", t.tableId, cur.id]]);
      }
      const dispo = new Set((existantes.get(t.tableId) || t.colonnes).map(c => c.colId));
      const valeurs = {};
      t.colonnes.filter(c => !c.isFormula && c.colId in t.lignes && dispo.has(c.colId)).forEach(c => {
        valeurs[c.colId] = c.type === "Attachments" ? t.lignes[c.colId].map(v => Array.isArray(v) ? ["L"].concat(v.slice(1).map(x => mapPj.get(x)).filter(Boolean)) : v) : t.lignes[c.colId];
      });
      if (ids.length) await lots(t.tableId, ids, valeurs);
      journal("Données : " + t.tableId + " — " + ids.length + " ligne(s).");
    }
    // 6a. pages des widgets personnalisés sauvegardés (configuration copiée telle quelle, code du Custom Widget Builder compris)
    let pagesCreees = 0;
    for (const w of ($("sv-pages").checked ? (sauvegarde.widgets || []) : [])) {
      try {
        const tabs = await grist.docApi.fetchTable("_grist_Tables");
        const ti = tabs.id[tabs.tableId.indexOf(w.table)];
        if (!ti) throw new Error("table " + w.table + " absente");
        const r = await grist.docApi.applyUserActions([["CreateViewSection", ti, 0, "custom", null, null]]);
        const v = r.retValues[0];
        await grist.docApi.applyUserActions([
          ["UpdateRecord", "_grist_Views_section", v.sectionRef, { options: w.options, title: w.titre }],
          ["UpdateRecord", "_grist_Views", v.viewRef, { name: w.page || w.titre || "Widget" }]]);
        pagesCreees++; journal("Page « " + (w.page || w.titre) + " » recréée (widget personnalisé, table " + w.table + ").");
      } catch (e) { journal("⚠ Page « " + (w.page || w.titre) + " » non recréée (" + e.message + ")."); }
    }
    journal("Terminé. " + (pagesCreees ? "Les pages de widgets ont été recréées avec leur HTML/JS : recharge la page (F5)." : "Aucune page de widget recréée : ajoute le widget Émergence (Custom Widget Builder ou URL) si besoin."));
    statut("sv-apercu", "Restitution terminée.", "ok");
  } catch (e) { statut("sv-apercu", "Échec : " + e.message, "erreur"); journal(e.stack || e.message); }
  $("btn-restituer").disabled = false;
});

})();

// ===================== DÉSACTIVÉ (v0.238) : détection de version et mise à jour automatique =====================
// Fonctionnalités mises en commentaire volontairement : le code exécuté doit être uniquement celui collé dans le widget
// (Custom Widget Builder), jamais un code chargé depuis un site externe. Pour les réactiver, retirer les « // » ci-dessous
// (et le bloc HTML correspondant dans widget-emergence.html).
// // Compare la version en cours avec celle du dépôt publié (GitHub Pages) et propose la mise à jour.
// //  - widget hébergé (adresse github.io) : bouton « Mettre à jour » = rechargement, qui charge les derniers fichiers ;
// //  - widget collé dans le Custom Widget Builder : simple avertissement (administrateurs), le code est à recoller.
// (function initMiseAJour() {
//   const URL_DISTANTE = "https://pichonmat.github.io/gitemergence/widget-emergence/widget-emergence.js";
//   const hebergé = location.hostname === new URL(URL_DISTANTE).hostname; // le Custom Widget Builder est lui aussi sur un domaine github.io
//   const num = (v) => String(v).split(".").map(n => parseInt(n, 10) || 0);
//   const plusRecente = (a, b) => { const x = num(a), y = num(b); for (let i = 0; i < Math.max(x.length, y.length); i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
//   let ignoree = "", dispo = "";
//   // Affiche le bandeau si une version plus récente est connue (rappelé aussi quand les droits administrateur sont chargés).
//   const autoActive = () => lireParametreJson("maj_auto", false) === true;
//   const URL_INDEX = URL_DISTANTE.replace("widget-emergence.js", "index.html");
//   const dejaTentee = (v) => { try { return sessionStorage.getItem("emergence_maj_tentee") === v; } catch (e) { return false; } };
//   const marquerTentee = (v) => { try { sessionStorage.setItem("emergence_maj_tentee", v); } catch (e) { /* ignoré */ } };
//   async function appliquerAuto(version) {
//     if (dejaTentee(version)) return; // évite toute boucle de rechargement
//     marquerTentee(version);
//     if (hebergé) { location.reload(); return; }
//     // widget collé dans le builder : on bascule sur la page hébergée (dernière version publiée) si elle répond
//     try { const r = await fetch(URL_INDEX + "?v=" + Date.now(), { cache: "no-store" }); if (r.ok) location.replace(URL_INDEX); else console.warn("[Émergence] mise à jour auto : page hébergée HTTP " + r.status); }
//     catch (e) { console.warn("[Émergence] mise à jour auto impossible : " + e.message); }
//   }
//   function evaluer() {
//     if (!dispo || !plusRecente(dispo, VERSION_WIDGET) || ignoree === dispo) return;
//     if (autoActive()) { appliquerAuto(dispo); return; }
//     if (!hebergé && !estAdmin()) return;
//     afficher(dispo);
//   }
//   window.__majBandeau = evaluer;
//   // État affiché dans ⚙️ Paramètres (à côté du numéro de version)
//   let etat = "";
//   const ecrireEtat = () => { const e = document.getElementById("param-maj-etat"); if (e) e.innerHTML = etat; };
//   window.__majVerifier = async function () { etat = "⏳ vérification…"; ecrireEtat(); await verifier(); ecrireEtat(); };
//   async function verifier() {
//     try {
//       const r = await fetch(URL_DISTANTE + "?v=" + Date.now(), { cache: "no-store" });
//       if (!r.ok) { console.warn("[Émergence] vérification de version : HTTP " + r.status); etat = "⚠️ vérification impossible (HTTP " + r.status + ")"; return; }
//       const m = (await r.text()).slice(0, 600).match(/VERSION_WIDGET\s*=\s*"([\d.]+)"/);
//       if (!m) { console.warn("[Émergence] vérification de version : numéro introuvable"); etat = "⚠️ numéro de version introuvable"; return; }
//       dispo = m[1];
//       console.info("[Émergence] version en cours " + VERSION_WIDGET + ", version publiée " + dispo);
//       etat = plusRecente(dispo, VERSION_WIDGET) ? "🔄 version " + dispo + " disponible" : "✅ à jour (publiée : " + dispo + ")";
//       evaluer();
//     } catch (e) { console.warn("[Émergence] vérification de version impossible : " + e.message); etat = "⚠️ vérification impossible (" + e.message + ")"; }
//   }
//   function afficher(version) {
//     let b = document.getElementById("bandeau-maj");
//     if (!b) { b = document.createElement("div"); b.id = "bandeau-maj"; document.body.prepend(b); }
//     b.innerHTML = "🔄 Nouvelle version <b>" + version + "</b> du widget Émergence disponible (vous utilisez la " + VERSION_WIDGET + "). " +
//       (hebergé ? "<button type='button' id='maj-go'>Mettre à jour</button>" : "<span>Code collé dans le Custom Widget Builder.</span>") +
//       (estAdmin() ? " <button type='button' id='maj-auto'>Activer la mise à jour automatique</button>" : "") +
//       " <button type='button' id='maj-plus-tard' class='maj-secondaire'>Plus tard</button>";
//     const go = document.getElementById("maj-go"); if (go) go.addEventListener("click", () => location.reload());
//     const au = document.getElementById("maj-auto");
//     if (au) au.addEventListener("click", async () => {
//       au.disabled = true; au.textContent = "Activation…";
//       try { await ecrireParametreJson("maj_auto", true, "Mise à jour automatique du widget Émergence"); b.remove(); evaluer(); } catch (e) { au.textContent = "Échec : " + e.message; }
//     });
//     document.getElementById("maj-plus-tard").addEventListener("click", () => { ignoree = version; b.remove(); });
//   }
//   setTimeout(verifier, 8000);
//   setInterval(verifier, 15 * 60 * 1000);
//   document.addEventListener("visibilitychange", () => { if (!document.hidden) verifier(); });
// })();

// (function initCaseMajAuto() {
//   const c = document.getElementById("param-maj-auto");
//   if (!c) return;
//   c.addEventListener("change", async () => {
//     const m = document.getElementById("param-maj-auto-msg");
//     try { await ecrireParametreJson("maj_auto", c.checked, "Mise à jour automatique du widget Émergence"); if (m) m.textContent = c.checked ? "✅ Activée pour tous les utilisateurs." : "Désactivée."; if (window.__majVerifier) window.__majVerifier(); }
//     catch (e) { c.checked = !c.checked; if (m) m.textContent = "⚠️ " + e.message; }
//   });
// })();

// v0.244 : hauteur de la barre de navigation (collante) mesurée pour que la barre de titre de la fiche se cale juste dessous.
(function suivreHauteurNav() {
  const nav = document.querySelector(".barre-mode-vue"); if (!nav) return;
  const maj = () => document.documentElement.style.setProperty("--hauteur-nav", nav.getBoundingClientRect().height + "px");
  maj(); window.addEventListener("resize", maj);
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(maj).observe(nav);
  const sous = document.getElementById("sous-onglets-reporting"); // barre des sous-onglets du Reporting (collée sous la nav, v0.262)
  if (sous) { const maj2 = () => document.documentElement.style.setProperty("--hauteur-sous-onglets", sous.getBoundingClientRect().height + "px"); maj2(); window.addEventListener("resize", maj2); if (typeof ResizeObserver !== "undefined") new ResizeObserver(maj2).observe(sous); }
})();

// ===================== Mail de suivi au demandeur (v1.24) =====================
// Deux webhooks n8n : le premier reçoit la main courante et les actions du RIDA, et fait
// rédiger le récapitulatif par le LLM ; le second, appelé après validation dans la popup, envoie le mail ; le widget trace ensuite l'envoi dans la main courante.
// La rubrique « Actions à venir » est recopiée du RIDA par le widget, sans réécriture par le LLM.
const PARAM_MAIL_WEBHOOK = "mail_suivi_webhook";
const CLE_STOCKAGE_JETON_MAIL = "emergence_mail_suivi_jeton";
const MAIL_SUIVI_EXPEDITEUR = "innovation-numerique-relations@interieur.gouv.fr";
const MAIL_SUIVI_COPIE_BRM = "dtnum-brm-contacts@interieur.gouv.fr";
let jetonMailMemoire = ""; // repli si le navigateur refuse localStorage
// Le widget ajoute lui-même « Bearer » : on retire celui qui aurait été collé, et les espaces ou caractères invisibles.
function nettoyerJetonMail(v) { return String(v || "").replace(/[\s\u200B-\u200D\uFEFF]+/g, " ").trim().replace(/^Bearer\s+/i, ""); }
function lireJetonMail() {
  let v = "";
  try { v = window.localStorage.getItem(CLE_STOCKAGE_JETON_MAIL) || ""; } catch (e) { /* stockage indisponible */ }
  return nettoyerJetonMail(v || jetonMailMemoire);
}
// Renvoie false si le jeton n'est gardé que jusqu'à la fermeture de la page.
function sauverJetonMail(v) {
  jetonMailMemoire = nettoyerJetonMail(v);
  try { window.localStorage.setItem(CLE_STOCKAGE_JETON_MAIL, jetonMailMemoire); return true; } catch (e) { return false; }
}

// Référence BRM, ou chaîne vide (« 0 » signifie « à ajouter » : ce n'est pas une référence).
function refBrmMail(ligne) {
  const r = String(refBrm(ligne) || "").trim();
  return r === "0" ? "" : r;
}

function objetMailSuivi(ligne) {
  return ["Suite à notre échange", "EMG " + ligne.id, String(ligne.Titre || "").trim(), refBrmMail(ligne)].filter(Boolean).join(" - ");
}

// Actions du RIDA de la demande non encore réalisées, les plus proches d'abord (sans date en dernier).
function actionsAVenir(rida, idDemande) {
  return rida.filter(r => idDepuisRef(r.ID2) === idDemande && r.RIDA === "A" && !r.Fait_le)
    .sort((a, b) => (Number(a.Pour_le) || Infinity) - (Number(b.Pour_le) || Infinity) || a.id - b.id);
}

function texteActionsMail(actions) {
  if (!actions.length) return "Aucune action à venir.";
  return actions.map(a => {
    const details = [a.Porteur ? "porteur : " + a.Porteur : "", a.Pour_le ? "pour le " + formaterDate(a.Pour_le) : ""].filter(Boolean).join(", ");
    return "- " + (String(a.Description || "").trim() || "(action sans description)") + (details ? " (" + details + ")" : "");
  }).join("\n");
}

const PARAM_MAIL_MODELE = "mail_suivi_modele";
const MODELE_MAIL_DEFAUT = [
  "Bonjour,",
  "",
  "Merci pour notre échange au sujet de « {titre} » ({reference}). En voici le récapitulatif.",
  "",
  "{recapitulatif}",
  "",
  "Actions à venir",
  "{actions}",
  "",
  "N'hésitez pas à nous répondre pour compléter ou corriger ces éléments.",
  "",
  "Bien cordialement,",
  "L'équipe Émergence"
].join("\n");

function modeleMail() {
  return String(lireParametreJson(PARAM_MAIL_MODELE, "") || "").trim() || MODELE_MAIL_DEFAUT;
}

// Remplacement en une passe : un texte inséré qui contiendrait une balise n'est pas réinterprété.
function composerCorpsMail(ligne, recap, actions) {
  const valeurs = { titre: String(ligne.Titre || "").trim(), reference: "EMG " + ligne.id, recapitulatif: recap, actions: texteActionsMail(actions) };
  return modeleMail().replace(/\{(titre|reference|recapitulatif|actions)\}/g, (_, cle) => valeurs[cle]);
}

const PARAM_MAIL_GENERATION = "mail_suivi_generation";

async function appelerWebhookMail(param, donnees) {
  const url = String(lireParametreJson(param, "") || "").trim();
  if (!url) throw new Error("adresse non configurée : Paramètres → Messages");
  const jeton = lireJetonMail();
  const entetes = { "Content-Type": "application/json" };
  if (jeton) entetes["Authorization"] = "Bearer " + jeton; // facultatif : seulement si le webhook n8n en demande un
  const rep = await fetch(url, { method: "POST", headers: entetes, body: JSON.stringify(donnees) });
  if (!rep.ok) {
    const detail = (await rep.text().catch(() => "")).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 150);
    throw new Error("erreur " + rep.status + (detail ? " : " + detail : "") + (rep.status === 403 ? (jeton ? " — jeton envoyé : " + jeton.length + " caractères" : " — aucun jeton enregistré dans ce navigateur") : ""));
  }
  const json = await rep.json();
  return (Array.isArray(json) ? json[0] : json) || {};
}

// Notes transmises au LLM : sans les images ni les traces d'envois précédents.
function notesPourMail(texte) {
  return String(texte || "").split("\n").filter(l => !l.includes("✉️ Mail de suivi envoyé")).join("\n").replace(/!\[[^\]]*\]\([^)]*\)/g, "").trim();
}

async function genererRecapMail(idDemande, notes, actions) {
  const texte = String((await appelerWebhookMail(PARAM_MAIL_GENERATION, { demande: idDemande, notes, actions: texteActionsMail(actions) })).text || "").trim();
  if (!texte) throw new Error("réponse vide");
  return texte;
}

// Adresse saisie : e-mail seul, « Nom <e-mail> » ou nom exact d'un contact. Chaîne vide si rien de valide.
function adresseSaisie(texte, contacts) {
  const t = String(texte || "").trim();
  const contact = contacts.find(c => c.libelle === t || c.nom.toLowerCase() === t.toLowerCase());
  if (contact) return contact.mail;
  const m = t.match(/<([^<>]+)>$/);
  const mail = (m ? m[1] : t).trim();
  return /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(mail) ? mail : "";
}

// Ajoute la ligne datée à la main courante, relue juste avant pour ne pas écraser une saisie faite entre-temps.
async function tracerMailSuivi(idDemande, a, cc, objet) {
  const ligne = await lireDemandeFraiche(idDemande);
  const d = new Date(), date = String(d.getDate()).padStart(2, "0") + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + d.getFullYear();
  const trace = "**" + date + "** — ✉️ Mail de suivi envoyé à " + a.join(", ") + (cc.length ? " (copie : " + cc.join(", ") + ")" : "") + " — « " + objet + " »";
  const avant = String(ligne.Main_courante || "").trimEnd();
  await appliquerActions([["UpdateRecord", TABLE_PRINCIPALE, idDemande, { Main_courante: (avant ? avant + "\n\n" : "") + trace }]]);
}

async function lireDemandeFraiche(idDemande) {
  return tableVersLignes(await grist.docApi.fetchTable(TABLE_PRINCIPALE)).find(l => l.id === idDemande);
}

let mailSuiviOuvert = false;
async function ouvrirMailSuivi(idDemande) {
  if (mailSuiviOuvert) return;
  mailSuiviOuvert = true;
  const fond = document.createElement("div");
  fond.className = "modale-fond"; fond.id = "modale-mail-suivi"; fond.style.display = "flex";
  fond.innerHTML =
    "<div class='modale-boite' style='width:720px;max-width:95vw;max-height:92vh;overflow:auto;'>" +
    "<div class='modale-titre'>✉️ Mail de suivi</div>" +
    "<div class='modale-champ'><label>Expéditeur</label><div>" + escapeHtml(MAIL_SUIVI_EXPEDITEUR) + "</div></div>" +
    "<div class='modale-champ'><label>Destinataires</label><div id='mail-a'></div></div>" +
    "<div class='modale-champ'><label>Copie</label><div id='mail-cc'></div></div>" +
    "<div class='modale-champ'><label>Ajouter un destinataire</label><div style='display:flex;gap:6px;'>" +
    "<input type='text' id='mail-ajout' list='mail-contacts' placeholder='Nom de contact ou adresse e-mail' style='flex:1;'><datalist id='mail-contacts'></datalist>" +
    "<button type='button' class='btn-secondaire' id='mail-ajout-a'>+ Destinataire</button><button type='button' class='btn-secondaire' id='mail-ajout-cc'>+ Copie</button></div></div>" +
    "<div class='modale-champ'><label>Objet</label><input type='text' id='mail-objet'></div>" +
    "<div class='modale-champ'><label>Message</label><textarea id='mail-corps' rows='18' style='width:100%;box-sizing:border-box;'></textarea></div>" +
    "<div class='modale-msg' id='mail-msg'>Préparation du mail…</div>" +
    "<div style='display:flex;gap:8px;justify-content:flex-end;'>" +
    "<button type='button' class='btn-secondaire' id='mail-annuler'>Annuler</button>" +
    "<button type='button' class='btn-secondaire' id='mail-confirmer' disabled>Envoyer</button></div></div>";
  document.body.appendChild(fond);
  const el = id => fond.querySelector("#" + id);
  const message = (texte, erreur) => { el("mail-msg").textContent = texte; el("mail-msg").className = "modale-msg" + (erreur ? " erreur" : ""); };
  let ferme = false, envoiEnCours = false;
  const fermer = () => { if (envoiEnCours) return; ferme = true; mailSuiviOuvert = false; fond.remove(); };
  el("mail-annuler").addEventListener("click", fermer);
  fond.addEventListener("mousedown", e => { if (e.target === fond) fermer(); });

  // Destinataires : le demandeur et le BRM sont proposés d'office, les autres s'ajoutent ici.
  const dest = { a: [], cc: [] };
  let contacts = [];
  const afficherDest = () => {
    ["a", "cc"].forEach(type => {
      const zone = el("mail-" + type);
      zone.innerHTML = dest[type].map(m => "<span class='mail-puce' style='display:inline-block;background:#eef2ff;border-radius:12px;padding:2px 8px;margin:2px 4px 2px 0;'>" + escapeHtml(m) +
        (m === MAIL_SUIVI_COPIE_BRM && brmAuto ? " <span title='Ajouté automatiquement : Ref BRM renseignée'>🔒</span>"
          : " <button type='button' title='Retirer' data-mail=\"" + escapeHtml(m) + "\" style='border:none;background:none;cursor:pointer;padding:0 2px;'>×</button>") + "</span>").join("") || "—";
      zone.querySelectorAll("button[data-mail]").forEach(b => b.addEventListener("click", () => {
        dest[type] = dest[type].filter(m => m !== b.getAttribute("data-mail")); afficherDest();
      }));
    });
  };
  let brmAuto = false;
  const ajouterDest = (type) => {
    const mail = adresseSaisie(el("mail-ajout").value, contacts);
    if (!mail) { message("Contact sans e-mail ou adresse invalide.", true); return; }
    if (dest.a.concat(dest.cc).some(m => m.toLowerCase() === mail.toLowerCase())) { message("Cette adresse est déjà dans la liste.", true); return; }
    dest[type].push(mail); el("mail-ajout").value = ""; message(""); afficherDest();
  };
  el("mail-ajout-a").addEventListener("click", () => ajouterDest("a"));
  el("mail-ajout-cc").addEventListener("click", () => ajouterDest("cc"));
  el("mail-ajout").addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); ajouterDest("a"); } });

  let ligne;
  try {
    await fileEcritures; // la saisie en cours (main courante, RIDA) est enregistrée avant lecture
    ligne = await lireDemandeFraiche(idDemande);
    const rida = tableVersLignes(await grist.docApi.fetchTable(TABLE_RIDA));
    await chargerParametres();
    if (ferme) return;
    const actions = actionsAVenir(rida, idDemande);
    const acteurs = tableVersLignes(await grist.docApi.fetchTable(TABLE_ACTEURS));
    if (ferme) return;
    contacts = acteurs.map(a => ({ id: a.id, nom: String(a.Nom_et_Prenom || "").trim(), mail: adresseSaisie(a.mail, []) })).filter(c => c.mail)
      .map(c => Object.assign(c, { libelle: c.nom + " <" + c.mail + ">" }));
    el("mail-contacts").innerHTML = contacts.map(c => "<option value=\"" + escapeHtml(c.libelle) + "\"></option>").join("");
    const demandeurs = refListVersIds(ligne.Sponsor);
    dest.a = [...new Set(contacts.filter(c => demandeurs.includes(c.id)).map(c => c.mail))];
    brmAuto = !!refBrmMail(ligne);
    if (brmAuto) dest.cc.push(MAIL_SUIVI_COPIE_BRM);
    afficherDest();
    el("mail-objet").value = objetMailSuivi(ligne);
    let recap = "", alerte = "";
    const notes = notesPourMail(ligne.Main_courante);
    if (!notes) alerte = "Main courante vide : aucun récapitulatif généré.";
    else {
      try { recap = await genererRecapMail(idDemande, notes, actions); }
      catch (e) { alerte = "Génération IA impossible (" + e.message + "). Rédigez le récapitulatif à la main."; }
    }
    if (ferme) return;
    el("mail-corps").value = composerCorpsMail(ligne, recap, actions);
    const url = String(lireParametreJson(PARAM_MAIL_WEBHOOK, "") || "").trim();
    if (!url) { message("Envoi non configuré : Paramètres → Messages → Envoi du mail de suivi.", true); return; }
    message(alerte || "Relisez et corrigez avant d'envoyer.", !!alerte);
    el("mail-confirmer").disabled = false;
  } catch (e) {
    if (!ferme) message("Préparation impossible : " + e.message, true);
    return;
  }

  el("mail-confirmer").addEventListener("click", async () => {
    const objet = el("mail-objet").value.trim(), corps = el("mail-corps").value.trim();
    if (el("mail-ajout").value.trim()) { message("Une adresse est saisie mais pas ajoutée : cliquez sur « + Destinataire » ou « + Copie », ou videz le champ.", true); return; }
    if (!dest.a.length) { message("Ajoutez au moins un destinataire.", true); return; }
    if (!objet || !corps) { message("L'objet et le message sont obligatoires.", true); return; }
    envoiEnCours = true;
    const verrouiller = v => fond.querySelectorAll("button, input, textarea").forEach(x => { x.disabled = v; });
    verrouiller(true);
    message("Envoi en cours…");
    let reponse;
    try {
      reponse = await appelerWebhookMail(PARAM_MAIL_WEBHOOK, { demande: idDemande, a: dest.a, copie: dest.cc, objet, corps });
      if (reponse.envoye !== true) throw new Error("réponse inattendue");
    } catch (e) {
      envoiEnCours = false; verrouiller(false);
      message("Envoi non confirmé (" + e.message + "). Vérifiez que le mail n'est pas parti avant de réessayer.", true);
      return;
    }
    // Le mail est parti : on ne propose plus de renvoyer.
    let trace = reponse.trace === true;
    if (!trace) {
      try { await tracerMailSuivi(idDemande, dest.a, dest.cc, objet); trace = true; } catch (e) { console.error("Mail de suivi, trace :", e); }
    }
    envoiEnCours = false;
    if (trace) fermer();
    else {
      el("mail-annuler").disabled = false; el("mail-annuler").textContent = "Fermer";
      message("Mail envoyé, mais la ligne n'a pas pu être ajoutée à la main courante : ajoutez-la à la main.", true);
    }
    try { await rechargerEmergenceEtRafraichir(idDemande); } catch (e) { console.error("Mail de suivi, rechargement :", e); }
  });
}

(function initParametresMail() {
  const hook = document.getElementById("param-mail-webhook"), jeton = document.getElementById("param-mail-jeton"), btn = document.getElementById("param-mail-enregistrer");
  if (!hook || !jeton || !btn) return;
  btn.addEventListener("click", async () => {
    const msg = document.getElementById("param-mail-msg");
    const url = hook.value.trim();
    if (url && !/^https:\/\//i.test(url)) { msg.textContent = "L'adresse doit commencer par https://"; msg.className = "modale-msg erreur"; return; }
    try {
      const garde = sauverJetonMail(jeton.value);
      const champModele = document.getElementById("param-mail-modele");
      const modele = champModele ? champModele.value.trim() : "";
      if (modele && (!modele.includes("{recapitulatif}") || !modele.includes("{actions}"))) { msg.textContent = "Le modèle doit contenir {recapitulatif} et {actions}."; msg.className = "modale-msg erreur"; return; }
      const champGen = document.getElementById("param-mail-generation");
      const urlGen = champGen ? champGen.value.trim() : "";
      if (urlGen && !/^https:\/\//i.test(urlGen)) { msg.textContent = "L'adresse de génération doit commencer par https://"; msg.className = "modale-msg erreur"; return; }
      if (champGen) await ecrireParametreJson(PARAM_MAIL_GENERATION, urlGen, "Webhook de génération du récapitulatif");
      await ecrireParametreJson(PARAM_MAIL_WEBHOOK, url, "Webhook d'envoi du mail de suivi");
      if (champModele) await ecrireParametreJson(PARAM_MAIL_MODELE, modele === MODELE_MAIL_DEFAUT ? "" : modele, "Modèle du mail de suivi");
      msg.textContent = "Enregistré." + (lireJetonMail() ? " Jeton : " + lireJetonMail().length + " caractères." : " Sans jeton.") + (garde || !lireJetonMail() ? "" : " Ce navigateur refuse de le conserver : à ressaisir après chaque rechargement."); msg.className = "modale-msg";
    } catch (e) { msg.textContent = "Erreur : " + e.message; msg.className = "modale-msg erreur"; }
  });
})();
