import * as THREE from 'three'

// Streaks live in CAMERA space (children of the camera) at a fixed depth, so they always
// cross the visible sky regardless of where the camera drifts. Earth still occludes them.
const DEPTH = 300

const vertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const fragmentShader = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying vec2 vUv;
  void main() {
    // vUv.x: 0 = end of tail, 1 = head. vUv.y: across the streak.
    float across = 1.0 - abs(vUv.y * 2.0 - 1.0);
    float tail = vUv.x * vUv.x * vUv.x;
    float head = smoothstep(0.9, 1.0, vUv.x);
    float a = (tail * across * across + head * across) * uOpacity;
    vec3 c = mix(uColor, vec3(1.0), head * 0.7) * a * 2.5;
    gl_FragColor = vec4(c, 1.0);
  }
`

const COLORS = {
  normal: new THREE.Color('#cfe0ff'),
  green: new THREE.Color('#7dffb0'), // magnesium/nickel
  orange: new THREE.Color('#ffb36b'), // sodium
}

export function createShootingStars({ camera, poolSize = 4 }) {
  const group = new THREE.Group()
  group.name = 'Shooting stars'
  camera.add(group)

  // Head at x=0, tail extends to x=-1, so scale.x is the tail length
  const geometry = new THREE.PlaneGeometry(1, 1)
  geometry.translate(-0.5, 0, 0)

  const pool = []
  for (let i = 0; i < poolSize; i++) {
    const material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: { uColor: { value: COLORS.normal.clone() }, uOpacity: { value: 0 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
    const mesh = new THREE.Mesh(geometry, material)
    mesh.visible = false
    mesh.frustumCulled = false
    group.add(mesh)
    pool.push({ mesh, material, alive: false, age: 0, life: 1, vx: 0, vy: 0, maxTail: 40, thick: 0.5 })
  }

  let untilNext = 2 + Math.random() * 3
  let enabled = true

  function spawn() {
    const s = pool.find((p) => !p.alive)
    if (!s) return
    const halfH = DEPTH * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
    const halfW = halfH * camera.aspect

    // Start in the upper sky (Earth fills the lower part); travel mostly downward
    const x = (Math.random() * 1.8 - 0.9) * halfW
    const y = (0.4 + Math.random() * 0.55) * halfH // above the Earth's horizon
    const goingLeft = x > 0 ? Math.random() < 0.7 : Math.random() < 0.3
    const angle = THREE.MathUtils.degToRad(goingLeft ? 200 + Math.random() * 45 : -20 - Math.random() * 45)
    const speed = halfH * (1.1 + Math.random() * 1.2)

    const fireball = Math.random() < 0.08
    s.alive = true
    s.age = 0
    s.life = fireball ? 1.6 + Math.random() * 0.6 : 0.5 + Math.random() * 0.7
    s.vx = Math.cos(angle) * speed
    s.vy = Math.sin(angle) * speed
    s.maxTail = halfH * (fireball ? 0.55 : 0.25 + Math.random() * 0.2)
    s.thick = halfH * (fireball ? 0.012 : 0.005 + Math.random() * 0.003)
    s.peak = fireball ? 1.6 : 0.6 + Math.random() * 0.5
    s.material.uniforms.uColor.value.copy(
      fireball ? (Math.random() < 0.5 ? COLORS.green : COLORS.orange) : COLORS.normal,
    )
    s.mesh.position.set(x, y, -DEPTH)
    s.mesh.rotation.z = angle
    s.mesh.visible = true
  }

  return {
    object: group,
    set enabled(v) {
      enabled = v
    },
    get enabled() {
      return enabled
    },
    spawn,
    update(dt) {
      if (enabled) {
        untilNext -= dt
        if (untilNext <= 0) {
          spawn()
          // Occasionally a second one soon after, like a small shower
          untilNext = Math.random() < 0.15 ? 0.5 + Math.random() * 0.8 : 7 + Math.random() * 12
        }
      }
      for (const s of pool) {
        if (!s.alive) continue
        s.age += dt
        const p = s.age / s.life
        if (p >= 1) {
          s.alive = false
          s.mesh.visible = false
          continue
        }
        s.mesh.position.x += s.vx * dt
        s.mesh.position.y += s.vy * dt
        // Tail grows in, then the whole streak fades as it burns out
        const tail = Math.min(1, p * 4) * s.maxTail
        s.mesh.scale.set(Math.max(tail, 0.001), s.thick, 1)
        s.material.uniforms.uOpacity.value = Math.sin(Math.PI * Math.min(p * 1.3, 1)) * s.peak
      }
    },
  }
}
