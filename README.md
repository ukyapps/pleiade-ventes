# Pléiade — Ventes

Mini-site statique présentant les ventes de volumes, lots et albums de la Bibliothèque de la Pléiade : photos, état, ISBN, dépôt légal, prix et frais de livraison.

Aucune dépendance : `index.html`, `styles.css`, `app.js` et `lock.js`.

## Mot de passe

Le site demande un mot de passe. Les données (`site.enc.json`) et les photos (`e/*.bin`) sont chiffrées avec lui (AES-256-GCM, clé dérivée par PBKDF2) : sans le mot de passe, elles sont illisibles, même en consultant le dépôt GitHub. Les versions en clair (`data.js`, `img/`) restent sur l'ordinateur et ne sont jamais publiées (`.gitignore`).

Pour changer le mot de passe : supprimer `chiffrement.json`, relancer `python3 chiffrer.py` avec le nouveau mot de passe, puis publier.

## Mettre à jour les données

Les données et les photos sont générées à partir de l'onglet « LE BON COIN » de `../Inventaire vente.xlsx` (prix dans « Prix mis », statut dans « VENDU » : un montant = vendu à ce prix, « mis de côté » = réservé), des détails de l'onglet « inventaire » et du dossier `../Photos selectionnes` :

```bash
python3 build.py
python3 chiffrer.py      # demande le mot de passe du site
```

Les scripts nécessitent `openpyxl`, `Pillow` et `cryptography` (`pip3 install openpyxl pillow cryptography`). Pour forcer la régénération des photos, supprimez le dossier `img/` avant de lancer le script. Après une mise à jour, augmentez le numéro `?v=` dans `index.html` pour que les navigateurs rechargent les fichiers.

## Prix, statuts et tableau de bord

- **Onglet « Tableau de bord » :** total vendu, nombre de ventes restantes, total estimé restant, réservations, liste des ventes réalisées.
- **Mode gestion :** à activer dans le tableau de bord. Chaque fiche affiche alors le prix modifiable et le statut (Vente en cours, Réservé, Vendu à X €).
- **Enregistrement en ligne :** dans le tableau de bord, « Enregistrement en ligne » relie le site au dépôt GitHub avec un jeton (une fois par appareil). Chaque modification est alors enregistrée automatiquement, chiffrée, dans `modifs.enc.json`, et visible sur tous les appareils.
- Sans jeton, les modifications restent sur l'appareil et sont envoyées dès l'activation.
- « Exporter le suivi pour Excel » produit un CSV pour reporter les prix et statuts dans l'Excel.

## Voir le site en local

```bash
python3 -m http.server 8000
```

puis ouvrir http://localhost:8000.

## Héberger sur GitHub Pages

1. Créer un dépôt sur GitHub et y pousser le contenu de ce dossier.
2. Dans le dépôt : **Settings → Pages → Build and deployment**, source « Deploy from a branch », branche `main`, dossier `/ (root)`.
3. Le site est publié à l'adresse `https://<votre-compte>.github.io/<nom-du-depot>/`.
