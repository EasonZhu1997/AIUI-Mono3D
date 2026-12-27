<!-- mono3d-report {"date":"未记录","version":"未记录","revision":"未记录","device":"Rokid RG","host":"未记录","clock":"SurfaceFlinger 去重呈现及视频时间戳","conditions":"四款跑者，含系统录屏","summary":"沿用动作，分别比较呈现、录屏和 CPU","reproduced":"未复测","files":[]} -->

# Dessiner des personnages lisibles sur RG

[简体中文](rg-style-guide.md) · [English](rg-style-guide.en.md) · [日本語](rg-style-guide.ja.md) · **Français** · [Accueil](../README.fr.md#choisir-un-style) · [Mesures par seconde](rg-styles/results.json)

Partez du geste. Les quatre personnages partagent un cycle de course. Assombrissez les membres éloignés, détourez le bras proche et éclairez paumes et pointes des pieds. La main reste alors lisible devant la poitrine. Une tête différente suffit à donner une identité à chaque personnage sur le même corps.

## Choisir une silhouette

| Coach | Compagnon d’entraînement |
| :--- | :--- |
| ![Misa lève le genou](rg-styles/misa.png) | ![Singe courant de profil](rg-styles/monkey.png) |
| **Misa.** Lunettes rondes, sourire et barbe courte identifient le coach. Réservez les points lumineux aux mains et aux chaussures pour les montées de genoux. | **Singe.** Faites dépasser les oreilles rondes et gardez la zone claire du visage autour des lunettes, même si les poils disparaissent à petite taille. |

| Guide de science-fiction | Personnage expressif |
| :--- | :--- |
| ![Casque et antenne](rg-styles/space.png) | ![Tianyi au visage sérieux](rg-styles/tianyi.png) |
| **Cosmonaute.** Deux yeux clairs sur une visière sombre et une antenne courte rompent le contour circulaire. Orientez la visière pour indiquer un virage. | **Tianyi.** Une raie de côté, des yeux horizontaux et une bouche tombante suggèrent le sérieux. Jouez sur les sourcils et la bouche pour changer d’expression. |

Les images montrent une fenêtre de 480 × 352 issue d’enregistrements ordinaires. La lumière ambiante modifie le contraste à travers les verres.

## Dessiner un bras

1. Calculez en 3D l’épaule, le coude, le poignet et les articulations des jambes. Après projection, la profondeur du poignet et du pied indique le côté proche. Dessinez les membres éloignés, puis le torse et enfin le bras proche.
2. À 480 × 352, utilisez 22 px sombres pour les membres éloignés et 53 px en demi-teinte pour le torse. Repassez sur le même tracé du bras proche avec un trait clair de 17 px sur un fond sombre de 23 px pour garder 3 px de contour de chaque côté.
3. Éclairez mains et pieds. Vérifiez la lisibilité en pause, de profil, bras devant le torse et jambes croisées. Pour les doigts ou les occultations précises, essayez les [triangles](../lib/mono3d.js).

Passez les projections de l’épaule, du coude et du poignet sous forme de trois paires `[x, y]` à l’écran.

```js
function drawNearArm(ctx, shoulder, elbow, wrist) {
  ctx.save()
  ctx.lineCap = ctx.lineJoin = 'round'
  ctx.beginPath()
  ctx.moveTo(shoulder[0], shoulder[1])
  ctx.lineTo(elbow[0], elbow[1])
  ctx.lineTo(wrist[0], wrist[1])
  ctx.strokeStyle = '#0b5529'
  ctx.lineWidth = 23
  ctx.stroke()
  ctx.strokeStyle = '#20b859'
  ctx.lineWidth = 17
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(wrist[0], wrist[1], 9, 0, 2 * Math.PI)
  ctx.fillStyle = '#bbffd2'
  ctx.fill()
  ctx.restore()
}
```

## Affichage sur les lunettes

Un personnage entier sur fond noir, une paire de RG et une fenêtre de 480 × 352. À chaque `requestAnimationFrame`, le temps écoulé détermine la pose et la caméra, sans plafond supplémentaire à 30 FPS. Chaque ligne reprend la dernière paire d’essais sans puis avec enregistrement Android `screenrecord` à 4 Mbit/s.

| Style | Fenêtre | FPS sans | FPS avec | CPU hôte sans | CPU hôte avec | CPU enregistreur |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Misa | 15 s | 59,80 | 59,53 | 78,81 % | 83,46 % | 19,10 % |
| Singe | 15 s | 59,47 | 59,53 | 77,02 % | 78,37 % | 19,10 % |
| Cosmonaute | 10 s | 59,30 | 59,70 | 77,42 % | 78,96 % | 19,23 % |
| Tianyi | 10 s | 59,50 | 59,30 | 76,43 % | 80,51 % | 19,30 % |

Pendant l’enregistrement, Tianyi descend à 56 images sur une seconde. Les écarts de moyennes sont trop faibles pour classer les quatre styles.

| Style | Min sur 1 s | Intervalle P95 | Intervalles > 25 ms | FPS vidéo |
| --- | ---: | ---: | ---: | ---: |
| Misa | 58 | 16,667 ms | 7 / 15 s | 59,53 |
| Singe | 58 | 16,667 ms | 7 / 15 s | 59,54 |
| Cosmonaute | 59 | 16,667 ms | 3 / 10 s | 59,70 |
| Tianyi | 56 | 16,667 ms | 7 / 10 s | 59,40 |

## Reproduire les mesures

- Chaque essai initial dure 12 s. L’enregistrement inverse l’ordre des personnages. Après déplacement des fonctions de dessin hors de la boucle, Misa et le singe ont été remesurés sur 17 s chacun, toujours dans les deux sens. Écartez la première et la dernière seconde. Les couples initiaux sans et avec enregistrement étaient de 59,50/59,80 pour Misa et 59,80/59,40 pour le singe. La page et la durée ont toutes deux changé.
- Dédoublonnez les horodatages de la couche AIUI active dans SurfaceFlinger. La cadence vaut `(presentFrames - 1) × 10⁹ / firstToLastNs`. Une limite de seconde peut varier d’une image. Un intervalle long ne compte qu’une fois, même s’il couvre plusieurs rafraîchissements.
- Mesurez séparément les soumissions et les horodatages vidéo. Un cœur représente 100 % du CPU. Ces chiffres ne prédisent pas l’autonomie.
- Les [douze séries](rg-styles/results.json) couvrent les quatre styles et les deux reprises. Les huit séries retenues sont marquées `featured`.

Résultats courts pour un seul squelette léger sur Canvas. Testez séparément les maillages complets, voxels, groupes, charges prolongées et captures augmentées avec caméra. [Contribuer](../CONTRIBUTING.fr.md)
