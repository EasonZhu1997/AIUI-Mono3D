<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/brand/mono3d-dark.svg">
  <img src="assets/brand/mono3d.svg" alt="Mono3D" width="224">
</picture>

# AIUI Mono3D · Moteur 3D pour écrans verts monochromes

[简体中文](README.md) · [English](README.en.md) · [日本語](README.ja.md) · **Français**

**v0.21.0** · MIT · 480 × 352 · JavaScript / Canvas / MoonBit / WebAssembly

Extrayez les [sources](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Mono3D-v0.21.0-source.zip) et ouvrez `index.html` à la racine. Dans l’[archive de démonstration](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Mono3D-v0.21.0-showcase.zip) proposée sur [GitHub](DOWNLOADS.md), ouvrez `index.html` ou directement `web/Misa-Gym.html`. La CLI Misa Live Mesh est distribuée séparément sur npm sous le nom `aiui-mono3d@0.14.0`.

## [Salle de sport Misa](index.html)

Choisissez le tai-chi, la boxe, le footing ou la corde à sauter. Changez de tenue ou de point de vue. Le navigateur simule les rotations de tête. Les lunettes peuvent utiliser le capteur d’orientation.

La [démo locale de régulation](index.html) ouverte avec le fragment `#mono3d-performance` ajuste par paliers la cadence de la salle selon la durée du rendu synchrone et des rappels. La vitesse des mouvements, les règles d’échantillonnage et la résolution restent inchangées. La page habituelle conserve son rythme. Lancez `npm run test:performance` pour tester la reprise et `npm run bench:performance` pour rejouer la charge avec une horloge virtuelle. La consommation des lunettes et l’affichage optique restent à mesurer.

Passez `performance:true` à `createPlayback`. Dans un profil Eye, `adaptiveCache:true` limite les écritures quand le cache est peu réutilisé. `createResourceBudget` comptabilise les ressources détenues et les libère selon le budget. Consultez le [guide d’intégration et de retour arrière](docs/PERFORMANCE.md).

Gardez la page de développement avec ses scripts et sa carte de sources. Créez un fichier autonome avec `npm run preview:gym -- ../Misa-Gym.html`. La [chronologie](tools/rg-trace/TIMELINE.md) détaille le coût par seconde. Vérifiez la construction et les interfaces avec `npm run check:release`. Les tendances de performance font l’objet d’un rapport distinct.

Les [scènes interactives](docs/INTERACTION.md) partagent la gestion de l’orientation 3DoF, des touches et de la durée du regard. Changez de séquence avec des marqueurs et enregistrez puis rechargez la scène JSON dans la démo hors ligne. La vue fixe et les commandes manuelles restent disponibles.

Gym et Dynamic utilisent les mêmes commandes par défaut. Pour retrouver les anciennes touches, reconstruisez avec `MONO3D_STAGE_INPUT=0`. Utilisez `MONO3D_STAGE_INPUT=1` pour ajouter le rappel Ink des gestes déjà reconnus par la plateforme.

La [scène de maillages](examples/stage-mesh/README.md) regroupe les personnages dans Wasm et permet de préparer une variante individuelle. Dans la [démo d’éclairage](examples/shading-lab/README.md), les maillages, segments et tubes partagent le tampon de profondeur. Le cache des échantillons 2× est facultatif. La scène et l’éclairage par défaut restent inchangés.

**[Salle hors ligne](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Misa-Gym.html)** · [Télécharger les 32 paquets AIX](DOWNLOADS.md) · [SHA256SUMS](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/SHA256SUMS)

Ces sources comprennent [trois modèles hors ligne et la vérification du canevas](docs/INTEGRATION.fr.md), les guides de la compétence en anglais et en japonais, les profils de qualité et le panneau de diagnostic autonome.

La lecture suit le temps écoulé et compte séparément les envois à l’écran et les changements de posture. La salle fonctionne hors ligne et peut vérifier des segments de mouvement à la demande. Dans Autres démos, comparez les mêmes images et examinez les intersections. R2 reste la référence et B est expérimental. La cadence et le suivi de tête sur lunettes restent à vérifier.

[API · AIUI · Web](examples/characters/misa-gym/README.md) · [Lecture](examples/characters/misa-eye-v3/PLAYBACK.md) · [Ressources](examples/assets/README.md) · [Inspection](tools/inspect/README.md) · [MIT](LICENSE) · [Assets](examples/characters/misa-taichi/ASSETS.md)

```sh
npm run preview:gym -- ../Misa-Gym.html
npm run demo:gym -- ../Misa-Gym-fr fr
```

## Misa Songfeng · Tai-chi en 24 formes

**[Télécharger le fichier HTML](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Misa-TaiChi.html)** · [Démo complète](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Mono3D-v0.21.0-showcase.zip) · [Extrait de 16 s · v0.15.2](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.15.2/Misa-TaiChi.mp4) · [Téléchargements et 32 AIX](DOWNLOADS.md)

Une fois téléchargé, le fichier `Misa-TaiChi.html` s’ouvre hors ligne dans le navigateur.

Dans l’application Ink complète de tai-chi, mettez la lecture en pause avant que l’hôte ferme la page. À la prochaine ouverture avec la même version, la même langue et les mêmes mouvements, la reprise rétablit une seule fois la position de pause, de face. Retour efface la position. Cette fonction nécessite un stockage privé par application.

[Page locale](index.html) · [Code du modèle](examples/characters/misa-taichi/README.md) · [GLB animé](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.15.2/Misa-TaiChi.glb) · [Logos](assets/brand/)

Dans la salle, choisissez Songfeng dans le menu Autres démos. Misa enchaîne les 24 figures en 5 min 15 s, puis reprend au début. Faites glisser pour tourner ou choisissez une figure dans la liste. La barre d’espace met la lecture en pause. Les flèches permettent de passer d’une image à l’autre. Les menus en haut à droite donnent accès aux quatre langues, à Misa 360 et à eye-v3.

[![Misa Songfeng · Tai-chi en 24 formes](examples/characters/misa-taichi/preview-fr.png)](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Misa-TaiChi.html)

```sh
npm run preview:taichi -- ../Misa-TaiChi.html fr
npm run demo:taichi -- ../Misa-TaiChi-fr fr
```

Le code reste sous licence MIT. Pour les conditions d’utilisation du personnage, des mouvements et du logo, consultez [ASSETS.md](examples/characters/misa-taichi/ASSETS.md)

Les performances de Songfeng sur les lunettes restent à mesurer. Les résultats ci-dessous concernent d’autres exemples.

Mono3D dessine des scènes 3D sur les lunettes Rokid compatibles AIUI. Pour un coach, une piste ou des anneaux, commencez par les traits natifs de Canvas. Pour gérer les occultations pixel par pixel, utilisez le moteur de rastérisation logicielle. La démo des quatre anneaux compare les deux méthodes à mouvement et caméra identiques.

[Installation](#installer-mono3d-avec-npm) · [Misa en français](#essayer-misa-en-français) · [Modèles](#modèles-animés) · [Performances sur RG](#combien-de-triangles-sur-rg) · [API](#tracer-des-anneaux-avec-canvas) · [Contribuer](CONTRIBUTING.fr.md) · [Historique](CHANGELOG.fr.md)

La queue du cheval ne laisse plus de traînée. Les deux modèles Misa conservent leurs huit mouvements et leur qualité d’origine. Les [options de rendu](examples/characters/RENDERING.md) proposent la réutilisation des images identiques, le double tampon et le cache R2 pour eye-v3. L’expérience B est désactivée par défaut. Cette version a été testée en local et sur simulateur. Les mesures sur lunettes ci-dessous proviennent d’essais antérieurs.

## [Misa 360 · 1 000 triangles](examples/characters/misa-360/README.md)

[Misa 360 · HTML](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Misa-360.html) · [eye-v3 · HTML](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Misa-eye-v3.html) · [AIX · v0.21.0](DOWNLOADS.md)

Téléchargez l’[archive v0.15.1](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/tag/v0.15.1) pour faire pivoter le modèle hors ligne. Le GLB et la démo pour lunettes partagent 27 articulations et huit animations en boucle. Exécutez ces commandes à la racine du dépôt.

```sh
npm run preview:misa-360 -- ../Misa-360.html
npm run demo:misa-360 -- ../misa-360-fr fr
```

[![Misa 360](examples/characters/misa-360/Misa.png)](examples/characters/misa-360/README.md)

[Misa eye-v3](examples/characters/misa-eye-v3/README.md) · Complément facultatif avec 869 sommets, une bague à l’index droit et les poignets nus

## Installer Mono3D avec npm

Dans votre projet, utilisez Node.js 22 ou 24 pour installer [aiui-mono3d](https://www.npmjs.com/package/aiui-mono3d). Le paquet contient les modules JavaScript, trois noyaux WebAssembly et le générateur Misa Live Mesh. Il ne nécessite aucune dépendance à l’exécution.

```sh
npm install aiui-mono3d@0.14.0
npx aiui-mono3d ./misa-live
```

La version npm `0.14.0` crée trois projets dans `./misa-live/zh`, `./misa-live/en` et `./misa-live/ja`. Ajoutez `zh`, `en` ou `ja` pour ne créer qu’un projet directement dans le dossier demandé. Choisissez toujours un dossier qui n’existe pas encore.

## Essayer Misa en français

La version française se trouve dans le dépôt GitHub. Téléchargez le dépôt, ouvrez un terminal à sa racine et exécutez la première commande. Avec la CLI AIX, lancez les trois suivantes pour vérifier le projet, créer le paquet et l’ouvrir dans le simulateur.

```sh
npm run demo:live-mesh -- ../misa-fr fr
aix check ../misa-fr
aix pack ../misa-fr -o ../misa-fr.aix
aix preview ../misa-fr.aix
```

Misa montre trois exercices de 30 secondes chacun. Suivez les cercles d’épaules, la rotation du buste et la montée sur la pointe des pieds. Touchez à la fin pour recommencer. Pour générer les quatre langues du dépôt dans des sous-dossiers, utilisez `npm run demo:live-mesh -- ../misa-live`.

### Misa Live Mesh · 3D en temps réel

Misa compte 1 765 triangles. À chaque image, le moteur recalcule l’éclairage et les surfaces visibles. Sur une paire de RG immobile, l’application complète a affiché en moyenne **48,73 images/s** pendant les 90 secondes d’échauffement, avec au moins 44 images par seconde mesurée.

[Intégration et reproduction](examples/characters/misa-live/README.fr.md) · [Mesures RG](reports/rg-live-mesh.fr.md) · [JSON](reports/rg-live-mesh.json)

### Misa 3DoF · Cache spatial

`npm run demo:spatial -- ../misa-spatial` génère quatre projets AIUI. Quand vous tournez la tête, le lecteur reprojette les poses calculées sur les lunettes, même en pause. Consultez le [guide d’intégration](examples/dynamic/SPATIAL.md#français).

[Essais RG et protocole](reports/rg-comparison.fr.md) · [Données par seconde](reports/rg-comparison.json) · [3D sans réutilisation d’images](reports/rg-realtime.fr.md) · [API de présentation](lib/showcase.js)

Le suivi utilise la dernière orientation disponible. En cas d’échec de la capture, le lecteur cesse de préparer les poses suivantes. Utilisez `npm run demo:trajectory -- ../misa-replay` pour reproduire une trajectoire programmée. Avec `npm run demo:showcase -- ../mono-showcase`, comparez l’affichage direct au double tampon. La cadence est passée de 19,92 à 53,86 images/s pour les anneaux et de 4,03 à 4,21 pour le cheval. Mesurez chaque scène séparément.

### Misa Live · Cache local

Les lunettes calculent les poses à partir du modèle et des articulations, puis réutilisent les images du mouvement en cours. Changer de mouvement vide le cache. La vue reste fixe. Le paquet AIX chinois pèse environ 0,64 Mo. Sur une paire de RG, la course sur place en cache a atteint 59,48 images/s en moyenne pendant 60 secondes sans enregistrement.

`npm run demo:dynamic -- ../misa-cache` crée une page autonome et quatre projets AIUI. Pour comparer avec le [prérendu](reports/motion.fr.md), exécutez `npm run demo:motion -- ../misa-preview`. Les exemples existants gardent leur cible initiale de 40 images/s.

Dans le navigateur, choisissez « Français » dans le menu de langue de `Mono3D-Misa-Live.html` ou de `Mono3D-Misa.html`. Sur les lunettes, utilisez les projets `../misa-cache/fr` et `../misa-preview/fr`. Ces deux démos emploient le [modèle à 4 062 triangles](examples/characters/misa-4062/Misa.glb) et ses huit mouvements.

![Misa · 4 062 triangles · Salut, course sur place et pas écartés](examples/characters/misa-4062/Misa.png)

[Guide et mesures](reports/dynamic.fr.md) · [Projet](examples/dynamic/README.md#français) · [Archives de la première démo](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/tag/dynamic-preview-1)

## Découvrir le dépôt

Conservez l’arborescence des fichiers après extraction. Pour obtenir en français les quatre pages historiques (anneaux, cheval, Misa V4 et singe) et la page Ink du laboratoire, exécutez la commande suivante à la racine. Ouvrez ensuite `../mono3d-fr/recording.html`, `../mono3d-fr/demo.html` ou les fichiers `index.html` sous `../mono3d-fr/examples/characters/`. Les liens ci-dessous mènent aux originaux.

```sh
npm run demo:fr -- ../mono3d-fr
```

| Objectif | Point de départ |
| --- | --- |
| Tester hors ligne | Ouvrez [les anneaux](recording.html) ou [la scène équestre d’origine](demo.html) dans un navigateur local. |
| Ajouter un personnage | [Générez un aperçu et un projet AIUI](#compétence-pour-agents) avec Node.js 22 ou 24. |
| Tester sur les lunettes | Chargez [recording.ink](recording.ink) dans le débogueur monopage AIUI. Suivez le [protocole d’enregistrement](reports/recording.fr.md). |
| Dessiner des volumes | Étudiez [le cube](examples/cube.js), [le cheval](examples/horse.js) et les [mesures initiales](reports/horse-benchmark.fr.md). |
| Régler la cadence ou alléger un modèle | Consultez [le régulateur](lib/pacing.js) et [la simplification du maillage](lib/lod.js). |
| Choisir une scène et un profil | [Stage](examples/stage-lab/README.md) et les [profils de qualité](examples/stage-lab/QUALITY.md) sont facultatifs. Gym accepte 1× et 2×, eye-v3 et 360 restent à 1×. Le rendu stock reste activé par défaut. Voir [éclairage et profondeur](examples/shading-lab/README.md). |

Utilisez Node.js 22 ou 24 à la racine du dépôt. La commande `node check.mjs` vérifie le rendu hors ligne sans installation. Avant le premier test complet et après toute modification des fichiers de verrouillage, lancez `npm run setup:tests` pour installer les dépendances de test des pages Ink et de Misa Live depuis le cache npm ou le registre.

```sh
npm run setup:tests
npm test
npm run bench
```

Avec `npm run test:rg-trace`, [analysez les relevés RG et testez la lecture et le cache](tools/rg-trace/README.fr.md). Vous pouvez aussi utiliser vos propres mesures hors ligne, sans lunettes ni fichiers d’animation.

`createEyePlayback(ctx, wasm, {adaptive:true, reuse:true})` active la cadence adaptative, la réutilisation exacte des couleurs et de la profondeur des deux segments précédents et le précalcul sur temps libre. Mesurez le coût avec `npm run bench:reuse`. La mise en cache peut ralentir le premier rendu. [Utilisation et retour au mode initial](tools/rg-trace/README.fr.md)

Après une modification de `lib/` ou des exemples du laboratoire, exécutez `npm run demo` puis `npm test`. Incluez dans le commit les deux fichiers régénérés, `recording.html` et `recording.ink`. La compilation synchronise aussi le noyau de `demo.html`.

## Lecture à vue fixe et 3D en direct

Pour répéter un mouvement à caméra et éclairage constants, [bakeSequence et SequencePlayer](lib/sequence.js) utilisent jusqu’à 256 couleurs RGBA par séquence et mettent à jour les pixels modifiés. Avec `npm run bench:sequence`, comparez chaque image des trois vues du cheval au rendu en direct. Consultez les [mesures sur RG](reports/sequence.fr.md).

Le [guide GLB et rendu hybride](reports/hybrid.fr.md) décrit la conversion hors ligne, les images clés adaptatives, le préchargement et le retour à la 3D quand la caméra bouge. Installez les dépendances du convertisseur avec `npm ci --ignore-scripts --prefix tools/glb`, puis lancez `npm run test:glb`.

## Choisir un style

À petite taille, arrondissez les membres, soignez la silhouette et distinguez les côtés proches et éloignés par leur luminosité. Les images proviennent d’enregistrements d’écran ordinaires sur une paire de RG. Les chiffres indiquent **la cadence moyenne de présentation de la couche AIUI pendant l’enregistrement**.

| Misa · coach | Singe · mascotte | Cosmonaute · guide | Tianyi · expressions |
| :---: | :---: | :---: | :---: |
| [![Misa lève le genou](reports/rg-styles/misa.png)](reports/rg-styles/misa.png) | [![Singe de profil en course](reports/rg-styles/monkey.png)](reports/rg-styles/monkey.png) | [![Casque et antenne](reports/rg-styles/space.png)](reports/rg-styles/space.png) | [![Tianyi et sa mèche de côté](reports/rg-styles/tianyi.png)](reports/rg-styles/tianyi.png) |
| **59,53 FPS** | **59,53 FPS** | **59,70 FPS** | **59,30 FPS** |

Chaque essai affichait un seul squelette léger pendant 10 ou 15 secondes mesurées. Le minimum sur une seconde était de 56 images. Les maillages, les voxels, les groupes et l’enregistrement en réalité augmentée avec caméra nécessitent leurs propres essais. [Techniques et mesures](reports/rg-style-guide.fr.md) · [Données par seconde](reports/rg-styles/results.json)

## Compétence pour agents

Consultez le [guide de cette branche](skills/aiui-mono3d/SKILL.fr.md). La commande [Skills CLI](https://skills.sh/docs/cli) ci-dessous installe la compétence depuis le dépôt sans fixer de version.

```sh
npx skills add EasonZhu1997/AIUI-Mono3D --skill aiui-mono3d
```

Pour installer la version publiée, demandez à Codex d’utiliser `$skill-installer` avec le [dossier de la version v0.21.0](https://github.com/EasonZhu1997/AIUI-Mono3D/tree/v0.21.0/skills/aiui-mono3d). Cette version comprend les guides en quatre langues et les scripts `create.mjs`, `fr.mjs` et `check-page.mjs`. Essayez ensuite cette demande.

> Avec $aiui-mono3d, crée un aperçu hors ligne des quatre personnages. Commence par le singe et conserve mon projet actuel tel quel.

Pour lancer le générateur directement, choisissez un nouveau dossier dont le parent existe.

```sh
node skills/aiui-mono3d/scripts/create.mjs ./mono3d-demo --style monkey --lang fr
```

- Ouvrez `mono3d-demo/preview.html` pour changer de style, mettre en pause, régler la vue ou copier le code.
- Prévisualisez `mono3d-demo/app` avec AIX. Touchez l’écran ou appuyez sur Entrée pour changer de personnage.
- Copiez `mono3d-runner.js` et sa `LICENSE` dans le projet. Appelez `createRunner(ctx, 'monkey')` une seule fois, puis `runner.draw(elapsedSeconds)` après le fond et avant l’affichage des données. Utilisez `runner.setStyle(name)` avec `misa`, `monkey`, `space` ou `tianyi`. Les quatre personnages courent sur place.

Les deux démos visent **40 images/s** par défaut. Ajoutez `--fps 60` pour demander 60 images/s. Le générateur accepte les entiers de 1 à 240. Pour modifier ensuite la cible, changez `TARGET_FPS` dans `app/pages/index/index.ink` et `preview.html`. Si vous intégrez le personnage directement, l’application hôte règle la cadence. Mesurez-la avec votre interface.

## Modèles animés

[Télécharger les GLB, consulter les sources et essayer les aperçus](examples/characters/README.fr.md). [Misa 4 062](examples/characters/misa-4062/README.md#français) utilise des couleurs par sommet et propose huit mouvements de face. Les deux autres modèles intègrent leurs textures.

| Modèle | Couleurs d’origine | Monochrome | Animation |
| --- | --- | --- | --- |
| Misa V4 · 3 660 triangles | [Retro](examples/characters/misa-v4/Misa_Retro.glb) | [Vert](examples/characters/misa-v4/Misa_Green.glb) | Course, marche rapide, salut |
| Singe V3 · 500 triangles | [Miel](examples/characters/monkey-v3/Honey.glb) | [Menthe](examples/characters/monkey-v3/Mint.glb) | Marche avec montées de genoux |

Le maillage texturé complet de Misa a atteint 6,85 images/s dans une page RG autonome et 6,78 pendant l’enregistrement. Il reste à tester le singe dans les mêmes conditions. Les personnages légers en Canvas suivent un autre chemin de rendu.

## Combien de triangles sur RG

Pour des volumes animés, commencez avec **1 500 triangles par image**. Pour enregistrer, prévoyez une variante à **750 triangles** au maximum. Ce second budget reste à valider. Aucun des deux ne garantit 30 images/s. Comptez toutes les instances visibles soumises au rendu avant élimination des faces arrière. Un quadrilatère compte pour deux triangles.

| Scène | Budget initial | Premier ajustement |
| --- | --- | --- |
| Un coach | 1 200 pour le corps, 300 pour le reste | Gardez le visage, les articulations et la silhouette. Suggérez les plis par des aplats. |
| Trois personnages | 400 chacun, 300 pour la piste et les accessoires | Simplifiez les sujets éloignés. Ne retirez les faces avant que si la caméra reste derrière eux. |
| Enregistrement | 600 pour le sujet, 150 pour le reste | Masquez les ornements et tracez les pistes et anneaux avec Canvas. |

Commencez à 1×. La sortie RGBA occupe 660 Kio. La mémoire de travail exige 825 Kio à 1× ou 3 300 Kio à 2×. Ajoutez les modèles, les caches et l’application. La surface couverte et les superpositions jouent aussi sur le coût. Mesurez le gros plan à chaud avec l’enregistrement actif. Pour un objet immobile, redessinez à la demande.

Deux enregistrements sur les mêmes RG ont servi à mesurer les quatre anneaux à 1× avec un plafond de 30 Hz. Pour chaque version et chaque maillage, les mesures portent sur les huit secondes centrales de quatre segments de dix secondes. L’utilisation du processeur se rapporte à un seul cœur.

| Triangles | Dessins/s, 0b4e9b8 → v0.14.0 | CPU de l’hôte | Moyenne des P95 par segment, v0.14.0 |
| ---: | ---: | ---: | ---: |
| 1 536 | 5,84 → 19,57 | 97,96 % → 93,60 % | 66,84 ms |
| 6 144 | 5,31 → 14,91 | 98,17 % → 96,76 % | 84,62 ms |

La page est passée en arrière-plan pendant l’essai prolongé. Une cadence stable de 30 images/s et l’enregistrement avec caméra restent à vérifier. Pour comparer 500, 750, 1 000 et 1 500 triangles, indiquez la surface couverte, le mode d’enregistrement et le 95ᵉ centile des intervalles (P95).

**Migration vers la version 0.14.0**. Mettez à jour `assets/mono3d.wasm` et `lib/mono3d.js` ensemble. L’API JavaScript reste identique. En Wasm direct, passez à `begin(scratch, scale, out)` la même adresse de sortie qu’à `finish`.

## Laboratoire d’enregistrement

Utilisez **Pause** pour figer la scène. Comparez **Traits natifs** (96 segments), **Maillage léger** (1 536 triangles) et **Maillage fin** (6 144 triangles). Faites glisser pour tourner et double-cliquez pour recentrer. **Cadence** permet de choisir une cadence automatique jusqu’à 40 images/s ou une cible fixe de 30 ou 60.

Les deux essais des traits natifs ont chacun soumis 298 images en dix secondes. Les huit secondes centrales des vidéos ont donné 29,80 et 30,05 images/s. Le tri utilise la profondeur du milieu de chaque segment. Vérifiez les intersections en pause. Pour les gros plans, les plis et les surfaces épaisses, essayez les triangles. [Protocole et limites](reports/recording.fr.md)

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

Passez à `start` un contexte Canvas 2D de 480 × 352. Appelez la fonction de nettoyage renvoyée dès que la page disparaît. Si l’hôte possède une boucle, appelez-y `ready` avec une horloge monotone.

- `createTubes(capacity, focal)` réserve la mémoire des segments. Par image, appelez `begin()`, puis `path(xyz, matrix, width, light, closed)` pour chaque tracé et enfin `draw(ctx, shine)`. Utilisez les unités du monde et une transformation rigide 3 × 4 rangée par lignes. Les segments qui traversent le plan proche à 0,14 m sont ignorés.
- `new FramePacer()` démarre à 40 Hz et peut descendre à 30, 20, 15 ou 10 Hz. Utilisez `{rates:[30]}` pour fixer la cadence ou `{rates:[60,40,30,20,15,10]}` pour commencer à 60 Hz. À chaque réponse positive de `ready(nowMs)`, appelez une fois `submit(costMs, poseId, warm)`. Omettez l’identifiant pendant les poses immobiles. Passez `warm=false` durant la préparation. `idleMs(nowMs, limitMs, reserveMs)` indique le temps disponible pour les petites tâches. Appelez `reset()` au retour. L’hôte gère l’enregistrement.
- `reducePatch(xyz, indices, targetFaces, {locked:[0,3]})` simplifie hors ligne un petit maillage rigide à matériau unique. `sources` permet de copier les attributs d’origine. `indices` donne les triangles et `root` le sommet conservé pour chaque ancien sommet. Séparez au préalable les os, les matériaux et les coutures UV. Verrouillez les points importants. Vérifiez la silhouette et le nombre final de triangles. La cible est approximative et des intersections restent possibles.
- Avec ffprobe dans le PATH, `node tools/video.mjs local.mp4 4 12` mesure la vidéo de la seconde 4 incluse à la seconde 12 exclue, depuis le premier horodatage valide.

## Dessiner un cube plein

Copiez `assets/`, `lib/` et `examples/cube.js` en conservant les chemins relatifs. Exemple depuis `pages/index/index.ink`.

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

Pour le suivi 3DoF, importez `Headset` depuis [orientation.js](lib/orientation.js). Appelez `start()` puis `lock()` jusqu’à stabilisation. Passez la matrice de `view()` à `paint(seconds, matrix)`. Une matrice nulle active la vue fixe si les données sont absentes ou périmées. Après `recenter()`, verrouillez à nouveau. Appelez `stop()` en quittant. Le point de vue reste à position fixe.

## Utiliser directement le moteur de rastérisation

Chargez ensemble [le noyau Wasm](assets/mono3d.wasm), [l’interface JavaScript](lib/mono3d.js) et [les fonctions matricielles](lib/matrix.js). Utilisez `await asset.arrayBuffer()` puis `loadMono3D(bytes, memory, scratch, out)`. La scène et le noyau partagent une mémoire linéaire fixe via `env.memory`. Gardez sa taille constante pendant le rendu. [check.mjs](check.mjs) fournit une disposition testée.

1. Écrivez quatre Float32 par sommet, les coordonnées XYZ en mètres puis l’intensité de 0 à 255. La caméra regarde vers les Z négatifs et Y pointe vers le haut. Utilisez des indices Uint16. Vérifiez les limites et décalages avant le rendu.
2. Appelez `begin(1)` ou `begin(2)` une fois par image pour vider les tampons.
3. Appelez `draw(mesh, matrix, focal)` pour chaque objet. `vertices` et `indices` sont des décalages en octets. `count` compte les sommets, `length` les indices et `solid` les premiers indices pour lesquels les faces arrière peuvent être éliminées. Mettez `solid` à zéro pour une surface ouverte. Les matrices 3 × 4 sont rangées par lignes. La focale s’exprime en pixels de sortie. La projection écrase les sommets de travail. Rechargez-les avant chaque dessin.
4. `finish()` renvoie le nombre de pixels éclairés. Copiez la vue RGBA partagée `pixels` dans ImageData et affichez-la. Le noir devient transparent. Les objets d’une même image partagent le tampon de profondeur.
5. Pour une rotation autour d’un point fixe, mettez en cache une vue élargie avec `offAxis` et `reproject`. Redessinez si la position de l’œil, le modèle, la lumière ou la pose change. La démo équestre détaille la vue une fois la tête stabilisée.

Réservez des plages distinctes. Alignez la zone de travail, la sortie et les sommets sur 4 octets, les indices sur 2. Les valeurs `length` et `solid` doivent être des multiples de 3 avec `0 ≤ solid ≤ length`. Pour la projection seule, utilisez `length: 0`. Le moteur vérifie les plages et les paramètres de projection. Au chargement, vérifiez que chaque indice est inférieur à `count`, que les coordonnées sont finies et que l’intensité est comprise entre 0 et 255. Vous évitez ainsi de parcourir la géométrie à chaque image.

Un seul sommet à moins de 0,14 m suffit à écarter le triangle entier. Le moteur gère projection, intensité et occultations. L’application fournit textures et éclairage. Le tri des transparences, la physique, la stéréoscopie et le suivi en translation restent à sa charge.

## Compiler le noyau

Les [sources MoonBit](moon/) utilisent le [mode Wasm à mémoire linéaire](https://docs.moonbitlang.com/en/latest/toolchain/moon/package.html). La compilation d’origine employait moon 0.1.20261207 et moonc v1.0.0-rc2. Depuis la racine dans PowerShell, exécutez ces commandes.

```powershell
moon -C moon build --target wasm --release
node tools/kernel.mjs
npm run demo
npm run setup:tests
npm test
```

Utilisez `assets/mono3d.wasm` avec la mémoire partagée. Le binaire intermédiaire écrit des métadonnées aux octets 10000 à 10023, ce qui peut déformer la queue du cheval. [L’outil de préparation](tools/kernel.mjs) retire le segment vérifié et s’arrête si les données sont inconnues. Après un changement de compilateur, vérifiez que le noyau utilise uniquement la mémoire fournie par l’appelant.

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

La démo de présentation facultative inclut [Canvas Boost 0.4.0](vendor/canvas-boost/canvas-boost.js) de Steven et sa [licence MIT](vendor/canvas-boost/LICENSE). Misa Live Mesh l’utilise aussi pour le double tampon. Le lecteur à cache local et la trajectoire programmée fonctionnent sans ce module. Chuzhao3D a servi de référence et reste dans son dépôt d’origine.

Le code original est sous [licence MIT](LICENSE). Seul le maillage de base [Black Stallion Horse](https://mint.gg/free-3d-models/black-stallion-horse) de Mint relève de [CC0](https://creativecommons.org/publicdomain/zero/1.0/). Les icônes de marque de la démo d’origine sont exclues de la licence du code. Les cours d’équitation, les parcours de l’application, les paramètres des comptes et les paquets AIX sont distincts.

[Première contribution](CONTRIBUTING.fr.md) · [Ajouter un bouton de copie](https://github.com/EasonZhu1997/AIUI-Mono3D/issues/1) · [Signaler un problème de performances](https://github.com/EasonZhu1997/AIUI-Mono3D/issues/new?template=performance-fr.md)
