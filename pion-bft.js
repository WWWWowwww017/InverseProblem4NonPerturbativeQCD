(function () {
  "use strict";

  const DATA_ROOT = "./research-data/";
  const MANIFEST_PATH = "manifest.json";
  const SENSITIVITY_PATH = "extensions/sensitivity-summary.json";
  const MATLAB_EXT_PATH = "extensions/pion-bft-matlab-extensions.json";

  const PARAM_DISPLAY_HTML = {
    Lambda: "Λ (GeV<sup>2</sup>)",
    moment_n: "<i>n</i> (moment index)",
    m_pi: "<i>m</i><sub>π</sub> (GeV)",
    Mpi2: "<i>M</i><sub>π</sub><sup>2</sup> (GeV<sup>2</sup>)",
    Mass1: "<i>M</i><sub><i>a</i><sub>1</sub></sub> (GeV)",
    Gamma1: "Γ<sub><i>a</i><sub>1</sub></sub> (GeV)",
    m_rho: "<i>m</i><sub>ρ</sub> (GeV)",
    Gamma_rho: "Γ<sub>ρ</sub> (GeV)",
    sigma0: "<i>σ</i><sub>0</sub> (GeV<sup>2</sup>)",
    mu: "<i>μ</i> (GeV)",
    conds_GG: "⟨(<i>α</i><sub>s</sub>/π)<i>G</i><sup>2</sup>⟩ (GeV<sup>4</sup>)",
    q2_min: "<i>q</i><sup>2</sup><sub>min</sub> (GeV<sup>2</sup>)",
    q2_max: "<i>q</i><sup>2</sup><sub>max</sub> (GeV<sup>2</sup>)",
    hx: "<i>h</i><sub><i>x</i></sub> (GeV<sup>2</sup>)",
    hy: "<i>h</i><sub><i>y</i></sub> (GeV<sup>2</sup>)",
    alpha: "<i>α</i>",
  };

  const state = {
    manifest: null,
    catalog: null,
    controls: [],
    selections: Object.create(null),
    baselineSelections: Object.create(null),
    baselineExtraction: null,
    baselineCharts: null,
    sensitivityData: null,
    matlabExtData: null,
    jsonCache: new Map(),
    ready: false,
    resultRequest: 0,
    chartRequest: 0,
    resultStatus: "LOADING",
    lastResult: null,
    activeTab: "pion-tab-spectrum",
    focusedParam: "Lambda",
    overlayBaseline: true,
    sensSort: "f_pi",
    activeSurfaceId: "lambda_alpha",
    activeSurfaceObs: "f_pi_MeV",
  };

  const elements = {
    dataStatus: document.getElementById("data-status"),
    parameterSummary: document.getElementById("parameter-summary"),
    parameterControls: document.getElementById("parameter-controls"),
    resetButton: document.getElementById("reset-baseline"),
    resultState: document.getElementById("result-state"),
    resultStateCode: document.getElementById("result-state-code"),
    resultStateMessage: document.getElementById("result-state-message"),
    selectionSummary: document.getElementById("selection-summary-value"),
    numericalValidation: document.getElementById("numerical-validation"),
    physicalValidation: document.getElementById("physical-validation"),
    activePill: document.getElementById("analysis-active-pill"),
    analysisNotice: document.getElementById("analysis-notice"),
    scanParamSelect: document.getElementById("scan-param-select"),
    scanParamHint: document.getElementById("scan-param-hint"),
    scanFigTitle: document.getElementById("scan-fig-title"),
    captionLevelScan: document.getElementById("caption-level-scan"),
    scanTableWrap: document.getElementById("pion-scan-table-wrap"),
    momentCallout: document.getElementById("pion-moment-callout"),
    sensTableWrap: document.getElementById("pion-sensitivity-table-wrap"),
    surfaceFigTitle: document.getElementById("surface-fig-title"),
    captionSurface: document.getElementById("caption-surface"),
    surfaceTableWrap: document.getElementById("pion-surface-table-wrap"),
    btnObsEta: document.getElementById("btn-obs-eta"),
    baselineOverlay: document.getElementById("pion-baseline-overlay"),
  };

  const api = {
    state: state,
    ready: null,
    resetToBaseline: resetToBaseline,
    getSnapshot: getSnapshot,
    getControl: function (name) {
      return state.controls.find(function (c) { return c.name === name; }) || null;
    },
    setLevel: setLevelById,
    activateTab: activateTab,
  };
  window.PionBftWorkbench = api;

  function isEnglish() {
    return document.body.dataset.language === "en";
  }

  function t(zh, en) {
    return isEnglish() ? en : zh;
  }

  const scriptLoads = new Map();

  function cleanRelativePath(path) {
    return String(path || "").replace(/^\.?\//, "");
  }

  function dataUrl(path) {
    return new URL(DATA_ROOT + cleanRelativePath(path), document.baseURI).href;
  }

  function extractDataRelPath(urlOrPath) {
    const str = String(urlOrPath || "");
    const marker = "/research-data/";
    const idx = str.lastIndexOf(marker);
    if (idx >= 0) return cleanRelativePath(decodeURIComponent(str.slice(idx + marker.length)));
    return cleanRelativePath(str.replace(/^research-data\//, ""));
  }

  function loadBundledScript(relPath) {
    const jsRel = relPath.replace(/\.json$/i, ".js");
    const scriptUrl = dataUrl(jsRel);
    if (scriptLoads.has(scriptUrl)) return scriptLoads.get(scriptUrl);
    const promise = new Promise(function (resolve, reject) {
      const script = document.createElement("script");
      script.src = scriptUrl;
      script.async = true;
      script.onload = function () {
        const bundle = window.PION_BFT_DATA;
        if (bundle && Object.prototype.hasOwnProperty.call(bundle, relPath)) {
          resolve(bundle[relPath]);
        } else {
          reject(new Error(jsRel + " loaded without registering " + relPath));
        }
      };
      script.onerror = function () {
        reject(new Error("Failed to load " + jsRel));
      };
      document.head.appendChild(script);
    });
    scriptLoads.set(scriptUrl, promise);
    return promise;
  }

  async function fetchJson(url, description) {
    const relPath = extractDataRelPath(url);
    if (state.jsonCache.has(relPath)) {
      return state.jsonCache.get(relPath);
    }
    const bundle = window.PION_BFT_DATA;
    if (bundle && Object.prototype.hasOwnProperty.call(bundle, relPath)) {
      state.jsonCache.set(relPath, bundle[relPath]);
      return bundle[relPath];
    }
    if (/\.json$/i.test(relPath)) {
      try {
        const value = await loadBundledScript(relPath);
        state.jsonCache.set(relPath, value);
        return value;
      } catch (bundleErr) {
        if (window.location.protocol === "file:") throw bundleErr;
      }
    }
    const response = await fetch(url, { credentials: "same-origin" });
    if (!response.ok) {
      throw new Error((description || url) + " failed with HTTP " + response.status);
    }
    const value = await response.json();
    state.jsonCache.set(relPath, value);
    return value;
  }

  function requireArray(value, label) {
    if (!Array.isArray(value)) throw new Error(label + " is missing an array");
    return value;
  }

  function requireObject(value, label) {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new Error(label + " is missing an object");
    }
    return value;
  }

  function sameArray(left, right) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
    return left.every(function (value, index) { return value === right[index]; });
  }

  function nearlyEqual(left, right) {
    const a = Number(left);
    const b = Number(right);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
    return Math.abs(a - b) <= Math.max(1e-24, Math.max(Math.abs(a), Math.abs(b)) * 1e-8);
  }

  function getManifestParameter(manifest, name) {
    return requireArray(manifest.parameters, "manifest.parameters").find(function (entry) {
      return entry.name === name;
    });
  }

  function getControlLevel(control, levelId) {
    return control.levels.find(function (level) { return level.level_id === levelId; }) || null;
  }

  function getControlIndex(control, levelId) {
    return control.levels.findIndex(function (level) { return level.level_id === levelId; });
  }

  function formatNumber(value, name) {
    const number = Number(value);
    if (!Number.isFinite(number)) return "Unavailable";
    if (name === "alpha") {
      return number.toExponential(3).replace("e+", "e");
    }
    if (number !== 0 && Math.abs(number) < 0.001) {
      return number.toExponential(3).replace("e+", "e");
    }
    return String(Number(number.toPrecision(6)));
  }

  function formatShort(value, name) {
    const number = Number(value);
    if (!Number.isFinite(number)) return "--";
    if (name === "alpha") {
      return number.toExponential(2).replace("e+", "e");
    }
    if (number !== 0 && Math.abs(number) < 0.001) {
      return number.toExponential(2).replace("e+", "e");
    }
    return String(Number(number.toPrecision(5)));
  }

  function formatMetric(value, name) {
    const number = Number(value);
    if (!Number.isFinite(number)) return "Unavailable";
    if (name === "alpha") {
      return number.toExponential(6).replace("e+", "e");
    }
    return number.toFixed(4);
  }

  function formatUnit(control) {
    // Scientific boundary: alpha physical unit is unconfirmed -> always blank
    if (control.name === "alpha") return "";
    if (control.name === "moment_n") return "";
    const raw = control.parameter.unit || control.values.unit || "";
    if (/unconfirmed|mixed/i.test(raw)) return "";
    return raw.replace("GeV^2", "GeV²").replace("GeV^4", "GeV⁴");
  }

  function formatLevelLabel(control, level) {
    const value = formatNumber(level.value, control.name);
    const unit = formatUnit(control);
    return unit ? value + " " + unit : value;
  }

  function displayParameterName(control) {
    if (control.name === "alpha") return "α (Tikhonov reg.)";
    if (control.name === "conds_GG") return "conds_GG ⟨(αs/π)G²⟩";
    if (control.name === "Mass1") return "Mass1 (M_a1)";
    if (control.name === "Gamma1") return "Gamma1 (Γ_a1)";
    return control.name;
  }

  function classifyLabel(classification) {
    return classification === "ACTIVE_NUMERICAL"
      ? t("数值控制参数 (5)", "Numerical Controls (5)")
      : t("物理输入参数 (11)", "Physical Inputs (11)");
  }

  function setDataStatus(message, isError) {
    elements.dataStatus.textContent = message;
    elements.dataStatus.classList.toggle("is-error", Boolean(isError));
  }

  function setParameterError(message) {
    elements.parameterControls.innerHTML = "";
    const error = document.createElement("div");
    error.className = "load-error";
    error.textContent = message;
    elements.parameterControls.appendChild(error);
    elements.resetButton.disabled = true;
    elements.parameterSummary.textContent = "Parameter definitions unavailable.";
  }

  function validateControlData(manifest, catalogEntry, manifestEntry, parameter, values) {
    const levels = requireArray(values.levels, "values.json for " + catalogEntry.name);
    const parameterLevels = requireArray(parameter.levels, "parameter.json levels for " + catalogEntry.name);
    if (parameter.classification !== catalogEntry.classification) {
      throw new Error(catalogEntry.name + " classification differs between catalog and parameter.json");
    }
    if (parameter.level_count !== levels.length || values.levels.length !== parameterLevels.length) {
      throw new Error(catalogEntry.name + " level count differs between parameter and values JSON");
    }
    if (!sameArray(catalogEntry.scan.level_ids, levels.map(function (level) { return level.level_id; }))) {
      throw new Error(catalogEntry.name + " level IDs differ between catalog and values.json");
    }
    if (catalogEntry.scan.values.length !== levels.length ||
        !catalogEntry.scan.values.every(function (value, index) { return nearlyEqual(value, levels[index].value); })) {
      throw new Error(catalogEntry.name + " scan values differ between catalog and values.json");
    }

    const defaultLevelId = parameter.default_level_id || parameter.baseline_level_id;
    if (!defaultLevelId) throw new Error(catalogEntry.name + " has no default_level_id");
    if (manifestEntry.default_level_id && manifestEntry.default_level_id !== defaultLevelId) {
      throw new Error(catalogEntry.name + " default level differs between manifest and parameter.json");
    }
    if (!getControlLevel({ levels: levels }, defaultLevelId)) {
      throw new Error(catalogEntry.name + " default level is absent from values.json");
    }
    return defaultLevelId;
  }

  async function loadControl(manifest, catalogEntry) {
    const manifestEntry = getManifestParameter(manifest, catalogEntry.name);
    if (!manifestEntry || !manifestEntry.dir) {
      throw new Error(catalogEntry.name + " has no parameter directory in manifest");
    }
    const parameter = requireObject(
      await fetchJson(dataUrl(manifestEntry.dir + "/parameter.json"), catalogEntry.name + " parameter.json"),
      catalogEntry.name + " parameter.json"
    );
    const valuesPath = parameter.values_file || manifestEntry.dir + "/values.json";
    const values = requireObject(
      await fetchJson(dataUrl(valuesPath), catalogEntry.name + " values.json"),
      catalogEntry.name + " values.json"
    );
    const defaultLevelId = validateControlData(manifest, catalogEntry, manifestEntry, parameter, values);
    const levels = values.levels.slice();
    const control = {
      name: catalogEntry.name,
      classification: catalogEntry.classification,
      catalog: catalogEntry,
      manifest: manifestEntry,
      parameter: parameter,
      values: values,
      levels: levels,
      levelById: new Map(levels.map(function (level) { return [level.level_id, level]; })),
      baselineLevelId: defaultLevelId,
      baselineIndex: levels.findIndex(function (l) { return l.level_id === defaultLevelId; }),
      currentLevelId: defaultLevelId,
      resultFile: parameter.result_file || manifestEntry.dir + "/results.json",
      chartsFile: parameter.charts_file || manifestEntry.dir + "/charts.json",
      element: null,
      slider: null,
      prevBtn: null,
      nextBtn: null,
      readout: null,
      levelIdNode: null,
      warning: null,
    };
    state.selections[control.name] = defaultLevelId;
    state.baselineSelections[control.name] = defaultLevelId;
    return control;
  }

  function createText(tagName, className, text) {
    const node = document.createElement(tagName);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function setLevelById(paramName, levelId) {
    const control = api.getControl(paramName);
    if (!control || !control.levelById.has(levelId)) return false;
    control.currentLevelId = levelId;
    state.selections[control.name] = levelId;
    state.focusedParam = control.name;
    if (elements.scanParamSelect) elements.scanParamSelect.value = control.name;
    updateControlViews();
    void updateResultAndCharts();
    return true;
  }

  function renderControl(control) {
    const wrapper = createText("section", "parameter-control");
    wrapper.dataset.parameterName = control.name;
    if (control.parameter.axis_type === "log") wrapper.classList.add("parameter-control--log");

    const label = createText("div", "parameter-label");
    const nameBtn = createText("button", "parameter-name-btn", displayParameterName(control));
    nameBtn.type = "button";
    nameBtn.title = t("点击聚焦此参数的 1D 扫描曲线", "Click to focus this parameter's 1D scan");
    nameBtn.addEventListener("click", function () {
      state.focusedParam = control.name;
      if (elements.scanParamSelect) elements.scanParamSelect.value = control.name;
      updateControlViews();
      if (state.activeTab === "pion-tab-scan") {
        void renderActiveTab();
      }
    });
    label.appendChild(nameBtn);

    const readout = createText("output", "parameter-readout", "");
    readout.htmlFor = "slider-" + control.name;
    label.appendChild(readout);
    wrapper.appendChild(label);

    const meaning = createText(
      "p",
      "parameter-meaning",
      control.parameter.meaning || control.catalog.meaning || ""
    );
    wrapper.appendChild(meaning);

    // Discrete slider + fine steppers
    const sliderRow = createText("div", "slider-row");
    const prevBtn = createText("button", "step-btn", "−");
    prevBtn.type = "button";
    prevBtn.setAttribute("aria-label", control.name + " previous level");

    const slider = document.createElement("input");
    slider.type = "range";
    slider.className = "parameter-slider";
    slider.id = "slider-" + control.name;
    slider.dataset.parameterName = control.name;
    slider.min = "0";
    slider.max = String(control.levels.length - 1);
    slider.step = "1";
    slider.value = String(control.baselineIndex);
    slider.setAttribute("aria-label", displayParameterName(control));

    const nextBtn = createText("button", "step-btn", "+");
    nextBtn.type = "button";
    nextBtn.setAttribute("aria-label", control.name + " next level");

    function applyIndex(idx) {
      const clamped = Math.max(0, Math.min(control.levels.length - 1, idx));
      const lv = control.levels[clamped];
      if (!lv || lv.status !== "ok") return;
      setLevelById(control.name, lv.level_id);
    }

    slider.addEventListener("input", function () {
      applyIndex(Number(slider.value));
    });
    prevBtn.addEventListener("click", function () {
      applyIndex(getControlIndex(control, state.selections[control.name]) - 1);
    });
    nextBtn.addEventListener("click", function () {
      applyIndex(getControlIndex(control, state.selections[control.name]) + 1);
    });

    sliderRow.appendChild(prevBtn);
    sliderRow.appendChild(slider);
    sliderRow.appendChild(nextBtn);
    wrapper.appendChild(sliderRow);

    // Min / Baseline / Max scale line
    const scale = createText("div", "slider-scale");
    const minLevel = control.levels[0];
    const baseLevel = control.levelById.get(control.baselineLevelId);
    const maxLevel = control.levels[control.levels.length - 1];
    scale.appendChild(createText("span", "", formatShort(minLevel.value, control.name)));
    scale.appendChild(createText("span", "is-base-tag", "★ " + formatShort(baseLevel.value, control.name)));
    scale.appendChild(createText("span", "", formatShort(maxLevel.value, control.name)));
    wrapper.appendChild(scale);

    const meta = createText("div", "parameter-meta");
    const levelIdNode = createText("span", "", "");
    const countText = control.levels.length + " levels" + (control.parameter.axis_type === "log" ? " · log" : "");
    meta.appendChild(levelIdNode);
    meta.appendChild(createText("span", "", countText));
    wrapper.appendChild(meta);

    const warning = createText("p", "parameter-warning", "NOT_PHYSICAL: moment_n > 0 is not a physical prediction.");
    warning.setAttribute("role", "note");
    wrapper.appendChild(warning);

    control.element = wrapper;
    control.slider = slider;
    control.prevBtn = prevBtn;
    control.nextBtn = nextBtn;
    control.readout = readout;
    control.levelIdNode = levelIdNode;
    control.warning = warning;

    updateControlView(control);
    return wrapper;
  }

  function updateControlView(control) {
    const levelId = state.selections[control.name];
    const idx = getControlIndex(control, levelId);
    const level = control.levels[idx];
    if (!level) return;
    control.currentLevelId = level.level_id;
    control.slider.value = String(idx);
    control.prevBtn.disabled = idx <= 0;
    control.nextBtn.disabled = idx >= control.levels.length - 1;
    control.readout.textContent = formatLevelLabel(control, level);
    control.levelIdNode.textContent = t("档位 ", "Level ") + (idx + 1) + " / " + control.levels.length;
    control.warning.classList.toggle("is-visible", control.name === "moment_n" && Number(level.value) > 0);
    control.element.classList.toggle("is-modified", level.level_id !== control.baselineLevelId);
    control.element.classList.toggle("is-focused", state.focusedParam === control.name);
  }

  function renderControls() {
    elements.parameterControls.innerHTML = "";
    const groups = new Map();
    state.controls.forEach(function (control) {
      const key = control.classification;
      if (!groups.has(key)) {
        const group = createText("section", "parameter-group");
        const heading = createText("h3", "parameter-group-title", classifyLabel(key));
        heading.dataset.classification = key;
        group.appendChild(heading);
        const list = createText("div", "parameter-group-list");
        group.appendChild(list);
        groups.set(key, list);
        elements.parameterControls.appendChild(group);
      }
      groups.get(key).appendChild(renderControl(control));
    });

    const totalLevels = state.controls.reduce(function (acc, c) { return acc + c.levels.length; }, 0);
    elements.parameterSummary.textContent = t(
      state.controls.length + " 项扫描参数 · " + totalLevels + " 个离散档位",
      state.controls.length + " scan parameters · " + totalLevels + " discrete levels"
    );

    if (elements.scanParamSelect) {
      elements.scanParamSelect.innerHTML = "";
      state.controls.forEach(function (control) {
        const opt = document.createElement("option");
        opt.value = control.name;
        opt.textContent = displayParameterName(control) + " (" + control.levels.length + " levels)";
        elements.scanParamSelect.appendChild(opt);
      });
      elements.scanParamSelect.value = state.focusedParam;
    }
  }

  function getDeviations() {
    return state.controls.filter(function (control) {
      return state.selections[control.name] !== control.baselineLevelId;
    });
  }

  function selectionLabel(control) {
    const level = control.levelById.get(state.selections[control.name]);
    if (!level) return control.name + " (unavailable)";
    return control.name + " = " + formatLevelLabel(control, level);
  }

  function updateSelectionSummary(deviations) {
    if (deviations.length === 0) {
      elements.selectionSummary.textContent = t(
        "基准态 · 全部 16 个参数位于默认基准档位",
        "Baseline · all 16 parameters at baseline level"
      );
      if (elements.activePill) elements.activePill.textContent = "Baseline · Λ = 6 GeV²";
      return;
    }
    elements.selectionSummary.textContent = deviations.map(selectionLabel).join("; ");
    if (elements.activePill) {
      if (deviations.length === 1) {
        elements.activePill.textContent = selectionLabel(deviations[0]);
      } else {
        elements.activePill.textContent = deviations.length + " params modified (not precomputed)";
      }
    }
  }

  function updateControlViews() {
    state.controls.forEach(updateControlView);
  }

  function setResultState(code, message, tone) {
    state.resultStatus = code;
    elements.resultStateCode.textContent = code;
    elements.resultStateMessage.textContent = message;
    elements.resultState.classList.toggle("is-warning", tone === "warning");
    elements.resultState.classList.toggle("is-error", tone === "error");
  }

  function setMetric(name, value) {
    const node = document.querySelector('[data-metric="' + name + '"]');
    if (!node) return;
    if (value === null || value === undefined || !Number.isFinite(Number(value))) {
      node.textContent = "Unavailable";
      node.classList.add("is-unavailable");
    } else {
      node.textContent = formatMetric(value, name);
      node.classList.remove("is-unavailable");
    }
    const deltaNode = document.querySelector('[data-delta="' + name + '"]');
    if (deltaNode) {
      const baseVal = state.baselineExtraction ? Number(state.baselineExtraction[name]) : NaN;
      const curVal = Number(value);
      if (Number.isFinite(baseVal) && Number.isFinite(curVal) && Math.abs(curVal - baseVal) > 5e-4) {
        const d = curVal - baseVal;
        deltaNode.textContent = "(" + (d >= 0 ? "+" : "") + d.toFixed(2) + ")";
        deltaNode.classList.toggle("is-neg", d < 0);
      } else {
        deltaNode.textContent = "";
        deltaNode.classList.remove("is-neg");
      }
    }
  }

  function setAuditValue(value) {
    const node = document.querySelector('[data-audit="alpha_literal"]');
    if (!node) return;
    if (value === null || value === undefined || !Number.isFinite(Number(value))) {
      node.textContent = "Unavailable";
      return;
    }
    node.textContent = formatMetric(value, "alpha");
  }

  function clearMetrics() {
    ["alpha", "f_pi_MeV", "f_a1_MeV", "Pi0_GeV2", "Pi1_GeV2"].forEach(function (name) {
      setMetric(name, null);
    });
    setAuditValue(null);
    state.lastResult = null;
  }

  function renderResult(result, statusCode, message) {
    const extraction = result && result.extraction;
    if (!extraction) {
      clearMetrics();
      setResultState("RESULT_NOT_AVAILABLE", "The selected result has no extraction object.", "error");
      return;
    }
    const allFinite = ["alpha", "f_pi_MeV", "f_a1_MeV", "Pi0_GeV2", "Pi1_GeV2"].every(function (k) {
      return extraction[k] !== null && extraction[k] !== undefined && Number.isFinite(Number(extraction[k]));
    });
    setMetric("alpha", extraction.alpha);
    setMetric("f_pi_MeV", extraction.f_pi_MeV);
    setMetric("f_a1_MeV", extraction.f_a1_MeV);
    setMetric("Pi0_GeV2", extraction.Pi0_GeV2);
    setMetric("Pi1_GeV2", extraction.Pi1_GeV2);
    setAuditValue(extraction.alpha_literal);
    state.lastResult = result;
    if (!allFinite) {
      setResultState(
        "RESULT_PARTIAL_EXTRACTION",
        t("所选档位部分提取量为空（如高阶矩 moment_n ≥ 5 无实数 f_π），其余数值仍按实显示。",
          "Selected level has partial null extraction (e.g. non-physical moment_n >= 5 has no real f_pi); finite fields are displayed verbatim."),
        "warning"
      );
      return;
    }
    setResultState(statusCode, message, statusCode === "BASELINE_PRECOMPUTED" ? "ready" : undefined);
  }

  async function getBaselineResult() {
    const baselineDir = state.manifest.baseline && state.manifest.baseline.dir;
    if (!baselineDir) throw new Error("manifest.baseline.dir is missing");
    const result = requireObject(await fetchJson(dataUrl(baselineDir + "/results.json"), "baseline/results.json"), "baseline/results.json");
    if (!result.extraction) throw new Error("baseline/results.json has no extraction object");
    state.baselineExtraction = result.extraction;
    return result;
  }

  async function getParameterResults(control) {
    return requireObject(
      await fetchJson(dataUrl(control.resultFile), control.name + " results.json"),
      control.name + " results.json"
    );
  }

  async function getParameterCharts(control) {
    return requireObject(
      await fetchJson(dataUrl(control.chartsFile), control.name + " charts.json"),
      control.name + " charts.json"
    );
  }

  async function getBaselineCharts() {
    if (state.baselineCharts) return state.baselineCharts;
    const lambdaControl = api.getControl("Lambda") || state.controls[0];
    const data = await getParameterCharts(lambdaControl);
    state.baselineCharts = data;
    return data;
  }

  function findChartSeries(chartObj, levelId, fallbackDefault) {
    if (!chartObj || !Array.isArray(chartObj.series)) return null;
    if (levelId) {
      const exact = chartObj.series.find(function (s) { return s.level_id === levelId; });
      if (exact) return exact;
    }
    if (fallbackDefault) {
      return chartObj.series.find(function (s) { return s.is_default; }) || chartObj.series[0] || null;
    }
    return null;
  }

  function matchMatlabSurfacePair(deviations) {
    if (deviations.length !== 2) return null;
    const names = deviations.map(function (c) { return c.name; }).sort().join("+");
    if (names === "Lambda+alpha") return "lambda_alpha";
    if (names === "Gamma1+Mass1") return "ma1_gamma1";
    if (names === "Lambda+conds_GG") return "lambda_conds_gg";
    return null;
  }

  function updateAnalysisNotice(deviations) {
    const notice = elements.analysisNotice;
    if (!notice) return;
    const is1DTab = state.activeTab === "pion-tab-spectrum" || state.activeTab === "pion-tab-reg" || state.activeTab === "pion-tab-scan";

    if (deviations.length >= 2 && is1DTab) {
      const matchedSurface = matchMatlabSurfacePair(deviations);
      notice.hidden = false;
      notice.classList.remove("is-danger");
      const msg = matchedSurface
        ? t(
            "同时偏离了 " + deviations.map(function (c) { return c.name; }).join(" 与 ") + "：单参数扫描集不进行插值（下方为基准参考曲线），可在「二维联合响应面」中查看该参数对的联合结果。",
            "Multiple parameters modified (" + deviations.map(function (c) { return c.name; }).join(" & ") + "): no interpolation is performed on 1D scans (baseline shown below); joint results for this pair are available in 2D Surfaces."
          )
        : t(
            "同时偏离了 " + deviations.length + " 项参数（COMBINATION_NOT_PRECOMPUTED）：单参数扫描集不进行插值，下方仅显示基准参考曲线。",
            deviations.length + " parameters deviate from baseline (COMBINATION_NOT_PRECOMPUTED): no interpolation is performed; baseline reference curves are displayed below."
          );
      notice.innerHTML = "";
      notice.appendChild(createText("span", "", msg));
      const jumpBtn = createText(
        "button",
        "notice-jump-btn",
        matchedSurface ? t("查看该二维联合响应面 →", "View this 2D surface →") : t("查看二维联合响应面 →", "View 2D surfaces →")
      );
      jumpBtn.type = "button";
      jumpBtn.addEventListener("click", function () {
        if (matchedSurface) selectSurface(matchedSurface);
        activateTab("pion-tab-surfaces");
      });
      notice.appendChild(jumpBtn);
      return;
    }

    const momentCtrl = api.getControl("moment_n");
    const momentLevel = momentCtrl && momentCtrl.levelById.get(state.selections.moment_n);
    if (momentLevel && Number(momentLevel.value) > 0 && is1DTab) {
      notice.hidden = false;
      notice.classList.add("is-danger");
      notice.textContent = t(
        "警告：当前 moment_n = " + momentLevel.value + " > 0，该高阶矩档位明确标记为 NOT_PHYSICAL，仅用于数值稳定性检查，不可作为物理预言。",
        "Warning: moment_n = " + momentLevel.value + " > 0 is explicitly flagged NOT_PHYSICAL (numerical diagnostic only, not a physical prediction)."
      );
      return;
    }

    notice.hidden = true;
    notice.classList.remove("is-danger");
    notice.innerHTML = "";
  }

  function filterFiniteXY(xArr, yArr, positiveX, positiveY) {
    const xs = [];
    const ys = [];
    const n = Math.min((xArr || []).length, (yArr || []).length);
    for (let i = 0; i < n; i += 1) {
      const xv = Number(xArr[i]);
      const yv = Number(yArr[i]);
      if (!Number.isFinite(xv) || !Number.isFinite(yv)) continue;
      if (positiveX && xv <= 0) continue;
      if (positiveY && yv <= 0) continue;
      xs.push(xv);
      ys.push(yv);
    }
    return { x: xs, y: ys };
  }

  function getActiveSeriesContext(deviations) {
    if (deviations.length === 1) {
      return {
        control: deviations[0],
        levelId: state.selections[deviations[0].name],
        isBaseline: false,
      };
    }
    const lambdaControl = api.getControl("Lambda") || state.controls[0];
    return {
      control: lambdaControl,
      levelId: lambdaControl.baselineLevelId,
      isBaseline: true,
    };
  }

  async function renderSpectrumTab(reqId, deviations) {
    const P = window.SciPlot;
    const ctx = getActiveSeriesContext(deviations);
    const chartData = await getParameterCharts(ctx.control);
    const baseData = ctx.isBaseline ? chartData : await getBaselineCharts();
    if (reqId !== state.chartRequest) return;

    const specChart = chartData.charts.spectrum_rho;
    const bwChart = chartData.charts.resonance_lineshape;
    const curSpec = findChartSeries(specChart, ctx.levelId, true);
    const baseSpec = findChartSeries(baseData.charts.spectrum_rho, null, true);
    const curBw = findChartSeries(bwChart, ctx.levelId, true);
    const baseBw = findChartSeries(baseData.charts.resonance_lineshape, null, true);
    if (!curSpec || !curBw) return;

    const d = curSpec.data;
    const traces = [];
    if (!ctx.isBaseline && state.overlayBaseline && baseSpec?.data?.rho_total) {
      traces.push(P.lineTrace(
        baseSpec.data.rho_total.x,
        baseSpec.data.rho_total.y,
        t("基准总谱 <i>ρ</i><sub>base</sub>(<i>s</i>)", "Baseline <i>ρ</i><sub>base</sub>(<i>s</i>)"),
        P.PALETTE.slate,
        { dash: "dot", width: 1.6, opacity: 0.75 }
      ));
    }
    traces.push(
      P.lineTrace(d.rho_total.x, d.rho_total.y, t("总谱 <i>ρ</i>(<i>s</i>)", "Total <i>ρ</i>(<i>s</i>)"), P.PALETTE.blue, { width: 2.3 }),
      P.lineTrace(d.rho_res.x, d.rho_res.y, t("共振项 <i>ρ</i><sub>res</sub>(<i>s</i>)", "Resonance <i>ρ</i><sub>res</sub>(<i>s</i>)"), P.PALETTE.red, { dash: "dash", width: 1.9 }),
      P.lineTrace(d.rho_c.x, d.rho_c.y, t("连续谱 <i>ρ</i><sup>c</sup>(<i>s</i>)", "Continuum <i>ρ</i><sup>c</sup>(<i>s</i>)"), P.PALETTE.green, { dash: "longdash", width: 1.9 }),
      P.lineTrace(d.rho_OPE.x, d.rho_OPE.y, "<i>ρ</i><sup>OPE</sup>(<i>s</i>)", P.PALETTE.black, { dash: "dashdot", width: 1.7 })
    );

    const mPiCtrl = api.getControl("m_pi");
    const mPiVal = Number(mPiCtrl?.levelById.get(state.selections.m_pi)?.value || 0.14);
    const sTh = Math.pow(3 * mPiVal, 2);
    const ma1Ctrl = api.getControl("Mass1");
    const ma1Val = Number(ma1Ctrl?.levelById.get(state.selections.Mass1)?.value || 1.202);
    const sA1 = ma1Val * ma1Val;

    const yAll = [].concat(d.rho_total.y, d.rho_res.y, d.rho_c.y);
    const xMax = Math.max.apply(null, d.rho_total.x);
    const shapes = [
      P.horizontalZeroLine(),
      P.verticalMarker(sTh, P.PALETTE.amber, "dot", 1.2),
      P.verticalMarker(sA1, P.PALETTE.red, "dot", 1.1),
    ];

    const annots = [
      P.annotationBox("<i>s</i><sub>th</sub> = (3<i>m</i><sub>π</sub>)<sup>2</sup>", sTh, 0.96, {
        xref: "x", yref: "paper", xanchor: "left", yanchor: "top",
        bgcolor: "rgba(255,255,255,0.85)", bordercolor: "transparent", borderpad: 2, fontSize: 11, color: P.PALETTE.amber,
      }),
    ];

    P.render("pion-chart-spectrum", traces, P.createLayout({
      height: 390,
      xTitle: "<i>s</i> (GeV<sup>2</sup>)",
      yTitle: "<i>ρ</i>(<i>s</i>)",
      xAxis: { range: [0, xMax * 1.015] },
      yAxis: { range: P.autoRange(yAll, { includeZero: true, padBottom: 0.08, padTop: 0.14 }) },
      shapes: shapes,
      annotations: annots,
    }));

    // Fig. 2: BW lineshape
    const bwTraces = [];
    if (!ctx.isBaseline && state.overlayBaseline && baseBw?.data?.BW1) {
      bwTraces.push(P.lineTrace(
        baseBw.data.BW1.x,
        baseBw.data.BW1.y,
        t("基准 <i>BW</i><sub>base</sub>(<i>s</i>)", "Baseline <i>BW</i><sub>base</sub>(<i>s</i>)"),
        P.PALETTE.slate,
        { dash: "dot", width: 1.6, opacity: 0.75 }
      ));
    }
    bwTraces.push(P.lineTrace(
      curBw.data.BW1.x,
      curBw.data.BW1.y,
      "<i>BW</i><sub><i>a</i><sub>1</sub></sub>(<i>s</i>)",
      P.PALETTE.red,
      { width: 2.2 }
    ));

    P.render("pion-chart-bw", bwTraces, P.createLayout({
      height: 340,
      xTitle: "<i>s</i> (GeV<sup>2</sup>)",
      yTitle: "<i>BW</i><sub><i>a</i><sub>1</sub></sub>(<i>s</i>) (GeV<sup>−2</sup>)",
      xAxis: { range: [0, Math.min(xMax, 6.05)] },
      yAxis: { range: P.autoRange(curBw.data.BW1.y, { includeZero: true, padBottom: 0.04, padTop: 0.14 }) },
      shapes: [P.horizontalZeroLine(), P.verticalMarker(sA1, P.PALETTE.navy || P.PALETTE.blue, "dash", 1.15)],
      annotations: [
        P.annotationBox("<i>M</i><sub><i>a</i><sub>1</sub></sub><sup>2</sup> = " + sA1.toFixed(3) + " GeV<sup>2</sup>", sA1, 0.94, {
          xref: "x", yref: "paper", xanchor: "left", yanchor: "top",
          bgcolor: "rgba(255,255,255,0.88)", bordercolor: "transparent", borderpad: 2, fontSize: 11, color: P.PALETTE.blue,
        }),
      ],
    }));
  }

  async function renderRegularizationTab(reqId, deviations) {
    const P = window.SciPlot;
    const ctx = getActiveSeriesContext(deviations);
    const chartData = await getParameterCharts(ctx.control);
    if (reqId !== state.chartRequest) return;

    const fSeries = findChartSeries(chartData.charts.alpha_fpi_fa1, ctx.levelId, true);
    const qSeries = findChartSeries(chartData.charts.alpha_qoc, ctx.levelId, true);
    const sSeries = findChartSeries(chartData.charts.alpha_stability, ctx.levelId, true);
    if (!fSeries || !qSeries || !sSeries) return;

    const alphaStar = Number(
      (state.lastResult && state.lastResult.extraction && state.lastResult.extraction.alpha) ||
      (state.baselineExtraction && state.baselineExtraction.alpha) ||
      3.74037e-16
    );

    // Fig. 3a: f_pi(alpha) & f_a1(alpha)
    const fpi = filterFiniteXY(fSeries.data.f_pi_alpha.x, fSeries.data.f_pi_alpha.y, true, false);
    const fa1 = filterFiniteXY(fSeries.data.f_a1_alpha.x, fSeries.data.f_a1_alpha.y, true, false);
    const fTraces = [
      P.lineTrace(fpi.x, fpi.y, "<i>f</i><sub>π</sub>(<i>α</i>)", P.PALETTE.blue, { width: 2.2 }),
      P.lineTrace(fa1.x, fa1.y, "<i>f</i><sub><i>a</i><sub>1</sub></sub>(<i>α</i>)", P.PALETTE.red, { dash: "dash", width: 2.0 }),
    ];
    const fShapes = Number.isFinite(alphaStar) && alphaStar > 0 ? [P.verticalMarker(alphaStar, P.PALETTE.amber, "dash", 1.35)] : [];
    const fAnnots = Number.isFinite(alphaStar) && alphaStar > 0 ? [
      P.annotationBox("<i>α</i><sub>opt</sub> = " + alphaStar.toExponential(2), 0.03, 0.96, {
        xanchor: "left", yanchor: "top", bordercolor: P.PALETTE.amber, fontSize: 11.5,
      }),
    ] : [];

    P.render("pion-chart-alpha-f", fTraces, P.createLayout({
      height: 340,
      xTitle: "<i>α</i>",
      yTitle: "<i>f</i><sub>π</sub>, <i>f</i><sub><i>a</i><sub>1</sub></sub> (MeV)",
      xAxis: { log: true, dtick: 2 },
      yAxis: { range: P.autoRange([].concat(fpi.y, fa1.y), { padBottom: 0.08, padTop: 0.12 }) },
      shapes: fShapes,
      annotations: fAnnots,
      legend: { x: 0.98, y: 0.56, xanchor: "right", yanchor: "middle" },
    }));

    // Fig. 3b: Q(alpha)
    const qoc = filterFiniteXY(qSeries.data.qoc.x, qSeries.data.qoc.y, true, true);
    P.render("pion-chart-alpha-qoc", [
      P.lineTrace(qoc.x, qoc.y, "<i>Q</i>(<i>α</i>)", P.PALETTE.green, { width: 2.1 }),
    ], P.createLayout({
      height: 310,
      showlegend: false,
      xTitle: "<i>α</i>",
      yTitle: "<i>Q</i>(<i>α</i>)",
      xAxis: { log: true, dtick: 4 },
      yAxis: { log: true, dtick: 1 },
      shapes: fShapes,
      margin: { l: 66, r: 16, t: 14, b: 56 },
    }));

    // Fig. 3c: Relative linear residual
    const res = filterFiniteXY(sSeries.data.residual.x, sSeries.data.residual.y, true, true);
    P.render("pion-chart-alpha-stab", [
      P.lineTrace(res.x, res.y, "‖<i>Tx</i>−<i>b</i>‖/‖<i>b</i>‖", P.PALETTE.purple, { width: 2.1 }),
    ], P.createLayout({
      height: 310,
      showlegend: false,
      xTitle: "<i>α</i>",
      yTitle: "‖<i>T x</i> − <i>b</i>‖ / ‖<i>b</i>‖",
      xAxis: { log: true, dtick: 4 },
      yAxis: { log: true, dtick: 1 },
      shapes: fShapes,
      margin: { l: 66, r: 16, t: 14, b: 56 },
    }));
  }

  async function renderScanTab(reqId) {
    const P = window.SciPlot;
    const control = api.getControl(state.focusedParam) || state.controls[0];
    if (!control) return;
    if (elements.scanParamSelect) elements.scanParamSelect.value = control.name;

    const results = await getParameterResults(control);
    if (reqId !== state.chartRequest) return;

    const levels = results.levels || [];
    const isLog = control.parameter.axis_type === "log";
    const xVals = levels.map(function (lv) { return Number(lv.value); });
    const fpiVals = levels.map(function (lv) {
      const v = lv.extraction && lv.extraction.f_pi_MeV;
      return v !== null && v !== undefined && Number.isFinite(Number(v)) ? Number(v) : null;
    });
    const fa1Vals = levels.map(function (lv) {
      const v = lv.extraction && lv.extraction.f_a1_MeV;
      return v !== null && v !== undefined && Number.isFinite(Number(v)) ? Number(v) : null;
    });

    const selectedLevelId = state.selections[control.name];
    const selectedLevel = levels.find(function (lv) { return lv.level_id === selectedLevelId; }) || levels[control.baselineIndex];
    const selectedX = selectedLevel ? Number(selectedLevel.value) : null;

    const traces = [
      {
        x: xVals,
        y: fpiVals,
        name: "<i>f</i><sub>π</sub> (MeV)",
        type: "scatter",
        mode: "lines+markers",
        connectgaps: false,
        line: { color: P.PALETTE.blue, width: 2.2 },
        marker: { size: 7, symbol: "circle", color: P.PALETTE.blue },
      },
      {
        x: xVals,
        y: fa1Vals,
        name: "<i>f</i><sub><i>a</i><sub>1</sub></sub> (MeV)",
        type: "scatter",
        mode: "lines+markers",
        connectgaps: false,
        line: { color: P.PALETTE.red, width: 2.0, dash: "dash" },
        marker: { size: 7, symbol: "square", color: P.PALETTE.red },
      },
    ];

    // Highlight active level points
    if (selectedLevel && selectedLevel.extraction) {
      const hx = [];
      const hy = [];
      if (Number.isFinite(Number(selectedLevel.extraction.f_pi_MeV))) {
        hx.push(selectedX);
        hy.push(Number(selectedLevel.extraction.f_pi_MeV));
      }
      if (Number.isFinite(Number(selectedLevel.extraction.f_a1_MeV))) {
        hx.push(selectedX);
        hy.push(Number(selectedLevel.extraction.f_a1_MeV));
      }
      if (hx.length) {
        traces.push({
          x: hx,
          y: hy,
          name: t("当前滑块档位", "Selected slider level"),
          type: "scatter",
          mode: "markers",
          marker: { size: 11, symbol: "diamond-open", color: P.PALETTE.amber, line: { width: 2.2, color: P.PALETTE.amber } },
        });
      }
    }

    const shapes = selectedX !== null && (!isLog || selectedX > 0)
      ? [P.verticalMarker(selectedX, P.PALETTE.amber, "dot", 1.35)]
      : [];

    const xTitle = PARAM_DISPLAY_HTML[control.name] || control.name;
    const yFinite = [].concat(fpiVals, fa1Vals).filter(function (v) { return v !== null; });

    if (elements.scanFigTitle) {
      elements.scanFigTitle.textContent = t(
        "单参数扫描：" + displayParameterName(control) + " (" + levels.length + " 档)",
        "1D Parameter Scan: " + displayParameterName(control) + " (" + levels.length + " levels)"
      );
    }
    if (elements.scanParamHint) {
      elements.scanParamHint.textContent = t(
        "当前取值：" + formatLevelLabel(control, control.levelById.get(selectedLevelId)),
        "Current: " + formatLevelLabel(control, control.levelById.get(selectedLevelId))
      );
    }

    P.render("pion-chart-level-scan", traces, P.createLayout({
      height: 390,
      xTitle: xTitle,
      yTitle: "<i>f</i><sub>π</sub>, <i>f</i><sub><i>a</i><sub>1</sub></sub> (MeV)",
      xAxis: isLog ? { log: true, dtick: 1 } : {},
      yAxis: { range: P.autoRange(yFinite, { padBottom: 0.1, padTop: 0.14 }) },
      shapes: shapes,
      legend: { x: 0.98, y: 0.56, xanchor: "right", yanchor: "middle" },
    }));

    if (elements.captionLevelScan) {
      const warnSuffix = control.name === "moment_n"
        ? t(" 注意：n > 0 标记为 NOT_PHYSICAL，且 n = 5, 6 无实数 f_π 提取。", " Note: n > 0 is marked NOT_PHYSICAL, and n = 5, 6 have no real f_π extraction.")
        : "";
      elements.captionLevelScan.innerHTML = t(
        "<strong>Fig. 4.</strong> 其余 15 个参数固定于基准值时，<em>f</em><sub>π</sub>（蓝实线圆点）与 <em>f</em><sub><em>a</em><sub>1</sub></sub>（红虚线方块）随 " + xTitle + " 的单参数扫描轨迹；橙色菱形标示当前滑块所在档位。" + warnSuffix,
        "<strong>Fig. 4.</strong> Single-parameter scan of <em>f</em><sub>π</sub> (blue circles) and <em>f</em><sub><em>a</em><sub>1</sub></sub> (red squares) versus " + xTitle + " with all other 15 parameters held at baseline; amber diamond marks the current slider level." + warnSuffix
      );
    }

    // Build exact per-level numeric table
    if (elements.scanTableWrap) {
      const baseFpi = state.baselineExtraction ? Number(state.baselineExtraction.f_pi_MeV) : NaN;
      const baseFa1 = state.baselineExtraction ? Number(state.baselineExtraction.f_a1_MeV) : NaN;
      const rows = levels.map(function (lv, idx) {
        const ext = lv.extraction || {};
        const fpi = ext.f_pi_MeV !== null && ext.f_pi_MeV !== undefined ? Number(ext.f_pi_MeV) : NaN;
        const fa1 = ext.f_a1_MeV !== null && ext.f_a1_MeV !== undefined ? Number(ext.f_a1_MeV) : NaN;
        const aVal = ext.alpha !== null && ext.alpha !== undefined ? Number(ext.alpha) : NaN;
        const isBase = lv.level_id === control.baselineLevelId;
        const isCur = lv.level_id === selectedLevelId;
        const isWarn = control.name === "moment_n" && Number(lv.value) > 0;
        const cls = [isCur ? "is-active-row" : "", isBase ? "is-base-row" : "", isWarn ? "is-warn-row" : ""].filter(Boolean).join(" ");
        const dfpi = Number.isFinite(fpi) && Number.isFinite(baseFpi) ? ((fpi - baseFpi) >= 0 ? "+" : "") + (fpi - baseFpi).toFixed(3) : "--";
        const dfa1 = Number.isFinite(fa1) && Number.isFinite(baseFa1) ? ((fa1 - baseFa1) >= 0 ? "+" : "") + (fa1 - baseFa1).toFixed(3) : "--";
        return '<tr class="' + cls + '">' +
          "<td>" + (idx + 1) + "</td>" +
          '<td class="num">' + formatLevelLabel(control, lv) + "</td>" +
          '<td class="num">' + (Number.isFinite(fpi) ? fpi.toFixed(4) : "Unavailable") + "</td>" +
          '<td class="num">' + dfpi + "</td>" +
          '<td class="num">' + (Number.isFinite(fa1) ? fa1.toFixed(4) : "Unavailable") + "</td>" +
          '<td class="num">' + dfa1 + "</td>" +
          '<td class="num">' + (Number.isFinite(aVal) ? aVal.toExponential(3) : "--") + "</td>" +
          "</tr>";
      }).join("");

      elements.scanTableWrap.innerHTML =
        '<div class="sci-table-caption">' + t("表 · " + control.name + " 各档位提取结果（★ 为基准档位）", "Table · Extracted Observables for " + control.name + " (★ = Baseline)") + "</div>" +
        '<table class="sci-table">' +
        "<thead><tr>" +
        "<th>" + t("档位", "Level") + "</th>" +
        '<th class="num">' + t("参数取值", "Value") + "</th>" +
        '<th class="num">f<sub>π</sub> (MeV)</th>' +
        '<th class="num">Δf<sub>π</sub></th>' +
        '<th class="num">f<sub>a₁</sub> (MeV)</th>' +
        '<th class="num">Δf<sub>a₁</sub></th>' +
        '<th class="num">α<sub>opt</sub></th>' +
        "</tr></thead>" +
        "<tbody>" + rows + "</tbody>" +
        "</table>";
    }
  }

  async function renderSensitivityTab(reqId) {
    const P = window.SciPlot;
    if (!state.sensitivityData) {
      state.sensitivityData = await fetchJson(dataUrl(SENSITIVITY_PATH), SENSITIVITY_PATH);
    }
    if (reqId !== state.chartRequest) return;

    const allParams = state.sensitivityData.parameters || [];
    const physAndNum = allParams.filter(function (p) { return !p.physical_warning; });
    const nonPhysical = allParams.filter(function (p) { return p.physical_warning; });

    const sortKey = state.sensSort === "f_a1" ? "span_f_a1_MeV" : "span_f_pi_MeV";
    const sortedAsc = physAndNum.slice().sort(function (a, b) {
      return Number(a[sortKey]) - Number(b[sortKey]);
    });

    const yLabels = sortedAsc.map(function (p) {
      const tag = p.classification === "ACTIVE_NUMERICAL" ? " [num]" : "";
      return p.name + tag;
    });

    const traces = [
      {
        type: "bar",
        orientation: "h",
        name: "Δ<i>f</i><sub>π</sub> (MeV)",
        y: yLabels,
        x: sortedAsc.map(function (p) { return p.span_f_pi_MeV; }),
        marker: { color: P.PALETTE.blue },
        hovertemplate: "%{y}<br>Δf_π = %{x:.3f} MeV<extra></extra>",
      },
      {
        type: "bar",
        orientation: "h",
        name: "Δ<i>f</i><sub><i>a</i><sub>1</sub></sub> (MeV)",
        y: yLabels,
        x: sortedAsc.map(function (p) { return p.span_f_a1_MeV; }),
        marker: { color: P.PALETTE.red },
        hovertemplate: "%{y}<br>Δf_a1 = %{x:.3f} MeV<extra></extra>",
      },
    ];

    const maxSpan = Math.max.apply(null, sortedAsc.map(function (p) {
      return Math.max(Number(p.span_f_pi_MeV), Number(p.span_f_a1_MeV));
    }));

    P.render("pion-chart-sensitivity", traces, P.createLayout({
      height: 510,
      barmode: "group",
      xTitle: t("峰–峰值变化跨度 Δ<i>f</i> (MeV)", "Peak-to-Peak Spread Δ<i>f</i> (MeV)"),
      yTitle: "",
      xAxis: { range: [0, maxSpan * 1.14] },
      yAxis: { type: "category" },
      margin: { l: 138, r: 20, t: 14, b: 56 },
      legend: { x: 0.97, y: 0.05, xanchor: "right", yanchor: "bottom" },
    }));

    if (elements.momentCallout && nonPhysical.length) {
      const mn = nonPhysical[0];
      elements.momentCallout.innerHTML = t(
        "<strong>已单独隔离的非物理参数（NOT_PHYSICAL）：</strong><code>moment_n</code>（矩阶数 n = 0..6，仅 5/7 档位存在实数 f<sub>π</sub>，跨度 Δf<sub>π</sub> = " + mn.span_f_pi_MeV.toFixed(2) + " MeV、Δf<sub>a₁</sub> = " + mn.span_f_a1_MeV.toFixed(2) + " MeV）用于检验高阶减除矩，不纳入上方物理不确定度排序。",
        "<strong>Isolated Non-Physical Diagnostic (NOT_PHYSICAL):</strong> <code>moment_n</code> (moment index n = 0..6; finite f<sub>π</sub> on 5/7 levels, Δf<sub>π</sub> = " + mn.span_f_pi_MeV.toFixed(2) + " MeV, Δf<sub>a₁</sub> = " + mn.span_f_a1_MeV.toFixed(2) + " MeV) is separated from the physical sensitivity ranking above."
      );
    }

    if (elements.sensTableWrap) {
      const tableList = sortedAsc.slice().reverse().concat(nonPhysical);
      const rows = tableList.map(function (p) {
        const unit = p.name === "alpha" || p.name === "moment_n" ? "" : (" " + String(p.unit || "").replace("GeV^2", "GeV²").replace("GeV^4", "GeV⁴"));
        const rangeStr = formatShort(p.range[0], p.name) + " – " + formatShort(p.range[1], p.name) + unit;
        const typeStr = p.physical_warning ? "NOT_PHYSICAL" : (p.classification === "ACTIVE_NUMERICAL" ? "Numerical" : "Physical");
        return '<tr class="' + (p.physical_warning ? "is-warn-row" : "") + '">' +
          "<td><strong>" + p.name + "</strong></td>" +
          "<td>" + typeStr + "</td>" +
          '<td class="num">' + rangeStr + "</td>" +
          '<td class="num">' + p.min_f_pi_MeV.toFixed(2) + " – " + p.max_f_pi_MeV.toFixed(2) + "</td>" +
          '<td class="num"><strong>' + p.span_f_pi_MeV.toFixed(3) + "</strong></td>" +
          '<td class="num">' + p.min_f_a1_MeV.toFixed(2) + " – " + p.max_f_a1_MeV.toFixed(2) + "</td>" +
          '<td class="num"><strong>' + p.span_f_a1_MeV.toFixed(3) + "</strong></td>" +
          "</tr>";
      }).join("");

      elements.sensTableWrap.innerHTML =
        '<div class="sci-table-caption">' + t("表 · 全部 16 项扫描参数全局敏感度汇总（108 组预计算档位）", "Table · Global Sensitivity Summary Across All 16 Scan Parameters (108 Precomputed Levels)") + "</div>" +
        '<table class="sci-table">' +
        "<thead><tr>" +
        "<th>" + t("参数", "Parameter") + "</th>" +
        "<th>" + t("类别", "Class") + "</th>" +
        '<th class="num">' + t("扫描区间", "Scan Range") + "</th>" +
        '<th class="num">f<sub>π</sub> min–max (MeV)</th>' +
        '<th class="num">Δf<sub>π</sub> (MeV)</th>' +
        '<th class="num">f<sub>a₁</sub> min–max (MeV)</th>' +
        '<th class="num">Δf<sub>a₁</sub> (MeV)</th>' +
        "</tr></thead>" +
        "<tbody>" + rows + "</tbody>" +
        "</table>";
    }
  }

  function selectSurface(surfaceId) {
    state.activeSurfaceId = surfaceId;
    document.querySelectorAll("[data-surface-id]").forEach(function (btn) {
      btn.classList.toggle("is-active", btn.dataset.surfaceId === surfaceId);
    });
    const showEta = surfaceId === "ma1_gamma1";
    if (elements.btnObsEta) elements.btnObsEta.hidden = !showEta;
    if (!showEta && state.activeSurfaceObs === "eta") {
      selectSurfaceObs("f_pi_MeV");
    }
  }

  function selectSurfaceObs(obsKey) {
    state.activeSurfaceObs = obsKey;
    document.querySelectorAll("[data-surface-obs]").forEach(function (btn) {
      btn.classList.toggle("is-active", btn.dataset.surfaceObs === obsKey);
    });
  }

  async function renderSurfacesTab(reqId) {
    const P = window.SciPlot;
    if (!state.matlabExtData) {
      state.matlabExtData = await fetchJson(dataUrl(MATLAB_EXT_PATH), MATLAB_EXT_PATH);
    }
    if (reqId !== state.chartRequest) return;

    const ext = state.matlabExtData;
    const prov = ext.provenance || {};

    const surf = ext.surfaces && ext.surfaces[state.activeSurfaceId];
    if (!surf) return;

    const obsKey = surf[state.activeSurfaceObs] ? state.activeSurfaceObs : "f_pi_MeV";
    const matrix = surf[obsKey];
    const xVals = surf.x_values;
    const yVals = surf.y_values;

    const obsMeta = {
      f_pi_MeV: { label: "<i>f</i><sub>π</sub> (MeV)", plain: "fπ (MeV)", digits: 2 },
      f_a1_MeV: { label: "<i>f</i><sub><i>a</i><sub>1</sub></sub> (MeV)", plain: "fa₁ (MeV)", digits: 2 },
      eta: { label: "<i>η</i> (BW normalization)", plain: "η", digits: 4 },
    }[obsKey];

    const xAxisTitleMap = {
      Lambda: "Λ (GeV<sup>2</sup>)",
      Mass1: "<i>M</i><sub><i>a</i><sub>1</sub></sub> (GeV)",
    };

    function formatSliceName(rowIdx) {
      if (state.activeSurfaceId === "lambda_alpha") {
        const a = surf.alpha_values[rowIdx];
        const star = nearlyEqual(a, prov.baseline_alpha_ref) ? " ★" : "";
        return "<i>α</i> = " + Number(a).toExponential(2) + star;
      }
      if (state.activeSurfaceId === "ma1_gamma1") {
        const g = yVals[rowIdx];
        const star = nearlyEqual(g, 0.422) ? " ★" : "";
        return "Γ<sub><i>a</i><sub>1</sub></sub> = " + g.toFixed(3) + " GeV" + star;
      }
      const gg = yVals[rowIdx];
      const star = nearlyEqual(gg, 0.07) ? " ★" : "";
      return "⟨<i>α</i><sub>s</sub><i>G</i><sup>2</sup>⟩ = " + gg.toFixed(2) + " GeV<sup>4</sup>" + star;
    }

    const traces = [];
    const allZ = [];
    for (let r = 0; r < matrix.length; r += 1) {
      const style = P.SLICE_PALETTE[r % P.SLICE_PALETTE.length];
      const row = matrix[r];
      row.forEach(function (v) { if (Number.isFinite(Number(v))) allZ.push(Number(v)); });
      traces.push({
        x: xVals,
        y: row,
        name: formatSliceName(r),
        type: "scatter",
        mode: "lines+markers",
        line: { color: style.color, width: 1.9, dash: style.dash },
        marker: { size: 6.5, symbol: style.symbol, color: style.color },
      });
    }

    if (elements.surfaceFigTitle) {
      elements.surfaceFigTitle.textContent = t(surf.title_zh, surf.title_en) + " — " + obsMeta.plain;
    }

    P.render("pion-chart-surface", traces, P.createLayout({
      height: 410,
      xTitle: xAxisTitleMap[surf.x_name] || surf.x_name,
      yTitle: obsMeta.label,
      yAxis: { range: P.autoRange(allZ, { padBottom: 0.08, padTop: 0.14 }) },
      legend: { x: 1.02, y: 1, xanchor: "left", yanchor: "top", font: { size: 11.5 } },
      margin: { l: 74, r: 165, t: 16, b: 60 },
    }));

    if (elements.captionSurface) {
      elements.captionSurface.innerHTML = t(
        "<strong>Fig. 6.</strong> " + surf.title_zh + "（" + matrix.length + "×" + xVals.length + " 网格）。各曲线对应第二参数的固定切片（★ 为基准切片）。",
        "<strong>Fig. 6.</strong> " + surf.title_en + " (" + matrix.length + "×" + xVals.length + " grid). Curves show fixed-parameter slices (★ = baseline slice)."
      );
    }

    // Build color-tinted numeric matrix table
    if (elements.surfaceTableWrap) {
      const zMin = Math.min.apply(null, allZ);
      const zMax = Math.max.apply(null, allZ);
      const zSpan = Math.max(zMax - zMin, 1e-12);

      function isBaseCell(r, c) {
        if (state.activeSurfaceId === "lambda_alpha") {
          return nearlyEqual(xVals[c], 6) && nearlyEqual(surf.alpha_values[r], prov.baseline_alpha_ref);
        }
        if (state.activeSurfaceId === "ma1_gamma1") {
          return nearlyEqual(xVals[c], 1.202) && nearlyEqual(yVals[r], 0.422);
        }
        return nearlyEqual(xVals[c], 6) && nearlyEqual(yVals[r], 0.07);
      }

      const cornerLabel = state.activeSurfaceId === "lambda_alpha"
        ? "α \\ Λ (GeV²)"
        : state.activeSurfaceId === "ma1_gamma1"
          ? "Γ_a1 \\ M_a1 (GeV)"
          : "⟨αsG²⟩ \\ Λ (GeV²)";

      const headCols = xVals.map(function (xv) {
        return '<th class="num">' + formatShort(xv, surf.x_name) + "</th>";
      }).join("");

      const bodyRows = matrix.map(function (row, r) {
        const rowHeader = state.activeSurfaceId === "lambda_alpha"
          ? Number(surf.alpha_values[r]).toExponential(2)
          : yVals[r].toFixed(state.activeSurfaceId === "ma1_gamma1" ? 3 : 2);
        const cells = row.map(function (val, c) {
          const norm = (Number(val) - zMin) / zSpan;
          const bg = "rgba(0, 68, 136, " + (0.04 + 0.16 * norm).toFixed(3) + ")";
          const baseCls = isBaseCell(r, c) ? " is-baseline-cell" : "";
          return '<td class="num' + baseCls + '" style="background:' + bg + '">' +
            Number(val).toFixed(obsMeta.digits) + (baseCls ? " ★" : "") + "</td>";
        }).join("");
        return '<tr><th class="row-hdr">' + rowHeader + "</th>" + cells + "</tr>";
      }).join("");

      elements.surfaceTableWrap.innerHTML =
        '<div class="sci-table-caption">' +
        t("表 · 二维联合扫描数值矩阵：" + obsMeta.plain + "（黑框 ★ 为基准解）",
          "Table · 2D Joint Scan Numeric Matrix: " + obsMeta.plain + " (Framed ★ = Baseline)") +
        "</div>" +
        '<table class="sci-table sci-matrix">' +
        "<thead><tr><th>" + cornerLabel + "</th>" + headCols + "</tr></thead>" +
        "<tbody>" + bodyRows + "</tbody>" +
        "</table>";
    }
  }

  async function renderActiveTab() {
    if (!state.ready || !window.SciPlot) return;
    const reqId = ++state.chartRequest;
    const deviations = getDeviations();
    updateAnalysisNotice(deviations);
    try {
      if (state.activeTab === "pion-tab-spectrum") {
        await renderSpectrumTab(reqId, deviations);
      } else if (state.activeTab === "pion-tab-reg") {
        await renderRegularizationTab(reqId, deviations);
      } else if (state.activeTab === "pion-tab-scan") {
        await renderScanTab(reqId);
      } else if (state.activeTab === "pion-tab-sens") {
        await renderSensitivityTab(reqId);
      } else if (state.activeTab === "pion-tab-surfaces") {
        await renderSurfacesTab(reqId);
      }
    } catch (err) {
      if (elements.analysisNotice) {
        elements.analysisNotice.hidden = false;
        elements.analysisNotice.classList.add("is-danger");
        elements.analysisNotice.textContent = "Chart rendering error: " + err.message;
      }
    }
  }

  function activateTab(tabPanelId) {
    state.activeTab = tabPanelId;
    document.querySelectorAll('.pion-tabs [role="tab"]').forEach(function (tab) {
      const on = tab.getAttribute("aria-controls") === tabPanelId;
      tab.classList.toggle("is-active", on);
      tab.setAttribute("aria-selected", on ? "true" : "false");
    });
    document.querySelectorAll('.analysis-panel [role="tabpanel"]').forEach(function (panel) {
      const on = panel.id === tabPanelId;
      panel.classList.toggle("is-active", on);
      panel.hidden = !on;
    });
    void renderActiveTab();
  }

  async function updateResultAndCharts() {
    if (!state.ready) return;
    const requestId = ++state.resultRequest;
    const deviations = getDeviations();
    updateSelectionSummary(deviations);
    updateControlViews();
    clearMetrics();

    if (deviations.length >= 2) {
      setResultState(
        "COMBINATION_NOT_PRECOMPUTED",
        t("当前多参数组合未在单参数扫描集中预计算，不进行插值。",
          "This multi-parameter combination is not precomputed in the 1D scan set; no interpolation is applied."),
        "warning"
      );
      await renderActiveTab();
      return;
    }

    setResultState("LOADING", t("正在读取结果…", "Loading result…"));
    try {
      if (deviations.length === 0) {
        const result = await getBaselineResult();
        if (requestId !== state.resultRequest) return;
        renderResult(result, "BASELINE_PRECOMPUTED", t("当前显示基准参数组合的预计算解。", "Displaying the precomputed baseline solution."));
      } else {
        const dev = deviations[0];
        const results = await getParameterResults(dev);
        if (requestId !== state.resultRequest) return;
        const level = (results.levels || []).find(function (entry) {
          return entry.level_id === state.selections[dev.name];
        });
        if (!level) throw new Error(dev.name + " results.json missing " + state.selections[dev.name]);
        if (level.status !== "ok") {
          clearMetrics();
          setResultState("RESULT_NOT_AVAILABLE", dev.name + " " + level.level_id + " status is " + level.status, "error");
        } else {
          renderResult(level, "SINGLE_PARAMETER_PRECOMPUTED", t("单参数扫描解（其余参数固定于基准值）。", "Single-parameter scan solution (all other parameters at baseline)."));
        }
      }
      await renderActiveTab();
    } catch (error) {
      if (requestId !== state.resultRequest) return;
      clearMetrics();
      setResultState("DATA_ERROR", error.message, "error");
    }
  }

  function resetToBaseline() {
    if (!state.ready) return;
    state.controls.forEach(function (control) {
      state.selections[control.name] = control.baselineLevelId;
      control.currentLevelId = control.baselineLevelId;
    });
    state.focusedParam = "Lambda";
    if (elements.scanParamSelect) elements.scanParamSelect.value = "Lambda";
    updateControlViews();
    void updateResultAndCharts();
  }

  function setValidationStatus(manifest) {
    const numerical = String(manifest.numerical_validation || "").replace(/^NUMERICAL_VALIDATION_/, "");
    const physical = String(manifest.physical_validation || "").replace(/^PHYSICAL_VALIDATION_/, "");
    elements.numericalValidation.textContent = numerical || "UNKNOWN";
    elements.physicalValidation.textContent = physical || "UNKNOWN";
  }

  function getSnapshot() {
    return {
      ready: state.ready,
      controlCount: state.controls.length,
      levelCounts: state.controls.reduce(function (output, control) {
        output[control.name] = control.levels.length;
        return output;
      }, {}),
      selections: Object.assign({}, state.selections),
      baselineSelections: Object.assign({}, state.baselineSelections),
      resultStatus: state.resultStatus,
      activeTab: state.activeTab,
      metrics: state.lastResult && state.lastResult.extraction ? {
        alpha: state.lastResult.extraction.alpha,
        f_pi_MeV: state.lastResult.extraction.f_pi_MeV,
        f_a1_MeV: state.lastResult.extraction.f_a1_MeV,
        Pi0_GeV2: state.lastResult.extraction.Pi0_GeV2,
        Pi1_GeV2: state.lastResult.extraction.Pi1_GeV2,
      } : null,
    };
  }

  function bindInteractiveUI() {
    // Journal preset switcher (APS / EPJC)
    const presetButtons = document.querySelectorAll("[data-journal-preset]");
    function syncPresetButtons() {
      const activeId = window.SciPlot ? window.SciPlot.getPreset().id : "aps";
      presetButtons.forEach(function (btn) {
        btn.classList.toggle("is-active", btn.dataset.journalPreset === activeId);
      });
    }
    syncPresetButtons();
    presetButtons.forEach(function (btn) {
      btn.addEventListener("click", function () {
        if (!window.SciPlot) return;
        window.SciPlot.setPreset(btn.dataset.journalPreset);
        syncPresetButtons();
        void renderActiveTab();
      });
    });

    // Baseline overlay checkbox
    if (elements.baselineOverlay) {
      state.overlayBaseline = elements.baselineOverlay.checked;
      elements.baselineOverlay.addEventListener("change", function () {
        state.overlayBaseline = elements.baselineOverlay.checked;
        void renderActiveTab();
      });
    }

    // Tabs
    document.querySelectorAll('.pion-tabs [role="tab"]').forEach(function (tab) {
      tab.addEventListener("click", function () {
        activateTab(tab.getAttribute("aria-controls"));
      });
    });

    // Tab 3 parameter dropdown
    if (elements.scanParamSelect) {
      elements.scanParamSelect.addEventListener("change", function () {
        state.focusedParam = elements.scanParamSelect.value;
        updateControlViews();
        if (state.activeTab === "pion-tab-scan") void renderActiveTab();
      });
    }

    // Tab 4 sensitivity sort buttons
    document.querySelectorAll("[data-sens-sort]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        state.sensSort = btn.dataset.sensSort;
        document.querySelectorAll("[data-sens-sort]").forEach(function (b) {
          b.classList.toggle("is-active", b === btn);
        });
        void renderActiveTab();
      });
    });

    // Tab 5 MATLAB 2D surface buttons & observable buttons
    document.querySelectorAll("[data-surface-id]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        selectSurface(btn.dataset.surfaceId);
        void renderActiveTab();
      });
    });
    document.querySelectorAll("[data-surface-obs]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        selectSurfaceObs(btn.dataset.surfaceObs);
        void renderActiveTab();
      });
    });

    // Export buttons (SVG / 600 DPI PNG / CSV)
    document.querySelectorAll("[data-export-chart]").forEach(function (btn) {
      btn.addEventListener("click", async function () {
        if (!window.SciPlot) return;
        const chartId = btn.dataset.exportChart;
        const fmt = btn.dataset.exportFmt;
        const baseName = btn.dataset.exportName || chartId;
        try {
          if (fmt === "csv") {
            window.SciPlot.exportCsv(chartId, baseName, [
              "Workbench: Pion BFT Research Workbench",
              "Selection: " + (elements.selectionSummary ? elements.selectionSummary.textContent : ""),
              "Numerical validation: PASS | Physical validation: PENDING",
            ]);
          } else {
            await window.SciPlot.exportPlot(chartId, fmt, baseName);
          }
        } catch (err) {
          setDataStatus("Export error: " + err.message, true);
        }
      });
    });

    // Watch body[data-language] mutations triggered by script.js
    const observer = new MutationObserver(function () {
      document.querySelectorAll(".parameter-group-title[data-classification]").forEach(function (h) {
        h.textContent = classifyLabel(h.dataset.classification);
      });
      const totalLevels = state.controls.reduce(function (acc, c) { return acc + c.levels.length; }, 0);
      if (state.controls.length) {
        elements.parameterSummary.textContent = t(
          state.controls.length + " 项扫描参数 · " + totalLevels + " 个离散档位",
          state.controls.length + " scan parameters · " + totalLevels + " discrete levels"
        );
        setDataStatus(t(
          state.controls.length + " 项参数 · " + totalLevels + " 档扫描 · 3 组二维响应面",
          state.controls.length + " parameters · " + totalLevels + " scan levels · 3 2D surfaces"
        ), false);
      }
      updateControlViews();
      updateSelectionSummary(getDeviations());
      void renderActiveTab();
    });
    observer.observe(document.body, { attributes: true, attributeFilter: ["data-language"] });

    // Responsive resize
    let resizeTimer = null;
    window.addEventListener("resize", function () {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(function () {
        if (!window.Plotly) return;
        document.querySelectorAll(".pion-tab-panel.is-active .pion-plot").forEach(function (node) {
          if (node.data && node.data.length) window.Plotly.Plots.resize(node);
        });
      }, 160);
    });
  }

  async function bootstrap() {
    try {
      const manifest = requireObject(await fetchJson(dataUrl(MANIFEST_PATH), "research-data/manifest.json"), "research-data/manifest.json");
      const catalogPath = manifest.entry_points && manifest.entry_points.catalog;
      if (!catalogPath) throw new Error("manifest.entry_points.catalog is missing");
      const catalog = requireObject(await fetchJson(dataUrl(catalogPath), "parameter-catalog.json"), "parameter-catalog.json");
      const entries = requireArray(catalog.entries, "parameter-catalog.json entries")
        .filter(function (entry) {
          return (entry.classification === "ACTIVE_PHYSICAL" || entry.classification === "ACTIVE_NUMERICAL") &&
            entry.scan !== null && entry.scan !== undefined;
        });
      if (entries.length !== 16) {
        throw new Error("Expected 16 scan-enabled parameters, found " + entries.length);
      }
      state.manifest = manifest;
      state.catalog = catalog;
      state.controls = await Promise.all(entries.map(function (entry) { return loadControl(manifest, entry); }));
      await getBaselineResult();
      renderControls();
      setValidationStatus(manifest);
      bindInteractiveUI();
      state.ready = true;
      elements.resetButton.disabled = false;
      elements.resetButton.addEventListener("click", resetToBaseline);
      const totalLevels = state.controls.reduce(function (total, control) { return total + control.levels.length; }, 0);
      setDataStatus(t(
        state.controls.length + " 项参数 · " + totalLevels + " 档扫描 · 3 组二维响应面",
        state.controls.length + " parameters · " + totalLevels + " scan levels · 3 2D surfaces"
      ), false);
      await updateResultAndCharts();
      return true;
    } catch (error) {
      state.ready = false;
      setDataStatus("Research data unavailable: " + error.message, true);
      setParameterError("Research data could not be loaded: " + error.message);
      clearMetrics();
      setResultState("DATA_ERROR", "The Pion BFT data package could not be loaded.", "error");
      elements.selectionSummary.textContent = "Unavailable";
      elements.numericalValidation.textContent = "UNKNOWN";
      elements.physicalValidation.textContent = "UNKNOWN";
      return false;
    }
  }

  api.ready = bootstrap();
})();
