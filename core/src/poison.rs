//! The ooze's poison: as an ooze (the blot kind) walks or lunges, it leaves a trail of purple puddles. A puddle
//! hurts the player a little each time they stand in it a while, with no knockback and no spin, so it nudges them
//! out of the ooze's path rather than knocking them about. Puddles dry up after `POISON_TIME`.
//!
//! A poisoned player shows it: their paper turns purple while they stand in poison and fades back after, and purple
//! paper bubbles rise from them, a few more with each bite.

use crate::defs::*;
use crate::game::Game;
use crate::geom::dist;
use crate::paper::Burst;
use crate::player::PLAYER_R;

/// How far an ooze moves between two puddles.
pub const POISON_STEP: f32 = 34.0;
/// How long a puddle lasts.
pub const POISON_TIME: f32 = 2.6;
/// A puddle's radius.
pub const POISON_R: f32 = 17.0;
/// Damage each time a puddle bites, and how long the player is safe from puddles after a bite.
pub const POISON_DMG: f32 = 2.0;
pub const POISON_REHIT: f32 = 0.5;
/// The most puddles on the ground at once; the oldest dries up first.
pub const MAX_PUDDLES: usize = 60;
/// Deep violet poison.
pub const POISON_COLOR: [f32; 3] = [0.45, 0.22, 0.6];
/// The colour a fully poisoned player's paper turns.
pub const POISONED_PAPER: [f32; 3] = [0.78, 0.6, 0.92];
/// How fast the purple comes on in a puddle, and how long it takes to fade after leaving it, in seconds.
pub const TINT_IN: f32 = 0.15;
pub const TINT_OUT: f32 = 1.0;
/// While poisoned, a bubble rises this often; each bite adds `BITE_BUBBLES` at once.
pub const BUBBLE_EVERY: f32 = 0.12;
pub const BITE_BUBBLES: usize = 4;
/// Light purple paper bubbles.
const BUBBLE: [f32; 4] = [0.8, 0.66, 0.94, 1.0];

/// A puddle of poison left behind by an ooze.
#[derive(Clone, Copy, Debug)]
pub struct Puddle {
    pub x: f32,
    pub y: f32,
    /// Time left.
    pub t: f32,
    pub seed: f32,
}

impl Game {
    /// Enemy `i` moved `moved` units under its own power: an ooze drops a puddle every `POISON_STEP` of it.
    pub(crate) fn ooze_trail(&mut self, i: usize, moved: f32) {
        let e = &mut self.enemies[i];
        if e.kind != K_BLOT {
            return;
        }
        e.trail += moved;
        let (x, y) = (e.x, e.y);
        while self.enemies[i].trail >= POISON_STEP {
            self.enemies[i].trail -= POISON_STEP;
            if self.puddles.len() >= MAX_PUDDLES {
                self.puddles.remove(0);
            }
            let seed = self.rng.f();
            self.puddles.push(Puddle {
                x,
                y,
                t: POISON_TIME,
                seed,
            });
        }
    }

    /// Puddles dry up, and bite the player standing in one.
    pub(crate) fn move_puddles(&mut self, dt: f32) {
        for p in self.puddles.iter_mut() {
            p.t -= dt;
        }
        self.puddles.retain(|p| p.t > 0.0);
        self.poison_cool = (self.poison_cool - dt).max(0.0);
        let (px, py) = (self.player.x, self.player.y);
        let in_poison = !self.over && self.puddle_at(px, py).is_some();
        self.poison_tint = if in_poison {
            (self.poison_tint + dt / TINT_IN).min(1.0)
        } else {
            (self.poison_tint - dt / TINT_OUT).max(0.0)
        };
        if self.poison_tint > 0.0 {
            self.bubble_t -= dt;
            if self.bubble_t <= 0.0 {
                self.bubble_t += BUBBLE_EVERY;
                self.poison_bubbles(1);
            }
        } else {
            self.bubble_t = 0.0;
        }
        if !in_poison || self.poison_cool > 0.0 || self.player.invulnerable() {
            return;
        }
        let dmg = POISON_DMG * (1.0 - self.stats.armor);
        self.player.hp -= dmg;
        self.poison_cool = POISON_REHIT;
        self.poison_bubbles(BITE_BUBBLES);
        self.event(EV_POISON, px, py, dmg);
        if self.player.hp <= 0.0 {
            self.player.hp = 0.0;
            self.over = true;
            self.event(EV_DEATH, px, py, 0.0);
        }
    }

    /// Paper bubbles rising from the player: they drift a little, float up and fade.
    fn poison_bubbles(&mut self, count: usize) {
        let (px, py) = (self.player.x, self.player.y);
        self.paper_burst(
            px,
            py,
            Burst {
                size: (2.5, 5.0),
                out: (10.0, 40.0),
                up: (30.0, 70.0),
                life: (0.6, 1.0),
                from: 10.0,
                z: 6.0,
                fall: -0.06,
                fade: 0.3,
                ..Burst::of(P_ELLIPSE, BUBBLE, count)
            },
        );
    }

    /// How the poison tints the player's paper, for `Look::tint`, which averages it with the white of their
    /// rig: None when not poisoned.
    pub(crate) fn poison_look(&self) -> Option<[f32; 3]> {
        if self.poison_tint <= 0.0 {
            return None;
        }
        let k = self.poison_tint;
        // (1 + t) / 2 = the white paper moved k of the way to POISONED_PAPER.
        Some(POISONED_PAPER.map(|c| 1.0 - 2.0 * k * (1.0 - c)))
    }

    /// The puddle under a point where the player would stand, if any.
    pub fn puddle_at(&self, x: f32, y: f32) -> Option<&Puddle> {
        self.puddles
            .iter()
            .find(|p| dist(p.x, p.y, x, y) < POISON_R + PLAYER_R * 0.5)
    }

    pub(crate) fn draw_puddles(&mut self) {
        let c = POISON_COLOR;
        for i in 0..self.puddles.len() {
            let p = self.puddles[i];
            // Spreads as it lands, then fades as it dries.
            let age = POISON_TIME - p.t;
            let grow = (age / 0.25).min(1.0);
            let a = (p.t / 0.8).min(1.0) * 0.75;
            let r = POISON_R * (0.6 + 0.4 * grow);
            self.put(
                p.x,
                p.y,
                r * 1.2,
                r * 0.8,
                0.0,
                P_SPLAT,
                0.0,
                p.seed,
                [c[0], c[1], c[2], a],
            );
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::game::Phase;

    fn game_with_ooze() -> (Game, usize) {
        let mut game = Game::new(3);
        game.set_view(640.0, 360.0);
        game.running = true;
        game.enter_room(0);
        game.enemies.clear();
        let (px, py) = (game.player.x, game.player.y);
        let i = game.add_enemy(K_BLOT, px + 300.0, py).unwrap();
        (game, i)
    }

    #[test]
    fn a_walking_ooze_leaves_puddles_and_others_do_not() {
        let (mut game, i) = game_with_ooze();
        // One drop per step; the trail keeps the leftover half step.
        game.ooze_trail(i, POISON_STEP * 3.5);
        assert_eq!(game.puddles.len(), 3);
        game.ooze_trail(i, POISON_STEP * 0.4);
        assert_eq!(game.puddles.len(), 3);
        game.ooze_trail(i, POISON_STEP * 0.1);
        assert_eq!(game.puddles.len(), 4);

        let (px, py) = (game.player.x, game.player.y);
        let w = game.add_enemy(K_WISP, px + 200.0, py).unwrap();
        game.ooze_trail(w, POISON_STEP * 5.0);
        assert_eq!(game.puddles.len(), 4);
    }

    #[test]
    fn an_ooze_moving_in_the_game_drops_poison() {
        let (mut game, i) = game_with_ooze();
        game.enemies[i].age = 0.0;
        for _ in 0..60 {
            game.update(1.0 / 60.0);
        }
        assert_eq!(game.enemies[i].phase, Phase::Approach);
        assert!(
            !game.puddles.is_empty(),
            "the ooze walked a second with no puddle"
        );
    }

    #[test]
    fn a_puddle_bites_without_knockback_then_waits() {
        let (mut game, _) = game_with_ooze();
        game.enemies.clear();
        let (px, py) = (game.player.x, game.player.y);
        game.puddles.push(Puddle {
            x: px,
            y: py,
            t: POISON_TIME,
            seed: 0.0,
        });
        let hp = game.player.hp;
        game.move_puddles(1.0 / 60.0);
        assert!((hp - game.player.hp - POISON_DMG).abs() < 1e-4);
        assert_eq!((game.player.kx, game.player.ky), (0.0, 0.0));
        assert_eq!(game.player.iframe, 0.0);
        // No second bite before the wait is over.
        game.move_puddles(POISON_REHIT * 0.5);
        assert!((hp - game.player.hp - POISON_DMG).abs() < 1e-4);
        game.move_puddles(POISON_REHIT);
        assert!((hp - game.player.hp - 2.0 * POISON_DMG).abs() < 1e-4);
    }

    #[test]
    fn standing_in_poison_turns_the_player_purple_with_bubbles_then_it_fades() {
        let (mut game, _) = game_with_ooze();
        game.enemies.clear();
        let (px, py) = (game.player.x, game.player.y);
        assert_eq!(game.poison_look(), None);
        game.puddles.push(Puddle {
            x: px,
            y: py,
            t: POISON_TIME,
            seed: 0.0,
        });
        let fx = game.fx.len();
        for _ in 0..30 {
            game.move_puddles(1.0 / 60.0);
        }
        assert_eq!(game.poison_tint, 1.0);
        let t = game.poison_look().unwrap();
        for c in 0..3 {
            assert!(((1.0 + t[c]) * 0.5 - POISONED_PAPER[c]).abs() < 1e-5);
        }
        assert!(game.fx.len() >= fx + BITE_BUBBLES + 2, "no bubbles rose");
        // Out of the puddle, the purple fades within TINT_OUT.
        game.puddles.clear();
        game.move_puddles(TINT_OUT * 0.5);
        assert!(game.poison_tint > 0.0 && game.poison_tint < 1.0);
        game.move_puddles(TINT_OUT);
        assert_eq!(game.poison_look(), None);
    }

    #[test]
    fn puddles_dry_up_and_clear_with_the_room() {
        let (mut game, i) = game_with_ooze();
        game.ooze_trail(i, POISON_STEP);
        game.move_puddles(POISON_TIME + 0.1);
        assert!(game.puddles.is_empty());
        game.ooze_trail(i, POISON_STEP);
        game.enter_room(0);
        assert!(game.puddles.is_empty());
    }

    #[test]
    fn puddles_are_capped() {
        let (mut game, i) = game_with_ooze();
        game.ooze_trail(i, POISON_STEP * (MAX_PUDDLES as f32 + 10.0));
        assert_eq!(game.puddles.len(), MAX_PUDDLES);
    }
}
