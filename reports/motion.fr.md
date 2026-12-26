<!-- mono3d-report {"date":"未记录","version":"motion-preview-1","revision":"未记录","device":"未记录","host":"未记录","clock":"60 Hz 源帧","conditions":"固定镜头，录屏未记录","summary":"1,350 个预渲染姿势，转头需实时路径","reproduced":"未复测","files":[]} -->

# Misa · Transitions entre mouvements

[简体中文](motion.md) · [English](motion.en.md) · [日本語](motion.ja.md) · **Français** · [Première version](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/tag/motion-preview-1)

Cet aperçu utilise des images précalculées. [Misa Live](dynamic.fr.md) calcule et conserve les poses sur les lunettes.

![Misa · 4 062 triangles](../examples/characters/misa-4062/Misa.png)

## Essayer la démo

1. Générez les fichiers ci-dessous, ouvrez `Mono3D-Misa.html` hors ligne et choisissez « Français » en haut à droite. Le [premier aperçu](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/motion-preview-1/Mono3D-Misa.html) conserve les trois langues d’origine.
2. Choisissez **Adaptative**, puis **Recommencer**. Observez la cible. Une fois les mouvements voisins préparés, cliquez sur **Suivant** et vérifiez le nombre d’images disponibles lors du changement. Recommencez avec **60 fixes**. Les flèches changent de mouvement et Espace suspend ou reprend.
3. Installez le paquet français sur des RG de développement compatibles AIUI. Balayez pour changer de mouvement et touchez pour passer en pause ou reprendre. Les lunettes utilisent le réglage adaptatif. Comparez les modes dans le navigateur.

Téléchargez [Misa.glb](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/motion-preview-1/Misa.glb). [Le modèle et les huit séquences](../examples/characters/misa-4062/README.md#français) sont sous [licence MIT](../LICENSE). Modification, redistribution et usage commercial sont permis en conservant le copyright et la licence. Le modèle compte 4 062 triangles, 26 articulations et un dos partiel.

## Fonctionnement

La préparation produit 60 poses par seconde à caméra fixe. Le temps écoulé détermine laquelle des 1 350 poses afficher. Un [décodeur par lignes](../lib/rows.js) restitue exactement les pixels verts indexés. Utilisez la 3D en direct pour déplacer librement la caméra ou les lumières. La démo utilise les données compactes. Modifier le GLB d’échange seul ne change pas le rendu.

- [MotionTransition](../lib/transition.js) augmente la cible de 40 à 60 FPS par paliers de 5 quand le temps le permet. Il privilégie les gestes calmes et revient en arrière si la surcharge persiste. Une sélection manuelle est immédiate et une transition préparée peut conserver la cadence.
- MotionWarmup prépare pendant les temps libres jusqu’à 12 images pour chacun des deux mouvements voisins. Ils partagent 4 Mio. Les grandes images peuvent épuiser ce budget plus tôt. La source et la mémoire de travail sont comptées séparément. Quitter la page libère la file et invalide les chargements tardifs.
- **60 fixes** demande 60 FPS avec les mêmes données et désactive les trois mécanismes. La cible, les dessins soumis au navigateur et les images réellement affichées sur les lunettes peuvent différer.

## Générer localement

Depuis la racine avec Node.js 22 ou 24, choisissez de nouveaux dossiers. La deuxième commande facultative crée la démo du cosmonaute. Seules les deux dernières exigent AIX.

```sh
npm run demo:motion -- ../misa-preview
npm run demo:motion -- ../space-preview --space
aix check ../misa-preview/fr
aix pack ../misa-preview/fr -o ../Misa-fr.aix
```

Vous obtenez un HTML autonome, la licence et quatre projets `zh`, `en`, `ja` et `fr`. La [boucle commune](../examples/motion/player.js) utilise une seule planification par rafraîchissement et une horloge monotone. Pour reconstruire les noyaux Wasm facultatifs, lancez ces commandes.

```sh
npx --package=assemblyscript@0.27.31 asc tools/rows.ts --outFile assets/rows.wasm --runtime stub --noAssert --importMemory --optimize --noExportMemory
npx --package=assemblyscript@0.27.31 asc examples/characters/misa-4062/raster.ts --outFile examples/characters/misa-4062/raster.wasm --runtime stub --noAssert --importMemory --optimize --noExportMemory
npm test
```
