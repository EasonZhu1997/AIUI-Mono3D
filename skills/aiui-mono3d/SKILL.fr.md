# AIUI Mono3D · Guide de la compétence

[简体中文](SKILL.md) · [English](SKILL.en.md) · [日本語](SKILL.ja.md) · **Français**

Les projets natifs nécessitent le dépôt complet. La compétence autonome conserve les modèles Canvas. `node tools/create-starters.mjs ./native fr --projects --renderer=auto` · [Tableau de migration](../../docs/NATIVE-INK.fr.md)

## Choisir un point de départ

- Avec la compétence seule, utilisez `scripts/create.mjs`. L’interface accepte `--lang zh` par défaut ou `--lang fr`. Pour une page existante, vérifiez le canevas avec [check-page.mjs](scripts/check-page.mjs) puis adaptez [la pose fixe](references/pages.md#static) ou [la page Ink](references/pages.md#ink).
- Depuis le dépôt, lancez `node tools/create-starters.mjs ./starters fr --projects` puis `node tools/check-starter-projects.mjs ./starters/projects`. Réutilisez [le cube en 3DoF](references/pages.md#cube), [le coach Gym](references/pages.md#gym) ou [l’entraînement et le menu Stage](references/pages.md#stage). Voir [le moteur](references/engine.fr.md) et [l’intégration](../../docs/INTEGRATION.fr.md).
- Essayez les [trois modèles interactifs](references/interaction-lab.md) pour le coaching, la visite spatiale et le menu. Ils simulent localement l’orientation de la tête. Le fichier JSON exporté contient uniquement la configuration, sans les ressources.

Choisissez entre un aperçu de style, un personnage dans une page existante et une scène 3D. Pour comparer les styles, générez un aperçu hors ligne. Pour intégrer un personnage, repérez le canevas, le cycle de vie, le rappel de dessin et les commandes de compilation existants. Conservez les interactions. Un aperçu ne requiert aucune modification d’identité, de service ou de lunettes.

[La page d’accueil](../../index.html) ouvre la salle de sport. Pour le tai-chi seul, utilisez `npm run preview:taichi -- ../Misa-TaiChi.html fr` ou `npm run demo:taichi -- ../Misa-TaiChi-fr fr` pour Ink. Vérifiez [les droits des ressources](../../examples/characters/misa-taichi/ASSETS.md).

Pour voir le dos, incliner la vue ou utiliser le GLB animé, choisissez [Misa 360](../../examples/characters/misa-360/README.md). À la racine du dépôt, lancez `npm run preview:misa-360 -- ../Misa-360.html` ou `npm run demo:misa-360 -- ../misa-360-fr fr`. Mesurez séparément ce modèle de 1 000 triangles et 27 articulations.

## Personnages et aperçu

| Personnage | Paramètre | Usage |
| --- | --- | --- |
| Misa | `misa` | Lunettes et barbe courte, démonstration de face |
| Singe | `monkey` | Oreilles rondes et visage clair, compagnon de jeu |
| Cosmonaute | `space` | Casque lumineux et visière sombre, guide spatial |
| Tianyi | `tianyi` | Mèche de côté et expressions stylisées |

Misa est le choix initial. Les quatre styles partagent 17 articulations 3D et une course sur place. Pour un autre geste, modifiez `pose` dans la copie générée et animez les articulations selon le temps. Vérifiez les appuis et le centre de gravité. Le style seul ne modifie pas le geste.

Avec Node.js 22 ou 24, remplacez `<skill>` par le dossier de cette compétence. Aucune installation n’est requise. Choisissez un dossier inexistant dont le parent existe déjà.

```sh
node "<skill>/scripts/create.mjs" ./mono3d-demo --style misa --lang fr
node "<skill>/scripts/check-page.mjs" ./mono3d-demo/app/pages/index/index.ink stage
```

- Ouvrez `mono3d-demo/preview.html` hors ligne pour changer de style, mettre en pause, ajuster l’angle et copier le code.
- `mono3d-demo/app` est un projet AIUI autonome. Touchez ou appuyez sur Entrée pour changer de personnage. Son identifiant de développement est réservé à cet exemple.
- Réutilisez `mono3d-runner.js` avec `LICENSE`. L’aperçu et la compétence entière sont facultatifs dans le paquet.

## Intégrer le personnage

Adaptez le chemin d’import. Initialisez une fois, puis dessinez après le fond et avant les informations superposées, dans la boucle de l’hôte.

```js
import { createRunner } from './mono3d-runner.js'

const runner = createRunner(ctx, 'misa')
function drawActor(elapsedMs) {
  runner.draw(elapsedMs / 1000)
}
function changeActor(style) {
  runner.setStyle(style)
}
```

`draw(seconds, yawRadians = 0)` attend le temps écoulé et une rotation horizontale ajoutée au mouvement naturel. Commencez dans une plage de ±18°. L’ordre des surfaces est approximatif et convient aux vues de face ou légèrement de côté.

L’hôte efface le canevas une fois par image et appelle éventuellement `ctx.flush()` après la dernière couche. Conservez le rapport 480 × 352. Encadrez les transformations externes par `save` et `restore`. La cible initiale de 40 FPS est réglable avec `--fps` (entier de 1 à 240). Un seul rappel doit rester actif. Annulez-le quand la page disparaît et réinitialisez l’horloge au retour. Voir `app/pages/index/index.ink`. Pour mesurer la cadence maximale, utilisez les rappels de l’écran sans plafond supplémentaire.

[Anneaux, maillages Wasm, suivi 3DoF et mesures](references/engine.fr.md)

## Vérifications

Vérifiez le changement des quatre styles, la progression, la stabilité en pause et la cadence au retour. Observez le genou levé, le bras devant le torse et une vue latérale. Dans le projet hôte, contrôlez aussi fond, textes et interactions.

Avec la CLI AIX locale, lancez `aix check ./mono3d-demo/app`. Voir [la préparation locale](../../docs/RELEASE.fr.md) pour le paquet. Sur un projet existant, utilisez ses commandes. Distinguez navigateur, simulateur et appareil RG. Les mesures historiques sur un personnage seul ne garantissent pas 60 FPS dans une autre application.
