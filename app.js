'use strict';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const vue = $('#vue');
let D; // données du voyage déchiffrées

/* ---------- Code d'accès : AES-GCM, clé dérivée du code, gardée non extractible sur l'appareil ---------- */
const octets = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0));
const base = () => new Promise((ok, ko) => {
  const r = indexedDB.open('carnet', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('cles');
  r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error);
});
async function cleGardee(cle) {
  const o = (await base()).transaction('cles', cle ? 'readwrite' : 'readonly').objectStore('cles');
  return new Promise((ok, ko) => {
    const r = cle ? o.put(cle, 'cle') : o.get('cle');
    r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error);
  });
}
async function deriver(code, coffre) {
  const brut = await crypto.subtle.importKey('raw', new TextEncoder().encode(code.toLowerCase().replace(/[^a-z0-9]/g, '')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: octets(coffre.sel), iterations: coffre.tours }, brut, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
}
async function ouvrir(cle, coffre) {
  const clair = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: octets(coffre.iv) }, cle, octets(coffre.donnees));
  return JSON.parse(new TextDecoder().decode(clair));
}

/* ---------- Suivi personnel, enregistré sur ce téléphone ---------- */
const VIDE = { coches: {}, notes: {}, depenses: [], taux: null };
let S = { ...VIDE, ...JSON.parse(localStorage.getItem('suivi') || '{}') };
function garder() {
  try { localStorage.setItem('suivi', JSON.stringify(S)); }
  catch { alert('Enregistrement impossible : la mémoire du téléphone est pleine.'); }
}
const taux = () => S.taux || D.tauxEuro;
const enEuros = d => d.devise === 'EUR' ? d.montant : d.montant / taux();
const euros = n => n.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });
const total = l => euros(l.reduce((t, d) => t + enEuros(d), 0));

/* ---------- Dates ---------- */
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const aujourdhui = () => new URLSearchParams(location.search).get('date') || iso(new Date());
const joli = (d, o = { weekday: 'long', day: 'numeric', month: 'long' }) => new Date(d + 'T12:00').toLocaleDateString('fr-FR', o);
const jourDe = date => D.jours.find(j => j.date === date);

/* ---------- Morceaux d'écran ---------- */
const ETATS = { confirmer: 'à confirmer', estime: 'durée estimée', source: 'durée vérifiée', ok: 'confirmé' };
const etat = e => e ? `<span class="etat ${e === 'ok' || e === 'source' ? 'ok' : ''}">${ETATS[e]}</span>` : '';
const point = l => `${l.lat},${l.lon}`;
const adresse = l => l.adresse || point(l);
function guidage(l, via = []) {
  const v = via.length ? '&waypoints=' + encodeURIComponent(via.map(i => point(D.lieux[i])).join('|')) : '';
  return `<a class="bouton plein" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=${encodeURIComponent(adresse(l))}${v}">M'y conduire</a>
  <a class="bouton" href="geo:${point(l)}?q=${point(l)}(${encodeURIComponent(l.nom)})">Autre GPS</a>`;
}
const coche = (id, texte, plus = '') => `<label class="coche"><input type="checkbox" data-coche="${esc(id)}" ${S.coches[id] ? 'checked' : ''}><span><span class="${S.coches[id] ? 'fait' : ''}">${esc(texte)}</span> ${plus}</span></label>`;
const NOMS = { voiture: 'En voiture', '4x4': 'En 4x4 avec chauffeur', chauffeur: 'Avec chauffeur', transfert: 'Transfert' };
function trajet(t) {
  if (t.mode === 'avion') return `<div class="bloc"><div class="entre"><strong>${esc(t.texte)}</strong>${etat(t.etat)}</div><p>${esc(t.detail)}</p></div>`;
  const a = D.lieux[t.a], via = (t.via || []).map(i => D.lieux[i].nom).join(' et ');
  return `<div class="bloc"><div class="entre"><small>${NOMS[t.mode]}${t.allerRetour ? ', aller-retour' : ''}</small>${etat(t.etat)}</div>
  <p><strong>${esc(D.lieux[t.de].nom)} → ${esc(a.nom)}</strong>${via ? `<br><span class="doux">par ${esc(via)}</span>` : ''}</p>
  <p><span class="chiffre">${esc(t.realiste)}</span> pour environ ${t.km} km<br><small>${esc(t.theorique)} en théorie, arrêts non compris</small></p>
  ${t.piste ? '<p class="doux">Piste : suivre le chauffeur. Votre position reste visible sur la carte.</p>' : `<div class="rang">${guidage(a, t.via)}</div>`}</div>`;
}
function contact(c) {
  const n = (c.tel || '').replace(/[^\d+]/g, ''), w = (c.whatsapp || '').replace(/\D/g, '');
  return `<div class="ligne"><strong>${esc(c.nom)}</strong>${c.note ? `<br><small>${esc(c.note)}</small>` : ''}
  ${n || w || c.mail ? `<div class="rang">${n ? `<a class="bouton" href="tel:${n}">Appeler le ${esc(c.tel)}</a>` : ''}${w ? `<a class="bouton" href="https://wa.me/${w}">WhatsApp</a>` : ''}${c.mail ? `<a class="bouton" href="mailto:${esc(c.mail)}">E-mail</a>` : ''}</div>` : `<br><small>À compléter</small>`}</div>`;
}

/* ---------- Pages ---------- */
function pageJour(date) {
  const j = jourDe(date), i = D.jours.indexOf(j), av = D.jours[i - 1], ap = D.jours[i + 1], h = j.hebergement;
  const dep = S.depenses.filter(d => d.date === date);
  vue.innerHTML = `<small>Jour ${i + 1} sur ${D.jours.length}, ${joli(date)}</small><h1>${esc(j.titre)}</h1>
  ${j.alertes ? `<div class="alerte" role="note">${j.alertes.map(a => `<p>${esc(a)}</p>`).join('')}</div>` : ''}
  <h2>Programme</h2><div class="bloc">${j.etapes.map(e => coche(e.id, e.texte, etat(e.etat) + (e.lieu ? ` <a href="https://www.google.com/maps/search/?api=1&query=${point(D.lieux[e.lieu])}" target="_blank" rel="noopener">Voir le lieu</a>` : ''))).join('')}</div>
  ${j.trajets.length ? `<h2>Trajets</h2>${j.trajets.map(trajet).join('')}` : ''}
  <h2>Carte du jour</h2><div class="mini" id="mini"></div><div class="rang"><a class="bouton" href="#carte/${date}">Agrandir et voir ma position</a></div>
  ${h ? `<h2>Ce soir</h2><div class="bloc"><div class="entre"><strong>${esc(h.nom)}</strong>${etat(h.etat)}</div><p>${esc(h.formule)}</p>${h.adresse ? `<p>${esc(h.adresse)}</p>` : ''}
  ${j.nuit === 'chegaga' ? '' : `<div class="rang">${guidage(h.lat ? h : { ...D.lieux[j.nuit], adresse: h.adresse })}</div>`}${h.lat || h.adresse ? '' : '<p><small>Adresse inconnue pour l\'instant : le guidage mène au centre de la localité.</small></p>'}</div>` : ''}
  <h2>Contacts du jour</h2><div class="bloc">${j.contacts.map(id => contact(D.contacts.find(c => c.id === id))).join('')}</div>
  <h2><label for="note">Note du jour</label></h2><textarea id="note" data-note="${date}" placeholder="Ce qui s'est vraiment passé">${esc(S.notes[date])}</textarea>
  <h2>Dépenses du jour${dep.length ? ` : ${total(dep)}` : ''}</h2>
  ${dep.length ? `<div class="bloc">${dep.map(d => `<div class="ligne entre"><span>${esc(d.quoi)}<br><small>${d.montant.toLocaleString('fr-FR')} ${d.devise === 'EUR' ? '€' : 'dirhams'}</small></span><button class="bouton" data-suppr="${d.id}" aria-label="Supprimer ${esc(d.quoi)}">Supprimer</button></div>`).join('')}</div>` : ''}
  <form class="depense" data-date="${date}"><input name="quoi" placeholder="Quoi ? Par exemple : déjeuner" aria-label="Nature de la dépense" required maxlength="80"><input name="montant" inputmode="decimal" placeholder="Montant" aria-label="Montant" required><select name="devise" aria-label="Devise"><option value="MAD">Dirhams</option><option value="EUR">Euros</option></select><button class="bouton">Ajouter la dépense</button></form>
  <div class="rang" style="justify-content:space-between;margin-top:28px">${av ? `<a class="bouton" href="#jour/${av.date}">Jour précédent</a>` : '<span></span>'}${ap ? `<a class="bouton" href="#jour/${ap.date}">Jour suivant</a>` : ''}</div>`;
  const m = creerCarte('mini', { dragging: false, zoomControl: false, scrollWheelZoom: false, doubleClickZoom: false, touchZoom: false, keyboard: false, boxZoom: false });
  dessiner(m, date);
}
function aConfirmer() {
  const l = D.jours.flatMap(j => [
    ...j.trajets.filter(t => t.etat === 'confirmer').map(t => [t.texte || `${NOMS[t.mode]} : ${D.lieux[t.de].nom} → ${D.lieux[t.a].nom}`, j.date]),
    ...j.etapes.filter(e => e.etat === 'confirmer').map(e => [e.texte, j.date])]);
  const nuits = new Map(); D.jours.forEach(j => j.hebergement?.etat === 'confirmer' && !nuits.has(j.hebergement.nom) && nuits.set(j.hebergement.nom, j.date));
  return [...[...nuits].map(([n, d]) => [n, d]), ...l].sort((a, b) => a[1] < b[1] ? -1 : 1);
}
function pageAccueil() { // avant ou après le voyage
  const auj = aujourdhui(), debut = D.jours[0].date, avant = auj < debut;
  const n = Math.round((new Date(debut + 'T12:00') - new Date(auj + 'T12:00')) / 864e5);
  vue.innerHTML = `<small>${esc(D.titre)}</small><h1>${avant ? `Départ dans ${n} jour${n > 1 ? 's' : ''}` : 'Voyage terminé'}</h1>
  <div class="rang"><a class="bouton plein" href="#jour/${debut}">Voir le premier jour</a></div>
  ${avant ? `<h2>À préparer</h2><div class="bloc">${D.preparation.map(p => coche(p.id, p.texte)).join('')}</div>${blocConfirmer()}` : blocDepenses()}`;
}
const blocConfirmer = () => { const l = aConfirmer(); return `<h2>Reste à confirmer (${l.length + D.aConfirmer.length})</h2><div class="bloc">${D.aConfirmer.map(t => `<div class="ligne">${esc(t)}</div>`).join('')}${l.map(([t, d]) => `<a class="ligne" href="#jour/${d}"><span>${esc(t)}</span><small>${joli(d, { day: 'numeric', month: 'short' })}</small></a>`).join('')}</div>`; };
const blocDepenses = () => `<h2>Dépenses du voyage</h2><div class="bloc"><p class="chiffre">${total(S.depenses)}</p><p class="doux">${S.depenses.length} dépense(s) saisie(s). Non compris dans le prix de l'agence : ${esc(D.nonCompris)}</p>
  <label>Dirhams pour 1 euro<input id="taux" inputmode="decimal" value="${String(taux()).replace('.', ',')}"></label></div>`;
function pageJours() {
  const auj = aujourdhui();
  vue.innerHTML = `<h1>Les ${D.jours.length} jours</h1><div class="bloc">${D.jours.map(j => {
    const r = j.trajets.filter(t => t.realiste).map(t => t.realiste).join(' + ');
    return `<a class="ligne ${j.date === auj ? 'present' : ''}" href="#jour/${j.date}"><span><small>${joli(j.date, { weekday: 'short', day: 'numeric', month: 'short' })}</small><br><strong>${esc(j.titre)}</strong></span><small>${r}</small></a>`;
  }).join('')}</div>`;
}
function pageContacts() {
  const g = [...new Set(D.contacts.map(c => c.groupe))];
  vue.innerHTML = `<h1>Contacts</h1>${g.map(n => `<h2>${esc(n)}</h2><div class="bloc">${D.contacts.filter(c => c.groupe === n).map(contact).join('')}</div>`).join('')}`;
}
function pagePlus() {
  vue.innerHTML = `<h1>Suivi du voyage</h1>${blocDepenses()}
  <h2>Sauvegarde</h2><div class="bloc"><p>Vos notes, dépenses et étapes cochées sont seulement sur ce téléphone. Pensez à les sauvegarder régulièrement.</p>
  <div class="rang"><button class="bouton plein" id="exporter">Sauvegarder</button><label class="bouton">Restaurer<input type="file" id="importer" accept=".json,application/json" hidden></label></div></div>
  ${blocConfirmer()}<h2>Préparation</h2><div class="bloc">${D.preparation.map(p => coche(p.id, p.texte)).join('')}</div>
  <p class="doux">Programme mis à jour le ${joli(D.maj, { day: 'numeric', month: 'long', year: 'numeric' })}.</p>`;
}

/* ---------- Cartes ---------- */
function creerCarte(id, options) {
  const c = L.map(id, options);
  c.attributionControl.setPrefix(false);
  L.polygon(D.cote, { stroke: false, fillColor: '#efe6d2', fillOpacity: 1, interactive: false }).addTo(c); // fond visible sans réseau
  c.createPane('tuiles').style.zIndex = 450; c.getPane('tuiles').style.pointerEvents = 'none';
  c.createPane('dessus').style.zIndex = 500;
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { pane: 'tuiles', maxZoom: 18, crossOrigin: '', attribution: '© contributeurs OpenStreetMap' }).addTo(c);
  c.calque = L.layerGroup().addTo(c);
  return c;
}
function dessiner(c, date) {
  c.calque.clearLayers();
  const jours = date === 'tout' ? D.jours : [jourDe(date)], lieux = new Set(), bornes = [];
  for (const j of jours) {
    if (j.nuit) lieux.add(j.nuit);
    j.etapes.forEach(e => e.lieu && lieux.add(e.lieu));
    for (const t of j.trajets) if (t.trace) {
      [t.de, t.a, ...(t.via || [])].forEach(l => lieux.add(l));
      const p = D.traces[t.trace]; bornes.push(...p);
      L.polyline(p, { pane: 'dessus', color: t.piste ? '#a33d00' : '#24389c', weight: 5, opacity: .85, dashArray: t.piste ? '8 9' : null, interactive: false }).addTo(c.calque);
    }
  }
  for (const id of lieux) {
    const l = D.lieux[id]; bornes.push([l.lat, l.lon]);
    L.circleMarker([l.lat, l.lon], { pane: 'dessus', radius: 7, color: '#fff', weight: 2, fillColor: '#a33d00', fillOpacity: 1, interactive: false })
      .bindTooltip(esc(l.nom.replace(/ \(position.*/, '')), { permanent: true, direction: 'right', offset: [8, 0], className: 'nomLieu' }).addTo(c.calque);
  }
  c.fitBounds(bornes, { padding: [36, 36], maxZoom: 13 });
}
let grande, suivi = null, moi, cercle, jourCarte;
function pageCarte(date) {
  $('#pageCarte').hidden = false;
  jourCarte = date || (jourDe(aujourdhui()) ? aujourdhui() : 'tout');
  const s = $('#choixJour');
  s.innerHTML = `<option value="tout">Tout le voyage</option>` + D.jours.map(j => `<option value="${j.date}">${joli(j.date, { day: 'numeric', month: 'short' })} : ${esc(j.titre)}</option>`).join('');
  s.value = jourCarte;
  grande ??= creerCarte('carte', {});
  grande.invalidateSize(); dessiner(grande, jourCarte); infoCarte();
}
function infoCarte(texte) {
  if (texte) return $('#infoCarte').textContent = texte;
  let t = navigator.onLine ? '' : 'Hors connexion : fond simplifié, tracés et position disponibles. ';
  if (moi) {
    const p = moi.getLatLng(), j = jourDe(jourCarte), but = j && (j.trajets.findLast(x => x.a)?.a || j.nuit);
    t += `Position à ${Math.round(cercle.getRadius())} m près.`;
    if (but) t += ` ${D.lieux[but].nom} à ${(grande.distance(p, [D.lieux[but].lat, D.lieux[but].lon]) / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} km à vol d'oiseau.`;
  }
  $('#infoCarte').textContent = t;
}
function arreterPosition() {
  if (suivi !== null) navigator.geolocation.clearWatch(suivi);
  suivi = null; moi?.remove(); cercle?.remove(); moi = cercle = null;
  $('#position').textContent = 'Ma position'; $('#position').classList.remove('plein');
}
$('#position').onclick = () => {
  if (suivi !== null) { arreterPosition(); return infoCarte(); }
  if (!navigator.geolocation) return infoCarte('Ce navigateur ne donne pas la position.');
  infoCarte('Recherche de votre position…');
  $('#position').textContent = 'Arrêter'; $('#position').classList.add('plein');
  suivi = navigator.geolocation.watchPosition(({ coords: c }) => {
    const p = [c.latitude, c.longitude];
    if (!moi) {
      cercle = L.circle(p, { pane: 'dessus', radius: c.accuracy, color: '#0a7cff', weight: 1, fillOpacity: .15, interactive: false }).addTo(grande);
      moi = L.circleMarker(p, { pane: 'dessus', radius: 9, color: '#fff', weight: 3, fillColor: '#0a7cff', fillOpacity: 1, interactive: false }).addTo(grande);
      grande.setView(p, 14);
    } else { moi.setLatLng(p); cercle.setLatLng(p).setRadius(c.accuracy); if (!grande.getBounds().pad(-.2).contains(p)) grande.panTo(p); }
    infoCarte();
  }, e => {
    if (e.code === 1) { arreterPosition(); infoCarte('Position refusée. Autorisez la localisation pour cette application dans les réglages du téléphone.'); }
    else infoCarte('Position introuvable pour le moment. Placez-vous à ciel ouvert.');
  }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 });
};
$('#choixJour').onchange = e => { location.hash = '#carte/' + e.target.value; };
addEventListener('online', () => D && infoCarte()); addEventListener('offline', () => D && infoCarte());

/* ---------- Navigation et saisies ---------- */
function afficher(haut = true) {
  if (!D) return;
  const [page, date] = location.hash.slice(1).split('/'), auj = aujourdhui();
  const connu = date === 'tout' || jourDe(date) ? date : null;
  $('#menu').hidden = false; vue.hidden = page === 'carte';
  if (page !== 'carte') { $('#pageCarte').hidden = true; arreterPosition(); }
  if (page === 'jours') pageJours();
  else if (page === 'carte') pageCarte(connu);
  else if (page === 'contacts') pageContacts();
  else if (page === 'plus') pagePlus();
  else if (jourDe(connu || auj)) pageJour(jourDe(connu) ? connu : auj);
  else pageAccueil();
  const actif = ['jours', 'carte', 'contacts', 'plus'].includes(page) ? page : connu && connu !== auj ? 'jours' : 'jour';
  document.querySelectorAll('#menu a').forEach(a => { const o = a.hash === '#' + actif; a.classList.toggle('actif', o); o ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'); });
  if (haut) scrollTo(0, 0);
}
addEventListener('hashchange', () => afficher());
const nombre = t => { const n = Number(t.replace(/\s/g, '').replace(',', '.')); return n > 0 && n < 1e7 ? n : null; };
vue.addEventListener('input', e => { if (e.target.dataset.note) { S.notes[e.target.dataset.note] = e.target.value; garder(); } });
vue.addEventListener('change', async e => {
  const t = e.target;
  if (t.dataset.coche) { S.coches[t.dataset.coche] = t.checked; garder(); t.nextElementSibling.firstElementChild.classList.toggle('fait', t.checked); }
  if (t.id === 'taux') { const n = nombre(t.value); if (n) { S.taux = n; garder(); } afficher(false); }
  if (t.id === 'importer' && t.files[0]) {
    try {
      const s = JSON.parse(await t.files[0].text());
      const bon = s.coches && s.notes && typeof s.coches === 'object' && typeof s.notes === 'object' && Array.isArray(s.depenses)
        && s.depenses.every(d => Number.isFinite(d.montant) && ['MAD', 'EUR'].includes(d.devise) && Number.isFinite(d.id) && jourDe(d.date));
      if (!bon) throw 0;
      if (confirm('Remplacer le suivi de ce téléphone par celui de la sauvegarde ?')) { S = { ...VIDE, ...s, taux: s.taux > 0 ? Number(s.taux) : null }; garder(); }
    } catch { alert('Ce fichier n\'est pas une sauvegarde de cette application.'); }
    afficher();
  }
});
vue.addEventListener('submit', e => {
  const f = e.target; if (!f.matches('.depense')) return;
  e.preventDefault();
  const n = nombre(f.montant.value);
  if (!n) { f.montant.setCustomValidity('Saisir un montant, par exemple 120 ou 12,50'); f.montant.reportValidity(); f.montant.oninput = () => f.montant.setCustomValidity(''); return; }
  S.depenses.push({ id: Date.now(), date: f.dataset.date, quoi: f.quoi.value.trim(), montant: n, devise: f.devise.value }); garder(); afficher(false);
});
vue.addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.suppr && confirm('Supprimer cette dépense ?')) { S.depenses = S.depenses.filter(d => d.id != b.dataset.suppr); garder(); afficher(false); }
  if (b.id === 'exporter') {
    const f = new File([JSON.stringify(S, null, 1)], `suivi-maroc-${iso(new Date())}.json`, { type: 'application/json' });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(f), download: f.name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1e4);
  }
});

/* ---------- Démarrage ---------- */
let charge = 0;
async function demarrer() {
  let coffre;
  try { const r = await fetch('voyage.json'); if (!r.ok) throw 0; coffre = await r.json(); }
  catch { if (!D) vue.innerHTML = '<h1>Programme introuvable</h1><p>Connectez-vous à Internet une première fois, puis rouvrez l\'application.</p>'; return; }
  charge = Date.now();
  try { const cle = await cleGardee(); if (cle) { D = await ouvrir(cle, coffre); return afficher(); } } catch { /* code changé : on le redemande */ }
  D = null; $('#menu').hidden = true; $('#pageCarte').hidden = true; vue.hidden = false;
  vue.innerHTML = `<h1>Carnet de route</h1><form id="acces"><p><label for="code">Code d'accès, demandé une seule fois sur ce téléphone</label></p><input id="code" autocomplete="off" autocapitalize="none" spellcheck="false" required><p id="erreur" role="alert"></p><button class="bouton plein">Ouvrir</button></form>`;
  $('#acces').onsubmit = async e => {
    e.preventDefault(); $('#erreur').textContent = 'Vérification…';
    try { const cle = await deriver($('#code').value, coffre); D = await ouvrir(cle, coffre); await cleGardee(cle).catch(() => {}); navigator.storage?.persist?.(); afficher(); }
    catch { D = null; $('#erreur').textContent = 'Code incorrect. Vérifiez les lettres et les chiffres.'; }
  };
}
// Au retour dans l'application après une heure : programme à jour et bon jour affiché.
document.addEventListener('visibilitychange', () => { if (!document.hidden && D && Date.now() - charge > 36e5 && !document.activeElement?.matches('input,textarea')) demarrer(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
demarrer();
