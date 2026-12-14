# Pléiade — Ventes

Mini-site statique présentant les ventes de volumes, lots et albums de la Bibliothèque de la Pléiade : photos, état, ISBN, dépôt légal, prix et frais de livraison.

Aucune dépendance : `index.html`, `styles.css`, `app.js` et `data.js` (les données), plus les photos dans `img/`.

## Mettre à jour les données

Les données et les photos sont générées à partir de l'onglet « les annonces » de `../Inventaire vente.xlsx` et du dossier `../Photos selectionnes` :

```bash
python3 build.py
```

Le script nécessite `openpyxl` et `Pillow` (`pip3 install openpyxl pillow`). Pour forcer la régénération des photos, supprimez le dossier `img/` avant de lancer le script. Après une mise à jour, augmentez le numéro `?v=` dans `index.html` pour que les navigateurs rechargent les fichiers.

## Marquer une vente comme vendue

- **Sur le site :** sur la fiche d'une vente, activer « Déjà vendu ». Ce choix est enregistré dans le navigateur utilisé (il n'est pas visible par les autres visiteurs, ni sur un autre appareil).
- **Pour tout le monde :** ajouter une colonne « Vendu » dans l'onglet « les annonces » de l'Excel, y mettre « x » (ou « oui ») sur les lignes vendues, puis relancer `python3 build.py` et publier.

## Voir le site en local

```bash
python3 -m http.server 8000
```

puis ouvrir http://localhost:8000.

## Héberger sur GitHub Pages

1. Créer un dépôt sur GitHub et y pousser le contenu de ce dossier.
2. Dans le dépôt : **Settings → Pages → Build and deployment**, source « Deploy from a branch », branche `main`, dossier `/ (root)`.
3. Le site est publié à l'adresse `https://<votre-compte>.github.io/<nom-du-depot>/`.
