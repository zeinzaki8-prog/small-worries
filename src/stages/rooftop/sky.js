import * as THREE from 'three'

// Cairo night sky: deep violet zenith, an orange-brown glow on the horizon from the city's
// light pollution, only the brightest stars, and the Moon (same one you'll see from orbit).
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
  uniform vec3 uHorizon;
  uniform vec3 uGlow;
  uniform vec3 uMoonDir;
  varying vec3 vDir;

  float hash12(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  void main() {
    vec3 d = normalize(vDir);
    float h = clamp(d.y, -0.2, 1.0);
    vec3 col = mix(uHorizon, uZenith, smoothstep(-0.02, 0.55, h));
    // City glow hugging the horizon
    col += uGlow * exp(-max(h, 0.0) * 9.0) * 0.9;

    // Sparse stars (light pollution leaves only the bright ones), fading toward the horizon
    vec2 grid = vec2(atan(d.z, d.x) * 180.0, asin(clamp(d.y, -1.0, 1.0)) * 180.0);
    vec2 cell = floor(grid);
    float rnd = hash12(cell);
    vec2 f = fract(grid) - 0.5 - (vec2(hash12(cell + 7.1), hash12(cell + 3.7)) - 0.5) * 0.6;
    float star = step(0.985, rnd) * smoothstep(0.12, 0.0, length(f));
    col += vec3(0.85, 0.9, 1.0) * star * smoothstep(0.12, 0.45, h) * 1.4;

    // Moon halo
    float m = max(dot(d, normalize(uMoonDir)), 0.0);
    col += vec3(0.55, 0.6, 0.75) * pow(m, 220.0) * 0.6 + vec3(0.3, 0.32, 0.45) * pow(m, 18.0) * 0.12;

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

export const MOON_DIRECTION = new THREE.Vector3(-0.55, 0.42, -0.72).normalize()

export function createSky() {
  const group = new THREE.Group()
  group.name = 'Sky'

  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(1, 48, 24),
    new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false, // drawn first, behind everything; never clipped by the far plane
      uniforms: {
        uZenith: { value: new THREE.Color('#060818') },
        uHorizon: { value: new THREE.Color('#30243a') },
        uGlow: { value: new THREE.Color('#86502e') },
        uMoonDir: { value: MOON_DIRECTION.clone() },
      },
    }),
  )
  dome.scale.setScalar(9000)
  dome.renderOrder = -10
  dome.frustumCulled = false
  group.add(dome)

  // The Moon disc itself, far away in the same direction
  const moon = new THREE.Mesh(
    new THREE.CircleGeometry(60, 48),
    new THREE.MeshBasicMaterial({ color: new THREE.Color('#f3efe2').multiplyScalar(1.6), fog: false }),
  )
  moon.position.copy(MOON_DIRECTION).multiplyScalar(6000)
  moon.lookAt(0, 0, 0)
  group.add(moon)

  return { object: group, fogColor: new THREE.Color('#35262c') }
}
