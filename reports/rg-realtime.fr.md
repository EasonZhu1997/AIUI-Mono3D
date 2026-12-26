<!-- mono3d-report {"date":"未记录","version":"Mono3D 0.14.0 / Canvas Boost 0.4.0","revision":"2d0c81a","device":"Rokid RG","host":"Android 12","clock":"SurfaceFlinger 去重呈现","conditions":"静置，原生与双缓冲开关，未录屏","summary":"双缓冲收益随场景和阶段变化","reproduced":"未复测","files":[]} -->

# Quel gain avec le double tampon en 3D temps réel ?

[简体中文](rg-realtime.md) · [English](rg-realtime.en.md) · [日本語](rg-realtime.ja.md) · **Français** · [JSON](rg-realtime.json)

**Pour isoler l’effet du double tampon dans Canvas Boost, comparez les colonnes « Avec » et « Sans ».** La dernière colonne prend le Canvas natif de Mono3D comme référence. Un pic de quelques secondes ne prédit pas la cadence soutenue.

| Scène | Natif (FPS) | Sans (FPS) | Avec (FPS) | Avec − sans | Écart sans tampon | Écart au natif |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Cheval | 4,01 | 3,93 | 4,18 | +0,26 | +6,5 % | +4,2 % |
| Misa Jog | 20,76 | 20,66 | 19,67 | -0,99 | -4,8 % | -5,2 % |
| Misa Open | 19,55 | 18,40 | 18,84 | +0,44 | +2,4 % | -3,6 % |

Une paire de RG immobile sous Android 12, écran vert monochrome de 480 × 352 à 60 Hz, sans enregistrement. Misa utilise 4 062 triangles, 26 articulations et une caméra fixe. À chaque image, le temps écoulé détermine la pose du squelette. Le moteur transforme les sommets, projette et calcule la lumière et la profondeur. Le cheval de 53 080 triangles utilise un échantillonnage 1× et une caméra oscillante. Chaque mode recalcule le maillage, sans images de poses, séquence ni reprojection. L’avion de Chuzhao3D et son cache de matériaux sont exclus.

- En mode natif, un seul rappel dessine à l’écran puis appelle `flush`.
- Les modes `direct` et `buffered` utilisent Canvas Boost. Le second alterne deux canevas hors écran avec une image en attente. Toutes les fenêtres avec tampon ont utilisé `pattern` sans repli. Un débit supérieur ne prouve pas que la latence diminue.
- Pour le cheval avec double tampon, la déformation coûte environ 80 ms par image, la projection et le dessin 138 ms, la finition 8 ms et la copie sur le canevas 0,9 ms avant présentation. Le maillage domine le coût. Les réglages par défaut restent inchangés.

## Ordre tournant

| Scène | Natif (FPS) | Sans (FPS) | Avec (FPS) | Avec − sans | Écart sans tampon | Écart au natif |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Misa Jog · 1 | 24,37 | 24,14 | 19,83 | -4,31 | -17,9 % | -18,6 % |
| Misa Jog · 2 | 18,89 | 18,86 | 19,66 | +0,81 | +4,3 % | +4,1 % |
| Misa Jog · 3 | 19,03 | 18,98 | 19,53 | +0,54 | +2,9 % | +2,6 % |
| Misa Open · 1 | 24,07 | 20,81 | 18,85 | -1,96 | -9,4 % | -21,7 % |
| Misa Open · 2 | 17,21 | 17,13 | 18,82 | +1,69 | +9,9 % | +9,3 % |
| Misa Open · 3 | 17,36 | 17,26 | 18,86 | +1,60 | +9,3 % | +8,6 % |

Au premier tour de Jog, les deux fenêtres sans tampon donnent 29,70 et 18,59 FPS. Avec tampon, elles restent proches de 20. Les tours 2 et 3 gagnent environ 0,81 et 0,54 FPS. Le changement au premier tour peut inverser la comparaison globale. La moyenne négative ne permet donc pas d’en attribuer la cause au double tampon.

Misa enchaîne trois tours de 36 s. Les modes natif, direct et double tampon correspondent à 0, 1 et 2. Les ordres sont `012210`, `120021` et `201102`. L’horloge repart à chaque bloc. La fenêtre [0,5 s, 5,5 s[ couvre deux boucles, soit 30 s mesurées par mode au total. Pour le cheval, un tour `012210` utilise des blocs de 12 s et la fenêtre [3 s, 11 s[, soit deux balayages. Caméra et mouvement suivent le temps écoulé.

ADB relève les présentations distinctes de la couche SurfaceFlinger `#0`. Divisez le nombre d’intervalles par le temps entre première et dernière présentation. Faites la moyenne arithmétique des fenêtres de même durée. Les pourcentages sont calculés avant arrondi. Dans le JSON, `elapsedNs` couvre la première à la dernière présentation, `per` compte les images par seconde et `fullBlock` porte sur les blocs entiers. Dessin et présentation peuvent chevaucher une limite. Un seul appareil ne permet pas d’établir la cause des variations. Les rotations réelles de tête restent à tester.

Sur les 72 dernières secondes (tours 2 et 3), Jog passe de 18,92 à 19,59 FPS (+3,6 %) et Open de 17,19 à 18,84 (+9,6 %). Le premier tableau inclut également le tour 1.

## Vérification sur des blocs plus longs

| Scène | Natif (FPS) | Sans (FPS) | Avec (FPS) | Avec − sans | Écart sans tampon | Écart au natif |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Misa Jog · I | 24,24 | 24,21 | 27,86 | +3,66 | +15,1 % | +15,0 % |
| Misa Open · I | 29,65 | 29,30 | 35,22 | +5,92 | +20,2 % | +18,8 % |
| Misa Jog · II | 23,96 | 25,60 | 35,87 | +10,27 | +40,1 % | +49,7 % |
| Misa Open · II | 20,63 | 18,39 | 19,61 | +1,22 | +6,6 % | -4,9 % |

Les essais exploratoires retiennent [1 s, 11 s[ sur 12 s. L’essai I alterne avec une autre expérience de sortie du noyau. Les blocs `other` sont exclus. L’essai II utilise le noyau initial. Dans Jog II, la seconde fenêtre directe passe d’environ 30 à 19 FPS après les deux fenêtres avec tampon. L’écart apparent de 40 % inclut cette variation. Les blocs courts en ordre tournant atténuent ce biais.

## Reproduire les mesures

```sh
node tools/rg-realtime.mjs ../rg-jog Jog cycle
node tools/rg-realtime.mjs ../rg-open Open cycle
node tools/rg-realtime.mjs ../rg-horse Horse cycle
```

Avec Node.js 22 ou 24, choisissez des répertoires neufs. Vérifiez et empaquetez les projets avec les outils AIUI, puis exécutez-les sur les lunettes. Le mode `cycle` marque chaque bloc par `RG3D`. Écartez les essais avec `STOP`. Pour isoler un mode, remplacez `cycle` par `native`, `direct` ou `buffered` et lancez `node tools/rg.mjs 10` après stabilisation. Les minuteries de diagnostic par étape ne figurent pas dans cet exemple. Gardez la même scène, le même mode d’enregistrement et la même durée.

[Mono3D 0.14.0](https://github.com/EasonZhu1997/AIUI-Mono3D/tree/2d0c81ac01b3310b0d1cd4dae2ed66aa577cfbf1) · [Steven / AIUI Canvas Boost 0.4.0](https://github.com/1977744311/aiui-canvas-boost/tree/76f830555c98700fcc058bbcfd20c6c12b2ec24b)
