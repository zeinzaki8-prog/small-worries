import * as THREE from 'three'

// Cairo's night sky, the way long-exposure photographs of the city show it: deep blue
// overhead, paling to a dusty violet and then the orange glow of the city along the horizon;
// broken cloud lit warm from underneath by the streets; the brighter stars, twinkling,
// thinning out toward the haze; and the Moon (the same one you'll see from orbit) with its
// seas, a tight glare and a wide soft halo.
const vertexShader = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = p.xyww; // always at the far plane
  }
`

const fragmentShader = /* glsl */ `
  uniform vec3 uZenith;
  uniform vec3 uMid;
  uniform vec3 uHorizon;
  uniform vec3 uGlow;
  uniform vec3 uMoonDir;
  uniform float uTime;
  uniform vec3 uBelow; // the fog colour
  uniform float uFlight; // 0 on the roof, 1 high up
  varying vec3 vDir;

  float hash12(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash12(i), hash12(i + vec2(1, 0)), f.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) {
    float a = 0.5, s = 0.0;
    for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + 11.7; a *= 0.5; }
    return s;
  }

  void main() {
    vec3 d = normalize(vDir);
    float h = clamp(d.y, -0.2, 1.0);
    float hp = max(h, 0.0);

    // Three-stop gradient: horizon haze → dusty blue-violet → deep blue zenith
    vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.22, hp));
    col = mix(col, uZenith, smoothstep(0.12, 0.75, hp));
    // The city's glow: a bright band hugging the horizon and a wider, fainter dome above it,
    // stronger over the river and downtown (west and south) than behind us
    float toward = 0.65 + 0.35 * clamp(-d.x * 0.7 + d.z * 0.3, -1.0, 1.0);
    col += uGlow * (exp(-hp * 11.0) * 1.0 + exp(-hp * 3.2) * 0.22) * toward;

    // Stars: sparse, different sizes and tints, twinkling; lost in the haze low down
    vec2 grid = vec2(atan(d.z, d.x) * 150.0, asin(clamp(d.y, -1.0, 1.0)) * 150.0);
    vec2 cell = floor(grid);
    float rnd = hash12(cell);
    vec2 f = fract(grid) - 0.5 - (vec2(hash12(cell + 7.1), hash12(cell + 3.7)) - 0.5) * 0.6;
    float size = 0.05 + 0.1 * hash12(cell + 1.3);
    float twinkle = 0.7 + 0.3 * sin(uTime * (1.5 + rnd * 4.0) + rnd * 90.0);
    float star = step(0.982, rnd) * smoothstep(size, 0.0, length(f)) * twinkle;
    vec3 tint = mix(vec3(1.0, 0.85, 0.7), vec3(0.75, 0.85, 1.0), hash12(cell + 5.9));
    float starVis = smoothstep(0.1, 0.5, h);

    // Clouds: a drifting broken layer. Projected onto a flat ceiling so they bunch up
    // toward the horizon like real ones; their undersides catch the city's orange.
    vec2 cp = d.xz / (hp + 0.12) * 1.6 + vec2(uTime * 0.004, uTime * 0.0015);
    float cloud = smoothstep(0.48, 0.82, fbm(cp)) * smoothstep(0.02, 0.2, hp);
    float thick = smoothstep(0.5, 0.9, fbm(cp * 1.9 + 4.0));
    vec3 cloudCol = mix(uGlow * 0.55 + uMid * 0.5, uMid * 0.35, thick) * (0.5 + 0.9 * exp(-hp * 2.5));

    // Moon: glare, halo, and a silver lining on clouds near it
    float m = max(dot(d, normalize(uMoonDir)), 0.0);
    col += vec3(0.55, 0.6, 0.75) * pow(m, 260.0) * 0.5 + vec3(0.3, 0.34, 0.5) * pow(m, 14.0) * 0.14;
    cloudCol += vec3(0.5, 0.55, 0.7) * pow(m, 10.0) * 0.5;

    col += tint * star * starVis * 1.5 * (1.0 - cloud);
    col = mix(col, cloudCol, cloud * 0.75);

    // High up, the world below the horizon is the city's haze: match the fog exactly so the
    // ground (which ends a few km out) melts into the sky with no edge. The smog glows a few
    // degrees up into the sky too, so the horizon is a soft band, not a line.
    col = mix(col, uBelow, uFlight * (1.0 - smoothstep(-0.03, 0.09, d.y)));

    gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

export const MOON_DIRECTION = new THREE.Vector3(-0.55, 0.42, -0.72).normalize()

// The Moon's face: pale highlands, darker seas, soft edge
function moonTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const x = c.getContext('2d')
  const g = x.createRadialGradient(64, 64, 40, 64, 64, 63)
  g.addColorStop(0, '#f6f2e6')
  g.addColorStop(0.9, '#ece6d6')
  g.addColorStop(1, 'rgba(236,230,214,0)')
  x.fillStyle = g
  x.beginPath()
  x.arc(64, 64, 63, 0, Math.PI * 2)
  x.fill()
  x.globalCompositeOperation = 'source-atop'
  for (const [mx, my, r, a] of [[46, 44, 17, 0.28], [70, 38, 12, 0.22], [80, 60, 15, 0.25], [54, 72, 11, 0.2], [72, 86, 9, 0.16], [36, 62, 8, 0.18]]) {
    const s = x.createRadialGradient(mx, my, 0, mx, my, r)
    s.addColorStop(0, `rgba(90,96,110,${a})`)
    s.addColorStop(1, 'rgba(90,96,110,0)')
    x.fillStyle = s
    x.fillRect(mx - r, my - r, r * 2, r * 2)
  }
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

export function createSky() {
  const group = new THREE.Group()
  group.name = 'Sky'

  const uniforms = {
    uZenith: { value: new THREE.Color('#04091f') },
    uMid: { value: new THREE.Color('#1a2148') },
    uHorizon: { value: new THREE.Color('#3a2a44') },
    uGlow: { value: new THREE.Color('#8a5230') },
    uMoonDir: { value: MOON_DIRECTION.clone() },
    uTime: { value: 0 },
    uBelow: { value: new THREE.Color('#33273a') },
    uFlight: { value: 0 },
  }
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(1, 48, 24),
    new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false, // drawn first, behind everything; never clipped by the far plane
      uniforms,
    }),
  )
  dome.scale.setScalar(9000)
  dome.renderOrder = -10
  dome.frustumCulled = false
  group.add(dome)

  // The Moon disc itself, far away in the same direction
  const moon = new THREE.Mesh(
    new THREE.CircleGeometry(60, 48),
    new THREE.MeshBasicMaterial({ map: moonTexture(), color: new THREE.Color(1.7, 1.7, 1.7), transparent: true, fog: false, depthWrite: false }),
  )
  moon.position.copy(MOON_DIRECTION).multiplyScalar(6000)
  moon.lookAt(0, 0, 0)
  group.add(moon)

  return {
    object: group,
    fogColor: new THREE.Color('#33273a'),
    update(t) {
      uniforms.uTime.value = t
    },
    /** 0..1 as the camera climbs: below the horizon becomes the fog colour */
    setFlight(v) {
      uniforms.uFlight.value = v
    },
    /** The haze colour below the horizon (follows the fog as it warms into city smog) */
    setBelow(color) {
      uniforms.uBelow.value.copy(color)
    },
  }
}
