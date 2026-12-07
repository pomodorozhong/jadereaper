// Scene 3: cardboard cutouts (#71). Goes after kit.wgsl.
//
// The paper parts are cut from thick board. Each sheet is drawn with five copies behind it, 4.5 units deep in
// all, in corrugated brown, and it writes depth, so the cutouts are solid: they pass in front of and behind
// each other and the props by real depth, are lit by one sun, and cast and take shadows through a shadow map
// (one extra depth pass from the light, drawn with the same vertex code; no compute). The puppet is posed to show
// the board: it waddles by twisting about the vertical, winds up by turning side on, and spins like a dropped
// coin in its roll. The props are board too: slotted-together tree shapes and stacked plates of rock.
//
// pose: x twist (radians about the vertical through the feet), y hop, z rock (radians in the board's plane),
// w tip (radians about the feet, positive away from the camera).
// S.tune: x gap between a puppet's layers, y waist height of a slash, z shadow darkness.
// S.props[i]: x shake.

const EDGES = 5u;
const THICK = 4.5;
const OUTLINE = 0.0;

@group(2) @binding(0) var shadow_map: texture_depth_2d;
@group(2) @binding(1) var shadow_samp: sampler_comparison;

const KRAFT = vec3f(0.71, 0.56, 0.4);

fn sheetWorld(in: InstIn, l: vec2f, top: f32) -> SheetW {
  if (in.note.z == N_OVERLAY) { return overlayWorld(in, l); }
  let part = i32(in.b.y + 0.5) % PART_SLOTS;
  if (part == P_CUT) {
    // A slab of board swung level at the waist; its copies stack downwards, so it has a real thickness.
    let cs = cos(in.b.x);
    let sn = sin(in.b.x);
    let p = in.a.xy + vec2f(l.x * cs - l.y * sn, l.x * sn + l.y * cs);
    return SheetW(vec3f(p.x, terrainH(in.note.xy) + S.tune.y, p.y), vec3f(0.0, 1.0, 0.0));
  }
  let s = standLocal(in, l, top);
  var q = s.pos;
  var n = s.n;
  if (in.note.z == N_PUPPET) {
    q.z += partLayer(in) * S.tune.x;
    q = rotAxis(q, vec3f(0.0, 0.0, 1.0), in.pose.z);
    n = rotAxis(n, vec3f(0.0, 0.0, 1.0), in.pose.z);
    q = rotAxis(q, vec3f(1.0, 0.0, 0.0), -in.pose.w);
    n = rotAxis(n, vec3f(1.0, 0.0, 0.0), -in.pose.w);
    q = rotY(q, in.pose.x);
    n = rotY(n, in.pose.x);
    q.y += in.pose.y;
  }
  return SheetW(groundAt(in.note.xy, 0.0) + q, n);
}

fn sheetShade(n: vec3f, pos: vec3f) -> f32 {
  return 0.7 + 0.3 * clamp(dot(n, S.light.xyz) * 1.4, 0.0, 1.0);
}

fn decalWorld(in: InstIn, part: i32, p: vec2f, l: vec2f) -> vec3f {
  if (part == P_SLASH) { return vec3f(p.x, terrainH(in.a.xy) + S.tune.y - 5.0, p.y); }
  return groundAt(p, 1.0);
}

fn propWorld(v: EnvIn, pos: vec3f, dir: vec3f) -> SheetW {
  let st = propState(v);
  var p = pos;
  p.x += st.x * sin(S.eye.w * 44.0 + v.aux.x * 1.7) * 0.03 * p.y;
  return SheetW(groundAt(v.anchor, 0.0) + p, dir);
}

// How much of the sun reaches a world point: 1 lit, 0 in shadow.
fn sunAt(world: vec3f, n: vec3f) -> f32 {
  let p = S.light_vp * vec4f(world + n * 2.0 + S.light.xyz * 1.5, 1.0);
  let uv = p.xy * vec2f(0.5, -0.5) + 0.5;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0 || p.z > 1.0) { return 1.0; }
  let e = 1.0 / 2048.0;
  var s = 0.0;
  s += textureSampleCompareLevel(shadow_map, shadow_samp, uv + vec2f(-e, -e), p.z - 0.0015);
  s += textureSampleCompareLevel(shadow_map, shadow_samp, uv + vec2f(e, -e), p.z - 0.0015);
  s += textureSampleCompareLevel(shadow_map, shadow_samp, uv + vec2f(-e, e), p.z - 0.0015);
  s += textureSampleCompareLevel(shadow_map, shadow_samp, uv + vec2f(e, e), p.z - 0.0015);
  return s * 0.25;
}

fn shadowed(col: vec3f, world: vec3f, n: vec3f) -> vec3f {
  let sun = sunAt(world, n);
  return col * mix(vec3f(1.0), vec3f(0.6, 0.57, 0.62), S.tune.z * (1.0 - sun));
}

// The board's cut edge: corrugated flutes across its thickness.
fn flutes(along: f32) -> vec3f {
  let wave = 0.5 + 0.5 * sin(along * 2.6);
  return KRAFT * (0.72 + 0.34 * wave);
}

// ---------------------------------------------------------------- the cutouts

// VOut's fields again (an entry point's struct cannot hold another), plus the world point for the shadow map.
struct CardOut {
  @builtin(position) pos: vec4f,
  @location(0) p: vec2f,
  @location(1) @interpolate(flat) half: vec2f,
  @location(2) @interpolate(flat) misc: vec4f,
  @location(3) @interpolate(flat) color: vec4f,
  @location(4) side: vec2f,
  @location(5) under: vec2f,
  @location(6) depth: f32,
  @location(7) world: vec3f,
  @location(8) nrm: vec3f,
};

fn cardVertex(vi: u32, in: InstIn, vp: mat4x4f) -> CardOut {
  let loc = sheetLocal(vi, in.a);
  var w = sheetWorld(in, loc.l, loc.top);
  let part = i32(in.b.y + 0.5) % PART_SLOTS;
  let is_edge = loc.layer < EDGES;
  let facing = dot(w.n, viewDir(w.pos));
  let front = w.n * sign(facing + 1e-6);
  if (is_edge) { w.pos -= front * THICK * f32(EDGES - loc.layer) / f32(EDGES); }
  let v = sheetOut(in, loc, w, select(0.0, 2.0, is_edge));
  var o: CardOut;
  o.pos = vp * vec4f(w.pos, 1.0);
  o.p = v.p;
  o.half = v.half;
  o.misc = v.misc;
  o.color = v.color;
  o.side = v.side;
  o.under = v.under;
  o.depth = v.depth;
  o.world = w.pos;
  o.nrm = front;
  // Flat ink and the comic marks are not board: they have no thickness.
  if (is_edge && (isFlat(part) || in.note.z == N_OVERLAY)) { o.pos = OFF_SCREEN; }
  return o;
}

@vertex
fn vs_card(@builtin(vertex_index) vi: u32, in: InstIn) -> CardOut {
  return cardVertex(vi, in, S.view_proj);
}

// The same cutouts seen from the sun, for the shadow map. The comic marks cast nothing.
@vertex
fn vs_card_light(@builtin(vertex_index) vi: u32, in: InstIn) -> CardOut {
  var o = cardVertex(vi, in, S.light_vp);
  if (in.note.z == N_OVERLAY || isFlat(i32(in.b.y + 0.5) % PART_SLOTS)) { o.pos = OFF_SCREEN; }
  return o;
}

fn asPaper(i: CardOut) -> VOut {
  var v: VOut;
  v.pos = i.pos;
  v.p = i.p;
  v.half = i.half;
  v.misc = i.misc;
  v.color = i.color;
  v.side = i.side;
  v.under = i.under;
  v.depth = i.depth;
  return v;
}

@fragment
fn fs_card(i: CardOut) -> @location(0) vec4f {
  var c = paperColor(asPaper(i));
  if (i.misc.x > 1.5) {
    // A copy behind the sheet shows only as the board's edge.
    c = vec4f(flutes(i.p.x + i.p.y * 0.6) * i.side.y, c.a);
  }
  let overlay = abs(i.depth - N_OVERLAY) < 0.25;
  if (!overlay) { c = vec4f(shadowed(c.rgb, i.world, normalize(i.nrm)), c.a); }
  return c;
}

@fragment
fn fs_card_light(i: CardOut) {
  if (paperColor(asPaper(i)).a < 0.5) { discard; }
}

@vertex
fn vs_prop_light(v: EnvIn) -> @builtin(position) vec4f {
  return S.light_vp * vec4f(propWorld(v, v.pos, v.nrm).pos, 1.0);
}

// ---------------------------------------------------------------- ground and props

@fragment
fn fs_terrain(i: EnvOut) -> @location(0) vec4f {
  // A table of layered board: each level is a sheet, and its riser shows the flutes.
  let n = normalize(i.nrm);
  var col = mix(groundPaper(i.world.xz), vec3f(0.84, 0.75, 0.6), 0.5);
  let riser = smoothstep(0.975, 0.9, n.y);
  col = mix(col, flutes(i.world.x * 0.5 + i.world.z * 0.5), riser * 0.45);
  col *= 0.82 + 0.2 * clamp(dot(n, S.light.xyz), 0.0, 1.0);
  col = shadowed(col, i.world, n);
  return vec4f(haze(col, i.world, 1500.0, 3400.0), 1.0);
}

@fragment
fn fs_prop(i: EnvOut) -> @location(0) vec4f {
  // Something stands between the camera and the player: cut a dithered window through it.
  if (S.focus.w > 0.0) {
    let c = S.view_proj * vec4f(S.focus.x, S.focus.z + 40.0, S.focus.y, 1.0);
    let sp = (c.xy / c.w * vec2f(0.5, -0.5) + 0.5) * G.res;
    let d = distance(i.pos.xy, sp) * S.right.w;
    if (i.pos.z < c.z / c.w && d < 95.0) {
      let cell = floor(i.pos.xy / 3.0);
      let open = mix(0.85, 0.3, smoothstep(55.0, 95.0, d)) * S.focus.w;
      if (hash21(cell) < open) { discard; }
    }
  }
  let n = normalize(i.nrm);
  var col = i.col;
  // Material 1 is a cut edge.
  if (i.aux.y > 0.5) { col = flutes(i.local.y * 0.9 + i.local.x * 0.9 + i.local.z * 0.9); }
  col *= 0.68 + 0.34 * clamp(dot(n, S.light.xyz) * 1.3, 0.0, 1.0);
  col *= 0.95 + 0.08 * vnoise(i.local.xy * 0.3 + i.local.zz * 0.21);
  col = shadowed(col, i.world, n);
  return vec4f(haze(col, i.world, 1500.0, 3400.0), 1.0);
}
