import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import test from "node:test";

import { V2Engine, projectPos } from "../site/v2-engine.js";

const modelUrl = new URL("../site/v2-model.json", import.meta.url);
const modelText = await readFile(modelUrl, "utf8");
const engine = new V2Engine(JSON.parse(modelText));

test("browser model matches the frozen v2 fingerprint", () => {
  const digest = createHash("sha256").update(modelText, "utf8").digest("hex");
  assert.equal(
    digest,
    "4e583348cf2c4481ecb5cf9987305b58124a5a4a3b58ab7fad4dab53dc803a0d"
  );
});
test("browser v2 matches Python regression examples", () => {
  const cases = new Map([
    ["妈妈喜欢巧克力", ["妈妈", "喜欢", "巧克力"]],
    ["小火箭在哪里", ["小", "火箭", "在", "哪里"]],
    ["这个按钮有什么用", ["这", "个", "按钮", "有", "什么", "用"]],
    ["我想吃苹果", ["我", "想", "吃", "苹果"]],
    ["哈哈哈", ["哈哈哈"]],
  ]);
  for (const [text, expected] of cases) {
    const result = engine.analyze(text);
    assert.deepEqual(result.tokens, expected, text);
    assert.equal(result.tokens.join(""), text);
  }
});

test("unknown tokens trigger review but do not alter exact reconstruction", () => {
  const result = engine.analyze("小火箭在哪里");
  assert.deepEqual(result.unknownTokens, ["火箭"]);
  assert.equal(result.reviewRequired, true);
  assert.equal(result.reliability.code, "contains_unknown");
});

test("POS projection follows character overlap", () => {
  assert.deepEqual(
    projectPos(
      ["小红", "花"],
      ["小", "红花"],
      ["a", "ng"]
    ),
    ["a", "ng"]
  );
});
