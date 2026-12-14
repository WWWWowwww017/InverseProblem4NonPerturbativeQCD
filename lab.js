(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const $$ = (selector) => [...document.querySelectorAll(selector)];
  const translate = (zh, en) => (document.body.dataset.language === "en" ? en : zh);
  const finite = (value) => Number.isFinite(value);

  const PARAM_DEFS = [
    { key: "m_pi", scanName: "m_pi_scan", inputId: "range-m-pi", outputId: "value-m-pi", minId: "min-m-pi", maxId: "max-m-pi", levelsId: "levels-m-pi", baseline: 0.14, decimals: 3, unit: "GeV", log: false },
    { key: "m_rho", scanName: "m_rho_scan", inputId: "range-m-rho", outputId: "value-m-rho", minId: "min-m-rho", maxId: "max-m-rho", levelsId: "levels-m-rho", baseline: 0.775, decimals: 3, unit: "GeV", log: false },
    { key: "Gamma_rho", scanName: "Gamma_rho_scan", inputId: "range-Gamma-rho", outputId: "value-Gamma-rho", minId: "min-Gamma-rho", maxId: "max-Gamma-rho", levelsId: "levels-Gamma-rho", baseline: 0.149, decimals: 3, unit: "GeV", log: false },
    { key: "M_a1", scanName: "M_a1_scan", inputId: "range-M-a1", outputId: "value-M-a1", minId: "min-M-a1", maxId: "max-M-a1", levelsId: "levels-M-a1", baseline: 1.202, decimals: 3, unit: "GeV", log: false },
    { key: "Gamma_a1", scanName: "Gamma_a1_scan", inputId: "range-Gamma-a1", outputId: "value-Gamma-a1", minId: "min-Gamma-a1", maxId: "max-Gamma-a1", levelsId: "levels-Gamma-a1", baseline: 0.422, decimals: 3, unit: "GeV", log: false },
    { key: "alpha", scanName: "alpha_scan", inputId: "range-alpha", outputId: "value-alpha", minId: "min-alpha", maxId: "max-alpha", levelsId: "levels-alpha", baseline: null, decimals: 0, unit: "", log: true },
    { key: "Lambda", scanName: "Lambda_scan", inputId: "range-Lambda", outputId: "value-Lambda", minId: "min-Lambda", maxId: "max-Lambda", levelsId: "levels-Lambda", baseline: 6.0, decimals: 1, unit: "GeV²", log: false },
  ];

  const VIEW_DEFS = [
    { key: "pion", chartId: "chart-pion", statusId: "status-pion" },
    { key: "rho", chartId: "chart-rho", statusId: "status-rho" },
    { key: "a1", chartId: "chart-a1", statusId: "status-a1" },
  ];

  const n2Solver = window.QCD_N2_SOLVER || null;
  const extData = window.QCD_N2_EXTENSIONS || null;
  const recordsByParameter = new Map();
  const baselineIndices = new Map();
  const selectedIndices = new Map();
  let baselineMaterialized = null;
  let currentRecord = null;
  let showBaselineOverlay = true;
  let renderedExtTabs = new Set();
  let pendingRenderFrame = null;

  const SUP_MAP = { "-": "⁻", "+": "", "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹" };
  function toSuperscript(text) {
    return String(text).split("").map((ch) => (ch in SUP_MAP ? SUP_MAP[ch] : ch)).join("");
  }

  function formatAlpha(value) {
    if (!finite(value) || value <= 0) return "--";
    const [coefficient, exponent] = Number(value).toExponential(2).split("e");
    return `${coefficient} × 10${toSuperscript(Number(exponent))}`;
  }

  function formatAlphaHtml(value) {
    if (!finite(value) || value <= 0) return "--";
    const [coefficient, exponent] = Number(value).toExponential(2).split("e");
    return `${coefficient}×10<sup>${Number(exponent)}</sup>`;
  }

  function formatLambdaShort(value) {
    if (!finite(value)) return "--";
    return Math.abs(value - Math.round(value)) < 1e-9 ? String(Math.round(value)) : Number(value).toFixed(1);
  }

  function formatValue(definition, value, withUnit = true) {
    if (!finite(value)) return "--";
    if (definition.key === "alpha") return formatAlpha(value);
    const text = Number(value).toFixed(definition.decimals);
    return withUnit && definition.unit ? `${text} ${definition.unit}` : text;
  }

  function trapz(x, y) {
    let sum = 0;
    for (let i = 1; i < x.length; i += 1) {
      sum += 0.5 * (y[i] + y[i - 1]) * (x[i] - x[i - 1]);
    }
    return sum;
  }

  function computeQhdPct(x, rhoTotal, rhoOpe) {
    const xs = [];
    const d2 = [];
    const o2 = [];
    for (let i = 0; i < x.length; i += 1) {
      if (x[i] >= 5.0) {
        xs.push(x[i]);
        const diff = rhoTotal[i] - rhoOpe[i];
        d2.push(diff * diff);
        o2.push(rhoOpe[i] * rhoOpe[i]);
      }
    }
    if (xs.length < 2) return null;
    const num = Math.sqrt(Math.max(trapz(xs, d2), 0));
    const den = Math.sqrt(Math.max(trapz(xs, o2), 1e-30));
    return (100 * num) / den;
  }

  function setStatus(id, message, kind = "ready") {
    const node = $(id);
    if (!node) return;
    node.textContent = message;
    node.dataset.kind = kind;
  }

  function showNotice(message) {
    const notice = $("lab-notice");
    if (!notice) return;
    notice.textContent = message;
    clearTimeout(showNotice._timer);
    showNotice._timer = setTimeout(() => { notice.textContent = ""; }, 2600);
  }

  function showError(error) {
    const message = error instanceof Error ? error.message : String(error);
    showNotice(translate(`工作台加载失败：${message}`, `Workbench failed to load: ${message}`));
    $$(".lab-plot-status").forEach((node) => setStatus(node.id, message, "error"));
    const workspace = document.querySelector(".lab-particle-stack");
    if (workspace) workspace.setAttribute("aria-busy", "false");
  }

  function nearestIndex(records, target, log = false) {
    if (!records.length) return 0;
    return records.reduce((best, record, index) => {
      const value = Number(record.scan.value);
      const distance = log ? Math.abs(Math.log(value / target)) : Math.abs(value - target);
      const bestValue = Number(records[best].scan.value);
      const bestDistance = log ? Math.abs(Math.log(bestValue / target)) : Math.abs(bestValue - target);
      return distance < bestDistance ? index : best;
    }, 0);
  }

  function parameterTarget(definition) {
    if (definition.key === "alpha") return Number(n2Solver.method?.quasi_optimal_alpha ?? definition.baseline ?? 0);
    return definition.baseline;
  }

  function recordsFor(definition) {
    const scan = n2Solver?.scans?.[definition.key];
    return (scan?.values || []).map((value, index) => ({
      scan: {
        name: `${definition.key}_scan`,
        parameter: definition.key,
        symbol: definition.key,
        unit: definition.unit,
        value: Number(value),
        index,
        scan_count: scan.values.length,
      },
    }));
  }

  function combinationKey() {
    return PARAM_DEFS.map((definition) => `${definition.key}=${Number(selectedIndices.get(definition.key))}`).join("|");
  }

  function currentDataset() {
    if (!n2Solver) return null;
    return n2Solver.solveByIndices(Object.fromEntries(selectedIndices));
  }

  function clearPlots() {
    for (const view of VIEW_DEFS) {
      const node = $(view.chartId);
      if (node && window.Plotly?.purge) window.Plotly.purge(node);
      setStatus(view.statusId, translate("该参数组合计算失败。", "Failed to compute solution for this parameter combination."), "error");
    }
  }

  function validateDataset(dataset) {
    if (!dataset?.grid?.s?.length) throw new Error("missing spectrum grid");
    const keys = ["total", "continuum", "resonance", "perturbative_reference", "rho_pi_kernel", "a1_lineshape"];
    for (const key of keys) {
      if (!Array.isArray(dataset.spectrum?.[key]) || dataset.spectrum[key].length !== dataset.grid.s.length) {
        throw new Error(`${dataset.dataset_id || "dataset"}: invalid ${key} array`);
      }
      if (dataset.spectrum[key].some((value) => !finite(Number(value)))) throw new Error(`${dataset.dataset_id}: non-finite ${key}`);
    }
    return dataset;
  }

  function isBaselineSelected() {
    return PARAM_DEFS.every((def) => selectedIndices.get(def.key) === baselineIndices.get(def.key));
  }

  function parameterStatus() {
    return n2Solver
      ? ""
      : translate("N+2 数值求解器未加载。", "N+2 numerical solver is unavailable.");
  }

  function updateControls() {
    for (const definition of PARAM_DEFS) {
      const records = recordsByParameter.get(definition.key) || [];
      const input = $(definition.inputId);
      const output = $(definition.outputId);
      const index = selectedIndices.get(definition.key) ?? 0;
      if (!input || !records.length) continue;
      input.max = String(records.length - 1);
      input.value = String(index);
      input.setAttribute("aria-valuetext", formatValue(definition, Number(records[index].scan.value)));
      output.textContent = formatValue(definition, Number(records[index].scan.value));
      $(definition.minId).textContent = formatValue(definition, Number(records[0].scan.value), false);
      $(definition.maxId).textContent = formatValue(definition, Number(records[records.length - 1].scan.value), false);
      $(definition.levelsId).textContent = translate(`第 ${index + 1} / ${records.length} 档`, `Level ${index + 1} / ${records.length}`);
    }
    const note = $("lab-constraint-note");
    if (note) {
      const msg = parameterStatus();
      note.textContent = msg;
      note.hidden = !msg;
    }
  }

  function updateKpis(dataset) {
    const fpi = Number(dataset.diagnostics.f_pi_MeV);
    const fa1 = Number(dataset.diagnostics.f_a1_MeV);
    const baseFpi = Number(baselineMaterialized.diagnostics.f_pi_MeV);
    const baseFa1 = Number(baselineMaterialized.diagnostics.f_a1_MeV);
    const dFpi = fpi - baseFpi;
    const dFa1 = fa1 - baseFa1;

    $("kpi-fpi").textContent = `${fpi.toFixed(2)} MeV`;
    $("kpi-fpi-delta").textContent = Math.abs(dFpi) < 5e-3
      ? translate("基线值 (Δ = 0.00 MeV)", "Baseline (Δ = 0.00 MeV)")
      : translate(`${dFpi >= 0 ? "+" : ""}${dFpi.toFixed(2)} MeV（较基线）`, `${dFpi >= 0 ? "+" : ""}${dFpi.toFixed(2)} MeV vs. baseline`);

    $("kpi-fa1").textContent = `${fa1.toFixed(2)} MeV`;
    $("kpi-fa1-delta").textContent = Math.abs(dFa1) < 5e-3
      ? translate("基线值 (Δ = 0.00 MeV)", "Baseline (Δ = 0.00 MeV)")
      : translate(`${dFa1 >= 0 ? "+" : ""}${dFa1.toFixed(2)} MeV（较基线）`, `${dFa1 >= 0 ? "+" : ""}${dFa1.toFixed(2)} MeV vs. baseline`);

    const qhd = computeQhdPct(dataset.grid.s, dataset.spectrum.total, dataset.spectrum.perturbative_reference);
    const lamVal = Number(dataset.parameter_values?.Lambda ?? dataset.grid.s[dataset.grid.s.length - 1]);
    $("kpi-qhd").textContent = qhd === null ? "—" : `${qhd.toFixed(2)} %`;
    const qhdSub = $("kpi-qhd-sub");
    if (qhdSub) {
      qhdSub.textContent = qhd === null
        ? translate("需 Λ > 5 GeV² 区间", "Requires Λ > 5 GeV²")
        : translate(`L² 相对偏差 [5, ${formatLambdaShort(lamVal)} GeV²]`, `L² relative norm over [5, ${formatLambdaShort(lamVal)} GeV²]`);
    }

    const contInt = trapz(dataset.grid.s, dataset.spectrum.continuum);
    $("kpi-cont").textContent = `${contInt.toFixed(4)} GeV²`;
    const bc = Math.abs(Number(dataset.diagnostics.boundary_total_minus_ope ?? 0));
    $("kpi-bc").textContent = bc < 1e-16
      ? translate("边界匹配残差 < 10⁻¹⁶", "BC residual < 10⁻¹⁶")
      : translate(`边界匹配残差 ${bc.toExponential(1)}`, `BC residual ${bc.toExponential(1)}`);
  }

  function renderPion(dataset) {
    const P = window.SciPlot;
    const x = dataset.grid.s;
    const sp = dataset.spectrum;
    const pole = Number(dataset.pion_pole.mass_squared_GeV2);
    const threshold = (3 * Number(dataset.pion_pole.mass_GeV)) ** 2;
    const traces = [
      P.lineTrace(x, sp.total, translate("总谱 <i>ρ</i>(<i>s</i>)", "Total <i>ρ</i>(<i>s</i>)"), P.PALETTE.blue, { width: 2.3 }),
      P.lineTrace(x, sp.continuum, translate("连续谱 <i>ρ</i><sup>c</sup>(<i>s</i>)", "Continuum <i>ρ</i><sup>c</sup>(<i>s</i>)"), P.PALETTE.green, { width: 1.9, dash: "longdash" }),
      P.lineTrace(x, sp.perturbative_reference, translate("微扰 <i>ρ</i><sup>OPE</sup>(<i>s</i>)", "Pert. <i>ρ</i><sup>OPE</sup>(<i>s</i>)"), P.PALETTE.black, { width: 1.6, dash: "dashdot" }),
    ];
    if (showBaselineOverlay && !isBaselineSelected() && baselineMaterialized) {
      traces.push(
        P.lineTrace(
          baselineMaterialized.grid.s,
          baselineMaterialized.spectrum.total,
          translate("基线总谱", "Baseline total"),
          P.PALETTE.slate,
          { width: 1.35, dash: "dot" }
        )
      );
    }

    const hasOverlay = showBaselineOverlay && !isBaselineSelected() && baselineMaterialized;
    const xMax = Math.max(
      x[x.length - 1],
      hasOverlay ? baselineMaterialized.grid.s[baselineMaterialized.grid.s.length - 1] : 0
    );
    const xMin = -Math.max(0.24, xMax * 0.042);
    const yAll = traces.flatMap((t) => t.y);
    const yRange = P.autoRange(yAll, { includeZero: true, padBottom: 0.08, padTop: 0.20 });
    const shapes = [
      P.horizontalZeroLine(),
      P.verticalMarker(pole, P.PALETTE.blue, "solid", 2.0),
      P.verticalMarker(threshold, P.PALETTE.amber, "dot", 1.2),
    ];
    const lamShort = formatLambdaShort(Number(dataset.parameter_values?.Lambda ?? x[x.length - 1]));
    const insetText = [
      `<i>f</i><sub>π</sub> = ${Number(dataset.diagnostics.f_pi_MeV).toFixed(2)} MeV`,
      `<i>f</i><sub><i>a</i><sub>1</sub></sub> = ${Number(dataset.diagnostics.f_a1_MeV).toFixed(2)} MeV`,
      `<i>α</i> = ${formatAlphaHtml(Number(dataset.diagnostics.alpha))}, Λ = ${lamShort} GeV<sup>2</sup>`,
    ].join("<br>");

    const annotations = [
      P.annotationBox(insetText, 0.45, 0.96, { xanchor: "left", yanchor: "top" }),
      P.annotationBox("<i>π</i>", pole - xMax * 0.008, yRange[1] * 0.92, {
        xref: "x", yref: "y", xanchor: "right", yanchor: "top",
        bgcolor: "rgba(255,255,255,0.92)", bordercolor: P.PALETTE.blue, borderwidth: 0.7, borderpad: 2,
        color: P.PALETTE.blue, fontSize: 13,
      }),
      P.annotationBox("<i>s</i><sub>th</sub>", threshold + xMax * 0.010, yRange[1] * 0.92, {
        xref: "x", yref: "y", xanchor: "left", yanchor: "top",
        bgcolor: "rgba(255,255,255,0.88)", bordercolor: "rgba(0,0,0,0)", borderwidth: 0, borderpad: 1,
        color: P.PALETTE.amber, fontSize: 12,
      }),
    ];

    const layout = P.createLayout({
      xTitle: "<i>s</i> (GeV<sup>2</sup>)",
      yTitle: "<i>ρ</i>(<i>s</i>)",
      xAxis: { range: [xMin, xMax * 1.015] },
      yAxis: { range: yRange },
      shapes,
      annotations,
    });
    return P.render("chart-pion", traces, layout);
  }

  function renderRho(dataset) {
    const P = window.SciPlot;
    const x = dataset.grid.s;
    const kernel = dataset.spectrum.rho_pi_kernel;
    const threshold = (3 * Number(dataset.pion_pole.mass_GeV)) ** 2;
    const traces = [
      P.lineTrace(x, kernel, translate("<i>ρπ</i> 相空间核 <i>h</i><sub><i>ρπ</i></sub>(<i>s</i>)", "<i>ρπ</i> phase-space kernel <i>h</i><sub><i>ρπ</i></sub>(<i>s</i>)"), P.PALETTE.red, { width: 2.2 }),
    ];
    const hasOverlay = showBaselineOverlay && !isBaselineSelected() && baselineMaterialized;
    if (hasOverlay) {
      traces.push(
        P.lineTrace(
          baselineMaterialized.grid.s,
          baselineMaterialized.spectrum.rho_pi_kernel,
          translate("基线 <i>h</i><sub><i>ρπ</i></sub>(<i>s</i>)", "Baseline <i>h</i><sub><i>ρπ</i></sub>(<i>s</i>)"),
          P.PALETTE.slate,
          { width: 1.4, dash: "dot" }
        )
      );
    }
    const xMax = Math.max(
      x[x.length - 1],
      hasOverlay ? baselineMaterialized.grid.s[baselineMaterialized.grid.s.length - 1] : 0
    );
    const layout = P.createLayout({
      xTitle: "<i>s</i> (GeV<sup>2</sup>)",
      yTitle: "<i>h</i><sub><i>ρπ</i></sub>(<i>s</i>)",
      xAxis: { range: [0, xMax * 1.015] },
      yAxis: { range: P.autoRange(traces.flatMap((t) => t.y), { includeZero: true, padTop: 0.12 }) },
      legend: { x: 0.04, y: 0.96, xanchor: "left" },
      shapes: [P.verticalMarker(threshold, P.PALETTE.amber, "dot", 1.25)],
    });
    return P.render("chart-rho", traces, layout);
  }

  function renderA1(dataset) {
    const P = window.SciPlot;
    const x = dataset.grid.s;
    const sp = dataset.spectrum;
    const traces = [
      P.lineTrace(x, sp.total, translate("总谱 <i>ρ</i>(<i>s</i>)", "Total <i>ρ</i>(<i>s</i>)"), P.PALETTE.blue, { width: 2.3 }),
      P.lineTrace(x, sp.resonance, translate("<i>a</i><sub>1</sub>(1260) 共振", "<i>a</i><sub>1</sub>(1260) resonance"), P.PALETTE.red, { width: 2.0, dash: "dash" }),
      P.lineTrace(x, sp.continuum, translate("连续谱 <i>ρ</i><sup>c</sup>(<i>s</i>)", "Continuum <i>ρ</i><sup>c</sup>(<i>s</i>)"), P.PALETTE.green, { width: 1.85, dash: "longdash" }),
      P.lineTrace(x, sp.perturbative_reference, translate("微扰 <i>ρ</i><sup>OPE</sup>(<i>s</i>)", "Pert. <i>ρ</i><sup>OPE</sup>(<i>s</i>)"), P.PALETTE.black, { width: 1.5, dash: "dashdot" }),
    ];
    const hasOverlay = showBaselineOverlay && !isBaselineSelected() && baselineMaterialized;
    if (hasOverlay) {
      traces.push(
        P.lineTrace(
          baselineMaterialized.grid.s,
          baselineMaterialized.spectrum.total,
          translate("基线总谱", "Baseline total"),
          P.PALETTE.slate,
          { width: 1.35, dash: "dot" }
        )
      );
    }
    const xMax = Math.max(
      x[x.length - 1],
      hasOverlay ? baselineMaterialized.grid.s[baselineMaterialized.grid.s.length - 1] : 0
    );
    const a1Inset = [
      `<i>f</i><sub>π</sub> = ${Number(dataset.diagnostics.f_pi_MeV).toFixed(2)} MeV`,
      `<i>f</i><sub><i>a</i><sub>1</sub></sub> = ${Number(dataset.diagnostics.f_a1_MeV).toFixed(2)} MeV`,
    ].join("<br>");
    const layout = P.createLayout({
      xTitle: "<i>s</i> (GeV<sup>2</sup>)",
      yTitle: "<i>ρ</i>(<i>s</i>)",
      xAxis: { range: [0, xMax * 1.015] },
      yAxis: { range: P.autoRange(traces.flatMap((t) => t.y), { includeZero: true, padBottom: 0.08, padTop: 0.20 }) },
      shapes: [P.horizontalZeroLine()],
      annotations: [P.annotationBox(a1Inset, 0.45, 0.96, { xanchor: "left", yanchor: "top" })],
    });
    return P.render("chart-a1", traces, layout);
  }

  // ==================== MATLAB R2025b EXTENDED ANALYSES ====================
  function renderExtOpe() {
    if (!extData?.ope_ladder?.length) return;
    const P = window.SciPlot;
    const styles = [
      { color: P.PALETTE.amber, dash: "dot", width: 2.0 },
      { color: P.PALETTE.green, dash: "dash", width: 2.0 },
      { color: P.PALETTE.blue, dash: "solid", width: 2.4 },
      { color: P.PALETTE.red, dash: "dashdot", width: 1.8 },
    ];
    const traces = extData.ope_ladder.map((item, idx) => {
      const st = styles[idx % styles.length];
      const lbl = `${translate(item.label_zh, item.label_en)} (<i>f</i><sub>π</sub> = ${item.f_pi_MeV.toFixed(1)} MeV)`;
      return P.lineTrace(item.s, item.rho_total, lbl, st.color, st);
    });
    const fullItem = extData.ope_ladder.find((x) => x.mode === "full_LO_NLO_condensates") || extData.ope_ladder[0];
    traces.push(
      P.lineTrace(fullItem.s, fullItem.rho_ope, translate("完整 <i>ρ</i><sup>OPE</sup>(<i>s</i>)", "Full <i>ρ</i><sup>OPE</sup>(<i>s</i>)"), P.PALETTE.black, { width: 1.35, dash: "dot" })
    );
    const layout = P.createLayout({
      xTitle: "<i>s</i> (GeV<sup>2</sup>)",
      yTitle: "<i>ρ</i>(<i>s</i>)",
      xAxis: { range: [0, 6.08] },
      yAxis: { range: P.autoRange(traces.flatMap((t) => t.y), { includeZero: true, padBottom: 0.08, padTop: 0.18 }) },
      shapes: [P.horizontalZeroLine()],
    });
    P.render("chart-ext-ope", traces, layout);

    const wrap = $("table-ext-ope");
    if (wrap) {
      const rows = extData.ope_ladder.map((item) => `
        <tr>
          <td>${translate(item.label_zh, item.label_en)}</td>
          <td class="num">${item.f_pi_MeV.toFixed(2)}</td>
          <td class="num">${item.f_a1_MeV.toFixed(2)}</td>
          <td class="num">${item.Pi0_GeV2.toFixed(5)}</td>
          <td class="num">${item.Pi1_GeV2.toFixed(5)}</td>
          <td class="num">${Number(item.boundary_residual).toExponential(2)}</td>
        </tr>`).join("");
      wrap.innerHTML = `
        <table class="sci-booktabs">
          <thead>
            <tr>
              <th>${translate("OPE 输入层级", "OPE Input Tier")}</th>
              <th class="num">f<sub>π</sub> (MeV)</th>
              <th class="num">f<sub>a₁</sub> (MeV)</th>
              <th class="num">Π₀ (GeV²)</th>
              <th class="num">Π₁ (GeV²)</th>
              <th class="num">${translate("边界残差", "BC Residual")}</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>`;
    }
  }

  function renderExtQhd() {
    if (!extData?.qhd_scan) return;
    const P = window.SciPlot;
    const q = extData.qhd_scan;
    const tQhd = [
      P.lineTrace(q.Lambda_GeV2, q.duality_violation_pct, "Δ<sub>QHD</sub>(Λ)", P.PALETTE.blue, {
        mode: "lines+markers",
        width: 2.1,
        marker: { size: 7, symbol: "circle", color: P.PALETTE.blue },
      }),
    ];
    P.render("chart-ext-qhd", tQhd, P.createLayout({
      height: 360,
      showlegend: false,
      xTitle: "Λ (GeV<sup>2</sup>)",
      yTitle: "Δ<sub>QHD</sub> (%)",
      xAxis: { range: [5.3, 10.2] },
      yAxis: { range: [0, Math.max(...q.duality_violation_pct) * 1.25] },
      annotations: [P.annotationBox("‖<i>ρ</i> − <i>ρ</i><sup>OPE</sup>‖<sub><i>L</i>²(5,Λ)</sub> / ‖<i>ρ</i><sup>OPE</sup>‖<sub><i>L</i>²(5,Λ)</sub>", 0.5, 0.94, { xanchor: "center" })],
    }));

    const tF = [
      P.lineTrace(q.Lambda_GeV2, q.f_pi_MeV, "<i>f</i><sub>π</sub> (MeV)", P.PALETTE.blue, {
        mode: "lines+markers", width: 2.1, marker: { size: 7, symbol: "circle", color: P.PALETTE.blue },
      }),
      P.lineTrace(q.Lambda_GeV2, q.f_a1_MeV, "<i>f</i><sub><i>a</i><sub>1</sub></sub> (MeV)", P.PALETTE.red, {
        mode: "lines+markers", width: 2.1, dash: "dash", marker: { size: 7, symbol: "square", color: P.PALETTE.red },
      }),
    ];
    P.render("chart-ext-qhd-f", tF, P.createLayout({
      height: 360,
      xTitle: "Λ (GeV<sup>2</sup>)",
      yTitle: "<i>f</i><sub>π</sub>, <i>f</i><sub><i>a</i><sub>1</sub></sub> (MeV)",
      xAxis: { range: [5.3, 10.2] },
      yAxis: { range: [0, 320] },
      legend: { x: 0.04, y: 0.52, xanchor: "left" },
    }));
  }

  function renderExtAlpha() {
    if (!extData?.alpha_curve) return;
    const P = window.SciPlot;
    const c = extData.alpha_curve;
    const aStar = extData.alpha_qoc_star;

    const tF = [
      P.lineTrace(c.alpha, c.f_pi_MeV, "<i>f</i><sub>π</sub>(<i>α</i>)", P.PALETTE.blue, { width: 2.2 }),
      P.lineTrace(c.alpha, c.f_a1_MeV, "<i>f</i><sub><i>a</i><sub>1</sub></sub>(<i>α</i>)", P.PALETTE.red, { width: 2.0, dash: "dash" }),
    ];
    P.render("chart-ext-alpha-f", tF, P.createLayout({
      height: 360,
      xTitle: "<i>α</i>",
      yTitle: "<i>f</i><sub>π</sub>, <i>f</i><sub><i>a</i><sub>1</sub></sub> (MeV)",
      xAxis: { log: true, range: [-20, -10] },
      yAxis: { range: [60, 340] },
      legend: { x: 0.04, y: 0.52, xanchor: "left" },
      shapes: [P.verticalMarker(aStar, P.PALETTE.amber, "dashdot", 1.4)],
      annotations: [P.annotationBox(`<i>α</i><sub>opt</sub> = ${formatAlphaHtml(aStar)}`, 0.54, 0.56, { xanchor: "left", yanchor: "middle" })],
    }));

    const tQoc = [
      P.lineTrace(c.alpha, c.qoc, "<i>Q</i>(<i>α</i>)", P.PALETTE.blue, { width: 2.2 }),
    ];
    P.render("chart-ext-alpha-qoc", tQoc, P.createLayout({
      height: 360,
      showlegend: false,
      xTitle: "<i>α</i>",
      yTitle: "<i>Q</i>(<i>α</i>)",
      xAxis: { log: true, range: [-20, -10] },
      yAxis: { log: true, dtick: 1 },
      shapes: [P.verticalMarker(aStar, P.PALETTE.amber, "dashdot", 1.4)],
      annotations: [P.annotationBox(`<i>α</i><sub>opt</sub> = ${formatAlphaHtml(aStar)}`, 0.04, 0.95, { xanchor: "left" })],
    }));
  }

  function renderExtDecomp() {
    if (!extData?.spectral_decomposition) return;
    const wrap = $("table-ext-decomp");
    if (!wrap) return;
    const dec = extData.spectral_decomposition;
    const labels = {
      pure_LO: "pure LO",
      pure_NLO: "pure NLO",
      quark_cond: "m<sub>q</sub>⟨q̄q⟩",
      gluon_cond: "⟨α<sub>s</sub>G²⟩",
      dim5_cond: "m<sub>q</sub>⟨q̄Gq⟩",
      four_quark_cond: "⟨g<sub>s</sub>q̄q⟩²",
      g2_4q_cond: "⟨g<sub>s</sub>²q̄q⟩²",
    };
    const rows = dec.rows.map((r) => `
      <tr>
        <td>${labels[r.term] || r.label}</td>
        <td class="num">${r.f_pi2_GeV2.toFixed(5)} (${r.f_pi2_pct.toFixed(1)}%)</td>
        <td class="num">${r.f_a12_eta_GeV2.toFixed(5)} (${r.f_a12_eta_pct.toFixed(1)}%)</td>
        <td class="num">${r.continuum_int_GeV2.toFixed(5)} (${r.continuum_int_pct.toFixed(1)}%)</td>
        <td class="num">${Number(r.row_sum_GeV2).toExponential(2)}</td>
      </tr>`).join("");
    const s = dec.summary;
    wrap.innerHTML = `
      <table class="sci-booktabs">
        <thead>
          <tr>
            <th>${translate("OPE 项（η = " + s.eta.toFixed(4) + "）", "OPE Term (η = " + s.eta.toFixed(4) + ")")}</th>
            <th class="num">f<sub>π</sub>² (GeV²)</th>
            <th class="num">f<sub>a₁</sub>² η (GeV²)</th>
            <th class="num">∫ ρ<sub>i</sub><sup>c</sup>(s) ds (GeV²)</th>
            <th class="num">${translate("三项之和（超收敛检验）", "Row Sum (Superconv.)")}</th>
          </tr>
        </thead>
        <tbody>
          ${rows}
          <tr class="is-sum">
            <td>Sum (${translate("线性叠加校验误差", "linearity diff")} ${Number(s.linearity_max_abs_diff).toExponential(1)})</td>
            <td class="num">${s.sum_f_pi2_GeV2.toFixed(5)} (100.0%)</td>
            <td class="num">${s.sum_f_a12_eta_GeV2.toFixed(5)} (100.0%)</td>
            <td class="num">${s.sum_continuum_int_GeV2.toFixed(5)} (100.0%)</td>
            <td class="num">${(s.sum_f_pi2_GeV2 + s.sum_f_a12_eta_GeV2 + s.sum_continuum_int_GeV2).toFixed(5)}</td>
          </tr>
        </tbody>
      </table>`;
  }

  function renderActiveExtTab(panelId) {
    if (panelId === "ext-tab-ope") renderExtOpe();
    else if (panelId === "ext-tab-qhd") renderExtQhd();
    else if (panelId === "ext-tab-alpha") renderExtAlpha();
    else if (panelId === "ext-tab-decomp") renderExtDecomp();
    renderedExtTabs.add(panelId);
  }

  function rerenderAllVisibleExtTabs() {
    const activePanel = document.querySelector(".sci-tab-panel.is-active");
    renderedExtTabs.clear();
    if (activePanel) renderActiveExtTab(activePanel.id);
  }

  function resultMessage(dataset) {
    const symMap = { m_pi: "mπ", m_rho: "mρ", Gamma_rho: "Γρ", M_a1: "Ma₁", Gamma_a1: "Γa₁", alpha: "α", Lambda: "Λ" };
    const snapshot = PARAM_DEFS.map((definition) => {
      const records = recordsByParameter.get(definition.key) || [];
      return `${symMap[definition.key] || definition.key} = ${formatValue(definition, Number(records[selectedIndices.get(definition.key)]?.scan?.value), true)}`;
    }).join(" · ");
    return `${snapshot} → fπ = ${Number(dataset.diagnostics.f_pi_MeV).toFixed(2)} MeV, fa₁ = ${Number(dataset.diagnostics.f_a1_MeV).toFixed(2)} MeV`;
  }

  function channelStatus(viewKey, dataset) {
    const val = (k) => {
      const def = PARAM_DEFS.find((d) => d.key === k);
      const recs = recordsByParameter.get(k) || [];
      return formatValue(def, Number(recs[selectedIndices.get(k)]?.scan?.value), true);
    };
    const obs = `fπ = ${Number(dataset.diagnostics.f_pi_MeV).toFixed(2)} MeV · fa₁ = ${Number(dataset.diagnostics.f_a1_MeV).toFixed(2)} MeV`;
    if (viewKey === "pion") {
      return `mπ = ${val("m_pi")} · ${obs}`;
    }
    if (viewKey === "rho") {
      return `mρ = ${val("m_rho")} · Γρ = ${val("Gamma_rho")} · ${obs}`;
    }
    return `Ma₁ = ${val("M_a1")} · Γa₁ = ${val("Gamma_a1")} · α = ${val("alpha")} · Λ = ${val("Lambda")} · ${obs}`;
  }

  function renderAll() {
    try {
      updateControls();
      const dataset = currentDataset();
      if (!dataset) {
        currentRecord = null;
        $("lab-result-strip").textContent = parameterStatus();
        clearPlots();
        return;
      }
      validateDataset(dataset);
      currentRecord = dataset;
      updateKpis(dataset);
      const result = resultMessage(dataset);
      Promise.all([renderPion(dataset), renderRho(dataset), renderA1(dataset)])
        .then(() => {
          VIEW_DEFS.forEach((view) => setStatus(view.statusId, channelStatus(view.key, dataset)));
          $("lab-result-strip").textContent = result;
        })
        .catch(showError);
    } catch (error) {
      currentRecord = null;
      clearPlots();
      showError(error);
    }
  }

  function scheduleRenderAll() {
    if (pendingRenderFrame !== null) cancelAnimationFrame(pendingRenderFrame);
    pendingRenderFrame = requestAnimationFrame(() => {
      pendingRenderFrame = null;
      renderAll();
    });
  }

  function selectParameter(definition, index) {
    const records = recordsByParameter.get(definition.key) || [];
    const bounded = Math.max(0, Math.min(records.length - 1, Number(index)));
    selectedIndices.set(definition.key, bounded);
    updateControls();
    scheduleRenderAll();
  }

  function resetDefaults() {
    PARAM_DEFS.forEach((definition) => selectedIndices.set(definition.key, baselineIndices.get(definition.key)));
    renderAll();
  }

  function bindParameter(definition) {
    const input = $(definition.inputId);
    if (!input) return;
    input.addEventListener("input", () => selectParameter(definition, input.value));
  }

  function bindToolbarAndTabs() {
    // Journal preset switcher
    const currentPreset = window.SciPlot.getPreset().id;
    $$("[data-journal-preset]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.journalPreset === currentPreset);
      btn.addEventListener("click", () => {
        window.SciPlot.setPreset(btn.dataset.journalPreset);
        $$("[data-journal-preset]").forEach((b) => b.classList.toggle("is-active", b === btn));
        if (currentRecord) renderAll();
        rerenderAllVisibleExtTabs();
      });
    });

    // Baseline overlay checkbox
    const overlayBox = $("toggle-baseline-overlay");
    if (overlayBox) {
      showBaselineOverlay = overlayBox.checked;
      overlayBox.addEventListener("change", () => {
        showBaselineOverlay = overlayBox.checked;
        if (currentRecord) renderAll();
      });
    }

    // Export buttons
    $$("[data-export-chart]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const chartId = btn.dataset.exportChart;
        const fmt = btn.dataset.exportFmt;
        const name = btn.dataset.exportName || chartId;
        try {
          if (fmt === "csv") {
            window.SciPlot.exportCsv(chartId, name, [
              `Workbench A: Three-particle N+2 Inverse Problem (${combinationKey()})`,
              `Journal Preset: ${window.SciPlot.getPreset().id.toUpperCase()}`,
            ]);
          } else {
            await window.SciPlot.exportPlot(chartId, fmt, name);
          }
          showNotice(translate(`已导出 ${name}.${fmt}`, `Exported ${name}.${fmt}`));
        } catch (err) {
          showNotice(translate(`导出失败：${err.message}`, `Export failed: ${err.message}`));
        }
      });
    });

    // Extended MATLAB tabs
    $$("[data-sci-tabs]").forEach((shell) => {
      const localTabs = [...shell.querySelectorAll('[role="tab"]')];
      const localPanels = [...shell.querySelectorAll('[role="tabpanel"]')];
      localTabs.forEach((tab) => {
        tab.addEventListener("click", () => {
          const targetId = tab.getAttribute("aria-controls");
          localTabs.forEach((t) => {
            const on = t === tab;
            t.classList.toggle("is-active", on);
            t.setAttribute("aria-selected", on ? "true" : "false");
          });
          localPanels.forEach((p) => {
            const on = p.id === targetId;
            p.classList.toggle("is-active", on);
            p.hidden = !on;
          });
          renderActiveExtTab(targetId);
        });
      });
    });
  }

  function setLanguage(language) {
    const next = language === "en" ? "en" : "zh";
    document.body.dataset.language = next;
    document.documentElement.lang = next === "en" ? "en" : "zh-CN";
    document.title = next === "en" ? document.body.dataset.titleEn : document.body.dataset.titleZh;
    $$("[data-label-zh][data-label-en]").forEach((node) => node.setAttribute("aria-label", next === "en" ? node.dataset.labelEn : node.dataset.labelZh));
    document.querySelector(".language-button")?.setAttribute("aria-pressed", next === "en" ? "true" : "false");
    try { localStorage.setItem("qcd-inverse-language", next); } catch {}
    if (currentRecord) renderAll();
    rerenderAllVisibleExtTabs();
  }

  function initialize() {
    if (!n2Solver?.solveByIndices) throw new Error(translate("N+2 数值求解器未加载。", "N+2 numerical solver was not loaded."));
    for (const definition of PARAM_DEFS) {
      const records = recordsFor(definition);
      if (!records.length) throw new Error(`${definition.scanName}: no records`);
      recordsByParameter.set(definition.key, records);
      const baselineIndex = nearestIndex(records, parameterTarget(definition), definition.log);
      baselineIndices.set(definition.key, baselineIndex);
      selectedIndices.set(definition.key, baselineIndex);
      bindParameter(definition);
    }
    baselineMaterialized = n2Solver.solveByIndices(Object.fromEntries(baselineIndices));
    if (!baselineMaterialized) throw new Error("baseline dataset is missing");

    $("reset-parameters")?.addEventListener("click", resetDefaults);

    const workspace = document.querySelector(".lab-particle-stack");
    if (workspace) workspace.setAttribute("aria-busy", "false");
    bindToolbarAndTabs();
    renderAll();
    renderActiveExtTab("ext-tab-ope");
  }

  document.addEventListener("DOMContentLoaded", () => {
    const savedLanguage = (() => { try { return localStorage.getItem("qcd-inverse-language"); } catch { return null; } })();
    setLanguage(savedLanguage === "en" ? "en" : "zh");
    document.querySelector(".language-button")?.addEventListener("click", () => setLanguage(document.body.dataset.language === "en" ? "zh" : "en"));
    try { initialize(); } catch (error) { showError(error); }
  });

  window.QCD_WORKBENCH = {
    parameterDefinitions: PARAM_DEFS,
    viewDefinitions: VIEW_DEFS,
    combinationKey,
    getSelectedIndices: () => Object.fromEntries(selectedIndices),
    getCurrentDataset: () => currentRecord,
    resetDefaults,
  };
})();
