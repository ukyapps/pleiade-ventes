window.demarrerSite = () => {
  const VENTES = window.VENTES || [];
  const app = document.getElementById('app');
  const navbar = document.getElementById('navbar');
  const navTitle = document.getElementById('navbar-title');
  const navCount = document.getElementById('navbar-count');
  const back = document.getElementById('back');

  const state = { q: '', filtre: 'tout', dispo: 'tout', tri: 'auteur', scroll: 0 };
  const euro = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 2 });
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fold = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const auteur = v => [v.prenom, v.nom].filter(Boolean).join(' ');
  const titre = v => v.album ? `Album ${v.nom}` : v.titre;
  const tomeLabel = v => v.lot ? `Tomes ${v.tome.replace(' à ', '–')}` : (v.tome ? `Tome ${v.tome}` : '');
  const etatCourt = v => v.etat === 'très bon' ? 'Très bon état' : 'Bon état';
  const etatClass = v => v.etat === 'très bon' ? 'tbe' : 'be';
  const prixFmt = n => (n == null || n === '' || isNaN(n) ? '—' : euro.format(n));
  const vide = s => !s || s === '—';
  const LIBELLES = { 'en-cours': 'Vente en cours', reserve: 'Réservé', vendu: 'Vendu' };

  // Photos chiffrées : chaque <img data-enc="e/…"> est déchiffrée quand elle approche de l'écran.
  async function poser(el, path) {
    el.dataset.enc = path;
    try { const url = await window.imageDechiffree(path); if (el.dataset.enc === path) el.src = url; } catch {}
  }
  const obs = new IntersectionObserver(entrees => entrees.forEach(e => {
    if (e.isIntersecting) { obs.unobserve(e.target); poser(e.target, e.target.dataset.enc); }
  }), { rootMargin: '400px' });
  const hydrater = () => app.querySelectorAll('img[data-enc]:not([src])').forEach(el => obs.observe(el));

  // ---------- Modifications (prix, statuts) ----------
  // { num: { prix, statut, prixVente } } : elles remplacent les valeurs de l'Excel.
  // Copie locale dans le navigateur, et copie en ligne chiffrée dans le dépôt GitHub (modifs.enc.json).
  const CLE = 'pleiade-gestion', CLE_MODE = 'pleiade-mode-gestion';
  const lire = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const ecrire = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  let modifs = lire(CLE, {});
  let gestion = lire(CLE_MODE, false);

  const prix = v => modifs[v.num]?.prix ?? v.prix;
  const statut = v => modifs[v.num]?.statut ?? v.statut ?? 'en-cours';
  const prixVente = v => modifs[v.num]?.prixVente ?? v.prixVente ?? (statut(v) === 'vendu' ? prix(v) : null);
  const modifie = v => !!modifs[v.num];
  function changer(num, champ, valeur) {
    const m = { ...(modifs[num] || {}) };
    if (valeur === undefined) delete m[champ]; else m[champ] = valeur;
    if (Object.keys(m).length) modifs[num] = m; else delete modifs[num];
    ecrire(CLE, modifs);
    planifierEnvoi([num]);
  }

  // ---------- Enregistrement en ligne ----------
  const DEPOT = 'ukyapps/pleiade-ventes', FICHIER = 'modifs.enc.json';
  const API = `https://api.github.com/repos/${DEPOT}/contents/${FICHIER}`;
  const CLE_JETON = 'pleiade-jeton-github', CLE_ATTENTE = 'pleiade-en-attente';
  let jeton = lire(CLE_JETON, null);
  let enAttente = new Set(lire(CLE_ATTENTE, []));   // numéros modifiés pas encore envoyés
  let sync = { etat: jeton ? 'ok' : 'local', message: '' };
  let minuteur = null;
  const entetes = () => ({ Accept: 'application/vnd.github+json', ...(jeton ? { Authorization: `Bearer ${jeton}` } : {}) });
  const decoder64 = b => new TextDecoder().decode(Uint8Array.from(atob(b.replace(/\s/g, '')), c => c.charCodeAt(0)));
  const encoder64 = t => btoa(String.fromCharCode(...new TextEncoder().encode(t)));

  async function lireEnLigne() {
    const r = await fetch(`${API}?ref=main&t=${Date.now()}`, { headers: entetes(), cache: 'no-store' });
    if (r.status === 404) return { modifs: {}, sha: undefined };
    if (!r.ok) throw new Error(`lecture ${r.status}`);
    const j = await r.json();
    const contenu = JSON.parse(decoder64(j.content));
    return { modifs: await window.dechiffrerJSON(contenu.donnees), sha: j.sha };
  }

  function fusionner(distant) {
    // Les modifications pas encore envoyées l'emportent sur la version en ligne.
    const m = { ...distant };
    enAttente.forEach(n => { if (modifs[n]) m[n] = modifs[n]; else delete m[n]; });
    return m;
  }

  function planifierEnvoi(nums) {
    nums.forEach(n => enAttente.add(+n));
    ecrire(CLE_ATTENTE, [...enAttente]);
    if (!jeton) return majIndicateur();
    clearTimeout(minuteur);
    sync = { etat: 'attente', message: '' }; majIndicateur();
    minuteur = setTimeout(envoyer, 1200);
  }

  async function envoyer(essai = 0) {
    if (!jeton || !enAttente.size) return;
    sync = { etat: 'envoi', message: '' }; majIndicateur();
    try {
      const { modifs: distant, sha } = await lireEnLigne();
      const envoyes = [...enAttente];
      const fusion = fusionner(distant);
      const corps = JSON.stringify({ v: 1, donnees: await window.chiffrerJSON(fusion) });
      const r = await fetch(API, {
        method: 'PUT', headers: { ...entetes(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: 'Mise à jour du suivi des ventes', content: encoder64(corps), sha, branch: 'main' }),
      });
      if (r.status === 409 && essai < 2) return envoyer(essai + 1);   // modifié ailleurs entre-temps : on recommence
      if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? 'jeton refusé' : `envoi ${r.status}`);
      envoyes.forEach(n => enAttente.delete(n));
      ecrire(CLE_ATTENTE, [...enAttente]);
      modifs = fusionner(fusion); ecrire(CLE, modifs);
      sync = { etat: 'ok', message: '' };
      if (enAttente.size) planifierEnvoi([]);
    } catch (e) {
      sync = { etat: 'erreur', message: e.message || String(e) };
    }
    majIndicateur();
  }

  async function chargerEnLigne() {
    try {
      const { modifs: distant } = await lireEnLigne();
      modifs = fusionner(distant); ecrire(CLE, modifs);
      if (jeton && enAttente.size) envoyer();
      route(true);
    } catch { /* hors ligne : on garde la copie locale */ }
  }

  const indicateur = document.createElement('span');
  indicateur.className = 'sync';
  function majIndicateur() {
    const t = {
      local: enAttente.size ? 'Enregistré sur cet appareil seulement' : '',
      attente: 'Modification en attente…', envoi: 'Enregistrement en ligne…',
      ok: 'Enregistré en ligne', erreur: 'Échec de l’enregistrement en ligne',
    }[sync.etat];
    indicateur.textContent = t;
    indicateur.dataset.etat = sync.etat;
    indicateur.hidden = !t || !(gestion || location.hash.startsWith('#/tableau'));
    const zone = document.getElementById('zone-sync');
    if (zone) zone.innerHTML = blocSync();
    lierSync();
  }
  const badgeStatut = v => statut(v) === 'en-cours' ? '' :
    `<span class="badge st-${statut(v)}">${LIBELLES[statut(v)]}${statut(v) === 'vendu' && prixVente(v) != null ? ` · ${prixFmt(prixVente(v))}` : ''}</span>`;

  const onglets = actif => `<div class="segmented tabs" role="tablist" aria-label="Sections">
      <a role="tab" href="#/" aria-selected="${actif === 'ventes'}">Ventes</a>
      <a role="tab" href="#/tableau" aria-selected="${actif === 'tableau'}">Tableau de bord</a>
    </div>`;

  // ---------- Liste ----------
  function filtrer() {
    const q = fold(state.q.trim());
    const list = VENTES.filter(v => {
      if (state.filtre === 'lots' && !v.lot) return false;
      if (state.filtre === 'albums' && !v.album) return false;
      if (state.filtre === 'volumes' && (v.lot || v.album)) return false;
      if (state.dispo !== 'tout' && statut(v) !== state.dispo) return false;
      if (!q) return true;
      return fold([auteur(v), titre(v), v.titreAnnonce, v.volumes.map(x => x.isbn).join(' '), v.description].join(' ')).includes(q);
    });
    const by = {
      auteur: (a, b) => fold(a.nom).localeCompare(fold(b.nom)) || fold(a.titre).localeCompare(fold(b.titre)),
      'prix-asc': (a, b) => (prix(a) ?? 0) - (prix(b) ?? 0),
      'prix-desc': (a, b) => (prix(b) ?? 0) - (prix(a) ?? 0),
    }[state.tri];
    return list.sort(by);
  }

  function carte(v) {
    const img = v.images[0], st = statut(v);
    return `<a class="card st-${st}" href="#/vente/${v.num}">
      <div class="ph">${img ? `<img data-enc="${img.thumb}" alt="${esc(titre(v))}" decoding="async">` : ''}
        ${v.lot ? `<span class="badge">Lot · ${v.volumes.length} vol.</span>` : ''}
        ${st !== 'en-cours' ? `<span class="badge corner st-${st}">${LIBELLES[st]}</span>` : ''}</div>
      <div class="body">
        <div class="author">${esc(auteur(v))}</div>
        <div class="title">${esc(titre(v))}</div>
        <div class="meta"><span class="tome">${esc(tomeLabel(v))}</span>
          <span class="price">${st === 'vendu' ? prixFmt(prixVente(v)) : prixFmt(prix(v))}</span></div>
      </div></a>`;
  }

  function renderListe() {
    document.title = 'Pléiade — Ventes';
    navbar.classList.remove('is-detail'); back.hidden = true; navTitle.textContent = 'Pléiade';
    const total = VENTES.length, lots = VENTES.filter(v => v.lot).length, albums = VENTES.filter(v => v.album).length;
    const dispo = VENTES.filter(v => statut(v) === 'en-cours').length;
    app.innerHTML = `<div class="wrap">
      <div class="large-title"><h1>Pléiade</h1>
        <p>${total} ventes · ${total - lots - albums} volumes, ${lots} lots, ${albums} albums · ${dispo} en vente</p></div>
      ${onglets('ventes')}
      <div class="toolbar">
        <label class="search"><svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="5.2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="m11 11 3.5 3.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
          <input id="q" type="search" placeholder="Rechercher un auteur, un titre, un ISBN" value="${esc(state.q)}" aria-label="Rechercher"></label>
        <div class="segmented" role="group" aria-label="Filtrer">
          ${[['tout', 'Tout'], ['volumes', 'Volumes'], ['lots', 'Lots'], ['albums', 'Albums']].map(([k, l]) =>
            `<button data-f="${k}" aria-pressed="${state.filtre === k}">${l}</button>`).join('')}
        </div>
        <select class="sort" id="dispo" aria-label="Statut">
          <option value="tout">Tous les statuts</option><option value="en-cours">Vente en cours</option>
          <option value="reserve">Réservées</option><option value="vendu">Vendues</option>
        </select>
        <select class="sort" id="tri" aria-label="Trier">
          <option value="auteur">Auteur A–Z</option><option value="prix-asc">Prix croissant</option><option value="prix-desc">Prix décroissant</option>
        </select>
      </div>
      <div class="grid" id="grid"></div>
    </div>
    <footer class="foot">Expédition sous 48 h, emballage renforcé, ou remise en main propre Paris 12 métro Picpus</footer>`;
    document.getElementById('tri').value = state.tri;
    document.getElementById('dispo').value = state.dispo;
    const grid = document.getElementById('grid');
    const majGrille = () => {
      const list = filtrer();
      grid.innerHTML = list.length ? list.map(carte).join('') : '<p class="empty">Aucune vente ne correspond.</p>';
      hydrater();
      navCount.textContent = `${list.length} vente${list.length > 1 ? 's' : ''}`;
    };
    majGrille();
    const q = document.getElementById('q');
    q.addEventListener('input', () => { state.q = q.value; majGrille(); });
    document.getElementById('tri').addEventListener('change', e => { state.tri = e.target.value; majGrille(); });
    document.getElementById('dispo').addEventListener('change', e => { state.dispo = e.target.value; majGrille(); });
    app.querySelectorAll('.toolbar .segmented button').forEach(b => b.addEventListener('click', () => {
      state.filtre = b.dataset.f;
      app.querySelectorAll('.toolbar .segmented button').forEach(x => x.setAttribute('aria-pressed', x === b));
      majGrille();
    }));
    requestAnimationFrame(() => window.scrollTo(0, state.scroll));
  }

  // ---------- Détail ----------
  const ligne = (k, v) => vide(v) ? '' : `<div class="row"><span class="k">${esc(k)}</span><span class="v">${esc(v)}</span></div>`;
  const detailVolume = x => [x.isbn && `ISBN ${x.isbn}`, x.depotLegal && `dépôt légal ${x.depotLegal}`,
    x.edition && `n° d’édition ${x.edition}`, x.impression && `n° d’impression ${x.impression}`].filter(Boolean).join(' · ');
  const volumesDuLot = v => v.volumes.map(x =>
    `<div class="row sub"><span class="k">Tome ${esc(x.tome)}</span><span class="v">${esc(detailVolume(x) || '—')}</span></div>`).join('');
  const descriptionHtml = v => v.description.split('\n\n').map(p => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');

  function blocGestion(v) {
    if (!gestion) return '';
    const st = statut(v);
    return `<section class="section gestion"><h2>Gestion</h2><div class="list">
        <label class="row"><span class="k">Prix demandé</span>
          <span class="field"><input type="number" inputmode="decimal" min="0" step="0.5" id="g-prix" value="${prix(v) ?? ''}"><span>€</span></span></label>
        <div class="row"><span class="k">Statut</span>
          <div class="segmented small" role="group" aria-label="Statut">
            ${Object.entries(LIBELLES).map(([k, l]) => `<button data-st="${k}" aria-pressed="${st === k}">${k === 'en-cours' ? 'En cours' : l}</button>`).join('')}
          </div></div>
        ${st === 'vendu' ? `<label class="row"><span class="k">Vendu à</span>
          <span class="field"><input type="number" inputmode="decimal" min="0" step="0.5" id="g-vente" value="${prixVente(v) ?? ''}"><span>€</span></span></label>` : ''}
      </div>
      <p class="foot">${modifie(v) ? 'Modifié sur ce navigateur. <a href="#" id="g-reset">Revenir aux valeurs de l’Excel</a>' : 'Valeurs de l’Excel. Vos modifications sont enregistrées sur ce navigateur.'}</p>
    </section>`;
  }

  function renderDetail(num) {
    const list = filtrer();
    const i = list.findIndex(v => v.num === num);
    const v = VENTES.find(x => x.num === num);
    if (!v) { location.hash = '#/'; return; }
    const prev = i > 0 ? list[i - 1] : null, next = i >= 0 && i < list.length - 1 ? list[i + 1] : null;
    document.title = `${titre(v)} — ${auteur(v)} · Pléiade`;
    navbar.classList.add('is-detail'); back.hidden = false;
    navTitle.textContent = titre(v); navCount.textContent = i >= 0 ? `${i + 1} / ${list.length}` : '';
    const img = v.images[0];
    const typeLabel = { couverture: 'Couverture', dos: 'Dos', isbn: 'Page ISBN' };

    app.innerHTML = `<div class="wrap"><article class="detail">
      <div class="gallery">
        <div class="stage" id="stage" role="button" tabindex="0" aria-label="Agrandir la photo">
          ${img ? `<img id="main" data-enc="${img.src}" alt="${esc(titre(v))}">` : ''}
          <span class="badge" id="stage-badge">${img ? typeLabel[img.type] || '' : ''}</span>
        </div>
        <div class="thumbs" role="tablist" aria-label="Photos">
          ${v.images.map((im, k) => `<button role="tab" data-k="${k}" aria-current="${k === 0}" aria-label="Photo ${k + 1} : ${typeLabel[im.type] || ''}"><img data-enc="${im.thumb}" alt=""></button>`).join('')}
        </div>
      </div>

      <div class="info">
        <div class="kicker">${esc(auteur(v))}</div>
        <h1>${esc(titre(v))}</h1>
        <p class="subtitle">${esc([tomeLabel(v), 'Bibliothèque de la Pléiade, Gallimard'].filter(Boolean).join(' · '))}</p>
        <div class="price-row">
          <span class="price${statut(v) === 'vendu' ? ' struck' : ''}">${prixFmt(prix(v))}</span>
          ${badgeStatut(v)}
          <span class="badge ${etatClass(v)}">${etatCourt(v)}</span>
          ${v.lot ? '<span class="badge lot">Lot complet</span>' : ''}
        </div>

        ${blocGestion(v)}

        ${v.lot ? `<section class="section"><h2>Volumes</h2><div class="list">${volumesDuLot(v)}</div></section>` : `
        <section class="section"><h2>Édition</h2><div class="list">
          ${ligne('ISBN', v.volumes[0]?.isbn)}${ligne('Dépôt légal', v.volumes[0]?.depotLegal)}${ligne('N° d’édition', v.volumes[0]?.edition)}${ligne('N° d’impression', v.volumes[0]?.impression)}
        </div></section>`}

        <section class="section"><h2>Livraison</h2><div class="list">
          ${ligne('Dimensions du colis', v.colis.dimensions && `${v.colis.dimensions} cm`)}
          ${ligne('Poids', v.colis.poids && `${String(v.colis.poids).replace('.', ',')} kg`)}
        </div><p class="foot">Expédition sous 48 h, emballage renforcé, ou remise en main propre Paris 12 métro Picpus.</p></section>

        <section class="section"><h2>Description</h2><div class="prose">${descriptionHtml(v)}</div></section>

        <nav class="pager" aria-label="Autres ventes">
          ${prev ? `<a href="#/vente/${prev.num}"><span>Précédent</span><b>${esc(titre(prev))}</b></a>` : '<span></span>'}
          ${next ? `<a class="next" href="#/vente/${next.num}"><span>Suivant</span><b>${esc(titre(next))}</b></a>` : '<span></span>'}
        </nav>
      </div>
    </article></div>`;

    let cur = 0;
    const main = document.getElementById('main'), badge = document.getElementById('stage-badge');
    const thumbs = [...app.querySelectorAll('.thumbs button')];
    const show = k => {
      cur = k; poser(main, v.images[k].src); badge.textContent = typeLabel[v.images[k].type] || '';
      thumbs.forEach((t, j) => t.setAttribute('aria-current', j === k));
    };
    thumbs.forEach(t => t.addEventListener('click', () => show(+t.dataset.k)));
    hydrater();
    const stage = document.getElementById('stage');
    stage.addEventListener('click', () => openLightbox(v.images, cur));
    stage.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openLightbox(v.images, cur); } });
    window.scrollTo(0, 0);

    if (gestion) {
      const garder = () => { const y = window.scrollY; renderDetail(num); window.scrollTo(0, y); };
      const lireNombre = el => el.value === '' ? undefined : Math.max(0, parseFloat(String(el.value).replace(',', '.')));
      document.getElementById('g-prix').addEventListener('change', e => {
        const n = lireNombre(e.target); changer(num, 'prix', n === v.prix ? undefined : n); garder();
      });
      app.querySelectorAll('[data-st]').forEach(b => b.addEventListener('click', () => {
        const s = b.dataset.st; changer(num, 'statut', s === (v.statut || 'en-cours') ? undefined : s); garder();
      }));
      document.getElementById('g-vente')?.addEventListener('change', e => {
        const n = lireNombre(e.target); changer(num, 'prixVente', n === v.prixVente ? undefined : n); garder();
      });
      document.getElementById('g-reset')?.addEventListener('click', e => { e.preventDefault(); delete modifs[num]; ecrire(CLE, modifs); planifierEnvoi([num]); garder(); });
    }
  }

  // ---------- Tableau de bord ----------
  function renderTableau() {
    document.title = 'Tableau de bord · Pléiade';
    navbar.classList.remove('is-detail'); back.hidden = true; navTitle.textContent = 'Tableau de bord'; navCount.textContent = '';
    const vendues = VENTES.filter(v => statut(v) === 'vendu');
    const reservees = VENTES.filter(v => statut(v) === 'reserve');
    const restantes = VENTES.filter(v => statut(v) !== 'vendu');
    const somme = (l, f) => l.reduce((t, v) => t + (Number(f(v)) || 0), 0);
    const totalVendu = somme(vendues, prixVente), totalRestant = somme(restantes, prix), totalReserve = somme(reservees, prix);
    const vol = l => l.reduce((t, v) => t + Math.max(v.volumes.length, 1), 0);
    const part = totalVendu + totalRestant ? Math.round(100 * totalVendu / (totalVendu + totalRestant)) : 0;
    const lignes = l => l.map(v => `<a class="row link" href="#/vente/${v.num}">
        <span class="k">${esc(auteur(v))} — ${esc(titre(v))}${v.tome ? ` <span class="muted">(${esc(tomeLabel(v))})</span>` : ''}</span>
        <span class="v">${statut(v) === 'vendu' ? prixFmt(prixVente(v)) : prixFmt(prix(v))}</span></a>`).join('');
    const nbModifs = Object.keys(modifs).length;
    const pl = (n, s) => `${n} ${s}${n > 1 ? 's' : ''}`;

    app.innerHTML = `<div class="wrap">
      <div class="large-title"><h1>Tableau de bord</h1><p>Suivi des ventes de la Bibliothèque de la Pléiade</p></div>
      ${onglets('tableau')}
      <div class="tiles">
        <div class="tile"><span class="t-label">Total vendu</span><span class="t-value green">${prixFmt(totalVendu)}</span>
          <span class="t-sub">${pl(vendues.length, 'vente')} · ${pl(vol(vendues), 'volume')}</span></div>
        <div class="tile"><span class="t-label">Reste à vendre</span><span class="t-value">${restantes.length}</span>
          <span class="t-sub">ventes · ${pl(vol(restantes), 'volume')}</span></div>
        <div class="tile"><span class="t-label">Total estimé restant</span><span class="t-value">${prixFmt(totalRestant)}</span>
          <span class="t-sub">aux prix demandés, réservées comprises</span></div>
        <div class="tile"><span class="t-label">Total réservé</span><span class="t-value orange">${prixFmt(totalReserve)}</span>
          <span class="t-sub">${pl(reservees.length, 'vente')} réservée${reservees.length > 1 ? 's' : ''} · ${pl(vol(reservees), 'volume')}</span></div>
      </div>
      <div class="progress-card">
        <div class="progress-head"><span>Avancement</span><span>${part} % encaissé</span></div>
        <div class="progress" role="progressbar" aria-valuenow="${part}" aria-valuemin="0" aria-valuemax="100"><span style="width:${part}%"></span></div>
        <div class="progress-foot"><span>${prixFmt(totalVendu)} vendus</span><span>${prixFmt(totalVendu + totalRestant)} au total</span></div>
      </div>

      <div class="dash-cols">
        <section class="section"><h2>Ventes réalisées (${vendues.length})</h2>
          <div class="list">${lignes(vendues) || '<div class="row"><span class="k muted">Aucune vente pour l’instant</span></div>'}</div></section>
        <section class="section"><h2>Réservées (${reservees.length})</h2>
          <div class="list">${lignes(reservees) || '<div class="row"><span class="k muted">Aucune réservation</span></div>'}</div></section>
      </div>

      <section class="section"><h2>Gestion</h2><div class="list">
        <label class="row"><span class="k">Mode gestion<span class="hint">Affiche le prix modifiable et le statut sur chaque fiche</span></span>
          <input type="checkbox" class="switch" id="mode" ${gestion ? 'checked' : ''}></label>
        <button class="row link btn" id="export-csv"><span class="k">Exporter le suivi pour Excel (CSV)</span><span class="v">›</span></button>
        <button class="row link btn" id="verrouiller"><span class="k">Verrouiller le site sur cet appareil</span><span class="v">›</span></button>
        ${nbModifs ? `<button class="row link btn danger" id="reset-all"><span class="k">Effacer les ${pl(nbModifs, 'modification')} (revenir à l’Excel)</span></button>` : ''}
      </div></section>
      <div id="zone-sync">${blocSync()}</div>
    </div>`;

    document.getElementById('mode').addEventListener('change', e => { gestion = e.target.checked; ecrire(CLE_MODE, gestion); });
    document.getElementById('verrouiller').addEventListener('click', () => window.verrouiller());
    const telecharger = (nom, type, contenu) => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([contenu], { type })); a.download = nom; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
    document.getElementById('export-csv').addEventListener('click', () => {
      const cell = s => `"${String(s ?? '').replace(/"/g, '""')}"`;
      const nb = n => n == null ? '' : String(n).replace('.', ',');
      const rows = [['N°', 'Auteur', 'Titre', 'Tome', 'Prix demandé', 'Statut', 'Prix de vente']]
        .concat(VENTES.map(v => [v.num, auteur(v), titre(v), v.tome, nb(prix(v)), LIBELLES[statut(v)], statut(v) === 'vendu' ? nb(prixVente(v)) : '']));
      telecharger('suivi-pleiade.csv', 'text/csv;charset=utf-8', '﻿' + rows.map(r => r.map(cell).join(';')).join('\n'));
    });
    document.getElementById('reset-all')?.addEventListener('click', () => {
      if (confirm('Effacer toutes les modifications de prix et de statut, et revenir aux valeurs de l’Excel ?')) {
        const nums = Object.keys(modifs); modifs = {}; ecrire(CLE, modifs); planifierEnvoi(nums); renderTableau();
      }
    });
    lierSync();
    window.scrollTo(0, 0);
  }

  function blocSync() {
    if (jeton) {
      const etat = { ok: 'À jour', attente: 'Modification en attente…', envoi: 'Enregistrement…', erreur: `Échec : ${esc(sync.message)}` }[sync.etat] || 'À jour';
      return `<section class="section"><h2>Enregistrement en ligne</h2><div class="list">
        <div class="row"><span class="k">Activé sur cet appareil</span><span class="v sync-etat" data-etat="${sync.etat}">${etat}</span></div>
        ${sync.etat === 'erreur' ? '<button class="row link btn" id="sync-reessayer"><span class="k">Réessayer</span><span class="v">›</span></button>' : ''}
        <button class="row link btn danger" id="sync-off"><span class="k">Désactiver sur cet appareil</span></button>
      </div><p class="foot">Chaque changement de prix ou de statut est enregistré automatiquement en ligne (chiffré) et apparaît sur tous les appareils qui ouvrent le site.</p></section>`;
    }
    return `<section class="section"><h2>Enregistrement en ligne</h2><div class="list">
        <div class="row sub"><span class="k">Pas encore activé sur cet appareil</span>
          <span class="v">Pour que vos changements soient enregistrés en ligne et visibles partout, reliez le site à votre compte GitHub une seule fois par appareil :</span></div>
        <div class="row sub"><span class="v etapes">
          1. Ouvrez <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">github.com → Nouveau jeton</a> (connectée au compte <b>ukyapps</b>).<br>
          2. Nom : « site pleiade » ; Expiration : 1 an ; Repository access : <b>Only select repositories</b> → <b>pleiade-ventes</b>.<br>
          3. Permissions → Repository permissions → <b>Contents : Read and write</b>.<br>
          4. Cliquez sur « Generate token », copiez le jeton et collez-le ici.</span></div>
        <div class="row"><input type="password" id="sync-jeton" class="jeton" placeholder="Coller le jeton (github_pat_…)" autocomplete="off" aria-label="Jeton GitHub">
          <button class="btn-bleu" id="sync-on">Activer</button></div>
        ${sync.message ? `<div class="row"><span class="k err">${esc(sync.message)}</span></div>` : ''}
      </div><p class="foot">Le jeton reste sur cet appareil et ne permet de modifier que le dépôt pleiade-ventes.${enAttente.size ? ` ${enAttente.size} modification${enAttente.size > 1 ? 's' : ''} faite${enAttente.size > 1 ? 's' : ''} ici seront envoyées dès l’activation.` : ''}</p></section>`;
  }

  function lierSync() {
    document.getElementById('sync-off')?.addEventListener('click', () => {
      jeton = null; try { localStorage.removeItem(CLE_JETON); } catch {}
      sync = { etat: 'local', message: '' }; majIndicateur();
    });
    document.getElementById('sync-reessayer')?.addEventListener('click', () => envoyer());
    document.getElementById('sync-on')?.addEventListener('click', async () => {
      const val = document.getElementById('sync-jeton').value.trim();
      if (!val) return;
      try {
        const r = await fetch(`https://api.github.com/repos/${DEPOT}`, { headers: { Authorization: `Bearer ${val}`, Accept: 'application/vnd.github+json' } });
        const j = r.ok ? await r.json() : null;
        if (!j || !j.permissions?.push) throw new Error(r.ok ? 'ce jeton ne peut pas modifier le dépôt pleiade-ventes' : 'jeton refusé par GitHub');
        jeton = val; ecrire(CLE_JETON, jeton);
        sync = { etat: 'ok', message: '' };
        planifierEnvoi(Object.keys(modifs));   // envoie aussi ce qui a été modifié sur cet appareil avant l'activation
      } catch (e) {
        sync = { etat: 'local', message: `Activation impossible : ${e.message}` };
      }
      majIndicateur();
    });
  }

  // ---------- Visionneuse ----------
  const lb = document.getElementById('lightbox'), lbImg = document.getElementById('lb-img'), lbCount = document.getElementById('lb-count');
  let lbList = [], lbIdx = 0, touchX = null;
  function lbShow(k) {
    lbIdx = (k + lbList.length) % lbList.length;
    lbImg.removeAttribute('src'); poser(lbImg, lbList[lbIdx].src); lbCount.textContent = `${lbIdx + 1} / ${lbList.length}`;
  }
  function openLightbox(list, k) { if (!list.length) return; lbList = list; lb.hidden = false; document.body.style.overflow = 'hidden'; lbShow(k); document.getElementById('lb-close').focus(); }
  function closeLightbox() { lb.hidden = true; document.body.style.overflow = ''; }
  document.getElementById('lb-close').addEventListener('click', closeLightbox);
  document.getElementById('lb-prev').addEventListener('click', e => { e.stopPropagation(); lbShow(lbIdx - 1); });
  document.getElementById('lb-next').addEventListener('click', e => { e.stopPropagation(); lbShow(lbIdx + 1); });
  lb.addEventListener('click', e => { if (e.target === lb) closeLightbox(); });
  lb.addEventListener('touchstart', e => { touchX = e.touches[0].clientX; }, { passive: true });
  lb.addEventListener('touchend', e => { if (touchX == null) return; const dx = e.changedTouches[0].clientX - touchX; if (Math.abs(dx) > 40) lbShow(lbIdx + (dx < 0 ? 1 : -1)); touchX = null; });
  document.addEventListener('keydown', e => {
    if (lb.hidden) return;
    if (e.key === 'Escape') closeLightbox();
    if (e.key === 'ArrowLeft') lbShow(lbIdx - 1);
    if (e.key === 'ArrowRight') lbShow(lbIdx + 1);
  });

  // ---------- Navigation ----------
  function route(conserver) {
    const y = window.scrollY;
    closeLightbox();
    const m = location.hash.match(/^#\/vente\/(\d+)/);
    if (m) renderDetail(+m[1]);
    else if (location.hash.startsWith('#/tableau')) renderTableau();
    else renderListe();
    if (conserver === true) window.scrollTo(0, y);
    app.focus({ preventScroll: true });
    majIndicateur();
  }
  window.addEventListener('hashchange', () => route());
  window.addEventListener('scroll', () => {
    navbar.classList.toggle('scrolled', window.scrollY > 40);
    if (location.hash === '' || location.hash === '#/') state.scroll = window.scrollY;
  }, { passive: true });
  document.querySelector('.navbar-inner').appendChild(indicateur);
  route();
  chargerEnLigne();
};
