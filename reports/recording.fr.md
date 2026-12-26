<!-- mono3d-report {"date":"2026-12-18","version":"未记录","revision":"未记录","device":"Rokid RG","host":"未记录","clock":"应用提交与视频时间戳","conditions":"系统录屏 4 Mbps，四环陀螺","summary":"96 段描边约 29.8 次绘制/秒，遮挡有差异","reproduced":"未复测","files":[]} -->

# Choisir le rendu pour un enregistrement d’écran

[简体中文](录屏与帧率.md) · [English](recording.en.md) · [日本語](recording.ja.md) · **Français** · [Laboratoire](../README.fr.md#laboratoire-denregistrement)

18 décembre 2026 · Une paire de Rokid RG · Quatre anneaux en rotation · Enregistrement ordinaire

## Que voit-on à l’écran ?

Caméra et animation restent identiques. La première comparaison réduit les triangles en conservant la rastérisation et la soumission du canevas entier. La seconde projette l’axe des anneaux et ajuste l’épaisseur des traits natifs à la profondeur. Les angles sont plus vifs, les reflets moins nombreux et les occultations diffèrent aux croisements. Mettez le [laboratoire](../recording.html) en pause pour comparer.

Ces mesures datent de l’essai initial. Durées et intervalles sont en millisecondes.

| Essai | Charge | Dessins/s | Durée médiane | Durée P95 | FPS vidéo | Intervalle vidéo P95 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Maillage 1 | 6 144 triangles | 6,0 | 157,87 | 175,07 | 18,57 | 92,37 |
| Maillage 2 | 1 536 triangles | 7,3 | 125,75 | 147,25 | 18,90 | 100,45 |
| Maillage 3 | 1 536 triangles | 7,3 | 125,38 | 151,08 | 19,96 | 99,83 |
| Maillage 4 | 6 144 triangles | 6,1 | 152,02 | 172,78 | 18,57 | 96,09 |
| Traits 1 | 1 536 triangles | 7,5 | 125,36 | 133,10 | 20,70 | 100,32 |
| Traits 2 | 96 segments | 29,8 | 10,61 | 11,55 | 29,80 | 47,91 |
| Traits 3 | 96 segments | 29,8 | 10,54 | 11,58 | 30,05 | 47,87 |
| Traits 4 | 1 536 triangles | 7,5 | 123,56 | 137,21 | 20,87 | 97,37 |

Les [relevés bruts](rg-recording.json) donnent les effectifs et intervalles maximaux. Le système peut encoder environ 20 images/s tandis que l’application redessine le modèle seulement sept fois. Vérifiez également les changements de pose.

## Reproduire les mesures

1. Pour le français, générez la copie locale avec `npm run demo:fr -- ../mono3d-fr` puis utilisez `../mono3d-fr/recording.ink`. Pour l’original, ouvrez [recording.ink](../recording.ink) dans le débogueur monopage. L’hôte doit fournir Canvas 2D, WebAssembly, `requestAnimationFrame` et une mémoire linéaire partagée. La page laisse la caméra éteinte. Utilisez l’enregistreur système ou les commandes ci-dessous avec un seul appareil de test.
2. Par défaut, `pathTest=true` enchaîne maillage léger, traits, traits, maillage léger. Pour comparer les maillages, mettez `false` dans le [modèle](../examples/replay.ink.in) et lancez `npm run demo`. Régénérez ensuite la copie française dans un nouveau dossier. Chaque passage dure 10 s à 30 Hz fixes. La rotation dépend du temps écoulé.
3. Lancez l’enregistrement à `MONO3D ready`. Le dessin démarre trois secondes plus tard. Après les quatre passages, consultez les journaux `MONO3D`. Divisez `frames` par 10 pour estimer la cadence. `cost` et `gap` donnent médiane, P95 et maximum en ms. Le coût comprend le dessin et la soumission synchrone. Le chronomètre s’arrête avant la fin de l’encodage.
4. Repérez le début de l’animation dans la vidéo, ici vers 3 s. Les huit secondes centrales allaient de 4 à 12, 14 à 22, 24 à 32 et 34 à 42 s, borne finale exclue. Décalez ces fenêtres selon la vidéo. Divisez le nombre d’intervalles par le délai entre première et dernière image.
5. Notez appareil, rafraîchissement, mode, température initiale ou charge prolongée, fenêtres et anomalies. Vérifiez la vidéo et retirez les données privées avant diffusion.

```sh
adb shell screenrecord --time-limit 44 --size 480x640 --bit-rate 4000000 /sdcard/Movies/mono3d-test.mp4
adb pull /sdcard/Movies/mono3d-test.mp4
node tools/video.mjs mono3d-test.mp4 4 12
```

La dernière commande nécessite ffprobe dans le PATH. La vidéo de 480 × 640 contient le canevas de 480 × 352. La page embarque le moteur et le noyau avec la même rotation sinusoïdale. Ces essais excluent caméra augmentée, latence physique des capteurs, chauffe prolongée et autonomie.

## Enseignements pour les applications animées

- Comptez séparément les soumissions, les poses distinctes et les horodatages vidéo. La caméra peut bouger pendant une posture tenue.
- Utilisez une horloge monotone. Après un retard, dessinez la pose actuelle. Capteurs, cours et son doivent conserver leur propre chronologie.
- Préparez les deux premières poses utiles avant de raffiner les suivantes. Découpez le travail pour rendre la main avant le prochain rappel.
- Un réveil tardif isolé peut être sans conséquence. Le régulateur ralentit après plusieurs surcharges ou doublons et accélère quand il reste du temps et que le mouvement est prêt. Les tests couvrent un retard isolé de 248 ms et des retards répétés.
- Préservez silhouettes, lunettes, appuis au sol et prises. Utilisez les traits pour les membres et un maillage pour le visage ou les occultations précises.
- Dans un essai distinct, le passage de 4 062 à 1 360 triangles a conservé une intersection sur union des silhouettes d’au moins 96,3 % environ sur 1 810 poses. L’enregistrement continu révélait encore des ralentissements et une perte de détail au col. Vérifiez simultanément forme et intervalles.
- Dans une autre application, une séquence de 12,8 s semblait correcte. Une prise de 45 s révélait des poses manquantes à une transition vers 16 s. Joignez une vidéo couvrant plusieurs transitions.
