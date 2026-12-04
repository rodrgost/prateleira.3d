import { PlaneGeometry } from 'three'
import { Reflector } from 'three/examples/jsm/objects/Reflector.js'
import { GROUND_SIZE } from './groundTexture'

// Shared by the live viewer and thumbnail renderer so both reflect the actual model.
export function createGroundMirror(frosted: boolean) {
  const mirror = new Reflector(new PlaneGeometry(GROUND_SIZE, GROUND_SIZE), {
    color: frosted ? 0xa8adb3 : 0x7f7f7f,
    textureWidth: 512,
    textureHeight: 512,
    clipBias: 0.003,
    multisample: 0,
    shader: {
      uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null } },
      vertexShader: `
        uniform mat4 textureMatrix;
        varying vec4 vUv;
        #include <common>
        #include <logdepthbuf_pars_vertex>
        void main() {
          vUv = textureMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          #include <logdepthbuf_vertex>
        }
      `,
      fragmentShader: `
        uniform vec3 color;
        uniform sampler2D tDiffuse;
        varying vec4 vUv;
        #include <logdepthbuf_pars_fragment>
        void main() {
          #include <logdepthbuf_fragment>
          vec2 uv = vUv.xy / vUv.w;
          vec3 reflection = vec3(0.0);
          ${frosted ? `
            float total = 0.0;
            for (int x = -2; x <= 2; x++) {
              for (int y = -2; y <= 2; y++) {
                vec2 offset = vec2(float(x), float(y));
                float weight = exp(-dot(offset, offset) / 3.0);
                reflection += texture2D(tDiffuse, clamp(uv + offset * 0.007, 0.0, 1.0)).rgb * weight;
                total += weight;
              }
            }
            reflection = mix(reflection / total, color * 0.45, 0.24);
          ` : 'reflection = texture2D(tDiffuse, uv).rgb;'}
          gl_FragColor = vec4(reflection, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    },
  })
  mirror.rotation.x = -Math.PI / 2
  return mirror
}

export function disposeGroundMirror(mirror: Reflector) {
  mirror.geometry.dispose()
  mirror.dispose()
}
