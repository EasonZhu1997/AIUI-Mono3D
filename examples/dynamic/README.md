# Mono3D · Misa Live 0.3.1

[简体中文](../../reports/dynamic.md) · [English](../../reports/dynamic.en.md) · [日本語](../../reports/dynamic.ja.md) · [Français](#français) · [GitHub Release](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/tag/dynamic-preview-1)

**[Misa 3DoF · 空间动态缓存 / Spatial frame cache / 空間フレームキャッシュ](SPATIAL.md)**　`npm run demo:spatial -- ../misa-spatial`

固定镜头跟练。眼镜端生成画面，只保留当前动作。用下方命令从仓库根目录生成离线网页和四语 AIX 工程。需使用尚不存在的输出目录。

Fixed-view motion playback. Each device renders the poses and caches the current motion. From the repository root, use Node 22 or 24 and a new output directory to generate the offline HTML and all four AIX projects.

固定視点の動作サンプルです。グラスで描画し、現在の動作だけを保存します。リポジトリのルートから以下を実行し、新しいディレクトリにオフライン HTML と 4 言語の AIX プロジェクトを生成します。

```sh
npm run test:dynamic
npm run demo:dynamic -- ../misa-live
```

- [Mono3D-Misa-Live.html](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/dynamic-preview-1/Mono3D-Misa-Live.html) · [中文 AIX](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/dynamic-preview-1/Mono3D-Misa-Live-zh.aix) · [English AIX](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/dynamic-preview-1/Mono3D-Misa-Live-en.aix) · [日本語 AIX](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/dynamic-preview-1/Mono3D-Misa-Live-ja.aix)
- [createDynamicPlayer](../../lib/dynamic.js) · [PoseCache](../../lib/pose-cache.js) · [Misa adapter](player.js) · [Wasm source](live.ts)
- [RG measurements](../../reports/dynamic-rg.json) · [Misa and the eight motions](../characters/misa-4062/) · [MIT](../../LICENSE)

## Français

Misa Live calcule les poses à vue fixe sur les lunettes et conserve uniquement le mouvement en cours. Avec Node.js 22 ou 24, lancez les deux commandes ci-dessus à la racine du dépôt dans un dossier de sortie neuf. Ouvrez `Mono3D-Misa-Live.html?lang=fr` dans un navigateur ou utilisez le projet `../misa-live/fr` sur les lunettes. La première version archivée est trilingue. Pour la version française, utilisez le générateur du dépôt.

[Cache local et mesures](../../reports/dynamic.fr.md) · [Cache spatial 3DoF](SPATIAL.md#français) · [Les huit mouvements](../characters/misa-4062/README.md#français)

## 可选编译 · Optional rebuild · 任意の再ビルド · Reconstruction facultative

Le dépôt fournit `live.wasm`. Pour le reconstruire, utilisez AssemblyScript 0.27.31 à la racine du dépôt.

`live.wasm` is included. To rebuild it locally, use AssemblyScript 0.27.31 from the repository root.

```sh
npx --yes --package assemblyscript@0.27.31 asc examples/dynamic/live.ts --outFile examples/dynamic/live.wasm --runtime stub --noAssert --importMemory --optimize --noExportMemory
npm run test:dynamic
```
