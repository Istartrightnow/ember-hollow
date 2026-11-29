// Staged scenes for the entry's screenshots: ?shot=start|play|build|end freezes the game in a
// pose worth photographing and sets window.__shotReady once it has rendered. These are the
// game's own frames, held still; the tool that grabs them only presses the shutter.
import { B, WORLD } from './config.js';

const chunkKey = (x, z) => `${Math.floor(x / WORLD.chunk)},${Math.floor(z / WORLD.chunk)}`;

/** Apply a set of [x, y, z, blockId] edits in one go, then remesh every chunk they touched. */
function edit(game, blocks) {
  const touched = new Set();
  for (const [x, y, z, id] of blocks) {
    if (!game.world.inside(x, y, z)) continue;
    if (id === B.veil) continue;
    if (game.world.get(x, y, z) === id) continue;
    game.world.set(x, y, z, id);
    if (id === B.glow || id === B.ember) game.light.add(x, y, z, id);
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

/**
 * Cut a flat terrace out of the slope in front of the walker: an ash floor a couple of paces
 * out and open air above it, so a staged scene has ground for the lantern to catch. The hill
 * around it stays, which is what makes it read as a hollow rather than a stage.
 */
function stageClearing(game, player, reach = 18, half = 9, headroom = 6) {
  const floorY = Math.round(player.pos.y) - 1;
  const edits = [];
  for (let f = 2; f <= reach; f++) {
    for (let s = -half; s <= half; s++) {
      const c = spot(player, f, s);
      if (game.world.get(c.x, floorY, c.z) === B.veil) continue;
      edits.push([c.x, floorY, c.z, B.ash]);
      for (let h = 1; h <= headroom; h++) edits.push([c.x, floorY + h, c.z, B.air]);
    }
  }
  edit(game, edits);
  return floorY;
}

export function applyShot(game, name) {
  const player = game.player;
  const floorY = stageClearing(game, player);
  player.pitch = -0.1;

  if (name === 'start') {
    game.state = 'title';
    game.lightLevel = 88;
    game.hud.showTitle(true);
    game.hud.setVisible(false);
    game.hud.setStats(88, 0, 0);

    const set = [];
    for (const [d, s] of [[7, -4], [11, 3], [15, -1]]) {
      const c = spot(player, d, s);
      set.push([c.x, floorY + 1, c.z, B.glow]);
    }
    for (const [d, s] of [[13, 6], [17, 5]]) {
      const c = spot(player, d, s);
      set.push([c.x, floorY + 1, c.z, B.ember]);
    }
    edit(game, set);

    game.light.setLantern(player.eye, game.lightLevel);
    game.stats.lit = game.light.litArea(16, 0.3);
    return;
  }

  if (name === 'play') {
    game.state = 'posed';
    game.hud.showTitle(false);
    game.hud.showGameOver(false);
    game.hud.setVisible(true);
    game.lightLevel = 74;
    game.selected = 3;
    game.inventory[B.glow] = 4;
    game.inventory[B.stone] = 31;
    game.inventory[B.ember] = 3;

    // a trail of glowbloom out into the terrace, ember seams catching at the edge of the light
    const set = [];
    for (const [d, s] of [[5, -5], [9, 4], [14, -2], [17, 6]]) {
      const c = spot(player, d, s);
      set.push([c.x, floorY + 1, c.z, B.glow]);
    }
    for (const [d, s] of [[12, -7], [16, -8], [18, 1]]) {
      const c = spot(player, d, s);
      set.push([c.x, floorY + 1, c.z, B.ember]);
    }
    edit(game, set);

    game.mites.reset();
    for (const [d, s, h] of [[9, 2, 1.2], [13, -4, 1.4], [16, 3, 1.1]]) {
      const c = spot(player, d, s);
      game.mites.spawnAt(c.x + 0.5, floorY + 1 + h, c.z + 0.5);
    }

    game.light.setLantern(player.eye, game.lightLevel);
    game.stats.score = 1840;
    game.stats.seams = 11;
    game.stats.lit = game.light.litArea(16, 0.3);
    game.hud.setHotbar(game.inventory, game.selected);
    game.hud.setStats(game.lightLevel, game.stats.score, game.stats.lit);
    return;
  }

  if (name === 'build') {
    game.state = 'posed';
    game.hud.showTitle(false);
    game.hud.showGameOver(false);
    game.hud.setVisible(true);
    game.lightLevel = 56;
    game.selected = 0;
    game.inventory[B.glow] = 2;
    game.inventory[B.stone] = 22;
    game.inventory[B.ember] = 4;

    // a wall you have raised across the terrace, ember seams set into it, a gap to see through
    const set = [];
    for (let side = -5; side <= 5; side++) {
      for (let dy = 0; dy < 3; dy++) {
        if (Math.abs(side) <= 1 && dy === 0) continue;
        const c = spot(player, 9, side);
        set.push([c.x, floorY + 1 + dy, c.z, B.stone]);
      }
    }
    for (const [side, dy] of [[-4, 1], [3, 2], [4, 1], [-2, 2]]) {
      const c = spot(player, 9, side);
      set.push([c.x, floorY + 1 + dy, c.z, B.ember]);
    }
    // a seam close enough to the walker to warm the foreground
    {
      const c = spot(player, 4, 1);
      set.push([c.x, floorY + 1, c.z, B.ember]);
    }
    for (const side of [-4, 4]) {
      const c = spot(player, 6, side);
      set.push([c.x, floorY + 1, c.z, B.glow]);
    }
    edit(game, set);

    game.mites.reset();
    for (const [d, s] of [[13, -2], [14, 2]]) {
      const c = spot(player, d, s);
      game.mites.spawnAt(c.x + 0.5, floorY + 2.2, c.z + 0.5);
    }

    game.light.setLantern(player.eye, game.lightLevel);
    game.stats.score = 2210;
    game.stats.seams = 14;
    game.stats.lit = game.light.litArea(16, 0.3);
    game.hud.setHotbar(game.inventory, game.selected);
    game.hud.setStats(game.lightLevel, game.stats.score, game.stats.lit);
    return;
  }

  if (name === 'end') {
    game.state = 'over';
    game.lightLevel = 3;
    game.stats.score = 2410;
    game.stats.seams = 17;
    game.stats.lit = 0;
    game.hud.setVisible(false);
    game.hud.showTitle(false);
    game.hud.showGameOver(true, { score: 2410, seams: 17, lit: 0 });
    game.view.camera.position.set(player.eye.x, player.eye.y - 0.3, player.eye.z);
    game.view.camera.rotation.set(-0.28, player.yaw + 0.5, 0, 'YXZ');
    return;
  }

  game.state = 'title';
  game.hud.showTitle(true);
}
