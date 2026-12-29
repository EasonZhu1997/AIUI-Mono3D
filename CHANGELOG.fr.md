# Historique des versions

[简体中文](CHANGELOG.md) · [English](CHANGELOG.en.md) · [日本語](CHANGELOG.ja.md) · **Français** · [Accueil](README.fr.md)

## 0.21.0 · 2026-12-29

- L’application Ink complète de tai-chi peut [reprendre une pause manuelle](docs/PLAYBACK-RECOVERY.md) une seule fois, de face au redémarrage.
- La salle de sport Ink peut reprendre une fois avec [la même version et le même catalogue](docs/PLAYBACK-RECOVERY.md). La lecture adaptative évite de préparer une pose décalée lors du ralentissement. Le [transfert de fragments](docs/asset-handoff.md) et le [cache des premières couches](examples/stage-mesh/MIXED.md) sont facultatifs. Une écriture lente ou un mouvement continu peut en augmenter le coût.
- Si le cube ne peut pas obtenir son canevas, affichez à nouveau la page ou appuyez sur Entrée. La [relecture sur trois axes](examples/interaction-lab/HEAD-REPLAY.md) couvre la sélection par le regard et le changement manuel. Le rendu direct évite les envois en double et retarde l’effacement. Le tai-chi recrée les tampons de transfert invalidés.
- Les versions de diffusion peuvent reprendre [les identifiants de la v0.16.1](docs/RELEASE.fr.md) à profil et langue identiques. Les builds ordinaires gardent des identifiants distincts. Vérifiez les données conservées après installation.
- L’étalonnage 3DoF et la durée du regard utilisent de nouvelles mesures valides. Avec `dwellConfirm:false`, visez puis confirmez manuellement. Les commandes manuelles restent disponibles en cas de perte du suivi.
- [Comparez les envois terminés, les changements de pose et les présentations de la couche](tools/rg-trace/SAME-WINDOW.md) sur un intervalle commun. Les minima par seconde fixe, par pas de 10 ms et par fenêtre glissante exacte restent distincts. Les correspondances temporelles ou les poses manquantes restent inconnues.
- La fermeture d’une scène détache le personnage et les commandes avant tout rappel pendant la désinscription. Les pages de débogage Ink réutilisent les noms de propriétés répétés et respectent la limite de 128 Kio en UTF-8.
- Avant le premier test complet, exécutez `npm run setup:tests`. Le nouveau [test de compatibilité](docs/COMPATIBILITY.md) charge le catalogue de la version v0.16.1 et vérifie les personnages et chaque pose en lecture intégrale et par segments.

## 0.20.0 · 2026-12-27

- Gardez la page de développement avec ses scripts et sa carte de sources. Créez un fichier autonome avec `npm run preview:gym -- ../Misa-Gym.html`. La [chronologie](tools/rg-trace/TIMELINE.md) détaille le coût par seconde. Vérifiez la construction et les interfaces avec `npm run check:release`. Les tendances de performance font l’objet d’un rapport distinct.

## 0.19.0 · 2026-12-27

- Les [scènes interactives](docs/INTERACTION.md) partagent la gestion de l’orientation 3DoF, des touches et de la durée du regard. Changez de séquence avec des marqueurs et enregistrez puis rechargez la scène JSON dans la démo hors ligne. La vue fixe et les commandes manuelles restent disponibles.

## 0.18.0 · 2026-12-27

- La [scène de maillages](examples/stage-mesh/README.md) regroupe les personnages dans Wasm et permet de préparer une variante individuelle. Dans la [démo d’éclairage](examples/shading-lab/README.md), les maillages, segments et tubes partagent le tampon de profondeur. Le cache des échantillons 2× est facultatif. La scène et l’éclairage par défaut restent inchangés.

## 0.17.0 · 2026-12-27

- Ajout d’une limitation facultative de la cadence selon la charge au premier plan, avec reprise par paliers. `PlaybackMetrics` distingue les limitations, les envois et les changements de pose. Les règles d’échantillonnage et de comptage des erreurs restent les mêmes.
- Uniformisation du suivi des ressources, de la récupération de mémoire et de la libération finale. Eye peut suspendre les écritures peu utiles dans le cache et la salle peut éviter les envois redondants. Voir [performances et retour arrière](docs/PERFORMANCE.md).

## 0.16.1 · 2026-12-26

- Vérifier les plages de mémoire partagée, les triangles et les paramètres de projection avant le rendu. Le détourage GLB combine les valeurs alpha du matériau, des sommets et de la texture.
- Corriger les retours en arrière sur les écrans à fréquence élevée et le choix des images aux limites des boucles. Ignorer les rappels des sessions précédentes et mieux gérer les défaillances du cache, des capteurs et du canevas.
- Réutiliser les images encodées lorsque les images clés choisies respectent déjà la limite de recherche. Ajouter une comparaison image par image et vérifier les dépendances et le noyau avant de remplacer les pages de démonstration.

## 0.16.0 · 2026-12-25

- [Salle de sport Misa](examples/characters/misa-gym/README.md) · Choisissez le tai-chi, la boxe, le footing ou la corde à sauter. Changez de tenue ou de point de vue. Le navigateur simule les rotations de tête. Les lunettes peuvent utiliser le capteur d’orientation.
- La lecture suit le temps écoulé et compte séparément les envois à l’écran et les changements de posture. La salle fonctionne hors ligne et peut vérifier des segments de mouvement à la demande. Dans Autres démos, comparez les mêmes images et examinez les intersections. R2 reste la référence et B est expérimental. La cadence et le suivi de tête sur lunettes restent à vérifier.

## 0.15.2 · 2026-12-24

- [Misa Songfeng · Tai-chi en 24 formes](index.html) · Le nouveau logo vert présente un taiji horizontal. La démonstration principale réunit les 24 figures de Misa Songfeng V3 dans une page hors ligne, un projet pour lunettes et un GLB animé.
- Les cinq profils AIX existants restent disponibles. Le générateur reprend les corrections en anglais, en japonais et en français. Le rendu est de 960 × 704 sur le Web et de 480 × 352 sur les lunettes. [Code du modèle](examples/characters/misa-taichi/README.md)
- Les performances de Songfeng sur les lunettes restent à mesurer. Les résultats ci-dessous concernent d’autres exemples.

## 0.15.1 · 2026-12-24

- Mettre à jour le noyau intégré à la démo du cheval et vérifier que son initialisation préserve la mémoire partagée.
- Conserver les commandes habituelles pour les deux modèles Misa. Ajouter la réutilisation des images identiques, le double tampon, le cache R2 à pleine résolution et le masquage des faces occultées pour eye-v3. Comparer B avec R2 au même zoom. B est désactivé par défaut. Utiliser le même identifiant pour le projet et son AIX. [Options et vérification](examples/characters/RENDERING.md)

## 0.15.0 · 2026-12-22

- [Misa 360](examples/characters/misa-360/README.md) · Ajout de Misa sous tous les angles avec 1 000 triangles, un GLB animé, une visionneuse hors ligne, une démo en quatre langues pour lunettes et des tests image par image.

- [Installation avec npm et démarrage de Misa](README.fr.md), documentation en français et génération des démos en français à partir du dépôt. La version npm 0.14.0 conserve ses trois langues d’origine.
- [Échauffement Misa Live Mesh](examples/characters/misa-live/README.fr.md) et comparaison des deux maillages. Les [résultats RG](reports/rg-live-mesh.fr.md) détaillent les intervalles de présentation, les échauffements complets et les essais isolés.
- [Cache spatial Misa 3DoF](examples/dynamic/SPATIAL.md#français), relecture de trajectoire séparée et double tampon facultatif avec Canvas Boost. En cas d’échec de capture, la préparation anticipée s’arrête. [Mesures et protocole RG](reports/rg-comparison.fr.md).
- [Cache local Misa Live](reports/dynamic.fr.md) et [aperçu des transitions](reports/motion.fr.md) avec un modèle de 4 062 triangles, huit mouvements et des mesures sur appareil.
- [Conversion GLB et rendu hybride](reports/hybrid.fr.md) avec images clés adaptatives, préchargement pendant les temps libres et caméra libre en direct.
- [Lecture de séquences à vue fixe](reports/sequence.fr.md) avec 256 couleurs, passage en boucle, accès aux images clés, limites de taille, démo comparative et mesures RG.
- Correction de l’écrasement de 24 octets lors de l’initialisation Wasm. L’empaquetage retire les données inutilisées de l’allocateur. Les tests comparent la mémoire avant et après le chargement.

## 0.14.0 · 2026-12-19

- Amélioration du parcours des triangles et du test de profondeur. À 1×, le moteur écrit directement en RGBA. Mise à jour coordonnée de JavaScript, du noyau Wasm et des exemples hors ligne.
- L’API JavaScript reste stable. Les appels directs à Wasm doivent passer `out` en troisième argument de `begin`. L’ordre des opérations flottantes peut légèrement modifier l’intensité de certains pixels par rapport à la version 0.13.0.
- [Budgets de triangles sur RG](README.fr.md#combien-de-triangles-sur-rg), mesures et limites des essais prolongés.

## 0.13.0 · 2026-12-18

- Projection des segments 3D sur Canvas, tri stable à profondeur égale, rejet derrière la caméra et reflets facultatifs pour anneaux, pistes, squelettes et petits mécanismes. Le test de profondeur des triangles reste disponible.
- Simplification hors ligne par contraction d’arêtes avec conservation des sommets existants et verrouillage des points importants.
- Régulation de cadence, estimation du temps libre, détection des poses répétées et analyse locale des horodatages vidéo.
- Laboratoire hors ligne des quatre anneaux, page AIUI autonome, protocole, tests et [guide de contribution](CONTRIBUTING.fr.md). Conservation du cheval et du [rapport 0.12.0](reports/horse-benchmark.fr.md).
- Les changements concernent JavaScript. Le noyau des triangles et le projet MoonBit conservent leur version et leur API 0.12.0.

## 0.12.0

Première distribution autonome avec rastérisation logicielle en vert monochrome, rotation autour d’un point de vue fixe, deux modes d’échantillonnage, cube, cheval et mesures locales.
