# Panneau de statistiques et mesure du surcoût

[中文](GYM-STATS.md) · [English](GYM-STATS.en.md) · [日本語](GYM-STATS.ja.md) · Français

Le panneau est masqué par défaut. Ajoutez `#mono3d-stats` à la fin de l’URL locale de la salle de sport et rechargez la page. Retirez le fragment et rechargez pour le masquer. Pendant la lecture, le panneau se met à jour à l’envoi d’une image, au plus une fois toutes les 500 ms. Il signale immédiatement la pause et la reprise. La fréquence cible, le nombre d’envois et la durée du dernier rendu ne donnent pas l’instant d’affichage à l’écran.

Utilisez `#mono3d-stats` pour la lecture habituelle. Avec `#mono3d-performance`, la surface est conservée et la cadence ajustée, avec la mention `dynamic`. La différence entre ces modes ne mesure donc pas le seul coût du panneau. Le taux `hit` porte sur les requêtes avec un indicateur de succès. Le compteur `queries` dénombre les recherches effectives. Sans recherche, le taux correspondant reste indéterminé.

## Lire les mesures

`/s` indique le nombre d’envois réussis par seconde depuis le relevé précédent. `p95` est le 95ᵉ centile du temps de rendu des 60 derniers envois réussis, ou moins au démarrage. `fixed`, `adaptive` et `low power` décrivent la cadence. `hit` indique le taux de succès du cache de rastérisation. `cache` donne le volume actuel et maximal en octets du cache de stockage des mouvements après sélection. `—` indique une mesure indisponible ou sans objet. `errors` compte les erreurs de lecture. Le suffixe indique la dernière phase en échec ou affiche `load` si le chargement du personnage ou du mouvement échoue.

Depuis la racine du dépôt, utilisez Node 22 ou 24 et une copie locale de Chrome ou Chromium. Au besoin, indiquez le chemin de l’exécutable dans `CHROME_BIN`. N’ouvrez que des fichiers locaux de confiance.

```sh
out=$(mktemp -d)
env -u MONO3D_LOCAL_GYM node tools/gym.mjs --html "$out/gym.html"
node tools/demo.mjs --split "$out/dev" --manifest
node tools/check-gym-offline.mjs --single "$out/gym.html" --split "$out/dev" --development .
node tools/offline-smoke.mjs "$out/gym.html" "$out/gym.html#mono3d-stats" "$out/dev/index.html#mono3d-stats"
node tools/check-gym-panel.mjs "$out/gym.html" "$out/dev/index.html" index.html
node tools/gym-stats-bench.mjs "$out/gym.html" --mode live --pairs 12 --frames 90 > "$out/live.json"
node tools/gym-stats-bench.mjs "$out/gym.html" --mode replay --pairs 12 --frames 240 --verify > "$out/replay.json"
```

`check-gym-panel.mjs` utilise une page temporaire et une horloge virtuelle pour passer à la boxe, vérifier le panneau à 360 px et provoquer une erreur de rendu. Chaque page doit signaler exactement une erreur, exclure l’envoi échoué du compteur et réussir le rendu suivant. Les mesures de performance sont séparées et exigent zéro erreur.

Choisissez un nouveau répertoire pour les fichiers séparés. `check-gym-offline.mjs` compare les octets avec une nouvelle compilation sans modifier les fichiers fournis. Pour le fichier français autonome, ajoutez `--lang fr`. En cas d’écart, conservez l’original et recréez tous les fichiers dans un nouveau répertoire à partir de la même révision.

Les deux modes fonctionnent hors ligne. L’ordre alterne entre masqué→visible et visible→masqué, avec 24 envois de préchauffage à chaque essai. Séparez le démarrage `firstUploadMs` du régime stable `mainThreadMsPerSubmit`. Le mode `live` utilise le temps réel. Le mode `replay` rejoue les mêmes poses avec une horloge virtuelle et vérifie les rappels, les empreintes des pixels et les entrées 3DoF simulées. L’option `--verify` contrôle aussi la pause et les écritures redondantes. La borne haute de l’intervalle à 95 % des écarts appariés et les deux médianes par ordre doivent toutes être inférieures à 1 % pour valider une mesure. Voir [les résultats et leur incertitude](../reports/gym-stats.md).

Si la page reste vide ou le panneau manque, vérifiez le fichier, le fragment et les erreurs du test de démarrage. En cas d’échec de la relecture, examinez le premier écart de compteur, de pixels ou d’état. Si l’intervalle chevauche 1 %, réduisez la charge de fond et augmentez le nombre de paires en gardant un nombre pair. Pour revenir en arrière, restaurez le dernier [modèle de page](../examples/characters/misa-gym/viewer.html.in) validé, lancez `npm run demo` et `npm run check:offline` dans la copie d’intégration, puis répétez le test de démarrage.

[Mesures et protocole de reproduction](../reports/gym-stats-1121170.md)

## Mesurer séparément la mise en page et le bruit

Réutilisez la page publique ci-dessus. Exécutez les commandes en série. La première trace la mise en page et la peinture dans Chrome en temps réel. Les intervalles de peinture imbriqués sont réunis par fil. Les mises à jour regroupées avec le reste de la page peuvent échapper au décompte du seul panneau. Cette trace ne participe pas au test de 1 %.

```sh
node tools/gym-stats-trace.mjs "$out/gym.html" > "$out/renderer.json"
node tools/gym-stats-control.mjs "$out/gym.html" "$out/pilot"
```

L’essai comprend 8 paires par groupe, avec 240 soumissions par côté en relecture et 90 en temps réel. Le groupe `active` alterne panneau désactivé et activé. Dans `noise`, les deux côtés restent désactivés et `on` sert de repère d’ordre. Les sondes sont identiques. Conservez les mesures brutes et les échecs de `observations.jsonl`. Dans `summary.json`, consultez la médiane appariée, l’intervalle bilatéral, les deux ordres et P05/P95 de `mainThreadMsPerSubmit`. Ne soustrayez pas le bruit. Un intervalle de bruit qui franchit le seuil ou une forte charge ne permet pas de conclure. Au calme, lancez `node tools/gym-stats-control.mjs "$out/gym.html" "$out/confirm" --confirm` pour 40 paires par groupe, 450 soumissions en relecture et 90 en temps réel. Préférez des charges à 1 et 5 minutes inférieures ou égales au nombre de processeurs logiques.

Pour la page de développement, lancez `node tools/gym-stats-control.mjs index.html "$out/dev-pilot"`. Les rapports de comparaison, de contrôle et de trace conservent le condensat de la page dans `sha256` et listent les fichiers dans `files`. Le champ `inputSha256` couvre le manifeste régénéré des sept fichiers de développement ou des quatre anciens fichiers séparés. Il garde la valeur initiale pour un fichier unique. L’identité des fichiers est vérifiée avant et après chaque mesure et leur contenu au début et à la fin de la série. Tout fichier manquant ou remplacé interrompt le test. Ne regroupez pas des entrées différentes.
