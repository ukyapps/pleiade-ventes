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
ROMAINS = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII']

# Volumes vendus à l'unité qui ne sont plus dans l'onglet « les annonces » :
# (numéro, auteur, titre, tome, prix)
EXTRAS = [
    (59, 'Ramuz, Charles Ferdinand', 'Romans', 1, 95),
    (85, 'Ramuz, Charles Ferdinand', 'Romans', 2, 80),
    (67, 'Simon, Claude', 'Œuvres', 1, 65),
    (68, 'Simon, Claude', 'Œuvres', 2, 75),
]

LIVRAISON = 'Expédition sous 48 h, emballage renforcé, ou remise en main propre Paris 12 métro Picpus.'


def fold(s):
    s = unicodedata.normalize('NFD', str(s).replace('Œ', 'Oe').replace('œ', 'oe').replace('’', "'"))
    return re.sub(r'[^a-z0-9]', '', ''.join(c for c in s if unicodedata.category(c) != 'Mn').lower())


def text(v):
    return '' if v is None else str(v).replace('🟧', '').strip()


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
    titre = '_'.join(parts[1:-2] if tome else parts[1:-1])
    titre = re.sub(r'\s*\(.*?\)', '', titre)
    return dict(file=name, nom=fold(parts[0]), titre=fold(titre), tomes=tomes_of(tome), type=typ)


def inventaire_par_volume(wb):
    """(auteur, titre, tome) -> dict ISBN, édition, impression, dépôt légal (onglet « inventaire »)."""
    ws = wb['inventaire']
    out = {}
    for r in range(2, ws.max_row + 1):
        a, t, tome = (text(ws.cell(r, c).value) for c in (1, 2, 3))
        vals = []
        for c in (4, 5, 6, 7):
            v = ws.cell(r, c).value
            # Excel lit « 05-2305 » comme une date (mai 2305) : on remet le texte d'origine.
            vals.append(f'{v.month:02d}-{v.year}' if hasattr(v, 'year') else text(v))
        isbn, ed, imp, dl = [v if v != '—' else '' for v in vals]
        out[(fold(a), fold(re.sub(r'\s*\(.*?\)', '', t)), tome if tome != '—' else '')] = dict(
            isbn=isbn, edition=ed, impression=re.sub(r'\*|\s*\(\?\)', '', imp), depotLegal=dl)
    return out


def photos_pour(photos, nom, titre, tset):
    tkey = fold(re.sub(r'\s*\(.*?\)', '', titre))
    du_titre = [p for p in photos if p['nom'] == fold(nom) and p['titre'] == tkey]
    mine = [p for p in du_titre if (p['tomes'] and p['tomes'] <= tset if tset else not p['tomes'])]
    if not mine and tset:
        # Volume vendu seul mais photographié avec les autres tomes de la série.
        mine = [p for p in du_titre if p['tomes'] & tset]
    return sorted(mine, key=lambda p: (ORDER.get(p['type'], 3), p['file']))


def images(num, mine):
    os.makedirs(os.path.join(IMG, str(num)), exist_ok=True)
    out = []
    for i, p in enumerate(mine[:24], 1):
        big, small = f'img/{num}/{i:02d}.jpg', f'img/{num}/{i:02d}-s.jpg'
        if not (os.path.exists(os.path.join(HERE, big)) and os.path.exists(os.path.join(HERE, small))):
            im = ImageOps.exif_transpose(Image.open(os.path.join(PHOTOS, p['file']))).convert('RGB')
            im.thumbnail((1800, 1800)); im.save(os.path.join(HERE, big), quality=82, optimize=True, progressive=True)
            im.thumbnail((640, 640)); im.save(os.path.join(HERE, small), quality=78, optimize=True, progressive=True)
        out.append(dict(src=big, thumb=small, type=p['type']))
    return out


def paragraphe(desc, debut):
    return next((p for p in desc.split('\n\n') if p.startswith(debut)), '')


def description(qui, titre, album, tomes, lot, ancienne):
    """Nouveau format : en-tête, reliure + état, provenance, livraison."""
    n = len(tomes)
    if album:
        tete = f'Album {qui}, album de la Bibliothèque de la Pléiade.'
    elif lot:
        tete = (f'{qui}, {titre}, tomes {ROMAINS[tomes[0]]} {"et" if n == 2 else "à"} '
                f'{ROMAINS[tomes[-1]]} (série complète en {n} volumes).')
    else:
        tete = f'{qui}, {titre}' + (f', tome {ROMAINS[tomes[0]]}' if tomes else '') + '.'
    tete += '\nBibliothèque de la Pléiade, Gallimard.'
    reliure = paragraphe(ancienne, 'Reliure') or (
        "Reliure pleine peau, dos doré. Coffrets carton illustrés d'origine, rhodoïds présents." if lot
        else "Reliure pleine peau, dos doré. Coffret carton illustré d'origine, rhodoïd présent.")
    # « État : bon. Pli sur le coffret …, intérieur propre. Les photos … » -> détail sans le niveau
    etat = re.sub(r'^État : [^.]*\.\s*', '', paragraphe(ancienne, 'État')) or \
        "Intérieur propre, aucune annotation. Les photos montrent l'exemplaire vendu."
    if 'tome I manquant' in reliure:
        etat = etat.replace('Rhodoïd du tome I manquant. ', '')
    provenance = ('Ce volume vient' if n <= 1 else f'Ces {n} volumes viennent') + \
        " d'une bibliothèque familiale tenue avec soin. D'autres Pléiades sont en vente sur ce compte, " \
        "l'envoi groupé réduit les frais de port."
    return '\n\n'.join([tete, f'{reliure} {etat}', provenance, LIVRAISON])


def vente(num, auteur, titre, tome, prix, photos, inventaire, ancienne='', colis=None, titre_annonce='', vendu=False):
    lot = titre.startswith('LOT ')
    titre = titre.replace('LOT ', '').strip()
    nom = 'Anonyme' if 'Mei cihua' in auteur else auteur.split(',')[0].strip()
    prenom = auteur.split(',', 1)[1].strip() if ',' in auteur and nom != 'Anonyme' else ''
    if ' à ' in tome:
        a, b = tome.split(' à ')
        tset = set(range(int(a), int(b) + 1))
    else:
        tset = {int(tome)} if tome.isdigit() else set()
    tomes = sorted(tset)
    album = fold(titre) == 'album'
    cle_titre = fold(re.sub(r'\s*\(.*?\)', '', titre))
    cles_auteur = {fold(auteur), fold('Anonyme')} if 'Mei cihua' in auteur else {fold(auteur)}
    inv = lambda t: next((v for (a, ti, to), v in inventaire.items()
                          if a in cles_auteur and ti == cle_titre and to == t), {})
    volumes = [dict(tome=ROMAINS[t], **inv(str(t))) for t in tomes] if tomes else [inv('')]
    n_vol = max(len(tomes), 1)
    if not colis or not colis[0]:
        colis = ('25 x 18 x 8' if n_vol == 1 else (f'25 x 18 x {int(4.5 * n_vol + 4)}' if n_vol <= 4 else '30 x 25 x 17'),
                 round(0.7 * n_vol + 0.2 + 0.1 * (n_vol - 1), 1))
    qui = 'Anonyme' if nom == 'Anonyme' else f'{prenom} {nom}'.strip()
    niveau = paragraphe(ancienne, 'État')
    mine = photos_pour(photos, nom, titre, tset)
    v = dict(
        num=num, lot=lot, album=album, nom=nom, prenom=prenom, titre=titre,
        tome=tome if tome not in ('—', '') else '', titreAnnonce=titre_annonce,
        description=description(qui, titre, album, tomes, lot, ancienne),
        etat='très bon' if 'très bon' in niveau else 'bon',
        volumes=volumes, prix=prix, vendu=vendu,
        colis=dict(dimensions=colis[0], poids=colis[1]),
        images=images(num, mine))
    if not v['images']:
        print('⚠ aucune photo :', num, auteur, titre, tome)
    return v


def main():
    photos = [parse_photo(f) for f in os.listdir(PHOTOS) if f.lower().endswith(('.jpg', '.jpeg'))]
    wb = openpyxl.load_workbook(XLSX, data_only=True)
    ws = wb['les annonces']
    inventaire = inventaire_par_volume(wb)
    head = {text(ws.cell(1, c).value): c for c in range(1, ws.max_column + 1)}
    col = lambda r, name: ws.cell(r, head[name]).value
    nums = {col(r, 'N° Annonce') for r in range(2, ws.max_row + 1)} | {e[0] for e in EXTRAS}
    ventes, prev_num = [], 0
    for r in range(2, ws.max_row + 1):
        if not text(col(r, 'Auteur')):
            continue
        num = col(r, 'N° Annonce')
        if num is None:
            # Ligne ajoutée sans numéro : premier numéro libre après la ligne précédente.
            num = prev_num + 1
            while num in nums:
                num += 1
            nums.add(num)
        prev_num = num
        ventes.append(vente(
            num, text(col(r, 'Auteur')), text(col(r, 'Titre')), text(col(r, 'Tome')),
            # Prix conseillé, ou à défaut le prix saisi en colonne B.
            col(r, 'Prix annonce conseil') or ws.cell(r, 2).value,
            photos, inventaire, ancienne=text(col(r, 'Description annonce')),
            colis=(text(col(r, 'Dimensions colis (cm)')), col(r, 'Poids colis (kg)')),
            titre_annonce=text(col(r, 'Titre annonce')),
            # Colonne facultative « Vendu » : toute valeur (x, oui, 1…) sauf « non » marque la vente comme vendue.
            vendu='Vendu' in head and text(col(r, 'Vendu')).lower() not in ('', 'non', 'no', '0', 'false')))
    for num, auteur, titre, tome, prix in EXTRAS:
        ventes.append(vente(num, auteur, titre, str(tome), prix, photos, inventaire))
    ventes.sort(key=lambda v: v['num'])
    with open(os.path.join(HERE, 'data.js'), 'w', encoding='utf-8') as f:
        f.write('window.VENTES = ' + json.dumps(ventes, ensure_ascii=False, indent=1) + ';\n')
    print(len(ventes), 'ventes,', sum(len(v['images']) for v in ventes), 'photos')


if __name__ == '__main__':
    main()
