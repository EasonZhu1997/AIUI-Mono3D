# Prévisualiser un GLB local ou Hyper3D en vert monochrome

[简体中文](HYPER3D.md) · [English](HYPER3D.en.md) · [日本語](HYPER3D.ja.md) · **Français**

La commande `import` accepte les GLB du site Hyper3D, de la CLI, de MCP ou d’un autre exportateur. Seules les commandes API activées expressément sur la machine de développement utilisent le réseau. L’installation courante, les exemples, les tests et les lunettes fonctionnent sans compte Hyper3D, SDK ni clé.

Pour l’import hors ligne, ajoutez `--renderer auto --pack`. Vérifiez `ink` dans `mesh.json`, `aiui.readback` et, si vous choisissez un mouvement, `motion-aiui.readback`. Les modèles opaques utilisent la rotation native et l’animation de squelette choisie. Pour un masque, précisez `--renderer wasm`. [Tableau de migration](NATIVE-INK.fr.md)

**Honey · MASK**  `npm run hyper3d -- import examples/characters/monkey-v3/Honey.glb ../honey-compat --preset character --renderer wasm --clip 0`

## Voir le modèle hors ligne

Utilisez Node.js 22 ou 24 à la racine des sources contenant `tools/glb/hyper3d/`. L’archive de la version v0.21.0 est antérieure à cet outil. Installez une fois les dépendances existantes des outils GLB. Ajoutez `--offline` à l’installation si le cache npm est complet.

Indiquez directement les fichiers ordinaires et évitez les liens symboliques. Conservez les modèles et aperçus privés hors du dépôt. Le reçu doit rester en dehors de toute copie de travail Git, à l’envoi comme à la reprise.

```sh
npm ci --ignore-scripts --prefix tools/glb
npm run hyper3d -- --help
npm run hyper3d -- sample surveyor.glb
npm run hyper3d -- import surveyor.glb robot --preset prop
```

Ouvrez directement `robot/preview.html`. Un tour dure dix secondes. Utilisez la pause ou le curseur pour inspecter un angle. Si la réduction des animations est activée, appuyez sur Play. Mono3D a rendu ce [robot original sous licence MIT](../tools/glb/hyper3d/sample.mjs) de 268 triangles et 504 sommets.

![Robot explorateur tourné de 22,5 degrés](images/hyper3d-surveyor.png)

Choisissez un répertoire neuf. L’original reste intact. `mesh.json` indique les tailles en octets, les empreintes SHA-256 de la source et du maillage, les dimensions initiales, le facteur d’échelle, la luminosité, le nombre réel de triangles et les avertissements. `poster.png` montre la vue ayant le plus de pixels allumés parmi 16 angles.

| `--preset` | Cible locale | Rodin `quality_override` | PolyGen `face_count` par défaut |
| --- | ---: | ---: | ---: |
| `prop` objet, par défaut | 300 | 500 | 300 |
| `character` personnage léger | 750 | 750 | 750 |
| `coach` entraîneur | 1200 | 1200 | 1200 |

Chaque instance et chaque triangle dégénéré comptent. Au-delà de la cible, l’import affiche le total et s’arrête. Réduisez le maillage localement, choisissez PolyGen séparément ou gardez toutes les faces avec `--allow-over` pour inspection. Aucune simplification ni aucun envoi automatique. Limites absolues de 10 000 triangles et 65 536 sommets.

## Squelette et animation

```sh
npm run bake:glb -- examples/characters/monkey-v3/Honey.glb --list
npm run hyper3d -- import examples/characters/monkey-v3/Honey.glb honey --preset character --clip 0
npm run hyper3d -- import examples/characters/misa-360/Misa.glb misa --preset coach --clip 0
```

En présence d’un squelette ou d’une animation, choisissez `--rest` pour la pose par défaut ou `--clip N` pour un clip numéroté à partir de zéro. Un squelette seul ne crée aucun mouvement. `preview.html` et `aiui/` montrent toujours la pose par défaut en rotation.

`--clip` produit aussi `motion.html`, `motion.png`, `motion.m3s` et `motion-aiui/`. [L’outil de précalcul](../tools/glb/scene.mjs) applique translation, rotation, échelle et jusqu’à quatre influences par sommet. La lecture à caméra fixe utilise 24 images/s, au moins deux images et au plus 30 secondes. Les clips sans changement visible sont refusés. La caméra reste fixe pendant la lecture et le transfert automatique vers `misa28` est indisponible.

- Fournissez une scène GLB 2.0 avec un seul bloc BIN intégré, au plus 64 Mio au total et 8 Mio de JSON. Les triangles sont consécutifs ou indexés sur 8, 16 ou 32 bits non signés. Décompressez Draco, meshopt et KTX2, développez les instances et intégrez les fichiers externes. Cet import refuse les accesseurs épars et les cibles de morphing. Essayez `bake:glb` séparément pour le morphing.
- `mesh.bin` applique les transformations en coordonnées monde, dans un repère direct avec Y vers le haut. Il corrige l’ordre des sommets après réflexion, centre les positions référencées et ramène le côté le plus long à 1. Lisez les `vertices × 16` premiers octets en Float32 petit-boutiste pour XYZ et l’intensité du vert, puis `faces × 3` indices Uint16 petit-boutistes. [Le rendu](../examples/glb-preview/turntable.js) utilise la luminance des matériaux et des sommets, avec des normales pondérées par la surface.
- Le maillage stocke une luminosité opaque par sommet. Avec texture de base ou découpe alpha, la rotation est précalculée dans `orbit.m3s` à 16 images/s. Utilisez UV0 et jusqu’à huit textures PNG/JPEG intégrées de 16 MP chacune au maximum. La transparence utilise un seuil. Le PBR complet, la répétition des textures et la fusion alpha ne sont pas reproduits. Chaque séquence est limitée à 16 Mio.

## Recréer et vérifier le projet Ink

`robot/aiui/` est la racine du projet. Conservez `.aix/agent-id` avec `agent.json`. Chaque import crée une identité distincte. Pour une animation, utilisez `motion-aiui/`. Les deux dernières commandes nécessitent la CLI AIX officielle 1.0.0 et un nouveau nom de sortie.

```sh
npm run test:hyper3d
node tools/offline-smoke.mjs robot/preview.html honey/motion.html
node skills/aiui-mono3d/scripts/check-page.mjs robot/aiui/pages/index/index.ink stage
aix check robot/aiui --format json
aix pack robot/aiui -o robot.aix
```

Le projet cible Ink `>=0.20.0`. Le navigateur, le Canvas simulé et le contrôle du paquet ne suffisent pas à évaluer l’affichage, les performances et la consommation sur les lunettes. Les tests de l’API utilisent des réponses simulées.

## API v2 facultative

Ces exemples affichent uniquement un aperçu expurgé de la requête, sans lire les fichiers à envoyer. `--silent` évite que npm réaffiche les arguments. L’historique du terminal peut conserver le texte et les noms de fichiers. N’y saisissez aucune clé ni URL signée.

```sh
npm --silent run hyper3d -- generate --prompt "small survey robot" --preset prop
npm --silent run hyper3d -- generate --image front.png --image side.jpg --preset character --tier Gen-2.5-Low
npm --silent run hyper3d -- polygen --model surveyor.glb --faces 300
npm --silent run hyper3d -- rig --model person.glb --preset coach --animation human_000017
```

- [Accès](https://docs.hyper3d.ai/zh/get-started/quick-start) et [Gen-2.5](https://docs.hyper3d.ai/zh/api-specification/rodin-gen2-5). Le palier par défaut est explicitement `Gen-2.5-Extreme-Low`. Basic accepte aussi `Gen-2.5-Low`. Les autres paliers demandent Full. Utilisez un texte de 1024 caractères maximum ou 1 à 5 images PNG/JPEG/WebP. La géométrie demandée est en triangles `Raw`, au format `glb`, sans nouvelle texture.
- [PolyGen](https://docs.hyper3d.ai/zh/api-specification/polygen) demande Full et accepte `--faces` de 200 à 10 000. Choisissez `--model` (GLB sans transfert de textures), `--asset UUID` (Gen-2/2.5 terminé), du texte ou des images. Pour réutiliser le résultat d’un envoi de fichier, téléchargez-le puis passez-le à `--model`.
- [La création du squelette](https://docs.hyper3d.ai/zh/api-specification/rigging) accepte Basic et Full. `rig` utilise `human` et `core` avec un GLB ou une tâche Rodin vous appartenant. Choisissez un préréglage `human_…` compatible ou omettez-le pour obtenir le squelette seul. Préparez les autres squelettes et mouvements dans les outils officiels. Une animation personnalisée doit déjà correspondre au squelette.
- Acceptez explicitement l’envoi et la facturation avant de définir `RODIN_API_KEY` dans l’environnement de développement. Ajoutez `--online --confirm-charge --job "$HOME/one.rodin-job.json"` à une seule commande. Utilisez un nouveau fichier hors Git. Limitez l’envoi à 64 Mio au total. Le reçu privé de mode 0600 contient la clé de suivi. Ne le partagez jamais. En cas de reçu vide, consultez le tableau de bord avant toute autre soumission. Aucun nouvel envoi automatique.

Pour reprendre, utilisez le même reçu ou un JSON privé avec le `uuid` de premier niveau et `jobs.subscription_key` de la soumission v2 initiale. Conservez `jobs.uuids` si disponible. Excluez clé API et URL. Seul `--online` active le réseau.

```sh
npm --silent run hyper3d -- status --job "$HOME/one.rodin-job.json" --online
npm --silent run hyper3d -- download --job "$HOME/one.rodin-job.json" --online --out received --timeout 300
```

La [vérification](https://docs.hyper3d.ai/zh/api-specification/check-status) commence après cinq secondes. `status` interroge une fois. `download` espace les requêtes et respecte `Retry-After`. Une tâche échouée, une liste vide, un statut inconnu ou une [erreur dans le corps](https://docs.hyper3d.ai/zh/api-specification/errors), même en HTTP 201, arrête l’opération. Le [téléchargement](https://docs.hyper3d.ai/zh/api-specification/download-results) utilise le UUID de premier niveau seulement quand tous les états valent Done. Après expiration du délai, réutilisez le reçu. Choisissez `--file NAME.glb` si plusieurs GLB sont proposés.

Seuls les domaines HTTPS Hyper3D et leurs sous-domaines sont autorisés par défaut. `--cdn-host` accepte un nom d’hôte exact de confiance sous `amazonaws.com`, `cloudfront.net` ou `aliyuncs.com`. Les redirections sont refusées et le fichier est demandé sans jeton Bearer. Pour une autre origine, passez par le site officiel. `received/source.glb` reste intact. Si `received/preview/` échoue à cause du budget ou du choix du clip, relancez `import` sur le fichier local.

## Outils officiels existants

Avec la [CLI officielle](https://docs.hyper3d.ai/zh/get-started/use-cli), vérifiez `hyper3d auth status`. Une fois la facturation acceptée, utilisez `hyper3d generate --prompt "small robot" --format glb`, puis `hyper3d poll "$ID" --timeout 300` et `hyper3d result "$ID"`. Gardez les liens confidentiels. L’identifiant de génération officiel est distinct du reçu local.

Dans un espace [MCP HTTP](https://docs.hyper3d.ai/zh/get-started/use-mcp) déjà autorisé, demandez d’abord `rodin_list_animation_presets`. Approuvez séparément le coût, demandez une seule soumission, suivez le même identifiant et enregistrez le GLB. Mono3D ne configure pas MCP. Dans les deux cas, utilisez `npm run hyper3d -- import model.glb my-view --preset character` avec `--rest` ou `--clip 0` si nécessaire. Vérifiez les droits d’envoi et de redistribution.
