# 立方体观察室

用 [原立方体示例](../cube.js) 做一个几何展品。转头时视线先碰到哪个面，展开图就聚焦哪个面。六个面全部可以用键盘查阅。无需模型下载、服务器、传感器权限或浏览器扩展。

在仓库根目录运行 `node examples/cube-lab/build.mjs cube-lab.html`，直接打开生成的单文件。它内嵌原版 `assets/mono3d.wasm`，用 2× 采样输出 480 × 352 RGBA。离线页使用模拟输入。

- 默认点选可见面，或点击展开图查阅任意一面。选中后保留当前画面，显示局部法线、相对面和绿色通道强度。小圆点记录已点亮的面。
- 选“模拟转头”，在画面内移动鼠标或拖动手指。让中心准星在同一面停留 650 ms。返回会切回点选，避免立即重复选中。
- 左右键切换焦点，回车查看，Esc 返回。画布获得焦点后，空格暂停或继续。返回保留查看前的暂停状态。退出会销毁播放器，重新进入会创建新实例。

## 复用

将 `ctx` 设为 480 × 352 的 2D 上下文，`wasmBytes` 设为宿主已读取的内核字节。以下代码可以直接放在本目录的 ES 模块里。

```js
import {openCube} from './scene.js'

const player = await openCube(ctx, wasmBytes, {
  onConfirm(id, source) { console.log(id, source) },
  onBack() { console.log('返回') }
})
player.show()
player.simulate([0, Math.sin(.026), 0, Math.cos(.026)]) // 固定眼点的偏航
// 需要键盘操作时切换输入。恢复停留时调用 setPointing(true)。
player.setPointing(false)
player.dispatch('focus', '+Z')
player.dispatch('confirm')
player.dispatch('back')
// 页面离开时调用 player.dispose()
```

[实际适配器](scene.js) 用 `defineScene` 保存纯数据，异步准备 `makeCube` 后将同步的 `mount` 传给 `createMono3DPlayer`。每个播放器独占一份绘制内存。渲染和停留共用一个 `createPlayback` 时钟，同帧只读一次相机。宿主可另传 `host`、`events`、`sensor`、`onSubmit` 与 `onError`。持续三次前台失败后调度停止，退出并重进可以重试。

替换相机时可传入 `scene: {...cubeScene, camera: {mode: 'fixed'}}`。切换到 `head` 时需由宿主按权限提供朝向传感器，校准后才开始停留。没有输入或超时会回到固定视角，保留点按和按键。只使用原地转头的旋转量，不能测量位置、眼动或真实世界遮挡。650 ms 是示例值，仍需在目标设备上校准。

## 场景输入接口

- 默认沿用未旋转参考图上的矩形优先级。可在 `createMono3DPlayer` 或 `GazeController` 传入同步 `pick(x, y, source)`，接管屏幕拾取。此函数放在运行时选项里，JSON 描述不保存回调。
- 拾取针对最后成功提交的 480 × 352 画面。点按传 `'tap'` 及缩放回画布的坐标。已应用旋转的视图传 `'gaze'` 及中心点 (240, 176)。返回已声明的热点 ID 或 `null`。热点矩形在此模式下限定屏幕范围，包含左上边界，排除右下边界。未知 ID、空白及越界均无命中。拾取异常会清空停留并向调用方抛出。
- 适配器在提交成功后调用 `onView(view, frame)`。只读 `player.focus` 和 `player.dwellProgress` 给出热点 ID 或 `null`，以及 0–1 进度。输入模式切换、重新校准、隐藏及暂停都会打断停留。`setPointing(false)` 让按键接管焦点，相机和播放继续；`setPointing(true)` 从零重新计时。离散的 `focus/swipe/confirm/voice` 是语义操作，可以查阅被遮挡的面。
- 本例六个面的亮度各自恒定且互异，直接检查提交缓冲中 3 × 3 邻域，排除混色边缘，不读回画布。渐变、同色、带光照或透明材质应自行提供几何求交或深度一致的对象 ID，不能照搬本例的颜色映射。

## 复验与回退

```sh
node --test tools/scene.test.mjs tools/gaze.test.mjs
npm run test:playback
node tools/check-dynamic.mjs
node examples/cube-lab/bench.mjs
node examples/cube-lab/bench.mjs --interleave
```

场景测试已经由 `tools/scene.test.mjs` 引入。性能脚本用原 `bindCube` 作为对照，真 Wasm、模拟平面和时钟、相同的姿态序列。每版预热两对，交替顺序测 24 对，每侧 480 帧。默认整段轮换，`--interleave` 在同一对内再按 24 帧交替先后。脚本输出各轮、负载、配对中位差、绝对偏差中位数与重采样区间。结果不代表实机显示延迟或续航。

回退到矩形热点可省略 `pick`。旧的 `bindCube(ctx, bytes, 2)` 与 `makeCube` 入口及运动馆保持原样。本示例不改变默认渲染路径或其他示例的构建产物。
