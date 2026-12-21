# Misa · 4,062

**Misa Live** · [端上动态缓存](../../../reports/dynamic.md) · [On-device frame cache](../../../reports/dynamic.en.md) · [端末内フレームキャッシュ](../../../reports/dynamic.ja.md) · [Cache local](../../../reports/dynamic.fr.md)

[简体中文](../../../reports/motion.md) · [English](../../../reports/motion.en.md) · [日本語](../../../reports/motion.ja.md) · [Français](#français) · [Downloads](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/tag/motion-preview-1)

![Misa · Wave, jog and step jacks](Misa.png)

[Download Misa.glb](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/motion-preview-1/Misa.glb) · [MIT license](../../../LICENSE)

本目录中的 Misa 模型、8 个动作、预览图与代码采用 MIT 许可。可修改、再分发和商用，须保留版权和许可声明。模型适合正面跟练，背面几何不完整。

The MIT license covers the Misa model, all eight animations, the preview image and code in this directory. You may modify, redistribute and use them commercially. Retain the copyright and license notice. The mesh is designed for front views and has incomplete back geometry.

このディレクトリの Misa モデル、8 種類の動作、プレビュー画像、コードは MIT ライセンスです。著作権表示と許諾表示を保持したうえで、改変、再配布、商用利用ができます。正面表示用のモデルで、背面の形状は一部省略されています。

| File | Purpose |
| --- | --- |
| [Misa.glb](Misa.glb) | glTF 2.0 interchange model with vertex colours and transforms on 26 joint nodes. The clips are Hello, March, Target, Knee, Curl, Open, Jog and Easy. |
| [poses.bin](poses.bin) | Compact source for the fixed camera, including joint transforms, material luminance and an expression scalar. |
| [render.mjs](render.mjs) | Node build adapter with crop rectangles and per-clip sample counts. |
| [raster.ts](raster.ts) · [raster.wasm](raster.wasm) | Fixed-camera lighting, projection and rasterization for the offline build. |

The GLB is an exchange copy. The demo is built from the compact source. Editing the GLB alone does not change the demo. Other viewers can show different lighting and facial expressions.

The compact data is little endian. It contains 3,551 vertices at 28 bytes each (float32 xyz and normal, uint16 joint and luminance), 4,062 triangles of three uint16 indices, then 1,350 poses of 628 bytes. Each pose stores 26 row-major 3×4 transforms with int16 components and one float32 expression scalar. Divide translations by 10,000 and other components by 30,000. See the [renderer](raster.ts) for the exact expression and lighting rules. Use trusted assets with the fixed-layout build adapter.

## Français

La [licence MIT](../../../LICENSE) couvre [le modèle](Misa.glb), les huit animations, l’illustration et le code de ce dossier. Vous pouvez les modifier, les redistribuer et les exploiter commercialement en conservant le copyright et la licence. La géométrie du dos est incomplète. Privilégiez la vue de face. [Essayer les huit mouvements](../../../reports/motion.fr.md).

- `Misa.glb` sert à l’échange glTF. Les couleurs sont définies par sommet et les transformations par articulation. Les séquences s’appellent Hello, March, Target, Knee, Curl, Open, Jog et Easy.
- La démo lit [poses.bin](poses.bin), qui regroupe les transformations, les luminances et l’expression du visage. Modifier uniquement le GLB ne change pas la démo. L’éclairage et les expressions peuvent varier selon la visionneuse.
- [render.mjs](render.mjs) fournit le recadrage et le nombre d’échantillons de chaque séquence. [raster.ts](raster.ts) et [raster.wasm](raster.wasm) assurent l’éclairage, la projection et le rendu hors ligne à caméra fixe.

Le format binaire en petit-boutiste comprend 3 551 sommets de 28 octets (position et normale en float32, articulation et luminance en uint16), 4 062 triangles de trois indices uint16 et 1 350 poses de 628 octets. Une pose contient 26 matrices 3 × 4 par lignes en int16 et un coefficient d’expression float32. Divisez les translations par 10 000 et les autres composantes par 30 000. Le lecteur attend cette disposition fixe. Utilisez des fichiers de confiance.
