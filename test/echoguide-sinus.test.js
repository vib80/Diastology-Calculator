import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { gradeStandard, needsSecond } from "../src/grade.js";

const fixture = JSON.parse(
  readFileSync(new URL("../tests/fixtures/echoguide-sinus.json", import.meta.url), "utf8"),
);

const TRI = { Yes: "present", No: "absent", "N/A": "unknown" };
const EA = {
  "N/A": "unknown",
  "<=0.8": "le08",
  ">0.8 and <2": "mid",
  ">=2": "ge2",
};

function bedsideInput(leaf) {
  const input = {
    eReduced: TRI[leaf.e],
    eeIncreased: TRI[leaf.ee],
    trIncreased: TRI[leaf.tr],
    eaBand: leaf.ea ? EA[leaf.ea] : "unknown",
  };
  if (leaf.second === ">=1 present") input.larsLow = "present";
  if (leaf.second === "None present") input.larsLow = "absent";
  if (leaf.supplemental === "Yes") input.supplemental = "yes";
  if (leaf.supplemental === "No") input.supplemental = "no";
  return input;
}

function isolatedTr(leaf) {
  return leaf.e === "No" && leaf.ee === "No" && leaf.tr === "Yes";
}

function contradictoryEa(leaf) {
  return Boolean(leaf.ea && leaf.ea2 && leaf.ea !== "N/A" && leaf.ea2 !== leaf.ea);
}

function matchesDiagnosis(out, diagnosis) {
  const text = diagnosis.toLowerCase();
  const grade = out.grade.toLowerCase();
  if (/verify measurements/.test(text)) return out.grade === "Verify measurements";
  if (/grade\s*3|grade iii/.test(text)) return out.grade === "Grade 3";
  if (/grade\s*2|grade ii/.test(text)) return out.grade === "Grade 2";
  if (/grade\s*1|grade i\b/.test(text)) return out.grade === "Grade 1";
  if (/normal diastolic/.test(text)) return out.grade === "Normal diastolic function";
  if (/normal lap|normal left atrial/.test(text)) return out.grade === "Normal LAP" || out.lap === "Normal";
  if (/indeterminate/.test(text)) return out.indeterminate === true;
  if (/increased lap|elevated lap/.test(text)) return out.lap && out.lap !== "Normal";
  return text.includes(grade);
}

test("EchoGuide fixture records capture status and the two Figure 3 exceptions", () => {
  assert.equal(fixture.source, "https://echoguide.asecho.org/lvdf-diastology");
  assert.ok(Array.isArray(fixture.leaves));
  assert.ok(fixture.exceptions.some((item) => item.id === "isolated-tr"));
  assert.ok(fixture.exceptions.some((item) => item.id === "double-ea"));
  if (!fixture.reachable) {
    assert.equal(fixture.leaves.length, 0);
    assert.match(fixture.reason, /Cloudflare|could not be driven/i);
  }
});

test("EchoGuide sinus-rhythm leaves match the bedside grade, with the documented exceptions", () => {
  if (!fixture.reachable) {
    assert.equal(fixture.leaves.length, 0);
    return;
  }
  assert.ok(fixture.leaves.length > 0, "reachable fixture must contain leaves");
  let compared = 0;
  for (const leaf of fixture.leaves) {
    if (contradictoryEa(leaf)) continue;
    const out = gradeStandard(bedsideInput(leaf));
    if (isolatedTr(leaf)) {
      assert.equal(needsSecond(bedsideInput(leaf)), true, JSON.stringify(leaf));
      assert.match(out.note || "", /Isolated increased TR\/PASP/);
      compared += 1;
      continue;
    }
    assert.equal(
      matchesDiagnosis(out, leaf.diagnosis),
      true,
      `${JSON.stringify(leaf)} -> ${out.grade} / ${out.lap} vs ${leaf.diagnosis}`,
    );
    compared += 1;
  }
  assert.ok(compared > 0);
});
