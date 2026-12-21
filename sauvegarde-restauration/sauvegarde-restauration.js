// Sauvegarde / restauration Émergence — v1
// Sauvegarde : lit _grist_Tables / _grist_Tables_column (structure) + les lignes de chaque table cochée + les pièces jointes,
//   et produit UN fichier JSON.
// Restitution : recrée les tables absentes (colonnes simples → colonnes de référence → formules → liste d'affichage des références),
//   réimporte les lignes AVEC leurs identifiants d'origine (les références restent donc valables), recharge les pièces jointes.
function __demarrer() {
grist.ready({ requiredAccess: 'full' });

const FORMAT = "emergence-sauvegarde", VERSION_FORMAT = 1;
// Tables utilisées par le widget Émergence (les autres tables du document ne sont pas sauvegardées par défaut).
const TABLES_EMERGENCE = ["Emergence", "Emergence_Acteurs", "Emergence_PJ", "Emergence_Rida", "Emergence_Images", "Emergence_Templates",
  "Emergence_Parametres", "Emergence_BalInno", "Emergence_Satisfaction", "Emergence_Historique", "Emergence_Session"];
const $ = (id) => document.getElementById(id);
const journal = (t) => { $("journal").textContent += t + "\n"; $("journal").scrollTop = 1e9; };
const statut = (id, t, cls) => { $(id).textContent = t; $(id).className = "statut" + (cls ? " " + cls : ""); };
const estRef = (t) => /^(Ref|RefList):/.test(t || "");
const tabLignes = (t, n) => Array.from({ length: n }, (_, i) => t[i]);

// ---------- lecture de la structure ----------
async function lireStructure() {
  const tabs = await grist.docApi.fetchTable("_grist_Tables");
  const cols = await grist.docApi.fetchTable("_grist_Tables_column");
  const tableDeRef = new Map(tabs.id.map((id, i) => [id, tabs.tableId[i]]));
  const colDeRef = new Map(cols.id.map((id, i) => [id, { table: tableDeRef.get(cols.parentId[i]), colId: cols.colId[i] }]));
  const res = new Map();
  tabs.id.forEach((id, i) => { if (!tabs.summarySourceTable || !tabs.summarySourceTable[i]) res.set(tabs.tableId[i], []); });
  cols.id.forEach((id, i) => {
    const table = tableDeRef.get(cols.parentId[i]), colId = cols.colId[i];
    if (!res.has(table) || /^gristHelper_/.test(colId) || colId === "id") return;
    const vis = cols.visibleCol && cols.visibleCol[i] ? colDeRef.get(cols.visibleCol[i]) : null;
    const deps = cols.recalcDeps && Array.isArray(cols.recalcDeps[i]) ? cols.recalcDeps[i].slice(1).map(r => (colDeRef.get(r) || {}).colId).filter(Boolean) : [];
    res.get(table).push({
      colId, label: cols.label[i], type: cols.type[i], isFormula: !!cols.isFormula[i], formula: cols.formula[i] || "",
      widgetOptions: cols.widgetOptions[i] || "", description: cols.description ? cols.description[i] || "" : "",
      visibleCol: vis ? vis.colId : null, recalcWhen: cols.recalcWhen ? cols.recalcWhen[i] || 0 : 0, recalcDeps: deps, _pos: cols.parentPos ? cols.parentPos[i] : i
    });
  });
  res.forEach(l => l.sort((a, b) => a._pos - b._pos));
  return res;
}

// ---------- pièces jointes ----------
async function jeton(lectureSeule) { return grist.docApi.getAccessToken({ readOnly: lectureSeule }); }
const versB64 = (buf) => { let s = "", u = new Uint8Array(buf); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
const depuisB64 = (b64) => Uint8Array.from(atob(b64), c => c.charCodeAt(0));


// ---------- widgets personnalisés (pages) : on copie telle quelle la configuration enregistrée par Grist / le Custom Widget Builder ----------
async function lireWidgetsPersonnalises() {
  const sec = await grist.docApi.fetchTable("_grist_Views_section"), vues = await grist.docApi.fetchTable("_grist_Views"), tabs = await grist.docApi.fetchTable("_grist_Tables");
  const res = [];
  sec.id.forEach((id, i) => {
    if (sec.parentKey[i] !== "custom") return;
    const ti = tabs.id.indexOf(sec.tableRef[i]), vi = vues.id.indexOf(sec.parentId[i]);
    if (ti < 0 || vi < 0) return;
    res.push({ table: tabs.tableId[ti], titre: sec.title[i] || "", page: vues.name[vi] || "", options: sec.options[i] || "" });
  });
  return res;
}
// ---------- sauvegarde ----------
let structure = null;
async function initSauvegarde() {
  try { structure = await lireStructure(); } catch (e) { statut("liste-tables", "Lecture impossible : " + e.message, "erreur"); return; }
  const presentes = TABLES_EMERGENCE.filter(t => structure.has(t));
  const autres = [...structure.keys()].filter(t => !TABLES_EMERGENCE.includes(t) && !t.startsWith("_grist"));
  $("liste-tables").className = "statut";
  $("liste-tables").innerHTML = presentes.concat(autres).map(t => "<label class='tbl'><input type='checkbox' data-t='" + t + "'" + (presentes.includes(t) ? " checked" : "") + "> " + t + "</label>").join("") ||
    "Aucune table Émergence trouvée.";
  $("btn-sauvegarder").disabled = false;
}
$("btn-sauvegarder").addEventListener("click", async () => {
  const tables = [...document.querySelectorAll("#liste-tables input:checked")].map(i => i.dataset.t);
  if (!tables.length) return statut("res-sauvegarde", "Coche au moins une table.", "erreur");
  statut("res-sauvegarde", "Sauvegarde en cours...");
  try {
    structure = await lireStructure();
    const sortie = { format: FORMAT, version: VERSION_FORMAT, date: new Date().toISOString(), tables: [], pieces_jointes: [], widgets: await lireWidgetsPersonnalises() };
    const idsPj = new Set();
    for (const t of tables) {
      const colonnes = structure.get(t).map(c => { const o = Object.assign({}, c); delete o._pos; return o; });
      const donnees = await grist.docApi.fetchTable(t);
      const lignes = { id: donnees.id };
      colonnes.filter(c => !c.isFormula).forEach(c => { lignes[c.colId] = donnees[c.colId]; });
      colonnes.filter(c => c.type === "Attachments" && !c.isFormula).forEach(c => (donnees[c.colId] || []).forEach(v => { if (Array.isArray(v)) v.slice(1).forEach(x => idsPj.add(x)); }));
      sortie.tables.push({ tableId: t, colonnes, lignes });
      journal("Table " + t + " : " + donnees.id.length + " ligne(s), " + colonnes.length + " colonne(s).");
    }
    if ($("opt-pj").checked && idsPj.size) {
      const meta = await grist.docApi.fetchTable("_grist_Attachments");
      const { token, baseUrl } = await jeton(true);
      for (const id of idsPj) {
        const i = meta.id.indexOf(id); if (i < 0) continue;
        const r = await fetch(baseUrl + "/attachments/" + id + "/download?auth=" + token);
        if (!r.ok) { journal("⚠ pièce jointe " + id + " non téléchargée (" + r.status + ")"); continue; }
        sortie.pieces_jointes.push({ id, nom: meta.fileName[i], type: meta.fileType[i], b64: versB64(await r.arrayBuffer()) });
      }
      journal(sortie.pieces_jointes.length + " pièce(s) jointe(s) sauvegardée(s).");
    }
    const blob = new Blob([JSON.stringify(sortie)], { type: "application/json" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob);
    a.download = "sauvegarde-emergence-" + new Date().toISOString().slice(0, 10) + ".json"; a.click();
    statut("res-sauvegarde", "Sauvegarde téléchargée (" + Math.round(blob.size / 1024) + " Ko).", "ok");
  } catch (e) { statut("res-sauvegarde", "Échec : " + e.message, "erreur"); journal(e.stack || e.message); }
});

// ---------- restitution ----------
let sauvegarde = null;
$("fichier").addEventListener("change", async (ev) => {
  const f = ev.target.files[0]; $("btn-restituer").disabled = true; if (!f) return;
  statut("apercu", "Lecture de « " + f.name + " »...");
  try {
    sauvegarde = JSON.parse(await f.text());
    if (sauvegarde.format !== FORMAT) throw new Error("ce fichier n'est pas une sauvegarde Émergence");
    statut("apercu", "Sauvegarde du " + sauvegarde.date.slice(0, 16).replace("T", " ") + " : " + sauvegarde.tables.map(t => t.tableId + " (" + t.lignes.id.length + ")").join(", ") + " · " + sauvegarde.pieces_jointes.length + " pièce(s) jointe(s).");
    $("btn-restituer").disabled = false;
  } catch (e) { sauvegarde = null; statut("apercu", "Fichier illisible : " + e.message, "erreur"); }
});
const TAILLE_LOT = 300;
async function lots(table, ids, valeurs) {
  for (let i = 0; i < ids.length; i += TAILLE_LOT) {
    const cols = {}; Object.keys(valeurs).forEach(k => { cols[k] = valeurs[k].slice(i, i + TAILLE_LOT); });
    await grist.docApi.applyUserActions([["BulkAddRecord", table, ids.slice(i, i + TAILLE_LOT), cols]]);
  }
}
$("btn-restituer").addEventListener("click", async () => {
  if (!sauvegarde || !confirm("Restituer la sauvegarde dans ce document ? (as-tu fait une copie si le document contient déjà des données ?)")) return;
  $("btn-restituer").disabled = true; $("journal").textContent = "";
  try {
    const existantes = await lireStructure();
    const remplacer = $("opt-remplacer").checked;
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
    for (const w of (sauvegarde.widgets || [])) {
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
    // 6b. (expérimental) page « Émergence » avec le widget Personnalisé, accès complet, relié à la table Emergence
    const urlWidget = $("url-widget").value.trim();
    if (urlWidget && !pagesCreees) {
      try {
        const tabs = await grist.docApi.fetchTable("_grist_Tables");
        const ti = tabs.id[tabs.tableId.indexOf("Emergence")];
        if (!ti) throw new Error("table Emergence absente");
        const r = await grist.docApi.applyUserActions([["CreateViewSection", ti, 0, "custom", null, null]]);
        const v = r.retValues[0];
        const def = JSON.stringify({ mode: "url", url: urlWidget, access: "full", pluginId: "", sectionId: "", widgetId: null, widgetDef: null, renderAfterReady: false });
        await grist.docApi.applyUserActions([
          ["UpdateRecord", "_grist_Views_section", v.sectionRef, { options: JSON.stringify({ customView: def }), title: "Émergence" }],
          ["UpdateRecord", "_grist_Views", v.viewRef, { name: "Émergence" }]]);
        journal("Page « Émergence » créée. Si le widget n'apparaît pas : sur cette page, ouvrir le panneau de droite → Personnalisé → saisir l'adresse ci-dessus et choisir l'accès « complet ».");
      } catch (e) { journal("⚠ Création de la page impossible (" + e.message + ") : ajouter la page à la main (voir docs/sauvegarde-restauration.md)."); }
    }
    journal("Terminé. Ajoute ensuite le widget Émergence (voir la procédure de restitution).");
    statut("apercu", "Restitution terminée.", "ok");
  } catch (e) { statut("apercu", "Échec : " + e.message, "erreur"); journal(e.stack || e.message); }
  $("btn-restituer").disabled = false;
});
initSauvegarde();
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', __demarrer); else __demarrer();
