// Shared by the 3D scene views (#71): the scene's uniforms, the terrain, and the entry points every view uses.
// It goes after src/content.wgsl and src/shader.wgsl, and before one view's own file (sceneN.wgsl).
//
// The core's draw list stays what it is: flat paper parts on a 2D ground. Each instance comes with a note
// (core/src/defs.rs `Note`): its ground point, what it is, and its puppet. A view decides where that puts the
// paper in a world whose axes are x right, y up and z south (the simulation's y), by defining these hooks:
//
//   const EDGES: u32                 copies of each sheet drawn behind it as its cut edge (0 for none)
//   const THICK: f32                 how far back the furthest copy sits, world units
//   const OUTLINE: f32               the props' ink outline, device pixels
//   fn sheetWorld(in, l, top)        a standing sheet's point and normal in the world
//   fn sheetShade(n, pos)            its brightness from the light
//   fn decalWorld(in, part, p, l)    a ground mark's point in the world
//   fn propWorld(v, pos, dir)        a prop's vertex and a direction, in the world (folding, falling, swaying)
//   fs_terrain, fs_prop              how the ground and the props are shaded
//
// Plain WGSL with no compute, like the flat renderer, so the WebGL2 fallback can port it.

struct Scene {
  view_proj: mat4x4f,
  light_vp: mat4x4f,   // the light's view, for a view that draws a shadow map
  eye: vec4f,          // camera position; w: seconds
  right: vec4f,        // camera right; w: world units per device pixel at the focus
  up: vec4f,           // camera up
  fwd: vec4f,          // from the eye into the scene; w: 1 for a parallel camera
  light: vec4f,        // towards the light; w: shadow darkness
  arena: vec4f,        // the room's edges on the ground: x0, y0, x1, y1
  terrain: vec4f,      // amplitude, frequency, terrace step (0 for none), rim height
  focus: vec4f,        // the player's ground point x, y; z: its height; w: 1 when something hides it
  tune: vec4f,         // the view's own numbers
  tune2: vec4f,
  props: array<vec4f, 64>,   // each prop's state, the view's own meaning
};

@group(1) @binding(0) var<uniform> S: Scene;

// Note kinds (N_* in core/src/defs.rs).
const N_AUTO = 0.0;
const N_PUPPET = 1.0;
const N_LOOSE = 2.0;
const N_PAPER = 3.0;
const N_OVERLAY = 4.0;

// The ground's height at a ground point. src/scenes/kit.js `terrainH` matches it.
fn terrainH(p: vec2f) -> f32 {
  let f = S.terrain.y;
  var h = S.terrain.x * (sin(p.x * f + 1.3) * cos(p.y * f * 1.31 + 0.7) + 0.5 * sin((p.x + p.y) * f * 2.1 + 2.0));
  // Outside the arena the ground rises into a rim, least on the camera's side.
  let out = max(max(S.arena.x - p.x, p.x - S.arena.z), max(S.arena.y - p.y, (p.y - S.arena.w) * 0.2));
  let rim = smoothstep(30.0, 420.0, out);
  h += S.terrain.w * rim * (0.75 + 0.25 * sin(p.x * 0.011 + p.y * 0.017));
  if (S.terrain.z > 0.0) {
    let q = h / S.terrain.z;
    let fl = floor(q);
    h = (fl + smoothstep(0.42, 0.58, q - fl)) * S.terrain.z;
  }
  return h;
}

fn terrainN(p: vec2f) -> vec3f {
  let e = 6.0;
  let dx = terrainH(p + vec2f(e, 0.0)) - terrainH(p - vec2f(e, 0.0));
  let dz = terrainH(p + vec2f(0.0, e)) - terrainH(p - vec2f(0.0, e));
  return normalize(vec3f(-dx, 2.0 * e, -dz));
}

// The world point `up` above a ground point.
fn groundAt(p: vec2f, up: f32) -> vec3f { return vec3f(p.x, terrainH(p) + up, p.y); }

// Towards the camera from a world point.
fn viewDir(pos: vec3f) -> vec3f {
  if (S.fwd.w > 0.5) { return -S.fwd.xyz; }
  return normalize(S.eye.xyz - pos);
}

fn rotY(v: vec3f, a: f32) -> vec3f {
  let c = cos(a);
  let s = sin(a);
  return vec3f(v.x * c + v.z * s, v.y, -v.x * s + v.z * c);
}

// Turn v about a unit axis by an angle.
fn rotAxis(v: vec3f, axis: vec3f, a: f32) -> vec3f {
  let c = cos(a);
  let s = sin(a);
  return v * c + cross(axis, v) * s + axis * dot(axis, v) * (1.0 - c);
}

// The paper ground of the flat renderer (fs_bg), by ground point.
fn groundPaper(w: vec2f) -> vec3f {
  var col = GROUND;
  col = mix(col, vec3f(0.86, 0.79, 0.66), smoothstep(0.35, 0.8, fbm(w * 0.0035)));
  col = mix(col, vec3f(0.62, 0.71, 0.64), 0.35 * smoothstep(0.55, 0.75, fbm(w * 0.0016 + vec2f(7.3, 2.1))));
  col *= 0.97 + 0.04 * vnoise(w * vec2f(0.9, 0.12)) + 0.03 * vnoise(w * 1.7);
  return col;
}

// Far things fade into the paper the frame was cleared to.
fn haze(col: vec3f, world: vec3f, start: f32, full: f32) -> vec3f {
  let d = distance(world, S.eye.xyz);
  return mix(col, GROUND * 0.97, smoothstep(start, full, d) * 0.85);
}

// ---------------------------------------------------------------- paper parts

// One paper part: the core's instance (core/src/defs.rs `Inst`), its note, and four numbers the view's own
// script worked out for its puppet this frame.
struct InstIn {
  @location(0) a: vec4f,      // x, y, half width (negative mirrors), half height
  @location(1) b: vec4f,      // rot, part, flash, seed
  @location(2) c: vec4f,      // colour
  @location(3) d: vec4f,      // turn, lean, lift, bend
  @location(4) e: vec2f,      // depth towards the flat camera from the ground point, the puppet's height
  @location(5) note: vec4f,   // ground x, y, kind, puppet + its part's place in the puppet / 64
  @location(6) pose: vec4f,
};

struct SheetW { pos: vec3f, n: vec3f };

struct Local { l: vec2f, top: f32, flip: f32, layer: u32 };

// A vertex of a sheet in its own flat space, cut into the flat renderer's strips so it can bend.
fn sheetLocal(vi: u32, a: vec4f) -> Local {
  var corners = array<vec2f, 6>(
    vec2f(-1.0, 0.0), vec2f(1.0, 0.0), vec2f(-1.0, 1.0),
    vec2f(-1.0, 1.0), vec2f(1.0, 0.0), vec2f(1.0, 1.0));
  let k = vi % SHEET_VERTS;
  let corner = corners[k % 6u];
  let strip = f32(k / 6u);
  let ext = abs(a.zw) + vec2f(PAD);
  let l = vec2f(corner.x, -1.0 + 2.0 * (strip + corner.y) / f32(STRIPS)) * ext;
  return Local(l, ext.y, select(1.0, -1.0, a.z < 0.0), vi / SHEET_VERTS);
}

// A point of a standing sheet and its normal relative to its ground point, as the core posed it: x right, y up,
// z towards the flat camera (south). The core's turn, lean, lift and bend are all in it.
fn standLocal(in: InstIn, l: vec2f, top: f32) -> SheetW {
  let s = sheetPoint(l, top, in.d.w, in.b.x, in.d.x, in.d.y);
  let n = sheetNormal(l, top, in.d.w, in.b.x, in.d.x, in.d.y);
  let c = vec3f(in.a.x - in.note.x, in.note.y - in.a.y + in.e.x * PITCH + in.d.z, in.e.x);
  return SheetW(c + vec3f(s.x, -s.y, s.z), vec3f(n.x, -n.y, n.z));
}

// A comic hit effect: flat to the camera at its height over the ground point, and pulled towards the camera so
// nothing near it covers it.
fn overlayWorld(in: InstIn, l: vec2f) -> SheetW {
  let cs = cos(in.b.x);
  let sn = sin(in.b.x);
  let r = vec2f(l.x * cs - l.y * sn, l.x * sn + l.y * cs);
  let c = vec2f(in.a.x - in.note.x + r.x, in.note.y - in.a.y - r.y);
  let g = groundAt(in.note.xy, 0.0);
  let to_eye = viewDir(g);
  return SheetW(g + S.right.xyz * c.x + S.up.xyz * c.y + to_eye * 40.0, to_eye);
}

// A puppet part's place in its puppet, 0 for the one furthest back.
fn partLayer(in: InstIn) -> f32 { return fract(in.note.w) * 64.0; }

fn sheetOut(in: InstIn, loc: Local, w: SheetW, layer_kind: f32) -> VOut {
  var o: VOut;
  o.pos = S.view_proj * vec4f(w.pos, 1.0);
  o.p = vec2f(loc.l.x * loc.flip, loc.l.y);
  o.half = abs(in.a.zw);
  o.misc = vec4f(layer_kind, in.b.yzw);
  o.color = in.c;
  let facing = dot(w.n, viewDir(w.pos));
  o.side = vec2f(facing, sheetShade(w.n * sign(facing + 1e-6), w.pos));
  o.under = vec2f(1e4);
  // The flat renderer fades far paper by this; here it carries the note kind for a view that wants it (never
  // negative, so nothing fades).
  o.depth = in.note.z;
  return o;
}

const OFF_SCREEN = vec4f(2.0, 2.0, 2.0, 1.0);

// The sheets, back to front in the core's order: EDGES copies set back as the cut edge, then the sheet.
@vertex
fn vs_sheet(@builtin(vertex_index) vi: u32, in: InstIn) -> VOut {
  let loc = sheetLocal(vi, in.a);
  var w = sheetWorld(in, loc.l, loc.top);
  let part = i32(in.b.y + 0.5) % PART_SLOTS;
  let is_edge = loc.layer < EDGES;
  if (is_edge) {
    let facing = dot(w.n, viewDir(w.pos));
    w.pos -= w.n * sign(facing + 1e-6) * THICK * f32(EDGES - loc.layer) / max(f32(EDGES), 1.0);
  }
  var o = sheetOut(in, loc, w, select(0.0, 2.0, is_edge));
  if (is_edge && (isFlat(part) || in.note.z == N_OVERLAY)) { o.pos = OFF_SCREEN; }
  return o;
}

// Each sheet's shadow: its outline thrown along the light onto the ground, wherever the ground is.
@vertex
fn vs_shadow(@builtin(vertex_index) vi: u32, in: InstIn) -> VOut {
  let loc = sheetLocal(vi, in.a);
  var w = sheetWorld(in, loc.l, loc.top);
  let part = i32(in.b.y + 0.5) % PART_SLOTS;
  let L = S.light.xyz;
  let base = terrainH(in.note.xy);
  var g = w.pos - L * ((w.pos.y - base) / max(L.y, 0.05));
  g.y = terrainH(g.xz) + 0.8;
  w.pos = g;
  w.n = vec3f(0.0, 1.0, 0.0);
  var o = sheetOut(in, loc, w, 1.0);
  if (isFlat(part) || in.note.z == N_OVERLAY) { o.pos = OFF_SCREEN; }
  return o;
}

// Ground marks (warnings, washes, cracks, pebbles lying down): a grid laid on the ground, so they follow it.
const DECAL_N = 8u;

@vertex
fn vs_decal(@builtin(vertex_index) vi: u32, in: InstIn) -> VOut {
  var corners = array<vec2f, 6>(
    vec2f(0.0, 0.0), vec2f(1.0, 0.0), vec2f(0.0, 1.0),
    vec2f(0.0, 1.0), vec2f(1.0, 0.0), vec2f(1.0, 1.0));
  let cell = vi / 6u;
  let corner = corners[vi % 6u];
  let uv = (vec2f(f32(cell % DECAL_N), f32(cell / DECAL_N)) + corner) / f32(DECAL_N);
  let ext = abs(in.a.zw) + vec2f(PAD);
  let l = (uv * 2.0 - 1.0) * ext;
  let cs = cos(in.b.x);
  let sn = sin(in.b.x);
  let p = in.a.xy + vec2f(l.x * cs - l.y * sn, l.x * sn + l.y * cs);
  let part = i32(in.b.y + 0.5) % PART_SLOTS;
  let w = SheetW(decalWorld(in, part, p, l), vec3f(0.0, 1.0, 0.0));
  return sheetOut(in, Local(l, ext.y, select(1.0, -1.0, in.a.z < 0.0), 0u), w, 0.0);
}

@fragment
fn fs_paper(i: VOut) -> @location(0) vec4f {
  return paperColor(i);
}

// ---------------------------------------------------------------- ground and props

// One vertex of the ground or of a prop (src/scenes/mesh.js). A prop's position is relative to its anchor on the
// ground; the ground's own vertices have prop -1 and carry their ground point in pos.xz.
struct EnvIn {
  @location(0) pos: vec3f,
  @location(1) nrm: vec3f,
  @location(2) col: vec3f,
  @location(3) anchor: vec2f,
  @location(4) aux: vec2f,      // prop id, material (the view's own meaning)
  @location(5) soft: vec3f,   // the normal shared with neighbouring faces, for the ink outline
};

struct EnvOut {
  @builtin(position) pos: vec4f,
  @location(0) world: vec3f,
  @location(1) nrm: vec3f,
  @location(2) col: vec3f,
  @location(3) @interpolate(flat) aux: vec2f,
  @location(4) local: vec3f,
};

fn propState(v: EnvIn) -> vec4f { return S.props[u32(clamp(v.aux.x, 0.0, 63.0))]; }

@vertex
fn vs_terrain(v: EnvIn) -> EnvOut {
  var o: EnvOut;
  let p = v.pos.xz;
  o.world = groundAt(p, 0.0);
  o.nrm = terrainN(p);
  o.col = v.col;
  o.aux = v.aux;
  o.local = v.pos;
  o.pos = S.view_proj * vec4f(o.world, 1.0);
  return o;
}

@vertex
fn vs_prop(v: EnvIn) -> EnvOut {
  var o: EnvOut;
  let w = propWorld(v, v.pos, v.nrm);
  o.world = w.pos;
  o.nrm = w.n;
  o.col = v.col;
  o.aux = v.aux;
  o.local = v.pos;
  o.pos = S.view_proj * vec4f(w.pos, 1.0);
  return o;
}

// The props' ink outline: their back faces, pushed out along the shared normals.
@vertex
fn vs_outline(v: EnvIn) -> EnvOut {
  var o: EnvOut;
  let w = propWorld(v, v.pos, v.soft);
  o.world = w.pos + w.n * OUTLINE * S.right.w;
  o.nrm = w.n;
  o.col = v.col;
  o.aux = v.aux;
  o.local = v.pos;
  o.pos = S.view_proj * vec4f(o.world, 1.0);
  return o;
}

@fragment
fn fs_outline(i: EnvOut) -> @location(0) vec4f {
  return vec4f(haze(INK, i.world, 1400.0, 3200.0), 1.0);
}

// The props' shadows, for a view that asks for them (passes.propShadow): the same meshes thrown flat along the
// light onto the ground.
@vertex
fn vs_prop_shadow(v: EnvIn) -> @builtin(position) vec4f {
  let w = propWorld(v, v.pos, v.nrm).pos;
  let L = S.light.xyz;
  let base = terrainH(v.anchor);
  var g = w - L * (max(w.y - base, 0.0) / L.y);
  g.y = terrainH(g.xz) + 0.8;
  return S.view_proj * vec4f(g, 1.0);
}

@fragment
fn fs_prop_shadow() -> @location(0) vec4f {
  return vec4f(vec3f(0.18, 0.16, 0.2), S.light.w * 0.62);
}
