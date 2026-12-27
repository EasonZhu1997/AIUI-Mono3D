<!-- mono3d-report {"date":"2026-12-21","version":"Canvas Boost 0.4.0，应用版本未记录","revision":"未记录","device":"Rokid RG","host":"未记录","clock":"SurfaceFlinger 去重呈现","conditions":"静置 90 秒，语音开启，未录屏","summary":"平均 48.73 FPS，6 次间隔超过 35 ms","reproduced":"未复测","files":[]} -->

# Misa Live Mesh sur les lunettes RG

[简体中文](rg-live-mesh.md) · [English](rg-live-mesh.en.md) · [日本語](rg-live-mesh.ja.md) · **Français** · [JSON](rg-live-mesh.json)

Le 21 décembre 2026, une paire de Rokid RG immobile a exécuté un échauffement de 90 secondes avec suivi de l’orientation et guidage vocal. La version optimisée a atteint **48,73 images/s** en moyenne et au moins **44 présentations** dans chacune des 90 tranches. Six intervalles ont dépassé 35 ms, avec un maximum de 50 ms. Les rotations de tête réelles et le port prolongé restent à tester.

![Présentations par seconde pendant 90 s. Vert pour la version optimisée, orange pour la référence, pointillés à 40 images/s.](rg-live-mesh.svg)

## Échauffement complet

| Échauffement | Moyenne (images/s) | Min/s | P95 ms | Max ms | Intervalles > 35 ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Référence | 20,69 | 19 | 66,67 | 116,67 | 1172 |
| Optimisé | 48,73 | 44 | 33,33 | 50,00 | 6 |
| Trois captures | 48,70 | 43 | 33,33 | 50,00 | 5 |

| Exercice | Référence (images/s) | Optimisé (images/s) | Avec captures (images/s) |
| --- | ---: | ---: | ---: |
| Cercles d’épaules | 22,12 | 48,69 | 48,73 |
| Rotation du buste | 20,01 | 49,53 | 49,49 |
| Montée sur pointes | 19,97 | 47,95 | 47,89 |

Les deux versions recalculent la géométrie 3D à chaque image. La référence utilisait 2 122 triangles et une minuterie. La nouvelle version en utilise 1 765, plus 48 pour la barre pendant les montées sur pointes. Elle regroupe les articulations solidaires, traite deux pixels voisins par itération et utilise le double tampon de [Canvas Boost](../vendor/canvas-boost/). Les tampons transmettent des images successives à l’écran. Chaque cycle est recalculé. Le gain de **135,5 %** englobe toutes ces modifications. On ne peut pas l’attribuer à une seule.

L’application instrumentée fonctionnait en 480 × 352 à 60 Hz. Les trois essais se sont déroulés sans enregistrement vidéo. Le troisième comportait une capture ADB par exercice. Les tableaux concernent l’application complète. La [démo publique](../examples/characters/misa-live/README.fr.md) reprend le même noyau avec une interface simplifiée et des consignes écrites.

## Effet du seul maillage

| Mouvement isolé | 4 062 triangles FPS | 1 765 triangles FPS | Gain | Pose et projection (ms/image) | Rastérisation (ms/image) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Jog | 36,34 | 48,39 | +33,1 % | 4,47 → 2,30 | 18,75 → 14,02 |
| Open | 36,03 | 48,19 | +33,7 % | 4,47 → 2,29 | 18,84 → 14,00 |

Les deux variantes conservent les 26 articulations, les poses, la projection, l’éclairage, la rastérisation et le double tampon, sans barre ni interface. L’ordre était Jog original, Jog réduit, Open réduit et Open original, puis l’inverse. Chaque bloc de 9 secondes fournit les 7 secondes centrales. Les valeurs moyennent deux fenêtres par condition. Les gains sont calculés avant arrondi. La pose inclut le décodage des articulations, la projection et l’éclairage. La rastérisation inclut la remise à zéro et le test de profondeur. Aucun doublon consécutif dans les huit blocs.

## Vérifier et reproduire

ADB lit les horodatages de présentation de la couche SurfaceFlinger `#0`. Après suppression des valeurs invalides et des doublons, divisez le nombre de présentations moins un par les secondes écoulées entre la première et la dernière. La mesure globale va du début du premier exercice à la fin, hors étalonnage et écran cardiaque. La dernière tranche absorbe le petit écart à 90 secondes. Les fenêtres de 30 secondes partent des marqueurs individuels et peuvent inclure deux fois ou omettre une image à la frontière.

Dans le [JSON](rg-live-mesh.json), `firstNs` indique la première présentation relative, `intervalsNs` les intervalles suivants et `per` les comptes par seconde. `drawn` et `submitted` couvrent les 9 secondes entières. À la racine, lancez `node --test tools/live-mesh.test.mjs` pour recalculer les résultats. Consultez le [projet de comparaison](../examples/characters/misa-live/README.fr.md#comparer-les-maillages) et les [essais de présentation](rg-realtime.fr.md).
