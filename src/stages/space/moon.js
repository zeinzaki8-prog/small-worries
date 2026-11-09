import * as THREE from 'three'
import { noiseGLSL, safeColorGLSL } from './shaders/noise.js'

// A small procedural Moon: dark maria, crater speckle, lit by the same sun as the Earth.
const vertexShader = /* glsl */ `
  varying vec3 vLocal;
  varying vec3 vNormalW;
  void main() {
    vLocal = normalize(position);
    vNormalW = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
  }
`

const fragmentShader = /* glsl */ `
  uniform vec3 uSunDir;
  uniform float uSunIntensity;
  varying vec3 vLocal;
  varying vec3 vNormalW;
  ${noiseGLSL}
  ${safeColorGLSL}

  float craters(vec3 p) {
    // Cheap crater-ish speckle: sharpened noise valleys
    float n = noise3(p);
    return smoothstep(0.62, 0.8, n) - smoothstep(0.8, 0.95, n) * 0.6;
  }

  void main() {
    vec3 p = vLocal;
    float maria = smoothstep(0.48, 0.62, fbm3(p * 2.2 + 4.0));
    float albedo = mix(0.62, 0.3, maria);
    albedo *= 0.85 + 0.25 * fbm3(p * 9.0);
    albedo += 0.12 * craters(p * 18.0) + 0.08 * craters(p * 40.0 + 2.0);

    vec3 N = normalize(vNormalW);
    float diff = max(dot(N, normalize(uSunDir)), 0.0);
    // Lunar regolith stays bright to the terminator (no Lambert falloff) - softened here
    float light = smoothstep(0.0, 0.25, diff) * 0.6 + diff * 0.4;
    vec3 col = vec3(0.96, 0.94, 0.9) * albedo * light * uSunIntensity * 1.1;
    // Earthshine: the dark side faintly lit by Earth
    col += vec3(0.04, 0.05, 0.07) * albedo * (1.0 - smoothstep(0.0, 0.2, diff));

    gl_FragColor = vec4(safeColor(col), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

/**
 * Places the Moon at a fixed spot in the sky, chosen relative to the resting camera
 * (screen offset in tan units), far enough that camera drift doesn't move it noticeably.
 */
export function createMoon({ sunDir, sunIntensity, camera, lookAt, screenOffset = [0.24, 0.2], distance = 40, radius = 0.55 }) {
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 64, 32),
    new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: { uSunDir: sunDir, uSunIntensity: sunIntensity } }),
  )
  mesh.name = 'Moon'

  const forward = lookAt.clone().sub(camera.position).normalize()
  const right = new THREE.Vector3().crossVectors(forward, camera.up).normalize()
  const up = new THREE.Vector3().crossVectors(right, forward).normalize()
  const dir = forward
    .clone()
    .addScaledVector(right, screenOffset[0])
    .addScaledVector(up, screenOffset[1])
    .normalize()
  mesh.position.copy(camera.position).addScaledVector(dir, distance)
  mesh.rotation.y = 2.1 // which face is toward us

  return { object: mesh }
}
