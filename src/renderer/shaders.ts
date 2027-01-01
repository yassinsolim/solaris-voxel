/** GLSL ES 3.00 sources. World space is voxel units; see `trace()` for the ray tracer itself. */

const HEADER = `#version 300 es
precision highp float;
precision highp int;
precision highp usampler3D;
precision highp sampler3D;
precision highp sampler2D;
`;

/** Shared by the trace and the particle shaders. */
const LIGHTS = `
uniform vec4 uFlashPos[8];
uniform vec3 uFlashCol[8];
uniform int uFlashCount;
uniform sampler3D uLight;

const vec3 DIM = vec3(128., 64., 128.);

/** RGB glow from emissive voxels and, in alpha, visible sky. Fades out away from the map. */
vec4 lightAt(vec3 p) {
  vec3 q = clamp(p, vec3(2.), DIM - 2.);
  vec4 l = textureLod(uLight, q / DIM, 0.);
  float off = length(p - q);
  // Many signs add up in one cell: bright light levels off, dim light stays as it is.
  vec3 glow = l.rgb / (1. + 1.6 * max(l.r, max(l.g, l.b)));
  return vec4(glow * exp(-off * .09), mix(1., l.a, exp(-off * .25)));
}

float falloff(vec3 d, float radius) {
  float q = dot(d, d) / (radius * radius);
  float w = max(0., 1. - q * q);
  return w * w / (1. + q * 14.);
}
`;

export const FULLSCREEN_VS = `#version 300 es
out vec2 vUv;
void main() {
  vUv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(vUv * 2. - 1., 0., 1.);
}`;

export const TRACE_FS = `${HEADER}
in vec2 vUv;
out vec4 outColor;

uniform usampler3D uVox;
uniform usampler3D uBricks;
uniform vec4 uMat[32];    // colour, emission
uniform vec4 uSurf[32];   // reflectance, pattern, variation
uniform vec3 uEye, uRight, uUp, uFwd;
uniform vec2 uTan;
uniform uint uEyeSkip;
uniform float uTime;
uniform vec3 uLightDir, uLightColor, uSunDir, uZenith, uHorizon, uGlow, uAmbient;
uniform float uStars, uFog, uHaze, uRain;
uniform vec3 uGroundColor;
uniform float uGroundReflect;
uniform bool uGroundWater;
uniform vec4 uBrush;      // centre, radius; radius 0 hides it
uniform bool uBrushCube;
uniform uint uOpen;       // materials that cast no ambient occlusion
${LIGHTS}

const uint GLASS = 7u;
const uint WATER = 8u;
const uint FIRE = 28u;
const uint GROUND = 31u;
const uint CLEAR = (1u << GLASS) | (1u << WATER);
/** Absorption of water per voxel. */
const vec3 WATER_LOSS = vec3(.34, .09, .07);
/** The ground outside the map lies level with the two base layers inside it. */
const float GROUND_Y = 2.;
const float NEAR = .1, FAR = 1200.;
const float MISS = 1e5;

struct Hit {
  float t;
  ivec3 cell;
  vec3 n;
  uint mat;
};

float hash(vec3 p) {
  p = fract(p * vec3(.1031, .11369, .13787));
  p += dot(p, p.yzx + 19.19);
  return fract((p.x + p.y) * p.z);
}

float hash2(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(hash2(i), hash2(i + vec2(1, 0)), f.x), mix(hash2(i + vec2(0, 1)), hash2(i + 1.), f.x), f.y);
}

/** One-hot mask of the smallest component. */
vec3 nextAxis(vec3 s) {
  return s.x < s.y ? (s.x < s.z ? vec3(1, 0, 0) : vec3(0, 0, 1)) : (s.y < s.z ? vec3(0, 1, 0) : vec3(0, 0, 1));
}

/**
 * Amanatides-Woo traversal at two levels: 8-voxel bricks, and single voxels inside the bricks that hold any.
 * \`skip\` is a bit mask of materials to pass through. \`leave\` is where the ray exits the volume, or -1.
 */
bool trace(vec3 ro, vec3 rd, float tMax, uint skip, out Hit hit, out float leave) {
  vec3 inv = 1. / rd;
  vec3 a = -ro * inv, b = (DIM - ro) * inv;
  vec3 lo = min(a, b), hi = max(a, b);
  float enter = max(max(lo.x, lo.y), lo.z);
  leave = min(min(hi.x, hi.y), hi.z);
  hit.t = MISS;
  if (enter >= leave || leave <= 0.) { leave = -1.; return false; }
  if (enter > tMax) return false;

  ivec3 dir = ivec3(sign(rd));
  vec3 ahead = step(0., rd);
  vec3 delta = abs(inv);
  float t = max(enter, 0.);
  vec3 axis = enter > 0. ? vec3(equal(lo, vec3(enter))) : vec3(0);
  ivec3 brick = clamp(ivec3(floor((ro + rd * t) / 8.)), ivec3(0), ivec3(15, 7, 15));
  vec3 brickSide = ((vec3(brick) + ahead) * 8. - ro) * inv;

  for (int i = 0; i < 40; i++) {
    if (texelFetch(uBricks, brick, 0).r != 0u) {
      ivec3 first = brick * 8, last = first + 7;
      ivec3 cell = clamp(ivec3(floor(ro + rd * t)), first, last);
      vec3 side = (vec3(cell) + ahead - ro) * inv;
      vec3 face = axis;
      float tc = t;
      for (int j = 0; j < 23; j++) {
        uint m = texelFetch(uVox, cell, 0).r;
        if (m != 0u && ((skip >> m) & 1u) == 0u) {
          if (tc > tMax) return false;
          hit = Hit(tc, cell, -face * vec3(dir), m);
          return true;
        }
        face = nextAxis(side);
        tc = dot(side, face);
        cell += ivec3(face) * dir;
        if (any(lessThan(cell, first)) || any(greaterThan(cell, last))) break;
        side += face * delta;
      }
    }
    axis = nextAxis(brickSide);
    t = dot(brickSide, axis);
    if (t > tMax) return false;
    brick += ivec3(axis) * dir;
    if (any(lessThan(brick, ivec3(0))) || any(greaterThan(brick, ivec3(15, 7, 15)))) return false;
    brickSide += axis * delta * 8.;
  }
  return false;
}

vec3 sky(vec3 rd, float disc) {
  float h = max(rd.y, 0.);
  vec3 c = mix(uHorizon, uZenith, pow(h, .5));
  float s = max(dot(rd, uSunDir), 0.);
  c += uGlow * (pow(s, 6.) * .35 + pow(s, 48.) * .6) * smoothstep(-.12, .05, rd.y);
  if (rd.y > .01) {
    // One flat layer of cloud, lit from the sun's side.
    vec2 q = rd.xz / (rd.y + .12) * 1.6 + uTime * .006;
    float n = vnoise(q) * .55 + vnoise(q * 2.1 + 5.) * .28 + vnoise(q * 4.3 + 9.) * .17;
    float cover = smoothstep(.5, .82, n) * smoothstep(.01, .22, rd.y) * .75;
    vec3 lit = uHorizon * .75 + uGlow * .5 + uLightColor * .1 * (.4 + s);
    c = mix(c, lit, cover * (1. - uStars * .65));
    // Ripples would smear a mirrored star into a long streak, so only the direct view has them.
    if (disc == 1. && uStars > 0. && cover < .9) {
      vec3 g = rd * 190.;
      vec3 id = floor(g);
      float r = hash(id);
      float d = length(fract(g) - .5);
      c += uStars * step(.9965, r) * (1. - smoothstep(0., .45, d)) * (.4 + 1.8 * fract(r * 917.)) * (1. - cover);
    }
  }
  float l = dot(rd, uLightDir);
  float moon = step(.5, uStars);
  c += uLightColor * disc * smoothstep(mix(.9991, .9986, moon), mix(.9996, .9989, moon), l) * mix(11., 9., moon);
  return c;
}

float fogAt(float t) {
  return 1. - exp(-pow(t * uFog, 1.5));
}

bool occludes(ivec3 c) {
  if (any(lessThan(c, ivec3(0))) || any(greaterThan(c, ivec3(127, 63, 127)))) return false;
  return ((uOpen >> texelFetch(uVox, c, 0).r) & 1u) == 0u;
}

float corner(float s1, float s2, float diagonal) {
  return s1 + s2 > 1.5 ? 0. : 1. - (s1 + s2 + diagonal) / 3.;
}

/** Ambient occlusion from the eight voxels around the face, blended across it. */
float faceAO(ivec3 cell, ivec3 n, ivec3 u, ivec3 v, vec2 f) {
  ivec3 c = cell + n;
  float l = float(occludes(c - u)), r = float(occludes(c + u));
  float d = float(occludes(c - v)), t = float(occludes(c + v));
  float ld = corner(l, d, float(occludes(c - u - v)));
  float rd = corner(r, d, float(occludes(c + u - v)));
  float lt = corner(l, t, float(occludes(c - u + v)));
  float rt = corner(r, t, float(occludes(c + u + v)));
  return mix(mix(ld, rd, f.x), mix(lt, rt, f.x), f.y);
}

/** Small-scale colour inside a voxel face. \`g\` is the world position along it, second component up on walls. */
float pattern(float kind, ivec3 cell, ivec3 n, vec2 g) {
  if (kind < .5) return 1.;
  bool wall = n.y == 0;
  if (kind < 1.5) {
    // Two courses of brick a voxel, every other one shifted.
    vec2 b = vec2(g.x * .5, g.y * 2.);
    b.x += .5 * mod(floor(b.y), 2.);
    vec2 e = abs(fract(b) - .5);
    float mortar = max(smoothstep(.455, .485, e.x), smoothstep(.38, .44, e.y));
    return mix(.8 + .45 * hash2(floor(b)), 1.9, mortar * .5);
  }
  if (kind < 2.5) {
    float plank = wall ? g.y * 2. : g.x * 2.;
    float along = wall ? g.x : g.y;
    float seam = smoothstep(.4, .48, abs(fract(plank) - .5));
    return (.82 + .36 * vnoise(vec2(along * 1.3, floor(plank) * 7.3))) * (1. - seam * .45);
  }
  if (kind < 3.5) {
    // Dressed blocks two voxels long.
    vec2 b = vec2(g.x * .5 + .5 * mod(floor(g.y), 2.), g.y);
    vec2 e = abs(fract(b) - .5);
    float joint = max(smoothstep(.465, .49, e.x), smoothstep(.43, .48, e.y));
    return (.88 + .24 * hash2(floor(b))) * (1. - joint * .32);
  }
  if (kind < 4.5) {
    vec2 e = abs(fract(g * .25) - .5);
    return 1. - .28 * smoothstep(.485, .496, max(e.x, e.y));
  }
  if (kind < 5.5) return wall ? .86 + .2 * smoothstep(-.4, .4, sin(g.x * 6.2832 * 1.5)) : 1.;
  if (kind < 6.5) return wall && (cell.y & 1) == 0 ? .55 : 1.;
  return .7 + .6 * hash2(floor(g * 3.));
}

vec3 ripples(vec3 p, float amount) {
  float t = uTime;
  vec2 q = p.xz;
  vec2 d = vec2(sin(q.x * .55 + t * 1.1 + sin(q.y * .31 + t * .4)) + .6 * sin(q.x * 1.7 - q.y * 1.1 + t * 2.1),
                cos(q.y * .6 - t * .9 + sin(q.x * .27 - t * .5)) + .6 * cos(q.y * 1.9 + q.x * .8 - t * 1.8));
  if (uRain > 0.) {
    // Expanding rings from drops, one per cell and beat.
    vec2 cell = floor(q * .7);
    float beat = t * 1.6 + hash2(cell) * 7.;
    vec2 c = vec2(hash2(cell + floor(beat) * 3.1), hash2(cell + floor(beat) * 5.7 + 9.)) * .5 + .25;
    vec2 o = fract(q * .7) - c;
    float r = length(o), age = fract(beat);
    d += uRain * 5. * o / (r + .02) * sin((r - age * .5) * 42.) * (1. - smoothstep(0., .12, abs(r - age * .5))) * (1. - age);
  }
  return normalize(vec3(d.x * amount, 1., d.y * amount));
}

/** Curtains of rain at three distances, drawn in front of whatever is further away. */
float rainStreaks(vec3 rd, float t) {
  float sum = 0.;
  for (int i = 0; i < 3; i++) {
    float dist = 9. + float(i) * 13.;
    float flat_ = length(rd.xz);
    if (t * flat_ < dist) break;
    float density = 34. + float(i) * 30.;
    vec2 q = vec2(atan(rd.x, rd.z) * density, rd.y / flat_ * dist * .11);
    float column = floor(q.x);
    q.y += uTime * (2.3 + hash2(vec2(column, float(i))) * .9) + hash2(vec2(column, 7.)) * 9.;
    float drop = hash2(vec2(column, floor(q.y)));
    float x = abs(fract(q.x) - .5);
    float along = fract(q.y);
    sum += step(.62, drop) * (1. - smoothstep(0., .16, x)) * smoothstep(0., .5, along) * (1. - smoothstep(.92, 1., along)) / (1. + float(i) * .5);
  }
  return sum;
}

void main() {
  vec2 ndc = vUv * 2. - 1.;
  vec3 rd = normalize(uFwd + ndc.x * uTan.x * uRight + ndc.y * uTan.y * uUp);
  // No component may be zero: its reciprocal drives the traversal.
  rd += (1. - step(1e-5, abs(rd))) * 2e-5;
  vec3 ro = uEye;

  vec3 col = vec3(0), through = vec3(1);
  float depth = -1.;
  uint skip = uEyeSkip;
  bool direct = true;
  float throughWater = 0.;

  // Behind glass and water the path carries on, and the reflection waits here for its turn.
  bool waiting = false;
  vec3 waitRo, waitRd, waitThrough;

  for (int bounce = 0; bounce < 5; bounce++) {
    Hit hit;
    float leave;
    bool found = trace(ro, rd, MISS, skip, hit, leave);

    if (rd.y < 0. && ro.y > GROUND_Y) {
      float t = (GROUND_Y - ro.y) / rd.y;
      vec2 q = ro.xz + rd.xz * t;
      bool outside = any(lessThan(q, vec2(0))) || any(greaterThan(q, DIM.xz));
      if (outside && t < hit.t) { found = true; hit = Hit(t, ivec3(0), vec3(0, 1, 0), GROUND); }
    }
    // Out through the floor or the side of a pit.
    if (!found && leave > 0. && ro.y + rd.y * leave < GROUND_Y - .001) {
      found = true;
      hit = Hit(leave, ivec3(0), vec3(0, 1, 0), GROUND);
    }

    if (bounce == 0) {
      float end = min(hit.t, leave);
      if (uHaze > 0. && end > 0.) {
        float begin = max(0., -1e-3 + max(max(min(-uEye.x / rd.x, (DIM.x - uEye.x) / rd.x), min(-uEye.y / rd.y, (DIM.y - uEye.y) / rd.y)),
                                          min(-uEye.z / rd.z, (DIM.z - uEye.z) / rd.z)));
        float len = max(0., end - begin) / 8.;
        float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
        vec3 glow = vec3(0);
        for (int i = 0; i < 8; i++) glow += lightAt(uEye + rd * (begin + (float(i) + jitter) * len)).rgb;
        col += glow * len * uHaze;
      }
      if (uRain > 0.) col += rainStreaks(rd, hit.t) * (uHorizon * .6 + vec3(.03, .045, .065)) * uRain;
    }

    bool carryOn = false;
    if (!found) {
      vec3 s = sky(rd, direct ? 1. : .6);
      col += through * (throughWater > 0. ? s * vec3(.1, .3, .35) : s);
      if (depth < 0.) depth = FAR;
    } else {
      float fog = fogAt(hit.t);
      vec3 flatDir = normalize(vec3(rd.x, .03, rd.z));
      col += through * sky(flatDir, 0.) * fog;
      through *= 1. - fog;
      bool submerged = throughWater > 0.;
      if (submerged) through *= exp(-min(hit.t, 9.) * WATER_LOSS);
      throughWater = 0.;

      vec3 p = ro + rd * hit.t;
      vec3 n = hit.n;
      uint m = hit.mat;
      float fine = clamp(1.15 - hit.t / 95., 0., 1.);

      bool isGround = m == GROUND;
      bool isWater = m == WATER || (isGround && uGroundWater);
      vec3 albedo = isGround ? uGroundColor : uMat[m].rgb;
      vec4 surf = isGround ? vec4(uGroundReflect * .05, 0., .1, 0.) : uSurf[m];
      float f0 = surf.x;
      float facing = max(0., -dot(rd, n));
      float fresnel = pow(1. - facing, 5.);

      if (isWater && n.y > .5) n = ripples(p, (uRain > 0. ? .012 : .028) * (1. / (1. + hit.t * .008)));
      vec3 bounceDir = reflect(rd, n);
      if (isWater && hit.n.y > .5) bounceDir.y = max(bounceDir.y, .015);
      bounceDir += (1. - step(1e-5, abs(bounceDir))) * 2e-5;
      vec3 above = p + hit.n * .004;

      if (direct && !isGround && ((CLEAR >> m) & 1u) == 1u) {
        // Water and glass: a reflection now, and the scene behind them.
        float f = m == WATER ? .05 + .95 * fresnel : .09 + .7 * fresnel;
        if (!waiting && f > .03) {
          waiting = true;
          waitRo = above;
          waitRd = bounceDir;
          waitThrough = through * f;
        }
        through *= 1. - f;
        if (m == WATER) {
          throughWater = 1.;
          vec4 l = lightAt(p + hit.n * 2.);
          col += through * albedo * (uAmbient * l.a * .35 + l.rgb * .25 + uLightColor * .05);
        } else {
          through *= uMat[m].rgb;
          col += through * .012 * uAmbient;
        }
        ro = p - hit.n * .002;
        skip |= 1u << m;
        // Refract a little, for the bend at the water line.
        if (m == WATER && hit.n.y > .5) rd = normalize(rd + vec3(n.x, 0., n.z) * .6 - vec3(0, .12, 0));
        rd += (1. - step(1e-5, abs(rd))) * 2e-5;
        carryOn = true;
      } else {
        if (depth < 0.) depth = hit.t;
        float emission = isGround ? 0. : uMat[m].a;

        ivec3 ni = ivec3(hit.n);
        ivec3 ui = ni.x != 0 ? ivec3(0, 0, 1) : ivec3(1, 0, 0);
        ivec3 vi = ni.y != 0 ? ivec3(0, 0, 1) : ivec3(0, 1, 0);
        vec2 g = vec2(dot(p, vec3(ui)), dot(p, vec3(vi)));
        float ao = 1.;
        float bevel = 0.;
        if (!isGround) {
          vec2 f = clamp(g - vec2(dot(vec3(hit.cell), vec3(ui)), dot(vec3(hit.cell), vec3(vi))), 0., 1.);
          ao = mix(.22, 1., faceAO(hit.cell, ni, ui, vi, f));
          vec2 e = min(f, 1. - f);
          bevel = (1. - smoothstep(0., .07, min(e.x, e.y))) * fine;
          float vary = 1. + (hash(vec3(hit.cell)) - .5) * 2. * surf.z;
          albedo *= vary * mix(1., pattern(surf.y, hit.cell, ni, g), fine);
          if (emission == 0.) albedo *= 1. - bevel * .2;
        } else {
          albedo *= .85 + .3 * vnoise(p.xz * .21);
        }

        // Rain leaves a film of water on anything level.
        float wet = 0.;
        if (uRain > 0. && hit.n.y > .5 && emission == 0. && f0 < .2) {
          wet = uRain * (.25 + .75 * smoothstep(.35, .65, vnoise(p.xz * .23 + 3.)));
          albedo *= 1. - .45 * wet;
          n = normalize(mix(vec3(0, 1, 0), ripples(p, .012), fine));
          bounceDir = reflect(rd, n);
          bounceDir.y = max(bounceDir.y, .01);
        }

        vec4 glow = lightAt(p + hit.n * 2.2);
        vec3 light = uAmbient * (.55 + .45 * hit.n.y + .12 * abs(hit.n.x)) * mix(.06, 1., glow.a) * ao;
        light += glow.rgb * ao * .5;

        float sun = dot(hit.n, uLightDir);
        if (sun > 0. && uLightColor.r + uLightColor.b > .01) {
          Hit h; float l;
          if (!trace(above, uLightDir, MISS, CLEAR, h, l)) light += uLightColor * sun;
        }
        for (int i = 0; i < uFlashCount; i++) {
          vec3 to = uFlashPos[i].xyz - p;
          float d = length(to);
          float k = max(0., dot(to, hit.n) / d) * falloff(to, uFlashPos[i].w);
          if (k < .002) continue;
          // The brightest flash casts shadows.
          if (i == 0) {
            Hit h; float l;
            if (trace(above, to / d + 2e-5, d - 1.5, CLEAR, h, l)) k *= .12;
          }
          light += uFlashCol[i] * k;
        }

        vec3 tint = f0 > .5 ? uMat[m].rgb : vec3(1);
        float f = isWater ? .05 + .95 * fresnel : f0 + (1. - f0) * fresnel * (f0 > 0. ? .8 : 0.);
        f = submerged && isGround ? 0. : max(f, wet * (.07 + .8 * fresnel));
        if (m == FIRE) {
          // Tongues of flame run up the sides and boil on top, each voxel in its own time.
          float seed = hash(vec3(hit.cell)) * 17.;
          float flame = vnoise(vec2(g.x * 2.3 + seed, g.y * 1.7 - uTime * 5.)) * .65 + vnoise(vec2(g.x * 5.1, g.y * 3.9 - uTime * 9. + seed)) * .35;
          albedo = mix(vec3(.75, .07, .01), vec3(1., .62, .13), smoothstep(.25, .75, flame));
          emission *= .35 + 1.5 * flame;
        }
        vec3 lit = albedo * light;
        if (emission > 0.) lit += albedo * emission * (1. - .25 * bevel);
        if (isWater && isGround) {
          lit = albedo * (uAmbient * .5 + uLightColor * .07);
          // The open sea has no voxels, so it repeats what the two layers of water on the map do to a ray.
          if (!submerged) {
            lit = lit * exp(-min(2. / max(-rd.y, .05), 9.) * WATER_LOSS)
                + uMat[WATER].rgb * (uAmbient * glow.a * .35 + glow.rgb * .25 + uLightColor * .05);
          }
        }

        if (direct && uBrush.w > 0. && bounce == 0) {
          vec3 o = abs(p - uBrush.xyz);
          float d = (uBrushCube ? max(o.x, max(o.y, o.z)) : length(o)) - uBrush.w;
          lit += ((1. - smoothstep(.05, .22, abs(d))) * .9 + (d < 0. ? .07 : 0.)) * vec3(1., .86, .7);
        }

        col += through * lit * (1. - f);
        through *= f * tint;
        if (max(through.r, max(through.g, through.b)) > .025) {
          ro = above;
          rd = bounceDir;
          // Brushed steel scatters a little, the same way for a whole voxel.
          if (f0 > .2 && f0 < .5) rd = normalize(rd + (hash(vec3(hit.cell) + .5) - .5) * .09);
          rd += (1. - step(1e-5, abs(rd))) * 2e-5;
          skip = 1u << GLASS;
          direct = false;
          carryOn = true;
        }
      }
    }

    if (!carryOn) {
      if (!waiting) break;
      waiting = false;
      direct = false;
      ro = waitRo;
      rd = waitRd;
      through = waitThrough;
      throughWater = 0.;
      skip = 1u << GLASS;
    }
  }

  outColor = vec4(min(col, vec3(40.)), 1.);
  float z = clamp((depth < 0. ? FAR : depth) * dot(normalize(uFwd + ndc.x * uTan.x * uRight + ndc.y * uTan.y * uUp), uFwd), NEAR, FAR);
  gl_FragDepth = .5 + .5 * ((FAR + NEAR) / (FAR - NEAR) - 2. * FAR * NEAR / ((FAR - NEAR) * z));
}`;

/** Instanced cubes: debris, smoke, rockets, charges and the beam. */
export const CUBES_VS = `${HEADER}
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 iPos;
layout(location = 3) in vec3 iScale;
layout(location = 4) in vec4 iQuat;
layout(location = 5) in vec4 iColor;   // colour, emission
layout(location = 6) in float iSunlit;

uniform vec3 uEye, uRight, uUp, uFwd;
uniform vec2 uTan;
uniform vec3 uLightDir, uLightColor, uAmbient;
${LIGHTS}
out vec3 vColor;

vec3 turn(vec4 q, vec3 v) {
  return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v);
}

void main() {
  vec3 p = iPos + turn(iQuat, aPos * iScale);
  vec3 n = turn(iQuat, aNormal);
  vec4 l = lightAt(iPos);
  vec3 light = uAmbient * (.6 + .4 * n.y) * mix(.1, 1., l.a) + l.rgb * .5;
  light += uLightColor * max(0., dot(n, uLightDir)) * iSunlit;
  for (int i = 0; i < uFlashCount; i++) {
    vec3 to = uFlashPos[i].xyz - iPos;
    light += uFlashCol[i] * falloff(to, uFlashPos[i].w) * (.35 + .65 * max(0., dot(normalize(to), n)));
  }
  vColor = iColor.rgb * (light + iColor.a);

  vec3 v = p - uEye;
  float z = dot(v, uFwd);
  const float NEAR = .1, FAR = 1200.;
  gl_Position = vec4(dot(v, uRight) / uTan.x, dot(v, uUp) / uTan.y, (z * (FAR + NEAR) - 2. * FAR * NEAR) / (FAR - NEAR), z);
}`;

export const CUBES_FS = `${HEADER}
in vec3 vColor;
out vec4 outColor;
void main() { outColor = vec4(min(vColor, vec3(30.)), 1.); }`;

/** Keeps what is bright enough to bloom, at a quarter of the size. */
export const BRIGHT_FS = `${HEADER}
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uSrc;
uniform vec2 uTexel;
uniform float uThreshold;
void main() {
  vec3 c = vec3(0);
  for (int y = -1; y <= 1; y += 2)
    for (int x = -1; x <= 1; x += 2) c += min(textureLod(uSrc, vUv + vec2(x, y) * uTexel, 0.).rgb, vec3(12.));
  c *= .25;
  float l = max(c.r, max(c.g, c.b));
  outColor = vec4(c * max(0., l - uThreshold) / max(l, 1e-4), 1.);
}`;

export const BLUR_FS = `${HEADER}
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uSrc;
uniform vec2 uStep;
void main() {
  vec3 c = textureLod(uSrc, vUv, 0.).rgb * .2270270;
  c += (textureLod(uSrc, vUv + uStep * 1.3846154, 0.).rgb + textureLod(uSrc, vUv - uStep * 1.3846154, 0.).rgb) * .3162162;
  c += (textureLod(uSrc, vUv + uStep * 3.2307692, 0.).rgb + textureLod(uSrc, vUv - uStep * 3.2307692, 0.).rgb) * .0702703;
  outColor = vec4(c, 1.);
}`;

/** Bloom, exposure, the ACES curve and the last touches, in display space. Luma goes to alpha for the next pass. */
export const GRADE_FS = `${HEADER}
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uSrc, uBloomA, uBloomB;
uniform float uExposure, uBloom;
vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.);
}
void main() {
  vec3 c = textureLod(uSrc, vUv, 0.).rgb;
  c += (textureLod(uBloomA, vUv, 0.).rgb * .5 + textureLod(uBloomB, vUv, 0.).rgb * .7) * uBloom;
  vec2 q = vUv - .5;
  c *= uExposure * (1. - dot(q, q) * .55);
  c = pow(aces(c), vec3(1. / 2.2));
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
  c += (grain - .5) / 255.;
  outColor = vec4(c, dot(c, vec3(.299, .587, .114)));
}`;

/** Edge smoothing along the local gradient, while scaling up to the canvas. */
export const SMOOTH_FS = `${HEADER}
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uSrc;
uniform vec2 uTexel;
void main() {
  vec4 m = textureLod(uSrc, vUv, 0.);
  float nw = textureLod(uSrc, vUv + vec2(-.75, -.75) * uTexel, 0.).a, ne = textureLod(uSrc, vUv + vec2(.75, -.75) * uTexel, 0.).a;
  float sw = textureLod(uSrc, vUv + vec2(-.75, .75) * uTexel, 0.).a, se = textureLod(uSrc, vUv + vec2(.75, .75) * uTexel, 0.).a;
  float lo = min(m.a, min(min(nw, ne), min(sw, se))), hi = max(m.a, max(max(nw, ne), max(sw, se)));
  if (hi - lo < max(.05, hi * .1)) { outColor = vec4(m.rgb, 1.); return; }
  vec2 d = vec2(-((nw + ne) - (sw + se)), (nw + sw) - (ne + se));
  float reduce = max((nw + ne + sw + se) * .03125, .0078);
  d = clamp(d / (min(abs(d.x), abs(d.y)) + reduce), -8., 8.) * uTexel;
  vec3 a = .5 * (textureLod(uSrc, vUv - d / 6., 0.).rgb + textureLod(uSrc, vUv + d / 6., 0.).rgb);
  vec3 b = a * .5 + .25 * (textureLod(uSrc, vUv - d * .5, 0.).rgb + textureLod(uSrc, vUv + d * .5, 0.).rgb);
  float l = dot(b, vec3(.299, .587, .114));
  outColor = vec4(l < lo || l > hi ? a : b, 1.);
}`;
