import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const misa = { triangles: 3660, images: 7, clips: ['MisaJog', 'MisaWalk', 'MisaWave'] }
const monkey = { triangles: 500, images: 5, clips: ['KneeLift'] }

for (const [path, expected] of [
  ['misa-v4/Misa_Retro.glb', misa],
  ['misa-v4/Misa_Green.glb', misa],
  ['monkey-v3/Honey.glb', monkey],
  ['monkey-v3/Mint.glb', monkey],
]) {
  test(path + ' contains its geometry, textures and motion', () => {
    const bytes = readFileSync(new URL('../examples/characters/' + path, import.meta.url))
    assert.equal(bytes.toString('ascii', 0, 4), 'glTF')
    assert.equal(bytes.readUInt32LE(4), 2)
    assert.equal(bytes.readUInt32LE(8), bytes.length)
    const end = 20 + bytes.readUInt32LE(12)
    assert.equal(bytes.toString('ascii', 16, 20), 'JSON')
    assert.equal(bytes.readUInt32LE(end + 4), 0x004e4942) // BIN
    assert.equal(end + 8 + bytes.readUInt32LE(end), bytes.length)
    const g = JSON.parse(bytes.toString('utf8', 20, end))
    assert.equal(g.buffers.length, 1)
    assert.equal(g.buffers[0].uri, undefined)
    assert.equal(g.images.length, expected.images)
    for (const image of g.images) {
      const view = g.bufferViews[image.bufferView]
      assert.equal(image.uri, undefined)
      assert.equal(view.buffer, 0)
      assert.ok(view.byteLength > 0 && (view.byteOffset || 0) + view.byteLength <= g.buffers[0].byteLength)
    }

    let faces = 0
    for (const mesh of g.meshes) {
      for (const part of mesh.primitives) {
        assert.equal(part.mode ?? 4, 4)
        faces += g.accessors[part.indices].count / 3
      }
    }
    assert.equal(faces, expected.triangles)
    assert.deepEqual(g.animations.map(clip => clip.name), expected.clips)
    for (const clip of g.animations) {
      assert.ok(clip.channels.length > 0)
      for (const channel of clip.channels) {
        assert.ok(g.nodes[channel.target.node])
        const sampler = clip.samplers[channel.sampler]
        const keys = g.accessors[sampler.input].count
        assert.ok(keys > 1)
        assert.equal(g.accessors[sampler.output].count, keys)
      }
    }
    if (expected === monkey) {
      assert.ok(g.nodes.some(node => g.skins?.[node.skin]?.joints.length === 4))
    }
  })
}
