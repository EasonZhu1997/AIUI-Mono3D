<!-- mono3d-report {"date":"未记录","version":"基线 7533421 / Canvas Boost 0.4.0","revision":"7533421","device":"Rokid RG","host":"Android 12","clock":"SurfaceFlinger 去重呈现","conditions":"静置，合成转头，未录屏","summary":"跟练优先更新视角，真人转头待验证","reproduced":"未复测","files":[]} -->

# Mesures RG et protocole sur les lunettes

[简体中文](rg-comparison.md) · [English](rg-comparison.en.md) · [日本語](rg-comparison.ja.md) · **Français** · [JSON](rg-comparison.json) · [3D sans réutilisation d’images](rg-realtime.fr.md) · [PR n° 10](https://github.com/EasonZhu1997/AIUI-Mono3D/pull/10)

**Pour le suivi, prenez la dernière orientation disponible. Pour une présentation, choisissez le mode scène par scène.** Les essais utilisent une paire de RG immobile sous Android 12, écran vert monochrome de 480 × 352 à 60 Hz, sans enregistrement. Les rotations sont programmées. La dérive, les tremblements et la latence optique au porté restent à mesurer.

## Intégration sur les lunettes

| Scène | Direct FPS | Double tampon (FPS) | Min sur 1 s, direct → tampon | Par défaut |
| --- | ---: | ---: | ---: | --- |
| Quatre anneaux Canvas, 48 segments chacun, reflets actifs | 19,92 | 53,86 | 16 → 52 | Double tampon |
| Cheval entier, rendu Wasm en temps réel à 1× | 4,03 | 4,21 | 4 → 4 | Direct |

Des versions de diagnostic ont alterné direct, tampon, tampon, direct. Chaque bloc de 12 s repart du même instant. La mesure porte sur les secondes 3 à 11. Pour les anneaux, les intervalles de plus de 25 ms passent de 294 à 98. À environ 4 FPS, le cheval sert à éprouver les limites du moteur. Il est trop lent pour accompagner un exercice. Aucun repli.

| Trajectoire Misa, 60 s après préparation | Présentations | FPS | Min sur 1 s | Intervalle P95 / P99 | > 25 ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Course | 3 546 | 59,10 | 56 | 16,67 / 33,33 ms | 51 |
| Pas écartés | 3 532 | 58,87 | 54 | 16,67 / 33,33 ms | 59 |

[L’outil ADB](../tools/rg.mjs) a mesuré deux démos avec marqueur initial et mouvement présélectionné. Les deux ont atteint environ 50 ms entre images et n’ont pas tenu 60 FPS sans interruption.

## Justification des réglages

[Mono3D 7533421](https://github.com/EasonZhu1997/AIUI-Mono3D/commit/753342166ea6c6984e6befb873d1bd31e2709adf) · [Canvas Boost 0.4.0](https://github.com/1977744311/aiui-canvas-boost/tree/76f830555c98700fcc058bbcfd20c6c12b2ec24b) · [Chuzhao3D 0.6.0](https://github.com/1977744311/aiui-chuzhao3d/tree/b5a9b8b8c773299a75066afad72489e39daaac61)

Ces essais antérieurs couvrent 28 fenêtres, 304 secondes et 14 625 présentations. Misa compte 4 062 triangles et 26 articulations. Pendant les rotations, le test de pas écartés projette par tuiles une zone de 200 × 256 avec le cache de poses plein.

| Pas écartés Mono3D | FPS | Min sur 1 s | > 25 ms |
| --- | ---: | ---: | ---: |
| Lecture par tuile | 45,77 | 39 | 312 |
| Capture partagée seule | 58,04 | 56 | 45 |
| Pose suivante seule | 38,93 | 30 | 331 |
| Capture et anticipation | 58,37 | 56 | 36 |

Les deux changements augmentent la cadence de 27,5 % et réduisent les longs intervalles de 88,5 %. La capture partagée apporte l’essentiel du gain. Si la capture manque ou échoue, la version intégrée libère le tampon de réserve et arrête l’anticipation. Seul le diagnostic antérieur forçait l’anticipation isolée.

| Cache local par mode d’affichage | Jog FPS | Soumission P50 / P95, ms | Pas écartés FPS | Soumission P50 / P95, ms |
| --- | ---: | ---: | ---: | ---: |
| Mono3D | 59,08 | 1,44 / 1,84 | 58,71 | 1,48 / 2,36 |
| Boost direct | 59,00 | 1,49 / 1,95 | 48,78 | 5,19 / 6,16 |
| Boost, double tampon plein écran | 59,42 | 20,54 / 22,60 | 58,96 | 26,83 / 31,53 |

Le chronomètre démarre avant la lecture de l’orientation et s’arrête au retour de `flush()`. Les deux adaptateurs Boost recréent la capture de la cible. Ce coût est inclus. Face à Mono3D, le double tampon plein écran gagne 0,33 et 0,25 FPS, mais la médiane du temps de soumission augmente de 19,10 et 25,35 ms. Les écarts sont calculés avant arrondi. Les petits gains peuvent relever du bruit de mesure.

| Avion de Steven | Direct | Double tampon |
| --- | ---: | ---: |
| Cache de matériaux désactivé | 12,53 FPS | 34,20 FPS |
| Cache de matériaux activé | 15,16 FPS | 34,58 FPS |

Chuzhao3D affiche les mêmes 57 pièces en Wasm, avec profondeur, reflets et orbite de quatre secondes. Canvas Boost règle la cadence des deux modes. Le double tampon utilise `pattern`. Aucun des huit blocs n’a basculé en mode de secours. Un contrôle séparé dénombre 2 355 dessins d’atlas en direct et 5 001 avec tampon, contre zéro sans cache. Ce contrôle est exclu des mesures. Ces résultats concernent uniquement l’avion.

## Intégration

La [couche spatiale de Misa](../examples/dynamic/SPATIAL.md#français) lit l’orientation à chaque rafraîchissement sans mettre l’écran en file d’attente. Réservez un canevas distinct à cette [présentation programmée](../lib/showcase.js).

```js
import { createShowcase } from './lib/showcase.js'

const display = createShowcase(ctx, (target, seconds) => {
  paintModel(target, seconds)
}, { buffered: true })

display.show()
```

Fournissez une fonction synchrone `paintModel` qui dessine une image complète sur la cible. Le module gère seul l’effacement, la cadence et la soumission. Après un changement de vue, `invalidate()` déclenche le dessin direct au prochain rappel. Utilisez `setBuffered(false)` pour comparer et `stats()` pour connaître le mode actif. Deux tampons RGBA occupent environ 1,29 Mio en plus de l’hôte. Appelez `hide()` à la disparition, `pressure()` sur alerte mémoire et `dispose()` à la fermeture. Une alerte impose le mode direct jusqu’à destruction de cette instance. Merci à Steven pour [Canvas Boost et sa licence MIT](../vendor/canvas-boost/). Chuzhao3D reste dans son dépôt d’origine.

<a id="protocol"></a>
## Protocole sur appareil

À la racine du dépôt, utilisez Node.js 22 ou 24, la CLI AIX et ADB avec une seule paire de développement disponible. Choisissez des dossiers neufs. Ces commandes préparent le paquet de relecture en français. Pour les autres projets, remplacez `misa-replay` par `misa-spatial` ou `mono-showcase`. Vous pouvez remplacer `fr` par `zh`, `en` ou `ja`.

```sh
npm run demo:spatial -- ../misa-spatial
npm run demo:trajectory -- ../misa-replay
npm run demo:showcase -- ../mono-showcase
aix check ../misa-replay/fr
aix pack ../misa-replay/fr -o ../misa-replay-fr.aix
```

**Pour une construction locale, arrêtez-vous après la création du paquet.** Avec la CLI AIX 1.0.0, `install` a renvoyé `Phone upload: dispatched`. L’indexation distante reste à vérifier. La désinstallation peut également demander une suppression à distance. Obtenez une autorisation spécifique pour chaque opération. Avant le lancement, définissez `ANDROID_SERIAL` avec le numéro de série de la paire de test autorisée et libre. Vérifiez que l’identifiant, la version et le SHA-256 du paquet de test déjà installé correspondent à l’archive locale. `launch-page` ouvre la page installée sans modifier son code.

```sh
: "${ANDROID_SERIAL:?ANDROID_SERIAL}"
export ANDROID_SERIAL
aix launch-page ../misa-replay-fr.aix pages/index/index -s "$ANDROID_SERIAL"
```

Vérifiez la couche au premier plan. Lancez la mesure quand « Relecture » apparaît et changez de fichier à chaque essai.

```sh
adb -s "${ANDROID_SERIAL:?ANDROID_SERIAL}" shell dumpsys SurfaceFlinger --list
node tools/rg.mjs 60 "#0" > jog-1.json
```

1. **À froid et à l’arrêt.** Visez un repère fixe. Mesurez séparément les délais avant la première image, le verrouillage et la fluidité. Comptez les pertes de suivi sur 30 s. En pause, filmez à travers l’optique avec une caméra fixe. Comparez la position moyenne du personnage par rapport au repère sur la première et la dernière seconde. La pause peut suspendre les soumissions.
2. **Trajectoire.** Après 12 s de préparation, chaque cycle de 6 s contient deux rotations. Le lacet atteint 7° puis 10,4°, le tangage 1,1° puis 2,4° et le roulis 3,5° puis 6°. Chaque rotation dure 2,5 s et le retour au centre 0,5 s. Mesurez trois fois la course et les pas écartés, 60 s par mouvement. Attendez au moins 12 s après chaque changement.
3. **Présentation.** Balayez pour passer des anneaux au cheval entier, à l’épaule puis à la tête. Touchez pour changer de mode et vérifiez le libellé en haut à droite. Sur une même scène, mesurez direct, tampon, tampon, direct pendant 30 s chacun, après 3 s d’attente. Notez les replis séparément. Distinguez ces essais de la comparaison courte.
4. **Au porté.** En mode spatial, calibrez de face puis mettez en pause. Gardez le point de vue fixe. Restez immobile 10 s, tournez lentement la tête de gauche à droite 10 s, puis hochez-la doucement et recentrez-vous en 10 s. Vérifiez décalage au retour, tremblements, traînées et pertes de suivi. Recommencez en lecture. La latence optique exige une caméra rapide externe synchronisée.
5. **Régression.** Testez pause, changements rapides, masquage et reprise. Recherchez anciennes images, boucles multiples et plantages. `npm test` couvre l’échec de capture et le repli mémoire. Pour chacun des trois essais, visez au départ 58 FPS de moyenne, au moins 50 images dans la seconde la plus lente et moins de 5 % d’intervalles au-delà de 25 ms. Signalez séparément les dérives et tremblements récurrents. Relevez micrologiciel, version, température et enregistrement. Séparez capture ordinaire, incrustation caméra et absence de capture.

### Calcul des résultats

Dédoublonnez la deuxième colonne de SurfaceFlinger. Divisez le nombre d’intervalles par le délai entre première et dernière présentation. Le lecteur en consultation seule contrôle le premier plan, la période de rafraîchissement et le chevauchement des relevés. Rapportez les intervalles de plus de 25 ms à leur nombre total. Deux présentations peuvent avoir un contenu identique. Les essais initiaux utilisent un passage dans chaque sens, secondes 2 à 14 sur 15 pour Misa et 3 à 11 sur 12 pour l’avion. Moyennez les cadences et les centiles de soumission, additionnez les intervalles longs et conservez les pires minima et maxima. [Données par fenêtre et par seconde](rg-comparison.json).
