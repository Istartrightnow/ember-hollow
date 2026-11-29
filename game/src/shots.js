// Staged scenes for the entry's screenshots: ?shot=start|play|build|end freezes the game in a
// Each scene poses the player and edits blocks so the frame reads as a finished room.
// pose worth photographing and sets window.__shotReady once it has rendered. These are the
// game's own frames, held still; the tool that grabs them only presses the shutter.
import { B, WORLD } from './config.js';
import { hash3 } from './random.js';

const chunkKey = (x, z) => `${Math.floor(x / WORLD.chunk)},${Math.floor(z / WORLD.chunk)}`;

/** Apply a set of [x, y, z, blockId] edits in one go, then remesh every chunk they touched. */
function edit(game, blocks) {
  const touched = new Set();
  for (const [x, y, z, id] of blocks) {
    if (!game.world.inside(x, y, z)) continue;
    if (id === B.veil) continue;
    if (game.world.get(x, y, z) === id) continue;
    game.world.set(x, y, z, id);
    if (id === B.glow || id === B.ember || id === B.hearthLit) game.light.add(x, y, z, id);
    else game.light.remove(x, y, z);
    touched.add(chunkKey(x, z));
  }
  for (const key of touched) {
    const [cx, cz] = key.split(',').map(Number);
    game.view.remesh(cx, cz);
  }
}

/** A point `distance` ahead of the player, `side` to their right, `lift` above their feet. */
function spot(player, distance, side, lift = 0) {
  const fx = -Math.sin(player.yaw);
  const fz = -Math.cos(player.yaw);
  const rx = Math.cos(player.yaw);
  const rz = -Math.sin(player.yaw);
  return {
    x: Math.round(player.pos.x + fx * distance + rx * side),
    y: Math.round(player.pos.y) + lift,
    z: Math.round(player.pos.z + fz * distance + rz * side),
  };
}

/** Is this block touching open air? Used to keep placed seams visible rather than buried. */
const exposed = (game, x, y, z) =>
  game.world.get(x + 1, y, z) === B.air || game.world.get(x - 1, y, z) === B.air ||
  game.world.get(x, y + 1, z) === B.air || game.world.get(x, y - 1, z) === B.air ||
  game.world.get(x, y, z + 1) === B.air || game.world.get(x, y, z - 1) === B.air;

/**
 * Cut a chamber out of the hollow: a flat ash-and-moss floor a few paces out, open air above
 * it, a solid stone roof, a back wall, and the hill left standing at the sides. Closing the
 * cave is what makes a staged scene read as a room the lantern is alone in.
 */
function carveChamber(game, player, { start = 2, reach = 18, half = 9, head = 7 } = {}) {
  const floorY = Math.round(player.pos.y) - 1;
  const edits = [];
  for (let f = start; f <= reach; f++) {
    const taper = f > reach - 3 ? Math.max(0, half - (f - (reach - 3)) * 3) : half;
    for (let s = -half; s <= half; s++) {
      const c = spot(player, f, s);
      if (game.world.get(c.x, floorY - 5, c.z) === B.veil) continue;
      const grain = hash3(c.x, 0, c.z, 0x51a1);
      edits.push([c.x, floorY, c.z, grain > 0.7 ? B.moss : B.ash]);
      const roofGrain = hash3(c.x, 9, c.z, 0x77c3);
      edits.push([c.x, floorY + head + 1, c.z, roofGrain > 0.82 ? B.moss : B.stone]);
      const open = f < reach && Math.abs(s) <= taper;
      for (let h = 1; h <= head; h++) edits.push([c.x, floorY + h, c.z, open ? B.air : B.stone]);
    }
  }
  edit(game, edits);
  return floorY;
}

/** A run of ember seams inlayed in the open cells of a surface, so the fuel glows out of the wall. */
function emberVein(game, player, distance, sideFrom, sideTo, liftFrom, liftTo, chance = 0.4) {
  const set = [];
  for (let s = sideFrom; s <= sideTo; s++) {
    for (let h = liftFrom; h <= liftTo; h++) {
      const c = spot(player, distance, s, h);
      if (hash3(c.x, c.y, c.z, 0x3ea1) > chance) continue;
      if (!exposed(game, c.x, c.y, c.z)) continue;
      set.push([c.x, c.y, c.z, B.ember]);
    }
  }
  edit(game, set);
}

/** A scatter of cold crystal, the blue accent that makes the rock read as more than grey. */
function crystalVein(game, player, distance, sideFrom, sideTo, liftFrom, liftTo, chance = 0.2) {
  const set = [];
  for (let s = sideFrom; s <= sideTo; s++) {
    for (let h = liftFrom; h <= liftTo; h++) {
      const c = spot(player, distance, s, h);
      if (hash3(c.x, c.y, c.z, 0x0c17) > chance) continue;
      if (!exposed(game, c.x, c.y, c.z)) continue;
      set.push([c.x, c.y, c.z, B.crystal]);
    }
  }
  edit(game, set);
}

/** Plant a dead tree at a point, with a crooked crown. */
function tree(game, x, floorY, z, height = 5) {
  const set = [];
  for (let i = 0; i < height; i++) set.push([x, floorY + 1 + i, z, B.wood]);
  const top = floorY + height;
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    if (hash3(x + dx, top, z + dz, 0x7ee1) > 0.4) set.push([x + dx, top, z + dz, B.wood]);
  }
  set.push([x + 1, top - 2, z, B.wood]);
  edit(game, set);
}

/** A glowbloom on a stone post, the portable light you leave behind. */
function lampPost(game, player, distance, side, floorY, height = 1) {
  const set = [];
  const c = spot(player, distance, side);
  for (let i = 1; i < height; i++) set.push([c.x, floorY + i, c.z, B.stone]);
  set.push([c.x, floorY + height, c.z, B.glow]);
  edit(game, set);
}

/** Put a few mites at the edge of the light, eyes toward the walker. */
function mites(game, player, points, floorY) {
  game.mites.reset();
  for (const [d, s, h] of points) {
    const c = spot(player, d, s);
    game.mites.spawnAt(c.x + 0.5, floorY + 1 + h, c.z + 0.5);
  }
}

function placed(game, player) {
  game.light.setLantern(player.eye, game.lightLevel);
  game.stats.lit = game.light.litArea(16, 0.3);
  game.stats.peakLit = Math.max(game.stats.peakLit, game.stats.lit);
  game.hud.setHotbar(game.inventory, game.selected);
  game.hud.setStats(game.lightLevel, game.stats.score, game.stats.lit);
  game.hud.setGuide(game.guideStep);
  game.hud.setHearthstones(game.stats.hearths ?? 0, game.hearths.length);
  game.view.syncHearthFx(game.hearths);
  game.updateCompass();
}

export function applyShot(game, name) {
  const player = game.player;

  if (name === 'start') {
    const floorY = carveChamber(game, player, { reach: 20, half: 10, head: 8 });
    game.state = 'title';
    game.lightLevel = 96;
    game.hud.showTitle(true);
    game.hud.showGameOver(false);
    game.hud.setVisible(false);
    game.hud.setStats(96, 0, 0);

    // the back wall is one burning ember vein, the reason anyone comes down here
    emberVein(game, player, 19, -8, 8, 1, 6, 0.62);
    emberVein(game, player, 14, -10, -10, 1, 4, 0.5);
    crystalVein(game, player, 19, -9, -3, 3, 7, 0.34);
    crystalVein(game, player, 19, 3, 9, 3, 7, 0.34);

    // lanterns frame the title card, a dead tree leans past it
    lampPost(game, player, 5, -6, floorY, 2);
    lampPost(game, player, 5, 6, floorY, 2);
    lampPost(game, player, 10, -8, floorY, 3);
    lampPost(game, player, 12, 7, floorY, 1);
    const set = [];
    for (const [d, s, h] of [[9, 5, 2], [15, -4, 1], [16, 4, 1], [13, 0, 1]]) {
      const c = spot(player, d, s);
      set.push([c.x, floorY + h, c.z, B.glow]);
    }
    edit(game, set);
    const trunk = spot(player, 14, 7);
    tree(game, trunk.x, floorY, trunk.z, 7);
    mites(game, player, [[15, 3, 1.4], [17, -6, 1.2], [13, -3, 2.2]], floorY);

    game.light.setLantern(player.eye, game.lightLevel);
    game.stats.lit = game.light.litArea(16, 0.3);
    game.hud.setStats(game.lightLevel, 0, game.stats.lit);
    return;
  }

  if (name === 'play') {
    const floorY = carveChamber(game, player, { reach: 17, half: 9, head: 7 });
    game.state = 'posed';
    game.hud.showTitle(false);
    game.hud.showGameOver(false);
    game.hud.setVisible(true);
    game.lightLevel = 71;
    game.selected = 3;
    game.inventory[B.glow] = 5;
    game.inventory[B.stone] = 27;
    game.inventory[B.ember] = 3;

    // a glowing trench across the floor with a stone bridge over it, seams in the flanks
    const set = [];
    for (let s = -9; s <= 9; s++) {
      for (let f = 9; f <= 11; f++) {
        const c = spot(player, f, s);
        if (Math.abs(s) <= 1) continue;
        for (let h = 0; h <= 3; h++) set.push([c.x, floorY + h, c.z, B.air]);
        set.push([c.x, floorY - 2, c.z, B.ember]);
      }
    }
    for (let s = -9; s <= 9; s++) {
      if (Math.abs(s) <= 1) continue;
      const c = spot(player, 8, s);
      set.push([c.x, floorY + 1, c.z, hash3(c.x, 4, c.z, 0x12) > 0.65 ? B.moss : B.stone]);
    }
    // a raised stone terrace on the left with glowbloom along its lip
    for (let f = 4; f <= 7; f++) {
      for (let s = -9; s <= -5; s++) {
        const c = spot(player, f, s);
        set.push([c.x, floorY + 1, c.z, B.stone]);
      }
    }
    edit(game, set);

    emberVein(game, player, 16, -8, 8, 2, 6, 0.4);
    crystalVein(game, player, 16, -8, -2, 3, 6, 0.3);
    crystalVein(game, player, 16, 3, 8, 3, 6, 0.3);
    crystalVein(game, player, 7, 7, 9, 1, 4, 0.3);

    lampPost(game, player, 4, -7, floorY, 3);
    lampPost(game, player, 4, 7, floorY, 2);
    lampPost(game, player, 13, -6, floorY, 1);
    lampPost(game, player, 13, 6, floorY, 1);
    const treeSpot = spot(player, 14, -7);
    tree(game, treeSpot.x, floorY, treeSpot.z, 5);
    mites(game, player, [[12, -1, 1.2], [14, 4, 1.4], [11, 7, 1.0], [15, -5, 1.6]], floorY);

    // a glowing Hearthstone stands in the chamber, its beam lighting the play shot
    const hearthSpot = spot(player, 8, -3);
    edit(game, [[hearthSpot.x, floorY + 1, hearthSpot.z, B.hearth]]);

    game.stats.score = 3180;
    game.stats.seams = 16;
    game.stats.time = 214;
    game.guideStep = 2;
    placed(game, player);
    game.view.syncHearthFx([...(game.hearths ?? []), { x: hearthSpot.x, y: floorY + 1, z: hearthSpot.z, lit: false }]);
    return;
  }

  if (name === 'build') {
    const floorY = carveChamber(game, player, { reach: 17, half: 9, head: 7 });
    game.state = 'posed';
    game.hud.showTitle(false);
    game.hud.showGameOver(false);
    game.hud.setVisible(true);
    game.lightLevel = 58;
    game.selected = 0;
    game.inventory[B.glow] = 2;
    game.inventory[B.stone] = 19;
    game.inventory[B.ember] = 4;

    // the wall you raised across the hall: a stone face with a moss crown, a doorway to see
    // through, ember seams set into it, and glowbloom standing on the top corners
    const set = [];
    for (let s = -6; s <= 6; s++) {
      for (let h = 1; h <= 4; h++) {
        const c = spot(player, 6, s);
        if (Math.abs(s) <= 1 && h <= 2) continue;
        const kind = h === 4 && hash3(c.x, 1, c.z, 0x2b7) > 0.45 ? B.moss : B.stone;
        set.push([c.x, floorY + h, c.z, kind]);
      }
    }
    // the step up to the doorway
    for (let s = -1; s <= 1; s++) {
      const c = spot(player, 4, s);
      set.push([c.x, floorY + 1, c.z, B.stone]);
    }
    for (const [s, h] of [[-5, 2], [4, 3], [5, 2], [-3, 3], [2, 4], [-6, 3]]) {
      const c = spot(player, 6, s);
      set.push([c.x, floorY + h, c.z, B.ember]);
    }
    // a seam close to the walker warms the foreground
    const near = spot(player, 3, 3);
    set.push([near.x, floorY + 1, near.z, B.ember]);
    edit(game, set);

    lampPost(game, player, 6, -7, floorY, 5);
    lampPost(game, player, 6, 7, floorY, 5);
    emberVein(game, player, 16, -8, 8, 2, 6, 0.28);
    crystalVein(game, player, 16, 4, 8, 3, 6, 0.26);

    mites(game, player, [[11, -2, 3.1], [12, 4, 3.4], [10, 7, 2.2], [13, -6, 2.6]], floorY);

    game.stats.score = 4260;
    game.stats.seams = 21;
    game.stats.time = 302;
    game.guideStep = 3;
    placed(game, player);
    return;
  }

  if (name === 'win') {
    const floorY = carveChamber(game, player, { reach: 17, half: 9, head: 7 });
    game.state = 'won';
    game.lightLevel = 68;
    game.stats.score = 6120;
    game.stats.seams = 27;
    game.stats.hearths = 3;
    game.stats.lit = 0;
    game.stats.peakLit = 486;
    game.stats.time = 424;
    for (const hearth of game.hearths ?? []) hearth.lit = true;
    game.view.syncHearthFx(game.hearths);

    // three hearthstones burning across the chamber: the hollow has remembered fire
    const set = [];
    for (const [d, s] of [[6, -6], [9, 5], [14, -1]]) {
      const c = spot(player, d, s);
      set.push([c.x, floorY + 1, c.z, B.hearthLit]);
      set.push([c.x, floorY + 2, c.z, B.ember]);
    }
    edit(game, set);
    emberVein(game, player, 16, -8, 8, 2, 6, 0.36);
    crystalVein(game, player, 15, 5, 8, 3, 6, 0.26);
    lampPost(game, player, 4, -7, floorY, 2);
    lampPost(game, player, 12, 7, floorY, 3);
    const treeSpot = spot(player, 15, -8);
    tree(game, treeSpot.x, floorY, treeSpot.z, 4);

    game.view.setHighlight(null);
    game.light.setLantern(player.eye, game.lightLevel);
    game.hud.setVisible(false);
    game.hud.showTitle(false);
    game.hud.showGameOver(false);
    game.hud.showVictory(true, game.stats);
    game.cameraLock = true;
    game.view.camera.position.set(player.eye.x, player.eye.y + 0.18, player.eye.z);
    game.view.camera.rotation.set(-0.08, player.yaw + 0.06, 0, 'YXZ');
    return;
  }

  if (name === 'end') {
    const floorY = carveChamber(game, player, { reach: 16, half: 8, head: 7 });
    game.state = 'over';
    game.lightLevel = 5;
    game.stats.score = 4820;
    game.stats.seams = 23;
    game.stats.lit = 0;
    game.stats.peakLit = 412;
    game.stats.time = 347;

    // the last of the light: two ember seams guttering, the dark already at arm's length
    const set = [];
    for (const [d, s] of [[5, -4], [7, 3], [9, -6]]) {
      const c = spot(player, d, s);
      set.push([c.x, floorY + 1, c.z, B.ember]);
    }
    edit(game, set);
    mites(game, player, [[5.0, 1.4, 1.0], [6.4, -2.0, 1.4], [7.6, 2.6, 1.2], [8.8, -0.6, 2.0], [10.0, 0.8, 1.6]], floorY);

    game.view.setHighlight(null);
    for (const m of game.mites.list) m.mesh.lookAt(player.eye.x, player.eye.y - 0.2, player.eye.z);

    game.light.setLantern(player.eye, game.lightLevel);
    game.hud.setVisible(false);
    game.hud.showTitle(false);
    game.hud.showGameOver(true, game.stats);
    game.view.camera.position.set(player.eye.x, player.eye.y - 0.42, player.eye.z);
    game.view.camera.rotation.set(-0.16, player.yaw + 0.28, 0, 'YXZ');
    return;
  }

  game.state = 'title';
  game.hud.showTitle(true);
}
