// Flag 🛠️ sur les ateliers — v1
// Outil à usage unique : pour chaque ligne de Emergence_Rida dont la description contient « tenue d'un atelier »
// et qui ne commence pas déjà par un emoji (flag), ajoute « 🛠️ » en tête. Une seule action Grist (tout ou rien).
grist.ready({ requiredAccess: 'full' });

const TABLE = "Emergence_Rida", FLAG = "🛠️", CHAINE = "tenue d'un atelier";
let aModifier = [], toutes = null;

const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[’‘`]/g, "'");
// déjà un flag = la description commence par un pictogramme (🛠, 🎧, 🏢, 🚀, 📞, ...)
const aDejaUnFlag = (d) => /^\s*(\p{Extended_Pictographic})/u.test(d);
const $ = (id) => document.getElementById(id);
const msg = (t, cls) => { $("resultat").textContent = t; $("resultat").className = "statut" + (cls ? " " + cls : ""); };

async function lire() {
  msg("");
  try { toutes = await grist.docApi.fetchTable(TABLE); } catch (e) { $("statut").textContent = "Table " + TABLE + " introuvable : " + e.message; $("statut").className = "statut erreur"; return; }
  aModifier = [];
  let dejaFlag = 0;
  toutes.id.forEach((id, i) => {
    const d = String(toutes.Description[i] || "");
    if (!norm(d).includes(CHAINE)) return;
    if (aDejaUnFlag(d)) { dejaFlag++; return; }
    aModifier.push({ id, avant: d, apres: FLAG + " " + d.replace(/^\s+/, "") });
  });
  $("statut").textContent = aModifier.length + " ligne(s) à modifier · " + dejaFlag + " ligne(s) d'atelier déjà flaguée(s) · " + toutes.id.length + " ligne(s) RIDA au total.";
  $("statut").className = "statut";
  $("tableau").style.display = aModifier.length ? "" : "none";
  $("corps").innerHTML = aModifier.slice(0, 200).map(l => "<tr><td>" + l.id + "</td><td>" + esc(l.avant) + "</td><td>" + esc(l.apres) + "</td></tr>").join("");
  $("btn-appliquer").disabled = !aModifier.length;
}
const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

$("btn-actualiser").addEventListener("click", lire);
$("btn-sauvegarde").addEventListener("click", () => {
  if (!toutes) return;
  const q = (v) => '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"';
  const csv = "id;Description\n" + toutes.id.map((id, i) => id + ";" + q(toutes.Description[i])).join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
  a.download = "sauvegarde-descriptions-rida.csv"; a.click();
});
$("btn-appliquer").addEventListener("click", async () => {
  if (!aModifier.length || !confirm("Ajouter « " + FLAG + " » à " + aModifier.length + " ligne(s) RIDA ? (as-tu téléchargé la sauvegarde ?)")) return;
  try {
    await grist.docApi.applyUserActions([["BulkUpdateRecord", TABLE, aModifier.map(l => l.id), { Description: aModifier.map(l => l.apres) }]]);
    msg(aModifier.length + " ligne(s) modifiée(s).", "ok");
    await lire();
  } catch (e) { msg("Échec (rien n'a été modifié) : " + e.message, "erreur"); }
});
lire();
