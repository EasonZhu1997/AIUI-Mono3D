# Misa Live Mesh

[中文](#中文) · [English](#english) · [日本語](#日本語)

## 中文

骑前热身使用与 [Misa 4062](../misa-4062) 相同的角色。离线简化保留了眼镜、手部和胸口标志的较高密度，身体保留 1,765 个三角形，提踵扶栏另有 48 个。把始终一起运动的网格顶点预先变换到同一关节的静止坐标系，每帧只更新这些关节。头部表情仍使用局部坐标。

每帧从三维顶点计算相机变换、法线光照、透视投影和深度测试。双缓冲交接相邻两帧，每轮动作都重新绘制。只需随应用分发 `misa.wasm`、两个控制脚本、矩阵库及相应的许可。开发依赖和原始动作文件用于重建。

## English

The 1,765-triangle character and 48-triangle rail are a front-facing, fixed-eye warm-up example for 480 × 352 displays. Pose evaluation, perspective, lighting and z-buffered scan conversion run on device. Every frame is newly rendered. The two presentation buffers hold adjacent frames only.

## 日本語

固定視点のウォームアップ用サンプルです。Misa は 1,765 三角形、手すりは 48 三角形です。関節、投影、照明と深度判定を毎フレーム端末上で計算します。ダブルバッファは隣り合うフレームの表示にだけ使います。

## Usage

Run these commands in this directory to check the bundled binary or rebuild it after changes.

```sh
npm ci --ignore-scripts
npm run check
npm run build
```

```js
import { Misa } from './misa.js'
import { transform } from '../../../lib/matrix.js'
import { createRenderer } from '../../../vendor/canvas-boost/canvas-boost.js'

// bytes is the supplied misa.wasm as an ArrayBuffer. screen is a mounted canvas.
export async function warmup(screen, bytes, view = () => transform()) {
  const {instance} = await WebAssembly.instantiate(bytes, {})
  const misa = new Misa(instance.exports, screen)
  const loop = createRenderer({context:screen, width:480, height:352, doubleBuffer:true})
  loop.start((ctx, dt, seconds) => {
    if (seconds >= 90) return loop.destroy()
    misa.paint(ctx, Math.floor(seconds / 30), seconds % 30, view())
  })
  return () => loop.destroy()
}
```

Pass an orthonormal row-major 3 × 4 camera rotation, centered on the exercise. Recenter when the user looks away. The caller owns calibration, speech, hiding and disposal. The supported entry point is `Misa.paint`. This build embeds the warm-up geometry and neutral transform, without the separate benchmarking keyframe dataset. The WASM heap is fixed at 26 pages. The scanline kernel samples two pixels per iteration with a tail for odd spans.

## RG · 2026-12-21

The 90-second instrumented warm-up on stationary RG glasses produced **48.73 FPS** on average and at least **44 presentations per second** in 90 fixed one-second bins. P95 was 33.33 ms, with six intervals over 35 ms and a 50.00 ms maximum. This is a measurement with the host application, sensor and voice guidance enabled. It does not establish performance during physical head turns or extended wear.

For the separate mesh comparison, we held the pose stream, 3D rasterizer and [Canvas Boost](../../../vendor/canvas-boost) double buffering fixed. Each cell averages two seven-second windows from a forward and reverse pass. FPS is based on unique SurfaceFlinger presentation timestamps.

| Motion | 4,062 triangles | 1,765 triangles |
| --- | ---: | ---: |
| Jog | 36.34 FPS | 48.39 FPS |
| Open | 36.03 FPS | 48.19 FPS |

Code and Misa are provided under the [MIT license](../../../LICENSE). Keep the [Canvas Boost notice](../../../vendor/canvas-boost/LICENSE) with distributions that include it.
