<!-- mono3d-report {"date":"2026-12-20","version":"Misa Live 0.3.1","revision":"未记录","device":"Rokid RG","host":"Ink 0.22.0-rc.20261217151341","clock":"SurfaceFlinger 去重呈现","conditions":"480×352，未录屏","summary":"快跑 60 秒平均 59.48 FPS","reproduced":"未复测","files":[]} -->

# Misa Live · Cache d’images sur les lunettes

[简体中文](dynamic.md) · [English](dynamic.en.md) · [日本語](dynamic.ja.md) · **Français** · [Version historique](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/tag/dynamic-preview-1) · [Mesures RG](dynamic-rg.json)

## Observer le remplissage

1. Générez la version française avec les commandes ci-dessous. Ouvrez `Mono3D-Misa-Live.html` hors ligne et choisissez « Français ». Pour « Course sur place », attendez 150 / 150. La lecture continue alors que le compteur de rendus 3D reste à 150.
2. Sélectionnez **Vider le cache et passer au rendu direct**. La mémoire du cache retombe à zéro et les rendus reprennent. Le bouton simule une alerte mémoire. Réactiver le cache crée un lecteur neuf.
3. Utilisez les flèches pour changer de mouvement et Espace pour suspendre ou reprendre. Sur les lunettes, balayez puis touchez. Le navigateur mesure ses propres dessins par seconde. Les données ci-dessous viennent des lunettes.

## Téléchargement et mémoire

Le code, [Misa et les huit mouvements](../examples/characters/misa-4062/README.md#français) sont sous [licence MIT](../LICENSE). Le maillage comprend 4 062 triangles et 26 articulations. Le dos est partiel. Le paquet chinois est passé de 11 586 246 octets en [prérendu](motion.fr.md) à 643 557, soit **94,4 % de moins**. L’interface et la régulation diffèrent aussi. La comparaison porte uniquement sur la taille.

- Avant empaquetage, le projet comprend le moteur, 123 800 octets de géométrie et 847 800 octets de poses et d’expressions. Une section personnalisée Wasm avec en-tête de 16 octets contient `poses.bin` sans fonction ni image calculée.
- Les lunettes calculent projection, lumière et profondeur. Le cache omet les zones transparentes aux extrémités des lignes et stocke des indices de palette sur 8 bits. Chaque pose est indépendante. Les 1 350 sorties indexées et RGBA correspondent pixel par pixel à la référence.
- Le lecteur commence à 40 FPS et choisit la pose selon le temps écoulé. Quand elle est en cache, il peut calculer une pose manquante. Après remplissage, qui demande souvent plusieurs boucles, la cible monte par paliers vers 60 FPS si la charge le permet. Changer de mouvement, masquer ou fermer la page libère le cache.
- Les images occupent 2,95 à 6,08 Mo par mouvement. Les 8 Mio prévus par défaut excluent les 2,625 Mio du Wasm, les métadonnées JS, le canevas et l’hôte. Le lecteur vérifie la taille maximale avant de commencer. Si elle dépasse le budget, il conserve le rendu direct.
- Après un échec d’allocation ou `pressure()`, le lecteur abandonne les références et désactive le cache pour cette instance. L’hôte gère la récupération. Un prototype RG a poursuivi la lecture après injection des deux cas. La version testée n’exposait pas `wx.onMemoryWarning`. L’envoi de RUNNING_LOW à Android n’a produit aucun rappel observable. Nous n’avons pas épuisé la mémoire système. Une alerte avant arrêt du processus reste incertaine.

## Essai RG

Une paire de RG le 20 décembre 2026, Ink 0.22.0-rc.20261217151341, 480 × 352 sans enregistrement. Après dédoublonnage des présentations SurfaceFlinger au premier plan, divisez le nombre d’intervalles par le temps entre la première et la dernière. La course en chinois a donné 3 569 présentations en 60 s à partir de la septième seconde, soit **59,48 FPS** en moyenne. Minimum de 56 images sur une seconde, P95 de 16,67 ms, maximum de 66,67 ms et 24 intervalles supérieurs à 25 ms.

| AIX | Mouvements | FPS au départ | FPS à la fin |
| --- | --- | ---: | ---: |
| Chinois | Les huit, puis retour à la course | 38,06–39,70 | 58,80–60,00 |
| Anglais | Course et pas écartés | 38,35–38,96 | 58,80–59,60 |
| Japonais | Course et pas écartés | 38,06–39,40 | 59,20–59,40 |

Les fenêtres initiales vont de 0,25 à 2,5 s après le début de l’observation, jusqu’à 5 s pour le retour au calme. Les fenêtres finales vont de 5,2 à 0,2 s avant la fin du segment. Ces essais courts ne permettent pas de conclure à un effet de la langue. La version française a été ajoutée après les mesures. Sur un prototype antérieur, certaines fenêtres initiales tombaient vers 20 FPS pour une cause indéterminée. Vue fixe uniquement. Capture augmentée, autonomie prolongée et limites thermiques restent à tester.

## Intégrer son propre moteur

Utilisez Node.js 22 ou 24 à la racine du dépôt avec un dossier de sortie neuf.

```sh
npm run test:dynamic
npm run demo:dynamic -- ../misa-live
aix check ../misa-live/fr
aix pack ../misa-live/fr -o ../misa-fr.aix
```

Pour le seul projet français, exécutez `node tools/dynamic.mjs ../misa-fr fr`. Le noyau est fourni. [Reconstruction facultative](../examples/dynamic/README.md#français).

Fournissez le contexte `ctx` et une fonction synchrone `renderRGBA(clipIndex, poseIndex)` renvoyant un `Uint8Array` RGBA de 104 × 260. Cet exemple prévoit 16 Mio pour les images brutes. [L’adaptateur Misa](../examples/dynamic/player.js) utilise des lignes compactes et le budget par défaut.

```js
import { createDynamicPlayer } from './lib/dynamic.js'

const player = createDynamicPlayer({
  clips: [{ count: 150, fps: 60, maxBytes: 104 * 260 * 4 }],
  limit: 16 * 1024 * 1024,
  clock: () => performance.now(),
  request: fn => requestAnimationFrame(fn),
  cancel: id => cancelAnimationFrame(id),
  open(clip, index) {
    const image = ctx.createImageData(104, 260)
    return {
      render(i) { return renderRGBA(index, i) },
      present(bytes) {
        image.data.set(bytes)
        ctx.putImageData(image, 189, 31)
        if (ctx.flush) ctx.flush()
      }
    }
  }
})
player.show()
```

[createDynamicPlayer](../lib/dynamic.js) possède une seule boucle. Pour chaque séquence, indiquez le nombre de poses `count`, le maximum par image `maxBytes` et la cadence source `fps` (60 par défaut). Le moteur peut réutiliser sa mémoire de travail. Traitez la vue reçue par `present(bytes, i, fresh)` comme une référence temporaire en lecture seule. `change(i, prev)` repère les mouvements calmes pour amorcer la montée en cadence. Libérez l’adaptateur avec `close()`.

Commandez la lecture par `select(index)`, `move(±1)` et `toggle()`. Reliez `show()`, `hide()` et `dispose()` au cycle de vie de la page, `pressure()` aux alertes et `stats()` aux compteurs. Appelez `invalidate()` après tout changement de caméra fixe ou d’éclairage. Utilisez le [cache spatial](../examples/dynamic/SPATIAL.md#français) pour une rotation autour d’un œil fixe. Recalculez les translations et les occultations. Si l’hôte possède déjà une boucle, utilisez [PoseCache](../lib/pose-cache.js) avec `start(count,maxBytes)`, `get(i)`, `put(i,bytes)` et `reset()`.
