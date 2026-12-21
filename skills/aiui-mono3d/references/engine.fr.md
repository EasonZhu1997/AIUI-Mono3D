# Autres scènes Mono3D et mesures

[简体中文](engine.md) · **Français** · [Guide](../SKILL.fr.md)

Le personnage est inclus dans la compétence. Les autres scènes utilisent les sources du [dépôt Mono3D](https://github.com/EasonZhu1997/AIUI-Mono3D). Cherchez d’abord une copie dans le projet. Si nécessaire, utilisez un dossier séparé. Conservez les chemins et la licence MIT. Ces interfaces correspondent à la version 0.14.0.

## Pistes, lignes et anneaux

Pour quelques traits fins, préférez Canvas. Les quatre anneaux utilisent `examples/tubes.js`, `examples/orbit.js`, `lib/tubes.js`, `lib/matrix.js` et `lib/mono3d.js` sans binaire Wasm.

```js
import { tubeOrbit } from './examples/tubes.js'
const paintRings = tubeOrbit(ctx, 24)
function drawScene(seconds) {
  paintRings(seconds, 0, false)
  runner.draw(seconds)
  if (ctx.flush) ctx.flush()
}
```

Appelez `paintRings` en premier car il efface l’écran. Pour un tracé personnalisé, utilisez `createTubes(capacity)` puis, par image, `begin()`, un ou plusieurs `path(xyz, matrix, width, light, closed)` et `draw(ctx, shine)`. Comptez les segments, y compris celui de fermeture. Utilisez une matrice 3 × 4 par lignes et une épaisseur en unités du monde. Le tri par milieu peut mal représenter les intersections épaisses.

## Volumes et rotation

Pour gérer la profondeur, utilisez une même version de `assets/mono3d.wasm`, `lib/mono3d.js`, `lib/matrix.js` et `examples/cube.js`. Chemins relatifs à `pages/index/index.ink`.

```js
import mono from '../../assets/mono3d.wasm'
import { bindCube } from '../../examples/cube.js'
async function initCube(ctx) {
  return bindCube(ctx, await mono.arrayBuffer(), 1)
}
```

Conservez le résultat asynchrone. Appelez `paint(seconds, camera)` par image avec `null` sans caméra. Dessinez les informations ensuite. La projection écrase les sommets. Rechargez la copie de travail depuis la source avant chaque rendu. Commencez à 1× et tenez compte du total des triangles et de la surface projetée.

Avec `Headset` de `lib/orientation.js`, appelez `start()`, puis `lock()` après stabilisation, `view()` par image, `recenter()` au besoin et `stop()` en quittant. La rotation garde l’œil fixe. Revenez à la vue fixe si le signal manque. Le curseur de l’aperçu simule uniquement l’orientation horizontale.

## Cadence et enregistrement

- Gardez l’appareil et le mouvement identiques. Séparez absence d’enregistrement, enregistrement simple et réalité augmentée avec caméra. Indiquez durée, résolution, limite de cadence, état thermique et essais manquants.
- Dans `lib/pacing.js`, `new FramePacer()` commence à 40 Hz. Personnalisez les paliers avec `new FramePacer({rates:[60,40,30,20,15,10]})`. Couplez `ready(nowMs)` et `submit(costMs)`. Les démos de la compétence utilisent une cible fixe. Pour trouver le plafond, dessinez à chaque rappel de l’écran.
- Séparez soumissions, présentations et vidéo. Après dédoublonnage, divisez le nombre d’images moins un par le délai entre première et dernière en secondes. Notez le minimum sur une seconde, le P95 et les intervalles de plus de 25 ms. Distinguez l’hôte et l’enregistreur, 100 % représentant un cœur.
- Avec ffprobe, lancez `node tools/video.mjs local.mp4 4 12` à la racine pour les secondes 4 à 12. Comparez les articulations entre images successives pour repérer les doublons.
- [Les mesures de style RG](https://github.com/EasonZhu1997/AIUI-Mono3D/blob/main/reports/rg-style-guide.fr.md) concernent un squelette léger seul sur une courte durée. Revalidez pistes, groupes, maillages, séances longues et réalité augmentée.
