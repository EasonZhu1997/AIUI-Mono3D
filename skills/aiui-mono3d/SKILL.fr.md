# AIUI Mono3D · Guide de la compétence

[简体中文](SKILL.md) · **Français** · [Accueil](../../README.fr.md)

Choisissez entre un aperçu de style, un personnage dans une page existante et une scène 3D. Pour comparer les styles, générez un aperçu hors ligne. Pour intégrer un personnage, repérez le canevas, le cycle de vie, le rappel de dessin et les commandes de compilation existants. Conservez les interactions. Un aperçu ne requiert aucune modification d’identité, de service ou de lunettes.

Pour le tai-chi, ouvrez [Misa Songfeng](../../index.html) ou lancez `npm run demo:taichi -- ../Misa-TaiChi-fr fr`. Vérifiez [les droits des ressources](../../examples/characters/misa-taichi/ASSETS.md).

Pour voir le dos, incliner la vue ou utiliser le GLB animé, choisissez [Misa 360](../../examples/characters/misa-360/README.md). À la racine du dépôt v0.15.2, lancez `npm run preview:misa-360 -- ../Misa-360.html` ou `npm run demo:misa-360 -- ../misa-360-fr fr`. Mesurez séparément ce modèle de 1 000 triangles et 27 articulations.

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
node "<skill>/scripts/create.mjs" "./mono3d-demo" --style misa --lang fr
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

L’hôte efface le canevas une fois par image et appelle éventuellement `ctx.flush()` après la dernière couche. Conservez le rapport 480 × 352. Encadrez les transformations externes par `save` et `restore`. Un seul rappel doit rester actif. Annulez-le quand la page disparaît et réinitialisez l’horloge au retour. Voir `app/pages/index/index.ink`. Pour mesurer la cadence maximale, utilisez les rappels de l’écran sans plafond supplémentaire à 30 Hz.

[Anneaux, maillages Wasm, suivi 3DoF et mesures](references/engine.fr.md)

## Vérifications

Vérifiez le changement des quatre styles, la progression, la stabilité en pause et la cadence au retour. Observez le genou levé, le bras devant le torse et une vue latérale. Dans le projet hôte, contrôlez aussi fond, textes et interactions.

Avec AIX, lancez `aix check ./mono3d-demo/app`, `aix pack ./mono3d-demo/app -o ./mono3d-demo/demo.aix` puis `aix preview ./mono3d-demo/demo.aix`. Sur un projet existant, utilisez ses commandes. Distinguez navigateur, simulateur et appareil RG. Les mesures historiques sur un personnage seul ne garantissent pas 60 FPS dans une autre application.
