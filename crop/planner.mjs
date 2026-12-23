export const seasons = ["春", "夏", "秋", "冬"];
export const nutrients = ["催长剂", "堆肥", "粪肥"];
const maxCapacity = 10;
// 为爽而虐默认追加参考作物净变化的 3/9。用约分后的整数分子判定配平。
const parts = 9 / 3;

function scaledNet(base, reference, cycles, column) {
  const adjustment = reference ? reference.nutrients[column] * cycles : 0;
  return base * parts + adjustment;
}

export function roundingOptions(value) {
  const lower = Math.floor(value / parts);
  const remainder = value - lower * parts;
  const options = [{ value: lower, probability: (parts - remainder) / parts }];
  if (remainder) options.push({ value: lower + 1, probability: remainder / parts });
  return options;
}

// Each planted crop has its own cycle. Empty planting spots contribute nothing.
export function nutrientBudget(base, reference, cycles = 1) {
  return base.map((value, column) => {
    const perCycle = reference ? reference.nutrients[column] / parts : 0;
    return {
      base: value,
      adjustment: scaledNet(0, reference, cycles, column) / parts,
      expected: scaledNet(value, reference, cycles, column) / parts,
      min: value + cycles * Math.floor(perCycle),
      max: value + cycles * Math.ceil(perCycle)
    };
  });
}

function gcd(a, b) {
  return b ? gcd(b, a % b) : a;
}

// Positive primitive integer ratios avoid repeating e.g. 2:2 as another 1:1.
function unitRatios(size) {
  const result = [];
  for (let a = 1; a < maxCapacity; a++) {
    for (let b = 1; a + b <= maxCapacity; b++) {
      if (size === 2) {
        if (gcd(a, b) === 1) result.push([a, b]);
        continue;
      }
      for (let c = 1; a + b + c <= maxCapacity; c++) {
        if (gcd(gcd(a, b), c) === 1) result.push([a, b, c]);
      }
    }
  }
  return result;
}
const pairs = unitRatios(2), triples = unitRatios(3);
export function nutrientTotals(plants, counts) {
  return nutrients.map((_, col) => plants.reduce((sum, crop, i) => sum + crop.nutrients[col] * counts[i], 0));
}
export function buildRecipes(crops, reference = null) {
  const result = [];
  const scaled = new Map(crops.map(crop => [crop, {
    nutrients: crop.nutrients.map((value, i) => scaledNet(value, reference, 1, i))
  }]));
  function collect(plants, ratios) {
    const common = seasons.filter(s => plants.every(c => c.seasons.includes(s)));
    if (!common.length) return;
    const perCycle = plants.map(crop => scaled.get(crop));
    for (const weights of ratios) {
      if (!nutrientTotals(perCycle, weights).every(n => n === 0)) continue;
      const id = plants.map((p, i) => p.key + "-" + weights[i]).join("_");
      result.push({ id, plants, weights, unit: weights.reduce((a, b) => a + b, 0), seasons: common });
    }
  }
  crops.forEach((a, i) => {
    for (let j = i + 1; j < crops.length; j++) {
      collect([a, crops[j]], pairs);
      for (let k = j + 1; k < crops.length; k++) collect([a, crops[j], crops[k]], triples);
    }
  });
  return result.sort((a, b) => a.plants.length - b.plants.length || a.unit - b.unit);
}
export function filterRecipes(recipes, state) {
  const required = state.targets ?? (state.target ? [state.target] : []);
  return recipes.filter(r => r.unit <= state.capacity &&
    (!state.kind || (state.kind === 1 ? r.plants.length === 2 && r.unit === 2 : r.plants.length === state.kind)) &&
    state.seasons.every(s => r.seasons.includes(s)) &&
    required.every(key => r.plants.some(c => c.key === key)) &&
    r.plants.every(c => state.allowed.has(c.key) && (state.base || c.faction !== "原版")));
}
export function updateGroup(draft, keys, action) {
  for (const key of keys) {
    if (action === "all" || (action === "invert" && !draft.has(key))) draft.add(key);
    else if (action === "none" || action === "invert") draft.delete(key);
  }
}
export const hasConflict = plants => plants.some(c => c.avoid && plants.some(p => p.key === c.avoid));
export const familySize = crop => crop.familySize ?? 4;
export function planTile(r, capacity, reference = null) {
  const factor = Math.floor(capacity / r.unit);
  const counts = r.weights.map(w => w * factor);
  const planted = factor * r.unit;
  const slots = counts.flatMap((n, i) => Array(n).fill(r.plants[i]));
  while (slots.length < capacity) slots.push(null);
  const budget = nutrientBudget(nutrientTotals(r.plants, counts), reference, planted);
  const missing = r.plants.flatMap((crop, i) => {
    const needed = familySize(crop) - counts[i];
    return needed > 0 ? [{crop, needed}] : [];
  });
  return {counts, slots, planted, empty: capacity - planted, missing, budget, totals: budget.map(item => item.expected)};
}
