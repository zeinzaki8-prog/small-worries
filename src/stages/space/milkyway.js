import * as THREE from 'three'
import { noiseGLSL, safeColorGLSL } from './shaders/noise.js'
import { MILKY_WAY_NORMAL } from './config.js'

// Distant nebulae: direction, colour, angular size, brightness
const NEBULAE = [
  { dir: [0.75, 0.55, -0.4], color: '#7a3cff', size: 0.06, strength: 0.03 }, // violet, upper right
  { dir: [-0.85, 0.25, -0.45], color: '#1fb5c9', size: 0.045, strength: 0.02 }, // teal, left
  { dir: [0.2, 0.9, -0.4], color: '#ff4f7b', size: 0.03, strength: 0.018 }, // rose, high up
]

const vertexShader = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const fragmentShader = /* glsl */ `
  uniform vec3 uBandNormal;
  uniform float uBandIntensity;
  uniform vec3 uNebulaDir[3];
  uniform vec3 uNebulaColor[3];
  uniform float uNebulaSize[3];
  uniform float uNebulaStrength[3];
  uniform vec3 uBackground;
  varying vec3 vDir;

  ${noiseGLSL}
  ${safeColorGLSL}

  void main() {
    vec3 d = normalize(vDir);

    // Milky Way: a soft band around a great circle, broken up by clouds and a dark dust lane
    float b = dot(d, uBandNormal);
    float band = exp(-b * b / 0.025);
    float clouds = fbm3(d * 3.0);
    float detail = fbm3(d * 11.0 + 3.1);
    float lane = smoothstep(0.42, 0.7, fbm3(d * 5.0 + 7.0)) * exp(-b * b / 0.004);
    vec3 warmCore = vec3(0.95, 0.78, 0.6);
    vec3 coolArm = vec3(0.45, 0.5, 0.75);
    vec3 col = mix(coolArm, warmCore, smoothstep(0.35, 0.7, clouds));
    col *= band * (0.35 + 0.9 * detail * clouds) * (1.0 - lane * 0.85) * uBandIntensity;

    // Nebulae: wispy coloured clouds
    for (int i = 0; i < 3; i++) {
      float ang = 1.0 - dot(d, uNebulaDir[i]);
      float falloff = exp(-ang / uNebulaSize[i]);
      float wisps = fbm3(d * 7.0 + float(i) * 13.0);
      wisps = smoothstep(0.3, 0.8, wisps);
      col += uNebulaColor[i] * falloff * wisps * uNebulaStrength[i];
    }

    gl_FragColor = vec4(safeColor(uBackground + col), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

export function createMilkyWay({ radius = 900 } = {}) {
  const material = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uBandNormal: { value: MILKY_WAY_NORMAL.clone() },
      uBandIntensity: { value: 0.045 },
      uNebulaDir: { value: NEBULAE.map((n) => new THREE.Vector3(...n.dir).normalize()) },
      uNebulaColor: { value: NEBULAE.map((n) => new THREE.Color(n.color)) },
      uNebulaSize: { value: NEBULAE.map((n) => n.size) },
      uNebulaStrength: { value: NEBULAE.map((n) => n.strength) },
      uBackground: { value: new THREE.Color('#010208') },
    },
  })
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 64, 32), material)
  mesh.name = 'Milky Way'
  mesh.renderOrder = -10
  mesh.frustumCulled = false
  return { object: mesh, uniforms: material.uniforms }
}
