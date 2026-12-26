# Canvas · Ink

[简体中文](engine.md) · [English](engine.en.md) · [日本語](engine.ja.md) · [Français](engine.fr.md)

[check-page.mjs](../scripts/check-page.mjs) · [mono3d-runner.js](../assets/mono3d-runner.js) · [LICENSE](../LICENSE)

## Static

```js
import { createRunner } from './mono3d-runner.js'

export function mountStill(ctx) {
  const actor = createRunner(ctx, 'misa')
  return () => actor.draw(0.2, 0)
}
```

## Ink

`pages/index/index.ink` · `<script setup>` · `<canvas id="stage" width="480" height="352"/>`

```js
import wx from 'wx'
import { createRunner } from '../../lib/mono3d-runner.js'

export default {
  onReady() {
    if (this.closed) return
    this.ctx = wx.createCanvasContext('stage')
    if (!this.ctx) throw Error('Missing stage canvas')
    this.actor = createRunner(this.ctx, 'misa')
    this.paintStill()
  },
  onShow() { this.visible = true; this.paintStill() },
  onHide() { this.visible = false },
  onUnload() {
    this.closed = true
    this.ctx = this.actor = null
  },
  paintStill() {
    if (!this.visible || !this.actor) return
    this.ctx.clearRect(0, 0, 480, 352)
    this.actor.draw(0.2, 0)
    if (typeof this.ctx.flush === 'function') this.ctx.flush()
  }
}
```

## Cube

```js
import { bindCube } from './examples/cube.js'
import { SceneCamera } from './lib/camera.js'

export function mountCube(ctx, bytes, mode = 'fixed') {
  const camera = new SceneCamera({ simulation: mode === 'simulate' })
  camera.setMode(mode)
  let paint
  const ready = bindCube(ctx, bytes, 2).then(draw => {
    if (!camera.disposed) paint = draw
  })
  return {
    ready,
    show() { camera.show() },
    hide() { camera.hide() },
    setPaused(value) { camera.pause(value) },
    recenter() { camera.recenter() },
    simulate(q) { return camera.simulate(q) },
    draw(elapsedMs) {
      if (paint && camera.visible && !camera.paused)
        paint(elapsedMs / 1000, camera.view().matrix)
    },
    dispose() { paint = null; camera.dispose() }
  }
}
```

## Gym

```js
import { defineScene, createMono3DPlayer } from './lib/scene.js'
import { createGym } from './examples/characters/misa-gym/gym.js'

export function mountCoach(ctx, { meta, read, host, onChange, onError, mode = 'fixed' }) {
  const scene = defineScene({
    camera: { mode },
    layers: [{ asset: 'songfeng', clip: 'taichi' }],
    hotspots: [{ id: 'pause', x: 208, y: 148, width: 64, height: 56, dwellMs: 650 }]
  })
  const player = createMono3DPlayer(ctx, {
    scene, host,
    mount: (surface, options) => createGym(surface, {
      ...options, meta, read, onChange, onError
    }),
    onConfirm(id) { if (id === 'pause') player.setPaused(true) }
  })
  return player
}
```

## Stage

```js
import { createStage, defineStage } from 'aiui-mono3d/stage'
import { trainingMenu } from './examples/stage-lab/menu.js'
import { trainingStage } from './examples/stage-lab/training.js'

export function mountStage(ctx, { meta, read, host, menu = true, onError }) {
  const scene = defineStage(menu ? trainingMenu : trainingStage)
  return createStage(ctx, { scene, meta, read, host, onError })
}
```
