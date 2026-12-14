# Inverse Problem Approach for Non-Perturbative QCD

兰州大学非微扰 QCD 逆问题方法研究展示网站（纯静态架构，支持本地双击 `index.html` 离线浏览及 GitHub Pages 直接部署）。

## 站点结构

- `index.html`：研究主页，系统介绍理论基础（Foundation, `arXiv:2211.13753`）、物理应用（Applications, `arXiv:2610.40111`）及三项拓展工作（`arXiv:2506.16689`、`arXiv:2607.21952`、`arXiv:2612.03280`），并内置本地 KaTeX 公式渲染与图集灯箱。
- `code-lab.html`：**三粒子 N+2 谱函数工作台（Workbench A）**，基于 `code/n2-solver.js` 实时 IEEE 754 `float64` 求解器提供 7 维物理与正则化参数各 7 档位联动调节（$7^7 = 823,543$ 组联合状态），并包含 OPE 收敛阶梯、夸克–强子对偶破缺、稠密 $\alpha$/QOC 与线性谱权分解分析（`code/data/n2-matlab-extensions.js`）。
- `pion-bft.html`：**Pion BFT 研究工作台（Workbench B）**，覆盖 16 项物理与数值参数的 108 档预计算扫描（`research-data/pion-bft-core.js` 与 16 组按需加载 `research-data/parameters/*/charts.js`）、谱函数与正则化诊断、全局敏感度分析及 3 组二维联合响应面。
- `sci-plot.js`：统一 SCI 出版级绘图模块，支持 APS（Serif）/ EPJC（Sans）排版预设与 SVG、600 DPI PNG、CSV 导出。

## 本地运行与部署

- **本地离线浏览**：直接双击打开 `index.html` 即可正常使用主页与两个数值工作台（全部脚本、KaTeX、Plotly 与数据均本地化打包）。
- **本地静态服务**：在根目录运行 `python -m http.server 8000` 并访问 `http://127.0.0.1:8000/`。
- **GitHub Pages**：推送至 `main` 分支后，由 `.github/workflows/pages.yml` 与 `.github/workflows/validate.yml` 自动校验并部署。
