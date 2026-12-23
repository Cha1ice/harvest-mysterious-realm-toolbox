import {crops} from "./crops.mjs";
import {seasons, nutrients, buildRecipes, filterRecipes, planTile, nutrientBudget, roundingOptions, familySize, updateGroup, hasConflict} from "./planner.mjs";

const el = id => document.getElementById(id);
const byKey = new Map(crops.map(c => [c.key, c]));
const calibrationKey = "fengyun-cave-nutrients-v1";
const caveDefaults = new Map(crops.filter(c=>c.faction==="深埋之下").map(c=>[c.key,c.nutrients]));
const validNet = v => Array.isArray(v) && v.length === 3 && v.every(n=>Number.isInteger(n) && Math.abs(n)<=99) && v.some(Boolean) && v.reduce((a,b)=>a+b,0)===0;
try {
  const stored = JSON.parse(localStorage.getItem(calibrationKey));
  for (const key of caveDefaults.keys()) {
    if (validNet(stored?.[key])) Object.assign(byKey.get(key), {nutrients:stored[key], calibrated:true});
  }
} catch {}
let recipes = buildRecipes(crops);
const groups = [...new Set(crops.map(crop => crop.faction))];
const isFengyun = group => group === "辉煌" || group === "凶险";
const groupLabel = group => isFengyun(group) ? "丰耘秘境 · " + group : group;
const shortGroup = group => ({"深埋之下":"深埋","能力勋章":"勋章"})[group] || group;
const isEstimate = c => c?.estimated && !c.calibrated;
const conflictText = "霜脂花与百目莲相距 6 单位以内会增加家族压力。想种巨型，请把两种花分开种。";
const caveText = "洞穴作物无需光照。地表晴天请种在树荫下，避免白天暂停生长。";
let lastReference = null;
let adjustedRecipes = [];
const PAGE_SIZE = 8;
const storageKey = "fengyun-farm-filters-v1";
const seasonStyle = {春:["spring","flower-2"],夏:["summer","sun"],秋:["autumn","leaf"],冬:["winter","snowflake"]};
const e = value => String(value ?? "").replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[ch]);
const icon = name => '<i aria-hidden="true" data-i="' + name + '"></i>';
function fieldImage(c, type="fruit") {
  if (c.key === "ambercane" && type === "seed") return "./assets/seed/seeds_ancient.webp";
  if (c.faction === "原版" || ((c.faction === "能力勋章" || c.key === "ambercane") && type === "plant")) type = "fruit";
  return "./assets/" + type + "/" + c.key + ".webp";
}
const img = (c, type="fruit") => '<img src="' + fieldImage(c,type) + '" alt="" decoding="async">';
const chips = items => '<span class="chips">' + items.map(s => '<span class="s-chip ' + seasonStyle[s][0] + '">' + s + '</span>').join("") + '</span>';
const signed = n => n > 0 ? "+" + n : String(n).replace("-", "−");
const cropMatch = (crop, query) => [crop.name, groupLabel(crop.faction), crop.seed, crop.identifiedSeed, crop.randomSeed, crop.key, ...(crop.aliases || [])].some(word => word && word.toLowerCase().includes(query.trim().toLowerCase()));
const fresh = () => ({
  seasons: [], base: false, targets: [], allowed: new Set(byKey.keys()), capacity: 9, kind: 0,
  ws: false, referenceKey: "", compare: false
});

function normalizeTargets(s) {
  s.targets = [...new Set(s.targets)].filter(key => byKey.has(key) && s.allowed.has(key) &&
    (s.base || byKey.get(key).faction !== "原版")).slice(0,3);
  if (s.targets.length === 3 && (s.kind === 1 || s.kind === 2)) s.kind = 0;
}
function readState() {
  let s = fresh();
  try {
    const item = JSON.parse(localStorage.getItem(storageKey));
    if (item && typeof item === "object") {
      s.seasons = seasons.filter(season => item.seasons?.includes(season));
      s.base = item.base === true;
      s.ws = item.ws === true;
      if (byKey.has(item.referenceKey)) s.referenceKey = item.referenceKey;
      s.compare = s.ws && !!s.referenceKey && item.compare === true;
      if (Array.isArray(item.allowed)) {
        s.allowed = new Set(item.allowed.filter(key => byKey.has(key)));
        // 旧版全选的用户自动加入新模组。手动筛过种子时保留原选择。
        const wasAvailable = c => !item.catalogVersion ? isFengyun(c.faction) :
          isFengyun(c.faction) || ["棱镜","能力勋章"].includes(c.faction);
        if ((item.catalogVersion || 1) < 3 && crops.every(c => !wasAvailable(c) || s.allowed.has(c.key))) {
          for (const c of crops) if (c.faction !== "原版") s.allowed.add(c.key);
        }
      }
      s.targets = Array.isArray(item.targets) ? item.targets : [item.target];
      s.capacity = item.capacity === 10 ? 10 : 9;
      s.kind = [0,1,2,3].includes(item.kind) ? item.kind : 0;
    }
  } catch {}
  const url = new URL(location.href);
  if (url.searchParams.has("crop") || url.searchParams.has("season")) {
    s = fresh();
    s.targets = url.searchParams.getAll("crop").flatMap(keys=>keys.split(",")).filter(k=>byKey.has(k)).slice(0,3);
    s.base = s.targets.some(k=>byKey.get(k).faction==="原版");
    s.seasons = seasons.filter(season => (url.searchParams.get("season") || "").includes(season));
    const kind = Number(url.searchParams.get("kind"));
    s.kind = [1,2,3].includes(kind) ? kind : 0;
  }
  normalizeTargets(s);
  return s;
}
let state = readState();
let filtered = [], selected = null, page = 0;
let atlasFaction = "全部", modal = "", seedDraft, seedQuery = "";
const sheet = el("sheet"), body = el("sheet-body");
const mobile = matchMedia("(max-width:790px)");
function cropGroups(scope) {
  const options = document.createDocumentFragment();
  for (const g of groups) {
    const group = document.createElement("optgroup");
    group.label = groupLabel(g);
    for (const crop of scope) {
      if (crop.faction !== g) continue;
      group.append(new Option(crop.name, crop.key));
    }
    if (group.childElementCount) options.append(group);
  }
  return options;
}
// 参考作物取自游戏本季结果，不受可用种子、混种开关和应季筛选限制。
el("ws-reference").append(cropGroups(crops));

function currentReference() {
  return state.ws ? byKey.get(state.referenceKey) : null;
}

function activeRecipes() {
  if (!state.ws) return recipes;
  const reference = currentReference();
  if (!reference) return [];
  if (state.compare) return recipes;
  if (reference !== lastReference) {
    adjustedRecipes = buildRecipes(crops, reference);
    lastReference = reference;
  }
  return adjustedRecipes;
}

function exactValue(value) {
  return Number.isInteger(value) ? signed(value) : signed(Math.round(value * 3)) + "/3";
}

function balanceValues(values) {
  return nutrients.map((name, index) =>
    '<span class="balance n' + index + '">' + name + ' <b>' + exactValue(values[index]) + '</b></span>'
  ).join("");
}

function renderSeasonalSettings() {
  const reference = currentReference();
  el("ws-enabled").checked = state.ws;
  el("ws-settings").hidden = !state.ws;
  el("ws-modes").hidden = !reference;
  el("list-title").textContent = state.ws ? "本季搭配" : "自肥搭配";
  if (!state.ws) return;
  el("ws-reference").value = state.referenceKey;
  el("ws-picture").innerHTML = reference ? img(reference) : icon("sprout");
  el("ws-data").hidden = !(isEstimate(reference) || reference?.calibrated);
  el("ws-data").textContent = isEstimate(reference) ? "本季参考值含推算数据，点此校准" : "使用本机校准值，点此修改";
  el("ws-bonus").hidden = !reference;
  el("ws-chances").hidden = !reference;
  if (!reference) return;
  const extra = nutrientBudget([0, 0, 0], reference);
  el("ws-values").innerHTML = balanceValues(extra.map(item => item.adjustment));
  el("ws-outcomes").innerHTML = reference.nutrients.map((value, i) => {
    const outcomes = roundingOptions(value).map(option =>
      signed(option.value) + " 点（" + Math.round(option.probability * 3) + "/3）"
    );
    return '<div><strong>' + nutrients[i] + '</strong><span>' + outcomes.join(" 或 ") + '</span></div>';
  }).join("");
  const active = state.compare ? "compare" : "adjusted";
  el("ws-modes").querySelectorAll("button").forEach(button => {
    const on = String(button.dataset.val === active);
    button.dataset.on = on;
    button.setAttribute("aria-pressed", on);
  });
  el("ws-mode-note").textContent = state.compare
    ? "按原比例种，查看本季缺肥量"
    : "三种养分平均收支为零，单次会波动";
}
function saveState() {
  try { localStorage.setItem(storageKey, JSON.stringify({...state,catalogVersion:3,allowed:[...state.allowed]})); } catch {}
}
const inScope = () => crops.filter(c => state.base || c.faction !== "原版");
function tag(action, value, label, active, extra="") {
  return '<button type="button" data-act="' + action + '" data-val="' + e(value) + '" data-on="' + active + '" aria-pressed="' + active + '" ' + extra + '>' + label + '</button>';
}
function controls() {
  el("season-bar").innerHTML = tag("season","","不限",!state.seasons.length) + seasons.map(s => tag("season",s,icon(seasonStyle[s][1])+s,state.seasons.includes(s),'class="'+seasonStyle[s][0]+'" aria-label="'+s+'季"')).join("");
  el("pair-bar").innerHTML = ["春夏","夏秋","秋冬","冬春"].map(pair => tag("pair",pair,pair,state.seasons.length===2 && [...pair].every(s=>state.seasons.includes(s)))).join("");
  el("kind-bar").innerHTML = [[0,"全部"],[1,"1∶1"],[2,"两种"],[3,"三种"]].map(([key,label])=>tag("kind",key,label,state.kind===key,
    state.targets.length===3 && [1,2].includes(key) ? 'disabled title="已指定三种作物"' : "")).join("");
  el("include-base").checked = state.base;
  renderSeasonalSettings();
  const scope = inScope();
  el("seed-count").textContent = scope.filter(c=>state.allowed.has(c.key)).length + "/" + crops.length;
  const picked = state.targets.map(key => byKey.get(key).name);
  el("target-label").textContent = !picked.length ? "不限作物" : picked.length===1 ? picked[0] : "已选 "+picked.length+" 种";
  el("target-select").setAttribute("aria-label","必须包含的作物，"+(picked.join("、") || "不限作物"));
  el("target-count").textContent = picked.length + "/3";
  el("required-list").hidden = !picked.length;
  el("required-list").innerHTML = '<span>'+(picked.length>1?"同时包含":"必选作物")+'</span>' + targetChips(state.targets, "remove-target") +
    '<button type="button" class="text-button" data-act="clear-targets">清空</button>';
  document.querySelectorAll("[data-capacity]").forEach(s=>s.value=String(state.capacity));
}
function cropLine(r) {
  return '<span class="crop-line">' + r.plants.map(c=>'<span class="crop-token">'+img(c)+e(c.name)+
    (isEstimate(c)?'<small class="estimate-mark" title="三肥数值按轮作推算">估</small>':'')+'</span>').join('<span class="join">+</span>') +
    (hasConflict(r.plants)?'<small class="estimate-mark">同田有压力</small>':'')+'</span>';
}
function recipeLabel(r) {return r.plants.map(c=>c.name).join("＋") + " " + r.weights.join("∶");}
function emptyResults() {
  if (state.ws && !currentReference()) {
    return '<div class="empty">' + icon("sprout") +
      '<strong>先选择本季参考作物</strong><p>参考作物由游戏抽取，和你手里的种子无关。</p>' +
      '<button class="outline" data-act="pick-reference">选择参考作物</button></div>';
  }
  const must = state.targets.map(key => byKey.get(key));
  const common = seasons.filter(s=>must.every(c=>c.seasons.includes(s)));
  if (must.length && (!common.length || state.seasons.some(s => !common.includes(s)))) {
    return '<div class="empty">' + icon("sprout") + '<strong>' +
      (common.length ? "所选作物在当前季节不全都应季" : "所选作物没有共同适种季节") +
      '</strong><p>' + must.map(c=>e(c.name)+"（"+c.seasons.join("、")+"）").join(" · ") +
      '</p><button class="outline" data-act="targets">修改必须包含的作物</button></div>';
  }
  if (state.ws && !state.compare && filterRecipes(recipes, state).length) {
    const reason = state.kind === 1 ? "本季 1∶1 无法配平" : "当前条件下没有期望配平的组合";
    return '<div class="empty">' + icon("sprout") + '<strong>' + reason + '</strong>' +
      '<p>可以换个比例，或查看沿用原配比时每块地会缺多少肥。</p>' +
      '<div class="empty-options">' + (state.kind ? '<button class="outline" data-act="kind" data-val="0">查看全部比例</button>' : "") +
      '<button class="outline" data-act="ws-view" data-val="compare">查看原配比缺肥量</button></div></div>';
  }
  if (must.length) return '<div class="empty">' + icon("sprout") + '<strong>没有能同时配平的搭配</strong><p>' +
    (hasConflict(must) ? conflictText : "可减少必选作物、放宽比例，或增加可用种子。") +
    '</p><button class="outline" data-act="targets">修改必须包含的作物</button></div>';
  return '<div class="empty">' + icon("sprout") + '<strong>没有符合条件的搭配</strong>' +
    '<p>可以减少所选季节、放宽比例，或在「选择种子」中增加作物。</p><button class="outline" data-act="reset">重置筛选</button></div>';
}
function drawResults() {
  const shown = filtered.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE);
  const affected = [...new Set([...state.targets.map(k=>byKey.get(k)),...shown.flatMap(r=>r.plants)])].filter(isEstimate);
  el("estimate-note").hidden = !affected.length;
  el("estimate-note").textContent = affected.map(c=>c.name).join("、")+"的三肥按轮作推算，点此校准";
  el("result-count").hidden = state.ws && !currentReference();
  el("result-count").textContent = filtered.length + " 组";
  el("results-list").innerHTML = !shown.length ? emptyResults() :
    shown.map(r=>'<button type="button" class="combo-row" data-act="recipe" data-val="'+r.id+'" data-selected="'+(r.id===selected?.id)+'" aria-pressed="'+(r.id===selected?.id)+'" aria-label="'+e(recipeLabel(r)+"，查看地块")+'">'+cropLine(r)+'<span class="ratio">'+r.weights.join(" ∶ ")+'</span>'+chips(r.seasons)+'</button>').join("");
  const max = Math.ceil(filtered.length / PAGE_SIZE);
  el("pagination").innerHTML = max ? '<div class="page-bar"><span>第 '+(page+1)+' / '+max+' 页</span><div><button data-act="page" data-val="-1" '+(!page?"disabled":"")+'>上一页</button><button data-act="page" data-val="1" '+(page+1>=max?"disabled":"")+'>下一页</button></div></div>' : "";
}
function capacitySelect() {
  return '<span class="capselect"><select data-capacity aria-label="预览地块容量"><option value="9" '+(state.capacity===9?"selected":"")+'>九格田</option><option value="10" '+(state.capacity===10?"selected":"")+'>十格田</option></select>'+icon("chevron-down")+'</span>';
}
function seasonalAdvice(plan) {
  const deficits = plan.totals.flatMap((value, i) =>
    value < 0 ? [nutrients[i] + (Number.isInteger(value) ? " " : "约 ") + Number((-value).toFixed(2)) + " 点"] : []
  );
  if (!deficits.length) return "三肥期望配平。概率取整会使单次收支浮动，记得留足底肥。";
  return "每阶段平均消耗" + deficits.join("、") + "，请按实际缺口补肥。";
}

function proofTable(recipe, plan, reference) {
  const row = (label, values) => '<tr><th scope="row">' + e(label) + '</th>' +
    values.map(value => '<td>' + e(value) + '</td>').join("") + '</tr>';
  const rows = recipe.plants.map((crop, i) => row(
    crop.name + " ×" + plan.counts[i],
    crop.nutrients.map(value => signed(value * plan.counts[i]))
  ));
  if (reference) {
    rows.push(row("原始合计", plan.budget.map(n => signed(n.base))));
    rows.push(row("本季修正", plan.budget.map(n => exactValue(n.adjustment))));
    rows.push(row("期望合计", plan.totals.map(exactValue)));
    rows.push(row("取整范围", plan.budget.map(n => signed(n.min) + "～" + signed(n.max))));
  }
  const note = reference
    ? '<p>本季修正按' + e(reference.name) + '的三肥收支 × 3/9 × ' + plan.planted +
      ' 株计算。范围按每项分别取整推算，未计土壤存量限制。</p>'
    : "";
  return '<details class="proof"><summary>查看养分明细' + (reference ? '与波动范围' : '') +
    '</summary><table><thead><tr><th>每块田</th>' + nutrients.map(n => '<th>' + n + '</th>').join("") +
    '</tr></thead><tbody>' + rows.join("") + '</tbody></table>' + note + '</details>';
}

function familyAdvice(plan) {
  if (!plan.missing.length) return "田里的同类数量都够了，记得浇水和照料。";
  const missing = plan.missing.map(({crop, needed}) => crop.name + " " + needed + " 株" +
    (familySize(crop) !== 4 ? "（共需 " + familySize(crop) + " 株）" : ""));
  return "想凑齐同类，可在相邻地块靠近处补种" + missing.join("、") + "。";
}
function planNotes(r, reference) {
  const involved = [...new Set([...r.plants,reference].filter(Boolean))];
  const estimated = involved.filter(isEstimate).map(c=>c.name);
  const calibrated = involved.filter(c=>c.calibrated).map(c=>c.name);
  const notes = [];
  if (estimated.length) notes.push(estimated.join("、")+"的三肥点数为推算值。");
  if (calibrated.length) notes.push(calibrated.join("、")+"已使用本机校准值。");
  if (hasConflict(r.plants)) notes.push(conflictText);
  if (r.plants.some(c=>c.faction==="深埋之下")) notes.push(caveText);
  return notes;
}
function planHTML(asModal=false) {
  const head = '<div class="plot-top"><h2 '+(asModal?'id="sheet-title"':'')+'>'+icon("grid-3x3")+'地块预览</h2><div class="plot-tools">'+capacitySelect()+(asModal?closeButton():"")+'</div></div>';
  if (!selected) return head+'<div class="empty">'+icon("grid-3x3")+'<p>有可用搭配时，这里会显示每块田的种子数量。</p></div>';
  const reference = currentReference();
  const r = selected, p = planTile(r, state.capacity, reference);
  const rows = state.capacity===9 ? [3,3,3] : [3,4,3];
  let index = 0;
  const farm = rows.map(length => {
    const row = p.slots.slice(index, index + length);
    index += length;
    const holes = row.map(crop => crop
      ? '<div class="hole" title="' + e(crop.name) + '">' + img(crop,"plant") + '</div>'
      : '<div class="hole free-hole" title="空位"></div>');
    return '<div class="farm-row">' + holes.join("") + '</div>';
  }).join("");
  const counts = r.plants.map((c,i)=>'<span>'+img(c)+e(c.name)+' ×'+p.counts[i]+'</span>').join("");
  const family = familyAdvice(p), missing = p.missing;
  const caption = reference ? '每阶段期望净变化 · 参考' + e(reference.name) : '每阶段土壤净变化';
  const notice = reference
    ? '<p class="seasonal-notice' + (state.compare ? ' warn' : '') + '">' + seasonalAdvice(p) + '</p>'
    : "";
  const description = r.plants.map((c,i) => c.name + p.counts[i] + "株").join("，") + "，空" + p.empty + "格";
  return head +
    '<div class="plot-meta"><strong>' + e(r.plants.map(c => c.name).join(" ＋ ")) + '</strong><span>' +
    p.planted + ' 株 / ' + state.capacity + ' 格</span></div>' +
    '<div class="farm" role="img" aria-label="' + e(description) + '">' + farm + '</div>' +
    '<div class="legend">' + counts + (p.empty ? '<span class="free">空位 ×' + p.empty + '</span>' : "") + '</div>' +
    '<div class="balance-block"><p class="micro">' + caption + '</p><div class="balance-values">' +
    balanceValues(p.totals) + '</div>' + notice + '</div>' +
    '<p class="family-note ' + (missing.length ? 'warn' : '') + '">' + icon(missing.length ? "info" : "sprout") +
    e(family) + '</p>' + planNotes(r,reference).map(note=>'<p class="family-note warn">'+icon("info")+e(note)+'</p>').join("") + proofTable(r, p, reference) +
    '<button class="copy" data-act="copy">' + icon("copy") + '复制种植方案</button>';
}
function renderPlot() {
  el("plot-desktop").innerHTML = planHTML();
  if (sheet.open && modal==="plot") body.innerHTML = planHTML(true);
}
function refresh(resetPage=true) {
  if(resetPage) page=0;
  const oldId=selected?.id;
  filtered=filterRecipes(activeRecipes(),state);
  page=Math.max(0,Math.min(page,Math.ceil(filtered.length/PAGE_SIZE)-1));
  const shown=filtered.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE);
  selected=shown.find(r=>r.id===oldId) || shown[0] || null;
  controls();drawResults();renderPlot();saveState();
}
function closeButton() {return '<button type="button" class="icon-button" data-act="close" aria-label="关闭">'+icon("x")+'</button>';}
function dialogHeader(title) {return '<div class="dialog-header"><h2 id="sheet-title">'+e(title)+'</h2>'+closeButton()+'</div>';}
function openSheet(mode,markup) {
  modal=mode;sheet.dataset.mode=mode;body.innerHTML=markup;
  if(!sheet.open) sheet.showModal();
  sheet.scrollTop=0;
  if(mode==="seeds" || mode==="targets") el("seed-search").focus({preventScroll:true});
  else body.querySelector("button[data-act=close]")?.focus();
}
sheet.addEventListener("click",ev=>{if(ev.target===sheet) sheet.close();});
sheet.addEventListener("close",()=>{modal="";});
function targetChips(keys, action) {
  return keys.map(key => {
    const c = byKey.get(key);
    return '<button type="button" class="crop-chip" data-act="'+action+'" data-val="'+key+
      '" aria-label="移除'+e(c.name)+'">'+img(c)+e(c.name)+icon("x")+'</button>';
  }).join("");
}
function bulkButtons(group = "") {
  const label = group ? groupLabel(group) : "全部分组";
  return '<span class="bulk-buttons">' + [["all","全选"],["invert","反选"],["none","清空"]].map(([op,text])=>
    '<button type="button" class="text-button" data-act="bulk" data-group="'+e(group)+'" data-val="'+op+
    '" aria-label="'+e(label)+' · '+text+'">'+text+'</button>').join("")+'</span>';
}
function startPicker(required) {
  seedQuery = "";
  seedDraft = new Set(required ? state.targets : inScope().filter(c=>state.allowed.has(c.key)).map(c=>c.key));
  const intro = required
    ? "从已有种子中选 1～3 种，每条结果都会包含所选作物。留空则不限。"
    : "勾选原版种子会开启混种。搜索时，批量操作只影响匹配的种子。";
  const clear = '<button type="button" class="text-button" data-act="draft-clear">清空已选</button>';
  openSheet(required?"targets":"seeds",dialogHeader(required?"必须包含的作物":"选择我有的种子")+
    '<p class="dialog-intro">'+intro+'</p>'+
    '<div class="seed-toolbar"><label class="search">'+icon("search")+
    '<input id="seed-search" type="search" aria-label="查找种子" placeholder="搜作物、种子或模组"></label>'+
    (required?clear:bulkButtons())+'</div>'+
    (required?'<div id="draft-picked" class="chip-list"></div>':"")+
    '<div id="seed-grid" tabindex="0" aria-label="按模组选择作物"></div>'+
    '<div class="dialog-foot"><span id="draft-count" role="status"></span>'+
    '<button class="primary" data-act="picker-apply">应用筛选</button></div>');
  drawSeeds();
}
function visibleCrops() {
  const scope = modal==="targets" ? inScope().filter(c=>state.allowed.has(c.key)) : crops;
  return scope.filter(c=>cropMatch(c,seedQuery));
}
function drawSeeds() {
  const required = modal==="targets", matches=visibleCrops();
  el("seed-grid").innerHTML=groups.map((g,i)=>{
    const list=matches.filter(c=>c.faction===g);
    if (!list.length) return "";
    const cells=list.map(c=>'<label class="seed-item"><input type="checkbox" data-seed="'+c.key+'">'+
      img(c,required?"fruit":"seed")+'<span>'+e(c.name)+'<small>'+e(c.seed)+'</small></span></label>').join("");
    return '<section class="seed-group" aria-labelledby="group-'+i+'">'+
      '<header><h3 id="group-'+i+'">'+e(groupLabel(g))+'</h3><small class="group-count"></small>'+
      (required?"":bulkButtons(g))+'</header><div>'+cells+'</div></section>';
  }).join("") || '<p class="muted">'+(required?"没有匹配的可用作物。可以在「我有的种子」里增加种子。":"没有找到对应种子。")+'</p>';
  syncPicker();
}
function syncPicker() {
  const required = modal==="targets";
  const atLimit=required && seedDraft.size>=3;
  for (const box of el("seed-grid").querySelectorAll(".seed-group")) {
    const inputs=box.querySelectorAll("input[data-seed]");
    let count=0;
    for (const input of inputs) {
      input.checked=seedDraft.has(input.dataset.seed);
      input.disabled=atLimit && !input.checked;
      if (input.checked) count++;
    }
    box.querySelector(".group-count").textContent=count+" / "+inputs.length;
  }
  if (required) {
    el("draft-picked").innerHTML=targetChips([...seedDraft],"draft-remove");
    el("draft-picked").hidden=!seedDraft.size;
  }
  el("draft-count").textContent="已选 "+seedDraft.size+" / "+(required?3:crops.length)+" 种"+(atLimit?" · 已选满":"");
}
function applyPicker() {
  if (modal==="targets") state.targets=[...seedDraft];
  else {
    state.allowed=new Set(seedDraft);
    state.base=crops.some(c=>c.faction==="原版" && seedDraft.has(c.key));
  }
  const prev=state.targets.length;
  normalizeTargets(state);
  sheet.close();
  refresh();
  if (prev>state.targets.length) toast("已移除没有种子的必选作物");
}
function drawAtlas() {
  const query=el("atlas-search").value;
  const matches=crops.filter(c=>(atlasFaction==="全部" || (atlasFaction==="丰耘" ? isFengyun(c.faction) : c.faction===atlasFaction)) && cropMatch(c,query));
  el("atlas-groups").innerHTML=["全部","丰耘",...groups].map(g=>tag("atlas-group",g,shortGroup(g),atlasFaction===g)).join("");
  el("atlas-count").textContent=matches.length+" 种作物";
  el("cave-config").hidden=!matches.some(c=>c.faction==="深埋之下");
  const reference = currentReference();
  el("atlas-rule").hidden = !state.ws;
  el("atlas-rule").textContent = reference
    ? "本季参考" + reference.name + (isEstimate(reference)?"（推算值）":reference.calibrated?"（已校准）":"") + "，表中显示按 3/9 修正后的每株期望值。点开作物可对照原始养分。"
    : "尚未选择本季参考作物，当前显示原始养分。";
  el("atlas-list").innerHTML = matches.map(crop => {
    const values = nutrientBudget(crop.nutrients, reference);
    const columns = values.map(({expected}, i) =>
      '<span class="nutri-col"><small>' + nutrients[i] + '</small><b class="' +
      (expected > 0 ? 'gain' : 'loss') + '">' + exactValue(expected) + '</b></span>'
    ).join("");
    return '<button class="atlas-row" data-act="detail" data-val="' + crop.key + '" aria-label="查看' +
      e(crop.name) + '的种植资料"><span class="atlas-name">' + img(crop) + '<span><strong>' +
      e(crop.name) + (isEstimate(crop)?'<em class="estimate-mark">估</em>':'') + '</strong><small>' + e(crop.seed || crop.faction + "作物") + '</small></span></span>' +
      chips(crop.seasons) + columns + '<span class="water">' + icon("droplet") + e(crop.water) + '</span></button>';
  }).join("") || '<div class="empty">'+icon("search")+'<strong>没有找到作物</strong><p>可以试试种子名称，或切换上方分组。</p></div>';
}
function cropDetail(c) {
  const sourceLabel = c.faction === "原版" ? "原版配比表" : (isFengyun(c.faction) ? "丰耘" : c.faction) + "图鉴";
  const source='<a target="_blank" rel="noopener" href="'+e(c.sourceURL)+'">查看'+e(sourceLabel)+icon("external-link")+'</a>';
  const field=(title,value)=>'<div><dt>'+title+'</dt><dd>'+e(value)+'</dd></div>';
  const giant = c.giantDrops?.length
    ? '<details class="giant-detail"><summary>巨大化特殊掉落</summary><div>'+img(c,"giant")+'<ul>'+c.giantDrops.map(d=>'<li><span>'+e(d.name)+'</span><b>'+e(d.chance)+'</b></li>').join("")+'</ul></div></details>'
    : "";
  const reference = currentReference();
  const adjusted = reference ? '<p class="micro detail-net">为爽期望值 · 参考' + e(reference.name) +
    ' × 3/9</p><div class="balance-values">' +
    balanceValues(nutrientBudget(c.nutrients, reference).map(item => item.expected)) + '</div>' : "";
  openSheet("detail", dialogHeader(c.name) +
    '<div class="specimen"><div>' + img(c,"plant") + '</div><div><span class="faction">' +
    e(groupLabel(c.faction)) + '</span><h3>' + e(c.name) + '</h3>' +
    chips(c.seasons) + '</div></div><dl class="facts">' + field(c.seed===c.identifiedSeed?"种子":"未辨识种子",c.seed || "—") +
    field("需水量",c.water==="—"?"未核实":c.water) + field("家族需求","附近至少 " + familySize(c) + " 株同类（含自身）") +
    (c.randomSeed ? field("随机种子",c.randomSeed) : "") +
    (c.avoid ? field("种植间距",conflictText) : "") +
    (c.faction==="深埋之下" ? field("生长环境",caveText) : "") +
    (c.harvest?.length ? field("普通收获",c.harvest.join("、")) : "") +
    '</dl><p class="micro">每株每阶段的养分变化'+(isEstimate(c)?" · 轮作推算":c.calibrated?" · 已校准":"")+'</p><div class="balance-values">' +
    balanceValues(c.nutrients) + '</div>' + adjusted + giant +
    (c.faction==="深埋之下"?'<button class="data-link" data-act="calibrate">校准洞穴作物三肥</button>':"") +
    '<div class="detail-actions">' +
    source + '<button class="primary" data-act="look-up" data-val="' + c.key + '">查它的搭配</button></div>');
}
function openCalibration() {
  const rows = [...caveDefaults.keys()].map(key=>{
    const c = byKey.get(key);
    const inputs = nutrients.map((name,i)=>'<input type="number" step="1" min="-99" max="99" required aria-label="'+c.name+name+
      '" value="'+c.nutrients[i]+'">').join("");
    return '<fieldset class="net-row" data-key="'+key+'"><legend>'+img(c)+e(c.name)+
      '<small>'+(isEstimate(c)?"按轮作推算":c.calibrated?"已校准":"资料值")+'</small></legend>'+inputs+'</fieldset>';
  }).join("");
  openSheet("calibrate",dialogHeader("校准洞穴作物三肥")+
    '<p class="dialog-intro">月葱和珀蔗的收支方向已知，默认点数按三种洞穴作物等量轮作推算。可按游戏图鉴填写每株每阶段的原始点数，消耗填负数，回补填正数。</p>'+
    '<form id="net-form"><div class="net-head">'+nutrients.map(name=>'<span>'+name+'</span>').join("")+'</div>'+rows+
    '<p class="dialog-intro" id="net-error" role="status">校准仅保存在当前浏览器，同时用于普通搭配和为爽计算。</p>'+
    '<div class="dialog-foot"><button class="text-button" type="button" data-act="net-reset">恢复默认值</button>'+
    '<button class="primary" type="submit">保存并重算</button></div></form>');
}
document.addEventListener("submit", event=>{
  if (event.target.id!=="net-form") return;
  event.preventDefault();
  const edits = {};
  for (const row of event.target.querySelectorAll("[data-key]")) {
    const key = row.dataset.key;
    const values = [...row.querySelectorAll("input")].map(input=>input.valueAsNumber);
    if (!validNet(values)) {
      el("net-error").textContent=byKey.get(key).name+"的三项要有消耗和回补，合计为 0。";
      return;
    }
    if (values.some((n,i)=>n!==caveDefaults.get(key)[i])) edits[key]=values;
  }
  let saved=true;
  try { localStorage.setItem(calibrationKey,JSON.stringify(edits)); } catch {saved=false;}
  for (const [key,defaults] of caveDefaults) {
    Object.assign(byKey.get(key), {nutrients:edits[key] || defaults,calibrated:!!edits[key]});
  }
  recipes=buildRecipes(crops);
  lastReference=null;
  sheet.close();refresh();
  if (location.hash==="#atlas") drawAtlas();
  toast(saved?"已按当前三肥重新计算":"已重算，当前浏览器无法保存");
});
function help() {
  openSheet("help",dialogHeader("使用说明")+'<div class="help-text"><h3>手上有种子，怎么配？</h3><p>先在「我有的种子」里按模组全选、反选或清空，再用「必须包含」指定 1～3 种作物。每条结果都会包含所有必选作物。想看两个指定作物的双种配比，可点「两种」。想对半种，点「1∶1」。多选季节会保留在每个所选季节都适宜的组合。</p><h3>一块地种几株？</h3><p>点任意搭配查看九格田或十格田。工具枚举一块田能放下的两种、三种最简整数比，取能种下的最大整倍数，余下的坑留空。默认按三肥净变化分别为零筛选，并要求至少有一个共同的适种季节。</p><h3>开启为爽而虐后怎么算？</h3><p>在游戏里检查或装备高级耕作先驱帽，选择显示的本季参考作物。参考列表包含丰耘秘境、棱镜、能力勋章和原版作物。即使没有对应种子、作物不应季或关闭了原版混种，也能选作参考。换季后重新查看帽子并选择。</p><p>每阶段期望净变化等于原始合计加上参考作物养分 × 3/9 × 实种株数。每株各自概率取整。选「期望配平」查新比例，选「原配比对照」看老种法平均缺多少肥。多选季节只筛共同应季，按当前选定的一种参考作物核算。</p><h3>想种巨型作物</h3><p>使用已知作物的专属种子，地里先留足养分与水分。同类数量包含自身，包果附近至少要有 9 株，其他收录作物至少 4 株。按生长阶段照料并及时清杂草。丰耘的阵营随机种子长出的第一轮无法巨大化。此表用于普通农田，丰沃农圃另有规则。</p><h3>数据与图像</h3><p>共 38 种作物，含丰耘 16 种、棱镜 1 种、勋章 2 种、双极 2 种、深埋之下 3 种、原版 14 种。选中原版种子会开启混种，也可只留原版。</p><p>深埋的春、秋分别对应洞穴丰沃季、稳定季。月葱、珀蔗的三肥方向参考洞穴作物轮作表，点数按与发光浆果等量轮作推算。图鉴内可以校准。需水未核实的作物显示为「—」。</p><div class="source-links"><a href="https://nnqq.com.cn/fymj" target="_blank" rel="noopener">丰耘秘境图鉴</a><a href="https://qineko.wiki/legion/#farm_plant_pineananas" target="_blank" rel="noopener">棱镜 · 松萝树</a><a href="https://qineko.wiki/fm/#medal_gift_fruit" target="_blank" rel="noopener">能力勋章 · 包果</a><a href="https://qineko.wiki/fm/#immortal_fruit_seed" target="_blank" rel="noopener">能力勋章 · 不朽种子</a><a href="https://qineko.wiki/150/#farm_plant_vh_frostflower" target="_blank" rel="noopener">双极 · 霜脂花</a><a href="https://qineko.wiki/150/#farm_plant_vh_hundredlotus" target="_blank" rel="noopener">双极 · 百目莲</a><a href="https://qineko.wiki/smzx/#seeds_ancient" target="_blank" rel="noopener">深埋之下</a><a href="https://dontstarvetogethermods.wiki.gg/wiki/Beneath_the_World_Below/Fossilized_Seed" target="_blank" rel="noopener">洞穴轮作表</a><a href="https://dontstarvetogethermods.wiki.gg/wiki/Beneath_the_World_Below/Glow_Berry_Plant" target="_blank" rel="noopener">发光浆果植株</a><a href="https://hzhangxyz.github.io/dst-farming/" target="_blank" rel="noopener">原版耕种配比表</a><a href="https://qineko.wiki/ws-rebuild/" target="_blank" rel="noopener">为爽季节养分</a><a href="https://qineko.wiki/harvest/" target="_blank" rel="noopener">种植与巨大化</a><a href="https://glurak.github.io/SimpleDSTFarmPlanner/" target="_blank" rel="noopener">原版作物图标</a></div></div>');
}
let toastTimer=0;
function toast(message) {
  const node=el("toast");node.textContent=message;node.classList.add("visible");
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>node.classList.remove("visible"),2200);
}
async function copyPlan() {
  if(!selected) return;
  const reference = currentReference();
  const r = selected, p = planTile(r, state.capacity, reference);
  const text=["饥荒联机版种植方案", "适宜季节 "+r.seasons.join("、"),recipeLabel(r),
    "每块"+state.capacity+"格田："+r.plants.map((c,i)=>c.name+" "+p.counts[i]+" 株").join("，")+"，留空 "+p.empty+" 格。",
    familyAdvice(p),
    ...planNotes(r,reference),
    ...(reference ? [
      "为爽而虐 3/9 · 本季参考作物 " + reference.name + (state.compare ? "（原配比对照）" : ""),
      "每阶段期望净变化 " + nutrients.map((name, i) => name + " " + exactValue(p.totals[i])).join("，") + "。",
      seasonalAdvice(p),
      "每株按概率取整，换季后请重新确认参考作物。"
    ] : ["每阶段催长剂、堆肥、粪肥净变化均为 0。"])
  ].join("\n");
  try {
    await navigator.clipboard.writeText(text);
    if (modal === "plot" && sheet.open) {
      const button = body.querySelector('[data-act="copy"]');
      button.innerHTML = icon("check") + "已复制种植方案";
      button.setAttribute("aria-live", "polite");
    } else toast("已复制种植方案");
  }
  catch {
    openSheet("copy",dialogHeader("复制种植方案")+'<p class="dialog-intro">可长按或全选下方文字复制。</p><textarea id="copy-text" readonly rows="6" aria-label="种植方案"></textarea>');
    el("copy-text").value=text;el("copy-text").select();
  }
}
function route() {
  const atlas=location.hash==="#atlas";
  el("atlas-view").hidden=!atlas;el("planner-view").hidden=atlas;
  el("page-title").textContent=atlas?"作物图鉴":"作物种植表";
  el("hero-sub").textContent=atlas?"查种子、应季和三肥，点开作物看搭配。":"按季节和种子查搭配，支持 38 种作物。";
  document.title=el("page-title").textContent+" · 丰耘秘境";
  el(atlas?"nav-planner":"nav-atlas").removeAttribute("aria-current");
  el(atlas?"nav-atlas":"nav-planner").setAttribute("aria-current","page");
  if(atlas) drawAtlas();
}
function reset() {
  state=fresh();selected=null;refresh();
}
document.addEventListener("click",ev=>{
  const button=ev.target.closest("button[data-act]");if(!button || button.disabled) return;
  const act=button.dataset.act, value=button.dataset.val || "";
  if (act === "pick-reference") {
    el("ws-reference").focus();
    return;
  }
  if (act === "ws-view") {
    state.compare = value === "compare";
    refresh();
    el("ws-modes").querySelector('[data-on="true"]')?.focus({preventScroll:true});
    return;
  }
  if(act==="close") {sheet.close();return;}
  if(act==="help") {help();return;}
  if(act==="calibrate") {openCalibration();return;}
  if(act==="net-reset") {
    for (const row of el("net-form").querySelectorAll("[data-key]")) {
      row.querySelectorAll("input").forEach((input,i)=>input.value=caveDefaults.get(row.dataset.key)[i]);
    }
    el("net-error").textContent="已填入默认值，点「保存并重算」后生效。";
    return;
  }
  if(act==="seeds" || act==="targets") {startPicker(act==="targets");return;}
  if(act==="remove-target" || act==="clear-targets") {
    state.targets=state.targets.filter(k=>act==="remove-target" && k!==value);
    refresh();return;
  }
  if(act==="draft-clear" || act==="draft-remove") {
    if(act==="draft-clear") seedDraft.clear(); else seedDraft.delete(value);
    syncPicker();return;
  }
  if(act==="bulk" && modal==="seeds") {
    const group=button.dataset.group;
    const keys=visibleCrops().filter(c=>!group || c.faction===group).map(c=>c.key);
    updateGroup(seedDraft,keys,value);
    syncPicker();return;
  }
  if(act==="picker-apply") {applyPicker();return;}
  if(act==="atlas-group") {atlasFaction=value;drawAtlas();el("atlas-groups").querySelector('[data-val="'+value+'"]')?.focus({preventScroll:true});return;}
  if(act==="detail") {cropDetail(byKey.get(value));return;}
  if(act==="look-up") {
    const crop=byKey.get(value);if(!crop)return;
    state.targets=[value];state.seasons=[];state.kind=0;state.allowed.add(value);
    if(crop.faction==="原版") state.base=true;
    sheet.close();location.hash="planner";refresh();el("target-select").focus({preventScroll:true});return;
  }
  if(act==="copy") {void copyPlan();return;}
  if(act==="reset") {reset();return;}
  if(act==="recipe") {
    selected=filtered.find(r=>r.id===value) || selected;
    el("results-list").querySelectorAll(".combo-row").forEach(row=>{
      const on=row.dataset.val===selected?.id;row.dataset.selected=String(on);row.setAttribute("aria-pressed",String(on));
    });renderPlot();
    if(mobile.matches) openSheet("plot",planHTML(true));return;
  }
  if(act==="page") {page+=Number(value);refresh(false);el("results-list").querySelector(".combo-row")?.focus({preventScroll:true});return;}
  if(act==="season") {
    state.seasons=value?seasons.filter(s=>s===value?!state.seasons.includes(s):state.seasons.includes(s)):[];
  } else if(act==="pair") {state.seasons=seasons.filter(s=>value.includes(s));}
  else if(act==="kind") {state.kind=Number(value);}
  else return;
  refresh();
  document.querySelector('[data-act="'+act+'"][data-val="'+value+'"]')?.focus({preventScroll:true});
});
document.addEventListener("change",ev=>{
  const t=ev.target;
  if (t.id === "ws-enabled") {
    state.ws = t.checked;
    state.compare = false;
    refresh();
    return;
  }
  if (t.id === "ws-reference") {
    state.referenceKey = t.value;
    if (!state.referenceKey) state.compare = false;
    refresh();
    return;
  }
  if(t.id==="include-base"){
    state.base=t.checked;
    const baseCrops=crops.filter(c=>c.faction==="原版");
    if (state.base && !baseCrops.some(c=>state.allowed.has(c.key))) {
      baseCrops.forEach(c=>state.allowed.add(c.key));
    }
    normalizeTargets(state);
    refresh();return;
  }
  if(t.hasAttribute("data-capacity")){
    state.capacity=Number(t.value)===10?10:9;refresh(false);
    if(sheet.open && modal==="plot") body.querySelector("[data-capacity]")?.focus({preventScroll:true});
    return;
  }
  if(t.hasAttribute("data-seed")){
    if (!t.checked) seedDraft.delete(t.dataset.seed);
    else if(modal!=="targets" || seedDraft.size<3) seedDraft.add(t.dataset.seed);
    syncPicker();
  }
});
document.addEventListener("input",ev=>{
  if(ev.target.id==="atlas-search") drawAtlas();
  if(ev.target.id==="seed-search"){seedQuery=ev.target.value;el("seed-grid").scrollTop=0;drawSeeds();}
});
window.addEventListener("hashchange",route);
refresh();route();
