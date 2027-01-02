# Compiler et migrer Mono3D en local

[中文](RELEASE.md) · [English](RELEASE.en.md) · [日本語](RELEASE.ja.md) · [Français](RELEASE.fr.md)

[ABI, versions des ressources et migration hors ligne (en chinois)](COMPATIBILITY.md) · [Intégrer Mono3D à une page Canvas ou Ink](INTEGRATION.fr.md)

Depuis la racine du dépôt, utilisez Node 22 ou 24. Gardez le même terminal et arrêtez-vous à la première erreur. Une copie temporaire protège les modifications en cours. Si les tests ne trouvent pas Chrome ou Chromium, indiquez le chemin de l’exécutable local dans `CHROME_BIN`.

## Projets natifs et relecture

Dans les sources actuelles, lancez `npm run build:ink -- ../eye eye --lang=fr` pour créer un projet natif Ink 0.22. Haut et Bas changent le mouvement. Entrée suspend ou reprend la lecture. Gardez le lecteur d’origine pour le minutage précis, le suivi de tête ou les angles exacts. Chaque paquet utilise un seul moteur. En cas d’échec, ouvrez manuellement un paquet compatible distinct. [Tableau de migration](NATIVE-INK.fr.md)

Ajoutez `--renderer=auto` aux deux commandes `dist:local` pour produire et contrôler 24 paquets dans quatre langues avec de nouveaux identifiants. Pour les 32 paquets et leurs identifiants historiques, gardez les commandes de compatibilité ci-dessous.

## Trois modèles autonomes à copier

```sh
out=$(mktemp -d)
node tools/create-starters.mjs "$out/native" --projects --renderer=auto
node tools/check-starter-projects.mjs "$out/native/projects"
node tools/create-starters.mjs "$out/start" --projects
node tools/check-starters.mjs "$out/start"
node tools/check-starter-projects.mjs "$out/start/projects"
```

Ajoutez `zh`, `en`, `ja` ou `fr` à la première commande Node pour choisir la langue de la salle de sport. Par défaut, la sélection est automatique. Choisissez un nouveau répertoire. Chaque HTML peut être copié et ouvert seul. Conservez les licences et les notices des ressources.

L’option `--projects` crée aussi trois projets Ink dans `projects/static`, `projects/cube` et `projects/gym`. Chacun contient ses propres fichiers `agent.json`, `app.json` et `.aix/agent-id`, ses ressources et sa licence. Le projet de salle de sport est en chinois par défaut. Copiez tout le dossier, fichiers cachés compris, et vérifiez-le avant toute modification. Le cube utilise la rotation 3DoF et garde une vue fixe sans capteur. Entrée suspend ou reprend, R recentre et le retour reste géré par l’hôte. Sans cette option, omettez les commandes de vérification et d’empaquetage de ces projets. Le fonctionnement sur appareil reste à vérifier.

- `static.html` appelle [createRunner](../skills/aiui-mono3d/assets/mono3d-runner.js) une seule fois. Modifiez le temps en secondes et le lacet en radians dans `actor.draw(0.2,0)` pour changer de pose. [Guide AIUI](../skills/aiui-mono3d/SKILL.fr.md)
- `cube.html` utilise la [scène du cube](../examples/cube-lab/scene.js). Activez le pointage par le regard, faites glisser pour simuler la rotation 3DoF, repassez au toucher, quittez et revenez. L’interface d’origine est en chinois.
- `gym.html` reprend le [modèle de la salle de sport](../examples/characters/misa-gym/viewer.html.in) avec une vue fixe. Ajoutez `#mono3d-stats` à l’adresse pour le diagnostic. Retirez ce fragment et rechargez pour fermer le panneau. [Vérifier le panneau](../tools/GYM-STATS.fr.md)

## Compilation et vérification

```sh
unset MONO3D_LOCAL_GYM AIX_ONLY
npm run setup:tests
npm run demo
npm run check:offline
npm run build:gym -- --check
npm test
npm run test:tooling
node tools/report-index.mjs --check
npm run test:browser
node tools/demo.mjs --split "$out/dev" --manifest
node tools/gym.mjs --html "$out/single.html"
node tools/check-gym-offline.mjs --single "$out/single.html" --split "$out/dev" --development .
node tools/check-gym-entry.mjs "$out/single.html" . --development
npm run check:release
npm run check:ink-budget -- --all --layers
node tools/check-gym-panel.mjs "$out/dev/index.html"
```

Pour vérifier 35 pages prioritaires, exécutez `npm run check:ink-budget`. Le contrôle complet couvre 42 pages de projet, 60 pages autonomes et 240 pages à chargement fractionné. Il donne pour chacune la taille UTF-8 en octets, la marge sous 128 Kio et le SHA-256.

`npm run demo` actualise les fichiers générés. La première installation des dépendances de test nécessite un cache ou un accès au registre. Si `Stale` apparaît, vérifiez la révision et régénérez l’ensemble. Gardez `index.html`, `index.js`, `engine.js` et `engine.js.map` ensemble pour la version fractionnée. Pour livrer un seul fichier, utilisez `single.html`. Hors ligne, vérifiez la pause, la reprise, les vues et le retour depuis l’ancien lecteur. Comparez les mesures sur la même machine avec `node tools/perf-trend.mjs base.json current.json`. Distinguez les soumissions de l’affichage réel. [Index des rapports](../reports/README.md)

## Paquets locaux

Affectez à `AIX_CLI` le chemin absolu de l’exécutable officiel `@yodaos-pkg/aix-cli@1.0.0` avec son Reader de même version. La CI se limite à la compilation et aux contrôles des ressources publiques. Gardez les ressources privées et la création des paquets en local.

```sh
test -x "$AIX_CLI"
export GITHUB_SHA=$(git rev-parse HEAD)
AIX_CLI="$AIX_CLI" node tools/check-starter-projects.mjs "$out/native/projects" --pack "$out/native-readback"
AIX_CLI="$AIX_CLI" node tools/check-starter-projects.mjs "$out/start/projects" --pack "$out/readback"
(cd "$out/readback" && shasum -a 256 --check SHA256SUMS)
AIX_CLI="$AIX_CLI" npm run dist:local -- "$out/dist" all --no-preview
AIX_CLI="$AIX_CLI" npm run dist:local -- "$out/dist" all --no-preview --check
(cd "$out/dist/aix" && shasum -a 256 --check SHA256SUMS)
node tools/inspect/assets.mjs "$out/dist/motions" "$(node -p 'require("./package.json").version')" --http
node tools/check-gym-offline.mjs --single "$out/dist/web/Misa-Gym.html"
```

Gardez la page source avec les cinq fichiers gym-*.js et gym-engine.js.map. Le HTML de distribution est autonome. --no-preview évite les aperçus du SDK et la requête au registre. Ajoutez --check pour vérifier les sources, la relecture par le Reader officiel, les pages et les manifestes dans un dossier temporaire sans modifier les originaux.

Les 8 profils × 4 langues produisent 32 AIX, 4 pages autonomes, les projets, les fragments de mouvement et `AIX.json`. Vérifiez que chaque diagnostic `aix check` de `checks/` est vide. Contrôlez la relecture, `aix/SHA256SUMS` et les droits des ressources. Les UUID peuvent changer à chaque création. En cas d’échec, vérifiez CLI, Reader et langue, puis réessayez dans un nouveau répertoire.

### Conserver les identifiants des applications publiées

Une compilation locale ordinaire attribue un identifiant distinct à chaque nouveau projet. Pour une mise à jour publique de Mono3D uniquement, enregistrez [v0.16.1 AIX.json](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.16.1/AIX.json) sans modification dans `$out/v0.16.1-AIX.json`. Son empreinte SHA-256 doit être `3aea10c1ca14cd7e4a4c05260118538851011d0f99bd6ec488596a85cdacb8ac`. Utilisez le même nouveau répertoire pour les deux commandes `dist:local` ci-dessus. Insérez `--identity-from "$out/v0.16.1-AIX.json"` entre `all` et `--no-preview` dans les deux commandes. Gardez `--check` à la fin de la seconde.

Après vérification du manifeste complet, l’outil réutilise `agent.id` si le nom de fichier, la langue, le profil et le noyau correspondent. Vérifiez séparément la nouvelle version, l’UUID interne, l’identifiant du paquet et son empreinte. La création du paquet et sa relecture par le Reader confirment l’identité enregistrée. La conservation de l’état après installation de la mise à jour nécessite un essai sur l’appareil.

## Rapports et calculs locaux

Ajoutez `-- --help` à chaque commande pour afficher son aide. Utilisez un nouveau dossier `reports/` dans le répertoire temporaire pour préserver l’index du dépôt. Lancez les mesures en série sur un hôte au repos. Elles exécutent le code de la référence locale de confiance que vous indiquez. Avec `--check`, la vérification de l’archive est en lecture seule. Indiquez la provenance de la capture historique. La date, le processeur et le système décrivent l’hôte du calcul.

`inspect:all` vérifie séparément les fragments et le mouvement. Précisez le dossier des ressources et la version attendue. `--http` contrôle les fichiers compressés locaux hors ligne. Choisissez le cas synthétique `--sample`, les modèles publics `--misa` ou votre session JSON. Le cas synthétique ne valide pas les mouvements de production. La création des paquets accepte `all`, `legacy`, `taichi` ou `gym` et écrit `build.json` en dernier. En cas de chemin existant, d’entrée absente, de version incorrecte ou d’échec, gardez les fichiers, vérifiez les paramètres et reprenez dans un nouveau dossier. Aucun téléchargement ni publication.

```sh
mkdir "$out/reports"
export BASELINE_SHA=4f6fe35379a42fa48f1a4736a5bb41790f4efb28
mkdir "$out/original"
git archive "$BASELINE_SHA" | tar -xf - -C "$out/original"
npm run bench:all -- "$out/reports/bench" "$out/original"
npm run bench:all -- --check "$out/reports/bench"
npm run trace:analyze -- --report "$out/reports/trace.json" historical-fixed30 tools/rg-trace/data/fixed30.json.gz 120 180
npm run inspect:all -- "$out/reports/review" "$out/dist/motions" "$(node -p 'require("./package.json").version')" --sample --http
```

## Modèle de CHANGELOG

- Compatibilité. Précisez les tests des anciennes API, du mode stock par défaut, de la vue fixe, du suivi 3DoF et du repli sans capteur.
- Migration. Indiquez les fichiers et commandes nécessaires. Les appels existants restent valables. Changez les quatre fichiers ensemble pour la version fractionnée.
- Retour arrière. Rétablissez les sources précédentes et leurs fichiers générés, retirez le fragment de diagnostic et refaites les contrôles hors ligne. Séparez les vérifications locales, celles de la CI distante et celles sur appareil qui restent à faire.
