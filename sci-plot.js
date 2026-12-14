(() => {
  "use strict";

  /**
   * SCI Publication Figure Toolkit (APS Physical Review D/PRL & Springer EPJC)
   *
   * Enforces peer-reviewed HEP journal artwork guidelines:
   *  - Pure white canvas, no embedded figure titles (captions live outside frame)
   *  - Closed 4-sided axis box with inward major & minor ticks (no gridlines)
   *  - Units enclosed in parentheses, italic physical symbols, upright units
   *  - Colorblind-safe & greyscale-distinguishable color + dash/symbol pairings
   *  - Export to Vector SVG (preferred by APS/EPJC), 600 DPI PNG (at 8.6 cm
   *    single-column width = 2031 x 1434 px), and UTF-8 CSV raw data.
   */

  const JOURNAL_PRESETS = {
    aps: {
      id: "aps",
      labelZh: "APS 规范 (PRD/PRL · Serif)",
      labelEn: "APS Style (PRD/PRL · Serif)",
      fontFamily: '"Times New Roman", "STIX Two Text", "Cambria Math", "Liberation Serif", Georgia, serif',
      axisTitleSize: 15,
      tickFontSize: 13,
      legendFontSize: 12.5,
      lineWidthBox: 1.35,
      tickLenMajor: 6,
      tickLenMinor: 3,
      exportWidthPx: 677,   // 8.6 cm @ 200 px/in base -> x3 scale = 2031 px = 600 DPI @ 8.6 cm
      exportHeightPx: 478,  // ~1.416:1 APS single-column proportion
      exportScalePng: 3,
    },
    epjc: {
      id: "epjc",
      labelZh: "EPJC 规范 (Springer · Sans)",
      labelEn: "EPJC Style (Springer · Sans)",
      fontFamily: 'Helvetica, Arial, "Liberation Sans", "Nimbus Sans", sans-serif',
      axisTitleSize: 14.5,
      tickFontSize: 12.5,
      legendFontSize: 12,
      lineWidthBox: 1.3,
      tickLenMajor: 6,
      tickLenMinor: 3,
      exportWidthPx: 677,
      exportHeightPx: 478,
      exportScalePng: 3,
    },
  };

  // Okabe-Ito / Tol-inspired colorblind-safe & monochrome-safe publication palette
  const PALETTE = {
    ink: "#111111",
    blue: "#004488",      // Primary total / main curve (solid)
    red: "#bb2222",       // Resonance / highlight (dashed)
    green: "#117733",     // Continuum / secondary (longdash / solid)
    black: "#111111",     // OPE / perturbative reference (dashdot)
    amber: "#aa6600",     // Threshold / pole / QOC marker
    purple: "#663399",    // Additional slice / comparison
    teal: "#007788",      // Additional slice
    slate: "#666666",     // Baseline ghost reference (dotted)
  };

  const SLICE_PALETTE = [
    { color: "#004488", dash: "solid", symbol: "circle" },
    { color: "#bb2222", dash: "dash", symbol: "square" },
    { color: "#117733", dash: "dashdot", symbol: "triangle-up" },
    { color: "#aa6600", dash: "dot", symbol: "diamond" },
    { color: "#663399", dash: "longdash", symbol: "cross" },
    { color: "#007788", dash: "longdashdot", symbol: "triangle-down" },
    { color: "#111111", dash: "solid", symbol: "x" },
  ];

  const CONFIG = {
    responsive: true,
    displaylogo: false,
    displayModeBar: false,
    scrollZoom: false,
    doubleClick: false,
  };

  let activePresetKey = "aps";
  try {
    const saved = localStorage.getItem("qcd-sci-journal-preset");
    if (saved && JOURNAL_PRESETS[saved]) activePresetKey = saved;
  } catch {}

  function getPreset() {
    return JOURNAL_PRESETS[activePresetKey] || JOURNAL_PRESETS.aps;
  }

  function setPreset(key) {
    if (!JOURNAL_PRESETS[key]) return getPreset();
    activePresetKey = key;
    try { localStorage.setItem("qcd-sci-journal-preset", key); } catch {}
    return getPreset();
  }

  function finiteNumbers(values) {
    return (values || []).map(Number).filter(Number.isFinite);
  }

  function autoRange(values, options = {}) {
    const nums = finiteNumbers(values);
    if (!nums.length) return [0, 1];
    let lo = Math.min(...nums);
    let hi = Math.max(...nums);
    if (options.includeZero) {
      lo = Math.min(lo, 0);
      hi = Math.max(hi, 0);
    }
    const span = Math.max(hi - lo, Math.abs(hi) * 0.08, 1e-12);
    const padBottom = options.padBottom ?? 0.06;
    const padTop = options.padTop ?? 0.1;
    return [lo - span * padBottom, hi + span * padTop];
  }

  function axisSpec(title, options = {}) {
    const preset = getPreset();
    const isLog = Boolean(options.log);
    const axisType = options.type || (isLog ? "log" : "linear");
    const isCategory = axisType === "category";
    const spec = {
      title: {
        text: title,
        font: { family: preset.fontFamily, size: preset.axisTitleSize, color: PALETTE.ink },
        standoff: options.standoff ?? 10,
      },
      type: axisType,
      showline: true,
      mirror: isCategory ? true : "ticks",
      linecolor: PALETTE.ink,
      linewidth: preset.lineWidthBox,
      ticks: isCategory ? "outside" : "inside",
      ticklen: isCategory ? 4 : preset.tickLenMajor,
      tickwidth: 1.15,
      tickcolor: PALETTE.ink,
      tickfont: { family: preset.fontFamily, size: preset.tickFontSize, color: PALETTE.ink },
      showgrid: false,
      zeroline: false,
      automargin: true,
    };
    if (!isCategory) {
      spec.minor = {
        ticks: "inside",
        ticklen: preset.tickLenMinor,
        tickwidth: 0.85,
        tickcolor: PALETTE.ink,
        showgrid: false,
      };
    }
    if (options.range) spec.range = options.range;
    if (isLog) {
      spec.exponentformat = "power";
      spec.showexponent = "all";
      spec.dtick = options.dtick ?? 2;
    }
    if (options.tickformat) spec.tickformat = options.tickformat;
    if (options.categoryorder) spec.categoryorder = options.categoryorder;
    if (options.tickvals) spec.tickvals = options.tickvals;
    if (options.ticktext) spec.ticktext = options.ticktext;
    return spec;
  }

  function createLayout(options = {}) {
    const preset = getPreset();
    const layout = {
      paper_bgcolor: "#ffffff",
      plot_bgcolor: "#ffffff",
      font: { family: preset.fontFamily, color: PALETTE.ink, size: preset.tickFontSize },
      margin: options.margin || { l: 74, r: 22, t: 16, b: 60 },
      height: options.height || 410,
      showlegend: options.showlegend !== false,
      legend: Object.assign(
        {
          x: 0.97,
          y: 0.96,
          xanchor: "right",
          yanchor: "top",
          bgcolor: "rgba(255,255,255,0.92)",
          bordercolor: "rgba(17,17,17,0.18)",
          borderwidth: 0.8,
          font: { family: preset.fontFamily, size: preset.legendFontSize, color: PALETTE.ink },
          tracegroupgap: 4,
        },
        options.legend || {}
      ),
      xaxis: axisSpec(options.xTitle || "", options.xAxis || {}),
      yaxis: axisSpec(options.yTitle || "", options.yAxis || {}),
      shapes: options.shapes || [],
      annotations: options.annotations || [],
      hovermode: options.hovermode || "closest",
    };
    if (options.barmode) layout.barmode = options.barmode;
    return layout;
  }

  function lineTrace(x, y, name, color, options = {}) {
    const trace = {
      x,
      y,
      name,
      type: "scatter",
      mode: options.mode || "lines",
      line: {
        color,
        width: options.width ?? 2.1,
        dash: options.dash || "solid",
      },
      hovertemplate: options.hovertemplate || "%{x:.4g}<br>%{y:.5g}<extra>%{fullData.name}</extra>",
    };
    if (options.marker) trace.marker = options.marker;
    if (options.opacity !== undefined) trace.opacity = options.opacity;
    if (options.showlegend !== undefined) trace.showlegend = options.showlegend;
    return trace;
  }

  function verticalMarker(x, color, dash = "dash", width = 1.25) {
    return {
      type: "line",
      x0: x,
      x1: x,
      y0: 0,
      y1: 1,
      yref: "paper",
      line: { color, width, dash },
    };
  }

  function horizontalZeroLine() {
    return {
      type: "line",
      x0: 0,
      x1: 1,
      xref: "paper",
      y0: 0,
      y1: 0,
      line: { color: "rgba(17,17,17,0.32)", width: 0.9, dash: "solid" },
    };
  }

  function annotationBox(text, x, y, options = {}) {
    const preset = getPreset();
    return {
      text,
      x,
      y,
      xref: options.xref || "paper",
      yref: options.yref || "paper",
      xanchor: options.xanchor || "left",
      yanchor: options.yanchor || "top",
      showarrow: Boolean(options.showarrow),
      ax: options.ax,
      ay: options.ay,
      bgcolor: options.bgcolor ?? "rgba(255,255,255,0.92)",
      bordercolor: options.bordercolor ?? "#111111",
      borderwidth: options.borderwidth ?? 0.9,
      borderpad: options.borderpad ?? 5,
      align: options.align || "left",
      font: {
        family: preset.fontFamily,
        size: options.fontSize ?? preset.legendFontSize,
        color: options.color || PALETTE.ink,
      },
    };
  }

  function render(nodeOrId, traces, layout) {
    const node = typeof nodeOrId === "string" ? document.getElementById(nodeOrId) : nodeOrId;
    if (!node || !window.Plotly) return Promise.reject(new Error("Plotly target unavailable"));
    const op = node.data?.length
      ? window.Plotly.react(node, traces, layout, CONFIG)
      : window.Plotly.newPlot(node, traces, layout, CONFIG);
    return Promise.resolve(op);
  }

  function triggerDownload(href, filename) {
    const anchor = document.createElement("a");
    anchor.href = href;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  }

  async function exportPlot(nodeOrId, format, filenameBase, options = {}) {
    const node = typeof nodeOrId === "string" ? document.getElementById(nodeOrId) : nodeOrId;
    if (!node || !window.Plotly || !node.data?.length) return;
    const preset = getPreset();
    const width = options.width || preset.exportWidthPx;
    const height = options.height || preset.exportHeightPx;
    const scale = format === "png" ? (options.scale || preset.exportScalePng) : 1;
    const dataUrl = await window.Plotly.toImage(node, { format, width, height, scale });
    triggerDownload(dataUrl, `${filenameBase}_${preset.id}.${format}`);
  }

  function exportCsv(nodeOrId, filenameBase, headerMeta = []) {
    const node = typeof nodeOrId === "string" ? document.getElementById(nodeOrId) : nodeOrId;
    if (!node || !node.data?.length) return;
    const traces = node.data.filter((t) => Array.isArray(t.x) && Array.isArray(t.y));
    if (!traces.length) return;

    const lines = [];
    headerMeta.forEach((line) => lines.push(`# ${line}`));
    const sharedY = traces.every(
      (t) => t.orientation === "h" && t.y.length === traces[0].y.length && t.y[0] === traces[0].y[0]
    );
    const sharedX = !sharedY && traces.every(
      (t) => t.x.length === traces[0].x.length && t.x[0] === traces[0].x[0] && t.x[t.x.length - 1] === traces[0].x[traces[0].x.length - 1]
    );

    if (sharedY) {
      const cols = ["category"].concat(traces.map((t, i) => `"${String(t.name || `series_${i + 1}`).replace(/"/g, '""')}"`));
      lines.push(cols.join(","));
      for (let i = 0; i < traces[0].y.length; i += 1) {
        const row = [`"${String(traces[0].y[i]).replace(/"/g, '""')}"`].concat(traces.map((t) => t.x[i]));
        lines.push(row.join(","));
      }
    } else if (sharedX) {
      const cols = ["x"].concat(traces.map((t, i) => `"${String(t.name || `series_${i + 1}`).replace(/"/g, '""')}"`));
      lines.push(cols.join(","));
      for (let i = 0; i < traces[0].x.length; i += 1) {
        const row = [traces[0].x[i]].concat(traces.map((t) => t.y[i]));
        lines.push(row.join(","));
      }
    } else {
      const cols = [];
      let maxLen = 0;
      traces.forEach((t, idx) => {
        const label = String(t.name || `series_${idx + 1}`).replace(/"/g, '""');
        cols.push(`"${label}_x"`, `"${label}_y"`);
        maxLen = Math.max(maxLen, t.x.length);
      });
      lines.push(cols.join(","));
      for (let i = 0; i < maxLen; i += 1) {
        const row = [];
        traces.forEach((t) => {
          row.push(i < t.x.length ? t.x[i] : "", i < t.y.length ? t.y[i] : "");
        });
        lines.push(row.join(","));
      }
    }

    const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    triggerDownload(url, `${filenameBase}.csv`);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  window.SciPlot = {
    JOURNAL_PRESETS,
    PALETTE,
    SLICE_PALETTE,
    CONFIG,
    getPreset,
    setPreset,
    autoRange,
    axisSpec,
    createLayout,
    lineTrace,
    verticalMarker,
    horizontalZeroLine,
    annotationBox,
    render,
    exportPlot,
    exportCsv,
  };
})();
