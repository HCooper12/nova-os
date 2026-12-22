// THE FUEL PICTURE, FOR AGENTS THAT ADVISE HIM.
//
// His instruction, 7 Sep 2026: "Coach should also be an expert when it comes
// to nutrition and the Fuel platform." Until now the Coach saw nutrition only
// as AGGREGATES — protein floor hit 3/7, average 88g — which is enough to
// diagnose a miss and useless for fixing one. It could not see what he
// actually plans to eat today, what is cooked and waiting in the fridge, or
// what is in his recipe collection, so it could never say "your rotation is
// 40g short — swap the snack for the yoghurt pouch you already have".
//
// This is the deterministic half: real numbers from the real files, no model.
// Kept compact deliberately — it rides inside a prompt that already carries
// training, health and history.

import { loadRecipeData } from './recipes.js';
import { loadRotation, uncountedNote } from './rotation.js';
import { getPortions } from './portions.js';
import { getToday, totalsOf } from './foodLog.js';

const g = (n) => Math.round(Number(n) || 0);
// null = a recipe whose macros are not set yet (recipes.js): say so, never 0
const macroLine = (m) => (m ? `${g(m.p)}P · ${g(m.c)}C · ${g(m.f)}F · ${g(m.kcal)} kcal` : 'macros not set');

export async function fuelContext(vaultPath) {
  const { recipes, profile } = await loadRecipeData(vaultPath);
  const rotation = await loadRotation(vaultPath, recipes);
  const day = await getToday();
  const logged = totalsOf(day.entries || []);
  const portions = await getPortions(vaultPath).catch(() => ({}));

  const lines = ['FUEL — his actual eating system (Nova\'s Fuel screen, backed by his vault):'];

  if (profile) {
    const target = profile.targetKcal ? `${profile.targetKcal} kcal` : 'no calorie target set';
    const floor = profile.proteinFloorG ? `${profile.proteinFloorG}g protein floor` : 'no protein floor set';
    lines.push(`- Targets: ${target} · ${floor}${profile.goal ? ` · goal: ${profile.goal}` : ''}`);
    const { earnedToday } = await import('./earnedCalories.js');
    const earned = await earnedToday();
    const earnedPart = earned.earnedKcal ?? earned.kcal;
    if (earnedPart > 0) lines.push(`- Earned today: +${earnedPart} kcal. He moved more than usual (${earned.active} active kcal against his usual ${earned.usual}); half counts, capped, so the fat-loss goal stays first.`);
    if (earned.pausedKcal > 0) lines.push(`- Deficit PAUSED (his yes, recovery signal): +${earned.pausedKcal} kcal today, so he eats at maintenance until the signal clears or ${earned.pausedUntil}. Do not coach him to cut back to the plain target meanwhile.`);
    if (earned.kcal > 0) lines.push(`- Today's target with that room: ${(profile.targetKcal || 0) + earned.kcal} kcal (plain ${profile.targetKcal || 0}).`);
    // today's checks, ranked by code (lib/fuelChecks.js): the top three, never recited
    try {
      const { loadFuelChecks } = await import('./fuelChecks.js');
      const { findings } = await loadFuelChecks(vaultPath);
      for (const f of findings.slice(0, 3)) lines.push(`- Fuel check ${f.rank}: ${f.line}`);
    } catch { /* no checks, no lines */ }
  } else {
    lines.push('- Targets: NONE SET — his About You profile is empty, so any calorie or protein number you use is your own assumption. Say so if it matters.');
  }

  // today's plan, dish by dish: what is in focus, what he has ticked
  const slotLines = [];
  for (const key of rotation.order || []) {
    const dishes = rotation.options?.[key] || [];
    if (!dishes.length) continue;
    const label = rotation.labels?.[key] || key;
    const parts = dishes.map((d) => {
      const marks = [d.focus ? '★' : null, d.eaten ? '✓ eaten' : null].filter(Boolean).join(' ');
      const fridge = d.portionsLeft == null ? '' : d.out ? ', NONE COOKED' : `, ${d.portionsLeft} cooked`;
      return `${d.name}${marks ? ` (${marks})` : ''} [${macroLine(d.macros)}${fridge}]`;
    });
    slotLines.push(`  · ${label}${rotation.slots?.[key]?.off ? ` (NOT TODAY: it is a ${rotation.today?.kind || ''} day, so this one is left out of the plan)` : ''}: ${parts.join(' / ')}`);
  }
  if (slotLines.length) {
    lines.push(`- Today's rotation (★ = the one that counts toward the plan; ✓ = ticked eaten):`);
    lines.push(...slotLines);
    lines.push(`- Rotation as planned: ${macroLine(rotation.totals)}${uncountedNote(rotation)} · eaten so far from it: ${macroLine(rotation.consumedTotals)}`);
  } else {
    lines.push('- Today\'s rotation is empty — nothing is planned.');
  }

  lines.push(`- Logged today (everything, rotation + off-plan): ${macroLine(logged)} across ${(day.entries || []).length} entr${(day.entries || []).length === 1 ? 'y' : 'ies'}`);

  const counted = Object.entries(portions.counts || portions || {}).filter(([, n]) => typeof n === 'number');
  if (counted.length) {
    const byId = new Map(recipes.map((r) => [r.id, r.name]));
    lines.push(`- In the fridge (cooked portions he has counted): ${counted.map(([id, n]) => `${byId.get(id) || id} × ${n}`).join(' · ')}`);
  }

  // the collection itself — what he can actually reach for tonight
  const byCat = new Map();
  for (const r of recipes) {
    const cat = r.category || 'Other';
    if (!byCat.has(cat)) byCat.set(cat, []);
    byCat.get(cat).push(r.macros ? `${r.name} (${g(r.macros.p)}P/${g(r.macros.kcal)})` : `${r.name} (macros not set)`);
  }
  const pendingCount = recipes.filter((r) => !r.macros).length;
  const cats = [...byCat.entries()].map(([cat, names]) => `  · ${cat}: ${names.slice(0, 14).join(', ')}${names.length > 14 ? `, +${names.length - 14} more` : ''}`);
  if (cats.length) {
    lines.push(`- His recipe collection (${recipes.length} dishes he actually cooks — name these, never invent one):`);
    lines.push(...cats);
    if (pendingCount) {
      lines.push(`- ${pendingCount} of those ${pendingCount === 1 ? 'has its' : 'have their'} macros NOT SET yet (filed from a reel or a chat with no numbers). Never quote, estimate or add up macros for ${pendingCount === 1 ? 'it' : 'them'}, and never count ${pendingCount === 1 ? 'it' : 'them'} toward a target; if he wants to eat one, the first step is adding its macros.`);
    }
  }

  lines.push('You are as much his nutrition coach as his training coach: the two are one system. When training advice has a fuel consequence (or the reverse), say it, and name a real dish from the collection above rather than a generic food.');
  return lines.join('\n');
}
