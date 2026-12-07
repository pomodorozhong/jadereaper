// Scene 2: a pop-up book (#71). Goes after kit.wgsl.
//
// Nothing turns to the camera. Every puppet is a card standing upright on the page, facing the reader, with
// its parts a few units apart in depth like the layers of a pop-up, so the perspective camera shows them slide over
// each other as a puppet crosses the room. A card is hinged along its foot: it rocks from side to side as it walks, hinges back to wind up
// and snaps forward to strike, and folds flat onto the page for its roll. The props are folded white paper,
// pleated and creased, and they fold down onto the page when they would hide the player.
//
// pose: x hinge (radians about the card's foot, positive tips its top away from the reader), y hop, z rock
// (radians in the card's plane), w unused.
// S.tune: x gap between a puppet's layers, y waist height of a slash, z how steeply a slash's blade is banked.
// S.props[i]: x fold (0 standing, 1 flat on the page), y shake.

const EDGES = 1u;
const THICK = 1.0;
const OUTLINE = 1.1;

fn hinge(v: vec3f, a: f32) -> vec3f {
  let c = cos(a);
  let s = sin(a);
  return vec3f(v.x, v.y * c + v.z * s, -v.y * s + v.z * c);
}

fn sheetWorld(in: InstIn, l: vec2f, top: f32) -> SheetW {
  if (in.note.z == N_OVERLAY) { return overlayWorld(in, l); }
  let part = i32(in.b.y + 0.5) % PART_SLOTS;
  if (part == P_CUT) {
    // The cut is a blade of paper banked on edge: it rises on one side of the swing and falls on the other.
    let dir = vec2f(cos(in.b.x), sin(in.b.x));
    let side = vec2f(-dir.y, dir.x);
    let bank = S.tune.z;
    let p = in.a.xy + dir * l.x + side * l.y * cos(bank);
    let h = terrainH(in.note.xy) + S.tune.y - l.y * sin(bank);
    return SheetW(vec3f(p.x, max(h, terrainH(p) + 1.0), p.y), normalize(vec3f(-side.x * sin(bank), cos(bank), -side.y * sin(bank))));
  }
  let s = standLocal(in, l, top);
  var q = s.pos;
  var n = s.n;
  if (in.note.z == N_PUPPET) {
    // Layers of the pop-up: each part stands a little nearer the reader than the one behind it.
    q.z += partLayer(in) * S.tune.x;
    q = rotAxis(q, vec3f(0.0, 0.0, 1.0), in.pose.z);
    n = rotAxis(n, vec3f(0.0, 0.0, 1.0), in.pose.z);
    q = hinge(q, in.pose.x);
    n = hinge(n, in.pose.x);
    q.y += in.pose.y;
  }
  return SheetW(groundAt(in.note.xy, 0.0) + q, n);
}

// The page is lit from the upper left; a card hinged away from the light goes into shade, so folds read.
fn sheetShade(n: vec3f, pos: vec3f) -> f32 {
  let lit = dot(n, S.light.xyz) / S.light.z;
  return 1.0 - 0.34 * clamp(1.0 - lit, 0.0, 1.0);
}

fn decalWorld(in: InstIn, part: i32, p: vec2f, l: vec2f) -> vec3f {
  return groundAt(p, 0.8);
}

fn propWorld(v: EnvIn, pos: vec3f, dir: vec3f) -> SheetW {
  let st = propState(v);
  // Folding down: the whole prop hinges back onto the page about its foot, and flattens as it goes.
  let a = st.x * 1.5;
  var p = vec3f(pos.x, pos.y, pos.z * (1.0 - 0.75 * st.x));
  p.x += st.y * sin(S.eye.w * 40.0 + v.aux.x) * 0.03 * p.y;
  p = hinge(p, a);
  let d = hinge(dir, a);
  return SheetW(groundAt(v.anchor, 0.6) + p, d);
}

@fragment
fn fs_terrain(i: EnvOut) -> @location(0) vec4f {
  // A white page with the book's gutter down the middle and a faint ruled wash.
  var col = mix(groundPaper(i.world.xz), PAPER, 0.55);
  let gutter = smoothstep(46.0, 0.0, abs(i.world.x));
  col *= 1.0 - 0.16 * gutter * gutter;
  col *= 0.86 + 0.16 * clamp(dot(normalize(i.nrm), S.light.xyz), 0.0, 1.0);
  // Outside the arena the page is the book's cover board.
  let out = max(max(S.arena.x - i.world.x, i.world.x - S.arena.z), max(S.arena.y - i.world.z, i.world.z - S.arena.w));
  col = mix(col, col * vec3f(0.9, 0.86, 0.8), smoothstep(40.0, 120.0, out));
  return vec4f(haze(col, i.world, 1500.0, 3600.0), 1.0);
}

@fragment
fn fs_prop(i: EnvOut) -> @location(0) vec4f {
  // Folded paper: each face takes its own flat tone from the light, with a wash of its colour.
  let n = normalize(i.nrm);
  let d = dot(n, S.light.xyz);
  let tone = 0.62 + 0.38 * clamp(d * 0.9 + 0.35, 0.0, 1.0);
  var col = mix(PAPER, i.col, 0.42 + 0.2 * i.aux.y) * tone;
  // A crease's pencil line where the pleats meet.
  col *= 0.95 + 0.08 * vnoise(i.local.xy * 0.4 + i.local.zz * 0.3);
  return vec4f(haze(col, i.world, 1500.0, 3600.0), 1.0);
}
