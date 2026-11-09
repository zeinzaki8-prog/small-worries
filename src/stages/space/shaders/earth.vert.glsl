varying vec2 vUv;
varying vec3 vNormalW;   // smooth sphere normal, world space
varying vec3 vTangentW;  // +u direction on the sphere, world space
varying vec3 vPosW;

void main() {
  vUv = uv;

  // Analytic tangent for three.js SphereGeometry: d(position)/d(u) = (z, 0, -x).
  // The poles have a zero tangent; the fragment shader guards against it.
  vec3 tangentObj = vec3(position.z, 0.0, -position.x);

  mat3 m = mat3(modelMatrix); // rotation + uniform scale only
  vNormalW = normalize(m * normal);
  vTangentW = m * tangentObj;

  vec4 posW = modelMatrix * vec4(position, 1.0);
  vPosW = posW.xyz;
  gl_Position = projectionMatrix * viewMatrix * posW;
}
