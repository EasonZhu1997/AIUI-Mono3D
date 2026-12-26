<!-- mono3d-report {"date":"未记录","version":"马术大师 0.12.0","revision":"未记录","device":"i9-13900K / 模拟器","host":"Node 26.13.1 / Ink 0.22.0","clock":"桌面绘制与画布流采样","conditions":"四视角，模拟器注入转头","summary":"内核计时与整包转头需分别复测","reproduced":"未复测","files":[]} -->

# Mesures initiales du cheval · Application équestre v0.12.0

[简体中文](单绿3D引擎实测.md) · [English](horse-benchmark.en.md) · [日本語](horse-benchmark.ja.md) · **Français** · [Accueil](../README.fr.md)

Ces essais historiques portent sur l’ordinateur et le simulateur. Le noyau [MoonBit](https://www.moonbitlang.com/) était compilé en WebAssembly. Pendant les rotations, la scène réutilisait les surfaces visibles depuis un point fixe et recalculait la vue détaillée au repos. Les cours, la caméra, la fréquence cardiaque et les menus restaient inchangés.

À 2×, la médiane est passée de 6,013 à 4,387 ms, soit une baisse de 27,0 %. Le langage et l’algorithme ont changé ensemble. La version destinée aux lunettes utilisait le mode 1× et restait à vérifier sur appareil.

## Durée par image

Sur i9-13900K et Node.js v26.13.1, chaque vue commence par 12 images de préparation. Les trois méthodes alternent ensuite sur 72 images chacune. Chaque méthode fournit 288 images pour quatre vues, à mouvement, sommets, caméra, lumière et résolution identiques. Les durées en ms comprennent pose, projection, visibilité, profondeur et couleur. Elles excluent Ink, composition, capteurs et latence optique.

| Vue | Prototype 2× | MoonBit 2× | MoonBit 1× |
| --- | ---: | ---: | ---: |
| Corps entier | 5,677 | 3,988 | 2,340 |
| Épaule | 7,311 | 5,143 | 2,868 |
| Tête | 6,848 | 5,011 | 2,665 |
| Sabot | 3,257 | 2,386 | 1,716 |
| Médiane globale | 6,013 | 4,387 | 2,470 |
| P95 global | 8,311 | 5,934 | 3,242 |

À 2×, chaque pixel de sortie combine quatre échantillons sur une grille de 960 × 704. Sur 48 images appariées, la luminosité est comparée sur l’union des pixels éclairés. Le recouvrement des silhouettes dépasse 99,99 % dans chaque vue. À 1×, le crénelage augmente sur les contours et les lignes fines. [Données par vue](单绿3D引擎.json)

## Application complète dans le simulateur

Le simulateur hors ligne Ink 0.22.0 a reçu de petites rotations sur trois axes pendant environ 6,3 s en vue d’épaule. Le flux asynchrone du canevas du navigateur a permis de comparer le canal vert entre images consécutives de 480 × 352. La mesure exclut l’alignement, les changements de distance et le rendu détaillé après stabilisation.

| Aperçu | Secondes | Images modifiées | Changements/s |
| --- | ---: | ---: | ---: |
| Paquet par défaut pour lunettes | 6,294 | 190 | 30,19 |
| Ordinateur, cible de 60 FPS | 6,289 | 192 | 30,53 |

Après disparition du texte, les deux vues au repos sont restées identiques pendant environ 1,5 s. La lecture synchrone, plus coûteuse, a donné 25,41 et 28,21 changements par seconde. La cadence des capteurs, l’environnement et les fenêtres choisies influencent ces résultats. [Relevés asynchrones](沉浸转头实测.json) · [Comparaison synchrone](沉浸转头同步取样.json)

## Taille et limites

- Le noyau initial occupait 2 905 octets hors JavaScript, poses, modèles, décodage et environnement AIUI.
- Le cheval comptait 27 458 sommets et 53 080 triangles. Le corps fermé permettait d’éliminer les faces arrière. La crinière et les cils étaient visibles des deux côtés. La géométrie décompressée occupait 593 076 octets.
- À 480 × 352, la profondeur et l’intensité utilisaient 844 800 octets, le RGBA 675 840. La mémoire Wasm partagée occupait 4 587 520 octets avec la scène, le cache du cours et la zone de rendu. JS, Canvas et l’hôte étaient comptés séparément.
- L’AIX pesait 1 897 587 octets. La visionneuse embarquée n’utilisait ni ressources réseau, ni caméra, ni localisation, ni fréquence cardiaque. La parole dépendait des services système. La comparaison avant et après codage portait sur 719 images du cours initial et 2 071 images à haute cadence sur ordinateur.
- La vue 3DoF tourne autour d’un point fixe. La projection considère les [30° annoncés par Rokid](https://glasses.rokid.com/profile) comme diagonale. La hauteur virtuelle de l’œil est de 1,616 m. Taille apparente, contraste ambiant et latence restaient à étalonner sur les lunettes. Observez la scène à l’arrêt dans un espace dégagé.

## Reproduire localement

Depuis la racine, lancez `node bench.mjs` pour mesurer les deux modes du noyau actuel avec le même cheval et les mêmes vues. Pour retrouver la référence historique et les rotations dans l’application complète, il faut l’application et le simulateur d’origine.
