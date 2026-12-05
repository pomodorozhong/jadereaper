//! The player: input, movement, the roll, skills and taking hits.

use crate::defs::*;
use crate::game::{Fx, Game, Shot};
use crate::geom::{dir_to, Area, Shape};
use crate::skills::*;

/// One step's input: movement, aim and buttons.
#[derive(Clone, Copy, Default)]
pub struct Input {
    /// Movement, each axis in -1..1.
    pub mx: f32,
    pub my: f32,
    /// Aim, from the player towards the aim point in world units. Zero (no mouse or right stick) aims the way it
    /// moves, or the way it last moved.
    pub ax: f32,
    pub ay: f32,
    /// Held buttons, `B_*` bits.
    pub buttons: u32,
}

impl Input {
    pub fn moving(mx: f32, my: f32) -> Input {
        Input {
            mx,
            my,
            ..Input::default()
        }
    }
}

/// What the player's body is doing.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Act {
    Free,
    /// Rolling in a direction; `t` counts up from 0 through the move and then the recovery.
    Roll {
        t: f32,
        dx: f32,
        dy: f32,
    },
    /// Using the skill on a button. `t` counts up from the start of the startup; `step` is the combo step.
    /// `(dx, dy)` is the direction, which follows the aim through the startup and locks when the active window
    /// starts. `(ox, oy)` is where the skill started; a leap lands `dist` from there along the direction.
    Skill {
        slot: usize,
        skill: usize,
        t: f32,
        dx: f32,
        dy: f32,
        step: u8,
        fired: bool,
        dist: f32,
        ox: f32,
        oy: f32,
    },
    /// Knocked off balance by a hit.
    Hurt {
        t: f32,
    },
    /// Knocked down by a heavy boss hit; a roll gets up sooner.
    Down {
        t: f32,
    },
    /// Held by a boss's grab; pressing roll `GRAB_MASH` times breaks free.
    Grabbed {
        t: f32,
        mash: u8,
    },
}

/// A roll can get up from a knockdown after this long.
pub const DOWN_EARLY: f32 = 0.3;
/// Roll presses that break a grab, and the longest a grab holds.
pub const GRAB_MASH: u8 = 5;
pub const GRAB_MAX: f32 = 3.0;
/// Damage per second while grabbed.
pub const GRAB_DPS: f32 = 6.0;

/// With no aim input, movement at least this strong (0..1) sets the aim, and a leap aims this far ahead (as far
/// as a full right-stick tilt).
const MOVE_AIM: f32 = 0.3;
const MOVE_AIM_AT: f32 = 200.0;
/// The robe's green, for the paper torn from it when hit (the player rig's body colour).
const ROBE: [f32; 4] = [0.20, 0.42, 0.36, 1.0];
/// Invulnerable for this long after taking a hit.
pub const HURT_IFRAME: f32 = 0.5;
pub const WALK_SPEED: f32 = 190.0;
/// The player's hurt radius.
pub const PLAYER_R: f32 = 14.0;

pub struct Player {
    pub x: f32,
    pub y: f32,
    /// Knockback velocity.
    pub kx: f32,
    pub ky: f32,
    pub hp: f32,
    pub max_hp: f32,
    /// Unit aim direction.
    pub aim: (f32, f32),
    /// Aim point offset from the player, as last sent.
    pub aim_at: (f32, f32),
    /// True when this step's input carried a new aim.
    pub aim_new: bool,
    pub face: f32,
    pub walk: f32,
    pub moving: bool,
    pub iframe: f32,
    pub act: Act,
    /// Time left on each button's buffered press (skill 1, 2, 3, roll).
    pub buffer: [f32; N_BUTTONS],
    /// Enemy ids already hit by the current skill use, so each is hit once.
    pub hits: Vec<u32>,
    /// Time left slowed (the Dragon's freezing field).
    pub slow: f32,
    /// The last hit taken.
    pub hit: crate::anim::Hit,
    /// The spin the last hits put on the sheet; it cannot move or act while this is locked.
    pub twist: crate::twist::Twist,
}

/// How far a leap aimed at this offset goes: to the aim point, at least 40 units and at most its reach.
fn leap_dist((ax, ay): (f32, f32), reach: f32) -> f32 {
    (ax * ax + ay * ay).sqrt().clamp(40.0, reach)
}

impl Player {
    pub fn new() -> Player {
        Player {
            x: 0.0,
            y: 0.0,
            kx: 0.0,
            ky: 0.0,
            hp: 100.0,
            max_hp: 100.0,
            aim: (1.0, 0.0),
            aim_at: (100.0, 0.0),
            aim_new: false,
            face: 1.0,
            walk: 0.0,
            moving: false,
            iframe: 0.0,
            act: Act::Free,
            buffer: [0.0; N_BUTTONS],
            hits: Vec::with_capacity(64),
            slow: 0.0,
            hit: crate::anim::Hit::NONE,
            twist: crate::twist::Twist::default(),
        }
    }

    /// True while hits do no damage: after being hurt, and early in a roll.
    pub fn invulnerable(&self) -> bool {
        self.iframe > 0.0
            || matches!(self.act, Act::Roll { t, .. } if t < ROLL_INVULN)
            || matches!(self.act, Act::Down { .. } | Act::Grabbed { .. })
    }

    /// True while a hyper armor skill is in its active window.
    pub fn armored(&self) -> bool {
        match self.act {
            Act::Skill { skill, t, .. } => {
                let d = &SKILLS[skill];
                d.hyper && t >= d.startup && t < d.startup + d.active
            }
            _ => false,
        }
    }
}

impl Default for Player {
    fn default() -> Self {
        Self::new()
    }
}

impl Game {
    /// Read this step's input: buffer new presses, aim, then move, roll or use a skill.
    pub(crate) fn move_player(&mut self, dt: f32) {
        let inp = self.input;
        let pressed = inp.buttons & !self.prev_buttons;
        self.prev_buttons = inp.buttons;
        let tune = self.spin_tune;
        let p = &mut self.player;
        p.twist.step(dt, &tune);
        for (b, t) in p.buffer.iter_mut().enumerate() {
            *t = if pressed & (1 << b) != 0 {
                BUFFER
            } else {
                (*t - dt).max(0.0)
            };
        }
        let (ax, ay) = (inp.ax, inp.ay);
        let al = (ax * ax + ay * ay).sqrt();
        p.aim_new = al.is_finite() && al > 1.0;
        if p.aim_new {
            p.aim = (ax / al, ay / al);
            p.aim_at = (ax, ay);
        }

        let (mut mx, mut my) = (inp.mx, inp.my);
        if !mx.is_finite() || !my.is_finite() {
            mx = 0.0;
            my = 0.0;
        }
        let mut len = (mx * mx + my * my).sqrt();
        if len > 1.0 {
            mx /= len;
            my /= len;
            len = 1.0;
        }
        // No aim from the mouse or the right stick: skills aim the way it moves, or the way it last moved.
        if !self.player.aim_new && len > MOVE_AIM {
            let p = &mut self.player;
            p.aim = (mx / len, my / len);
            p.aim_at = (p.aim.0 * MOVE_AIM_AT, p.aim.1 * MOVE_AIM_AT);
            p.aim_new = true;
        }
        let speed = WALK_SPEED
            * self.stats.speed
            * if self.player.slow > 0.0 {
                crate::dragon::FIELD_SLOW
            } else {
                1.0
            };
        self.player.slow = (self.player.slow - dt).max(0.0);
        let regen = self.stats.regen;
        let roll_dist = ROLL_DIST * self.stats.roll;

        self.start_actions(len, mx, my);

        let mut walk = 0.0;
        match self.player.act {
            Act::Free => walk = 1.0,
            Act::Roll { t, dx, dy } => {
                let p = &mut self.player;
                if t < ROLL_TIME {
                    // Fast at first, easing out, covering ROLL_DIST in all.
                    let v = |t: f32| 2.0 * t / ROLL_TIME - (t / ROLL_TIME) * (t / ROLL_TIME);
                    let d = roll_dist * (v((t + dt).min(ROLL_TIME)) - v(t));
                    p.x += dx * d;
                    p.y += dy * d;
                }
                let t = t + dt;
                p.act = if t >= ROLL_TIME + ROLL_RECOVER - 1e-4 {
                    Act::Free
                } else {
                    Act::Roll { t, dx, dy }
                };
            }
            Act::Skill { .. } => walk = self.run_skill(dt),
            // Hit or knocked down: held while the hit's spin is strong (whole turns, or a wide swing). A gentler
            // swing lets it move and act at once, still spinning.
            Act::Hurt { t } => {
                let t = t + dt;
                self.player.act = if self.player.twist.holds_player(&tune) {
                    Act::Hurt { t }
                } else {
                    Act::Free
                };
            }
            Act::Down { t } => {
                let t = t + dt;
                self.player.act = if self.player.twist.holds_player(&tune) {
                    Act::Down { t }
                } else {
                    Act::Free
                };
            }
            Act::Grabbed { t, mash } => {
                let t = t + dt;
                let mash = mash + (pressed & B_ROLL != 0) as u8;
                self.player.hp -= GRAB_DPS * (1.0 - self.stats.armor) * dt;
                if self.player.hp <= 0.0 {
                    self.player.hp = 0.0;
                    self.over = true;
                    self.event(EV_DEATH, self.player.x, self.player.y, 0.0);
                }
                if mash >= GRAB_MASH || t >= GRAB_MAX {
                    self.release_grab();
                } else {
                    self.player.act = Act::Grabbed { t, mash };
                }
            }
        }

        let p = &mut self.player;
        p.moving = walk > 0.0 && len > 0.15;
        if p.moving {
            p.x += mx * speed * walk * dt;
            p.y += my * speed * walk * dt;
            p.walk += dt;
        }
        p.x += p.kx * dt;
        p.y += p.ky * dt;
        let decay = (-10.0 * dt).exp();
        p.kx *= decay;
        p.ky *= decay;
        let fx = match p.act {
            Act::Roll { dx, .. } | Act::Skill { dx, .. } => dx,
            _ => p.aim.0,
        };
        if fx.abs() > 0.1 {
            p.face = fx.signum();
        }
        p.iframe = (p.iframe - dt).max(0.0);
        p.hp = (p.hp + regen * dt).min(p.max_hp);
    }

    /// Start a buffered roll or skill when the body allows it.
    fn start_actions(&mut self, len: f32, mx: f32, my: f32) {
        let p = &self.player;
        let roll_dir = if len > 0.15 {
            (mx / len, my / len)
        } else {
            p.aim
        };
        match p.act {
            Act::Free => {
                if p.buffer[3] > 0.0 {
                    self.start_roll(roll_dir);
                } else if let Some(slot) = (0..3).find(|&s| p.buffer[s] > 0.0) {
                    self.start_skill(slot, 0);
                }
            }
            Act::Down { t } if p.buffer[3] > 0.0 && t >= DOWN_EARLY => {
                // Roll out of a knockdown, getting up sooner.
                self.player.twist.settle();
                self.start_roll(roll_dir);
            }
            Act::Skill { slot, t, step, .. } => {
                let d = &self.def(slot);
                if p.buffer[3] > 0.0 && t >= d.cancel_at() {
                    // The roll cuts the recovery short, only past the cancel point.
                    self.start_roll(roll_dir);
                } else if t >= d.startup + d.active && p.buffer[slot] > 0.0 && step + 1 < d.combo {
                    self.start_skill(slot, step + 1);
                }
            }
            _ => {}
        }
    }

    fn start_roll(&mut self, (dx, dy): (f32, f32)) {
        let p = &mut self.player;
        p.buffer[3] = 0.0;
        p.act = Act::Roll { t: 0.0, dx, dy };
    }

    fn start_skill(&mut self, slot: usize, step: u8) {
        let skill = self.loadout[slot];
        let d = self.def(slot);
        let p = &mut self.player;
        p.buffer[slot] = 0.0;
        p.hits.clear();
        // A leap goes to the aim point, as far as its reach; other moving skills always go their full distance.
        let dist = if d.kind == SkillKind::Leap {
            leap_dist(p.aim_at, d.dash)
        } else {
            d.dash
        };
        p.act = Act::Skill {
            slot,
            skill,
            t: 0.0,
            dx: p.aim.0,
            dy: p.aim.1,
            step,
            fired: false,
            dist,
            ox: p.x,
            oy: p.y,
        };
    }

    /// Through a skill's startup its direction follows the aim, and a leap's landing point follows the aim point,
    /// so a skill can be turned while it charges. Both lock when the active window starts.
    fn reaim_skill(&mut self) {
        let p = &mut self.player;
        let Act::Skill {
            slot,
            t,
            ref mut dx,
            ref mut dy,
            ref mut dist,
            ox,
            oy,
            ..
        } = p.act
        else {
            return;
        };
        let d = SKILLS[self.loadout[slot]];
        if t >= d.startup {
            return;
        }
        if d.kind != SkillKind::Leap {
            (*dx, *dy) = p.aim;
            return;
        }
        if !p.aim_new {
            return;
        }
        // The aim point, measured from where the leap started.
        let (ax, ay) = (p.x + p.aim_at.0 - ox, p.y + p.aim_at.1 - oy);
        let len = (ax * ax + ay * ay).sqrt();
        if len > 1.0 {
            (*dx, *dy) = (ax / len, ay / len);
        }
        *dist = leap_dist((ax, ay), d.dash);
    }

    /// The hit area of a skill button's use from where the player stands.
    pub fn skill_area(&self, slot: usize, step: u8, dir: (f32, f32)) -> Area {
        let d = &self.def(slot);
        let finish = d.combo > 1 && step + 1 == d.combo;
        let reach = d.reach * if finish { COMBO_FINISH_REACH } else { 1.0 };
        let shape = match d.area {
            AreaKind::Circle => Shape::Circle { r: reach },
            AreaKind::Arc => Shape::Arc {
                r: reach,
                half: d.width,
            },
            AreaKind::Line => Shape::Line {
                len: reach,
                half_w: d.width,
            },
            AreaKind::Ring => Shape::Ring {
                inner: (reach - d.width).max(0.0),
                outer: reach,
            },
        };
        Area::new(self.player.x, self.player.y, dir, shape)
    }

    pub(crate) fn skill_damage(&self, slot: usize, step: u8) -> f32 {
        let d = &self.def(slot);
        let finish = d.combo > 1 && step + 1 == d.combo;
        d.damage * if finish { COMBO_FINISH_DAMAGE } else { 1.0 }
    }

    /// One step of a skill. Returns how fast the player may walk meanwhile, as a share of walking speed.
    fn run_skill(&mut self, dt: f32) -> f32 {
        self.reaim_skill();
        let Act::Skill {
            slot,
            skill,
            t,
            dx,
            dy,
            step,
            mut fired,
            dist,
            ox,
            oy,
        } = self.player.act
        else {
            return 1.0;
        };
        let d = self.def(slot);
        let (a0, a1) = (d.startup, d.startup + d.active);
        if d.kind == SkillKind::Leap && t < a0 {
            // In the air through the startup, closing on the landing point so it is reached as the startup ends,
            // wherever the aim has moved it.
            let left = (a0 - t) / a0.max(1e-4);
            let share = (((t + dt).min(a0) - t) / a0.max(1e-4) / left.max(1e-4)).min(1.0);
            let (lx, ly) = (ox + dx * dist, oy + dy * dist);
            self.player.x += (lx - self.player.x) * share;
            self.player.y += (ly - self.player.y) * share;
        }
        if t + dt > a0 && t < a1 {
            if dist > 0.0 && d.kind != SkillKind::Leap {
                let share = ((t + dt).min(a1) - t.max(a0)) / d.active.max(1e-4);
                self.player.x += dx * dist * share;
                self.player.y += dy * dist * share;
            }
            if !fired {
                fired = true;
                self.skill_fires(slot, step, (dx, dy), dist);
            }
            if matches!(d.kind, SkillKind::Melee | SkillKind::Nova | SkillKind::Leap) {
                let area = self.skill_area(slot, step, (dx, dy));
                let dmg = self.skill_damage(slot, step);
                self.hit_area(area, dmg, d.stagger, d.knockback, self.mods[slot].element);
            }
        }
        let t = t + dt;
        self.player.act = if t >= d.total() - 1e-4 {
            Act::Free
        } else {
            Act::Skill {
                slot,
                skill,
                t,
                dx,
                dy,
                step,
                fired,
                dist,
                ox,
                oy,
            }
        };
        if t < a1 {
            d.walk
        } else {
            0.5
        }
    }

    /// The moment a skill comes out: its sound, its effect, and any projectile.
    fn skill_fires(&mut self, slot: usize, step: u8, dir: (f32, f32), dist: f32) {
        let d = self.def(slot);
        let (px, py) = (self.player.x, self.player.y);
        let area = self.skill_area(slot, step, dir);
        let element = self.mods[slot].element;
        let c = crate::elements::element_color(element);
        match d.kind {
            SkillKind::Melee if d.area != AreaKind::Arc => {
                // Lunges and charges leave a streak of ink along their path.
                let len = dist + area.reach();
                let rot = dir.1.atan2(dir.0);
                self.add_fx(Fx {
                    rot,
                    seed: 0.2,
                    top: false,
                    ..Fx::at(
                        px + dir.0 * len * 0.5,
                        py + dir.1 * len * 0.5,
                        P_SLASH,
                        0.3,
                        len * 0.5,
                        14.0,
                        [c[0], c[1], c[2], 0.9],
                    )
                });
                self.comic_speed(px, py, len, rot);
                self.event(EV_SLASH, px, py, f32::from(d.weight));
            }
            SkillKind::Melee => {
                // A crescent cut from paper, tipped back towards the ground, sweeping round as it grows.
                let seed = self.fx_rng.f();
                self.add_fx(Fx {
                    paper: true,
                    fall: 0.0,
                    z: 24.0,
                    lean: 0.9,
                    rot: dir.1.atan2(dir.0),
                    vr: 5.0 * self.player.face,
                    grow: 60.0,
                    fade: 0.1,
                    seed,
                    ..Fx::at(
                        px,
                        py,
                        P_CUT,
                        0.22,
                        area.reach(),
                        area.reach(),
                        [c[0], c[1], c[2], 1.0],
                    )
                });
                let sweep = self.player.face;
                self.comic_smear(
                    px,
                    py,
                    area.reach(),
                    dir.1.atan2(dir.0),
                    sweep,
                    [c[0], c[1], c[2]],
                );
                self.event(EV_SLASH, px, py, f32::from(d.weight));
            }
            SkillKind::Leap => {
                // White paper shreds burst up from the landing, and the ground is torn and cracked.
                let (n, size, z) = crate::paper::LEAP_SHREDS;
                self.shred_burst(px, py, z, crate::paper::PUPPET, n, size);
                self.ground_marks(px, py, area.reach(), 1.0);
                self.shake = self.shake.max(0.6);
                self.event(EV_PULSE, px, py, f32::from(d.weight));
            }
            SkillKind::Orbit => {
                self.orbit = Some(crate::game::Orbit {
                    slot,
                    t: d.lasts,
                    spin: 0.0,
                    hits: Vec::with_capacity(16),
                });
                self.event(EV_SHOOT, px, py, f32::from(d.weight));
            }
            SkillKind::Nova => {
                // A ring of paper talismans blown outward.
                let reach = area.reach();
                self.paper_burst(
                    px,
                    py,
                    crate::paper::Burst {
                        size: (5.0, 7.0),
                        out: (reach * 2.4, reach * 2.9),
                        up: (60.0, 120.0),
                        life: (0.4, 0.5),
                        from: 16.0,
                        z: 10.0,
                        fall: 0.4,
                        ..crate::paper::Burst::of(P_TALISMAN, [c[0], c[1], c[2], 1.0], 14)
                    },
                );
                self.event(EV_PULSE, px, py, f32::from(d.weight));
            }
            SkillKind::Shot => {
                if self.shots.len() < crate::game::MAX_SHOTS {
                    let speed = 560.0;
                    let dmg = self.skill_damage(slot, step);
                    self.shots.push(Shot {
                        x: px,
                        y: py,
                        vx: dir.0 * speed,
                        vy: dir.1 * speed,
                        life: d.reach / speed,
                        dmg,
                        stagger: d.stagger,
                        knockback: d.knockback,
                        r: d.width,
                        pierce: 1,
                        last: 0,
                        element,
                    });
                }
                self.event(EV_SHOOT, px, py, f32::from(d.weight));
            }
        }
    }

    /// Hit every enemy in the area that this skill use has not hit yet.
    pub(crate) fn hit_area(
        &mut self,
        area: Area,
        dmg: f32,
        stagger: f32,
        knockback: f32,
        element: u8,
    ) {
        for i in 0..self.enemies.len() {
            let e = &self.enemies[i];
            if e.hp <= 0.0 || self.player.hits.contains(&e.id) {
                continue;
            }
            if area.hits(e.x, e.y, KINDS[e.kind as usize].r) {
                let id = e.id;
                let (kx, ky) = dir_to(area.x, area.y, e.x, e.y);
                self.player.hits.push(id);
                self.hurt_enemy(i, dmg, stagger, kx * knockback, ky * knockback);
                self.apply_element(i, element, dmg, stagger);
            }
        }
    }

    /// Where each orbiting bead is.
    pub fn bead_pos(&self, k: usize) -> Option<(f32, f32)> {
        let o = self.orbit.as_ref()?;
        let a = o.spin + k as f32 * core::f32::consts::TAU / ORBIT_BEADS as f32;
        let r = self.def(o.slot).reach;
        Some((
            self.player.x + a.cos() * r,
            self.player.y + a.sin() * r * 0.8,
        ))
    }

    /// Spin the orbiting beads and hit what they touch, each target again only after `ORBIT_REHIT`.
    pub(crate) fn move_orbit(&mut self, dt: f32) {
        let Some(o) = self.orbit.as_mut() else { return };
        o.t -= dt;
        o.spin += dt * 7.0;
        for h in o.hits.iter_mut() {
            h.1 -= dt;
        }
        o.hits.retain(|h| h.1 > 0.0);
        if o.t <= 0.0 {
            self.orbit = None;
            return;
        }
        let slot = o.slot;
        let d = self.def(slot);
        let dmg = self.skill_damage(slot, 0);
        let element = self.mods[slot].element;
        for k in 0..ORBIT_BEADS {
            let (bx, by) = self.bead_pos(k).unwrap();
            for i in 0..self.enemies.len() {
                let e = &self.enemies[i];
                let id = e.id;
                if e.hp <= 0.0 || self.orbit.as_ref().unwrap().hits.iter().any(|h| h.0 == id) {
                    continue;
                }
                let r = KINDS[e.kind as usize].r + d.width;
                if (e.x - bx).powi(2) + (e.y - by).powi(2) < r * r {
                    let (kx, ky) = dir_to(self.player.x, self.player.y, e.x, e.y);
                    self.orbit.as_mut().unwrap().hits.push((id, ORBIT_REHIT));
                    self.hurt_enemy(i, dmg, d.stagger, kx * d.knockback, ky * d.knockback);
                    self.apply_element(i, element, dmg, d.stagger);
                }
            }
        }
    }

    /// Hurt the player. A boss hit always interrupts; a normal hit does not interrupt a hyper armor skill in its
    /// active window, but its damage still lands. `warned` is how long ago the attack's warning appeared.
    /// Returns true if the hit landed.
    pub fn hurt_player(&mut self, dmg: f32, boss: bool, from: (f32, f32), warned: f32) -> bool {
        if self.player.invulnerable() || self.over {
            return false;
        }
        self.min_warned = self.min_warned.min(warned);
        let (px, py) = (self.player.x, self.player.y);
        let (kx, ky) = dir_to(from.0, from.1, px, py);
        let armored = self.player.armored() && !boss;
        let tune = self.spin_tune;
        let dmg = dmg * (1.0 - self.stats.armor);
        let now = self.time;
        let p = &mut self.player;
        p.hp -= dmg;
        p.iframe = HURT_IFRAME;
        p.hit = crate::anim::Hit {
            dx: kx,
            dy: ky,
            dmg,
            at: now,
        };
        if !armored {
            // The hit spins the sheet round, away from the push; a heavy one sends it spinning.
            let sign = if kx.abs() > 0.1 { kx } else { p.face };
            p.twist.hit(crate::twist::share(dmg, p.max_hp), sign, &tune);
            p.act = Act::Hurt { t: 0.0 };
            p.kx = kx * 260.0;
            p.ky = ky * 260.0;
        }
        self.shake = 1.0;
        self.event(EV_HURT, px, py, dmg);
        // Thin slivers of the robe's green paper, flung the way the hit pushed.
        self.paper_burst(
            px,
            py,
            crate::paper::Burst {
                size: (5.0, 8.0),
                out: (30.0, 90.0),
                up: (120.0, 240.0),
                life: (0.6, 0.9),
                z: 30.0,
                push: (kx * 240.0, ky * 240.0),
                ..crate::paper::Burst::of(P_STRIP, ROBE, 6)
            },
        );
        if self.player.hp <= 0.0 {
            self.player.hp = 0.0;
            self.over = true;
            self.event(EV_DEATH, px, py, 0.0);
        }
        true
    }
}
