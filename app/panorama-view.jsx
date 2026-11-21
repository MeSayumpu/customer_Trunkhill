'use client'
import { useEffect, useRef, useState } from 'react'

// A 360° photo (equirectangular, about 2:1) drawn as a slowly turning view from inside a sphere, with plain WebGL —
// no 3D library, so the site stays small. Each pixel's viewing ray is turned into a point on the photo in the shader.
// Without WebGL, or when the visitor asks for less motion, the photo is shown flat (cover) or held still.
const vertex = `attribute vec2 p; varying vec2 v; void main(){ v=p; gl_Position=vec4(p,0.,1.); }`
const fragment = `precision mediump float;
varying vec2 v; uniform sampler2D t; uniform float yaw; uniform float pitch; uniform float fov; uniform float aspect;
const float PI=3.14159265;
void main(){
  float f=tan(fov*.5);
  vec3 d=normalize(vec3(v.x*f*aspect, v.y*f, -1.));
  float cp=cos(pitch), sp=sin(pitch);
  d=vec3(d.x, d.y*cp-d.z*sp, d.y*sp+d.z*cp);
  float cy=cos(yaw), sy=sin(yaw);
  d=vec3(d.x*cy+d.z*sy, d.y, -d.x*sy+d.z*cy);
  float u=atan(d.x,-d.z)/(2.*PI)+.5;
  float w=acos(clamp(d.y,-1.,1.))/PI;
  gl_FragColor=texture2D(t, vec2(fract(u), w));
}`

// Photos from 360 cameras are often 8000 px wide; phones draw textures up to their own limit (often 4096).
function fitImage(image, max) {
  const width = Math.min(image.naturalWidth, max, 4096)
  if (width === image.naturalWidth) return image
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = Math.round(width * image.naturalHeight / image.naturalWidth)
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height)
  return canvas
}

// turn: seconds for one full turn.
export function PanoramaView({ src, className, turn = 120 }) {
  const canvas = useRef(null)
  const [flat, setFlat] = useState(false)
  useEffect(() => {
    const element = canvas.current
    const gl = element?.getContext('webgl', { antialias:false, alpha:false, powerPreference:'low-power' })
    if (!gl) { setFlat(true); return }
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    const shader = (type, source) => { const s = gl.createShader(type); gl.shaderSource(s, source); gl.compileShader(s); return s }
    const program = gl.createProgram()
    gl.attachShader(program, shader(gl.VERTEX_SHADER, vertex))
    gl.attachShader(program, shader(gl.FRAGMENT_SHADER, fragment))
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) { setFlat(true); return }
    gl.useProgram(program)
    const buffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, 1,1]), gl.STATIC_DRAW)
    const at = gl.getAttribLocation(program, 'p')
    gl.enableVertexAttribArray(at)
    gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0)
    const uniform = name => gl.getUniformLocation(program, name)
    const texture = gl.createTexture()
    let ready = false, frame = 0, yaw = 0, last = 0, stopped = false

    function size() {
      const ratio = Math.min(devicePixelRatio || 1, 1.5)
      const width = Math.max(1, Math.round(element.clientWidth * ratio)), height = Math.max(1, Math.round(element.clientHeight * ratio))
      if (element.width !== width || element.height !== height) { element.width = width; element.height = height }
      gl.viewport(0, 0, width, height)
      // A wide, short band sees a horizon strip: a narrow vertical field keeps the scene from looking stretched.
      const aspect = width / height
      gl.uniform1f(uniform('aspect'), aspect)
      gl.uniform1f(uniform('fov'), Math.min(1.2, Math.max(0.55, 2.4 / aspect)))
    }
    function draw(time) {
      if (stopped) return
      if (ready) {
        if (last && !still) yaw += Math.min(time - last, 100) / 1000 * Math.PI * 2 / turn
        last = time
        size()
        gl.uniform1f(uniform('yaw'), yaw)
        gl.uniform1f(uniform('pitch'), -0.05)
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
      }
      if (!still) frame = requestAnimationFrame(draw)
    }
    const image = new Image()
    image.decoding = 'async'
    image.onload = () => {
      if (stopped) return
      gl.bindTexture(gl.TEXTURE_2D, texture)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, fitImage(image, gl.getParameter(gl.MAX_TEXTURE_SIZE))) }
      catch { setFlat(true); return }
      gl.uniform1i(uniform('t'), 0)
      ready = true
      element.dataset.ready = ''
      if (still) draw(0)
    }
    image.onerror = () => setFlat(true)
    image.src = src
    // Redraws once more when the band changes size while held still.
    const observer = still ? new ResizeObserver(() => draw(0)) : null
    observer?.observe(element)
    if (!still) frame = requestAnimationFrame(draw)
    const lost = event => { event.preventDefault(); setFlat(true) }
    element.addEventListener('webglcontextlost', lost)
    return () => {
      stopped = true
      cancelAnimationFrame(frame)
      observer?.disconnect()
      element.removeEventListener('webglcontextlost', lost)
      gl.deleteTexture(texture); gl.deleteBuffer(buffer); gl.deleteProgram(program)
    }
  }, [src, turn])
  if (flat) return <img className={className} src={src} alt="" decoding="async"/>
  return <canvas ref={canvas} className={className} aria-hidden="true"/>
}
