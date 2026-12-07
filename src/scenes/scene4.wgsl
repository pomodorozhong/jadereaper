// Scene 4: a tabletop seen from a steep, parallel camera (#71). Goes after kit.wgsl.
//
// The camera has no perspective, so a card tilted back to the camera's pitch and an upright card stretched by
// 1 / cos(pitch) look exactly the same on screen. The second is used, because its depth is honest: a puppet
// standing in front of a tree is wholly in front of it, where a tilted card would lean back into the trunk. So
// every puppet shows as the flat art, undistorted, and still sorts against the world by its feet. Its shadow is
// thrown from the card at its true height, as a crisp silhouette that climbs the board's steps.
// The puppets move like playing pieces: lifted, set down with a squash, tipped towards a blow.
//
// pose: x lean (radians, in the card's plane), y hop height, z stretch - 1, w unused.
// S.tune: x the stretch that undoes the camera's pitch, y waist height of a slash, z size of the board's squares.
// S.props[i]: x duck (0 standing, 1 pressed down by the player's touch), y shake.

const EDGES = 1u;
const THICK = 1.2;
const OUTLINE = 2.4;

// A puppet's card, upright in the plane that faces the camera's heading. `stretch` scales its height.
fn card(in: InstIn, l: vec2f, top: f32, stretch: f32) -> SheetW {
  let s = standLocal(in, l, top);
  var q = s.pos;
  var n = s.n;
  // The flat camera showed depth towards it as a drop on screen; a card has no depth, so fold it back in.
  q = vec3f(q.x, q.y - q.z * PITCH, 0.0);
  if (in.note.z == N_PUPPET) {
    let st = 1.0 + in.pose.z;
    q = vec3f(q.x / sqrt(st), q.y * st, 0.0);
    q = rotAxis(q, vec3f(0.0, 0.0, 1.0), in.pose.x);
    n = rotAxis(n, vec3f(0.0, 0.0, 1.0), in.pose.x);
    q.y += in.pose.y;
  }
  let right = S.right.xyz;
  let back = normalize(vec3f(-S.fwd.x, 0.0, -S.fwd.z));
  let up = vec3f(0.0, 1.0, 0.0);
  let g = groundAt(in.note.xy, 0.0);
  return SheetW(g + right * q.x + up * (q.y * stretch), right * n.x + up * n.y + back * n.z);
}

fn sheetWorld(in: InstIn, l: vec2f, top: f32) -> SheetW {
  if (in.note.z == N_OVERLAY) { return overlayWorld(in, l); }
  let part = i32(in.b.y + 0.5) % PART_SLOTS;
  if (part == P_CUT) {
    // The cut sweeps over the board at waist height and follows its steps.
    let cs = cos(in.b.x);
    let sn = sin(in.b.x);
    let p = in.a.xy + vec2f(l.x * cs - l.y * sn, l.x * sn + l.y * cs);
    return SheetW(vec3f(p.x, terrainH(p) + S.tune.y, p.y), vec3f(0.0, 1.0, 0.0));
  }
  return card(in, l, top, S.tune.x);
}

// The art is shown as drawn: no shading on the cards.
fn sheetShade(n: vec3f, pos: vec3f) -> f32 { return 1.0; }

fn decalWorld(in: InstIn, part: i32, p: vec2f, l: vec2f) -> vec3f {
  if (part == P_SLASH) { return groundAt(p, S.tune.y - 3.0); }
  return groundAt(p, 0.9);
}

// The shadow of the card at its true height, not the stretched one.
@vertex
fn vs_board_shadow(@builtin(vertex_index) vi: u32, in: InstIn) -> VOut {
  let loc = sheetLocal(vi, in.a);
  let part = i32(in.b.y + 0.5) % PART_SLOTS;
  var w = card(in, loc.l, loc.top, 1.0);
  if (part == P_CUT) { w = sheetWorld(in, loc.l, loc.top); }
  let L = S.light.xyz;
  let base = terrainH(in.note.xy);
  var g = w.pos - L * ((w.pos.y - base) / L.y);
  g.y = terrainH(g.xz) + 0.8;
  w.pos = g;
  w.n = vec3f(0.0, 1.0, 0.0);
  var o = sheetOut(in, loc, w, 1.0);
  if (isFlat(part) || in.note.z == N_OVERLAY) { o.pos = OFF_SCREEN; }
  return o;
}

fn propWorld(v: EnvIn, pos: vec3f, dir: vec3f) -> SheetW {
  let st = propState(v);
  var p = pos;
  // Pressed down like a spring-loaded piece, spreading a little as it goes.
  p = vec3f(p.x * (1.0 + 0.18 * st.x), p.y * (1.0 - 0.8 * st.x), p.z * (1.0 + 0.18 * st.x));
  p.x += st.y * sin(S.eye.w * 42.0 + v.aux.x * 1.9) * 0.03 * p.y;
  return SheetW(groundAt(v.anchor, 0.0) + p, normalize(vec3f(dir.x, dir.y * (1.0 + 2.0 * st.x), dir.z)));
}

@fragment
fn fs_terrain(i: EnvOut) -> @location(0) vec4f {
  // A board of stacked sheets: each level has its own tint, like a contour model, with squares ruled on it.
  let n = terrainN(i.world.xz);
  let level = floor(i.world.y / max(S.terrain.z, 1.0) + 0.5);
  var col = groundPaper(i.world.xz);
  col = mix(col, vec3f(0.78, 0.83, 0.72), 0.3 * clamp(0.5 + level * 0.25, 0.0, 1.0));
  col *= 1.0 + 0.035 * level;
  // The risers between levels are cut edges in ink wash.
  let riser = smoothstep(0.95, 0.7, n.y);
  col = mix(col, INK, riser * 0.4);
  // Squares, as on a playing board.
  let cell = abs(fract(i.world.xz / S.tune.z + 0.5) - 0.5) * S.tune.z;
  let line = 1.0 - smoothstep(0.6, 1.6, min(cell.x, cell.y) / S.right.w);
  col = mix(col, INK, line * 0.1 * (1.0 - riser));
  // Outside the walls the board's rim is bare card.
  let out = max(max(S.arena.x - i.world.x, i.world.x - S.arena.z), max(S.arena.y - i.world.z, i.world.z - S.arena.w));
  col = mix(col, col * vec3f(0.9, 0.85, 0.78), smoothstep(10.0, 60.0, out));
  col *= 0.86 + 0.16 * clamp(dot(n, S.light.xyz), 0.0, 1.0);
  return vec4f(col, 1.0);
}

@fragment
fn fs_prop(i: EnvOut) -> @location(0) vec4f {
  // Painted playing pieces: three flat tones. Material 2 is the piece's base.
  let d = dot(normalize(i.nrm), S.light.xyz);
  let tone = mix(0.62, 0.84, step(-0.1, d)) + 0.16 * step(0.45, d);
  var col = i.col * tone;
  if (i.aux.y > 1.5) { col = mix(INK, i.col, 0.25) * (0.8 + 0.3 * step(0.5, d)); }
  return vec4f(col, 1.0);
}
