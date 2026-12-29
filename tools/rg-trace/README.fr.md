# Recalculer les mesures de lecture RG hors ligne

[简体中文](README.md) · [English](README.en.md) · [日本語](README.ja.md) · Français

## Comparer les soumissions terminées, les changements de pose et les présentations de la couche

À la racine du dépôt, exécutez [cet exemple synthétique](data/same-window.json) avec Node 22 ou 24. Retirez `--table` pour obtenir le JSON. Avec un pas de 10 ms, le minimum est d’un changement de pose. Le calcul exact trouve une seconde sans changement, avec deux soumissions terminées et sept présentations de la couche. Sans lien direct entre chaque image et sa pose, le nombre de changements affichés reste inconnu. Consultez le [format d’entrée et les cas de rejet](SAME-WINDOW.md#english).

```sh
node tools/rg-trace/same-window.mjs --table tools/rg-trace/data/same-window.json
node --test --test-concurrency=1 tools/rg-trace/same-window.test.mjs
```

## Rapport interactif hors ligne des mesures RG courtes

Définissez `RG_SHORT_ZIP` avec le chemin local du ZIP des mesures courtes du 2026-12-27. À la racine du dépôt, utilisez Node 22 ou 24 et `unzip` d’Info-ZIP. Le contrôle du navigateur exige aussi Chrome en local. La commande refuse tout écrasement. Ouvrez `rg.html` seul. L’outil recalcule les 28 phases applicatives et les 4 fenêtres système, puis les compare aux résumés d’origine. Seuls les temps relatifs, libellés fixes et agrégats sont exportés. Les quantiles utilisent l’indice floor((N−1)×p) à partir de zéro. Les horloges indépendantes de la couche et du processus ne permettent de déduire ni sortie optique, ni latence totale, ni résultat au porté. Conservez le ZIP brut en local.

Le taux principal `layerHz` divise le nombre de présentations par la durée de la fenêtre de 30 ou 60 secondes. Celle-ci commence à la première nouvelle présentation et exclut sa borne droite. Le taux `intervalHz` divise le nombre d’intervalles par le temps en secondes entre la première et la dernière présentation retenues. Le champ historique `layerFps` conserve ce dernier taux à trois décimales pour vérifier les archives.

```sh
out=$(mktemp -d)
node tools/rg-trace/short-report.mjs "$RG_SHORT_ZIP" "$out/rg.html" > "$out/rg.json"
node tools/rg-trace/check-short-report.mjs "$out/rg.html"
```

## Comparaisons supplémentaires et réglages

```sh
node tools/rg-trace/analyze.mjs --work tools/rg-trace/data/continuous-91.json.gz
node tools/rg-trace/analyze.mjs tools/rg-trace/data/seek30-92.json.gz
npm run bench:reuse
```

`createEyePlayback(ctx, r2Exports, {hz:40, adaptive:true, reuse:true})` adapte la cadence entre 40, 30 et 15 Hz. Avec une cible initiale de 30 Hz, les paliers sont 30, 15 et 10 Hz. `phaseMs:7` vise l’intérieur de chaque intervalle quand la source et la cible sont à 30 ou 40 Hz. Une source à 30 ou 32 Hz ne fournit aucune pose supplémentaire à 40 Hz. `phaseMs:0` désactive ce décalage.

`reuse` conserve les couleurs et la profondeur du segment courant et des deux précédents si la pose complète et les paramètres de rendu coïncident. Le plafond initial est de 16 Mio. `pressure()` libère le cache et `warmMs:0` coupe le précalcul. Pour revenir au comportement précédent, omettez les deux options ou générez le profil `timed` au lieu de `adaptive`. `prepare(load,{preserveTime:true})` conserve le temps courant lors du passage à des pistes vérifiées dont les bornes coïncident.

Ces mesures historiques viennent d’une page autonome sur RG, à vitesse normale. L’origine est le premier rappel. La première image compte pour une et les images consécutives identiques sont dédupliquées avant le classement. `continuous` correspond à 87. `continuous-89/90/91` sont les ajouts. Les séries 89 et 91 utilisent des pistes à 40 Hz pour les sections auparavant à 30 ou 32 Hz.

| Série | Envois | Changements à la sélection | Retours dans les 1 260 s | Hors délai | Secondes sous 30 à la sélection | Secondes sous 30 au retour |
|---:|---:|---:|---:|---:|---:|---:|
| 87 | 46 299 | 40 985 | 40 985 | 0 | 87 | 146 |
| 89 | 39 362 | 39 309 | 39 308 | 1 | 290 | 337 |
| 90 | 36 895 | 35 518 | 35 517 | 1 | 453 | 484 |
| 91 | 42 415 | 42 355 | 42 354 | 1 | 152 | 157 |

`returned` utilise le retour de l’envoi du personnage. La série 91 atteint 33,61 changements par seconde, avec un dernier retour 4 138 µs après la fin. `carried` donne le numéro de l’envoi et la distance en segments. On compte 1 120 reprises du segment précédent et 146 du deuxième précédent. Avec `FramePacer.sample(now,cost,position,sourceHz)`, les paliers concordent sur les quatre séries. Sans position source, 105 paliers diffèrent sur la série 89. Les répétitions attendues des sources lentes sont exclues.

`seek30-91/92` contient quatre fenêtres aux mêmes positions avec une cible explicite de 30 Hz, soit 174 s par série. Le découpage conserve le retard initial `firstUs` et exclut les intervalles entre deux sauts. Les totaux sont 3 879 et 3 946 changements. Le dernier retour de 92 dépasse la fenêtre de 4 825 µs. Entre 720 et 735 s, on passe de 264 à 449 changements. Entre 1 149 et 1 204 s, les deux séries restent à 825 sur 1 650. Le précalcul diffère du parcours continu.

La comparaison du nouveau moteur utilise séparément Node 24 arm64 et R2, 384 envois par passe et six paires alternées. Pour deux segments répétés, 352 accès au cache ont réussi et la médiane du temps total est passée de 99,82 à 68,17 ms. Avec des lignes distinctes, la variation médiane par paire atteint +13,11 %. Les 3 840 comparaisons de couleur et de profondeur concordent. Ces mesures ne donnent ni la cadence optique ni la vitesse du nouveau moteur sur les lunettes.

Depuis la racine du dépôt, utilisez Node.js 22 ou 24. Aucun téléchargement, appareil ou fichier d’animation n’est requis. La commande `npm test` inclut ces tests.

```sh
npm run test:rg-trace
node tools/rg-trace/analyze.mjs --work tools/rg-trace/data/continuous.json.gz 690 735 1150 1260
node tools/rg-trace/analyze.mjs tools/rg-trace/data/fixed30.json.gz 120 180
node tools/rg-trace/analyze.mjs tools/rg-trace/data/fixed30-later.json.gz 120 180
node tools/rg-trace/analyze.mjs tools/rg-trace/data/auto-later.json.gz 120 180
```

Ces relevés historiques proviennent d’une page autonome reproduisant la lecture d’une application tierce sur des RG de première génération, à vitesse normale. La page a chronométré le retour de chaque soumission du personnage. La comparaison des images de référence de face compte la première image puis chaque changement. Ces relevés ne permettent pas d’évaluer une version de Mono3D sur les lunettes, l’application complète, le rafraîchissement optique ou la consommation électrique.

| Relevé | Soumissions | Changements | Entre 120 s incluses et 180 s exclues / référence |
|---|---:|---:|---:|
| continuous | 46 299 | 40 985 | 1 800 / 1 800 |
| fixed30 | 5 867 | 5 567 | 1 500 / 1 800 |
| fixed30-later | 5 866 | 5 866 | 1 800 / 1 800 |
| auto-later | 7 575 | 7 572 | 2 400 / 2 400 |

La lecture continue a duré 1 260,002 s pour 1 260 s de contenu. Avec des sources à 60, 32 et 30 Hz, la référence de 42 360 changements retient, par intervalle, la plus faible des deux fréquences entre la source et la cible de 40 Hz. En moyenne, on obtient 36,75 soumissions et 32,53 changements par seconde. Le minimum sur une seconde glissante est de 13 et l’intervalle maximal atteint 269,881 ms. La cadence n’a pu se maintenir à 40 ni même à 30 changements par seconde.

En prenant les instants d’échantillonnage, `[690,735)` et `[1150,1260)` concentrent 83,71 % du déficit. Le second intervalle gagne un changement si on utilise les instants de retour. Pour les trois essais courts indépendants, `capture` garde tous les rappels et `full` s’arrête à 195,5 s. À 30 Hz fixes, le nombre de répétitions passe de 300 à zéro dans l’intervalle étudié. La source automatique y atteint 40 Hz. Un essai avec saut a été écarté. Réservez `--work` à la lecture continue pour tester un modèle fondé uniquement sur la durée du travail.

[L’analyseur](analyze.mjs) accepte vos propres relevés JSON, éventuellement compressés avec gzip. Chaque ligne indique le délai entre rappels, la durée jusqu’au retour de la soumission et le travail total en microsecondes, puis l’avance dans la source, la clé de comparaison des images consécutives, la cadence, l’état du cache et le début d’étape. Consultez [l’exemple et le schéma complet en anglais](README.en.md).

Les [tests de lecture](playback.test.mjs) emploient une horloge simulée et un relevé indépendant du compositeur. Les [tests du cache](assets.test.mjs) couvrent la réouverture hors ligne dans un nouveau processus, les fragments absents ou altérés, les interruptions et les nouvelles tentatives. Les [tests de rendu existants](../rg-cpu.test.mjs) vérifient la couleur, la profondeur, les occultations et le retour à la version de référence pour R2 et B. L’expérience C, non publiée, est exclue.
