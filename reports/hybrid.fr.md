<!-- mono3d-report {"date":"未记录","version":"未记录","revision":"未记录","device":"构建机型号未记录 / RG","host":"未记录","clock":"40 Hz 源帧","conditions":"固定与动态关键帧，录屏未记录","summary":"1,360 帧像素一致，存储与跳转成本需权衡","reproduced":"未复测","files":[]} -->

# Convertir un GLB pour un écran vert monochrome

[简体中文](hybrid.md) · [English](hybrid.en.md) · [日本語](hybrid.ja.md) · **Français**

## Créer une séquence

Utilisez Node.js 22 ou 24 à la racine du dépôt et choisissez un nouveau dossier. Seul [le convertisseur hors ligne](../tools/glb/bake.mjs) nécessite des dépendances.

```sh
npm ci --ignore-scripts --prefix tools/glb
npm run bake:glb -- examples/characters/monkey-v3/Honey.glb --list
npm run bake:glb -- examples/characters/monkey-v3/Honey.glb ../knee --clip KneeLift --scale 2
npm run test:glb
```

Sélectionnez la séquence par nom ou par indice à partir de zéro. La première est retenue par défaut. Un maillage statique fait un tour en deux secondes. La caméra cadre tout le mouvement et le dernier échantillon exclut le point de fermeture. Le réglage initial est de 480 × 352, `--fps 40`, `--levels 11` plus la transparence et `--scale 1`. Essayez le mode 2×, `--yaw=30`, `--max-interval 80` ou `--max-bytes 16777216`.

Utilisez `motion.m3s` avec le lecteur. Pour Ink, embarquez seulement `motion.wasm` et lisez la section de données avec `new Uint8Array(await asset.arrayBuffer(), meta.wasmOffset)`. `motion.json` fournit décalage, cadence et images clés. `poster.png` montre la première pose.

Utilisez des GLB 2.0 autonomes et triangulés, jusqu’à 65 536 sommets par primitive. L’outil échantillonne les animations de nœuds, la déformation par squelette, les cibles de morphing, les couleurs des sommets et les couleurs de base PNG/JPEG intégrées avec découpe alpha. Il limite les coordonnées UV0, applique un seuil de transparence et recalcule l’éclairage en vert. Ressources externes, Draco, KTX2 et PBR complet ne sont pas pris en charge. Fournissez un moteur temps réel cohérent pour l’observation libre. Les lunettes n’ont pas besoin de Three.js.

## Changer de vue

Touchez pour entrer ou sortir du mode observation. Balayez pendant la lecture pour choisir le corps ou l’épaule. Tournez la tête pour observer ou balayez en l’absence de capteur. [Page Ink](../examples/hybrid.ink.in).

```sh
node tools/sequence-bench.mjs --hybrid ../hybrid fr
aix check ../hybrid
aix pack ../hybrid -o ../hybrid.aix
```

```js
import {SequencePlayer} from '../lib/sequence.js'
import {HybridPlayer} from '../lib/hybrid.js'

const actor = new HybridPlayer(new SequencePlayer(bytes), renderLive)
await actor.preload('next', cancelled => readNext(cancelled), renderNextLive)

// Dans la boucle de l’application
drawRGBA(actor.frame(elapsedMs, observing ? camera : null))
actor.idle(pacer.idleMs(performance.now()))
if (advance && actor.activate('next')) resetActionClock()

// Au masquage ou à la fermeture
actor.cancel()
```

Toute matrice de caméra, même l’identité, active la 3D au temps courant en secondes. Passez `null` pour retrouver l’image correspondante de la séquence. Réservez au rendu direct son propre stockage RGBA. L’hôte gère capteurs, temps et soumission du canevas.

[HybridPlayer](../lib/hybrid.js) prépare une seule séquence et dédoublonne les lectures par identifiant. Le remplacement ou l’annulation invalide les résultats tardifs. Traitez les échecs de chargement et de décodage en temps libre. Le plafond initial est de 4 Mio d’entrée plus une image de sortie. Chaque appel à `idle` vérifie le délai entre au plus 32 lots de 512 opérations. L’analyse et l’allocation peuvent dépasser ce délai. `activate` renvoie `false` tant que la préparation est incomplète.

## Images clés adaptatives

`bakeSequence({count, draw, keyInterval:'auto', maxKeyInterval:80})` minimise le nombre de mots codés en bornant la distance de recherche. Chaque pose est dessinée une fois. Il faut garder temporairement les données compressées. La CLI utilise des intervalles adaptatifs limités à deux secondes. La bibliothèque garde un intervalle fixe d’une seconde par défaut. Les plans réguliers utilisent M3S1. M3S2 marque les images clés irrégulières par le bit de poids fort des décalages. Utilisez des intervalles numériques avec les anciens lecteurs.

Sur 1 360 images équestres à 40 Hz, la colonne fixe correspond à un intervalle de 40 images et la colonne automatique à une portée maximale de 80. Tailles des séquences seules, en octets.

| Mouvement | Images | Fixe | Automatique | Réduction |
| --- | ---: | ---: | ---: | ---: |
| Échauffement | 504 | 809 130 | 705 498 | 12,81 % |
| Pas, huit angles | 376 | 2 367 010 | 2 181 508 | 7,84 % |
| Nourrissage | 480 | 2 601 278 | 1 979 472 | 23,90 % |
| Total | 1 360 | 5 777 418 | 4 866 478 | 15,77 % |

Les pixels correspondent pour toutes les images, 14 passages en boucle et 280 accès aléatoires. Un accès plus éloigné peut prendre davantage de temps.
