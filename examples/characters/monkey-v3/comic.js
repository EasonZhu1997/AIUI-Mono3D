import * as T from 'three'

// Cel colour from the skinned surface normal; no second character mesh.
// Only silhouettes and depth occlusions are inked. UV edges and shaded
// colour bands cannot emit lines.
function inkMaterial(base, mint, name) {
  const id =
    name === 'Coat'
      ? 0.08
      : name.startsWith('paw')
        ? 0.28
        : name.startsWith('rim')
          ? 0.42
          : name === 'crown'
            ? 0.56
            : 0.85
  const m = new T.MeshToonMaterial({
    color: base.color,
    map: base.map,
    side: base.side,
    alphaTest: base.alphaTest,
  })
  m.customProgramCacheKey = () => 'ink-' + Number(mint) + name
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace(
      '#include <opaque_fragment>',
      '#include <opaque_fragment>\n gl_FragColor.a = ' + id + ';',
    )
    const begin = s.fragmentShader.indexOf('vec3 outgoingLight =')
    const end = s.fragmentShader.indexOf('#include <opaque_fragment>', begin)
    if (begin < 0 || end < 0) throw Error('Requires Three r164')
    s.fragmentShader =
      s.fragmentShader.slice(0, begin) +
      `
    float l = dot(normal,normalize(vec3(-.52,.79,.58)));
    float b = max(.038,.64*fwidth(l));
    float sun = smoothstep(-.13-b,-.13+b,l);
    sun=mix(sun,smoothstep(-.7,.62,l),.18);
    float shine = smoothstep(.84-b,.84+b,l);
    float rim = smoothstep(.33,.48,1.0-abs(normal.z)) *
                smoothstep(.34,.76,dot(normal,vec3(.85,.52,0.)));
    vec3 albedo=diffuseColor.rgb;
    vec3 outgoingLight;
    ${
      mint
        ? `
      float value=albedo.g;
      float eye=1.-smoothstep(.025,.14,value);
      float cream=smoothstep(.8,.96,value);
      vec3 dark=mix(vec3(.003,.15,.042),vec3(.036,.56,.16),cream);
      vec3 mid=mix(vec3(.008,.62,.13),vec3(.55,1.,.62),cream);
      outgoingLight=mix(dark,mid,sun);
      outgoingLight=mix(outgoingLight,vec3(.255,1.,.39),max(shine*.62*(1.-cream),rim));
      outgoingLight=mix(outgoingLight,vec3(.0006,.005,.002),eye);
      if(albedo.r>.93) outgoingLight=vec3(.9,1.,.95);
    `
        : `
      outgoingLight=albedo*mix(vec3(.80,.45,.45),vec3(1.05,1.15,1.),sun);
      float wax=smoothstep(.05,.36,albedo.r);
      outgoingLight=mix(outgoingLight,vec3(1.,.83,.31),.6*shine*wax*(1.-albedo.b));
      outgoingLight=mix(outgoingLight,vec3(1.,.88,.48),.87*rim*wax);
      if(albedo.b>.52)outgoingLight=albedo*mix(vec3(1.,.76,.72),vec3(1.),smoothstep(-.6,.22,l));
      if(albedo.r>.93 && albedo.b>.94) outgoingLight=vec3(1.);
    `
    }
    ` +
      s.fragmentShader.slice(end)
  }
  return m
}
export function makeInker(renderer, camera) {
  const size = renderer.getDrawingBufferSize(new T.Vector2())
  const target = new T.WebGLRenderTarget(size.x, size.y, {
    depthTexture: new T.DepthTexture(size.x, size.y),
    minFilter: T.NearestFilter,
    magFilter: T.NearestFilter,
  })
  const pass = new T.Scene()
  const flat = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const shader = new T.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      surface: { value: target.texture },
      depthMap: { value: target.depthTexture },
      px: { value: new T.Vector2(1 / size.x, 1 / size.y) },
      rangeZ: { value: camera.far - camera.near },
      mint: { value: false },
      paper: { value: new T.Color() },
    },
    vertexShader: `
      varying vec2 st;
      void main(){st=uv;gl_Position=vec4(position.xy,0.,1.);}
    `,
    fragmentShader: `
      uniform sampler2D surface,depthMap;
      uniform vec2 px;
      uniform bool mint;
      uniform vec3 paper;
      uniform float rangeZ;
      varying vec2 st;
      void main(){
        float z=texture2D(depthMap,st).x;
        bool outside=z>.99;
        vec3 fill=outside?paper:texture2D(surface,st).rgb;
        float radius=outside?3.24:2.1;
        float mid=texture2D(surface,st).a;
        float nearby=0.,soft=0.;
        for(int i=0;i<12;i++){
          float a=float(i)*.5235987756;
          vec2 dir=vec2(cos(a),sin(a))*px;
          float gap=(z-texture2D(depthMap,st+dir*radius).x)*rangeZ;
          float v=smoothstep(.09,.16,gap);
          if(!outside) {
            float other=texture2D(surface,st+dir*radius).a;
            if(other>mid+.07 && other<.78) v=1.;
          }
          soft+=v; nearby=max(nearby,v);
        }
        float alpha=min(1.,soft*.28+nearby*.23);
        vec3 ink=mint?(outside?vec3(.08,.98,.29):vec3(.0008,.014,.004)):vec3(.032,.012,.009);
        gl_FragColor=vec4(mix(fill,ink,alpha),1.);
        #include <colorspace_fragment>
      }
    `,
  })
  pass.add(new T.Mesh(new T.PlaneGeometry(2, 2), shader))
  const variants = new WeakMap()
  function switchMaterial(o, mint) {
    if (!o.isMesh) return
    if (!variants.has(o)) variants.set(o, [o.material, inkMaterial(o.material, mint, o.name)])
    o.material = variants.get(o)[1]
  }
  return function renderInk(scene, model, mint) {
    model.traverse((o) => switchMaterial(o, mint))
    shader.uniforms.mint.value = mint
    shader.uniforms.paper.value.copy(scene.background)
    renderer.setRenderTarget(target)
    renderer.render(scene, camera)
    renderer.setRenderTarget(null)
    renderer.render(pass, flat)
    model.traverse((o) => {
      if (o.isMesh) o.material = variants.get(o)[0]
    })
  }
}
