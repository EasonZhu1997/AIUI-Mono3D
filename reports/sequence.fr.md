<!-- mono3d-report {"date":"未记录","version":"Ink 0.22.0-rc.20261217151341，引擎版本未记录","revision":"未记录","device":"Rokid RG","host":"Ink 0.22.0-rc.20261217151341","clock":"提交返回时间","conditions":"静置，固定镜头，40 Hz 上限，未录屏","summary":"全身马匹实时 3.91、回放 38.50 次提交/秒","reproduced":"未复测","files":[]} -->

# Lecture de séquences à caméra fixe

[简体中文](sequence.md) · **Français** · [Conversion GLB, rendu hybride et images clés adaptatives](hybrid.fr.md)

Les mesures ci-dessous gardent les intervalles fixes de l’essai initial. Sur une même paire de RG, les 40 mêmes poses du cheval entier de 53 080 triangles donnent **3,91 soumissions/s** en direct et **38,50** en lecture précalculée. La lecture utilise du stockage pour réduire le calcul par image. Le coût du rendu direct dépend toujours du nombre de faces et de la surface couverte.

Cette méthode convient aux courtes boucles à caméra fixe. Si la vue, le modèle, la lumière ou les occultations changent, chargez une autre séquence ou repassez en direct. Chaque angle occupe de la mémoire.

## Intégration

Sur la machine de préparation, passez une fonction de dessin RGBA à [bakeSequence](../lib/sequence.js). Cet exemple utilise le cube du dépôt sans navigateur.

```js
import {readFileSync, writeFileSync} from 'node:fs'
import {makeCube} from './examples/cube.js'
import {bakeSequence} from './lib/sequence.js'

const draw = await makeCube(readFileSync('assets/mono3d.wasm'))
const clip = bakeSequence({
  count: 40, fps: 40, keyInterval: 20, maxBytes: 2_000_000,
  draw(index, seconds) { return draw(seconds) }
})
writeFileSync('turn.m3s', clip)
```

Le lecteur accepte le `Uint8Array` produit localement. Appelez `paint` dans la boucle existante. L’hôte soumet le canevas une fois toutes les couches dessinées.

```js
import {SequencePlayer} from './lib/sequence.js'

function bind(ctx, bytes) {
  const player = new SequencePlayer(bytes)
  const image = ctx.createImageData(player.width, player.height)
  const dst = new Uint8Array(image.data.buffer, image.data.byteOffset, image.data.byteLength)
  return function paint(elapsedMs) {
    const frame = Math.floor(elapsedMs * player.fps / 1000) % player.count
    dst.set(player.seek(frame))
    ctx.putImageData(image, 0, 0)
  }
}
```

- Le format par défaut est 480 × 352. Un rectangle plus petit convient aussi. Le rappel synchrone renvoie une vue RGBA8 alignée sur quatre octets et peut réutiliser sa mémoire. La cadence source par défaut est de 40 images/s, réglable de 1 à 240 par valeur entière, indépendamment des soumissions.
- Chaque pixel modifié code en 16 bits une distance et un indice. Les longues distances ajoutent une instruction de saut. La palette stocke les RGBA complets. Dépasser 256 couleurs ou le budget de sortie, 16 Mio par défaut pour les seules données produites, provoque une erreur. Pour une image bruitée ou de grands changements, essayez le rendu direct.
- Par défaut, une image clé par seconde. Après retour en arrière ou saut, reprenez à la clé précédente. Réduire l’intervalle accélère la recherche mais augmente le volume. Le retour de la dernière à la première utilise un delta dédié qui peut coûter cher si les poses diffèrent beaucoup.
- Gardez la source et les pixels renvoyés en lecture seule. Le lecteur conserve une image RGBA de 660 Kio en plein écran. Un second argument du constructeur permet de fournir une sortie dédiée alignée sur quatre octets sans chevauchement avec la source. Les données sont en ordre petit-boutiste.

## Reproduction

Utilisez Node.js 22 ou 24 à la racine. La deuxième commande exige un nouveau dossier. L’installation sur les lunettes est facultative.

```sh
npm run bench:sequence
node tools/sequence-bench.mjs --app ../sequence-example fr
aix check ../sequence-example
aix pack ../sequence-example -o ../sequence-example.aix
```

[Le script](../tools/sequence-bench.mjs) extrait le cheval de la démo et charge le noyau actuel `assets/mono3d.wasm`. Il compare les pixels RGBA sur trois vues, y compris les raccords. Chacune contient 40 images à 1× de 0 à 975 ms par pas de 25 ms. Le corps, l’épaule et la tête occupent respectivement 256 944, 560 488 et 825 586 octets. La mesure sur ordinateur inclut une copie RGBA mais exclut le canevas et l’écran. Après deux tours de préparation par mode, mesurez huit tours en alternant l’ordre.

La [page Ink](../examples/sequence.ink.in) utilise la vue du corps entier. La section Wasm personnalisée `M3S` est lue comme donnée. Consultez les journaux `M3SEQ`. Après quatre images de préparation par segment, chaque pose est soumise dans l’ordre, un tour en direct et six en lecture. La méthode la plus lente met donc plus longtemps à finir. Ce banc mesure le traitement de chaque image. En application, choisissez la pose selon le temps écoulé.

## Mesures sur RG

Une paire de RG immobile en USB, Ink 0.22.0-rc.20261217151341, 480 × 352, plafond de 40 Hz. Les deux méthodes copient vers ImageData et appellent putImageData puis flush. Les quatre segments se suivent sans enregistrement. La durée va du début du rappel au retour de la soumission. Les intervalles séparent deux fins de soumission.

| Ordre | Mode | Images | Durée (ms) | Soumissions/s | Moyenne (ms) | P95 (ms) | Max (ms) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | Direct | 40 | 9897,90 | 3,94 | 234,94 | 273,50 | 274,43 |
| 2 | Lecture | 240 | 6165,80 | 38,76 | 6,37 | 36,49 | 69,50 |
| 3 | Lecture | 240 | 6249,81 | 38,24 | 6,24 | 37,34 | 68,67 |
| 4 | Direct | 40 | 10052,29 | 3,88 | 235,43 | 275,05 | 275,49 |

Divisez le nombre d’images moins un par le délai entre première et dernière soumission. Pour regrouper les segments, additionnez séparément les numérateurs et les dénominateurs. La durée moyenne passe de 235,19 à 6,31 ms. Le plus long intervalle en lecture atteint 69,50 ms. Les 40 FPS ne sont donc pas constants.

Un enregistrement ADB distinct de 24 s à 480 × 640 et 8 Mbit/s couvre les fenêtres de 1 à 9 et de 11 à 19 s, fin exclue. Comparez le canal vert du cheval entre images voisines, x de 76 à 406 inclus, y de 209 à 508 inclus. Comptez uniquement les différences strictement supérieures à 12. Le tableau donne la fréquence de franchissement de chaque seuil, rapportée à la durée entre première et dernière image.

| Mode | Images vidéo | Durée (s) | ≥ 8 pixels | ≥ 20 pixels | ≥ 40 pixels | ≥ 80 pixels |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Direct | 100 | 7,949 | 3,90 | 3,65 | 2,01 | 0,50 |
| Lecture | 290 | 7,967 | 35,90 | 33,26 | 19,96 | 5,52 |

Le mouvement respiratoire est faible. Le bruit de compression et le seuil influencent le résultat. La vidéo renseigne sur les changements visibles sans mesurer le rafraîchissement optique. Cet essai ne couvre ni capture augmentée, ni chauffe prolongée, ni autonomie, ni caméra libre.
