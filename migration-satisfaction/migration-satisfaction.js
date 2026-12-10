// Création de la table Emergence_Satisfaction (réponses du formulaire de satisfaction) — v2
grist.ready({ requiredAccess: 'full' });

const TABLE = "Emergence_Satisfaction";
const CHOIX = ["Résolu", "Partiellement résolu", "Non résolu"];
const el = (id) => document.getElementById(id);
const dire = (id, t, cls) => { el(id).textContent = t; el(id).className = "statut" + (cls ? " " + cls : ""); };

async function lireEtat() {
  try {
    const tables = await grist.docApi.fetchTable("_grist_Tables");
    const ids = tables.tableId || [];
    const manque = ["Emergence", "Emergence_Acteurs"].filter(t => !ids.includes(t));
    if (manque.length) { dire("etat", "Table(s) introuvable(s) : " + manque.join(", ") + ".", "erreur"); return; }
    if (ids.includes(TABLE)) { dire("etat", "La table " + TABLE + " existe déjà. Si elle vient d'une version précédente de cet outil, « Mettre à jour » applique les règles actuelles : Demandeur calculé depuis le projet, date de réponse = date du jour par défaut."); el("btn-maj").disabled = false; return; }
    dire("etat", "La table " + TABLE + " n'existe pas encore : prête à être créée.");
    el("btn-creer").disabled = false;
  } catch (e) { dire("etat", "Erreur de lecture : " + e.message, "erreur"); }
}

el("btn-creer").addEventListener("click", async () => {
  el("btn-creer").disabled = true;
  try {
    await grist.docApi.applyUserActions([["AddTable", TABLE, [
      { id: "Demandeur", type: "Ref:Emergence_Acteurs", label: "Demandeur", isFormula: true, formula: "$Projet.Sponsor" },
      { id: "Projet", type: "Ref:Emergence", label: "Nom du projet" },
      { id: "Satisfaction", type: "Choice", label: "Satisfaction vis-à-vis de l'irritant", widgetOptions: JSON.stringify({ choices: CHOIX }) },
      { id: "Irritants_non_resolus", type: "Text", label: "Irritants non résolus" },
      { id: "Date_reponse", type: "Date", label: "Date de réponse", isFormula: false, formula: "TODAY()", recalcWhen: 0, recalcDeps: null }
    ]]]);
    dire("resultat", "Table " + TABLE + " créée. Suite : docs/formulaire-satisfaction-grist.md (colonnes affichées des listes Demandeur et Projet, puis formulaire).", "ok");
  } catch (e) {
    dire("resultat", "Échec : " + e.message, "erreur");
    el("btn-creer").disabled = false;
  }
});
el("btn-maj").addEventListener("click", async () => {
  el("btn-maj").disabled = true;
  try {
    await grist.docApi.applyUserActions([
      ["ModifyColumn", TABLE, "Demandeur", { type: "Ref:Emergence_Acteurs", isFormula: true, formula: "$Projet.Sponsor" }],
      ["ModifyColumn", TABLE, "Date_reponse", { type: "Date", isFormula: false, formula: "TODAY()", recalcWhen: 0, recalcDeps: null }]
    ]);
    dire("resultat", "Table mise à jour. Retirez le champ Demandeur du formulaire s'il y figurait (il est maintenant calculé).", "ok");
  } catch (e) { dire("resultat", "Échec : " + e.message, "erreur"); el("btn-maj").disabled = false; }
});
lireEtat();
