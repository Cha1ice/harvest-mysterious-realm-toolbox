# 丰耘工具箱 · Harvest Mysterious Realm Toolbox
独立玩家工具，非模组官方产品。采用纯静态 HTML、CSS、JavaScript，GitHub Pages 免费托管，无账号登录、后端或数据库。

- [主页](https://cha1ice.github.io/harvest-mysterious-realm-toolbox/)
- [种植计算器](https://cha1ice.github.io/harvest-mysterious-realm-toolbox/crop/)
- [料理与调味计算器](https://cha1ice.github.io/harvest-mysterious-realm-toolbox/recipe/)

## 目录与维护

| 路径 | 用途 |
| --- | --- |
| `index.html`、`assets/` | 统一首页、共享导航与视觉样式 |
| `crop/index.html`、`crop/style.css` | 原种植界面 |
| `crop/crops.mjs` | 38种作物数据（丰耘16、原版14、棱镜1、勋章2、双极2、深埋3） |
| `crop/planner.mjs`、`crop/app.mjs` | 原版计算与交互逻辑，保留为爽3/9独立模式、多个目标及种子分类 |
| `crop/assets/` | 原项目本地资源 |
| `recipe/index.html` | 独立料理计算器：内嵌20道料理与16调味的数据、图标、计算逻辑、样式 |
| `tests/crop.test.mjs` | 原种植项目6项回归测试（仅调整路径） |

更新作物数据时直接修改 `crop/crops.mjs`；更新算法谨慎修改 `crop/planner.mjs`，运行 `node --test tests/crop.test.mjs`。
更新料理数据时修改 `recipe/index.html` 中的 `<script type="application/json" id="data">`，保存为UTF-8；修改交互逻辑在紧随其后的脚本中。食物三维有丰耘基础与破晓示例模式，芦荟受击回血、山楂酱吸收及跨模组优先级有未验证边界。
不需要安装依赖。可在根目录运行 `python -m http.server 8000` 后打开本地网址测试；种植ES Module需HTTP环境，料理HTML可单独离线打开（导航链接除外）。将改动提交到main分支后，Pages自动更新。建议先本地测试再提交。

## 数据与素材
- [丰耘团队公开图鉴](https://wherethemoon.github.io/Introductory-page/) 与 [图鉴文字数据](https://raw.githubusercontent.com/wherethemoon/Introductory-page/main/fengyun_popups.js)：椰汁甜味度1、水果度1。
- [丰耘秘境工坊](https://steamcommunity.com/sharedfiles/filedetails/?id=3609964985)：官方英文名称 Harvest Mysterious Realm。
- [QiNeko Wiki](https://qineko.wiki/harvest/) 与各模组/原版图鉴：配方和作物资料，详细出处保留在两个计算器内。
- 配方与实际游戏版本可能不同，椰汁替代是图鉴规则推导，不宣称取得丰耘模组全部Lua或已在整合包实际验锅。蜂蜜类具体精华制作材料不可按甜味标签替换。
- 游戏及模组的名称、图标与素材权利归各自创作者所有；引用用于工具内识别，不附带任何完整模组源码，不对这些素材另行授权。原项目中的估算数据和校准功能保持原样。
- 收藏、筛选和校准保存在使用者浏览器本地，网页没有服务器端数据收集或登录功能。

首次整合保留原种植项目计算文件和作物数据；仅添加跨模块导航与统一首页。料理模块沿用已完成的HTML，调整公开站点措辞和默认浅色主题，保留原有计算。
