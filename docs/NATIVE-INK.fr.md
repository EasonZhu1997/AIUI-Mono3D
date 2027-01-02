# Migrer vers Ink 0.22

[简体中文](NATIVE-INK.md) · [English](NATIVE-INK.en.md) · [日本語](NATIVE-INK.ja.md) · [Français](NATIVE-INK.fr.md)

Dans les sources actuelles, lancez `npm run build:ink -- ../eye eye --lang=fr` pour créer un projet natif Ink 0.22. Haut et Bas changent le mouvement. Entrée suspend ou reprend la lecture. Gardez le lecteur d’origine pour le minutage précis, le suivi de tête ou les angles exacts. Chaque paquet utilise un seul moteur. En cas d’échec, ouvrez manuellement un paquet compatible distinct.

Utilisez les sources actuelles avec Node 22 ou 24 et des chemins de sortie neufs. Pour créer et relire les paquets, faites pointer `AIX_CLI` vers l’exécutable de `@yodaos-pkg/aix-cli@1.0.0`.

En production, choisissez une tenue et les seuls mouvements nécessaires. `npm run dist:ink -- ../jog gym --model=original --actions=jog --lang=fr`

```sh
npm run setup:tests
npm run build:ink -- ../eye eye --lang=fr
node tools/create-starters.mjs ../start fr --projects --renderer=auto
node tools/check-starter-projects.mjs ../start/projects --pack ../proof
npm run demo:gym -- ../gym fr --renderer=auto --pack
npm run demo:misa-eye-v3 -- ../timed fr timed --renderer=auto --pack
npm run dist:ink -- ../stage gym --descriptor=examples/ink/stage.json --stage
npm run dist:ink -- ../hurdle geometry --hurdle
npm run dist:ink -- ../bench eye --bench
npm run dist:ink -- ../control eye --bench --renderer=wasm
npm run dist:ink -- ../old dynamic --host=0.21.1
npm run dist:local -- ../batch all --renderer=auto --no-preview
npm run dist:local -- ../batch all --renderer=auto --no-preview --check
```

## Tableau de migration

| Entrée | Aperçu natif | Conserver le lecteur existant pour |
|---|---|---|
| Modèles de départ | Personnage fixe, cube manipulable et sélection dans Gym | Pose Canvas, 3DoF et menus avec `--projects` seul |
| Démos | `misa-eye-v3`, `misa-360`, `gym`, `taichi`, `dynamic`, `motion` en quatre langues | Profils existants, cycle de six secondes, pas de 45°, fondu, maillage dynamique, trajectoire, suivi et reprise |
| Géométrie et modèles | Formes, maillages statiques, GLB opaques autonomes, squelettes et séquences nommées | Composition dynamique, sélection de faces et matériaux incompatibles |
| Scene et Stage | Un personnage fixe, disposition par défaut, séquences nommées et touches | Repères, recherche temporelle, horloge externe, recadrage, extensions et recentrage |
| Éclairage | `--light=dual` donne un éclairage principal et un appoint approximatifs. `--native-contact` ajoute deux appels de dessin sur fond sombre fixe | Contours et contacts précis avec Eye R2 ou Gym |
| Distribution | `dist:local` avec `--renderer=auto` crée 24 aperçus avec de nouveaux identifiants sous 0.22 | Les 32 paquets habituels conservent les commandes et acceptent `--identity-from` |

Sans cible explicite, les anciennes commandes de démo, de création et de distribution conservent leurs interactions. Sur une entrée simple, `--renderer=auto` ou `--host=0.22.1` demande un aperçu par séquence. Imposer `--renderer=native` exige la prise en charge native. `--renderer=wasm` sélectionne la compatibilité. Les anciens paquets exigent une version stable. Pour une RC compatible, utilisez un projet `dist:ink` séparé. Une interdiction de rendu arrête le dessin. Chaque paquet utilise un seul moteur. En cas d’échec, quittez puis ouvrez manuellement une version compatible distincte.

Gym réunit les tenues, les pistes partagées et la corde dans un GLB pour éviter le rechargement. Les maillages invisibles restent soumis au GPU. Sous Ink Web 0.22.1, la version complète a demandé quatre appels de dessin (10 704 indices), la course en tenue unique un seul (3 000). Sans le saut à la corde, son maillage est omis. La taille du paquet ne prédit pas la cadence. `--bench` démarre à 90°, attend 5 s, tourne pendant 15 s à 24°/s puis attend 5 s. `--paused` détermine uniquement la pause initiale. Avec `--forms`, R relance la forme de tai-chi et reprend la lecture. Avec un descripteur Scene ou Stage, la relecture conserve la pause. Plusieurs demandes pour le même extrait dans une image déclenchent un seul redémarrage.

## Import local

Utilisez `model --glb=FILE` pour un GLB complet compatible. MASK et BLEND peuvent indiquer une lecture sans image. La voie native directe les refuse. Sélectionnez le budget adapté (prop 300, character 750, coach 1 200 triangles). `--clip` ajoute un projet distinct pour l’animation. Gardez ces paquets privés. Le BIN peut conserver des textures et des mouvements inutilisés.

```sh
npm ci --ignore-scripts --prefix tools/glb
npm run hyper3d -- sample ../robot.glb
npm run hyper3d -- import ../robot.glb ../orbit --renderer auto --pack
npm run hyper3d -- import examples/characters/misa-360/Misa.glb ../rig --preset coach --clip 6 --renderer native --pack
npm run hyper3d -- import examples/characters/monkey-v3/Honey.glb ../honey-compat --preset character --renderer wasm --clip 0
```

Vérifiez `mesh.json` et les projets `aiui` et `motion-aiui`. Ajoutez `--pack` à la commande Honey pour la relecture. Sur l’hôte cible, contrôlez l’image, le mouvement, le masquage, le retour et la pause. La relecture et l’état de lecture ne garantissent pas une image visible.

## Intégration

Utilisez le projet Stage ci-dessus et [sa description](../examples/ink/stage.json). Enregistrez le catalogue à la construction. Fournissez la page et l’adaptateur de votre application. Une URL seule ne permet pas de vérifier un modèle. Pour une ressource non vérifiée, indiquez `assetReady:false`. Chaque touche de relance exige un alias vérifié partageant les pistes. À défaut, l’adaptateur gère toute la session ou la création est refusée. Pour Scene, utilisez `openInkScene`. Les API `createStage` et `createMono3DPlayer` conservent leur comportement.

```js
// Node
import {readFileSync} from 'node:fs'
import {inkModel} from 'aiui-mono3d/ink/build'
const catalog = {original: {src: '/assets/actor.glb',
  ...inkModel(readFileSync('../stage/assets/actor.glb'))}}
```

```js
// Ink
import {openInkStage} from 'aiui-mono3d/stage'
const {decision, player} = openInkStage(descriptor, {
  assets: catalog, write: patch => page.setData(patch),
  wasm: () => mountExistingStage(descriptor)
}, navigator)
player?.show()
```
