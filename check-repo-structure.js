const assert = require("assert");
const fs = require("fs");

const required = [
  "NutriFlow.html",
  "index.html",
  "manifest.json",
  "sw.js",
  "test-reliability.js",
  "test-parity.js"
];
for (const file of required) {
  assert.ok(fs.existsSync(file), `required file missing: ${file}`);
}

const nutriflow = fs.readFileSync("NutriFlow.html", "utf8");
assert.ok(!nutriflow.includes("INITIAL_RECORDS"), "NutriFlow.html must not contain demo seed data");
assert.ok(!nutriflow.includes("importInitialRecords"), "NutriFlow.html must not contain demo seed initializer");
assert.ok(nutriflow.includes("dailyDietRecordsV1"), "NutriFlow.html must preserve legacy storage key");
assert.doesNotMatch(nutriflow, /SEED_KEY|serviceWorker|<link[^>]*rel="manifest"|<script[^>]+src=|https?:\/\/(?!www\.w3\.org\/2000\/svg)/i,
  "Pages and standalone HTML must have no seed, worker or network dependencies");
const css = nutriflow.match(/<style>([\s\S]*?)<\/style>/)[1];
for (const selector of [":root", '[data-theme="dark"]']) {
  assert.strictEqual(css.split(selector).length, 2, `expected one ${selector} token section`);
}
assert.doesNotMatch(css.slice(css.indexOf("/* 2 · Base")), /#[\da-f]{3,8}\b/i, "Keep colors in the token section");

const index = fs.readFileSync("index.html", "utf8");
assert.ok(index.includes("INITIAL_RECORDS"), "index.html may contain demo seed data");
assert.ok(index.includes("importInitialRecords"), "index.html may contain demo seed initializer");

console.log("NutriFlow repository structure OK");
