# Rendu et débogage avec Mono3D

[简体中文](ENGINE.md) · [English](ENGINE.en.md) · [日本語](ENGINE.ja.md) · **Français**

[Retour à l’accueil](../README.fr.md) · [Intégration Web et Ink](INTEGRATION.fr.md)

Exécutez les commandes à la racine des sources avec Node.js 22 ou 24. Les imports des modules pour navigateur partent de ce répertoire. L’exemple Ink précise le chemin de la page.

## Quatre anneaux

L’[image d’accueil](images/orbit.png) provient du [laboratoire d’enregistrement](../recording.html) dans Chromium sur ordinateur. Nous avons désactivé la rotation automatique, réglé le lacet à zéro et piloté l’horloge pour déclencher le premier dessin à 4,6 s. Après avoir suspendu l’animation, nous avons changé de mode de rendu, puis juxtaposé les deux images de 480 × 352 pixels sur fond noir. Les légendes, les compteurs et les graduations ont été ajoutés ensuite. Cet aperçu ne reproduit ni l’optique ni la cadence des lunettes.

Comparez le [code de la page](../examples/lab.html.in) au [calcul de la pose commun aux deux modes](../examples/orbit.js). Dans un module ES pour navigateur, fournissez un contexte 2D `ctx` et les octets `bytes` de `assets/mono3d.wasm`. Le second dessin remplace le premier. Enregistrez chaque image séparément pour les comparer côte à côte.

```js
import {
  tubeOrbit
} from './examples/tubes.js'
import {
  createOrbit
} from './examples/orbit.js'

const draw = tubeOrbit(ctx, 24)
draw(4.6, 0)

const orbit =
  await createOrbit(bytes)
orbit.draw(4.6, false, 0)
const frame =
  ctx.createImageData(480, 352)
frame.data.set(orbit.pixels)
ctx.putImageData(frame, 0, 0)
```

Avec `orbit.draw(4.6, true, 0)`, le maillage léger de 1 536 triangles suit la même trajectoire que les 6 144 triangles de droite. Pour modifier l’épaisseur d’un anneau, changez le deuxième nombre de son entrée dans `rings`, lancez `npm run demo` et rouvrez la page.

Pour l’interface française, exécutez `npm run demo:fr -- ../mono3d-fr` dans les sources et ouvrez `../mono3d-fr/recording.html`. Vous y trouverez **Pause**, **Traits natifs**, **Maillage léger** et **Maillage fin**. Le menu **Cadence** propose un réglage automatique plafonné à 40 images/s et deux cibles fixes à 30 et 60 images/s. Le même dossier contient `demo.html` pour la scène équestre, les pages de Misa V4 et du singe sous `examples/characters/`, ainsi que la version française de [recording.ink](../recording.ink) pour le débogueur de page AIUI. Le [protocole de mesure](../reports/recording.fr.md) distingue le dessin, l’envoi à l’hôte et les images encodées dans la vidéo.

## Tracer des anneaux avec Canvas

```js
import {tubeOrbit} from './examples/tubes.js'
import {FramePacer} from './lib/pacing.js'

export function start(ctx) {
  const draw = tubeOrbit(ctx, 24)
  const pace = new FramePacer()
  const clock = () => performance.now()
  const start = clock()
  let job, stopped = false
  function next() {
    if (stopped) return
    const t = clock()
    if (pace.ready(t)) {
      const seconds = (t - start) / 1000
      draw(seconds, .05 * Math.sin(1.4 * seconds))
      if (ctx.flush) ctx.flush()
      pace.submit(clock() - t)
    }
    job = requestAnimationFrame(next)
  }
  next()
  return () => { stopped = true; cancelAnimationFrame(job) }
}
```

Passez à `start` un contexte Canvas 2D de 480 × 352. Appelez la fonction de nettoyage renvoyée quand la page est masquée ou fermée. Si l’hôte possède une boucle, appelez-y `ready` avec une horloge monotone.

- `createTubes(capacity, focal)` réserve la mémoire des segments. À chaque image, appelez `begin()`, puis `path(xyz, matrix, width, light, closed)` pour chaque tracé et enfin `draw(ctx, shine)`. Utilisez les mêmes unités pour les coordonnées et l’épaisseur du trait, ainsi qu’une transformation rigide 3 × 4 stockée par lignes. Les segments qui traversent le plan proche à 0,14 m sont ignorés. Par défaut, Canvas règle la luminosité selon le rang des segments, du plus éloigné au plus proche. Ajouter ou retirer des segments peut modifier la luminosité des autres.
- Pour stabiliser les couleurs, utilisez `createTubes(capacity, focal, {lightRange: [4, 4.9]})` comme dans l’exemple des quatre anneaux. `lightRange` attend `[near, far]` en mètres. Les deux valeurs doivent être finies et respecter `0 <= near < far`, sinon Canvas lève une exception `RangeError`. Quand le milieu du segment s’éloigne de la caméra, le coefficient appliqué à `light` diminue progressivement de 0,92 à la borne proche à 0,42 à la borne éloignée. Au-delà de chaque borne, il garde la valeur de cette borne. Le mode profondeur ignore cette option.
- Sur Canvas, le tri se fonde sur la profondeur au milieu de chaque segment. Pour limiter les erreurs, divisez chaque trait long en au moins 8 segments et adaptez `capacity` au nombre total obtenu. Si des tiges se croisent, suivez [l’exemple du mode profondeur (en chinois)](../examples/shading-lab/README.md) et utilisez `createTubes(capacity, focal, {depth: pass, vertices: reserved})`. Dessinez les maillages et appelez `draw()` sur la file des tubes dans le même rappel de `pass.renderPose`. `HybridPlayer` alterne entre la lecture d’une séquence et la 3D en temps réel. Il ne corrige pas les erreurs d’occlusion.
- `new FramePacer()` démarre à 40 Hz et peut descendre à 30, 20, 15 ou 10 Hz. Utilisez `{rates:[30]}` pour fixer la cadence ou `{rates:[60,40,30,20,15,10]}` pour commencer à 60 Hz. À chaque réponse positive de `ready(nowMs)`, appelez une fois `submit(costMs, poseId, warm)`. Omettez l’identifiant pendant les poses immobiles. Passez `warm=false` durant la préparation. `idleMs(nowMs, limitMs, reserveMs)` indique le temps disponible pour les petites tâches. Appelez `reset()` au retour. L’hôte gère l’enregistrement.
- `reducePatch(xyz, indices, targetFaces, {locked:[0,3]})` simplifie hors ligne un petit maillage rigide à matériau unique. `sources` permet de copier les attributs d’origine. `indices` donne les triangles et `root` le sommet conservé pour chaque ancien sommet. Séparez au préalable les os, les matériaux et les coutures UV. Verrouillez les points importants. Vérifiez la silhouette et le nombre final de triangles. La cible est approximative et des intersections restent possibles.
- Avec ffprobe dans le PATH, `node tools/video.mjs local.mp4 4 12` mesure la vidéo de la seconde 4 incluse à la seconde 12 exclue, depuis le premier horodatage valide.

## Rastérisation des triangles

Dans ces sources, `aiui-mono3d/mono3d.wasm` désigne le noyau d’origine de la version 0.16.1. Le chemin `aiui-mono3d/mono3d-2x.wasm` pointe vers `assets/mono3d.wasm`. C’est ce binaire que chargent les exemples pour l’échantillonnage 1× et le mode 2× optimisé. Pour revenir à la version précédente, `assets/mono3d-016.wasm` conserve la même interface et le même format de sortie. Voir les [vérifications de compilation (en chinois)](../tools/BUILD-CHECKS.md).

## Dessiner un cube plein

Dans un projet AIUI, copiez `assets/`, `lib/` et `examples/cube.js` en conservant les chemins relatifs. Placez cet exemple dans `pages/index/index.ink`.

```js
import mono from '../../assets/mono3d.wasm';
import {bindCube} from '../../examples/cube.js';

async function initCube(ctx) {
  const paint = await bindCube(ctx, await mono.arrayBuffer(), 1);
  paint(0);
  return paint;
}
```

Conservez la fonction renvoyée et appelez `paint((Date.now() - start) / 1000)` dans la boucle. Elle remplace toute l’image. Dessinez les légendes ensuite. À la fermeture, arrêtez le rendu et libérez les références. Pour passer à 2×, réinitialisez avec 2 comme dernier argument. La sortie reste à 480 × 352.

Pour le suivi 3DoF, importez `Headset` depuis [orientation.js](../lib/orientation.js). Appelez `start()` puis `lock()` jusqu’à stabilisation. Passez la matrice de `view()` à `paint(seconds, matrix)`. La valeur `null` active la vue fixe si les données sont absentes ou périmées. Après `recenter()`, verrouillez à nouveau. Appelez `stop()` en quittant. Seule l’orientation change.

## Utiliser directement le moteur de rastérisation

Chargez ensemble [le noyau Wasm](../assets/mono3d.wasm), [l’interface JavaScript](../lib/mono3d.js) et [les fonctions matricielles](../lib/matrix.js). Utilisez `await asset.arrayBuffer()` puis `loadMono3D(bytes, memory, scratch, out)`. La scène et le noyau partagent une mémoire linéaire fixe via `env.memory`. Gardez sa taille constante pendant le rendu. [check.mjs](../check.mjs) fournit une disposition testée.

1. Écrivez quatre Float32 par sommet, les coordonnées XYZ en mètres puis l’intensité de 0 à 255. La caméra regarde vers les Z négatifs et Y pointe vers le haut. Utilisez des indices Uint16. Vérifiez les limites et décalages avant le rendu.
2. Appelez `begin(1)` ou `begin(2)` une fois par image pour vider les tampons.
3. Appelez `draw(mesh, matrix, focal)` pour chaque objet. `vertices` et `indices` sont des décalages en octets. `count` compte les sommets, `length` les indices et `solid` les premiers indices pour lesquels les faces arrière peuvent être éliminées. Mettez `solid` à zéro pour une surface ouverte. Les matrices 3 × 4 sont rangées par lignes. La focale s’exprime en pixels de sortie. La projection écrase les sommets de travail. Rechargez-les avant chaque dessin.
4. `finish()` renvoie le nombre de pixels éclairés. Copiez la vue RGBA partagée `pixels` dans ImageData et affichez-la. Le noir devient transparent. Les objets d’une même image partagent le tampon de profondeur.
5. Pour une rotation autour d’un point fixe, mettez en cache une vue élargie avec `offAxis` et `reproject`. Redessinez si la position de l’œil, le modèle, la lumière ou la pose change. La démo équestre recalcule une vue détaillée une fois la tête stabilisée.

Réservez des plages distinctes. Alignez la zone de travail, la sortie et les sommets sur 4 octets, les indices sur 2. Les valeurs `length` et `solid` doivent être des multiples de 3 avec `0 ≤ solid ≤ length`. Pour la projection seule, utilisez `length: 0`. Le moteur vérifie les plages et les paramètres de projection. Au chargement, vérifiez que chaque indice est inférieur à `count`, que les coordonnées sont finies et que l’intensité est comprise entre 0 et 255. Vous évitez ainsi de parcourir la géométrie à chaque image.

Un seul sommet à moins de 0,14 m suffit à écarter le triangle entier. Le moteur gère la projection, l’intensité et les occultations. L’application fournit textures et éclairage. Le tri des transparences, la physique, la stéréoscopie et le suivi en translation restent à sa charge.

## Lecture à vue fixe et rendu en temps réel

Pour répéter un mouvement à caméra et éclairage constants, [bakeSequence et SequencePlayer](../lib/sequence.js) utilisent jusqu’à 256 couleurs RGBA par séquence et mettent à jour les pixels modifiés. Avec `npm run bench:sequence`, comparez chaque image des trois vues du cheval au rendu en direct. Consultez les [mesures sur RG](../reports/sequence.fr.md).

Le [guide GLB et rendu hybride](../reports/hybrid.fr.md) décrit la conversion hors ligne, les images clés adaptatives, le préchargement et le retour à la 3D quand la caméra bouge. Installez les dépendances du convertisseur avec `npm ci --ignore-scripts --prefix tools/glb`, puis lancez `npm run test:glb`.

## Budget de triangles sur RG

Pour des volumes animés, commencez avec **1 500 triangles par image**. Pour enregistrer, prévoyez une variante à **750 triangles** au maximum. Ce second budget reste à valider. Aucun des deux ne garantit 30 images/s. Comptez toutes les instances visibles soumises au rendu avant élimination des faces arrière. Un quadrilatère compte pour deux triangles.

| Scène | Budget initial | Premier ajustement |
| --- | --- | --- |
| Un coach | 1 200 pour le corps, 300 pour le reste | Gardez le visage, les articulations et la silhouette. Suggérez les plis par des aplats. |
| Trois personnages | 400 chacun, 300 pour la piste et les accessoires | Simplifiez les sujets éloignés. Ne retirez les faces avant que si la caméra reste derrière eux. |
| Enregistrement | 600 pour le sujet, 150 pour le reste | Masquez les ornements et tracez les pistes et anneaux avec Canvas. |

Commencez à 1×. La sortie RGBA occupe 660 Kio. La mémoire de travail exige 825 Kio à 1× ou 3 300 Kio à 2×. Ajoutez les modèles, les caches et l’application. La surface couverte et les superpositions jouent aussi sur le coût. Mesurez le gros plan à chaud avec l’enregistrement actif. Pour un objet immobile, redessinez à la demande.

Deux enregistrements sur la même paire de lunettes RG ont servi à mesurer les quatre anneaux à 1× avec un plafond de 30 Hz. Pour chaque version et chaque maillage, les mesures portent sur les huit secondes centrales de quatre segments de dix secondes. L’utilisation du processeur se rapporte à un seul cœur.

| Triangles | Dessins/s, 0b4e9b8 → v0.14.0 | CPU de l’hôte | Intervalle entre images, moyenne des P95 par segment en v0.14.0 |
| ---: | ---: | ---: | ---: |
| 1 536 | 5,84 → 19,57 | 97,96 % → 93,60 % | 66,84 ms |
| 6 144 | 5,31 → 14,91 | 98,17 % → 96,76 % | 84,62 ms |

La page est passée en arrière-plan pendant l’essai prolongé. Une cadence stable de 30 images/s et l’enregistrement avec caméra restent à vérifier. Pour comparer 500, 750, 1 000 et 1 500 triangles, indiquez la surface couverte, le mode d’enregistrement et le 95ᵉ centile des intervalles (P95).

**Migration vers la version 0.14.0**. Mettez à jour `assets/mono3d.wasm` et `lib/mono3d.js` ensemble. L’API JavaScript reste identique. Si vous appelez le noyau Wasm directement, passez à `begin(scratch, scale, out)` la même adresse de sortie qu’à `finish`.

## Exemples et mesures

À la racine des sources, exécutez `npm run setup:tests`, puis `node bench.mjs --tubes --phases --jog --json`. En plus du test du cheval, la commande mesure quatre anneaux avec test de profondeur (96 ou 192 segments au total, en 1× et 2×). Elle indique les durées de préparation, d’effacement, de dessin et de composition. Jog simule une vue de profil, une rotation et une reprise à 48 Hz, avec des copies synchrones en mémoire pour le canevas. Ces durées locales ne permettent pas de déduire la cadence d’affichage des lunettes.

Indiquez un chemin de sortie qui n’existe pas encore. Les conditions diffèrent entre la lecture dans un navigateur, les entrées simulées et les essais antérieurs sur RG. Notez l’appareil, le point de vue, le mode d’enregistrement et le facteur d’échantillonnage. Les performances de Songfeng sur les lunettes restent à mesurer.

- La [démo équestre](../demo.html) a son propre [code de scène](../examples/horse.js). Le [laboratoire d’éclairage (en chinois)](../examples/shading-lab/README.md) compare les contours, les lignes et les maillages pour une même pose. Utilisez [reducePatch](../lib/lod.js) pour simplifier la géométrie hors ligne. [Premières mesures](../reports/horse-benchmark.fr.md)
- Essayez la [scène à deux personnages](../examples/stage-lab/README.md) et le [rendu groupé de maillages](../examples/stage-mesh/README.md). La salle propose des [profils de qualité](../examples/stage-lab/QUALITY.md) en 1× et 2×. Ces trois guides sont en chinois. Les modèles eye-v3 et 360 utilisent le mode 1×. Le cache d’échantillons 2× est facultatif.
- La [salle de sport](../examples/characters/misa-gym/README.md) et Dynamic partagent les mêmes commandes par défaut. À la compilation, utilisez `MONO3D_STAGE_INPUT=0` pour rétablir les anciennes touches ou `MONO3D_STAGE_INPUT=1` pour recevoir dans Ink les gestes reconnus par l’hôte. Consultez les guides en chinois sur la [reprise de la lecture](PLAYBACK-RECOVERY.md), le [chargement des mouvements par blocs](../examples/assets/README.md) et la [détection des intersections](../tools/inspect/README.md).
- Les [options de rendu](../examples/characters/RENDERING.md) couvrent la réutilisation des images identiques, le double tampon et le cache R2 d’[eye-v3](../examples/characters/misa-eye-v3/README.md). L’expérience B est désactivée par défaut. Passez `performance:true` à `createPlayback` pour [adapter la cadence à la charge (en chinois)](PERFORMANCE.md). Dans Eye, `adaptiveCache:true` réduit les écritures en cas d’échecs répétés du cache. Vérifiez la reprise avec `npm run test:performance` et simulez la lecture avec une horloge virtuelle via `npm run bench:performance`. La [chronologie (en chinois)](../tools/rg-trace/TIMELINE.md) détaille les coûts par seconde.
- [Live Mesh](../examples/characters/misa-live/README.fr.md) recalcule l’éclairage et les surfaces visibles à chaque image. Consultez les [données archivées](../reports/rg-live-mesh.json). Lancez `npm run demo:spatial -- ../misa-spatial` pour tester le [cache spatial](../examples/dynamic/SPATIAL.md#français). [Comparaison sur RG](../reports/rg-comparison.fr.md) · [Données par seconde](../reports/rg-comparison.json) · [Rendu en temps réel](../reports/rg-realtime.fr.md)
- Rejouez une rotation de tête avec `npm run demo:trajectory -- ../misa-replay` ou comparez [l’affichage direct et le double tampon](../lib/showcase.js) avec `npm run demo:showcase -- ../mono-showcase`. Chronométrez chaque scène séparément.

Avec `npm run test:rg-trace`, [analysez les relevés RG et testez la lecture et le cache](../tools/rg-trace/README.fr.md). Vous pouvez aussi utiliser vos propres mesures hors ligne, sans lunettes ni fichiers d’animation.

`createEyePlayback(ctx, wasm, {adaptive:true, reuse:true})` active la cadence adaptative, la réutilisation exacte des couleurs et de la profondeur des deux segments précédents et le préchauffage entre les images. Mesurez le coût avec `npm run bench:reuse`. La mise en cache peut ralentir le premier rendu. [API et retour aux réglages initiaux (en chinois)](../examples/characters/misa-eye-v3/PLAYBACK.md)

### Générer des pages hors ligne et des projets Ink

Commencez par le [guide d’intégration](INTEGRATION.fr.md). La [compétence](../skills/aiui-mono3d/SKILL.fr.md) propose quatre personnages légers avec la même animation de course sur place. Exécutez `node skills/aiui-mono3d/scripts/create.mjs ./mono3d-demo --style monkey --lang fr` pour créer `preview.html` et `app` en français. Ajoutez `--fps 60` pour porter la cadence cible de 40 à 60 images/s. Lors de l’intégration, l’hôte appelle `runner.draw(elapsedSeconds)` dans sa boucle. [Comparaison des styles](../reports/rg-style-guide.fr.md) · [Décompte par seconde](../reports/rg-styles/results.json)

```sh
npm run preview:gym -- ../Misa-Gym.html
npm run demo:gym -- ../Misa-Gym-fr fr
npm run preview:taichi -- ../Misa-TaiChi.html fr
npm run demo:taichi -- ../Misa-TaiChi-fr fr
npm run preview:misa-360 -- ../Misa-360.html
npm run demo:misa-360 -- ../misa-360-fr fr
```

Dans l’[application Ink complète de tai-chi](../examples/characters/misa-taichi/README.md), si l’hôte ferme la page après une pause manuelle, la lecture peut reprendre une fois à l’instant mémorisé. Il faut conserver la même version, la même langue et les mêmes données de mouvement. La vue revient de face. L’action Retour efface la progression. Cette fonction nécessite un espace de stockage privé pour l’application.

### Archives

- [Misa 360 v0.15.1](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/tag/v0.15.1) · [Vidéo](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.15.2/Misa-TaiChi.mp4) et [GLB animé](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.15.2/Misa-TaiChi.glb) de Songfeng v0.15.2 · [Conditions d’utilisation des ressources (en anglais et en chinois)](../examples/characters/misa-taichi/ASSETS.md)
- Le [cache local](../reports/dynamic.fr.md#essai-rg) s’appuie sur [createDynamicPlayer](../lib/dynamic.js) et [PoseCache](../lib/pose-cache.js) pour réutiliser les images à vue fixe jusqu’au changement de mouvement. Lancez `npm run demo:dynamic -- ../misa-cache` pour générer une [page Web et quatre projets localisés](../examples/dynamic/README.md#français). Choisissez « Français » dans la page générée. La [première publication](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/tag/dynamic-preview-1) précède la version française.
- La [comparaison des séquences](../reports/motion.fr.md) montre le préchauffage et la cadence en mode adaptatif et à 60 Hz fixes. Générez les projets avec `npm run demo:motion -- ../misa-preview`. Vérifiez les [conditions propres à Misa 4 062](../examples/characters/misa-4062/README.md#français).

[Téléchargez les GLB, consultez les sources et essayez les aperçus](../examples/characters/README.fr.md). Le modèle [Misa 4 062](../examples/characters/misa-4062/Misa.glb) utilise des couleurs par sommet et propose huit mouvements de face. Les deux autres modèles intègrent leurs textures.

| Modèle | Couleurs d’origine | Monochrome | Animation |
| --- | --- | --- | --- |
| Misa V4 · 3 660 triangles | [Retro](../examples/characters/misa-v4/Misa_Retro.glb) | [Vert](../examples/characters/misa-v4/Misa_Green.glb) | Course, marche rapide, salut |
| Singe V3 · 500 triangles | [Miel](../examples/characters/monkey-v3/Honey.glb) | [Menthe](../examples/characters/monkey-v3/Mint.glb) | Marche avec montées de genoux |

Comparez les silhouettes de [Songfeng](../examples/characters/misa-taichi/preview-fr.png), [Misa 360](../examples/characters/misa-360/Misa.png) et [Misa 4 062](../examples/characters/misa-4062/Misa.png) sur les aperçus archivés, puis examinez les versions légères de [Misa](../reports/rg-styles/misa.png), du [singe](../reports/rg-styles/monkey.png), du [cosmonaute](../reports/rg-styles/space.png) et de [Tianyi](../reports/rg-styles/tianyi.png).

## Compiler le noyau

Les [sources MoonBit](../moon/) utilisent le [mode Wasm à mémoire linéaire](https://docs.moonbitlang.com/en/latest/toolchain/moon/package.html). La compilation d’origine employait moon 0.1.20261207 et moonc v1.0.0-rc2. Depuis la racine dans PowerShell, exécutez ces commandes.

```powershell
moon -C moon build --target wasm --release
node tools/kernel.mjs
npm run demo
npm run setup:tests
npm test
```

Utilisez `assets/mono3d.wasm` avec la mémoire partagée. Le binaire intermédiaire écrit des métadonnées aux octets 10000 à 10023, ce qui peut déformer la queue du cheval. [L’outil de préparation](../tools/kernel.mjs) retire le segment vérifié et s’arrête si les données sont inconnues. Après un changement de compilateur, vérifiez que le noyau utilise uniquement la mémoire fournie par l’appelant.

## Remerciements et licence

Ces projets publics ont inspiré SmartRun et Mono3D. Chacun conserve sa propre licence.

| Projet et auteurs | Apport |
| --- | --- |
| [AIUI Canvas Boost](https://github.com/1977744311/aiui-canvas-boost) de [Steven](https://github.com/1977744311) | [Cadencement et captures hors écran](https://github.com/1977744311/aiui-canvas-boost/blob/main/canvas-boost.js) et [Comparaisons RG avec Mono3D](https://github.com/1977744311/aiui-canvas-boost/blob/main/reports/mono3d.md) |
| [AIUI Chuzhao3D](https://github.com/1977744311/aiui-chuzhao3d) de [Steven](https://github.com/1977744311) | [Réutilisation de petites images lors des changements de projection](https://github.com/1977744311/aiui-chuzhao3d/blob/main/src/paint.js) dans un cache limité |
| Équipe [Filament](https://github.com/google/filament) de Google | [Élimination des groupes invisibles avant le rendu](https://github.com/google/filament/blob/main/filament/src/Culler.cpp) |
| [ozz-animation](https://github.com/guillaumeblanc/ozz-animation) de [Guillaume Blanc](https://github.com/guillaumeblanc) et contributeurs | [Réutilisation des échantillons d’animation](https://github.com/guillaumeblanc/ozz-animation/blob/master/src/animation/runtime/sampling_job.cc) |
| [TGX](https://github.com/vindar/tgx) de [Arvind Singh](https://github.com/vindar) et contributeurs | [Test de visibilité avant l’ombrage](https://github.com/vindar/tgx/blob/main/src/Renderer3D.inl) |
| [bgfx](https://github.com/bkaradzic/bgfx) et [bx](https://github.com/bkaradzic/bx) de [Branimir Karadžić](https://github.com/bkaradzic) et contributeurs | [Ordre de rendu](https://github.com/bkaradzic/bgfx/blob/master/src/bgfx.cpp) et [Tri par base](https://github.com/bkaradzic/bx/blob/master/include/bx/inline/sort.inl) |
| [meshoptimizer](https://github.com/zeux/meshoptimizer) de [Arseny Kapoulkine](https://github.com/zeux) et contributeurs | [Indexation par position](https://github.com/zeux/meshoptimizer#shadow-indexing) et contrôle des normales après fusion de sommets |

La démo de présentation facultative inclut [Canvas Boost 0.4.0](../vendor/canvas-boost/canvas-boost.js) de Steven et sa [licence MIT](../vendor/canvas-boost/LICENSE). Misa Live Mesh l’utilise aussi pour le double tampon. Le lecteur à cache local et la trajectoire programmée fonctionnent sans ce module. Chuzhao3D a servi de référence et reste dans son dépôt d’origine.

Le code original est sous [licence MIT](../LICENSE). Seul le maillage de base [Black Stallion Horse](https://mint.gg/free-3d-models/black-stallion-horse) de Mint relève de [CC0](https://creativecommons.org/publicdomain/zero/1.0/). Les icônes de marque de la démo d’origine sont exclues de la licence du code. Les cours d’équitation, les parcours de l’application, les paramètres des comptes et les paquets AIX sont distincts.

Consultez [ASSETS.md (en anglais et en chinois)](../examples/characters/misa-taichi/ASSETS.md) pour la [marque](../assets/brand/), le maillage de Songfeng, la chorégraphie et les ressources dérivées. Vérifiez les mentions propres à chaque autre ressource.
