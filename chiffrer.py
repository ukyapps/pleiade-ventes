"""Chiffre les données et les photos du site avec le mot de passe.

Usage : PLEIADE_MDP='...' python3 chiffrer.py   (ou sans variable : le mot de passe est demandé)
À lancer après build.py. Produit site.enc.json et le dossier e/ : ce sont les seuls fichiers
de données publiés. data.js et img/ restent en local (voir .gitignore).

Chiffrement : AES-256-GCM, clé dérivée du mot de passe par PBKDF2-HMAC-SHA256.
"""
import base64, getpass, hashlib, hmac, json, os, shutil
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

HERE = os.path.dirname(os.path.abspath(__file__))
ITERATIONS = 600_000
PARAMS = os.path.join(HERE, 'chiffrement.json')   # sel public, conservé d'un build à l'autre
OUT_DIR = os.path.join(HERE, 'e')
b64 = lambda b: base64.b64encode(b).decode()


def cle(mdp):
    if os.path.exists(PARAMS):
        p = json.load(open(PARAMS))
        sel, it = base64.b64decode(p['sel']), p['iterations']
    else:
        sel, it = os.urandom(16), ITERATIONS
        json.dump({'sel': b64(sel), 'iterations': it}, open(PARAMS, 'w'))
    return hashlib.pbkdf2_hmac('sha256', mdp.encode(), sel, it, 32), sel, it


def chiffrer(k, data):
    # Nonce dérivé du contenu : un fichier inchangé donne le même fichier chiffré (pas de faux changements dans git).
    nonce = hmac.new(k, data, hashlib.sha256).digest()[:12]
    return nonce + AESGCM(k).encrypt(nonce, data, None)


def main():
    mdp = os.environ.get('PLEIADE_MDP') or getpass.getpass('Mot de passe du site : ')
    k, sel, it = cle(mdp)
    src = open(os.path.join(HERE, 'data.js'), encoding='utf-8').read()
    ventes = json.loads(src[src.index('['):src.rindex(']') + 1])

    shutil.rmtree(OUT_DIR, ignore_errors=True)
    os.makedirs(OUT_DIR)
    for v in ventes:
        for im in v['images']:
            for champ in ('src', 'thumb'):
                chemin = os.path.join(HERE, im[champ])
                # Nom opaque, stable pour un même fichier et un même mot de passe.
                nom = hmac.new(k, im[champ].encode(), hashlib.sha256).hexdigest()[:20] + '.bin'
                with open(chemin, 'rb') as f, open(os.path.join(OUT_DIR, nom), 'wb') as g:
                    g.write(chiffrer(k, f.read()))
                im[champ] = 'e/' + nom

    blob = chiffrer(k, json.dumps(ventes, ensure_ascii=False).encode())
    json.dump({'v': 1, 'sel': b64(sel), 'iterations': it, 'donnees': b64(blob)},
              open(os.path.join(HERE, 'site.enc.json'), 'w'))
    print(len(ventes), 'ventes chiffrées,', len(os.listdir(OUT_DIR)), 'images chiffrées')


if __name__ == '__main__':
    main()
