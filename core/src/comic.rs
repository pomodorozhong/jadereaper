//! Comic hit effects (#69): ink and cut-paper drawings laid over the scene when a hit lands, after the hand-drawn
//! effects of comic books and the Spider-Verse films, restyled as paper and ink. What a hit gets depends only on
//! its damage, whether or not it kills:
//!
//! - Under `heavy_damage`: contact marks (emanata), a few short curved ink ticks and a small crack where it landed.
//! - From `heavy_damage`: a ring of thin ink rays round the point of contact.
//! - From `star_damage`: a small star cut from plain paper (optionally with a zigzag inked inside, and rays).
//! - A kill draws its effect `kill_size` times bigger and freezes at least `kill_stop` frames.
//! - Now and then an SFX word on a jagged paper burst (`word_star`, `word_kill`, `word_heavy`). The core draws the
//!   paper and says where it is (`Game::words`); the host letters the word over it (`src/comic.js`), from
//!   `src/i18n.js`.
//! - Melee swings leave a dry-brush smear behind the cut, and lunges and charges a few speed lines along their path.
//!
//! Every effect is a short run of drawings, each held for `hold` 60 Hz frames (4 is about 15 drawings a second;
//! film on twos would be 5), not a smooth fade: each drawing is a new variant of its shape, and can also turn
//! (`jitter`) and shrink (`shrink`), so repeats never look the same. Effects age by simulation step, and keep aging
//! through hit-stop, so the frozen frame still shows them. The hit-stop itself comes in steps by tier.
//!
//! Looks only: every random number comes from `fx_rng`, never the run's `rng`, so effects never change the run
//! (the hit-stop does, as it always has). The numbers are `comic.numbers` in `content/game.json`, tuned in `?fx`.

use crate::content::*;
use crate::game::{Game, STEP};
use core::f32::consts::TAU;

/// Most comic effects alive at once; more are dropped.
pub const MAX_COMICS: usize = 64;
/// Floats per word in the words buffer the host reads: x, y (world units, the middle of the word's paper), half
/// width, half height, rotation (radians), which word (0..1, scaled by the host to its word list), its list (1 the
/// hit words, 2 the kill words), and the drawing's index.
pub const WORD_FLOATS: usize = 8;
/// The ink of the marks, rays and speed lines; `ink` sets how strong.
const INK: [f32; 4] = [0.17, 0.15, 0.13, 1.0];

/// How hard a hit was, by its damage, which picks its effect and its hit-stop.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Tier {
    /// Ink ticks.
    Light,
    /// Ink rays.
    Heavy,
    /// A paper star.
    Star,
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum ComicKind {
    /// Contact marks: `size` is the ticks' length, `rot` points from the hit back towards the attacker.
    Marks,
    /// A ring of ink rays: `size` is its radius.
    Rays,
    /// A paper star: `size` is its radius.
    Star,
    /// An SFX word's paper: `size` is its half width.
    Word,
    /// Speed lines along `rot`: `size` is their half length, `width` how far apart they spread.
    Speed,
    /// A dry-brush smear of a swing: `size` is its radius, `width` the way it sweeps (1 or -1).
    Smear,
}

#[derive(Clone, Copy, Debug)]
pub struct Comic {
    pub kind: ComicKind,
    /// Ground point, and how high above it the effect is drawn.
    pub x: f32,
    pub y: f32,
    pub z: f32,
    pub rot: f32,
    pub size: f32,
    pub width: f32,
    /// Steps since it appeared, and how many drawings it shows before it goes.
    pub age: u32,
    pub drawings: u32,
    pub seed: f32,
    pub color: [f32; 4],
    /// A word: which one (0..1), and whether the hit killed (its word comes from the kill list).
    pub pick: f32,
    pub kill: bool,
}

impl Comic {
    fn new(kind: ComicKind, x: f32, y: f32, z: f32, size: f32, drawings: u32, seed: f32) -> Comic {
        Comic {
            kind,
            x,
            y,
            z,
            rot: 0.0,
            size,
            width: 0.0,
            age: 0,
            drawings: drawings.max(1),
            seed,
            color: INK,
            pick: 0.0,
            kill: false,
        }
    }
}

/// A number from 0 to 1 for drawing `k` of an effect with this seed, so each drawing differs but stays the same
/// while it is held.
fn vary(seed: f32, k: u32, salt: f32) -> f32 {
    let v = (seed * 91.37 + k as f32 * 17.13 + salt * 3.71).sin() * 43_758.547;
    v - v.floor()
}

fn frames(n: f32) -> u32 {
    n.round().max(1.0) as u32
}

impl ComicTune {
    /// The tier a hit of `dmg` damage gets.
    pub fn tier(&self, dmg: f32) -> Tier {
        if dmg >= self.star_damage {
            Tier::Star
        } else if dmg >= self.heavy_damage {
            Tier::Heavy
        } else {
            Tier::Light
        }
    }
}

impl Game {
    fn add_comic(&mut self, c: Comic) {
        if self.comics.len() < MAX_COMICS {
            self.comics.push(c);
        }
    }

    /// Age every comic effect by one step. Runs through hit-stop too.
    pub(crate) fn tick_comics(&mut self) {
        let hold = frames(self.comic_tune.hold);
        self.word_wait = (self.word_wait - STEP).max(0.0);
        for c in self.comics.iter_mut() {
            c.age += 1;
        }
        self.comics.retain(|c| c.age < hold * c.drawings);
    }

    /// The comic side of an enemy taking a hit: picks the tier by damage, throws its effects and returns its
    /// hit-stop in seconds. `(x, y)` is the enemy's ground point, `r` its body radius, `(hx, hy)` the way the hit
    /// pushes it (zero when it comes from nowhere in particular).
    pub(crate) fn comic_hit(
        &mut self,
        x: f32,
        y: f32,
        r: f32,
        (hx, hy): (f32, f32),
        dmg: f32,
        kill: bool,
    ) -> f32 {
        let t = self.comic_tune;
        let mut tier = t.tier(dmg);
        // With no rays, a heavy hit leaves bigger ticks instead.
        let rays = t.rays_size >= 1.0;
        // The point of contact: the side facing the attacker, partway up the body.
        let (cx, cy) = (x - hx * r * 0.8, y - hy * r * 0.4);
        let z = r * 2.0 * t.lift;
        // Bigger enemies get bigger effects, up to 1.6 times the size; a kill's is `kill_size` times bigger.
        let big = (r / 16.0).sqrt().clamp(1.0, 1.6) * if kill { t.kill_size } else { 1.0 };
        let back = if hx.abs() + hy.abs() > 1e-3 {
            (-hy).atan2(-hx)
        } else {
            self.fx_rng.f() * TAU
        };
        let seed = self.fx_rng.f();
        if tier == Tier::Heavy && !rays {
            tier = Tier::Light;
        }
        match tier {
            Tier::Light => {
                let heavy = dmg >= t.heavy_damage;
                let (size, n) = if heavy {
                    (t.marks_size * 1.4, t.heavy_drawings)
                } else {
                    (t.marks_size, t.light_drawings)
                };
                let mut m = Comic::new(
                    ComicKind::Marks,
                    cx,
                    cy,
                    z,
                    size * big.sqrt(),
                    frames(n),
                    seed,
                );
                m.rot = back;
                self.add_comic(m);
            }
            Tier::Heavy => {
                let b = Comic::new(
                    ComicKind::Rays,
                    cx,
                    cy,
                    z,
                    t.rays_size * big,
                    frames(t.heavy_drawings),
                    seed,
                );
                let rot = self.fx_rng.f() * TAU;
                self.add_comic(Comic { rot, ..b });
            }
            Tier::Star => {
                let mut b = Comic::new(
                    ComicKind::Star,
                    cx,
                    cy,
                    z,
                    t.star_size * big,
                    frames(t.star_drawings),
                    seed,
                );
                b.rot = self.fx_rng.f() * TAU;
                b.color = [t.star_r, t.star_g, t.star_b, 1.0];
                self.add_comic(b);
            }
        }
        // An SFX word, now and then, never two too close together. A hit can roll for each chance it has.
        let chance = match tier {
            Tier::Star => t.word_star,
            Tier::Heavy => t.word_heavy,
            Tier::Light => 0.0,
        }
        .max(if kill { t.word_kill } else { 0.0 });
        let roll = self.fx_rng.f();
        if chance > 0.0 && roll < chance && self.word_wait <= 0.0 {
            self.word_wait = t.word_gap;
            // Up and off to the side away from the attacker, so it does not cover the hit.
            let side = if hx.abs() > 0.1 { hx.signum() } else { 1.0 };
            let mut w = Comic::new(
                ComicKind::Word,
                cx + side * t.word_w * 0.45,
                cy,
                z + t.word_lift * big.sqrt(),
                t.word_w,
                frames(t.word_drawings),
                self.fx_rng.f(),
            );
            w.rot = side * 0.12;
            w.width = t.word_h;
            w.color = [t.word_r, t.word_g, t.word_b, 1.0];
            w.pick = self.fx_rng.f();
            w.kill = kill;
            self.add_comic(w);
        }
        let stop = match tier {
            Tier::Light => t.light_stop,
            Tier::Heavy => t.heavy_stop,
            Tier::Star => t.star_stop,
        }
        .max(if kill { t.kill_stop } else { 0.0 });
        // Half a step short of the whole frames, so rounding never freezes one frame more.
        (stop.max(0.0) - 0.5).max(0.0) * STEP
    }

    /// A melee swing's smear: a dry-brush crescent trailing the cut, sweeping `sweep` (1 or -1) round `rot`.
    pub(crate) fn comic_smear(
        &mut self,
        x: f32,
        y: f32,
        reach: f32,
        rot: f32,
        sweep: f32,
        color: [f32; 3],
    ) {
        let t = self.comic_tune;
        if t.smear <= 0.0 || self.reduce_motion {
            return;
        }
        let mut s = Comic::new(
            ComicKind::Smear,
            x,
            y,
            24.0,
            reach * 1.1,
            frames(t.smear_drawings),
            self.fx_rng.f(),
        );
        s.rot = rot - 0.55 * sweep;
        s.width = sweep;
        s.color = [color[0], color[1], color[2], 0.3];
        self.add_comic(s);
    }

    /// Speed lines along a lunge or charge from `(x, y)`, `len` long in direction `rot`.
    pub(crate) fn comic_speed(&mut self, x: f32, y: f32, len: f32, rot: f32) {
        let t = self.comic_tune;
        if t.speed_lines <= 0.0 || self.reduce_motion {
            return;
        }
        let (c, s) = (rot.cos(), rot.sin());
        let half = len * 0.4 * t.speed_len;
        let mut l = Comic::new(
            ComicKind::Speed,
            x + c * len * 0.35,
            y + s * len * 0.35,
            30.0,
            half.max(12.0),
            frames(t.smear_drawings),
            self.fx_rng.f(),
        );
        l.rot = rot;
        l.width = 30.0;
        self.add_comic(l);
    }

    /// Draw every comic effect, above everything else, and fill the words buffer for the host.
    pub(crate) fn draw_comics(&mut self) {
        self.words.clear();
        let t = self.comic_tune;
        let hold = frames(t.hold);
        // The ink of marks, rays and speed lines, as strong as `ink`.
        let ink = [INK[0], INK[1], INK[2], t.ink.clamp(0.0, 1.0)];
        for i in 0..self.comics.len() {
            let c = self.comics[i];
            let k = c.age / hold;
            let v = |salt: f32| vary(c.seed, k, salt);
            // Each drawing: its own turn and variant, and a little smaller than the one before.
            let turn = t.jitter * (v(1.0) - 0.5);
            let scale = (1.0 - t.shrink * k as f32).max(0.3);
            let dseed = v(2.0);
            let (x, y) = (c.x, c.y - c.z);
            match c.kind {
                ComicKind::Marks => {
                    let n = t.marks_count.round().clamp(0.0, 8.0) as u32;
                    let len = c.size * scale;
                    // Ticks fan out round the side the hit came from, each a short curved stroke pointing away.
                    for j in 0..n {
                        let f = if n > 1 {
                            j as f32 / (n - 1) as f32 - 0.5
                        } else {
                            0.0
                        };
                        let a = c.rot
                            + turn
                            + f * 1.6
                            + 0.25 * (vary(c.seed, k, 10.0 + j as f32) - 0.5);
                        let d = len * (1.1 + 0.4 * vary(c.seed, k, 20.0 + j as f32));
                        self.put(
                            x + a.cos() * d,
                            y + a.sin() * d * 0.8,
                            len * 0.55,
                            len * 0.3,
                            a,
                            P_TICKS,
                            0.0,
                            vary(c.seed, k, 30.0 + j as f32),
                            ink,
                        );
                    }
                    if t.crack > 0.0 {
                        let cr = len * 0.5;
                        self.put(x, y, cr, cr, turn * 3.0, P_CRACK, 0.0, dseed, ink);
                    }
                }
                ComicKind::Rays => {
                    let r = c.size * scale;
                    self.put(x, y, r, r, c.rot + turn, P_RAYS, 0.0, dseed, ink);
                }
                ComicKind::Star => {
                    let r = c.size * scale;
                    if t.star_rays > 0.0 {
                        let rr = r * t.star_rays.max(1.0);
                        self.put(x, y, rr, rr, c.rot + turn, P_RAYS, 0.0, dseed, ink);
                    }
                    // Spike count and variant ride in the seed; a negative seed draws no zigzag inside.
                    let spikes = t.star_spikes.round().clamp(5.0, 24.0);
                    let zig = if t.zigzag > 0.0 { 1.0 } else { -1.0 };
                    self.put(
                        x,
                        y,
                        r,
                        r,
                        c.rot + turn * 1.5,
                        P_BURST,
                        0.0,
                        zig * (spikes + dseed * 0.99),
                        c.color,
                    );
                }
                ComicKind::Word => {
                    // The word swells in over its first drawing, then holds with small turns.
                    let grow = if k == 0 { 0.8 } else { 1.0 };
                    let (hw, hh) = (c.size * grow, c.width * grow);
                    let rot = c.rot + turn * 0.4;
                    self.put(x, y, hw, hh, rot, P_SFX, 0.0, dseed, c.color);
                    if self.words.len() < MAX_COMICS {
                        let list = if c.kill { 2.0 } else { 1.0 };
                        self.words.push([x, y, hw, hh, rot, c.pick, list, k as f32]);
                    }
                }
                ComicKind::Speed => {
                    let (cs, sn) = (c.rot.cos(), c.rot.sin());
                    // A new set of lines each drawing, sliding a little further along.
                    let slide = c.size * 0.25 * k as f32;
                    self.put(
                        x + cs * slide,
                        y + sn * slide,
                        c.size,
                        c.width,
                        c.rot,
                        P_SPEED,
                        0.0,
                        // The line count rides in the seed, like the burst's spikes.
                        t.speed_count.round().clamp(1.0, 16.0) + dseed * 0.99,
                        ink,
                    );
                }
                ComicKind::Smear => {
                    let r = c.size * (1.0 + 0.08 * k as f32);
                    let rot = c.rot + c.width * 0.35 * k as f32;
                    // A smear sweeping the other way is the same crescent mirrored: the shader reads a seed of 1 or
                    // more as mirrored.
                    let flip = if c.width < 0.0 { 1.0 } else { 0.0 };
                    self.put(x, y, r, r, rot, P_SMEAR, 0.0, dseed + flip, c.color);
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::defs::*;

    fn game() -> Game {
        let mut g = Game::new(3);
        g.set_view(640.0, 360.0);
        g.stage_begin();
        g
    }

    fn parts(g: &Game) -> Vec<f32> {
        g.inst.iter().map(|i| i.part % PART_SLOTS).collect()
    }

    fn quiet(g: &mut Game) {
        g.comic_tune.word_star = 0.0;
        g.comic_tune.word_heavy = 0.0;
        g.comic_tune.word_kill = 0.0;
    }

    #[test]
    fn damage_alone_picks_ticks_rays_or_a_paper_star_and_a_kill_stops_longest() {
        let mut g = game();
        quiet(&mut g);
        let (heavy, star) = (g.comic_tune.heavy_damage, g.comic_tune.star_damage);
        let kinds = |g: &mut Game, dmg: f32, kill: bool| {
            let stop = g.comic_hit(0.0, 0.0, 16.0, (1.0, 0.0), dmg, kill);
            (g.comics.last().unwrap().kind, stop)
        };
        let (light, light_stop) = kinds(&mut g, heavy - 1.0, false);
        assert_eq!(light, ComicKind::Marks);
        let (rays, heavy_stop) = kinds(&mut g, heavy, false);
        assert_eq!(rays, ComicKind::Rays);
        let (paper, star_stop) = kinds(&mut g, star, false);
        assert_eq!(paper, ComicKind::Star);
        assert!(light_stop < heavy_stop && heavy_stop < star_stop);
        // A kill keeps the effect its damage gives, bigger, and freezes at least `kill_stop`.
        let size = g.comics.last().unwrap().size;
        let (killed, kill_stop) = kinds(&mut g, star, true);
        assert_eq!(killed, ComicKind::Star);
        assert!(g.comics.last().unwrap().size > size);
        assert!(kill_stop >= star_stop);
        assert_eq!(kinds(&mut g, 1.0, true).0, ComicKind::Marks);
        // With no rays, heavy hits leave bigger ticks.
        g.comic_tune.rays_size = 0.0;
        assert_eq!(kinds(&mut g, heavy, false).0, ComicKind::Marks);
    }

    #[test]
    fn effects_change_drawing_every_hold_frames_and_then_go() {
        let mut g = game();
        quiet(&mut g);
        let star = g.comic_tune.star_damage;
        g.comic_hit(0.0, 0.0, 16.0, (1.0, 0.0), star, false);
        let hold = g.comic_tune.hold as u32;
        let drawings = g.comic_tune.star_drawings as u32;
        // update(0) draws without stepping.
        let burst = |g: &mut Game| {
            g.update(0.0);
            *g.inst
                .iter()
                .find(|i| i.part % PART_SLOTS == P_BURST)
                .expect("the burst is drawn")
        };
        let mut seen = vec![burst(&mut g)];
        for _ in 1..hold * drawings {
            g.tick_comics();
            seen.push(burst(&mut g));
        }
        for f in 1..seen.len() {
            // Each drawing is a new variant of the shape (its seed), even with no turn or shrink.
            let same = seen[f].seed == seen[f - 1].seed;
            assert_eq!(same, !(f as u32).is_multiple_of(hold), "frame {f}");
        }
        g.tick_comics();
        assert!(g.comics.is_empty());
    }

    #[test]
    fn a_kill_can_add_a_word_but_not_two_at_once() {
        let mut g = game();
        quiet(&mut g);
        g.comic_tune.word_kill = 1.0;
        g.comic_hit(0.0, 0.0, 16.0, (1.0, 0.0), 30.0, true);
        g.comic_hit(0.0, 0.0, 16.0, (1.0, 0.0), 30.0, true);
        let words = g
            .comics
            .iter()
            .filter(|c| c.kind == ComicKind::Word)
            .count();
        assert_eq!(words, 1, "the second waits out word_gap");
        g.update(0.0);
        assert_eq!(g.words.len(), 1);
        assert!(parts(&g).contains(&P_SFX));
        assert_eq!(g.words[0][6], 2.0, "a kill's word");
    }

    #[test]
    fn reduce_motion_drops_swing_lines_but_keeps_marks() {
        let mut g = game();
        g.reduce_motion = true;
        g.comic_smear(0.0, 0.0, 60.0, 0.0, 1.0, [1.0; 3]);
        g.comic_speed(0.0, 0.0, 100.0, 0.0);
        assert!(g.comics.is_empty());
        g.comic_hit(0.0, 0.0, 16.0, (1.0, 0.0), 5.0, false);
        assert_eq!(g.comics.len(), 1);
    }

    #[test]
    fn comic_effects_never_change_the_run() {
        // The same run with the effects' numbers turned all the way down and up replays the same, as long as the
        // hit-stop stays the same.
        let run = |words: f32, size: f32| {
            let mut g = Game::new(21);
            g.set_view(640.0, 360.0);
            g.running = true;
            g.enter_room(0);
            g.comic_tune.word_kill = words;
            g.comic_tune.word_heavy = words;
            g.comic_tune.word_star = words;
            g.comic_tune.star_size = size;
            g.comic_tune.rays_size = size;
            g.comic_tune.marks_count = size / 10.0;
            let mut bot = crate::bot::Bot::default();
            for _ in 0..(60 * 60) {
                g.input = bot.input(&g);
                g.update(1.0 / 60.0);
                if g.choosing {
                    g.choose(0);
                }
            }
            assert!(g.kills > 0);
            g.state_hash()
        };
        assert_eq!(run(0.0, 10.0), run(1.0, 80.0));
    }
}
