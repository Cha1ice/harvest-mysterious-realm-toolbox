import test from "node:test";
import assert from "node:assert/strict";
import {crops} from "../crop/crops.mjs";
import {buildRecipes, filterRecipes, planTile, roundingOptions, updateGroup, hasConflict} from "../crop/planner.mjs";
import {readFileSync} from "node:fs";

const crop = key => crops.find(c => c.key === key);
const all = buildRecipes(crops);
const recipe = (recipes, key) => {
  const r = recipes.find(item => item.id === key);
  assert.ok(r, key);
  return r;
};

test("松萝、包果和不朽果实可参与普通配平，家族数量各自计算", () => {
  assert.deepEqual(recipe(all, "pineananas-1_corn-1").seasons, ["夏","秋"]);
  const gift = recipe(all, "hamimelon-2_medal_gift_fruit-1");
  assert.deepEqual(gift.seasons, ["夏","秋"]);
  assert.deepEqual(planTile(gift, 9).missing, [{crop:crop("medal_gift_fruit"),needed:6}]);
  const immortal = recipe(all, "coconut-4_immortal_fruit-1");
  assert.deepEqual(immortal.seasons, ["冬"]);
  assert.deepEqual(planTile(immortal, 10).missing, [{crop:crop("immortal_fruit"),needed:2}]);
  assert.deepEqual(recipe(all, "coconut-4_medal_gift_fruit-1").seasons, ["春","秋","冬"]);
});

test("为爽独立于种子和混种开关，参考作物不受应季限制", () => {
  const filters = {capacity:9,kind:2,seasons:["夏"],base:false,target:"medal_gift_fruit",
    allowed:new Set(["hamimelon","medal_gift_fruit"])};
  const results = reference => filterRecipes(buildRecipes(crops,reference), filters);
  assert.deepEqual(results(crop("immortal_fruit")).map(r => r.weights), [[8,1]]);
  assert.deepEqual(results(crop("medal_gift_fruit")).map(r => r.weights), [[8,1]]);
  assert.deepEqual(results(crop("hamimelon")).map(r => r.weights), [[5,4]]);
  assert.deepEqual(results(null).map(r => r.weights), [[2,1]]);
  const p = planTile(recipe(all,"pineananas-1_corn-1"), 9, crop("pineananas"));
  assert.equal(p.empty,1);
  assert.deepEqual(p.totals,[-16/3,32/3,-16/3]);
  assert.deepEqual(roundingOptions(-8),[{value:-3,probability:2/3},{value:-2,probability:1/3}]);
  assert.deepEqual(roundingOptions(16),[{value:5,probability:2/3},{value:6,probability:1/3}]);
});

const options = {capacity:9, kind:0, seasons:[], base:true, allowed:new Set(crops.map(c=>c.key))};
test("指定的两种或三种作物必须同时出现，换季和种子限制仍有效", () => {
  const targets = ["vh_frostflower", "hamimelon"];
  const pairs = filterRecipes(all,{...options,targets});
  assert.ok(pairs.some(r=>r.id==="hamimelon-2_vh_frostflower-1"));
  assert.ok(pairs.some(r=>r.plants.length===3));
  assert.ok(pairs.every(r=>targets.every(k=>r.plants.includes(crop(k)))));
  const both = filterRecipes(all,{...options,targets:[...targets,"vh_hundredlotus"]});
  assert.ok(both.length && both.every(r=>hasConflict(r.plants) && r.plants.includes(crop("hamimelon"))));
  assert.ok(!hasConflict(pairs[0].plants));
  assert.equal(filterRecipes(all,{...options,targets,seasons:["冬"]}).length,0);
  assert.equal(filterRecipes(all,{...options,targets,allowed:new Set(["hamimelon"])}).length,0);
  const cave = ["wormlight","scallion","ambercane"];
  assert.deepEqual(filterRecipes(all,{...options,targets:cave,base:false}).map(r=>r.seasons),[["春","秋"]]);
  const seasonal=filterRecipes(buildRecipes(crops,crop("vh_hundredlotus")),{...options,targets,kind:2});
  assert.ok(seasonal.some(r=>r.id==="hamimelon-8_vh_frostflower-1"));
});

test("按组全选、反选、清空不影响其他组，只有原版时可以配平", () => {
  const group=name=>crops.filter(c=>c.faction===name).map(c=>c.key);
  const draft=new Set(["coconut","coffee"]);
  updateGroup(draft,group("凶险"),"invert");
  assert.ok(!draft.has("coffee") && draft.has("coconut") && draft.size===8);
  updateGroup(draft,group("辉煌"),"all");
  assert.ok(draft.size===15 && !draft.has("coffee"));
  updateGroup(draft,group("辉煌"),"none");
  updateGroup(draft,group("凶险"),"none");
  updateGroup(draft,group("原版"),"all");
  assert.equal(draft.size,14);
  const baseOnly = filterRecipes(all,{...options,allowed:draft,targets:["tomato","potato"]});
  assert.ok(baseOnly.some(r=>r.id==="potato-1_tomato-1"));
  assert.equal(filterRecipes(all,{...options,base:false,allowed:draft}).length,0);
});

test("新作物资料与图标齐全", () => {
  for (const c of crops.filter(c=>["双极","深埋之下"].includes(c.faction))) {
    for (const kind of ["fruit","seed","plant"]) {
      const path=c.key==="ambercane" ? (kind==="seed"?"seed/seeds_ancient":"fruit/ambercane") : kind+"/"+c.key;
      const data=readFileSync(new URL("../crop/assets/"+path+".webp",import.meta.url));
      assert.equal(data.toString("ascii",8,12),"WEBP");
    }
    assert.equal(c.nutrients.reduce((a,b)=>a+b,0),0);
  }
});
test("逐一检查所有参考作物和两种田地容量，修正只计实种株数", () => {
  assert.equal(new Set(crops.map(c => c.key)).size,38);
  for (const reference of [null,...crops]) {
    const recipes = reference ? buildRecipes(crops,reference) : all;
    assert.ok(recipes.length > 0);
    for (const r of recipes) {
      assert.ok(r.seasons.length && r.seasons.every(s => r.plants.every(c => c.seasons.includes(s))));
      for (const cap of [9,10]) {
        if (cap < r.unit) continue;
        const p = planTile(r,cap,reference);
        assert.equal(p.slots.length,cap);
        assert.equal(p.planted,p.slots.filter(Boolean).length);
        for (let i=0;i<3;i++) {
          const base = p.slots.reduce((sum,c) => sum+(c?.nutrients[i]??0),0);
          assert.equal(9*base+3*p.planted*(reference?.nutrients[i]??0),0);
          assert.equal(p.totals[i],0);
          assert.ok(p.budget[i].min <= 0 && p.budget[i].max >= 0);
        }
      }
    }
  }
});
