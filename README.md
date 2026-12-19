# Frameleader

Frameleaders, framelines, calculs de surfaces utiles et couverture optique. Flask + `index.html`, même modèle que Stills-Manager.

```
python3 server.py          # http://127.0.0.1:5003  (FRAMELEADER_PORT pour changer)
node tests/engine.test.js  # tests du moteur de calcul
```

| Fichier | Rôle |
|---|---|
| `engine.js` | Calculs purs : fit ratio, desqueeze, safety, px↔mm, sorties proxy, couverture cercle/rectangle |
| `render.js` | Rendu canvas des frameleaders, SVG de couverture, pages A4 du document, encodeur TIFF |
| `index.html` | UI (projet, groupes caméra, sorties, habillage, export) |
| `server.py` | Données, projets, export de fichiers dans un dossier |
| `data/*.json` | Caméras (px + mm), optiques (cercle image), presets de sorties. `approx: true` = à vérifier |

Données utilisateur : `~/.frameleader/` (`custom.json` caméras/optiques perso, `projects/`).

Arrondi par défaut « largeur, hauteur déduite » : 3253×1627 (Mini OG, 2.00, 95 %) comme dans le workflow doc ;
sur l'Alexa 35 4.6K on obtient 4378×2189 (le doc indique 4377×2189 — écart d'1 px sur l'arrondi de 4377,6).
