(() => {
  const VENTES = window.VENTES || [];
  const app = document.getElementById('app');
  const navbar = document.getElementById('navbar');
  const navTitle = document.getElementById('navbar-title');
  const navCount = document.getElementById('navbar-count');
  const back = document.getElementById('back');

  const state = { q: '', filtre: 'tout', dispo: 'tout', tri: 'auteur', scroll: 0 };
  // Ventes marquées « vendu » : enregistrées dans ce navigateur (localStorage),
  // en plus de la colonne « Vendu » de l'Excel si elle est remplie.
  const CLE = 'pleiade-vendus';
  const lireVendus = () => { try { return new Set(JSON.parse(localStorage.getItem(CLE) || '[]')); } catch { return new Set(); } };
  let vendus = lireVendus();
  const estVendu = v => v.vendu || vendus.has(v.num);
  const marquer = (num, oui) => {
    oui ? vendus.add(num) : vendus.delete(num);
    try { localStorage.setItem(CLE, JSON.stringify([...vendus])); } catch {}
  };
  const euro = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fold = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const auteur = v => [v.prenom, v.nom].filter(Boolean).join(' ');
  const titre = v => v.album ? `Album ${v.nom}` : v.titre;
  const tomeLabel = v => v.lot ? `Tomes ${v.tome.replace(' à ', '–')}` : (v.tome ? `Tome ${v.tome}` : '');
  const etatCourt = v => v.etat === 'très bon' ? 'Très bon état' : 'Bon état';
  const etatClass = v => v.etat === 'très bon' ? 'tbe' : 'be';
  const prix = n => (n == null || n === '' ? '—' : euro.format(n));
  const vide = s => !s || s === '—';

  // ---------- Liste ----------
  function filtrer() {
    const q = fold(state.q.trim());
    let list = VENTES.filter(v => {
      if (state.filtre === 'lots' && !v.lot) return false;
      if (state.filtre === 'albums' && !v.album) return false;
      if (state.filtre === 'volumes' && (v.lot || v.album)) return false;
      if (state.dispo === 'dispo' && estVendu(v)) return false;
      if (state.dispo === 'vendu' && !estVendu(v)) return false;
      if (!q) return true;
      return fold([auteur(v), titre(v), v.titreAnnonce, v.volumes.map(x => x.isbn).join(' '), v.description].join(' ')).includes(q);
    });
    const by = {
      auteur: (a, b) => fold(a.nom).localeCompare(fold(b.nom)) || fold(a.titre).localeCompare(fold(b.titre)),
      'prix-asc': (a, b) => (a.prix ?? 0) - (b.prix ?? 0),
      'prix-desc': (a, b) => (b.prix ?? 0) - (a.prix ?? 0),
    }[state.tri];
    return list.sort(by);
  }

  function carte(v) {
    const img = v.images[0];
    return `<a class="card${estVendu(v) ? ' sold' : ''}" href="#/vente/${v.num}">
      <div class="ph">${img ? `<img src="${img.thumb}" alt="${esc(titre(v))}" loading="lazy" decoding="async">` : ''}
        ${v.lot ? `<span class="badge">Lot · ${v.volumes.length} vol.</span>` : ''}
        ${estVendu(v) ? '<span class="badge sold-badge">Vendu</span>' : ''}</div>
      <div class="body">
        <div class="author">${esc(auteur(v))}</div>
        <div class="title">${esc(titre(v))}</div>
        <div class="meta"><span class="tome">${esc(tomeLabel(v))}</span><span class="price">${prix(v.prix)}</span></div>
      </div></a>`;
  }

  function renderListe() {
    document.title = 'Pléiade — Ventes';
    navbar.classList.remove('is-detail'); back.hidden = true; navTitle.textContent = 'Pléiade';
    const total = VENTES.length, lots = VENTES.filter(v => v.lot).length, albums = VENTES.filter(v => v.album).length;
    const nbVendus = VENTES.filter(estVendu).length;
    app.innerHTML = `<div class="wrap">
      <div class="large-title"><h1>Pléiade</h1>
        <p>${total} ventes · ${total - lots - albums} volumes, ${lots} lots, ${albums} albums de la Bibliothèque de la Pléiade${nbVendus ? ` · ${nbVendus} vendue${nbVendus > 1 ? 's' : ''}` : ''}</p></div>
      <div class="toolbar">
        <label class="search"><svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="5.2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="m11 11 3.5 3.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
          <input id="q" type="search" placeholder="Rechercher un auteur, un titre, un ISBN" value="${esc(state.q)}" aria-label="Rechercher"></label>
        <div class="segmented" role="group" aria-label="Filtrer">
          ${[['tout', 'Tout'], ['volumes', 'Volumes'], ['lots', 'Lots'], ['albums', 'Albums']].map(([k, l]) =>
            `<button data-f="${k}" aria-pressed="${state.filtre === k}">${l}</button>`).join('')}
        </div>
        <select class="sort" id="dispo" aria-label="Disponibilité">
          <option value="tout">Toutes</option><option value="dispo">Disponibles</option><option value="vendu">Vendues</option>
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
      grid.innerHTML = list.length ? list.map(carte).join('') : `<p class="empty">Aucune vente ne correspond à « ${esc(state.q)} ».</p>`;
      navCount.textContent = `${list.length} vente${list.length > 1 ? 's' : ''}`;
    };
    majGrille();
    const q = document.getElementById('q');
    q.addEventListener('input', () => { state.q = q.value; majGrille(); });
    document.getElementById('tri').addEventListener('change', e => { state.tri = e.target.value; majGrille(); });
    document.getElementById('dispo').addEventListener('change', e => { state.dispo = e.target.value; majGrille(); });
    app.querySelectorAll('.segmented button').forEach(b => b.addEventListener('click', () => {
      state.filtre = b.dataset.f;
      app.querySelectorAll('.segmented button').forEach(x => x.setAttribute('aria-pressed', x === b));
      majGrille();
    }));
    requestAnimationFrame(() => window.scrollTo(0, state.scroll));
  }

  // ---------- Détail ----------
  const ligne = (k, v) => vide(v) ? '' : `<div class="row"><span class="k">${esc(k)}</span><span class="v">${esc(v)}</span></div>`;

  const detailVolume = x => [x.isbn && `ISBN ${x.isbn}`, x.depotLegal && `dépôt légal ${x.depotLegal}`,
    x.edition && `n° d’édition ${x.edition}`, x.impression && `n° d’impression ${x.impression}`].filter(Boolean).join(' · ');

  function volumesDuLot(v) {
    return v.volumes.map(x => `<div class="row sub"><span class="k">Tome ${esc(x.tome)}</span><span class="v">${esc(detailVolume(x) || '—')}</span></div>`).join('');
  }

  function descriptionHtml(v) {
    return v.description.split('\n\n').map(p => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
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
          ${img ? `<img id="main" src="${img.src}" alt="${esc(titre(v))}">` : ''}
          <span class="badge" id="stage-badge">${img ? typeLabel[img.type] || '' : ''}</span>
        </div>
        <div class="thumbs" role="tablist" aria-label="Photos">
          ${v.images.map((im, k) => `<button role="tab" data-k="${k}" aria-current="${k === 0}" aria-label="Photo ${k + 1} : ${typeLabel[im.type] || ''}"><img src="${im.thumb}" alt="" loading="lazy"></button>`).join('')}
        </div>
      </div>

      <div class="info">
        <div class="kicker">${esc(auteur(v))}</div>
        <h1>${esc(titre(v))}</h1>
        <p class="subtitle">${esc([tomeLabel(v), 'Bibliothèque de la Pléiade, Gallimard'].filter(Boolean).join(' · '))}</p>
        <div class="price-row">
          <span class="price">${prix(v.prix)}</span>
          <span class="badge ${etatClass(v)}">${etatCourt(v)}</span>
          ${v.lot ? '<span class="badge lot">Lot complet</span>' : ''}
          ${estVendu(v) ? '<span class="badge sold-badge">Vendu</span>' : ''}
        </div>

        <div class="list sold-toggle"><label class="row">
          <span class="k">Déjà vendu</span>
          <input type="checkbox" class="switch" id="vendu" ${estVendu(v) ? 'checked' : ''} ${v.vendu ? 'disabled' : ''}>
        </label></div>
        ${v.vendu ? '<p class="foot sold-note">Marqué comme vendu dans l’Excel.</p>' : ''}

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
      cur = k; main.src = v.images[k].src; badge.textContent = typeLabel[v.images[k].type] || '';
      thumbs.forEach((t, j) => t.setAttribute('aria-current', j === k));
    };
    thumbs.forEach(t => t.addEventListener('click', () => show(+t.dataset.k)));
    document.getElementById('vendu').addEventListener('change', e => { marquer(v.num, e.target.checked); renderDetail(num); });
    const stage = document.getElementById('stage');
    stage.addEventListener('click', () => openLightbox(v.images, cur));
    stage.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openLightbox(v.images, cur); } });
    window.scrollTo(0, 0);
  }

  // ---------- Visionneuse ----------
  const lb = document.getElementById('lightbox'), lbImg = document.getElementById('lb-img'), lbCount = document.getElementById('lb-count');
  let lbList = [], lbIdx = 0, touchX = null;
  function lbShow(k) {
    lbIdx = (k + lbList.length) % lbList.length;
    lbImg.src = lbList[lbIdx].src; lbCount.textContent = `${lbIdx + 1} / ${lbList.length}`;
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
  function route() {
    closeLightbox();
    const m = location.hash.match(/^#\/vente\/(\d+)/);
    if (m) renderDetail(+m[1]); else renderListe();
    app.focus({ preventScroll: true });
  }
  window.addEventListener('hashchange', () => {
    route();
  });
  window.addEventListener('scroll', () => {
    navbar.classList.toggle('scrolled', window.scrollY > 40);
    if (!location.hash.startsWith('#/vente/')) state.scroll = window.scrollY;
  }, { passive: true });
  route();
})();
