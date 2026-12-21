# Misa Live Mesh · Échauffement en 3D temps réel

[简体中文](README.md) · [English](README.en.md) · [日本語](README.ja.md) · **Français** · [Accueil](../../../README.fr.md)

## Installer avec npm

Dans votre projet, avec Node.js 22 ou 24, utilisez un dossier de sortie qui n’existe pas encore.

```sh
npm install aiui-mono3d
npx aiui-mono3d ./misa-live
```

La version npm `0.14.0` génère les projets `zh`, `en` et `ja`. Pour un seul projet, ajoutez son code de langue à la commande.

## Créer le projet français depuis GitHub

À la racine du dépôt, le générateur fonctionne sans dépendances de développement. Omettez `fr` pour créer les quatre projets dans des sous-dossiers. La CLI AIX permet de vérifier le résultat et de le prévisualiser.

```sh
npm run demo:live-mesh -- ../misa-fr fr
aix check ../misa-fr
aix pack ../misa-fr -o ../misa-fr.aix
aix preview ../misa-fr.aix
```

Suivez les indications pendant 30 secondes par exercice. Misa fait des cercles d’épaules, tourne le buste et monte sur la pointe des pieds. Touchez à la fin pour recommencer. En l’absence de capteur, la vue reste fixe. Au-delà de la plage de vue frontale, le personnage se recentre. Son dos n’est que partiellement modélisé.

## Intégration

Utilisez `aiui-mono3d/misa-live.wasm` ou le fichier local `misa.wasm`. Fournissez le contexte d’un canevas de 480 × 352 déjà monté, les octets du noyau et, si nécessaire, une fonction renvoyant une rotation 3 × 4 centrée sur l’œil, rangée par lignes. Les trois derniers paramètres de `paint` indiquent l’exercice (0 à 2), les secondes écoulées dans cet exercice et la caméra.

```js
import { Misa } from 'aiui-mono3d/misa-live'
import { createShowcase } from 'aiui-mono3d/showcase'

export async function warmup(screen, bytes, view) {
  const {instance} = await WebAssembly.instantiate(bytes, {})
  const actor = new Misa(instance.exports, screen)
  const loop = createShowcase(screen, (ctx, seconds) => {
    if (seconds >= 90) return loop.dispose()
    actor.paint(ctx, Math.floor(seconds / 30), seconds % 30, view?.())
  })
  loop.show()
  return loop
}
```

Appelez `loop.hide()` quand la page est masquée, `loop.show()` à son retour, `loop.pressure()` lors d’une alerte mémoire et `loop.dispose()` à la fermeture. [Exemple Ink](index.ink.in).

## Comparer les maillages

Dans ce dossier, vérifiez les trois binaires par rapport aux fichiers mesurés et créez un projet de comparaison indépendant.

```sh
npm ci --ignore-scripts
npm run check
node build.mjs --compare ../mesh-ab
```

Déployez-le avec les outils AIUI. Le [rapport RG](../../../reports/rg-live-mesh.fr.md) décrit l’ordre et les fenêtres de sept secondes. Avec `adb logcat -s Ink:I`, relevez les marqueurs MISA_MESH START, BLOCK et COST. COST indique l’indice du bloc, les dessins chronométrés, les durées cumulées en ms de la pose et projection, de la rastérisation et de la copie, les doublons consécutifs, les dessins et les soumissions du bloc. Interrogez `adb shell "dumpsys SurfaceFlinger --latency '#0'"`, vérifiez que la couche est unique et alignez les présentations sur les marqueurs. Écartez tout essai marqué FAIL.

## Modèle et licences

Le [générateur](model.mjs) dérive de [Misa 4 062](../misa-4062/README.md#français) en préservant les lunettes, les mains et le logo du maillot. La figure compte 1 765 triangles et la barre 48. Les sommets solidaires partagent le repère de repos d’une articulation. Le moteur recalcule expression, mouvement, projection, éclairage et visibilité à chaque image. Le Wasm réserve 26 pages fixes. Seules deux images voisines transitent dans le double tampon. Après modification, relancez `npm run build`. L’échauffement n’embarque pas les poses du banc d’essai.

Le code et Misa sont sous [licence MIT](../../../LICENSE). Conservez la [licence Canvas Boost](../../../vendor/canvas-boost/LICENSE) quand vous distribuez ce module.
