// Upgrade advisor: for each fragment type, the next upgrade level that improves the
// goal the most per fragment spent, with skill points re-tuned for the new setup.

import { UPGRADES, UPGRADE_COSTS } from './data.js';
import { upgradeLevel } from './stats.js';
import { optimize, evaluateAlloc } from './optimizer.js';

// Cost of buying level `level` (1-based) of upgrade `id` at ascension `asc`: { ft, amount } or null.
export function upgradeCost(id, level, asc) {
  const c = UPGRADE_COSTS[id];
  if (!c) return null; // gem upgrades
  if (c.levels) {
    const step = c.levels[level - 1];
    return step && step[1][asc] != null ? { ft: step[0], amount: step[1][asc] } : null;
  }
  const [ft, base, growth = 1.2] = c;
  if (base[asc] == null) return null;
  return { ft, amount: Math.round(base[asc] * growth ** (level - 1) * 100) / 100 };
}

// Every upgrade whose next level can be bought now with fragments.
export function nextUpgrades(profile) {
  const out = [];
  for (const u of UPGRADES) {
    if (u.gem || profile.asc < u.asc) continue;
    if ((profile.highestFloor || 0) < u.stage) continue; // not in the shop yet
    const from = upgradeLevel(profile, u.id);
    if (from >= u.cap) continue;
    const cost = upgradeCost(u.id, from + 1, profile.asc);
    if (cost) out.push({ id: u.id, name: u.name, from, to: from + 1, ...cost });
  }
  return out;
}

const withLevel = (profile, id, lvl) => ({ ...profile, upgrades: { ...profile.upgrades, [id]: lvl } });

/**
 * evalFor(profile) -> evalBatch(allocs) for that profile (see optimize()).
 * Returns { base, byType } where byType[ft] lists the finalists for fragment type ft,
 * best first, each with the goal change (delta), cost and delta per fragment.
 */
export async function adviseUpgrades({ profile, goal, limits, baseAlloc, evalFor, finalists = 3, onProgress = () => {} }) {
  // Best points for the current setup, refined from the given allocation.
  const base = await optimize({ profile, limits, start: baseAlloc, evalBatch: evalFor(profile), climbOnly: true });
  const baseBest = base.top[0];
  const baseFull = evaluateAlloc(profile, baseBest.alloc, goal, false).score;

  // Quick screen at the current points; upgrades that add points or raise caps are
  // undervalued there, so they always go to the final round.
  const cands = nextUpgrades(profile);
  onProgress({ phase: 'screen', done: 0, total: cands.length });
  const quick = await Promise.all(cands.map(async (c) => {
    const [s] = await evalFor(withLevel(profile, c.id, c.to))([baseBest.alloc]);
    return { ...c, quick: (s - baseBest.score) / c.amount };
  }));
  const groups = {};
  for (const c of quick) (groups[c.ft] = groups[c.ft] || []).push(c);
  const picked = [];
  for (const list of Object.values(groups)) {
    list.sort((a, b) => b.quick - a.quick);
    list.forEach((c, i) => { if (i < finalists || c.id === 12 || c.id === 45) picked.push(c); });
  }

  // Final round: re-tune points with the upgrade, compare precise scores.
  const byType = {};
  let done = 0;
  for (const c of picked) {
    onProgress({ phase: 'final', done, total: picked.length, name: c.name });
    const p2 = withLevel(profile, c.id, c.to);
    const r = await optimize({ profile: p2, limits, start: baseBest.alloc, evalBatch: evalFor(p2), climbOnly: true });
    const alloc = r.top[0].alloc;
    const delta = evaluateAlloc(p2, alloc, goal, false).score - baseFull;
    (byType[c.ft] = byType[c.ft] || []).push({ ...c, alloc, delta, perFrag: delta / c.amount });
    done++;
  }
  for (const list of Object.values(byType)) list.sort((a, b) => b.perFrag - a.perFrag);
  return { base: { alloc: baseBest.alloc, score: baseFull }, byType, candidates: cands.length };
}
