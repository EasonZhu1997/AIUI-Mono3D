# Modèles animés · Misa et Honey

[简体中文](README.md) · [English](README.en.md) · [日本語](README.ja.md) · **Français** · [Accueil](../../README.fr.md)

**[Misa Songfeng · Tai-chi en 24 formes](misa-taichi/README.md)** · [Lecture hors ligne](../../index.html) · [GLB animé](misa-taichi/Misa-TaiChi.glb)

**[Misa 360 · 1 000 triangles](misa-360/README.md)** · [GLB](misa-360/Misa.glb) · [360°](misa-360/Misa.png)

[Misa eye-v3](misa-eye-v3/README.md) · Complément facultatif avec 869 sommets, une bague à l’index droit et les poignets nus

`r2` utilise désormais un noyau précompilé qui dessine toutes les lignes à l’identique, sans changer la cadence. Ajoutez `--stock-kernel` pour revenir au noyau R2 d’origine. Sur un petit échantillon relevé sur RG1 à vitesse normale, le temps médian de rendu de toutes les lignes est passé d’environ 19,1 à 16,5 ms. Le gain sur RG2 reste à mesurer. Le moteur ne peut pas corriger un ralentissement général de l’appareil.

La [rotation fluide](misa-eye-v3/TURN.md) est désactivée par défaut. Les huit mouvements utilisent l’affichage direct sans plafond supplémentaire, quel que soit le mode de rendu. La charge CPU peut augmenter. Ajoutez `--turn-hz=30` pour rétablir la limite précédente. Si le rendu reste lent, le moteur dessine une ligne sur deux et la duplique. Les traits fins peuvent paraître discontinus ou plus épais. Le rendu intégral reprend dès que le dessin redevient durablement rapide, même en pleine rotation, ou immédiatement à l’arrêt ou en pause. Ajoutez `--no-half-rows` pour conserver toutes les lignes ou réglez les deux seuils avec `--turn-threshold-ms=26`. Le seuil de retour vaut 60 % du seuil de déclenchement, soit 15,6 ms par défaut. Ce réglage réduit les retours prématurés sans accélérer le rendu de chaque image.

```sh
npm ci --ignore-scripts --prefix examples/characters/misa-live
npm run demo:misa-eye-v3 -- ../eye-smooth fr r2 --smooth-turn
```

**Éclairage facultatif pour Gym et eye-v3 R2**

Préparez AssemblyScript 0.27.31 comme indiqué plus haut. Exécutez les commandes à la racine du dépôt avec un nouveau chemin pour chaque compilation.

```sh
npm run demo:gym -- ../gym-light fr --light=enhanced
npm run preview:gym -- ../gym-light.html fr --light=enhanced
npm run demo:misa-eye-v3 -- ../eye-light fr r2 --light=enhanced
```

`enhanced` combine une lumière principale et un léger éclairage d’appoint, un contour d’un pixel et une lueur au sol qui s’estompe quand le pied se lève. Séparez les effets par des virgules, par exemple `--light=dual,left,outline=120,contact`. `dual` active à la fois `key` et `fill`. `left` inverse leur direction. L’intensité de `outline` va de 1 à 255 et vaut 160 par défaut. Retirez un effet de la liste pour le désactiver.

Omettez `--light` ou utilisez `original` pour retrouver le rendu précompilé. R2 conserve le noyau rapide qui dessine toutes les lignes. Ajoutez `--stock-kernel` pour revenir au premier noyau R2. L’éclairage augmente le temps de rendu sans modifier la cadence cible. Le coût sur les lunettes reste à mesurer. [Commandes en cours de lecture](RENDERING.md#misa-light)

Pour la démonstration en 3D temps réel à 1 765 triangles, consultez [Misa Live Mesh](misa-live/README.fr.md). [Misa 4 062](misa-4062/README.md#français) propose huit mouvements en vue frontale avec couleurs par sommet et dos partiel. Comparez le [cache local](../../reports/dynamic.fr.md) au [prérendu](../../reports/motion.fr.md).

Les GLB ci-dessous contiennent textures et animations. Ouvrez un fichier dans une visionneuse compatible, puis choisissez une séquence. Pour une silhouette de course légère sur RG, essayez la [compétence pour agents](../../README.fr.md#compétence-pour-agents).

| Personnage | Couleurs d’origine | Vert monochrome | Triangles par modèle | Mouvements |
| --- | --- | --- | ---: | --- |
| Misa V4 | [Tenue rétro](misa-v4/Misa_Retro.glb) | [Vert](misa-v4/Misa_Green.glb) | 3 660 | Course, marche rapide, salut |
| Singe V3 | [Honey jaune](monkey-v3/Honey.glb) | [Mint](monkey-v3/Mint.glb) | 500 | Montées de genoux |

## Aperçu hors ligne

À la racine, `npm run demo:fr -- ../mono3d-fr` crée une copie française. Ouvrez `misa-v4/index.html` ou `monkey-v3/index.html` dans `../mono3d-fr/examples/characters/`. Les liens suivants ouvrent les pages d’origine.

Extrayez le dépôt en conservant les dossiers et le fichier commun `preview.js`. Les pages s’ouvrent sans installation dans un navigateur WebGL 2. La scène est construite à partir du code de modélisation. Les contours dessinés, l’éclairage et le plateau tournant sont propres à cet aperçu.

### Misa V4

![Misa de face, en train de saluer et de courir en vert](misa-v4/Misa.png)

Ouvrez [Misa](misa-v4/index.html). Faites glisser ou utilisez les flèches pour tourner et appuyez sur Espace pour mettre en pause. Essayez les vues rétro, lumière douce et verte. Les transformations des nœuds animent 63 maillages. Chaque séquence boucle séparément.

| Séquence | Mouvement | Durée |
| --- | --- | ---: |
| `MisaJog` | Course | 0,80 s |
| `MisaWalk` | Marche rapide | 1,13 s |
| `MisaWave` | Salut | 2,10 s |

### Singe V3

![Honey et Mint de face, de profil, de dos et en marche](monkey-v3/view.png)

Ouvrez [Honey](monkey-v3/index.html). Choisissez **Dos** (背面) pour voir la queue et les pieds de dos ou **Côte à côte** (并排对比) pour comparer côte à côte lumière douce et contours dessinés. Le tronc, les jambes et la queue forment un maillage continu. Conservez les poids d’articulation à l’import et lancez `KneeLift`, qui boucle chaque seconde.

## Mesures RG

Le 19 décembre 2026, une page AIUI autonome a joué `MisaJog` en 480 × 352 sur une paire de RG. Chaque rappel de l’écran déclenchait un dessin sans plafond supplémentaire. L’essai utilisait le noyau Wasm 0.14.0 à 1×, un échantillonneur UV distinct et les sept textures d’origine. Chaque ligne donne la moyenne de deux essais de 45 secondes après retrait de deux secondes de chaque côté.

| Misa en vert | Images affichées/s | CPU hôte | CPU enregistreur |
| --- | ---: | ---: | ---: |
| Sans enregistrement | 6,85 | 95,6 % | — |
| Enregistrement système | 6,78 | 95,6 % | 6,3 % |

Les cadences reposent sur les horodatages SurfaceFlinger dédoublonnés. Les pourcentages CPU se rapportent à un cœur. Le modèle détaillé sert de référence visuelle et de mesure. La page de test séparée assure la lecture glTF, l’interpolation et l’échantillonnage. Le singe reste à mesurer, ainsi que les deux personnages en enregistrement augmenté avec caméra.

## Modifier et exporter

[Source de Misa](misa-v4/misa.js) · [Singe et mouvement](monkey-v3/main.js) · [Déformation du tronc et de la queue](monkey-v3/lower.js) · [Contours](monkey-v3/comic.js)

Pour reconstruire `preview.js` avec Node.js 22 ou 24, exécutez les commandes **dans ce dossier**.

```sh
npm install --no-package-lock
npm run build
```

Pour obtenir de nouveaux GLB, ouvrez ensuite l’aperçu voulu et lancez l’expression correspondante dans la console du navigateur.

| Aperçu | Couleurs d’origine | Vert |
| --- | --- | --- |
| Misa | `await window.exportMisa(false)` | `await window.exportMisa(true)` |
| Singe | `await window.exportOne(0)` | `await window.exportOne(1)` |

[Licence du projet](../../LICENSE) · [Licence de Three.js r164](THREE-LICENSE.txt)
