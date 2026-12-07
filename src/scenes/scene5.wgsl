// Scene 5: a paper world with paper actors (#71). Goes after kit.wgsl.
//
// Everything is a flat sheet with no thickness, standing in a 3D world: the puppets, the trees (stage flats cut
// from printed paper, white on the back, held up by a folded stand), the rocks (a sheet folded into a tent) and
// the ground (torn sheets stacked into levels). The sheets are solid to each other: the paper writes depth, so
// a puppet can walk round a tree and be cut off by it exactly where the two sheets cross.
// The puppets behave like paper: they turn about the vertical to head where they go, curl in the air they move
// through, bow before a blow, and glide flat like a thrown card in their roll.
//
// pose: x yaw (radians about the vertical through the feet), y hop, z curl (the sheet's sides bow back),
// w tip (radians about the feet, positive away from the camera).
// S.tune: x gap between a puppet's layers, y waist height of a slash.
// S.props[i]: x turn (0 as it stands, 1 edge-on to the camera), y fold (0..1 once it is cut), z the height of its
// crease (negative folds it the other way; 0 crumples it flat instead), w shake.

const EDGES = 0u;
const THICK = 0.0;
const OUTLINE = 0.0;

const X_AXIS = vec3f(1.0, 0.0, 0.0);

fn sheetWorld(in: InstIn, l: vec2f, top: f32) -> SheetW {
  if (in.note.z == N_OVERLAY) { return overlayWorld(in, l); }
  let part = i32(in.b.y + 0.5) % PART_SLOTS;
  if (part == P_CUT) {
    // The cut is a ribbon of paper whipped level through the air; a wave runs along it.
    let cs = cos(in.b.x);
    let sn = sin(in.b.x);
    let p = in.a.xy + vec2f(l.x * cs - l.y * sn, l.x * sn + l.y * cs);
    let wave = 5.0 * sin(l.x * 0.07 + S.eye.w * 24.0);
    return SheetW(vec3f(p.x, terrainH(p) + S.tune.y + wave, p.y), vec3f(0.0, 1.0, 0.0));
  }
  let s = standLocal(in, l, top);
  var q = s.pos;
  var n = s.n;
  if (in.note.z == N_PUPPET) {
    q.z += partLayer(in) * S.tune.x;
    // Curl: the sheet's sides bow back, more the further from its middle.
    let span = max(in.e.y * 0.5, 12.0);
    q.z -= in.pose.z * q.x * q.x / span;
    n = normalize(n + vec3f(in.pose.z * 2.0 * q.x / span * n.z, 0.0, 0.0));
    q = rotAxis(q, X_AXIS, -in.pose.w);
    n = rotAxis(n, X_AXIS, -in.pose.w);
    q = rotY(q, in.pose.x);
    n = rotY(n, in.pose.x);
    q.y += in.pose.y;
  }
  return SheetW(groundAt(in.note.xy, 0.0) + q, n);
}

fn sheetShade(n: vec3f, pos: vec3f) -> f32 {
  return 0.86 + 0.14 * clamp(dot(n, S.light.xyz) * 2.2, 0.0, 1.0);
}

fn decalWorld(in: InstIn, part: i32, p: vec2f, l: vec2f) -> vec3f {
  if (part == P_SLASH) { return groundAt(p, S.tune.y - 4.0); }
  return groundAt(p, 0.9);
}

fn propWorld(v: EnvIn, pos: vec3f, dir: vec3f) -> SheetW {
  let st = propState(v);
  var p = pos;
  var d = dir;
  // Paper is never still: it leans in the air, and rattles when something lands near it.
  let sway = 0.018 * sin(S.eye.w * 1.7 + v.aux.x * 2.3) + st.w * 0.05 * sin(S.eye.w * 40.0 + v.aux.x);
  p.z += sway * p.y;
  if (st.y > 0.0) {
    let crease = abs(st.z);
    if (crease < 0.5) {
      // No crease: it is crumpled flat.
      p.y *= 1.0 - 0.86 * st.y;
    } else if (p.y > crease) {
      // Cut through: what stands above the crease folds over and hangs.
      let a = st.y * 1.85 * sign(st.z);
      let r = rotAxis(vec3f(p.x, p.y - crease, p.z), X_AXIS, a);
      p = vec3f(r.x, r.y + crease, r.z);
      d = rotAxis(d, X_AXIS, a);
    }
  }
  // Turned edge-on by the player's touch.
  p = rotY(p, st.x * 1.45);
  d = rotY(d, st.x * 1.45);
  return SheetW(groundAt(v.anchor, 0.0) + p, d);
}

@fragment
fn fs_terrain(i: EnvOut) -> @location(0) vec4f {
  // Torn sheets laid one on another: each level is a sheet of its own tint, and where one ends its torn white
  // edge shows, with the shade it throws on the sheet below.
  let n = terrainN(i.world.xz);
  let step_h = max(S.terrain.z, 1.0);
  let level = floor(i.world.y / step_h + 0.5);
  var col = groundPaper(i.world.xz);
  let tint = fract(level * 0.37 + 0.2);
  col = mix(col, mix(vec3f(0.93, 0.9, 0.82), vec3f(0.8, 0.86, 0.78), tint), 0.42);
  let riser = smoothstep(0.96, 0.78, n.y);
  let f = fract(i.world.y / step_h + 0.5);
  let ragged = 0.5 + 0.2 * (vnoise(i.world.xz * 0.12) - 0.5);
  let edge = mix(col * vec3f(0.72, 0.7, 0.74), vec3f(0.99, 0.98, 0.95), step(ragged, f));
  col = mix(col, edge, riser);
  col *= 0.88 + 0.14 * clamp(dot(n, S.light.xyz), 0.0, 1.0);
  return vec4f(haze(col, i.world, 1500.0, 3400.0), 1.0);
}

@fragment
fn fs_prop(i: EnvOut) -> @location(0) vec4f {
  // Printed paper: a wash of colour with the paper showing through. Material 1 is bare paper (backs, stands).
  let n = normalize(i.nrm);
  var col = mix(PAPER, i.col, 0.82);
  if (i.aux.y > 0.5) { col = PAPER; }
  col *= 0.8 + 0.2 * abs(dot(n, S.light.xyz)) * 1.6;
  col *= 0.95 + 0.07 * vnoise(i.local.xy * vec2f(0.9, 0.14) + i.local.zz);
  return vec4f(haze(col, i.world, 1500.0, 3400.0), 1.0);
}
