# Autres scènes Mono3D et mesures

[简体中文](engine.md) · [English](engine.en.md) · [日本語](engine.ja.md) · **Français** · [Guide](../SKILL.fr.md)

La compétence contient le personnage. Cube, Gym et Stage nécessitent une copie locale du dépôt. Consultez [les exports et la migration](../../../docs/INTEGRATION.fr.md). Conservez les chemins, la licence MIT et les mentions des ressources.

## Adapter une page

- Lancez `node "<skill>/scripts/check-page.mjs" ./page.html` sur une page HTML ou Ink. Ajoutez l’id du canevas en cas d’ambiguïté. Le script lit les balises sans exécuter la page. Si `scale: null`, vérifiez les dimensions à l’exécution. Contrôlez le cycle de vie séparément.
- Placez [la pose fixe](pages.md#static) près de `mono3d-runner.js`. Créez `const draw = mountStill(ctx)`, puis appelez `draw()` après le fond. Pour [Ink](pages.md#ink), copiez le module dans `lib/` et fusionnez les rappels existants. Cet exemple possède son canevas. Sur un canevas partagé, l’hôte efface et soumet.
- Les autres exemples ESM partent de la racine du dépôt. Pour [Cube](pages.md#cube), créez `const cube = mountCube(ctx, bytes, 'simulate')` avec les octets de `assets/mono3d.wasm`. Gardez la référence et traitez un échec de `await cube.ready` en libérant le cube. Quand la page est visible, appelez `cube.show()`, puis `cube.simulate([0,0,0,1])`. Dans la boucle existante, `cube.draw(elapsedMs)` remplace l’image avant le HUD. Appelez `hide()` au masquage et `dispose()` à la fermeture, même pendant le chargement.
- Pour [Gym](pages.md#gym), créez `const player = mountCoach(ctx, {meta, read, onChange, onError})`. Dans la page Ink générée, reprenez `meta: catalog` et `read: id => assets[id].arrayBuffer()`. Choisissez cet adaptateur au démarrage ou gardez `createGym` pour le menu existant. Le lecteur possède déjà son horloge. Reliez `await player.show()`, `await player.hide()` et `await player.dispose()` au cycle de vie. Traitez les refus et les erreurs signalées par `onChange`.
- `SceneCamera` commence en mode `fixed`. Utilisez `head` après autorisation ou `simulate` sur ordinateur. Seule la rotation sur place est suivie. En cas de dérive, appelez `recenter()`. Si le signal manque, gardez la vue fixe et les touches. `GazeController` utilise l’orientation de la tête. Démarrez le coach avec `mode: 'simulate'` et appelez `player.simulate([0,0,0,1])` pour tester le maintien au centre. En vue fixe, `player.dispatch('tap', {x:240,y:176})` met en pause et `player.setPaused(false)` reprend la lecture. Pour le menu ou les deux coachs, choisissez [Stage](pages.md#stage), par exemple `mountStage(ctx, {meta, read, menu: false})`.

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

Par défaut, Canvas règle la luminosité selon le rang des segments. Ajouter ou retirer des segments peut donc modifier la luminosité des autres. Les anneaux utilisent `createTubes(capacity, focal, {lightRange: [4, 4.9]})` pour fixer les distances en mètres. Seuls la profondeur du milieu du segment et `light` déterminent alors sa couleur de base.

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
