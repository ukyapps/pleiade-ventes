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


def description(qui, titre, album, tomes, lot, ancienne, volumes):
    """Format : en-tête, reliure + état, détail des volumes, provenance, livraison."""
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
    blocs = [tete, f'{reliure} {etat}']
    details = []
    for x in volumes:
        ligne = ' · '.join(b for b in [x.get('isbn') and f"ISBN {x['isbn']}", x.get('depotLegal') and f"dépôt légal {x['depotLegal']}",
                                        x.get('edition') and f"n° d’édition {x['edition']}", x.get('impression') and f"n° d’impression {x['impression']}"] if b)
        if ligne:
            details.append(f"Tome {x['tome']}\n{ligne}" if x.get('tome') else ligne)
    if details:
        blocs.append('\n'.join(details))
    return '\n\n'.join(blocs + [provenance, LIVRAISON])


def vente(num, auteur, titre, tome, prix, photos, inventaire, ancienne='', colis=None, titre_annonce='',
          statut='en-cours', prix_vente=None):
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
        description=description(qui, titre, album, tomes, lot, ancienne, volumes),
        etat='très bon' if 'très bon' in niveau else 'bon',
        volumes=volumes, prix=prix, statut=statut, prixVente=prix_vente,
        colis=dict(dimensions=colis[0], poids=colis[1]),
        images=images(num, mine))
    if not v['images']:
        print('⚠ aucune photo :', num, auteur, titre, tome)
    return v


def nombre(v):
    """'€22,5' / 22.5 -> 22.5 ; texte ou vide -> None"""
    if isinstance(v, (int, float)):
        return v
    m = re.search(r'\d+(?:[.,]\d+)?', str(v or ''))
    return float(m.group().replace(',', '.')) if m and not re.search(r'[a-zA-Z]{3}', str(v)) else None


def statut_de(v):
    """Colonne « VENDU » : un montant = vendu à ce prix ; « mis de côté » / « réservé » = réservé."""
    if v is None or str(v).strip() == '':
        return 'en-cours', None
    if nombre(v) is not None:
        return 'vendu', nombre(v)
    if re.search(r'côté|cote|réserv|reserv', str(v), re.I):
        return 'reserve', None
    return 'vendu', None


# Ventes dont le statut n'est pas lisible dans l'Excel (prix saisi dans la mauvaise colonne).
STATUTS_FORCES = {('simon', 'oeuvres', '1 à 2'): ('vendu', 105)}


def main():
    photos = [parse_photo(f) for f in os.listdir(PHOTOS) if f.lower().endswith(('.jpg', '.jpeg'))]
    wb = openpyxl.load_workbook(XLSX, data_only=True)
    ws = wb['LE BON COIN']
    inventaire = inventaire_par_volume(wb)
    head = {text(ws.cell(1, c).value): c for c in range(1, ws.max_column + 1)}
    col = lambda r, name: ws.cell(r, head[name]).value
    c_prix = head['Prix mis']
    nums = {ws.cell(r, 1).value for r in range(2, ws.max_row + 1)}
    ventes, prev_num = [], 0
    for r in range(2, ws.max_row + 1):
        auteur = text(col(r, 'Auteur'))
        if not auteur:
            continue
        num = ws.cell(r, 1).value
        if num is None:
            # Ligne sans numéro : premier numéro libre au-delà des numéros existants.
            num = max(n for n in nums if isinstance(n, int)) + 1
            nums.add(num)
        # Sur certaines lignes, le prix est une colonne plus à gauche que « Prix mis ».
        avant, prix_mis, apres = (ws.cell(r, c_prix + d).value for d in (-1, 0, 1))
        if nombre(avant) is not None:
            prix, (statut, prix_vente) = nombre(avant), statut_de(prix_mis)
        else:
            prix, (statut, prix_vente) = nombre(prix_mis), statut_de(apres)
        if 'Saint' in auteur and 'xup' in auteur:
            auteur = 'Saint-Exupéry, Antoine de'
        titre, tome = text(col(r, 'Titre')), text(col(r, 'Tome'))
        cle = (fold(auteur.split(',')[0]), fold(titre.replace('LOT ', '')), tome)
        statut, prix_vente = STATUTS_FORCES.get(cle, (statut, prix_vente))
        if prix is None and statut == 'vendu':
            prix = prix_vente
        ventes.append(vente(
            num, auteur, titre, tome, prix, photos, inventaire,
            ancienne=text(col(r, 'Description annonce')), titre_annonce=text(col(r, 'Titre annonce')),
            statut=statut, prix_vente=prix_vente))
    ventes.sort(key=lambda v: v['num'])
    with open(os.path.join(HERE, 'data.js'), 'w', encoding='utf-8') as f:
        f.write('window.VENTES = ' + json.dumps(ventes, ensure_ascii=False, indent=1) + ';\n')
    print(len(ventes), 'ventes,', sum(len(v['images']) for v in ventes), 'photos')


if __name__ == '__main__':
    main()
