//! The sound gallery's stage (`?sounds`): a small scene set up on demand, such as the player and one blot, so a
//! moment of the game can be replayed on a loop with its sound. The host scripts the player's input and runs the
//! real simulation with `update`, so the scene's visuals and events are the game's own. Nothing here runs in a
//! normal game.

use crate::defs::*;
use crate::game::Game;
use crate::poison::{Puddle, POISON_TIME};

impl Game {
    /// Start an empty scene: a run in the first room with no waves, the player standing in its middle.
    pub fn stage_begin(&mut self) {
        self.running = true;
        self.auto_spawn = false;
        self.enter_room(0);
        let b = Game::room_bounds(0);
        self.player.x = 0.0;
        self.player.y = (b[1] + b[3]) * 0.5;
        self.snap_camera();
    }

    /// Put an enemy `(dx, dy)` from the player. `hp` above 0 replaces its health. A `calm` enemy never picks a
    /// move; otherwise it attacks as soon as it can. Returns its index, or -1 when there is no room.
    pub fn stage_enemy(&mut self, kind: u8, dx: f32, dy: f32, hp: f32, calm: bool) -> i32 {
        if kind as usize >= N_KINDS {
            return -1;
        }
        let (x, y) = (self.player.x + dx, self.player.y + dy);
        let Some(i) = self.add_enemy(kind, x, y) else {
            return -1;
        };
        let e = &mut self.enemies[i];
        if hp > 0.0 {
            e.hp = hp;
        }
        e.think = if calm { f32::INFINITY } else { 0.0 };
        e.face = if dx > 0.0 { -1.0 } else { 1.0 };
        i as i32
    }

    /// Set the player's health, such as low for a scene that ends in death.
    pub fn stage_player_hp(&mut self, hp: f32) {
        self.player.hp = hp.clamp(0.1, self.player.max_hp);
    }

    /// Put a fresh poison puddle `(dx, dy)` from the player.
    pub fn stage_puddle(&mut self, dx: f32, dy: f32) {
        self.puddles.push(Puddle {
            x: self.player.x + dx,
            y: self.player.y + dy,
            t: POISON_TIME,
            seed: 0.5,
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::game::{Input, STEP};

    fn events_after(g: &mut Game, steps: u32, input: Input) -> Vec<f32> {
        let mut seen = vec![];
        for _ in 0..steps {
            g.input = input;
            g.update(STEP);
            seen.extend(g.events.iter().map(|e| e[0]));
        }
        seen
    }

    #[test]
    fn a_scythe_swing_at_a_calm_blot_slashes_and_hits_and_nothing_else_comes_in() {
        let mut g = Game::new(1);
        g.stage_begin();
        g.loadout[0] = SK_SCYTHE;
        g.stage_enemy(K_BLOT, 60.0, 0.0, 0.0, true);
        let seen = events_after(
            &mut g,
            40,
            Input {
                ax: 60.0,
                buttons: B_SKILL1,
                ..Input::default()
            },
        );
        assert!(seen.contains(&EV_SLASH));
        assert!(seen.contains(&EV_HIT));
        assert!(!seen.contains(&EV_KILL), "30 HP survives one swing");
        events_after(&mut g, 600, Input::default());
        assert_eq!(g.enemies.len(), 1, "no waves come in, and the blot stays");
    }

    #[test]
    fn a_blot_with_little_health_dies_to_one_swing() {
        let mut g = Game::new(1);
        g.stage_begin();
        g.loadout[0] = SK_SCYTHE;
        g.stage_enemy(K_BLOT, 60.0, 0.0, 1.0, true);
        let seen = events_after(
            &mut g,
            40,
            Input {
                ax: 60.0,
                buttons: B_SKILL1,
                ..Input::default()
            },
        );
        assert!(seen.contains(&EV_KILL));
    }

    #[test]
    fn an_eager_blot_strikes_and_hurts_a_player_who_stands_still() {
        let mut g = Game::new(1);
        g.stage_begin();
        g.stage_enemy(K_BLOT, 70.0, 0.0, 0.0, false);
        let seen = events_after(&mut g, 180, Input::default());
        assert!(seen.contains(&EV_STRIKE));
        assert!(seen.contains(&EV_HURT));
    }

    #[test]
    fn a_puddle_under_the_player_poisons_them_and_low_health_ends_in_death() {
        let mut g = Game::new(1);
        g.stage_begin();
        g.stage_player_hp(1.0);
        g.stage_puddle(0.0, 0.0);
        let seen = events_after(&mut g, 60, Input::default());
        assert!(seen.contains(&EV_POISON));
        assert!(seen.contains(&EV_DEATH));
    }
}
