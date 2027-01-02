# Intégrer Mono3D à Canvas ou Ink

[简体中文](INTEGRATION.md) · [English](INTEGRATION.en.md) · [日本語](INTEGRATION.ja.md) · **Français**

Décidez qui dessine l’image. Si la page gère déjà la boucle, le fond et les informations superposées, ajoutez une fonction de dessin. Pour un coach ou un menu dédié, laissez un seul lecteur gérer l’horloge et la soumission. La [compétence autonome](../skills/aiui-mono3d/SKILL.fr.md) permet de comparer les quatre styles. Lancez les commandes suivantes à la racine du dépôt local avec Node.js 22 ou 24.

Dans Ink, utilisez `createPlaybackCheckpoint` pour reprendre la lecture une seule fois. Passez `startMs` à la méthode `play` du lecteur créé par `createPlayback`. À la perte du focus, appelez `SceneCamera.setFocused(false)`. Réservez `createPlaybackTrace` au diagnostic. Voir le [guide de reprise, de mesure et de validation en chinois](PLAYBACK-RECOVERY.md).

Vous avez déjà un modèle ? [L’outil facultatif Hyper3D / GLB](HYPER3D.fr.md) convertit un GLB local en maillage monochrome vert, affiche une rotation et prépare un projet Ink pour les animations de squelette. L’import hors ligne ne demande aucune clé.

## Démarrer en mode natif

Dans les sources actuelles, lancez `npm run build:ink -- ../eye eye --lang=fr` pour créer un projet natif Ink 0.22. Haut et Bas changent le mouvement. Entrée suspend ou reprend la lecture. Gardez le lecteur d’origine pour le minutage précis, le suivi de tête ou les angles exacts. Chaque paquet utilise un seul moteur. En cas d’échec, ouvrez manuellement un paquet compatible distinct. [Tableau de migration](NATIVE-INK.fr.md)

```sh
node tools/create-starters.mjs ./native fr --projects --renderer=auto
node tools/check-starter-projects.mjs ./native/projects
```

`--renderer=auto` crée un modèle fixe, un cube à faire pivoter et un sélecteur de mouvements Gym. Les anciennes commandes ci-dessous conservent Canvas, la 3DoF et les menus.

## Canvas et commandes d’origine

Exécutez ces commandes dans les sources complètes de la version `v0.21.0`. L’installation du skill fournit uniquement son dossier. Extrayez les sources pour utiliser les outils du dépôt. La génération et la vérification des fichiers ne nécessitent ni paquet npm préinstallé, ni CLI AIX, ni navigateur. La version `v0.16.1` ne contient pas `check-page.mjs`, les trois modèles, les [profils de qualité](../examples/stage-lab/QUALITY.md) ni le [panneau de diagnostic autonome](../examples/debug-panel/README.md).

```sh
node tools/create-starters.mjs ./starters fr --projects
node tools/check-starter-projects.mjs ./starters/projects
node skills/aiui-mono3d/scripts/check-page.mjs ./starters/projects/cube/pages/index/index.ink stage
```

Choisissez une destination inexistante. Omettez `--projects` pour obtenir les trois pages HTML autonomes et les mentions légales. Ignorez alors les deux contrôles. `zh|en|ja|fr` choisit uniquement la langue de Gym. La pose fixe n’a pas de menu et la page web Cube est en chinois. Le contrôle des projets attend les trois exemples intacts.

| Usage | Page web et projet Ink | Intégration |
| --- | --- | --- |
| Personnage fixe | `static.html` · `projects/static` | [createRunner](../skills/aiui-mono3d/references/pages.md#static) dessine uniquement. Passez le temps en secondes et le lacet en radians. |
| Visite en 3DoF | `cube.html` · `projects/cube` | [bindCube](../skills/aiui-mono3d/references/pages.md#cube) remplace l’image entière. Simulez le choix d’une face sur le web. Dans Ink, Entrée met en pause et R recentre. L’hôte gère Retour. |
| Salle de sport | `gym.html` · `projects/gym` | [createGym](../skills/aiui-mono3d/references/pages.md#gym) lit le catalogue, les modèles et les mouvements du même lot. Conservez le mode stock par défaut. |

## Page existante

1. Passez votre fichier HTML ou Ink à `check-page.mjs`. Si le canevas est unique, son id est facultatif. Le script lit les balises statiques. Vérifiez les dimensions dynamiques à l’exécution. Ramenez les coordonnées à 480 × 352, y compris sur la surface web Gym de 960 × 704.
2. Dans Canvas, gardez la boucle, effacez une fois, dessinez entre le fond et le texte, puis soumettez une fois si nécessaire. Dans Ink, fusionnez [les rappels du canevas dédié](../skills/aiui-mono3d/references/pages.md#ink). Pour ajouter une page complète, copiez `pages/index/index.ink` vers `pages/coach/index.ink` et les fichiers requis dans `assets/`. Réglez les conflits de noms et adaptez les imports. Ajoutez `pages/coach/index` à `pages` dans le fichier `app.json` existant. Gardez les fichiers `agent.json` et `.aix/agent-id` de l’hôte, ses routes et les mentions légales.
3. Démarrez une fois la page prête et visible. Au masquage, arrêtez les rappels ou appelez `hide()`. Appelez `dispose()` à la fermeture. Vérifiez que la page existe encore après chaque opération asynchrone. Voir [les exemples](../skills/aiui-mono3d/references/engine.fr.md) pour les entrées et les erreurs.

## Architecture, API et hôtes

- Les [exports](../package.json) de `aiui-mono3d/scene` incluent `defineScene` et `createMono3DPlayer`. Une seule couche décrit le personnage et `mount` fournit le rendu. Importez `createGym` depuis `aiui-mono3d/misa-gym`. Gardez ensemble le JS, le Wasm, le manifeste `AssetLoader` et les mouvements d’une même compilation.
- `defineStage` et `createStage` de `aiui-mono3d/stage` prennent en charge couches et déclencheurs. Utilisez [les deux coachs](../examples/stage-lab/training.js) ou [le menu](../examples/stage-lab/menu.js) avec [l’adaptateur Stage](../skills/aiui-mono3d/references/pages.md#stage). Passez les fonctions séparément des données.
- Consultez [les capacités de l’hôte](HOST-COMPATIBILITY.md) pour la présentation du navigateur, le `flush` facultatif d’Ink et les rappels annulables. `SceneCamera` commence en `fixed`. Utilisez `simulate` sur ordinateur ou `head` après autorisation. Le suivi 3DoF mesure la rotation sur place. `GazeController` utilise l’orientation de la tête, sans suivi oculaire ni position. En cas de dérive, appelez `recenter()`. Gardez la vue fixe et les commandes manuelles si le signal manque.

## Migration et retour arrière

Conservez les appels à `bindCube` et `createGym`. Passez à Stage pour les couches ou déclencheurs. Vérifiez la [compatibilité](COMPATIBILITY.md) de `characterABI`, du `format` du manifeste et de la `version` exacte des ressources. Gardez un lot fonctionnel complet pour le retour arrière. La période de transition proposée pour la série 0.x reste sans engagement de publication. Voir [la compilation locale et la restauration](RELEASE.fr.md).
