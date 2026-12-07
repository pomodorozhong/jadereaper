//! Comic hit effects (#69): one small drawing laid over the scene where a hit lands, after the hand-drawn
//! effects of comic books and the Spider-Verse films, restyled as paper and ink. Every hit gets exactly one, picked
//! by its damage alone, whether or not it kills:
//!
//! - Under `star_damage`: touch marks, a few small star outlines round the point of contact whose spikes don't join
//!   up (like the marks where Peni touches Noir's arm in Into the Spider-Verse).
//!   Their shape is set by the `touch_*` numbers, drawn by the shader from its globals (see `src/renderer.js`); as
//!   flat ink, or with `touch_paper` as strokes cut from paper with a white margin.
//! - From `star_damage`: a small star cut from plain paper, instead of the marks.
//!
//! The paper star's drawings are held `star_hold` frames each, so it can stay longer than the marks, and it can
//! move, resize, turn and settle between drawings like the marks (`star_settle`, `star_move`, `star_resize`,
//! `star_spin`, `star_reshape`, `star_pop`).
//!
//! The hit-stop is longer for harder hits: `light_stop` under `heavy_damage`, `heavy_stop` from it, `star_stop` for
//! the paper star.
//!
//! A kill draws its effect `kill_size` times bigger and freezes at least `kill_stop` frames.
//!
//! Each effect is a short run of drawings, each held for `hold` 60 Hz frames (1, the default, is a new drawing
//! every frame; film on twos would be 5), not a smooth fade: each drawing is a new variant of its shape, and can
//! also turn (`jitter`) and shrink (`shrink`). Effects age by simulation step, and keep aging through hit-stop, so
//! the frozen frame still shows them. The hit-stop itself comes in steps by tier.
//!
//! Looks only: every random number comes from `fx_rng`, never the run's `rng`, so effects never change the run
//! (the hit-stop does, as it always has). The numbers are `comic.numbers` in `content/game.json`, tuned in `?fx`.

use crate::content::*;
use crate::game::{Game, STEP};
use core::f32::consts::TAU;

/// Most comic effects alive at once; more are dropped.
pub const MAX_COMICS: usize = 64;

/// How hard a hit was, by its damage, which picks its effect and its hit-stop.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Tier {
    /// Touch marks and a short hit-stop.
    Light,
    /// Touch marks and a longer hit-stop.
    Heavy,
    /// A paper star.
    Star,
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum ComicKind {
    /// A cluster of touch marks: `size` is its radius.
    Touch,
    /// A paper star: `size` is its radius.
    Star,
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
    /// Steps since it appeared, and how many drawings it shows before it goes.
    pub age: u32,
    pub drawings: u32,
    pub seed: f32,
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

impl ComicTune {
    /// Frames each drawing of an effect of this kind is held: the paper star has its own, `star_hold`.
    pub fn hold_of(&self, kind: ComicKind) -> u32 {
        match kind {
            ComicKind::Touch => frames(self.hold),
            ComicKind::Star => frames(self.star_hold),
        }
    }
}

impl Game {
    /// Age every comic effect by one step. Runs through hit-stop too.
    pub(crate) fn tick_comics(&mut self) {
        let t = self.comic_tune;
        for c in self.comics.iter_mut() {
            c.age += 1;
        }
        self.comics
            .retain(|c| c.age < t.hold_of(c.kind) * c.drawings);
    }

    /// The comic side of an enemy taking a hit: picks the tier by damage, throws its effect and returns its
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
        let tier = t.tier(dmg);
        let (kind, size, n) = match tier {
            Tier::Light | Tier::Heavy => (ComicKind::Touch, t.touch_size, t.touch_drawings),
            Tier::Star => (ComicKind::Star, t.star_size, t.star_drawings),
        };
        // Bigger enemies get bigger effects, up to 1.6 times the size; a kill's is `kill_size` times bigger.
        let big = (r / 16.0).sqrt().clamp(1.0, 1.6) * if kill { t.kill_size } else { 1.0 };
        let seed = self.fx_rng.f();
        let rot = self.fx_rng.f() * TAU;
        if self.comics.len() < MAX_COMICS {
            // The point of contact: the side facing the attacker, partway up the body.
            self.comics.push(Comic {
                kind,
                x: x - hx * r * 0.8,
                y: y - hy * r * 0.4,
                z: r * 2.0 * t.lift,
                rot,
                size: size * big,
                age: 0,
                drawings: frames(n),
                seed,
            });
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

    /// Draw a cluster of touch marks, drawing `k`: each star's place, size, turn and shape come from the effect's own
    /// seed (fixed for its whole life) moved towards a fresh one for this drawing by `touch_move`, `touch_resize`,
    /// `touch_spin` and `touch_reshape`. From drawing `touch_settle` on, the stars hold still. `touch_pop` makes the
    /// first drawing bigger, and `touch_stagger` brings the stars in one after another, this many drawings apart.
    #[allow(clippy::too_many_arguments)]
    fn draw_touch(
        &mut self,
        c: &Comic,
        k: u32,
        x: f32,
        y: f32,
        r: f32,
        turn: f32,
        part: f32,
        ink: [f32; 4],
    ) {
        let t = self.comic_tune;
        let n = t.touch_count.round().clamp(1.0, 8.0) as u32;
        // The drawing whose variant shows: changes stop once the stars settle.
        let ke = k.min(t.touch_settle.round().max(0.0) as u32);
        let pop = if k == 0 { t.touch_pop.max(0.1) } else { 1.0 };
        let stagger = t.touch_stagger.round().max(0.0) as u32;
        for j in 0..n {
            if k < j * stagger {
                continue;
            }
            let fj = j as f32;
            let base = |salt: f32| vary(c.seed, 0, salt + fj * 10.0);
            let now = |salt: f32| vary(c.seed, ke, salt + fj * 10.0);
            let mix = |a: f32, b: f32, w: f32| a + (b - a) * w.clamp(0.0, 1.0);
            // Spread round the middle, each star in its own slice of the circle.
            let slice = TAU / n as f32;
            let a = c.rot
                + (fj + 0.25 + 0.5 * base(1.0)) * slice
                + t.touch_move * (now(1.0) - 0.5) * slice;
            let dist = t.touch_spread * (0.35 + 0.65 * mix(base(2.0), now(2.0), t.touch_move));
            let size = t.touch_mark * (0.7 + 0.6 * mix(base(3.0), now(3.0), t.touch_resize));
            let spin = base(4.0) * TAU + t.touch_spin * (now(4.0) - 0.5) * TAU;
            let shape = if t.touch_reshape > 0.0 {
                now(5.0)
            } else {
                base(5.0)
            };
            let sr = size * r * pop;
            self.put(
                x + a.cos() * dist * r,
                y + a.sin() * dist * r,
                sr,
                sr,
                spin + turn,
                part,
                0.0,
                shape,
                ink,
            );
        }
    }

    /// Draw the paper star, drawing `k`, changing between drawings like the touch marks: from its fixed place, size
    /// and turn towards a fresh one by `star_move` (in star radii), `star_resize` and `star_spin`, with new spikes each
    /// drawing when `star_reshape` is on, still from drawing `star_settle` on, and `star_pop` times bigger at first.
    #[allow(clippy::too_many_arguments)]
    fn draw_star(
        &mut self,
        c: &Comic,
        k: u32,
        x: f32,
        y: f32,
        r: f32,
        turn: f32,
        spikes: f32,
        paper: [f32; 4],
    ) {
        let t = self.comic_tune;
        let ke = k.min(t.star_settle.round().max(0.0) as u32);
        let now = |salt: f32| vary(c.seed, ke, salt);
        let pop = if k == 0 { t.star_pop.max(0.1) } else { 1.0 };
        let r = r * (1.0 + t.star_resize * (now(13.0) - 0.5)) * pop;
        let dx = t.star_move * (now(11.0) - 0.5) * 2.0 * c.size;
        let dy = t.star_move * (now(12.0) - 0.5) * 2.0 * c.size;
        let spin = t.star_spin * (now(14.0) - 0.5) * TAU;
        let shape = if t.star_reshape > 0.0 {
            now(2.0)
        } else {
            vary(c.seed, 0, 2.0)
        };
        self.put(
            x + dx,
            y + dy,
            r,
            r,
            c.rot + turn + spin,
            P_BURST,
            0.0,
            spikes + shape * 0.99,
            paper,
        );
    }

    /// Draw every comic effect, above everything else.
    pub(crate) fn draw_comics(&mut self) {
        let t = self.comic_tune;
        let ink = [t.touch_r, t.touch_g, t.touch_b, t.ink.clamp(0.0, 1.0)];
        let touch = if t.touch_paper > 0.0 {
            P_TOUCH_CUT
        } else {
            P_TOUCH
        };
        let paper = [t.star_r, t.star_g, t.star_b, 1.0];
        // Spike count and variant ride in the star's seed.
        let spikes = t.star_spikes.round().clamp(5.0, 24.0);
        for i in 0..self.comics.len() {
            let c = self.comics[i];
            let k = c.age / t.hold_of(c.kind);
            // Each drawing: its own variant, turn and size.
            let turn = t.jitter * (vary(c.seed, k, 1.0) - 0.5);
            let r = c.size * (1.0 - t.shrink * k as f32).max(0.3);
            let (x, y) = (c.x, c.y - c.z);
            self.note = Some((c.x, c.y, crate::defs::N_OVERLAY, 0.0));
            match c.kind {
                ComicKind::Touch => self.draw_touch(&c, k, x, y, r, turn, touch, ink),
                ComicKind::Star => self.draw_star(&c, k, x, y, r, turn, spikes, paper),
            }
            self.note = None;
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

    #[test]
    fn damage_alone_picks_touch_marks_or_a_paper_star_and_a_kill_stops_longest() {
        let mut g = game();
        // Its own freezes and kill size, so the steps can be told apart whatever the defaults are.
        let t = &mut g.comic_tune;
        (
            t.light_stop,
            t.heavy_stop,
            t.star_stop,
            t.kill_stop,
            t.kill_size,
        ) = (2.0, 4.0, 5.0, 6.0, 1.2);
        let (heavy, star) = (g.comic_tune.heavy_damage, g.comic_tune.star_damage);
        let light_stop = g.comic_hit(0.0, 0.0, 16.0, (1.0, 0.0), 1.0, false);
        assert_eq!(
            g.comics.last().unwrap().kind,
            ComicKind::Touch,
            "even 1 damage gets touch marks"
        );
        let heavy_stop = g.comic_hit(0.0, 0.0, 16.0, (1.0, 0.0), heavy, false);
        assert_eq!(g.comics.last().unwrap().kind, ComicKind::Touch);
        let star_stop = g.comic_hit(0.0, 0.0, 16.0, (1.0, 0.0), star, false);
        assert_eq!(g.comics.last().unwrap().kind, ComicKind::Star);
        assert!(light_stop < heavy_stop && heavy_stop < star_stop);
        // A kill keeps the effect its damage gives, bigger, and freezes at least `kill_stop`.
        let size = g.comics.last().unwrap().size;
        let kill_stop = g.comic_hit(0.0, 0.0, 16.0, (1.0, 0.0), star, true);
        assert_eq!(g.comics.last().unwrap().kind, ComicKind::Star);
        assert!(g.comics.last().unwrap().size > size);
        assert!(kill_stop >= star_stop);
        g.comic_hit(0.0, 0.0, 16.0, (1.0, 0.0), 1.0, true);
        assert_eq!(g.comics.last().unwrap().kind, ComicKind::Touch);
    }

    #[test]
    fn every_hit_shows_one_effect_never_both() {
        let mut g = game();
        for dmg in [1.0, 16.0, 20.0, 34.0, 80.0] {
            g.comics.clear();
            g.comic_hit(0.0, 0.0, 16.0, (1.0, 0.0), dmg, false);
            g.update(0.0);
            let count = |parts: &[f32]| {
                g.inst
                    .iter()
                    .filter(|i| parts.contains(&(i.part % PART_SLOTS)))
                    .count()
            };
            let marks = count(&[P_TOUCH, P_TOUCH_CUT]);
            let stars = count(&[P_BURST]);
            // Exactly one kind: a cluster of touch stars, or one paper star.
            assert!(
                (marks > 0) != (stars > 0) && stars <= 1,
                "{dmg} damage drew {marks} touch marks and {stars} stars"
            );
        }
    }

    #[test]
    fn touch_marks_hold_still_once_settled() {
        let mut g = game();
        let t = &mut g.comic_tune;
        (t.hold, t.touch_drawings, t.touch_settle) = (1.0, 6.0, 2.0);
        (t.touch_move, t.touch_spin, t.touch_resize, t.touch_reshape) = (1.0, 1.0, 1.0, 1.0);
        g.comic_hit(0.0, 0.0, 16.0, (1.0, 0.0), 1.0, false);
        let marks = |g: &mut Game| {
            g.update(0.0);
            g.inst
                .iter()
                .filter(|i| [P_TOUCH, P_TOUCH_CUT].contains(&(i.part % PART_SLOTS)))
                .map(|i| (i.x, i.y, i.hw, i.rot, i.seed))
                .collect::<Vec<_>>()
        };
        let mut seen = vec![marks(&mut g)];
        for _ in 0..4 {
            g.tick_comics();
            seen.push(marks(&mut g));
        }
        assert_ne!(seen[0], seen[1], "the marks change before they settle");
        assert_eq!(seen[2], seen[3], "settled marks hold still");
        assert_eq!(seen[2], seen[4]);
    }

    #[test]
    fn effects_change_drawing_every_hold_frames_and_then_go() {
        let mut g = game();
        let star = g.comic_tune.star_damage;
        g.comic_hit(0.0, 0.0, 16.0, (1.0, 0.0), star, false);
        g.comic_tune.star_hold = 2.0;
        let hold = g.comic_tune.star_hold as u32;
        let drawings = g.comic_tune.star_drawings as u32;
        // update(0) draws without stepping.
        let drawn = |g: &mut Game| {
            g.update(0.0);
            *g.inst
                .iter()
                .find(|i| i.part % PART_SLOTS == P_BURST)
                .expect("the star is drawn")
        };
        let mut seen = vec![drawn(&mut g)];
        for _ in 1..hold * drawings {
            g.tick_comics();
            seen.push(drawn(&mut g));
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
    fn comic_effects_never_change_the_run() {
        // The same run with the effects' sizes turned all the way down and up replays the same, as long as the
        // hit-stop stays the same.
        let run = |size: f32| {
            let mut g = Game::new(21);
            g.set_view(640.0, 360.0);
            g.running = true;
            g.enter_room(0);
            g.comic_tune.star_size = size;
            g.comic_tune.touch_size = size;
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
        assert_eq!(run(10.0), run(80.0));
    }
}
