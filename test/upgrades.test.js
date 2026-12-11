import test from 'node:test';
import assert from 'node:assert/strict';
import { upgradeCost, nextUpgrades, adviseUpgrades } from '../src/engine/upgrades.js';
import { evaluateAlloc } from '../src/engine/optimizer.js';
import { screenshotPreset } from '../src/engine/presets.js';

test('upgrade costs match in-game prices', () => {
  // From screenshots (Ascension 1): Super Crit Dmg 33/40 -> 153,820 Legendary; Max Stamina % 27/50 -> 65,252 Mythic.
  assert.deepEqual(upgradeCost(53, 34, 1), { ft: 4, amount: Math.round(375 * 1.2 ** 33 * 100) / 100 });
  // The game shows prices rounded up.
  assert.equal(Math.ceil(upgradeCost(53, 34, 1).amount), 153820);
  assert.equal(Math.ceil(upgradeCost(54, 28, 1).amount), 65252);
  assert.deepEqual(upgradeCost(8, 2, 0), { ft: 2, amount: 0.75 });
  assert.equal(upgradeCost(12, 1, 0), null); // Stat Points do not exist before Ascension 1
  assert.equal(upgradeCost(3, 1, 0), null); // gem upgrade
});

test('next upgrades skip maxed, locked and gem upgrades', () => {
  const { profile } = screenshotPreset();
  const ids = nextUpgrades(profile).map((c) => c.id).sort((a, b) => a - b);
  assert.deepEqual(ids, [53, 54]); // everything else this player can buy is maxed
});

test('advisor reports gain per fragment for each fragment type', async () => {
  const { profile } = screenshotPreset();
  const goal = { type: 'floorChance', chance: 0.05 };
  const evalFor = (p) => async (as) => as.map((a) => evaluateAlloc(p, a, goal, true).score);
  const r = await adviseUpgrades({ profile, goal, baseAlloc: { Str: 53, Agi: 7, Luck: 30, Div: 15 }, evalFor });
  assert.deepEqual(Object.keys(r.byType).sort(), ['4', '5']);
  for (const [ft, list] of Object.entries(r.byType)) {
    const best = list[0];
    assert.equal(String(best.ft), ft);
    assert.ok(Number.isFinite(best.perFrag));
    assert.equal(Object.values(best.alloc).reduce((a, b) => a + b, 0), 105);
  }
});
