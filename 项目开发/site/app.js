import { V2Engine, projectPos } from "./v2-engine.js?v=9";
import { V2PosTagger } from "./pos-tagger.js?v=9";

const EXPECTED_MODEL_SHA256 =
  "4e583348cf2c4481ecb5cf9987305b58124a5a4a3b58ab7fad4dab53dc803a0d";
const EXPECTED_POS_MODEL_SHA256 =
  "e876b7961a2424252d60ea3fdbb6d4e0183a5b8540a130d25bb01c4b32616978";
const SETTINGS_KEY = "childseg.settings.v1";
const SESSION_KEY = "childseg.session-key.v1";
const POS_DEFINITIONS = {
  nz: ["专有名词", "Proper Noun", "PROPN"],
  ng: ["一般名词", "Common Noun", "NOUN"],
  nt: ["时间名词", "Temporal Noun", "NOUN"],
  nl: ["处所名词", "Place Noun", "NOUN"],
  nd: ["方位名词", "Location Noun", "NOUN"],
  vg: ["一般动词", "General Verb", "VERB"],
  vm: ["心理动词", "Psychological Verb", "VERB"],
  vu: ["助动词/情态动词", "Modal Verb", "AUX"],
  vd: ["趋向动词", "Directional Verb", "VERB"],
  a: ["形容词", "Adjective", "ADJ"],
  z: ["状态词", "Stative Adjective", "ADJ"],
  f: ["区别词", "Distinguishing Word", "ADJ"],
  m: ["数词", "Numeral", "NUM"],
  q: ["量词", "Measure Word", "NOUN"],
  r: ["代词", "Pronoun", "PRON"],
  d: ["副词", "Adverb", "ADV"],
  c: ["连词", "Conjunction", "CCONJ"],
  p: ["介词", "Preposition", "ADP"],
  u: ["助词", "Particle", "PART"],
  y: ["语气词", "Modal Particle", "PART"],
  o: ["拟声词", "Onomatopoeia", "INTJ"],
  e: ["叹词", "Interjection", "INTJ"],
  i: ["熟语", "Idiom", "X"],
  ie: ["习用语", "Idiomatic Expression", "X"],
  g: ["语素字", "Morpheme", "X"],
  x: ["非语素字", "Non-morpheme Character", "X"],
  j: ["缩略语", "Abbreviation", "X"],
  h: ["前接成分", "Prefix", "X"],
  k: ["后接成分", "Suffix", "X"],
  wp: ["标点符号", "Punctuation", "PUNCT"],
  ws: ["非汉字字符串", "Non-Chinese Character String", "X"],
};
const POS_LABELS = Object.keys(POS_DEFINITIONS);

const PROVIDER_PRESETS = {
  ecnu: {
    baseUrl: "https://chat.ecnu.edu.cn/open/api/v1",
    model: "ecnu-max",
    protocol: "responses",
  },
  openrouter: {
    baseUrl: "https://openrouter.ai/api/v1",
    model: "openai/gpt-4o-mini",
    protocol: "chat_completions",
  },
  openai: {
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
    protocol: "chat_completions",
  },
  custom: {
    baseUrl: "",
    model: "",
    protocol: "chat_completions",
  },
};

const elements = {
  sourceText: document.querySelector("#sourceText"),
  lineCount: document.querySelector("#lineCount"),
  sampleButton: document.querySelector("#sampleButton"),
  clearButton: document.querySelector("#clearButton"),
  externalMode: document.querySelector("#externalMode"),
  consentWrap: document.querySelector("#consentWrap"),
  externalConsent: document.querySelector("#externalConsent"),
  segmentButton: document.querySelector("#segmentButton"),
  status: document.querySelector("#status"),
  modelBadge: document.querySelector("#modelBadge"),
  modelStatus: document.querySelector("#modelStatus"),
  modelHash: document.querySelector("#modelHash"),
  posModelStatus: document.querySelector("#posModelStatus"),
  externalStatus: document.querySelector("#externalStatus"),
  settingsPanel: document.querySelector("#model-settings"),
  providerPreset: document.querySelector("#providerPreset"),
  providerProtocol: document.querySelector("#providerProtocol"),
  providerBaseUrl: document.querySelector("#providerBaseUrl"),
  providerModel: document.querySelector("#providerModel"),
  providerKey: document.querySelector("#providerKey"),
  providerProxy: document.querySelector("#providerProxy"),
  providerCompatibility: document.querySelector("#providerCompatibility"),
  rememberKey: document.querySelector("#rememberKey"),
  toggleKeyButton: document.querySelector("#toggleKeyButton"),
  testModelButton: document.querySelector("#testModelButton"),
  results: document.querySelector("#results"),
  resultSummary: document.querySelector("#resultSummary"),
  exportBar: document.querySelector("#exportBar"),
  copyButton: document.querySelector("#copyButton"),
  exportJsonButton: document.querySelector("#exportJsonButton"),
  exportCsvButton: document.querySelector("#exportCsvButton"),
  importButton: document.querySelector("#importButton"),
  importFile: document.querySelector("#importFile"),
};

let engine = null;
let posTagger = null;
let modelHash = "";
let posModelHash = "";
let currentProject = null;
let runSequence = 0;

function setStatus(message, tone = "") {
  elements.status.textContent = message;
  elements.status.className = `status ${tone}`.trim();
}

function yieldToBrowser() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function inputType() {
  return document.querySelector('input[name="inputType"]:checked').value;
}

function allProviders() {
  return Array.from(document.querySelectorAll('input[name="inputType"]'));
}

function normalizedLines() {
  const raw = elements.sourceText.value;
  const candidates = inputType() === "conversation" ? raw.split(/\r?\n/) : [raw];
  return candidates
    .map((line) => line.replace(/\s+/g, ""))
    .filter(Boolean);
}

function characterLength(value) {
  return Array.from(value).length;
}

function refreshInputState() {
  const lines = normalizedLines();
  elements.lineCount.textContent = `${lines.length} 条话语`;
  if (externalModeEnabled()) {
    elements.consentWrap.hidden = false;
    elements.segmentButton.textContent = "运行 v2 + 外部模型";
  } else {
    elements.consentWrap.hidden = true;
    elements.externalConsent.checked = false;
    elements.segmentButton.textContent = "运行 v2 分词";
  }
  elements.segmentButton.disabled = !engine;
}

function externalModeEnabled() {
  return elements.externalMode.checked;
}

function loadSavedSettings() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}");
  } catch {
    saved = {};
  }
  const preset = PROVIDER_PRESETS[saved.preset] ? saved.preset : "ecnu";
  elements.providerPreset.value = preset;
  elements.providerProtocol.value =
    saved.protocol || PROVIDER_PRESETS[preset].protocol;
  elements.providerBaseUrl.value =
    saved.baseUrl || PROVIDER_PRESETS[preset].baseUrl;
  elements.providerModel.value = saved.model || PROVIDER_PRESETS[preset].model;
  elements.providerProxy.value = saved.proxy || "";
  elements.rememberKey.checked = Boolean(saved.rememberKey);
  if (elements.rememberKey.checked) {
    elements.providerKey.value = sessionStorage.getItem(SESSION_KEY) || "";
  }
}

function saveSettings() {
  const value = {
    preset: elements.providerPreset.value,
    protocol: elements.providerProtocol.value,
    baseUrl: elements.providerBaseUrl.value.trim(),
    model: elements.providerModel.value.trim(),
    proxy: elements.providerProxy.value.trim(),
    rememberKey: elements.rememberKey.checked,
  };
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(value));
  persistKey();
  updateExternalStatus();
}

function persistKey() {
  if (elements.rememberKey.checked && elements.providerKey.value) {
    sessionStorage.setItem(SESSION_KEY, elements.providerKey.value);
  } else {
    sessionStorage.removeItem(SESSION_KEY);
  }
}

function updateExternalStatus() {
  if (!externalModeEnabled()) {
    elements.externalStatus.textContent = "未启用";
    return;
  }
  const provider = elements.providerPreset.options[
    elements.providerPreset.selectedIndex
  ].textContent;
  const model = elements.providerModel.value.trim() || "未填写模型";
  elements.externalStatus.textContent = `${provider} · ${model}`;
}

function updateProviderCompatibility() {
  const preset = elements.providerPreset.value;
  const hasProxy = Boolean(elements.providerProxy.value.trim());
  elements.providerCompatibility.className = "compatibility-note";
  if (preset === "ecnu" && !hasProxy) {
    elements.providerCompatibility.classList.add("error");
    elements.providerCompatibility.textContent =
      "ECNU 不允许网页直接跨域调用。请填写自己的中转地址，或改用 OpenRouter 直连。";
    return;
  }
  if (preset === "ecnu" && hasProxy) {
    elements.providerCompatibility.classList.add("ready");
    elements.providerCompatibility.textContent =
      "将通过你填写的中转地址调用 ECNU。中转服务会短暂接触 Key，请只使用你信任的服务。";
    return;
  }
  if (preset === "openrouter") {
    elements.providerCompatibility.classList.add("ready");
    elements.providerCompatibility.textContent =
      "OpenRouter 支持浏览器直连，可使用其支持的多种模型。";
    return;
  }
  if (preset === "openai") {
    elements.providerCompatibility.classList.add("error");
    elements.providerCompatibility.textContent =
      "OpenAI 直连可能被浏览器跨域策略阻止；若失败，请填写自己的中转地址。";
    return;
  }
  elements.providerCompatibility.textContent =
    "兼容服务的浏览器直连能力取决于目标 API；失败时请填写自己的中转地址。";
}

function applyPreset() {
  const preset = PROVIDER_PRESETS[elements.providerPreset.value];
  elements.providerProtocol.value = preset.protocol;
  elements.providerBaseUrl.value = preset.baseUrl;
  elements.providerModel.value = preset.model;
  elements.providerKey.value = "";
  sessionStorage.removeItem(SESSION_KEY);
  saveSettings();
  updateProviderCompatibility();
}

function appendToken(container, token, options = {}) {
  const chip = document.createElement("span");
  chip.className = options.unknown ? "token unknown" : "token";
  chip.textContent = token;
  if (options.pos) {
    const tag = document.createElement("small");
    tag.className = "pos-tag";
    const definition = POS_DEFINITIONS[options.pos];
    tag.textContent = `${options.pos}·${definition?.[0] || "其他"}`;
    tag.title = definition
      ? `${definition[0]} / ${definition[1]} · UD≈${definition[2]}`
      : options.pos;
    chip.appendChild(tag);
  }
  container.appendChild(chip);
}

function renderTokenRow(tokens, options = {}) {
  const row = document.createElement("div");
  row.className = "tokens";
  if (!tokens?.length) {
    const empty = document.createElement("span");
    empty.className = "fine-print";
    empty.textContent = options.emptyText || "无结果";
    row.appendChild(empty);
    return row;
  }
  tokens.forEach((token, index) => {
    appendToken(row, token, {
      unknown: options.unknownTokens?.includes(token),
      pos: options.pos?.[index],
    });
  });
  return row;
}

function makeBadge(text, className) {
  const badge = document.createElement("span");
  badge.className = `badge ${className}`;
  badge.textContent = text;
  return badge;
}

function makeModelRow(title, tokens, note, options = {}) {
  const row = document.createElement("div");
  row.className = "model-row";
  const heading = document.createElement("div");
  heading.className = "model-row-heading";
  const name = document.createElement("strong");
  name.textContent = title;
  heading.appendChild(name);
  if (note) {
    const detail = document.createElement("span");
    detail.textContent = note;
    heading.appendChild(detail);
  }
  row.appendChild(heading);
  row.appendChild(renderTokenRow(tokens, options));
  return row;
}

function parseEditedTokens(value) {
  const parts = value.split("|");
  if (!parts.length || parts.some((part) => !part.trim())) {
    throw new Error("词项不能留空；请用竖线分隔不同词项。");
  }
  return parts.map((part) => {
    const token = part.trim();
    if (/\s/.test(token)) {
      throw new Error("单个词项内不能包含空白。");
    }
    return token;
  });
}

function mergeReviewReasons(v2, external, state) {
  const reasons = [];
  if (v2.unknownTokens.length) {
    reasons.push(`v2 含未登录词：${v2.unknownTokens.join(" / ")}`);
  }
  if (v2.posReviewRequired) {
    reasons.push("v2 词性建议包含未见词或参考分歧");
  }
  if (state.externalStatus === "failed") {
    reasons.push("外部模型调用失败");
  } else if (
    external?.tokens &&
    external.tokens.join("|") !== v2.tokens.join("|")
  ) {
    reasons.push("v2 与外部模型的分词边界不一致");
  }
  return reasons;
}

function renderResults(
  v2Rows,
  externalResult = null,
  importedFinals = null,
  analysisMs = null
) {
  currentProject = {
    inputType: inputType(),
    rows: [],
    external: externalResult,
    createdAt: new Date().toISOString(),
  };
  elements.results.replaceChildren();
  const resultsFragment = document.createDocumentFragment();

  let reviewRequired = 0;
  v2Rows.forEach((v2, index) => {
    const externalState = externalResult?.utterances?.[index] || null;
    const external =
      externalState?.status === "succeeded" ? externalState : null;
    const reasons = mergeReviewReasons(v2, external, externalState || {});
    const needsReview = reasons.length > 0;
    if (needsReview) reviewRequired += 1;
    const defaultTokens =
      importedFinals?.[index] || (external?.tokens?.length ? external.tokens : v2.tokens);

    const article = document.createElement("article");
    article.className = "result-item";
    article.dataset.index = String(index);
    article.dataset.defaultTokens = JSON.stringify(defaultTokens);

    const heading = document.createElement("div");
    heading.className = "result-heading";
    const caption = document.createElement("span");
    caption.className = "result-index";
    caption.textContent = `话语 ${index + 1}`;
    heading.append(
      caption,
      needsReview
        ? makeBadge("需要复核", "warning")
        : makeBadge("未发现强制复核条件", "ready")
    );

    const source = document.createElement("blockquote");
    source.className = "source-line";
    source.textContent = v2.text;

    const outputs = document.createElement("div");
    outputs.className = "model-outputs";
    outputs.appendChild(
      makeModelRow(
        "v2 · 浏览器本地",
        v2.tokens,
        `路径分值 ${v2.rawPathScore.toFixed(2)} · 含词性建议`,
        { unknownTokens: v2.unknownTokens, pos: v2.pos }
      )
    );

    if (externalResult) {
      if (external) {
        outputs.appendChild(
          makeModelRow(
            `外部模型 · ${externalResult.providerName}`,
            external.tokens,
            `${external.model || externalResult.model} · ${external.durationMs} ms`,
            {
              pos: external.pos,
              emptyText: "调用失败",
            }
          )
        );
      } else {
        const failed = document.createElement("div");
        failed.className = "model-row";
        const strong = document.createElement("strong");
        strong.textContent = `外部模型 · ${externalResult.providerName}`;
        const error = document.createElement("p");
        error.className = "external-error";
        error.textContent =
          externalState?.error || "调用失败，未生成可用分词。";
        failed.append(strong, error);
        outputs.appendChild(failed);
      }
    }

    const evidence = document.createElement("div");
    evidence.className = "evidence";
    const reliability = document.createElement("p");
    reliability.textContent =
      `${v2.reliability.label}；同层参考整句正确率 ` +
      `${(v2.reliability.referenceExactRate * 100).toFixed(1)}%。`;
    const scoreNote = document.createElement("p");
    scoreNote.textContent =
      "原始路径分值不是已校准概率，不能解释为“本句正确率”。";
    evidence.append(reliability, scoreNote);

    const reason = document.createElement("p");
    reason.className = needsReview ? "review-note active" : "review-note";
    reason.textContent = reasons.length
      ? `复核原因：${reasons.join("；")}`
      : "v2 输出词均在训练词表中，当前未发现强制复核条件。";

    const editLabel = document.createElement("label");
    editLabel.className = "edit-label";
    editLabel.htmlFor = `tokens-${index}`;
    editLabel.textContent = "人工最终分词（用竖线分隔）";
    const editor = document.createElement("textarea");
    editor.id = `tokens-${index}`;
    editor.className = "token-editor";
    editor.rows = 2;
    editor.spellcheck = false;
    editor.value = defaultTokens.join(" | ");

    const switchRow = document.createElement("div");
    switchRow.className = "inline-actions";
    if (external) {
      const useV2 = document.createElement("button");
      useV2.type = "button";
      useV2.className = "text-button";
      useV2.textContent = "采用 v2";
      useV2.addEventListener("click", () => {
        editor.value = v2.tokens.join(" | ");
        editor.dispatchEvent(new Event("input", { bubbles: true }));
      });
      const useExternal = document.createElement("button");
      useExternal.type = "button";
      useExternal.className = "text-button";
      useExternal.textContent = "采用外部模型";
      useExternal.addEventListener("click", () => {
        editor.value = external.tokens.join(" | ");
        editor.dispatchEvent(new Event("input", { bubbles: true }));
      });
      switchRow.append(useV2, useExternal);
    }

    const previewLabel = document.createElement("span");
    previewLabel.className = "fine-print";
    previewLabel.textContent = external
      ? "词性随人工边界按字符覆盖重新投影"
      : "最终词项预览";
    const preview = renderTokenRow(defaultTokens, {
      unknownTokens: v2.unknownTokens,
      pos: external
        ? projectPos(defaultTokens, external.tokens, external.pos)
        : projectPos(defaultTokens, v2.tokens, v2.pos),
    });
    preview.classList.add("preview");

    const reviewLabel = document.createElement("label");
    reviewLabel.className = "review-check";
    const reviewed = document.createElement("input");
    reviewed.type = "checkbox";
    reviewed.dataset.role = "reviewed";
    reviewed.checked = Boolean(importedFinals);
    const reviewedText = document.createElement("span");
    reviewedText.textContent = needsReview
      ? "我已检查模型分歧和最终分词"
      : "我已核对本句（可选）";
    reviewLabel.append(reviewed, reviewedText);

    const editState = document.createElement("p");
    editState.className = "edit-state";
    editState.dataset.role = "edit-state";
    editState.textContent = importedFinals
      ? "已从项目文件恢复人工修订。"
      : "当前采用建议分词。";

    editor.addEventListener("input", () => {
      try {
        const tokens = parseEditedTokens(editor.value);
        if (tokens.join("") !== v2.text) {
          throw new Error("拼接后与原文不一致，请检查是否增删或改动了文字。");
        }
        const changed =
          JSON.stringify(tokens) !== article.dataset.defaultTokens;
        editState.textContent = changed
          ? "已人工修改，导出文件会保留当前结果。"
          : "当前采用建议分词。";
        editState.classList.remove("error");
        preview.replaceChildren(
          ...renderTokenRow(tokens, {
            unknownTokens: v2.unknownTokens,
            pos: external
              ? projectPos(tokens, external.tokens, external.pos)
              : projectPos(tokens, v2.tokens, v2.pos),
          }).children
        );
      } catch (error) {
        editState.textContent = error.message;
        editState.classList.add("error");
      }
    });

    article.append(
      heading,
      source,
      outputs,
      evidence,
      reason,
      editLabel,
      editor,
      switchRow,
      previewLabel,
      preview,
      reviewLabel,
      editState
    );
    resultsFragment.appendChild(article);

    currentProject.rows.push({
      index,
      text: v2.text,
      v2,
      external: externalState,
      reasons,
      reviewRequired: needsReview,
    });
  });
  elements.results.appendChild(resultsFragment);

  const externalCount = externalResult
    ? externalResult.utterances.filter((row) => row.status === "succeeded").length
    : 0;
  elements.resultSummary.hidden = false;
  elements.resultSummary.textContent =
    `共 ${v2Rows.length} 条话语；${reviewRequired} 条需要复核。` +
    (externalResult
      ? ` 外部模型成功 ${externalCount}/${v2Rows.length} 条。`
      : " 本次未连接任何外部模型。") +
    (analysisMs === null ? "" : ` 浏览器本地 v2 解码 ${analysisMs.toFixed(1)} ms。`);
  elements.exportBar.hidden = false;
  elements.copyButton.disabled = false;
  elements.exportJsonButton.disabled = false;
  elements.exportCsvButton.disabled = false;
}

function collectRows() {
  if (!currentProject) throw new Error("没有可导出的结果。");
  const articles = Array.from(elements.results.querySelectorAll(".result-item"));
  return articles.map((article, index) => {
    const editor = article.querySelector(".token-editor");
    const reviewed = article.querySelector('input[data-role="reviewed"]');
    const tokens = parseEditedTokens(editor.value);
    const row = currentProject.rows[index];
    if (tokens.join("") !== row.text) {
      throw new Error(`话语 ${index + 1} 的最终分词无法还原原文。`);
    }
    if (row.reviewRequired && !reviewed.checked) {
      throw new Error(`话语 ${index + 1} 需要先完成人工复核才能导出。`);
    }
    const external = row.external;
    const pos = external?.status === "succeeded"
      ? projectPos(tokens, external.tokens, external.pos)
      : projectPos(tokens, row.v2.tokens, row.v2.pos);
    return {
      index,
      text: row.text,
      model_tokens: row.v2.tokens,
      model_pos: row.v2.pos,
      model_pos_details: row.v2.posDetails,
      model_unknown_tokens: row.v2.unknownTokens,
      model_raw_path_score: row.v2.rawPathScore,
      model_reliability: {
        code: row.v2.reliability.code,
        label: row.v2.reliability.label,
        reference_exact_rate: row.v2.reliability.referenceExactRate,
      },
      external_model: external
        ? {
            provider: external.providerName,
            model: external.model,
            status: external.status,
            tokens: external.tokens,
            pos: external.pos,
            duration_ms: external.durationMs,
            usage: external.usage,
          }
        : null,
      review_required: row.reviewRequired,
      review_reasons: row.reasons,
      reviewed: reviewed.checked,
      final_tokens: tokens,
      final_pos: pos,
      changed: tokens.join("|") !== row.v2.tokens.join("|"),
    };
  });
}

function buildExport() {
  const rows = collectRows();
  return {
    schema_version: 2,
    exported_at: new Date().toISOString(),
    project: {
      name: "ChildSeg v2",
      input_type: currentProject.inputType,
      v2_local_inference: true,
      external_provider_configured: Boolean(currentProject.external),
    },
    model: {
      version: "v2",
      id: "single-model-gold-v1.0-optimized",
      sha256: modelHash || EXPECTED_MODEL_SHA256,
      official_boundary_f1: 0.955,
      official_utterance_exact_match: 0.747,
    },
    summary: {
      utterances: rows.length,
      review_required: rows.filter((row) => row.review_required).length,
      changed: rows.filter((row) => row.changed).length,
    },
    utterances: rows,
  };
}

function downloadBlob(content, filename, type) {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function timestampName() {
  return new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
}

function csvCell(value) {
  const text = String(value ?? "");
  return `"${text.replace(/"/g, '""')}"`;
}

function exportJson() {
  try {
    const payload = buildExport();
    downloadBlob(
      JSON.stringify(payload, null, 2) + "\n",
      `childseg-${timestampName()}.json`,
      "application/json;charset=utf-8"
    );
    setStatus("JSON 已导出；文件不含 API Key。", "success");
  } catch (error) {
    setStatus(error.message, "error");
  }
}

function exportCsv() {
  try {
    const payload = buildExport();
    const header = [
      "index",
      "text",
      "model_tokens",
      "external_tokens",
      "final_tokens",
      "final_pos",
      "reviewed",
      "changed",
      "model_sha256",
    ];
    const rows = payload.utterances.map((row) => [
      row.index + 1,
      row.text,
      row.model_tokens.join(" | "),
      row.external_model?.tokens?.join(" | ") || "",
      row.final_tokens.join(" | "),
      row.final_pos.join(" | "),
      row.reviewed ? "yes" : "no",
      row.changed ? "yes" : "no",
      payload.model.sha256,
    ]);
    const csv = "\ufeff" + [header, ...rows]
      .map((row) => row.map(csvCell).join(","))
      .join("\r\n");
    downloadBlob(
      csv,
      `childseg-${timestampName()}.csv`,
      "text/csv;charset=utf-8"
    );
    setStatus("CSV 已导出；文件不含 API Key。", "success");
  } catch (error) {
    setStatus(error.message, "error");
  }
}

function providerConfig() {
  const baseUrl = elements.providerBaseUrl.value.trim();
  const proxy = elements.providerProxy.value.trim();
  const model = elements.providerModel.value.trim();
  const protocol = elements.providerProtocol.value;
  const key = elements.providerKey.value.trim();
  if (!baseUrl) throw new Error("请填写 API 基础地址。");
  if (!model) throw new Error("请填写模型名称。");
  validateHttpUrl(baseUrl, "API 基础地址");
  if (proxy) validateHttpUrl(proxy, "中转地址");
  const parsed = new URL(baseUrl);
  if (
    parsed.protocol !== "https:" &&
    !["127.0.0.1", "localhost", "::1"].includes(parsed.hostname)
  ) {
    throw new Error("非本机 API 地址必须使用 HTTPS。");
  }
  if (protocol !== "ollama_chat" && !key) {
    throw new Error("请填写 API Key，或选择无需 Key 的本机 Ollama。");
  }
  if (elements.providerPreset.value === "ecnu" && !proxy) {
    throw new Error(
      "ECNU 不允许 GitHub Pages 直接跨域调用。请填写自己的中转地址，或改用 OpenRouter。"
    );
  }
  return { baseUrl, proxy, model, protocol, key };
}

function validateHttpUrl(value, label) {
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`${label}不是有效网址。`);
  }
  if (!["https:", "http:"].includes(parsed.protocol)) {
    throw new Error(`${label}必须使用 https；本机地址可使用 http。`);
  }
  if (parsed.username || parsed.password) {
    throw new Error(`${label}中不能包含用户名或密码。`);
  }
  return parsed;
}

function endpointFor(config) {
  if (config.proxy) return config.proxy;
  const url = new URL(config.baseUrl);
  const suffix = config.protocol === "responses"
    ? "/responses"
    : config.protocol === "chat_completions"
      ? "/chat/completions"
      : "/api/chat";
  url.pathname = url.pathname.replace(/\/+$/, "");
  if (!url.pathname.endsWith(suffix)) url.pathname += suffix;
  return url.toString();
}

function promptParts(texts) {
  const definitions = Object.entries(POS_DEFINITIONS)
    .map(([label, value]) => `${label}=${value[0]}`)
    .join("；");
  const system =
    "你是中文分词和词性标注器。严格按用户给定的原句切分和标注，" +
    "不增字、不减字、不改字。每条输入是独立话语。" +
    "词性只能使用项目规定的 31 类中文细粒度标签：" +
    definitions +
    "。tokens 与 pos 必须逐项等长；标点用 wp，非汉字字符串用 ws，无法判断用 x。" +
    "只输出 JSON，不输出解释或 Markdown。格式为：" +
    '{"utterances":[{"index":0,"tokens":["词1","词2"],"pos":["ng","vg"]}]}。' +
    "tokens 拼接后必须逐字还原原文。";
  const payload = texts.map((text, index) => ({ index, text }));
  return {
    system,
    user: "请切分并标注以下话语：\n" + JSON.stringify(payload),
  };
}

function requestBody(config, texts) {
  const { system, user } = promptParts(texts);
  if (config.protocol === "responses") {
    return {
      model: config.model,
      instructions: system,
      input: user,
      temperature: 0,
      max_output_tokens: 2048,
    };
  }
  if (config.protocol === "chat_completions") {
    return {
      model: config.model,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      temperature: 0,
      max_tokens: 2048,
    };
  }
  return {
    model: config.model,
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
    stream: false,
    format: "json",
    options: { temperature: 0, num_predict: 2048 },
  };
}

function responseContent(payload, protocol) {
  if (protocol === "chat_completions") {
    const content = payload?.choices?.[0]?.message?.content;
    if (typeof content === "string") return content;
    if (Array.isArray(content)) {
      return content
        .filter((part) => typeof part?.text === "string")
        .map((part) => part.text)
        .join("");
    }
    throw new Error("响应缺少 choices.message.content。");
  }
  if (protocol === "ollama_chat") {
    if (typeof payload?.message?.content === "string") {
      return payload.message.content;
    }
    throw new Error("响应缺少 message.content。");
  }
  if (typeof payload?.output_text === "string" && payload.output_text.trim()) {
    return payload.output_text;
  }
  if (!Array.isArray(payload?.output)) {
    throw new Error("Responses 响应缺少 output。");
  }
  const parts = [];
  for (const item of payload.output) {
    if (item?.type === "refusal") throw new Error("模型拒绝了该请求。");
    if (!Array.isArray(item?.content)) continue;
    for (const part of item.content) {
      if (part?.type === "refusal") throw new Error("模型拒绝了该请求。");
      if (part?.type === "output_text" && typeof part.text === "string") {
        parts.push(part.text);
      }
    }
  }
  if (!parts.length) throw new Error("Responses 响应没有 output_text。");
  return parts.join("");
}

function jsonObjectFromContent(content) {
  let text = content.trim();
  if (text.startsWith("```")) {
    const lines = text.split(/\r?\n/);
    lines.shift();
    if (lines.at(-1)?.trim() === "```") lines.pop();
    text = lines.join("\n").trim();
  }
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end < start) {
    throw new Error("模型没有返回 JSON 对象。");
  }
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    throw new Error("模型返回的 JSON 无法解析。");
  }
}

function parseExternalContent(content, texts) {
  const payload = jsonObjectFromContent(content);
  if (!Array.isArray(payload?.utterances)) {
    throw new Error("模型输出缺少 utterances 数组。");
  }
  const byIndex = new Map();
  for (const record of payload.utterances) {
    if (
      !Number.isInteger(record?.index) ||
      !Array.isArray(record.tokens) ||
      byIndex.has(record.index)
    ) {
      throw new Error("模型输出中的话语记录格式错误。");
    }
    if (
      record.tokens.some(
        (token) => typeof token !== "string" || !token || /\s/.test(token)
      )
    ) {
      throw new Error("模型返回的词项格式错误。");
    }
    const pos = Array.isArray(record.pos) ? record.pos : [];
    if (
      pos.length &&
      (pos.length !== record.tokens.length ||
        pos.some((label) => !POS_LABELS.includes(label)))
    ) {
      throw new Error("模型返回的词性与词项没有合法对齐。");
    }
    byIndex.set(record.index, { tokens: record.tokens, pos });
  }
  return texts.map((text, index) => {
    const output = byIndex.get(index);
    if (!output) throw new Error("模型没有逐条返回全部话语。");
    if (output.tokens.join("") !== text) {
      throw new Error("模型分词拼接后与原文不一致。");
    }
    return {
      status: "succeeded",
      tokens: output.tokens,
      pos: output.pos,
    };
  });
}

async function callExternal(texts, config) {
  const started = performance.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 150000);
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json",
    "X-Title": "ChildSeg",
  };
  if (config.key) headers.Authorization = `Bearer ${config.key}`;
  let response;
  try {
    response = await fetch(endpointFor(config), {
      method: "POST",
      headers,
      body: JSON.stringify(requestBody(config, texts)),
      signal: controller.signal,
    });
  } catch (error) {
    if (error.name === "AbortError") {
      throw new Error("外部模型请求超过 150 秒，已中止。");
    }
    throw new Error(
      "无法连接外部模型。常见原因是服务禁止浏览器跨站请求；" +
        "请填写自己的中转地址，或换用允许浏览器调用的服务。"
    );
  } finally {
    clearTimeout(timeout);
  }

  let payload;
  const raw = await response.text();
  try {
    payload = JSON.parse(raw);
  } catch {
    throw new Error(`外部模型返回了非 JSON 响应（HTTP ${response.status}）。`);
  }
  if (!response.ok) {
    const detail =
      payload?.error?.message ||
      payload?.error ||
      payload?.message ||
      `HTTP ${response.status}`;
    throw new Error(`外部模型请求失败：${detail}`);
  }

  const content = responseContent(payload, config.protocol);
  const utterances = parseExternalContent(content, texts);
  const providerText =
    elements.providerPreset.options[elements.providerPreset.selectedIndex]
      .textContent;
  const usage = payload.usage || null;
  return {
    providerName: providerText,
    protocol: config.protocol,
    model: payload.model || config.model,
    durationMs: Math.round(performance.now() - started),
    usage,
    utterances,
  };
}

async function runAnalysis() {
  if (!engine) return;
  const texts = normalizedLines();
  if (!texts.length) {
    setStatus("请先输入至少一条非空话语。", "error");
    return;
  }
  if (texts.length > 500) {
    setStatus("一次最多处理 500 条话语。", "error");
    return;
  }
  const tooLong = texts.find((text) => characterLength(text) > 4000);
  if (tooLong) {
    setStatus("单条话语最多 4000 字。", "error");
    return;
  }

  const wantsExternal = externalModeEnabled();
  if (wantsExternal && !elements.externalConsent.checked) {
    setStatus("请先确认本次文本可以发送给外部模型。", "error");
    return;
  }
  if (wantsExternal && texts.length > 50) {
    setStatus("外部模型模式一次最多处理 50 条话语；更多文本可分开运行。", "error");
    return;
  }

  let config = null;
  if (wantsExternal) {
    try {
      config = providerConfig();
    } catch (error) {
      setStatus(error.message, "error");
      elements.settingsPanel.querySelector("details").open = true;
      return;
    }
  }

  const sequence = ++runSequence;
  elements.segmentButton.disabled = true;
  elements.results.replaceChildren();
  elements.resultSummary.hidden = true;
  elements.exportBar.hidden = true;
  elements.copyButton.disabled = true;
  setStatus(wantsExternal ? "正在运行 v2，并等待外部模型…" : "正在运行浏览器本地 v2…");
  await yieldToBrowser();

  const v2Started = performance.now();
  let v2Rows;
  try {
    v2Rows = texts.map((text) => {
      const analysis = engine.analyze(text);
      return {
        text,
        ...analysis,
        ...posTagger.tagTokens(analysis.tokens),
      };
    });
  } catch (error) {
    elements.segmentButton.disabled = false;
    setStatus(`v2 解码失败：${error.message || "未知错误"}`, "error");
    return;
  }
  const v2DurationMs = performance.now() - v2Started;
  let externalResult = null;
  let externalError = null;
  if (config) {
    try {
      externalResult = await callExternal(texts, config);
    } catch (error) {
      externalError = error.message;
      externalResult = {
        providerName: elements.providerPreset.options[
          elements.providerPreset.selectedIndex
        ].textContent,
        model: config.model,
        protocol: config.protocol,
        durationMs: 0,
        utterances: v2Rows.map(() => ({
          status: "failed",
          tokens: [],
          pos: [],
          error: externalError,
        })),
      };
    }
  }
  if (sequence !== runSequence) return;

  await yieldToBrowser();
  const renderStarted = performance.now();
  try {
    renderResults(v2Rows, externalResult, null, v2DurationMs);
  } catch (error) {
    elements.segmentButton.disabled = false;
    setStatus(`v2 已完成，但结果渲染失败：${error.message || "未知错误"}`, "error");
    return;
  }
  const renderDurationMs = performance.now() - renderStarted;
  elements.resultSummary.textContent +=
    ` 结果渲染 ${renderDurationMs.toFixed(1)} ms。`;
  if (externalError) {
    setStatus(`v2 已完成；外部模型失败：${externalError}`, "error");
  } else if (externalResult) {
    setStatus(
      `完成：${texts.length} 条话语，v2 解码 ${v2DurationMs.toFixed(1)} ms，` +
        `已与 ${externalResult.providerName} 生成对照。`,
      "success"
    );
  } else {
    setStatus(
      `完成：${texts.length} 条话语，v2 解码 ${v2DurationMs.toFixed(1)} ms，` +
        "全部在浏览器本地处理。",
      "success"
    );
  }
  elements.segmentButton.disabled = false;
  elements.results.scrollIntoView({ behavior: "auto", block: "start" });
}

async function testModel() {
  let config;
  try {
    config = providerConfig();
  } catch (error) {
    setStatus(error.message, "error");
    return;
  }
  elements.testModelButton.disabled = true;
  setStatus("正在测试外部接口（合成文本，不使用上方输入）…");
  try {
    const result = await callExternal(["妈妈喜欢巧克力"], config);
    setStatus(
      `接口可用：${result.providerName} · ${result.model} · ` +
        result.utterances[0].tokens.join(" / "),
      "success"
    );
  } catch (error) {
    setStatus(error.message, "error");
  } finally {
    elements.testModelButton.disabled = false;
  }
}

function importProject(payload) {
  if (payload?.schema_version !== 2 || !Array.isArray(payload.utterances)) {
    throw new Error("不是受支持的 ChildSeg v2 项目文件。");
  }
  if (!payload.utterances.length) throw new Error("项目文件没有话语。");
  const finals = payload.utterances.map((row, index) => {
    if (
      typeof row?.text !== "string" ||
      !Array.isArray(row?.final_tokens) ||
      !row.final_tokens.length ||
      row.final_tokens.some((token) => typeof token !== "string" || !token)
    ) {
      throw new Error(`项目文件第 ${index + 1} 条话语格式错误。`);
    }
    if (row.final_tokens.join("") !== row.text) {
      throw new Error(`项目文件第 ${index + 1} 条最终分词无法还原原文。`);
    }
    return row.final_tokens;
  });
  elements.sourceText.value = payload.utterances.map((row) => row.text).join("\n");
  const typeInput = document.querySelector(
    `input[name="inputType"][value="${payload.project?.input_type === "utterance" ? "utterance" : "conversation"}"]`
  );
  typeInput.checked = true;
  refreshInputState();
  const v2Rows = normalizedLines().map((text, index) => {
    const imported = payload.utterances[index];
    const tokens = Array.isArray(imported.model_tokens) && imported.model_tokens.length
      ? imported.model_tokens
      : engine.analyze(text).tokens;
    const analysis = engine.analyze(text);
    return {
      ...analysis,
      tokens,
      text,
      ...posTagger.tagTokens(tokens),
    };
  });
  renderResults(v2Rows, null, finals);
  setStatus("项目已导入；人工修订已恢复，API Key 不会从项目文件读取。", "success");
}

async function initialize() {
  loadSavedSettings();
  updateExternalStatus();
  updateProviderCompatibility();
  refreshInputState();
  try {
    const [loaded, loadedPos] = await Promise.all([
      V2Engine.fromUrl("./v2-model.json"),
      V2PosTagger.fromUrl("./v2-pos-model.json"),
    ]);
    engine = loaded.engine;
    posTagger = loadedPos.tagger;
    modelHash = loaded.sha256;
    posModelHash = loadedPos.sha256;
    const hashMatches = !modelHash || modelHash === EXPECTED_MODEL_SHA256;
    const posHashMatches =
      !posModelHash || posModelHash === EXPECTED_POS_MODEL_SHA256;
    elements.modelHash.textContent = modelHash
      ? `${modelHash.slice(0, 16)}…`
      : EXPECTED_MODEL_SHA256.slice(0, 16) + "…";
    elements.modelHash.title = modelHash || EXPECTED_MODEL_SHA256;
    elements.posModelStatus.textContent =
      `留出词项建议准确率 ` +
      `${(posTagger.payload.evaluation.token_accuracy * 100).toFixed(1)}%`;
    elements.posModelStatus.title =
      "同源参考留出评估，不是独立词性金标准；未见词和参考分歧必须复核。";
    elements.modelBadge.textContent = hashMatches && posHashMatches
      ? "分词+词性已就绪"
      : "指纹异常";
    elements.modelBadge.className =
      `badge ${hashMatches && posHashMatches ? "ready" : "error"}`;
    elements.modelStatus.textContent = hashMatches && posHashMatches
      ? "v2 分词与词性建议模型已加载并通过校验。"
      : "模型已加载，但与发布版本的 SHA-256 不一致；请暂停使用。";
    elements.modelStatus.className =
      `model-status ${hashMatches && posHashMatches ? "ready" : "error"}`;
    if (!hashMatches || !posHashMatches) {
      throw new Error("v2 分词或词性模型指纹与发布版本不一致。");
    }
    refreshInputState();
    setStatus("v2 分词与词性建议已就绪。无 Key、无上传。", "success");
  } catch (error) {
    elements.modelBadge.textContent = "加载失败";
    elements.modelBadge.className = "badge error";
    elements.modelStatus.textContent = error.message;
    elements.modelStatus.className = "model-status error";
    elements.segmentButton.disabled = true;
    elements.segmentButton.textContent = "v2 不可用";
    setStatus(error.message, "error");
  }

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker
      .getRegistration()
      .then((registration) => registration?.unregister())
      .catch(() => {});
    if ("caches" in globalThis) {
      caches
        .keys()
        .then((keys) =>
          Promise.all(
            keys
              .filter((key) => key.startsWith("childseg-"))
              .map((key) => caches.delete(key))
          )
        )
        .catch(() => {});
    }
  }
}

for (const input of allProviders()) {
  input.addEventListener("change", refreshInputState);
}
elements.sourceText.addEventListener("input", refreshInputState);
elements.externalMode.addEventListener("change", () => {
  refreshInputState();
  updateExternalStatus();
  if (externalModeEnabled()) {
    elements.settingsPanel.querySelector("details").open = true;
  }
});
elements.sampleButton.addEventListener("click", () => {
  const utteranceChoice = document.querySelector(
    'input[name="inputType"][value="conversation"]'
  );
  utteranceChoice.checked = true;
  elements.sourceText.value =
    "我想吃苹果\n小火箭在哪里\n妈妈喜欢巧克力\n这个按钮有什么用";
  refreshInputState();
  elements.sourceText.focus();
});
elements.clearButton.addEventListener("click", () => {
  elements.sourceText.value = "";
  refreshInputState();
  elements.sourceText.focus();
});
elements.segmentButton.addEventListener("click", runAnalysis);
elements.providerPreset.addEventListener("change", applyPreset);
elements.providerProtocol.addEventListener("change", saveSettings);
elements.providerBaseUrl.addEventListener("change", saveSettings);
elements.providerModel.addEventListener("change", saveSettings);
elements.providerProxy.addEventListener("change", saveSettings);
elements.providerProxy.addEventListener("input", updateProviderCompatibility);
elements.providerKey.addEventListener("input", persistKey);
elements.rememberKey.addEventListener("change", () => {
  persistKey();
  saveSettings();
});
elements.toggleKeyButton.addEventListener("click", () => {
  const showing = elements.providerKey.type === "text";
  elements.providerKey.type = showing ? "password" : "text";
  elements.toggleKeyButton.textContent = showing ? "显示" : "隐藏";
});
elements.testModelButton.addEventListener("click", testModel);
elements.copyButton.addEventListener("click", async () => {
  try {
    const text = Array.from(elements.results.querySelectorAll(".token-editor"))
      .map((editor) => parseEditedTokens(editor.value).join(" "))
      .join("\n");
    await navigator.clipboard.writeText(text);
    setStatus("当前结果已复制。", "success");
  } catch (error) {
    setStatus(error.message || "复制失败。", "error");
  }
});
elements.exportJsonButton.addEventListener("click", exportJson);
elements.exportCsvButton.addEventListener("click", exportCsv);
elements.importButton.addEventListener("click", () => elements.importFile.click());
elements.importFile.addEventListener("change", async () => {
  const file = elements.importFile.files?.[0];
  if (!file || !engine) return;
  try {
    const payload = JSON.parse(await file.text());
    importProject(payload);
  } catch (error) {
    setStatus(error.message || "项目导入失败。", "error");
  } finally {
    elements.importFile.value = "";
  }
});

initialize();
