import { BX, BY, BZ, LX, LY, LZ, SLICE, SX, SY, SZ, type VoxelGrid } from '../core/grid';
import { IS_EMISSIVE, M, MATERIALS } from '../core/materials';
import type { Vec3 } from '../core/raycast';
import type { Flash } from '../sim/sim';
import type { World } from '../worlds';
import { CUBE_STRIDE, type CubeBatch } from './cubes';
import { environment } from './environment';
import { LightVolume } from './lightVolume';
import { BLUR_FS, BRIGHT_FS, CUBES_FS, CUBES_VS, FULLSCREEN_VS, GRADE_FS, SMOOTH_FS, TRACE_FS } from './shaders';

const MAX_FLASHES = 8;

export interface View {
  eye: Vec3;
  right: Vec3;
  up: Vec3;
  forward: Vec3;
  /** Vertical field of view in radians. */
  fov: number;
}

export interface FrameInput {
  view: View;
  world: World;
  /** Day-to-night slider. */
  light: number;
  time: number;
  flashes: readonly Flash[];
  cubes: CubeBatch;
  brush: { center: Vec3; radius: number; cube: boolean } | null;
  /** Material around the eye, 0 in the open. */
  eyeMaterial: number;
}

interface Program {
  handle: WebGLProgram;
  at(name: string): WebGLUniformLocation | null;
}

interface Target {
  texture: WebGLTexture;
  frame: WebGLFramebuffer;
  width: number;
  height: number;
}

export class Renderer {
  /** Size of the traced picture. */
  width = 0;
  height = 0;
  /** Time spent in the last voxel texture upload, and how many slices it covered. */
  lastUpload = { ms: 0, slices: 0 };

  private readonly gl: WebGL2RenderingContext;
  private readonly lightVolume = new LightVolume();
  private readonly programs: Record<'trace' | 'cubes' | 'bright' | 'blur' | 'grade' | 'smooth', Program>;
  private readonly voxels: WebGLTexture;
  private readonly bricks: WebGLTexture;
  private readonly light: WebGLTexture;
  private readonly fullscreen: WebGLVertexArrayObject;
  private readonly cubeArray: WebGLVertexArrayObject;
  private readonly cubeInstances: WebGLBuffer;
  private readonly hdr: boolean;
  private scene: Target | null = null;
  private depth: WebGLRenderbuffer | null = null;
  private graded: Target | null = null;
  private bloom: Target[] = [];
  private readonly flashPos = new Float32Array(MAX_FLASHES * 4);
  private readonly flashCol = new Float32Array(MAX_FLASHES * 3);

  /** Compiles everything without blocking the page while the driver works. */
  static async create(canvas: HTMLCanvasElement): Promise<Renderer> {
    const gl = canvas.getContext('webgl2', {
      alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance',
    });
    if (gl === null) throw new Error('This browser or graphics driver does not offer WebGL 2.');
    const sources = {
      trace: [FULLSCREEN_VS, TRACE_FS],
      cubes: [CUBES_VS, CUBES_FS],
      bright: [FULLSCREEN_VS, BRIGHT_FS],
      blur: [FULLSCREEN_VS, BLUR_FS],
      grade: [FULLSCREEN_VS, GRADE_FS],
      smooth: [FULLSCREEN_VS, SMOOTH_FS],
    } as const;
    const names = Object.keys(sources) as (keyof typeof sources)[];
    const started = names.map((name) => startProgram(gl, sources[name][0], sources[name][1]));
    const parallel = gl.getExtension('KHR_parallel_shader_compile');
    if (parallel !== null) {
      while (!started.every((p) => gl.getProgramParameter(p.handle, parallel.COMPLETION_STATUS_KHR) === true)) {
        await new Promise((resolve) => setTimeout(resolve, 16));
      }
    }
    const programs = Object.fromEntries(names.map((name, k) => [name, finishProgram(gl, name, started[k]!)]));
    return new Renderer(gl, programs as Renderer['programs']);
  }

  private constructor(gl: WebGL2RenderingContext, programs: Renderer['programs']) {
    this.gl = gl;
    this.programs = programs;
    this.hdr = gl.getExtension('EXT_color_buffer_float') !== null || gl.getExtension('EXT_color_buffer_half_float') !== null;

    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    this.voxels = this.volume(gl.R8UI, SX, SY, SZ, gl.NEAREST);
    this.bricks = this.volume(gl.R8UI, BX, BY, BZ, gl.NEAREST);
    this.light = this.volume(gl.RGBA16F, LX, LY, LZ, gl.LINEAR);

    this.fullscreen = gl.createVertexArray()!;
    this.cubeArray = gl.createVertexArray()!;
    this.cubeInstances = gl.createBuffer()!;
    this.buildCube();
    this.uploadMaterials();
  }

  /** Reallocates the targets when the size changed. `scale` is relative to the canvas backing store. */
  resize(canvasWidth: number, canvasHeight: number, scale: number): void {
    const { gl } = this;
    const canvas = gl.canvas as HTMLCanvasElement;
    if (canvas.width !== canvasWidth || canvas.height !== canvasHeight) {
      canvas.width = canvasWidth;
      canvas.height = canvasHeight;
    }
    const width = Math.max(16, Math.round(canvasWidth * scale));
    const height = Math.max(16, Math.round(canvasHeight * scale));
    if (width === this.width && height === this.height) return;
    this.width = width;
    this.height = height;

    for (const t of [this.scene, this.graded, ...this.bloom]) {
      if (t === null) continue;
      gl.deleteTexture(t.texture);
      gl.deleteFramebuffer(t.frame);
    }
    gl.deleteRenderbuffer(this.depth);
    this.scene = this.target(width, height, this.hdr);
    this.depth = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, width, height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.scene.frame);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.depth);
    this.graded = this.target(width, height, false);
    this.bloom = [4, 4, 16, 16].map((d) =>
      this.target(Math.max(4, Math.round(width / d)), Math.max(4, Math.round(height / d)), this.hdr),
    );
  }

  /** Sends changed slices, bricks and light to the GPU. */
  sync(grid: VoxelGrid, lightBudgetMs: number): void {
    const { gl } = this;
    const runs = grid.takeDirtySlices();
    if (runs.length > 0) {
      const start = performance.now();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_3D, this.voxels);
      let slices = 0;
      for (const { z, count } of runs) {
        gl.texSubImage3D(gl.TEXTURE_3D, 0, 0, 0, z, SX, SY, count, gl.RED_INTEGER, gl.UNSIGNED_BYTE, grid.data, z * SLICE);
        slices += count;
      }
      this.lastUpload = { ms: performance.now() - start, slices };
    }
    if (grid.bricksDirty) {
      grid.bricksDirty = false;
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_3D, this.bricks);
      gl.texSubImage3D(gl.TEXTURE_3D, 0, 0, 0, 0, BX, BY, BZ, gl.RED_INTEGER, gl.UNSIGNED_BYTE, grid.bricks);
    }
    this.lightVolume.update(grid, lightBudgetMs);
    if (this.lightVolume.ready) {
      this.lightVolume.ready = false;
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_3D, this.light);
      gl.texSubImage3D(gl.TEXTURE_3D, 0, 0, 0, 0, LX, LY, LZ, gl.RGBA, gl.FLOAT, this.lightVolume.output);
    }
  }

  draw(input: FrameInput): void {
    const { gl, scene, graded } = this;
    if (scene === null || graded === null) return;
    const { view, world } = input;
    const env = environment(input.light, world.azimuth);
    const tanY = Math.tan(view.fov / 2);
    const tanX = (tanY * this.width) / this.height;

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_3D, this.voxels);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_3D, this.bricks);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_3D, this.light);

    const common = (p: Program): void => {
      gl.useProgram(p.handle);
      gl.uniform3fv(p.at('uEye'), view.eye);
      gl.uniform3fv(p.at('uRight'), view.right);
      gl.uniform3fv(p.at('uUp'), view.up);
      gl.uniform3fv(p.at('uFwd'), view.forward);
      gl.uniform2f(p.at('uTan'), tanX, tanY);
      gl.uniform3fv(p.at('uLightDir'), env.lightDir);
      gl.uniform3fv(p.at('uLightColor'), env.lightColor);
      gl.uniform3fv(p.at('uAmbient'), env.ambient);
      gl.uniform1i(p.at('uLight'), 2);
      gl.uniform1i(p.at('uFlashCount'), flashCount);
      gl.uniform4fv(p.at('uFlashPos'), this.flashPos);
      gl.uniform3fv(p.at('uFlashCol'), this.flashCol);
    };
    const flashCount = this.packFlashes(input.flashes);

    gl.bindFramebuffer(gl.FRAMEBUFFER, scene.frame);
    gl.viewport(0, 0, this.width, this.height);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);

    const p = this.programs.trace;
    common(p);
    gl.depthFunc(gl.ALWAYS);
    gl.uniform1i(p.at('uVox'), 0);
    gl.uniform1i(p.at('uBricks'), 1);
    gl.uniform1ui(p.at('uEyeSkip'), input.eyeMaterial === 0 ? 0 : (1 << input.eyeMaterial) >>> 0);
    gl.uniform1f(p.at('uTime'), input.time);
    gl.uniform3fv(p.at('uSunDir'), env.sunDir);
    gl.uniform3fv(p.at('uZenith'), env.zenith);
    gl.uniform3fv(p.at('uHorizon'), env.horizon);
    gl.uniform3fv(p.at('uGlow'), env.glow);
    gl.uniform1f(p.at('uStars'), env.stars * (world.rain ? 0.15 : 1));
    gl.uniform1f(p.at('uFog'), world.rain ? 0.0026 : 0.0017);
    gl.uniform1f(p.at('uHaze'), world.rain ? 0.0013 : 0.0011);
    gl.uniform1f(p.at('uRain'), world.rain ? 1 : 0);
    gl.uniform3fv(p.at('uGroundColor'), world.ground.color);
    gl.uniform1f(p.at('uGroundReflect'), world.ground.reflect);
    gl.uniform1i(p.at('uGroundWater'), world.ground.water ? 1 : 0);
    const b = input.brush;
    gl.uniform4f(p.at('uBrush'), b?.center[0] ?? 0, b?.center[1] ?? 0, b?.center[2] ?? 0, b?.radius ?? 0);
    gl.uniform1i(p.at('uBrushCube'), b?.cube === true ? 1 : 0);
    gl.bindVertexArray(this.fullscreen);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    if (input.cubes.count > 0) {
      common(this.programs.cubes);
      gl.depthFunc(gl.LESS);
      gl.enable(gl.CULL_FACE);
      gl.bindVertexArray(this.cubeArray);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.cubeInstances);
      gl.bufferData(gl.ARRAY_BUFFER, input.cubes.data, gl.STREAM_DRAW, 0, input.cubes.count * CUBE_STRIDE);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, input.cubes.count);
      gl.disable(gl.CULL_FACE);
    }
    gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(this.fullscreen);
    this.post(scene, graded, env.exposure);
  }

  private post(scene: Target, graded: Target, exposure: number): void {
    const { gl } = this;
    const [a, a2, b, b2] = this.bloom as [Target, Target, Target, Target];
    const pass = (p: Program, source: Target, to: Target | null): void => {
      gl.useProgram(p.handle);
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, source.texture);
      gl.uniform1i(p.at('uSrc'), 3);
      gl.bindFramebuffer(gl.FRAMEBUFFER, to?.frame ?? null);
      gl.viewport(0, 0, to?.width ?? gl.drawingBufferWidth, to?.height ?? gl.drawingBufferHeight);
    };
    const draw = (): void => gl.drawArrays(gl.TRIANGLES, 0, 3);
    const { bright, blur, grade, smooth } = this.programs;

    const shrink = (from: Target, to: Target, threshold: number): void => {
      pass(bright, from, to);
      gl.uniform2f(bright.at('uTexel'), 1 / from.width, 1 / from.height);
      gl.uniform1f(bright.at('uThreshold'), threshold);
      draw();
    };
    const soften = (t: Target, spare: Target): void => {
      pass(blur, t, spare);
      gl.uniform2f(blur.at('uStep'), 1 / t.width, 0);
      draw();
      pass(blur, spare, t);
      gl.uniform2f(blur.at('uStep'), 0, 1 / t.height);
      draw();
    };
    shrink(scene, a, 1.1);
    soften(a, a2);
    shrink(a, b, 0);
    soften(b, b2);

    pass(grade, scene, graded);
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, a.texture);
    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_2D, b.texture);
    gl.uniform1i(grade.at('uBloomA'), 4);
    gl.uniform1i(grade.at('uBloomB'), 5);
    gl.uniform1f(grade.at('uExposure'), exposure);
    gl.uniform1f(grade.at('uBloom'), 0.8);
    draw();

    pass(smooth, graded, null);
    gl.uniform2f(smooth.at('uTexel'), 1 / graded.width, 1 / graded.height);
    draw();
  }

  /** Brightest first, since the first one casts shadows. */
  private packFlashes(flashes: readonly Flash[]): number {
    const strength = (f: Flash): number => (f.color[0] + f.color[1] + f.color[2]) * (f.life / f.fullLife);
    const sorted = [...flashes].sort((a, b) => strength(b) - strength(a)).slice(0, MAX_FLASHES);
    sorted.forEach((f, k) => {
      const fade = (f.life / f.fullLife) ** 1.5;
      this.flashPos.set([f.x, f.y, f.z, f.radius], k * 4);
      this.flashCol.set([f.color[0] * fade, f.color[1] * fade, f.color[2] * fade], k * 3);
    });
    return sorted.length;
  }

  private uploadMaterials(): void {
    const { gl } = this;
    const colors = new Float32Array(32 * 4);
    const surfaces = new Float32Array(32 * 4);
    let open = (1 << M.AIR) | (1 << M.GLASS) | (1 << M.WATER);
    MATERIALS.forEach((m, id) => {
      colors.set([...m.color, m.emission], id * 4);
      surfaces.set([m.f0, m.pattern, m.variation, 0], id * 4);
      if (IS_EMISSIVE[id] !== 0) open |= 1 << id;
    });
    const p = this.programs.trace;
    gl.useProgram(p.handle);
    gl.uniform4fv(p.at('uMat'), colors);
    gl.uniform4fv(p.at('uSurf'), surfaces);
    gl.uniform1ui(p.at('uOpen'), open >>> 0);
  }

  private volume(format: number, width: number, height: number, depth: number, filter: number): WebGLTexture {
    const { gl } = this;
    const texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_3D, texture);
    gl.texStorage3D(gl.TEXTURE_3D, 1, format, width, height, depth);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, filter);
    for (const wrap of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) {
      gl.texParameteri(gl.TEXTURE_3D, wrap, gl.CLAMP_TO_EDGE);
    }
    return texture;
  }

  private target(width: number, height: number, hdr: boolean): Target {
    const { gl } = this;
    const texture = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, hdr ? gl.RGBA16F : gl.RGBA8, width, height);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const frame = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    return { texture, frame, width, height };
  }

  private buildCube(): void {
    const { gl } = this;
    const vertices: number[] = [];
    for (let axis = 0; axis < 3; axis++)
      for (const side of [-1, 1]) {
        const corner = (u: number, v: number): number[] => {
          const p = [0, 0, 0];
          p[axis] = side * 0.5;
          p[(axis + 1) % 3] = u * 0.5;
          p[(axis + 2) % 3] = v * 0.5 * side;
          const n = [0, 0, 0];
          n[axis] = side;
          return [...p, ...n];
        };
        vertices.push(
          ...corner(-1, -1), ...corner(1, -1), ...corner(1, 1),
          ...corner(-1, -1), ...corner(1, 1), ...corner(-1, 1),
        );
      }
    gl.bindVertexArray(this.cubeArray);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.cubeInstances);
    let offset = 0;
    for (const [location, size] of [[2, 3], [3, 3], [4, 4], [5, 4], [6, 1]] as const) {
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, size, gl.FLOAT, false, CUBE_STRIDE * 4, offset * 4);
      gl.vertexAttribDivisor(location, 1);
      offset += size;
    }
    gl.bindVertexArray(null);
  }
}

interface Pending {
  handle: WebGLProgram;
  shaders: WebGLShader[];
}

function startProgram(gl: WebGL2RenderingContext, vertex: string, fragment: string): Pending {
  const handle = gl.createProgram();
  const shaders = ([[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const).map(([type, source]) => {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(handle, shader);
    return shader;
  });
  gl.linkProgram(handle);
  return { handle, shaders };
}

function finishProgram(gl: WebGL2RenderingContext, name: string, { handle, shaders }: Pending): Program {
  if (gl.getProgramParameter(handle, gl.LINK_STATUS) !== true && !gl.isContextLost()) {
    const log = [gl.getProgramInfoLog(handle), ...shaders.map((s) => gl.getShaderInfoLog(s))].filter(Boolean).join('\n');
    throw new Error(`The ${name} shader did not compile: ${log}`);
  }
  for (const s of shaders) gl.deleteShader(s);
  const locations = new Map<string, WebGLUniformLocation | null>();
  return {
    handle,
    at(uniform) {
      let location = locations.get(uniform);
      if (location === undefined) {
        location = gl.getUniformLocation(handle, uniform);
        locations.set(uniform, location);
      }
      return location;
    },
  };
}
