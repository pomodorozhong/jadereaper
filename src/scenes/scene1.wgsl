// Scene 1: billboards in a 3/4 perspective world (#71). Goes after kit.wgsl.
//
// Every paper part turns to face the camera about the vertical through its puppet's ground point, and tips
// back a share of the camera's pitch so it is not squashed. The puppet is posed as one card: it banks into its
// travel, hops on each step, somersaults in its roll and squashes and stretches (pose, from scene1.js). The
// trees and rocks are low-poly solids with two-tone shading and an ink outline; a puppet behind one shows as
// an ink silhouette (fs_xray).
//
// S.tune: x how far sheets tip back towards the camera (0 upright, 1 flat to it), y waist height of a slash.
// pose: x bank (radians, in the card's plane), y hop height, z tuck (radians, about its middle), w stretch - 1.
// S.props[i]: x shake (0..1), y fall (0..1, a felled tree), z the fall's direction (radians).

const EDGES = 2u;
const THICK = 1.6;
const OUTLINE = 1.6;

// The card every billboard lies in: the camera's right, and up tipped back towards the camera.
fn cardUp() -> vec3f {
  return normalize(mix(vec3f(0.0, 1.0, 0.0), S.up.xyz, S.tune.x));
}

fn sheetWorld(in: InstIn, l: vec2f, top: f32) -> SheetW {
  if (in.note.z == N_OVERLAY) { return overlayWorld(in, l); }
  let part = i32(in.b.y + 0.5) % PART_SLOTS;
  if (part == P_CUT) {
    // The paper crescent of a cut: a blade sweeping level through the world at waist height, rising a little
    // towards its leading edge, not a card facing the camera.
    let cs = cos(in.b.x);
    let sn = sin(in.b.x);
    let p = in.a.xy + vec2f(l.x * cs - l.y * sn, l.x * sn + l.y * cs);
    let rise = S.tune.y + 0.12 * l.x;
    return SheetW(vec3f(p.x, terrainH(in.note.xy) + rise, p.y), vec3f(0.0, 1.0, 0.0));
  }
  let s = standLocal(in, l, top);
  var q = s.pos;
  var n = s.n;
  if (in.note.z == N_PUPPET) {
    // Squash and stretch from the feet.
    let st = 1.0 + in.pose.w;
    q = vec3f(q.x / sqrt(st), q.y * st, q.z);
    // The somersault turns the card about the puppet's middle, the bank about its feet.
    let mid = vec3f(0.0, in.e.y * 0.5, 0.0);
    q = rotAxis(q - mid, vec3f(0.0, 0.0, 1.0), in.pose.z) + mid;
    q = rotAxis(q, vec3f(0.0, 0.0, 1.0), in.pose.x);
    n = rotAxis(n, vec3f(0.0, 0.0, 1.0), in.pose.z + in.pose.x);
    q.y += in.pose.y;
  }
  let right = S.right.xyz;
  let up = cardUp();
  let fwd = cross(right, up);
  let g = groundAt(in.note.xy, 0.0);
  return SheetW(g + right * q.x + up * q.y + fwd * q.z, right * n.x + up * n.y + fwd * n.z);
}

// A billboard always faces the camera, so the light only shades what the core itself turns or leans.
fn sheetShade(n: vec3f, pos: vec3f) -> f32 {
  let lit = dot(n, normalize(S.light.xyz + viewDir(pos)));
  return 1.0 - 0.22 * clamp(1.0 - lit, 0.0, 1.0);
}

fn decalWorld(in: InstIn, part: i32, p: vec2f, l: vec2f) -> vec3f {
  // The flat slash wash sweeps at waist height with the crescent; everything else lies on the ground.
  if (part == P_SLASH) { return vec3f(p.x, terrainH(in.a.xy) + S.tune.y, p.y); }
  return groundAt(p, 1.0);
}

fn propWorld(v: EnvIn, pos: vec3f, dir: vec3f) -> SheetW {
  let st = propState(v);
  var p = pos;
  var d = dir;
  // A hit nearby shakes it, more at the top.
  let shake = st.x * sin(S.eye.w * 46.0 + v.aux.x * 2.1) * 0.035 * p.y;
  p.x += shake;
  // A felled tree tips over about its foot.
  if (st.y > 0.0) {
    let axis = vec3f(-sin(st.z), 0.0, cos(st.z));
    let a = st.y * 1.45;
    p = rotAxis(p, axis, a);
    d = rotAxis(d, axis, a);
  }
  return SheetW(groundAt(v.anchor, 0.0) + p, d);
}

@fragment
fn fs_terrain(i: EnvOut) -> @location(0) vec4f {
  var col = groundPaper(i.world.xz);
  let lit = dot(normalize(i.nrm), S.light.xyz);
  col *= 0.8 + 0.24 * clamp(lit, 0.0, 1.0);
  return vec4f(haze(col, i.world, 1500.0, 3400.0), 1.0);
}

@fragment
fn fs_prop(i: EnvOut) -> @location(0) vec4f {
  let d = dot(normalize(i.nrm), S.light.xyz);
  // Two flat tones and a darker underside, like a cut-paper model.
  let tone = mix(0.6, 1.0, smoothstep(-0.05, 0.05, d)) * mix(0.9, 1.0, step(0.6, d));
  var col = i.col * tone;
  col *= 0.94 + 0.1 * vnoise(i.local.xy * 0.3 + i.local.zz * 0.17);
  return vec4f(haze(col, i.world, 1500.0, 3400.0), 1.0);
}

// A puppet hidden behind a prop: its outline in hatched ink, so the player never loses it.
@fragment
fn fs_xray(i: VOut) -> @location(0) vec4f {
  if (i.misc.x > 0.5 || abs(i.depth - N_PUPPET) > 0.25) { discard; }
  let slot = i32(i.misc.y + 0.5);
  let cover = paperCover(slot, slot % PART_SLOTS, i.p, i.half, i.misc.w);
  if (cover * i.color.a < 0.5) { discard; }
  let hatch = step(0.5, fract((i.pos.x + i.pos.y) / 7.0));
  return vec4f(INK, 0.5 * hatch + 0.14);
}
