# Recalculer les mesures de lecture RG hors ligne

[简体中文](README.md) · [English](README.en.md) · [日本語](README.ja.md) · Français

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
