// Écran de mot de passe : déchiffre les données (site.enc.json) et les photos (e/*.bin)
// avec une clé dérivée du mot de passe (PBKDF2-SHA256 + AES-256-GCM, comme chiffrer.py).
(async () => {
  const CLE = 'pleiade-cle';
  const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const enB64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
  const verrou = document.getElementById('verrou');
  const form = document.getElementById('verrou-form');
  const champ = document.getElementById('verrou-mdp');
  const erreur = document.getElementById('verrou-erreur');
  const bouton = form.querySelector('button');
  const cache = new Map();
  let cle, meta;

  const dechiffrer = (k, octets) => crypto.subtle.decrypt({ name: 'AES-GCM', iv: octets.slice(0, 12) }, k, octets.slice(12));

  async function deriver(mdp) {
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(mdp), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: b64(meta.sel), iterations: meta.iterations, hash: 'SHA-256' },
      base, { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  }

  async function ouvrir(k) {
    const clair = await dechiffrer(k, b64(meta.donnees));
    window.VENTES = JSON.parse(new TextDecoder().decode(clair));
    cle = k;
  }

  function demarrer() {
    verrou.hidden = true;
    document.body.classList.remove('verrouille');
    window.demarrerSite();
  }

  // Utilisé par app.js : renvoie une adresse blob: de la photo déchiffrée.
  window.imageDechiffree = path => {
    if (!cache.has(path)) {
      cache.set(path, (async () => {
        const r = await fetch(path);
        if (!r.ok) throw new Error(r.status);
        const clair = await dechiffrer(cle, new Uint8Array(await r.arrayBuffer()));
        return URL.createObjectURL(new Blob([clair], { type: 'image/jpeg' }));
      })());
    }
    return cache.get(path);
  };

  // Utilisés par app.js pour la copie en ligne des modifications (même clé que les données).
  window.chiffrerJSON = async obj => {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, cle, new TextEncoder().encode(JSON.stringify(obj)));
    const tout = new Uint8Array(12 + ct.byteLength); tout.set(iv); tout.set(new Uint8Array(ct), 12);
    return enB64(tout);
  };
  window.dechiffrerJSON = async texte => JSON.parse(new TextDecoder().decode(await dechiffrer(cle, b64(texte))));

  window.verrouiller = () => {
    try { localStorage.removeItem(CLE); sessionStorage.removeItem(CLE); } catch {}
    location.reload();
  };

  try {
    meta = await (await fetch('site.enc.json', { cache: 'no-cache' })).json();
  } catch {
    erreur.textContent = 'Impossible de charger le site. Vérifiez la connexion puis rechargez la page.';
    verrou.hidden = false;
    return;
  }

  // Clé déjà enregistrée sur cet appareil : pas besoin de redemander le mot de passe.
  let stockee = null;
  try { stockee = localStorage.getItem(CLE) || sessionStorage.getItem(CLE); } catch {}
  if (stockee) {
    try {
      await ouvrir(await crypto.subtle.importKey('raw', b64(stockee), 'AES-GCM', true, ['encrypt', 'decrypt']));
      return demarrer();
    } catch {
      try { localStorage.removeItem(CLE); sessionStorage.removeItem(CLE); } catch {}
    }
  }

  verrou.hidden = false;
  champ.focus();
  form.addEventListener('submit', async e => {
    e.preventDefault();
    erreur.textContent = '';
    bouton.disabled = true; bouton.textContent = 'Ouverture…';
    try {
      const k = await deriver(champ.value);
      await ouvrir(k);
      const brute = enB64(await crypto.subtle.exportKey('raw', k));
      try {
        (document.getElementById('verrou-rester').checked ? localStorage : sessionStorage).setItem(CLE, brute);
      } catch {}
      demarrer();
    } catch {
      erreur.textContent = 'Mot de passe incorrect.';
      champ.select();
    } finally {
      bouton.disabled = false; bouton.textContent = 'Ouvrir';
    }
  });
})();
