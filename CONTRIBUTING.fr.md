# Contribuer à Mono3D

[简体中文](CONTRIBUTING.md) · [English](CONTRIBUTING.en.md) · [日本語](CONTRIBUTING.ja.md) · **Français** · [Accueil](README.fr.md)

Vous pouvez commencer avec un navigateur. Extrayez le dépôt, lancez `npm run setup:tests` puis `npm test` à la racine avec Node.js 22 ou 24 et ouvrez [recording.html](recording.html). Le projet est sous [licence MIT](LICENSE). Partagez uniquement le code et les ressources dont vous pouvez autoriser la publication.

## Première demande d’intégration

Le [ticket n° 1](https://github.com/EasonZhu1997/AIUI-Mono3D/issues/1) propose un bouton pour copier les mesures de la session en cours. Le modèle du laboratoire se trouve dans [examples/lab.html.in](examples/lab.html.in).

1. Vérifiez si quelqu’un travaille déjà sur la demande. Signalez votre intention en commentaire ou choisissez [un autre ticket pour débuter](https://github.com/EasonZhu1997/AIUI-Mono3D/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22).
2. Créez une copie du dépôt sur GitHub, clonez-la et ouvrez une branche depuis le dernier `main`. Lancez les contrôles ci-dessous puis poussez la branche vers votre copie.
3. Ouvrez une pull request vers `main` dans `EasonZhu1997/AIUI-Mono3D`. Expliquez comment reproduire le problème et vérifier la correction. Si elle résout tout le ticket, utilisez par exemple `Closes #1`.

## Pistes d’expérimentation

- **Occultations.** Mettez les anneaux en pause. Repérez un angle où le tri par milieu diffère du test de profondeur par pixel. Essayez de subdiviser les segments près des croisements. À angle identique, comparez captures, nombre de segments et durée du rendu.
- **Pose suivante.** Confiez à `FramePacer.idleMs` de petites tâches à échéance. Simulez réveils tardifs, rappels perdus et changements rapides. Notez les échéances manquées et le délai maximal.
- **Rastérisation.** Essayez de sauter les zones vides ou de réduire les écritures de couleur et de profondeur dans MoonBit. Vérifiez les pixels et les occultations à 1× et 2×. Joignez des mesures reproductibles.

## Avant de proposer une modification

- Limitez chaque commit à une modification cohérente et ajoutez un petit test de régression.
- Après un changement JavaScript, lancez `npm run demo`, `npm test` et `npm run bench`. Modifiez les modèles dans `examples/` et incluez les deux fichiers d’enregistrement générés. Vérifiez leur cohérence avec les sources en lançant `npm run check:offline`.
- Pour comparer deux versions, lancez `npm run bench:compare -- ../baseline` avec une copie locale fiable du code de référence. Le test alterne les versions et compare les pixels RGBA, le nombre de pixels allumés et les octets des séquences à images clés adaptatives. Ajoutez `--glb` pour tester trois modèles si les dépendances de `tools/glb` sont présentes dans les deux copies. Les temps mesurés concernent uniquement le CPU local.
- Pour MoonBit, suivez les [instructions de compilation](README.fr.md#compiler-le-noyau). Joignez les sources et `assets/mono3d.wasm`. Mesurez le noyau actuel en ligne de commande. Lancez `npm run demo` et ajoutez aussi `demo.html` au commit.
- Testez les deux versions sur la même scène et le même appareil, puis inversez leur ordre. Distinguez le navigateur, l’enregistrement ordinaire et celui avec caméra. Précisez si vous avez testé uniquement sur ordinateur. Gardez le mouvement intégral. Répéter les images ou sauter des poses fausse la comparaison.

## Signaler un problème de performances

[Ouvrez un ticket en français](https://github.com/EasonZhu1997/AIUI-Mono3D/issues/new?template=performance-fr.md) avec un exemple minimal. Les éléments suivants aident à reproduire le problème.

- Commit, appareil ou navigateur, environnement et étapes. Le cube ou les anneaux reproduisent-ils le défaut ?
- Triangles, segments, échantillonnage, cadence cible, orientation fixe ou mobile, démarrage à froid ou essai prolongé, mode d’enregistrement.
- Début et fin des mesures, transitions, cadence de dessin, P95 du rendu, intervalle maximal et éventuellement cadence de la vidéo. [Guide d’enregistrement](reports/recording.fr.md).
- Résultats attendus et observés. Retirez numéros de série, comptes, chemins absolus, jetons, images privées, paquets propriétaires et contenus non redistribuables. Privilégiez une scène géométrique simple.
