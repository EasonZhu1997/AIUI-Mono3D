<!-- mono3d-report {"date":"2027-01-02","version":"Mono3D 0.21.0","revision":"b20c3982 (device), 6463f1ed (Web)","device":"RG1, RG2, Ink Web","host":"Ink 0.22.0-rc.20261226144220, Ink Web 0.22.1","clock":"SurfaceFlinger actual present, Web draw and readback","conditions":"480 × 352, 480 × 316 model, RG2 outer scale 90%, 2.5 s / 15 s","summary":"RG1 单人 300,000 面一圈 59.53 FPS，32 个共享实例两机均接近 60 FPS","reproduced":"仅复算","files":[]} -->

# Combien de triangles prévoir pour le rendu 3D natif ?

[简体中文](rg-native.md) · [English](rg-native.en.md) · [日本語](rg-native.ja.md) · **Français**

- **Un personnage en rotation à près de 60 FPS.** Sur RG1, commencez vers **200 000 triangles**. À cadrage égal, le modèle de 203 536 triangles avec tous ses attributs et la version réduite à 200 000 ont atteint chacun 59,73 FPS sur un tour. À 300 000, la cadence reste proche de 60. Elle baisse nettement à 400 000. Ajoutez des triangles si les détails sont visibles à la taille prévue.
- **Un paquet léger.** Essayez d’abord une version de quelques dizaines de milliers de triangles et mesurez la taille du paquet avec ses textures. Ici, la version à 12 721 triangles a donné le plus petit paquet et est restée proche de 60 FPS.
- **Plusieurs personnages.** Commencez avec quelques nœuds qui partagent un maillage, puis augmentez leur nombre à la taille d’affichage visée. Pour cette disposition, prenez comme repère 32 personnages de 12 721 triangles chacun. Testez séparément les modèles différents, les squelettes individuels et les composants `model` distincts.

**Mesures du 2 janvier 2027, recalculées à partir des relevés existants.** Les deux révisions du code indiquent Mono3D 0.21.0. Les lunettes ont exécuté une page temporaire avec le composant natif `model` sur la base de `b20c3982` et d’Ink `0.22.0-rc.20261226144220`. Sur ordinateur, l’import a été testé avec `6463f1ed` et Ink Web 0.22.1, avec l’ancienne version comme témoin. Les deux versions ont conservé les GLB d’origine. [Modèles individuels et empreintes](rg-native/models.csv) · [Scènes et essais successifs](rg-native/scenes.csv)

La scène de rotation utilise un point de vue fixe, un fond noir, un éclairage vert et la même texture émissive. La rotation autour de Y est de 24°/s dans une zone de 480 × 316 sur une page logique de 480 × 352. Sur RG2, la page entière est réduite à 90 %. Des images ont été prélevées ponctuellement. L’enregistrement d’écran était désactivé pour les essais de foule sur RG1. Son état reste inconnu pour les autres groupes. Les FPS comptent les présentations du calque cible. La fréquence des poses distinctes, la cadence d’une vidéo et la consommation électrique restent inconnues.

## Un personnage sur RG1, un tour complet

Lecture directe du GLB binaire, avec un maillage, une primitive, des normales explicites et des UV en virgule flottante (`full`). Chaque ligne correspond à **une seule fenêtre valide de 15 s**. N indique le nombre de présentations et Min le minimum sur une seconde glissante.

![Un tour de 15 s sur RG1 avec tous les attributs. Pour 203 536, 300 000, 400 000 et 600 000 triangles, les cadences respectives sont de 59,73, 59,53, 53,67 et 36,93 FPS.](rg-native/rg1.svg)

| Triangles | N | FPS | Min |
| ---: | ---: | ---: | ---: |
| 203 536 | 896 | 59,73 | 58 |
| 300 000 | 893 | 59,53 | 58 |
| 400 000 | 805 | 53,67 | 51 |
| 600 000 | 554 | 36,93 | 36 |

Aucun intervalle ne dépasse 50 ms dans les trois premiers cas. À 600 000 triangles, la moyenne dépasse 30 FPS mais 68 intervalles dépassent 50 ms, avec un maximum d’environ 50,001 ms. Un seul tour ne garantit aucune cadence sur la durée. Des lacunes dans les horodatages ont invalidé les premiers essais longs à 203 536 triangles (version complète) et à 200 000 (version réduite). Seuls les nouveaux essais indépendants comptent. La réduction à **203 536** est identique octet par octet à la version complète de même taille et partage sa mesure.

### 800 000 triangles, essais de 2,5 s uniquement

Un essai par ligne. La dernière colonne compte les intervalles strictement supérieurs à 50 ms. La version compacte (`compact`) omet les normales explicites et utilise des UV en entiers normalisés sur 16 bits. La version découpée (`chunked-compact`) conserve un seul personnage et un seul maillage, ici avec huit primitives et des indices sur 16 bits.

| Chargement | N | FPS | >50 ms |
| --- | ---: | ---: | ---: |
| Compact | 64 | 25,60 | 31 |
| Découpé, même page | 78 | 31,20 | 30 |
| Découpé, nouvelle page | 83 | 33,20 | 26 |

Sur une nouvelle page, le modèle découpé a laissé au minimum 308,1 MiB disponibles sur le système. Le pic de mémoire résidente de l’hôte (RSS) a atteint 515,6 MiB. La marge était insuffisante dans les deux cas pour tester 1 000 000 ou 1 200 000 triangles sur RG1. L’ordre des données géométriques, le codage, le cache et la température peuvent tous influer sur le résultat. Le découpage ne garantit aucun gain. [Essais individuels et exclusions](rg-native/single.csv)

## Un seul GLB avec un maillage partagé

La page temporaire charge une URI de données. Les nœuds tournent ensemble, avec 12 721 triangles par personnage. Le tableau donne les **FPS sur 15 s**. Une barre oblique sépare deux essais, une valeur seule correspond à un essai et un tiret indique l’absence de mesure valide. La première ligne sert de témoin.

| Effectif | Triangles | RG1 | RG2 |
| ---: | ---: | ---: | ---: |
| 1 | 12 721 | 59,93 / 59,53 | 59,67 |
| 32 | 407 072 | 59,53 / 59,73 | 59,73 |
| 44 | 559 724 | 59,27 | — |
| 48 | 610 608 | 54,73 | — |
| 64 | 814 144 | 45,27 / 45,47 | 51,20 |

- Dans cette série, une moyenne d’au moins 58 FPS sur la fenêtre est considérée comme proche de 60. Lors des deux essais sur RG1, 32 personnages sont restés proches de 60 et 64 ont dépassé 30. À 44 et 48 personnages, la hauteur était de 69 px, avec un seul essai par cas. Sur RG2, le premier essai a ciblé le mauvais calque. Après correction, trois fenêtres ont été mesurées. La zone thermique indiquait 47,8 °C après 64 personnages, ce qui a mis fin aux essais. Aucun cas n’a été mesuré deux fois sur RG2.
- À 32 personnages, les hauteurs sur RG1 / RG2 étaient de 90 / 82 px, puis de 62 / 56–57 px à 64. La résolution de rendu interne après la mise à l’échelle sur RG2 est inconnue. Pour ces deux effectifs, les mêmes 50 000 opérations sur des entiers avant chargement ont pris 33,46–36,35 ms sur RG1 et 17,65–18,41 ms sur RG2. Les températures et les instants de mesure différaient aussi. Ces mesures ne permettent ni de classer les appareils ni de déduire la taille maximale d’un modèle unique.

### Dispositions supplémentaires sur RG1, 2,5 s

Un essai par ligne. À 104 personnages, le P99 des intervalles était d’environ 116,67 ms. L’essai long suivant s’est interrompu à 50,1 °C dans la zone thermique, avant la fin prévue et sans marqueur de pause. L’interruption est conservée sans calcul de FPS sur 15 s. Ces températures décrivent uniquement les conditions d’arrêt de l’expérience.

| Effectif | Triangles | FPS | Min |
| ---: | ---: | ---: | ---: |
| 40 | 508 840 | 59,2 | 58 |
| 44 | 559 724 | 58,8 | 57 |
| 48 | 610 608 | 57,6 | 55 |
| 52 | 661 492 | 54,4 | 53 |
| 56 | 712 376 | 48,8 | 47 |
| 80 | 1 017 680 | 38,0 | 37 |
| 96 | 1 221 216 | 34,4 | 34 |
| 104 | 1 322 984 | 31,6 | 30 |

**Autres charges sur RG1.** À hauteur fixe de 62 px, les essais courts à 40 / 48 personnages ont donné 59,6 / 56,0 FPS. Avec 4 / 8 composants `model` distincts, ils ont donné 58,4 / 56,8 FPS, avec des tailles projetées différentes. Dans la même série, un personnage de 203 536 triangles chargé par URI de données a atteint 59,93 FPS sur un tour. Ce témoin reste séparé de la série binaire ultérieure.

**Squelettes de Misa sur RG1 uniquement.** Chaque personnage a 1 000 triangles et 27 articulations. Les squelettes individuels sont synchronisés. Pour Jog de face, les essais courts à 1 et 8 personnages ont tous deux donné 59,2 FPS. JogTurn ajoute un tour toutes les 2,5 s. Les essais de 15 s à 8 et 32 personnages, un par cas, ont donné 59,87 et 59,67 FPS. Les images confirment le mouvement sans permettre de compter les mises à jour des articulations.

## Ink Web sur ordinateur, import et tour complet

Sous Chromium avec WebGPU et Metal, le test du système de fichiers virtuel (VFS) du projet vérifie trois angles et les appels de dessin indexé. Une page temporaire distincte lit directement les GLB, avec des essais courts de 1,85 s et des essais de 16,8 s couvrant un tour. Le tableau donne les plus grands modèles ayant terminé l’essai long dans chaque format. Le nombre d’images relues sert uniquement à vérifier le rendu.

| Format | Tour complet | Obstacle suivant |
| --- | ---: | --- |
| Complet | 600 000 | À 800 000, exception avant le premier dessin via le VFS |
| Compact | 800 000 | À 1 000 000, exception avant le premier dessin via le VFS |
| Découpé | 1 200 000 | À 1 333 333, rendu bref uniquement, essai long interrompu par la protection mémoire |

À 1 333 333 triangles, la protection mémoire de l’ordinateur a interrompu l’essai long après le signal de fermeture, avant la confirmation de libération des ressources. Les deux fichiers découpés à 1 333 333 triangles (3 999 999 indices) et 1 333 334 triangles (4 000 002 indices) ont 16 primitives. Le second a dépassé le budget géométrique de cette voie de chargement via le VFS. La limite matérielle reste inconnue. Avec les URI de données, les deux formats à une primitive ont donné une image à 400 000 triangles et une exception après réception, avant le premier dessin, à 600 000. [Essais chronométrés et interruptions sur ordinateur](rg-native/ink-web.csv)

### Réduire hors ligne un modèle de deux millions de triangles

La subdivision linéaire du maillage de 12 721 triangles a produit le modèle source sans ajouter de détails sculptés. Après le montage, une exception est survenue avant le premier `drawIndexed` du modèle. La validation des accesseurs a rejeté la version compacte. La version découpée en 32 primitives n’a produit aucune image non plus. Aucune des trois n’a été envoyée aux lunettes. La subdivision inverse de cette topologie connue (`reduced`) a donné **59,73 FPS à 200 000 triangles et 59,53 FPS à 12 721**, avec un essai de 15 s sur RG1 par modèle.

| Triangles | GLB (octets) | AIX test (octets) |
| ---: | ---: | ---: |
| 2 000 000 | 57 774 956 | 33 770 729 |
| 200 000 | 7 208 476 | 4 416 587 |
| 12 721 | 1 763 504 | 1 618 448 |

La [comparaison hors ligne sur CPU sous huit angles](rg-native/silhouettes.csv) utilise une projection orthographique de 480 × 316 et 4 × 4 échantillons par pixel. Pour les deux réductions, le rapport intersection sur union des silhouettes par rapport à la source vaut 1. L’écart maximal par canal est de 1 niveau sur une échelle de 0 à 255. Seules la surface et la texture émissive de cet exemple sont comparées. D’autres maillages peuvent perdre des détails. Aucun niveau de détail automatique (LOD) n’a été observé. Sur 41 paquets de test locaux, seul celui de 12 721 triangles fait moins de 2 MiB, simple repère de taille. La relecture des paquets et le chargement temporaire laissent à vérifier l’installation d’un AIX officiel et son acceptation par la plateforme.

## Vérifier votre propre modèle

1. Préparez une version légère et une version cible d’un GLB autonome, opaque et autorisé. Gardez le même cadrage, les mêmes lumières, textures, vitesse et occupation de l’écran. Depuis la racine des sources actuelles, utilisez Node.js 22 ou 24. Remplacez `actor.glb` par votre fichier et choisissez un nouveau dossier pour `my-preview`.

```sh
node tools/glb-audit.mjs actor.glb
node tools/ink.mjs my-preview model --host=0.22.1 --glb=actor.glb --paused
```

2. Vérifiez le nombre de triangles, les primitives, les matériaux et les animations. La compilation doit indiquer `native` pour `renderer`. L’audit compte les triangles des définitions de maillages. Comptez séparément les nœuds qui les réutilisent. Le projet local démarre en pause. Incluez votre propre animation de rotation et appuyez sur Entrée pour la lire. La mise en page par défaut diffère de celle du test. Voir le [rendu natif](../docs/NATIVE-INK.fr.md), l’[import de modèles](../docs/HYPER3D.fr.md) et le [guide du moteur](../docs/ENGINE.fr.md).
3. Contrôlez la première image visible, le mouvement et l’immobilité en pause. Alternez les versions sur les lunettes visées. Distinguez la première ouverture, la réutilisation de page et les modes d’enregistrement. Commencez par un essai court. Si les marges thermiques et mémoire le permettent, répétez chaque mouvement complet au moins deux fois, puis testez sur la durée d’utilisation prévue. Arrêtez en cas d’écran vide, de rendu de secours, de surchauffe ou de manque de mémoire. Conservez les échecs et mesurez la consommation séparément.

## Vérifier les chiffres

Le premier contrôle préalable de la série individuelle n’a fourni aucune mesure sur les lunettes. Les essais suivants et la série distincte de scènes partagées ont permis de recalculer 72 fenêtres valides en rendu natif. La série individuelle en compte 24. Celle des scènes partagées, témoins et squelettes compris, en compte 45 sur RG1 et 3 sur RG2. Le témoin en rendu logiciel est exclu.

- **Horodatage.** Alignez le début de la rotation avec la médiane des écarts entre l’heure système et le temps depuis le démarrage du même essai. Sur l’unique calque visible visé dans SurfaceFlinger, prenez la colonne de présentation effective. Écartez les valeurs nulles, en attente ou répétées. Vérifiez le recouvrement continu des relevés, la couverture de toute la fenêtre et le marqueur de pause. Comptez de 0,9 à 3,4 s ou de 1,3 à 16,3 s après le départ, début inclus et fin exclue.
- **Calculs.** Filtrez sur `valid_windows=1` et divisez `presents` par `window_s`. Faites glisser `min_1s` par pas de 10 ms. Le P99 suit la méthode du rang le plus proche sur les intervalles consécutifs de la fenêtre. Les comptes comme `gt50_ms` utilisent les seuils stricts avant arrondi. La charge CPU de l’hôte se mesure entre le premier et le dernier relevé pendant la lecture pour les essais courts, dans la fenêtre stable pour les longs. Le temps utilisateur et noyau à 100 ticks/s donne 100 % par cœur sur `cpu_span_s`. Pour un modèle, les extrêmes du RSS et de la mémoire disponible sont échantillonnés du début du test de chargement à la pause. La mémoire et le taux d’occupation du GPU restent inconnus.
- **Périmètre.** Une ligne par fenêtre ou tentative, avec la durée prévue dans `window_s`. Une case vide indique une donnée absente. Dans `models.csv`, une ligne représente un fichier. `vfs_results` et `uri_results` comptent les résultats indiqués, hors interruptions et erreurs de contrôle, comptées à part. `ink-web.csv` couvre les essais chronométrés par fichier. `planned_spin_ms` donne la durée prévue et `valid_runs` signale un essai complet. Lancez `node tools/report-index.mjs --check` pour vérifier les empreintes des pièces jointes publiques. Les moyennes se recalculent à partir des agrégats. Les journaux image par image, modèles et images restent privés.
