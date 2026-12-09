// Migration Points de douleurs → Offres & Services — v1
// Outil à usage unique : pour les valeurs choisies, retire la valeur de Emergence.Typologie_de_la_demande et l'ajoute (sans doublon)
// à Emergence.Offres_Services, sous le nom d'offre indiqué. Met aussi à jour les listes proposées (Emergence_Parametres : clés
// « typologies » et « offres_services »). Tout est écrit en UNE seule action Grist (tout réussit ou tout échoue).
grist.ready({ requiredAccess: 'full' });

const VERSION = "1";
const TABLE = "Emergence", TABLE_PARAM = "Emergence_Parametres";
const COL_DOULEUR = "Typologie_de_la_demande", COL_OS = "Offres_Services";
const PARAM_DOULEURS = "typologies", PARAM_OS = "offres_services";
const el = (id) => document.getElementById(id);
el("version").textContent = "v" + VERSION;

let lignes = [], params = {}, valeursDouleur = [], offresExistantes = [];
let douleurEnListe = false, osEnListe = false;
let offresCreees = []; // offres créées dans cet outil (ajoutées à la liste proposée au moment de la migration)

function valeurs(v) { // Choice / ChoiceList / vide -> tableau de textes
  if (v === null || v === undefined || v === "") return [];
  if (Array.isArray(v)) return v.filter((x, i) => !(i === 0 && x === "L") && x !== null && x !== "" && typeof x !== "object").map(String);
  return [String(v)];
}
function norm(s) {
  return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}
function contientMots(grand, petit) { return petit.length >= 3 && (" " + grand + " ").includes(" " + petit + " "); }
function unique(l) { const vu = new Set(), r = []; l.forEach(x => { if (!vu.has(x)) { vu.add(x); r.push(x); } }); return r; }
function paramListe(cle) {
  const p = params[cle];
  if (!p || !p.valeur) return null;
  try { const v = JSON.parse(p.valeur); return Array.isArray(v) ? v.map(String) : null; } catch (e) { return null; }
}

// Propose une cible : valeur identique à une offre existante (cochée d'office) ; sinon offre contenue dans le libellé (proposée, non cochée).
function suggestion(v) {
  const n = norm(v);
  const egale = offresExistantes.find(o => norm(o) === n);
  if (egale) return { cible: egale, coche: false, info: "= offre existante (à cocher si c'est bien une offre)" };
  const contenues = offresExistantes.filter(o => contientMots(n, norm(o))).sort((a, b) => norm(b).length - norm(a).length);
  if (contenues.length) return { cible: contenues[0], coche: false, info: "contient « " + contenues[0] + " » (à confirmer)" };
  return { cible: v, coche: false, info: "" };
}

function toutesOffres() { return unique(offresExistantes.concat(offresCreees)); }
function majDatalist() { el("liste-offres").innerHTML = toutesOffres().map(o => "<option value=\"" + esc(o) + "\"></option>").join(""); }
function majInfosCibles() { // « nouvelle offre » quand la cible n'existe pas encore
  const connues = new Set(toutesOffres().map(norm));
  document.querySelectorAll("#corps tr").forEach(tr => {
    const c = tr.querySelector(".cible").value.trim(), info = tr.querySelector(".info");
    if (c && !connues.has(norm(c))) { info.className = "info info-ok"; info.textContent = "nouvelle offre « " + c + " » (sera créée)"; }
    else if (c) { info.className = "info info-ok"; info.textContent = "offre existante"; }
    else { info.className = "info"; info.textContent = ""; }
  });
}
function compter(v) { return lignes.filter(l => valeurs(l[COL_DOULEUR]).includes(v)).length; }

function mappingActuel() { // [{ valeur, cible }] des lignes cochées
  return [...document.querySelectorAll("#corps tr")].map(tr => ({
    valeur: tr.getAttribute("data-valeur"), coche: tr.querySelector(".case").checked, cible: tr.querySelector(".cible").value.trim()
  })).filter(m => m.coche && m.cible);
}

// Calcule les modifications ligne par ligne.
function calculer() {
  const map = new Map(mappingActuel().map(m => [m.valeur, m.cible]));
  const retirerDemandes = el("opt-retirer-demandes").checked;
  const modifs = [];
  lignes.forEach(l => {
    const dou = valeurs(l[COL_DOULEUR]);
    const aMigrer = dou.filter(v => map.has(v));
    if (!aMigrer.length) return;
    const os = valeurs(l[COL_OS]);
    const nouveauOs = unique(os.concat(aMigrer.map(v => map.get(v))));
    const nouveauDou = retirerDemandes ? dou.filter(v => !map.has(v)) : dou;
    modifs.push({ id: l.id, titre: l.Titre || "", douAvant: dou, osAvant: os, douApres: nouveauDou, osApres: nouveauOs });
  });
  return { map, modifs };
}

function dessinerSimulation() {
  const { map, modifs } = calculer();
  const nbMap = map.size;
  el("simulation").className = "statut";
  majInfosCibles();
  el("simulation").textContent = nbMap ? nbMap + " valeur(s) à migrer → " + modifs.length + " demande(s) modifiée(s)." : "Aucune valeur cochée : rien ne sera migré.";
  el("liste-creees").textContent = offresCreees.length ? "Offres à créer : " + offresCreees.join(", ") : "";
  el("corps-detail").innerHTML = modifs.map(m => "<tr><td>" + m.id + "</td><td>" + esc(m.titre) + "</td><td>" + esc(m.douAvant.join(", ")) + " → <b>" + esc(m.douApres.join(", ")) + "</b></td><td>" + esc(m.osAvant.join(", ")) + " → <b>" + esc(m.osApres.join(", ")) + "</b></td></tr>").join("");
  el("detail").style.display = modifs.length ? "" : "none";
  el("btn-migrer").disabled = !modifs.length && !offresCreees.length;
}
function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }

function csvSauvegarde(modifs) {
  const q = (v) => '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"';
  return "﻿" + ["id;titre;points_de_douleurs_avant;offres_services_avant"].concat(
    modifs.map(m => [m.id, q(m.titre), q(m.douAvant.join(" | ")), q(m.osAvant.join(" | "))].join(";"))).join("\n");
}
function afficherPourCopie(modifs) {
  el("zone-copie").value = csvSauvegarde(modifs).replace(/^﻿/, "");
  el("bloc-copie").style.display = "block"; el("msg-copie").textContent = "";
}
function telecharger(modifs) {
  try {
    const blob = new Blob([csvSauvegarde(modifs)], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = url; a.download = "sauvegarde_points_douleurs_" + new Date().toISOString().slice(0, 10) + ".csv";
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch (e) { console.error(e); return false; }
}
async function copierTexte() {
  const zone = el("zone-copie"), msg = el("msg-copie");
  try { await navigator.clipboard.writeText(zone.value); msg.textContent = "Copié."; }
  catch (e) { zone.focus(); zone.select(); let ok = false; try { ok = document.execCommand("copy"); } catch (e2) { /* ignoré */ } msg.textContent = ok ? "Copié." : "Sélectionné : fais Ctrl+C."; }
}

async function charger() {
  el("resultat").textContent = "";
  const t = await grist.docApi.fetchTable(TABLE);
  if (!(COL_DOULEUR in t)) throw new Error("colonne " + COL_DOULEUR + " absente de la table " + TABLE);
  if (!(COL_OS in t)) throw new Error("colonne " + COL_OS + " absente : lance d'abord l'outil de migration de structure");
  lignes = (t.id || []).map((id, i) => ({ id, Titre: t.Titre ? t.Titre[i] : "", [COL_DOULEUR]: t[COL_DOULEUR][i], [COL_OS]: t[COL_OS][i] }));
  params = {};
  try {
    const p = await grist.docApi.fetchTable(TABLE_PARAM);
    (p.id || []).forEach((id, i) => { if (p.Cle[i]) params[String(p.Cle[i])] = { id, valeur: p.Valeur[i] == null ? "" : String(p.Valeur[i]) }; });
  } catch (e) { params = {}; }
  const listeDou = paramListe(PARAM_DOULEURS), listeOs = paramListe(PARAM_OS);
  douleurEnListe = !!listeDou; osEnListe = !!listeOs;
  const usageOs = unique([].concat(...lignes.map(l => valeurs(l[COL_OS]))));
  offresExistantes = unique((listeOs || []).concat(usageOs));
  const usageDou = unique([].concat(...lignes.map(l => valeurs(l[COL_DOULEUR]))));
  valeursDouleur = unique((listeDou || []).concat(usageDou));
  offresCreees = [];
  majDatalist();
  el("corps").innerHTML = valeursDouleur.map(v => {
    const s = suggestion(v);
    return "<tr data-valeur=\"" + esc(v) + "\"><td><input type='checkbox' class='case'" + (s.coche ? " checked" : "") + "></td><td>" + esc(v) + "</td><td>" + compter(v) +
      "</td><td><input type='text' class='cible' list='liste-offres' value=\"" + esc(s.cible) + "\"></td><td class='info " + (s.coche ? "info-ok" : "info-sug") + "'>" + esc(s.info) + "</td></tr>";
  }).join("");
  el("corps").querySelectorAll("input").forEach(i => i.addEventListener("input", dessinerSimulation));
  el("opt-retirer-liste").disabled = !douleurEnListe;
  if (!douleurEnListe) el("opt-retirer-liste").parentElement.title = "Pas de liste enregistrée (clé « typologies ») : rien à retirer.";
  el("statut-chargement").style.display = "none"; el("zone").style.display = "block";
  dessinerSimulation();
}

el("btn-actualiser").addEventListener("click", () => charger().catch(e => { el("resultat").className = "statut erreur"; el("resultat").textContent = "Erreur : " + e.message; }));
["opt-retirer-demandes", "opt-retirer-liste", "opt-ajouter-liste"].forEach(id => el(id).addEventListener("change", dessinerSimulation));
el("btn-sauvegarde").addEventListener("click", () => telecharger(calculer().modifs));
el("btn-afficher-copie").addEventListener("click", () => afficherPourCopie(calculer().modifs));
el("btn-copier").addEventListener("click", copierTexte);
function creerOffre() {
  const champ = el("nouvelle-offre"), v = champ.value.trim();
  if (!v) return;
  if (!toutesOffres().some(o => norm(o) === norm(v))) offresCreees.push(v);
  champ.value = ""; majDatalist(); dessinerSimulation();
}
el("btn-creer-offre").addEventListener("click", creerOffre);
el("nouvelle-offre").addEventListener("keydown", (e) => { if (e.key === "Enter") creerOffre(); });
el("btn-tout-decocher").addEventListener("click", () => { document.querySelectorAll("#corps .case").forEach(c => { c.checked = false; }); dessinerSimulation(); });

el("btn-migrer").addEventListener("click", async () => {
  const { map, modifs } = calculer();
  const res = el("resultat"); res.className = "statut";
  if (!modifs.length && !offresCreees.length) { res.textContent = "Rien à migrer."; return; }
  const resume = [...map.entries()].map(([v, c]) => "• " + v + " → " + c + " : " + compter(v)).join("\n");
  if (!confirm((modifs.length ? "Migrer " + modifs.length + " demande(s) ?\n\n" + resume : "Créer " + offresCreees.length + " offre(s) dans la liste ?") + (offresCreees.length ? "\n\nOffres créées : " + offresCreees.join(", ") : "") + (modifs.length ? "\n\nUne sauvegarde CSV va être téléchargée d'abord." : ""))) return;
  el("btn-migrer").disabled = true;
  try {
    if (modifs.length) { telecharger(modifs); afficherPourCopie(modifs); }
    const retirerDemandes = el("opt-retirer-demandes").checked;
    const ouListe = (l) => (l.length ? ["L"].concat(l) : null);
    const actions = modifs.length ? [["BulkUpdateRecord", TABLE, modifs.map(m => m.id), {
      [COL_OS]: modifs.map(m => ouListe(m.osApres)),
      ...(retirerDemandes ? { [COL_DOULEUR]: modifs.map(m => ouListe(m.douApres)) } : {})
    }]] : [];
    const ecrireParam = (cle, valeur, desc) => {
      const texte = JSON.stringify(valeur), p = params[cle];
      actions.push(p ? ["UpdateRecord", TABLE_PARAM, p.id, { Valeur: texte }] : ["AddRecord", TABLE_PARAM, null, { Cle: cle, Valeur: texte, Description: desc }]);
    };
    if (el("opt-retirer-liste").checked && douleurEnListe) ecrireParam(PARAM_DOULEURS, paramListe(PARAM_DOULEURS).filter(v => !map.has(v)), "Liste des typologies de demande proposées (JSON)");
    if (el("opt-ajouter-liste").checked) ecrireParam(PARAM_OS, unique((paramListe(PARAM_OS) || []).concat(offresCreees, [...map.values()])), "Liste des offres et services proposés pour les demandes (JSON)");
    await grist.docApi.applyUserActions(actions);
    await charger();
    res.className = "statut ok";
    res.textContent = "Terminé : " + modifs.length + " demande(s) mises à jour. Recharge le widget Émergence ; tu peux retirer cet outil.";
  } catch (e) {
    res.className = "statut erreur";
    res.textContent = "Erreur, rien n'a été modifié : " + e.message;
    el("btn-migrer").disabled = false;
  }
});

charger().catch(e => { el("statut-chargement").className = "statut erreur"; el("statut-chargement").textContent = "Erreur de lecture : " + e.message; });
