<!-- mono3d-report {"date":"未记录","version":"未记录","revision":"未记录","device":"Rokid RG","host":"未记录","clock":"SurfaceFlinger 去重呈现及视频时间戳","conditions":"四款跑者，含系统录屏","summary":"沿用动作，分别比较呈现、录屏和 CPU","reproduced":"未复测","files":[]} -->

# Drawing readable characters on RG

[简体中文](rg-style-guide.md) · **English** · [日本語](rg-style-guide.ja.md) · [Français](rg-style-guide.fr.md) · [Overview](../README.en.md#choosing-a-character-style) · [Per-second results](rg-styles/results.json)

Start with the movement. All four figures share a running cycle. Dim the far limbs, outline the nearer arm and brighten palms and toes. The hand stays visible when it passes over the chest. Change the head to give each figure an identity while reusing the body.

## Choosing a silhouette

| Coach | Training companion |
| :--- | :--- |
| ![Misa with a raised knee](rg-styles/misa.png) | ![Monkey running in profile](rg-styles/monkey.png) |
| **Misa.** Round glasses, a smile and a short beard identify the coach. Reserve the highlights for hands and shoes when demonstrating knee lifts. | **Monkey.** Project the round ears beyond the head. Keep the lighter face patch around the glasses even when hair details disappear at small sizes. |

| Science-fiction guide | Expressive prompts |
| :--- | :--- |
| ![Helmet with an antenna](rg-styles/space.png) | ![Tianyi with a serious expression](rg-styles/tianyi.png) |
| **Space.** Set two bright eyes in a dark visor. A short antenna breaks the circular outline. Rotate the visor to indicate a turn. | **Tianyi.** A side part, level eyes and downturned mouth suggest a serious tone. Adjust the brows and mouth to change the expression. |

The images show the 480 × 352 viewport from ordinary recordings. Ambient light affects contrast through the lenses.

## Drawing one arm

1. Compute the shoulder, elbow, wrist and leg joints in 3D. After projection, use wrist and toe depth to identify the near side. Draw the far limbs first, then the torso, then the near arm.
2. At 480 × 352, use a 22 px dark stroke for far limbs and a 53 px midtone stroke for the torso. Paint the near arm twice along one path. A 23 px dark stroke behind a 17 px bright one leaves a 3 px outline on each side.
3. Highlight the ends of the hands and feet. Pause in profile, as the arm crosses the chest and as the legs cross. Check whether you can distinguish the limbs. For detailed fingers or precise occlusion, try [triangles](../lib/mono3d.js).

Pass the projected shoulder, elbow and wrist as three screen-space `[x, y]` pairs.

```js
function drawNearArm(ctx, shoulder, elbow, wrist) {
  ctx.save()
  ctx.lineCap = ctx.lineJoin = 'round'
  ctx.beginPath()
  ctx.moveTo(shoulder[0], shoulder[1])
  ctx.lineTo(elbow[0], elbow[1])
  ctx.lineTo(wrist[0], wrist[1])
  ctx.strokeStyle = '#0b5529'
  ctx.lineWidth = 23
  ctx.stroke()
  ctx.strokeStyle = '#20b859'
  ctx.lineWidth = 17
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(wrist[0], wrist[1], 9, 0, 2 * Math.PI)
  ctx.fillStyle = '#bbffd2'
  ctx.fill()
  ctx.restore()
}
```

## Presentation on the glasses

The benchmark drew one complete character on a black background on one RG device at 480 × 352. Every `requestAnimationFrame` callback advanced the pose and camera from elapsed time. There was no extra 30 FPS cap. Each row uses the latest pair of runs with recording off and on. Android `screenrecord` ran at 4 Mbps.

| Style | Window | FPS off | FPS on | Host CPU off | Host CPU on | Recorder CPU |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Misa | 15 s | 59.80 | 59.53 | 78.81% | 83.46% | 19.10% |
| Monkey | 15 s | 59.47 | 59.53 | 77.02% | 78.37% | 19.10% |
| Space | 10 s | 59.30 | 59.70 | 77.42% | 78.96% | 19.23% |
| Tianyi | 10 s | 59.50 | 59.30 | 76.43% | 80.51% | 19.30% |

During recording, Tianyi dropped to 56 frames in one second. The small differences in averages are insufficient to rank the four styles.

| Style | Lowest one-second count | P95 display interval | Gaps over 25 ms | Video FPS |
| --- | ---: | ---: | ---: | ---: |
| Misa | 58 | 16.667 ms | 7 / 15 s | 59.53 |
| Monkey | 58 | 16.667 ms | 7 / 15 s | 59.54 |
| Space | 59 | 16.667 ms | 3 / 10 s | 59.70 |
| Tianyi | 56 | 16.667 ms | 7 / 10 s | 59.40 |

## Reproducing the measurements

- Each initial run lasted 12 seconds. Recording reversed the order of the styles. A second test moved drawing functions out of the loop and repeated Misa and Monkey for 17 seconds each, again reversing the order. Discard the first and last second of every run. The original off/on pairs were 59.50/59.80 for Misa and 59.80/59.40 for Monkey. Both the page and duration changed.
- Deduplicate presentation timestamps for the foreground AIUI layer in SurfaceFlinger. Calculate FPS as `(presentFrames - 1) × 10⁹ / firstToLastNs`. One-second boundaries may differ by one frame. A long gap counts once even if several refreshes pass.
- Count draw submissions and encoded video timestamps separately. Each CPU column uses one core as 100%. These figures cannot predict battery life.
- The [12 time series](rg-styles/results.json) include the initial four styles and two retests. The eight runs used above are marked `featured`.

These short runs cover a single lightweight skeleton projected onto Canvas. Test full meshes, voxels, multiple figures, sustained load and camera-assisted AR recording separately. [Contribute results](../CONTRIBUTING.en.md)
