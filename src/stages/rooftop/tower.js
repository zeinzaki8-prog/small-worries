import * as THREE from 'three'
import { prefs } from '../../prefs.js'
import { glow } from './toon.js'

/*
 * The Cairo Tower (Borg el-Qahira), Gezira, 1961. 187 m, built from a night photograph:
 *
 *   mast      pale, tapering, floodlit; a small LED ring and a red aircraft light on top
 *   head      dark drum, a band of lit restaurant windows, a blue-white LED ring at its rim
 *   petals    the lattice ends in short lotus petals curling outward
 *   shaft     a cream concrete diamond lattice, floodlit from below (brightest at the foot),
 *             with a violet LED at every crossing and darkness in the gaps
 *
 * The lattice is one shader. From across the river each diamond is a few pixels, so when a
 * cell gets smaller than a pixel it fades to its average colour instead of shimmering.
 */

const H = {
  shaft: 117, // top of the lattice
  head: 142, // top of the dark drum
  machine: 149,
  mastTop: 185,
}

const shaftVertex = /* glsl */ `
  varying vec3 vLocal;
  varying vec3 vNormalW;
  varying vec3 vWorld;
  #include <fog_pars_vertex>
  void main() {
    vLocal = position;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorld = wp.xyz;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    vec4 mvPosition = viewMatrix * wp;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`

const shaftFragment = /* glsl */ `
  uniform vec3 uLed;
  varying vec3 vLocal;
  varying vec3 vNormalW;
  varying vec3 vWorld;
  #include <fog_pars_fragment>

  void main() {
    float y = vLocal.y;
    // 9 diamonds round (18 columns of LEDs), crossings every 2.5 m up the shaft
    float around = (atan(vLocal.z, vLocal.x) / 6.2831853 + 0.5) * 9.0;
    float rows = y / 5.0;
    float p1 = around + rows;
    float p2 = around - rows;
    vec2 q = vec2(abs(fract(p1 + 0.5) - 0.5), abs(fract(p2 + 0.5) - 0.5)); // 0 on a lattice band
    float fw = min(max(fwidth(p1), fwidth(p2)), 1.0);

    float onBand = 1.0 - smoothstep(0.13, 0.13 + fw, min(q.x, q.y));
    float pip = 1.0 - smoothstep(0.075, 0.075 + fw, length(q));

    vec3 V = normalize(cameraPosition - vWorld);
    float facing = clamp(dot(normalize(vNormalW), V), 0.0, 1.0);
    float shade = 0.4 + 0.6 * facing;

    // Floodlights at the foot wash the cream concrete; they fade up the shaft
    float flood = 0.16 + 1.5 * exp(-y / 26.0);
    vec3 concrete = vec3(0.95, 0.86, 0.72) * flood * shade;
    vec3 gap = vec3(0.012, 0.01, 0.018) + uLed * 0.025;

    vec3 detailed = mix(gap, concrete, onBand);
    detailed = mix(detailed, uLed * 3.2, pip);
    // Too small to resolve: the average of bands, gaps and LEDs
    vec3 average = mix(gap, concrete, 0.48) + uLed * 0.32;
    vec3 col = mix(detailed, average, smoothstep(0.25, 0.7, fw));

    gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`

// Restaurant windows: warm, slightly green glass between dark mullions
function windowTexture() {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 32
  const x = c.getContext('2d')
  x.fillStyle = '#f2f0b0'
  x.fillRect(0, 0, 256, 32)
  x.fillStyle = '#16140f'
  for (let i = 0; i < 256; i += 16) x.fillRect(i, 0, 3, 32)
  for (let i = 0; i < 256; i += 48) x.fillRect(i + 5, 4, 8, 24) // a few dark panes
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = THREE.RepeatWrapping
  tex.repeat.set(3, 1)
  return tex
}

function softSprite(color, size, opacity) {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const x = c.getContext('2d')
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32)
  g.addColorStop(0, 'rgba(255,255,255,1)')
  g.addColorStop(0.35, 'rgba(255,255,255,0.3)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  x.fillStyle = g
  x.fillRect(0, 0, 64, 64)
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending }))
  s.scale.setScalar(size)
  return s
}

// The tower mostly wears violet; on a slow cycle it drifts through magenta and blue and back
const PALETTE = ['#a24dff', '#c84bff', '#8f55ff', '#e04bd2', '#a24dff', '#6a6bff'].map((c) => new THREE.Color(c))

export function createCairoTower({ girth = 1.4 } = {}) {
  const g = new THREE.Group()
  g.name = 'Cairo Tower'
  const body = new THREE.Group()
  body.scale.set(girth, 1, girth)
  g.add(body)

  const led = new THREE.Color(PALETTE[0])
  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion()

  // --- Shaft: the lattice, very slightly waisted, flaring a touch under the petals --------
  const profile = [[8.4, 0], [8.1, 10], [7.9, 40], [7.9, 80], [8.1, 106], [8.5, 114], [8.9, H.shaft]].map(([r, y]) => new THREE.Vector2(r, y))
  const shaftMat = new THREE.ShaderMaterial({
    vertexShader: shaftVertex,
    fragmentShader: shaftFragment,
    fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uLed: { value: led } }]),
  })
  shaftMat.uniforms.uLed.value = led // merge() cloned it; share the live colour
  body.add(new THREE.Mesh(new THREE.LatheGeometry(profile, 48), shaftMat))

  // --- Lotus petals: short ribs curling outward round the top of the lattice --------------
  const petalCurve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 5.5, 0.2), new THREE.Vector3(0, 8, 2.4))
  const petals = new THREE.InstancedMesh(new THREE.TubeGeometry(petalCurve, 8, 0.32, 4, false), new THREE.MeshBasicMaterial({ color: '#a8957a' }), 18)
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2 - a) // local +z → away from the axis
    m.compose(new THREE.Vector3(Math.cos(a) * 8.6, H.shaft - 4, Math.sin(a) * 8.6), q, new THREE.Vector3(1, 1, 1))
    petals.setMatrixAt(i, m)
  }
  body.add(petals)
  // The top row of LEDs, between the petal bases
  const tipMat = new THREE.MeshBasicMaterial({ color: led.clone().multiplyScalar(3) })
  const tipLeds = new THREE.InstancedMesh(new THREE.SphereGeometry(0.45, 6, 4), tipMat, 18)
  for (let i = 0; i < 18; i++) {
    const a = ((i + 0.5) / 18) * Math.PI * 2
    tipLeds.setMatrixAt(i, m.makeTranslation(Math.cos(a) * 9.1, H.shaft - 1.2, Math.sin(a) * 9.1))
  }
  body.add(tipLeds)

  // --- Head: dark drum, restaurant windows, LED ring at the rim ---------------------------
  const dark = new THREE.MeshBasicMaterial({ color: '#0e0c12' })
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(7.4, 7.6, H.head - H.shaft + 1, 40), dark)
  drum.position.y = (H.head + H.shaft) / 2 - 0.5
  const windows = new THREE.Mesh(new THREE.CylinderGeometry(7.45, 7.45, 3.6, 40, 1, true), new THREE.MeshBasicMaterial({ map: windowTexture(), color: new THREE.Color(1.5, 1.5, 1.2) }))
  windows.position.y = H.head - 8.5
  const ring = new THREE.Mesh(new THREE.TorusGeometry(7.5, 0.42, 6, 56), glow('#cfe2ff', 2.6))
  ring.rotation.x = Math.PI / 2
  ring.position.y = H.head - 0.6
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(6.6, 7.5, 1.2, 40), dark)
  cap.position.y = H.head + 0.4
  // Machinery, then the long floodlit mast
  const machine = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.8, H.machine - H.head, 16), dark)
  machine.position.y = (H.machine + H.head) / 2 + 0.6
  const mastMat = new THREE.MeshBasicMaterial({ color: '#bba67a' })
  const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 2.6, 7, 12), mastMat)
  foot.position.y = H.machine + 3.5
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.9, H.mastTop - H.machine - 7, 8), mastMat)
  mast.position.y = (H.mastTop + H.machine + 7) / 2
  const mastRing = new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.22, 4, 24), glow('#cfe2ff', 2.4))
  mastRing.rotation.x = Math.PI / 2
  mastRing.position.y = H.mastTop - 1.2
  const beaconMat = glow('#ff3b2f', 5)
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.7, 8, 6), beaconMat)
  beacon.position.y = H.mastTop + 0.6
  body.add(drum, windows, ring, cap, machine, foot, mast, mastRing, beacon)
  for (const [dx, dz, h] of [[0.6, 0.2, 4], [-0.5, 0.4, 3], [0.1, -0.6, 3.5]]) {
    const aerial = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, h, 4), dark)
    aerial.position.set(dx, H.mastTop + h / 2, dz)
    body.add(aerial)
  }

  // Floodlit haze round the foot
  const footGlow = softSprite('#e8d8ff', 70, 0.45)
  footGlow.position.y = 8
  g.add(footGlow)

  // Gezira's gardens round the foot: dark trees (and they keep the city's blocks away)
  const park = new THREE.Mesh(new THREE.CircleGeometry(60, 24), new THREE.MeshBasicMaterial({ color: '#0c100b', polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }))
  park.rotation.x = -Math.PI / 2
  park.position.y = 0.3
  g.add(park)
  const trees = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshBasicMaterial({ color: '#0a0d09' }), 40)
  let seed = 7
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  for (let i = 0; i < 40; i++) {
    const a = rnd() * Math.PI * 2
    const r = 20 + rnd() * 36
    const size = 5 + rnd() * 5
    m.compose(new THREE.Vector3(Math.cos(a) * r, size * 0.8, Math.sin(a) * r), q.identity(), new THREE.Vector3(size, size * 1.1, size))
    trees.setMatrixAt(i, m)
  }
  g.add(trees)

  const from = new THREE.Color()
  const blinkBase = beaconMat.color.clone()
  return {
    object: g,
    /** Current LED colour, for the water reflection */
    color: led,
    update(t) {
      const p = (t * (prefs.reduceMotion ? 0.008 : 0.02)) % PALETTE.length
      const i = Math.floor(p)
      const k = THREE.MathUtils.smoothstep(p - i, 0.65, 1)
      led.copy(from.copy(PALETTE[i])).lerp(PALETTE[(i + 1) % PALETTE.length], k)
      tipMat.color.copy(led).multiplyScalar(3)
      // Aircraft warning light: a short red blink every 1.5 s
      beaconMat.color.copy(blinkBase).multiplyScalar(t % 1.5 < 0.25 ? 1 : 0.08)
    },
  }
}
