"""Génère data.js et les images du site à partir de l'Excel et des photos.

Usage : python3 build.py
Relancer après toute modification de « Inventaire vente.xlsx » (onglet « les annonces »)
ou des photos de « Photos selectionnes ».
"""
import json, os, re, unicodedata
import openpyxl
from PIL import Image, ImageOps

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
XLSX = os.path.join(ROOT, 'Inventaire vente.xlsx')
PHOTOS = os.path.join(ROOT, 'Photos selectionnes')
IMG = os.path.join(HERE, 'img')
ORDER = {'couverture': 0, 'dos': 1, 'isbn': 2}


def fold(s):
    s = unicodedata.normalize('NFD', str(s).replace('Œ', 'Oe').replace('œ', 'oe').replace('’', "'"))
    return re.sub(r'[^a-z0-9]', '', ''.join(c for c in s if unicodedata.category(c) != 'Mn').lower())


def tomes_of(s):
    """'1-2' -> {1,2} ; '3' -> {3} ; '' -> set()"""
    if not s:
        return set()
    a, _, b = s.partition('-')
    return set(range(int(a), int(b or a) + 1))


def parse_photo(name):
    base = unicodedata.normalize('NFC', os.path.splitext(name)[0])
    parts = base.split('_')
    typ = re.sub(r'\d+$', '', parts[-1])
    tome = parts[-2] if re.fullmatch(r'\d+(-\d+)?', parts[-2]) else ''
    nom = parts[0]
    titre = '_'.join(parts[1:-2] if tome else parts[1:-1])
    titre = re.sub(r'\s*\(.*?\)', '', titre)
    return dict(file=name, nom=fold(nom), titre=fold(titre), tomes=tomes_of(tome), type=typ)


def text(v):
    return '' if v is None else str(v).replace('🟧', '').strip()


ROMAINS = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII']


def inventaire_par_volume(wb):
    """(auteur, titre, tome) -> ligne de l'onglet « inventaire » (ISBN, édition, impression, dépôt légal)."""
    ws = wb['inventaire']
    out = {}
    for r in range(2, ws.max_row + 1):
        a, t, tome = (text(ws.cell(r, c).value) for c in (1, 2, 3))
        vals = []
        for c in (4, 5, 6, 7):
            v = ws.cell(r, c).value
            # Excel lit « 05-2305 » comme une date (mai 2305) : on remet le texte d'origine.
            vals.append(f'{v.month:02d}-{v.year}' if hasattr(v, 'year') else text(v))
        out[(fold(a), fold(t), tome)] = vals
    return out


def description_par_defaut(auteur, titre, tomes, lot, inventaire):
    """Description au format des autres annonces, pour une ligne ajoutée sans description."""
    nom, _, prenom = auteur.partition(',')
    qui = f'{prenom.strip()} {nom.strip()}'.strip()
    lignes = []
    for t in tomes:
        isbn, ed, imp, dl = inventaire.get((fold(auteur), fold(titre), str(t)), ['—'] * 4)
        bits = [f'ISBN {isbn.replace("-", "")}' if isbn not in ('', '—') else '',
                f'dépôt légal {dl}' if dl not in ('', '—') else '',
                f"n° d'édition {ed}" if ed not in ('', '—') else '',
                f"n° d'impression {imp.replace('*', '')}" if imp not in ('', '—') else '']
        lignes.append(f'Tome {ROMAINS[t]} : ' + ', '.join(b for b in bits if b) + '.')
    n = len(tomes)
    if lot:
        tete = (f'{qui}, {titre}, tomes {ROMAINS[tomes[0]]} {"et" if n == 2 else "à"} {ROMAINS[tomes[-1]]} '
                f'(série complète en {n} volumes).\nBibliothèque de la Pléiade, Gallimard.\n\n'
                'Détail des volumes :\n' + '\n'.join(lignes))
        reliure = "Reliure pleine peau, dos doré. Coffrets carton illustrés d'origine, rhodoïds présents."
        provenance = f'Ces {n} volumes viennent'
    else:
        tete = f'{qui}, {titre}.\nBibliothèque de la Pléiade, Gallimard. ' + ' '.join(lignes)
        reliure = "Reliure pleine peau, dos doré. Coffret carton illustré d'origine, rhodoïd présent."
        provenance = 'Ce volume vient'
    return '\n\n'.join([
        tete, reliure,
        f"{provenance} d'une bibliothèque familiale tenue avec soin. D'autres Pléiades sont en vente sur ce compte, l'envoi groupé réduit les frais de port.",
        'Expédition sous 48 h, emballage renforcé. Mondial Relay ou Colissimo au choix. Retours acceptés 14 jours.',
        "État : bon. Intérieur propre, aucune annotation. Les photos montrent l'exemplaire vendu.",
    ])


def main():
    photos = [parse_photo(f) for f in os.listdir(PHOTOS) if f.lower().endswith(('.jpg', '.jpeg'))]
    ws = openpyxl.load_workbook(XLSX, data_only=True)['les annonces']
    head = {text(ws.cell(1, c).value): c for c in range(1, ws.max_column + 1)}
    col = lambda r, name: ws.cell(r, head[name]).value
    inventaire = inventaire_par_volume(ws.parent)
    nums = {col(r, 'N° Annonce') for r in range(2, ws.max_row + 1)}
    ventes = []
    prev_num = 0
    for r in range(2, ws.max_row + 1):
        num = col(r, 'N° Annonce')
        if num is None:
            if not text(col(r, 'Auteur')):
                continue
            # Ligne ajoutée sans numéro : on prend le premier numéro libre après la ligne précédente.
            num = prev_num + 1
            while num in nums:
                num += 1
            nums.add(num)
        prev_num = num
        auteur, titre, tome = text(col(r, 'Auteur')), text(col(r, 'Titre')), text(col(r, 'Tome'))
        lot = titre.startswith('LOT ')
        titre = titre.replace('LOT ', '').strip()
        nom = 'Anonyme' if 'Mei cihua' in auteur else auteur.split(',')[0].strip()
        prenom = auteur.split(',', 1)[1].strip() if ',' in auteur and nom != 'Anonyme' else ''
        if ' à ' in tome:
            a, b = tome.split(' à ')
            tset = set(range(int(a), int(b) + 1))
        else:
            tset = {int(tome)} if tome.isdigit() else set()
        tkey = fold(re.sub(r'\s*\(.*?\)', '', titre))
        mine = [p for p in photos if p['nom'] == fold(nom) and p['titre'] == tkey
                and (p['tomes'] and p['tomes'] <= tset if tset else not p['tomes'])]
        mine.sort(key=lambda p: (ORDER.get(p['type'], 3), p['file']))
        imgs = []
        os.makedirs(os.path.join(IMG, str(num)), exist_ok=True)
        for i, p in enumerate(mine[:24], 1):
            big, small = f'img/{num}/{i:02d}.jpg', f'img/{num}/{i:02d}-s.jpg'
            if not (os.path.exists(os.path.join(HERE, big)) and os.path.exists(os.path.join(HERE, small))):
                im = ImageOps.exif_transpose(Image.open(os.path.join(PHOTOS, p['file']))).convert('RGB')
                im.thumbnail((1800, 1800)); im.save(os.path.join(HERE, big), quality=82, optimize=True, progressive=True)
                im.thumbnail((640, 640)); im.save(os.path.join(HERE, small), quality=78, optimize=True, progressive=True)
            imgs.append(dict(src=big, thumb=small, type=p['type']))
        desc = text(col(r, 'Description annonce'))
        n_vol = max(len(tset), 1)
        colis_dim = text(col(r, 'Dimensions colis (cm)'))
        colis_poids = col(r, 'Poids colis (kg)')
        if not desc:
            desc = description_par_defaut(auteur, titre, sorted(tset), lot, inventaire)
        if not colis_dim:
            colis_dim = '25 x 18 x 8' if n_vol == 1 else (f'25 x 18 x {int(4.5 * n_vol + 4)}' if n_vol <= 4 else '30 x 25 x 17')
            colis_poids = round(0.7 * n_vol + 0.2 + 0.1 * (n_vol - 1), 1)
        etat = next((p for p in desc.split('\n\n') if p.startswith('État')), '')
        ventes.append(dict(
            num=num, lot=lot, album=fold(titre) == 'album',
            nom=nom, prenom=prenom, titre=titre, tome=tome if tome != '—' else '',
            titreAnnonce=text(col(r, 'Titre annonce')), description=desc, etat=etat,
            isbn=text(col(r, 'ISBN')), edition=text(col(r, 'N° d’édition')),
            impression=text(col(r, 'N° d’impression')), depotLegal=text(col(r, 'Dépôt légal')),
            # Prix conseillé, ou à défaut le prix saisi en colonne B.
            prix=col(r, 'Prix annonce conseil') or ws.cell(r, 2).value,
            marche=dict(min=col(r, 'Prix min'), moy=col(r, 'Prix moyen'), max=col(r, 'Prix max'), offres=col(r, 'Nb offres')),
            colis=dict(dimensions=colis_dim, poids=colis_poids),
            images=imgs))
        if not imgs:
            print('⚠ aucune photo :', num, auteur, titre, tome)
    with open(os.path.join(HERE, 'data.js'), 'w', encoding='utf-8') as f:
        f.write('window.VENTES = ' + json.dumps(ventes, ensure_ascii=False, indent=1) + ';\n')
    print(len(ventes), 'ventes,', sum(len(v['images']) for v in ventes), 'photos')


if __name__ == '__main__':
    main()
