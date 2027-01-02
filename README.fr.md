<div align="center">
  <a id="aiui-mono3d--moteur-3d-pour-écrans-verts-monochromes"></a>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/mono3d-dark.svg">
    <img src="assets/brand/mono3d.svg" alt="AIUI Mono3D" width="196">
  </picture>

[简体中文](README.md) · [English](README.en.md) · [日本語](README.ja.md) · **Français**

Sur les lunettes Rokid, **AIUI Mono3D** donne du relief à vos scènes 3D en vert monochrome grâce à l’ombrage et aux occultations.

[![Quatre anneaux dans la même position. À gauche, des traits Canvas. À droite, un maillage avec ombrage et test de profondeur en Wasm.](docs/images/orbit.png)](examples/lab.html.in)

[Aperçu sur PC · 4,6 s](docs/ENGINE.fr.md#quatre-anneaux) · [Canvas](examples/tubes.js) / [Wasm](examples/orbit.js)

</div>

**Ink 0.22**　Dans les sources actuelles, lancez `npm run build:ink -- ../eye eye --lang=fr` pour créer un projet natif Ink 0.22. Haut et Bas changent le mouvement. Entrée suspend ou reprend la lecture. Gardez le lecteur d’origine pour le minutage précis, le suivi de tête ou les angles exacts. Chaque paquet utilise un seul moteur. En cas d’échec, ouvrez manuellement un paquet compatible distinct. [Tableau de migration](docs/NATIVE-INK.fr.md)

En production, choisissez une tenue et les seuls mouvements nécessaires. `npm run dist:ink -- ../jog gym --model=original --actions=jog --lang=fr`

**Combien de triangles prévoir ?** Sur RG1, commencez vers 200 000 pour un personnage en rotation. À 300 000, un seul essai de 15 s a donné 59,53 FPS. La cadence sur la durée reste à vérifier. Testez à part les maillages partagés. [Mesures sur RG1, RG2 et Ink Web et vérification de votre GLB](reports/rg-native.fr.md)

<a id="découvrir-le-dépôt"></a>
<a id="laboratoire-denregistrement"></a>

## Démarrage rapide

1. Décompressez les [sources](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Mono3D-v0.21.0-source.zip) de la **v0.21.0** et ouvrez [`recording.html`](recording.html) à la racine dans votre navigateur. Quatre anneaux tournent autour d’axes différents. La démo fonctionne sans installation et sans lunettes.
2. Au croisement de deux anneaux, cliquez sur **暂停** (Pause). Passez de **原生线段** (Traits natifs) à **精细网格** (Maillage fin). Quel anneau passe devant l’autre ?
3. Faites glisser la souris à l’horizontale pour changer de point de vue. Double-cliquez pour recentrer la vue. Les trois modes suivent [le même mouvement](examples/orbit.js).

Pour obtenir l’interface en français, lancez la commande suivante à la racine des sources avec Node.js 22 ou 24, puis ouvrez `recording.html` dans le dossier créé.

`npm run demo:fr -- ../mono3d-fr`

<a id="dessiner-un-cube-plein"></a>

**Sélectionnez une face du cube.** Lancez ces commandes avec Node.js 22 ou 24 à la racine des sources.

```sh
node check.mjs
node examples/cube-lab/build.mjs
```

Vous devez voir trois lignes `PASS`, puis `Built cube-lab.html`. Ouvrez `cube-lab.html` hors ligne. En mode **点选** (sélection au clic), cliquez sur une face visible. La face correspondante s’allume sur le patron du cube. [Code de la scène](examples/cube-lab/scene.js) · [Commandes en chinois](examples/cube-lab/README.md)

## Choisir le mode de rendu

<a id="tracer-des-anneaux-avec-canvas"></a>

**Canvas convient aux trajectoires, aux anneaux et aux squelettes.** [`createTubes`](lib/tubes.js) trie les segments selon la profondeur de leur milieu. Avec 96 segments, on trace les quatre anneaux, mais des traits épais peuvent se superposer dans le mauvais ordre. Pour reproduire l’image de gauche, utilisez un contexte Canvas 2D `ctx` de 480 × 352 pixels dans un module de navigateur placé à la racine des sources.

```js
import {
  tubeOrbit
} from './examples/tubes.js'

const draw = tubeOrbit(ctx)
draw(4.6)
```

Pour limiter les erreurs de tri dues à la profondeur mesurée au milieu de chaque segment, essayez de diviser les traits longs en 8 segments ou plus. Si des tiges épaisses se croisent, passez explicitement `{depth: pass, vertices: reserved}` en troisième argument de `createTubes` pour [partager le tampon de profondeur avec les maillages (en chinois)](examples/shading-lab/README.md).

<a id="utiliser-directement-le-moteur-de-rastérisation"></a>

**Pour les volumes, choisissez MoonBit / Wasm.** [`loadMono3D`](lib/mono3d.js) charge le moteur de rastérisation logicielle. Pour les 6 144 triangles de droite, il compare la profondeur à chaque échantillon. Essayez le [cube à 12 triangles](examples/cube.js), puis le [partage du tampon de profondeur entre maillages et lignes (en chinois)](examples/shading-lab/README.md). En 1× comme en 2×, l’image mesure 480 × 352 pixels.

<a id="lecture-à-vue-fixe-et-3d-en-direct"></a>

Si la caméra et l’éclairage restent fixes, [précalculez de courtes boucles](reports/sequence.fr.md). Dès que la vue change, [repassez au rendu en temps réel](reports/hybrid.fr.md).

## Intégrer Mono3D au Web ou à AIUI Ink

Avec [l’importateur Hyper3D / GLB](docs/HYPER3D.fr.md), faites tourner un modèle local en vert monochrome ou créez un projet Ink à partir d’une animation intégrée. Les deux opérations fonctionnent hors ligne, sans clé API.

1. **Dessinez la scène.** Le [guide d’intégration](docs/INTEGRATION.fr.md) explique comment générer une page ou ajouter une fonction de dessin à votre boucle. Dessinez le modèle avant les légendes. Réglez la cadence avec [`FramePacer`](lib/pacing.js) et suspendez les rappels quand la page est masquée.
2. **Ajoutez des commandes.** Essayez les [touches, le toucher et la sélection par maintien du viseur (en chinois)](docs/INTERACTION.md). Sur ordinateur, simulez la rotation de la tête. Sur les lunettes, le suivi 3DoF exige une autorisation et ne mesure que la rotation sur place. Il ne suit ni les yeux ni les déplacements. Gardez une vue fixe et des commandes manuelles. La reconnaissance vocale et gestuelle revient à l’hôte.
3. **Approfondissez.** [API de rendu et organisation de la mémoire](docs/ENGINE.fr.md#utiliser-directement-le-moteur-de-rastérisation) · [Compatibilité des hôtes (en chinois)](docs/HOST-COMPATIBILITY.md) · [Panneau de débogage (en chinois)](examples/debug-panel/README.md) · [Compilation et retour à une version antérieure](docs/RELEASE.fr.md)

<a id="combien-de-triangles-sur-rg"></a>

Chronométrez séparément le dessin, l’envoi et l’affichage. Consultez les [budgets par scène et les mesures antérieures](docs/ENGINE.fr.md#budget-de-triangles-sur-rg), puis testez sur votre appareil. Le [laboratoire d’enregistrement](reports/recording.fr.md) affiche uniquement le temps de dessin dans le navigateur.

## [Salle de sport Misa](index.html)

Ouvrez `index.html` dans les sources décompressées et choisissez un sport. Faites glisser la souris pour tourner autour de Misa et appuyez sur Espace pour suspendre la lecture. Si la page reste vide, vérifiez la présence des cinq fichiers `gym-*.js` et de `gym-engine.js.map` dans le même dossier. Pour une page autonome, téléchargez [Misa Gym](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Misa-Gym.html) ou ouvrez `web/Misa-Gym.html` dans l’[archive des démos](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Mono3D-v0.21.0-showcase.zip).

<a id="misa-songfeng--tai-chi-en-24-formes"></a>

Dans **Autres démos**, choisissez l’une des [24 formes du tai-chi de Songfeng](examples/characters/misa-taichi/README.md). Vous pouvez aussi télécharger la [page autonome](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Misa-TaiChi.html).

[API de la salle](examples/characters/misa-gym/README.md) · [Fichiers AIX en quatre langues](DOWNLOADS.md) · [SHA256SUMS](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/SHA256SUMS)

## [Misa 360 · 1 000 triangles](examples/characters/misa-360/README.md)

<a id="modèles-animés"></a>
<a id="choisir-un-style"></a>

Téléchargez [Misa 360](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Misa-360.html) ou [eye-v3](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Misa-eye-v3.html), ouvrez le fichier hors ligne et faites pivoter le personnage pour examiner sa silhouette de dos. Comparez les [squelettes légers](reports/rg-style-guide.fr.md) aux [maillages complets](examples/characters/README.fr.md) avant de fixer un budget de triangles.

<a id="misa-3dof--cache-spatial"></a>
<a id="misa-live--cache-local"></a>

Selon la scène, choisissez le [cache à vue fixe](reports/dynamic.fr.md), la [reprojection 3DoF](examples/dynamic/SPATIAL.md#français) ou des [séquences précalculées](reports/motion.fr.md). Les [exemples et mesures](docs/ENGINE.fr.md#exemples-et-mesures) précisent les limites de chaque méthode.

<details>
<summary>Lecture, cadence et limites du cache</summary>

Réglez le [préchauffage et la réutilisation (en chinois)](examples/characters/misa-eye-v3/PLAYBACK.md) avec `createEyePlayback`. Ajoutez `#mono3d-performance` à l’adresse du fichier local [`index.html`](index.html) pour adapter la cadence à la charge. Sans ce fragment, la cadence habituelle reste en vigueur. Utilisez `createResourceBudget` pour libérer des ressources si la mémoire vient à manquer. [Réglages et retour aux valeurs initiales (en chinois)](docs/PERFORMANCE.md)

</details>

<a id="installer-mono3d-avec-npm"></a>
<a id="essayer-misa-en-français"></a>
<a id="misa-live-mesh--3d-en-temps-réel"></a>

<details>
<summary>Générer l’échauffement Misa Live Mesh en français ou avec npm</summary>

**En français**, depuis la racine des sources complètes, lancez `npm run demo:live-mesh -- ../misa-fr fr`. Choisissez un répertoire de sortie qui n’existe pas encore. [Vérifications AIX et aperçu dans le simulateur](examples/characters/misa-live/README.fr.md) · [Mesures sur RG](reports/rg-live-mesh.fr.md)

L’[outil npm](https://www.npmjs.com/package/aiui-mono3d), publié séparément en version `0.14.0`, génère les projets chinois, anglais et japonais. Dans votre propre projet, lancez les commandes suivantes pour obtenir les trois. Les anneaux et le cube fonctionnent sans ce paquet.

```sh
npm install aiui-mono3d@0.14.0
npx aiui-mono3d ./misa-live
```

Pour ne générer qu’un projet, ajoutez `zh`, `en` ou `ja` à la fin de la seconde commande.

</details>

<a id="compétence-pour-agents"></a>

<details>
<summary>Générer des exemples avec un agent IA</summary>

Le [guide de la compétence](skills/aiui-mono3d/SKILL.fr.md) présente les styles de personnages et leur intégration. Pour fixer la version, demandez à Codex d’utiliser `$skill-installer` avec le [répertoire de la v0.21.0](https://github.com/EasonZhu1997/AIUI-Mono3D/tree/v0.21.0/skills/aiui-mono3d). La commande [Skills CLI](https://skills.sh/docs/cli) ci-dessous suit le dépôt sans fixer la version.

`npx skills add EasonZhu1997/AIUI-Mono3D --skill aiui-mono3d`

</details>

<a id="compiler-le-noyau"></a>

## Contribuer

Avant le premier essai complet et après toute modification du fichier de verrouillage, lancez ces deux commandes à la racine des sources. Pour vérifier uniquement le rendu, `node check.mjs` suffit.

```sh
npm run setup:tests
npm test
```

Après une modification du moteur, suivez les [instructions de compilation du noyau](docs/ENGINE.fr.md#compiler-le-noyau) pour actualiser les pages hors ligne. Pour signaler un problème, précisez les étapes de reproduction, l’hôte utilisé et si l’enregistrement était actif.

[Guide de contribution](CONTRIBUTING.fr.md) · [Historique](CHANGELOG.fr.md) · [Discussion sur le laboratoire](https://github.com/EasonZhu1997/AIUI-Mono3D/issues/1) · [Signaler un problème de performances](https://github.com/EasonZhu1997/AIUI-Mono3D/issues/new?template=performance-fr.md) · [Ouvrir un ticket](https://github.com/EasonZhu1997/AIUI-Mono3D/issues/new/choose)

## Remerciements et licence

Le code original du moteur et des exemples est sous [licence MIT](LICENSE). Les ressources ont leurs propres conditions. Le maillage de Songfeng, la chorégraphie, les ressources dérivées et la marque sont fournis pour les démonstrations du projet. Consultez les [conditions d’utilisation (en anglais et en chinois)](examples/characters/misa-taichi/ASSETS.md) et contactez le titulaire des droits avant toute redistribution ou réutilisation. Vérifiez aussi les mentions propres aux autres personnages, tenues et mouvements.

La mention [CC0](https://creativecommons.org/publicdomain/zero/1.0/) concerne uniquement le maillage de base du [Black Stallion Horse](https://mint.gg/free-3d-models/black-stallion-horse) de Mint. [Crédits et références](docs/ENGINE.fr.md#remerciements-et-licence) · [Licence de Canvas Boost](vendor/canvas-boost/LICENSE)
