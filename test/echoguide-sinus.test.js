import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { gradeStandard, needsSecond, needsSupplemental } from "../src/grade.js";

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

const INSUFFICIENT = "Insufficient data for grading LV diastolic function";

function matchesDiagnosis(out, diagnosis) {
  const text = diagnosis.toLowerCase();
  if (/insufficient data/.test(text)) return out.grade === INSUFFICIENT;
  if (/verify measurements/.test(text)) return out.grade === "Verify measurements";
  if (/grade\s*3|grade iii/.test(text)) return out.grade === "Grade 3";
  if (/grade\s*2|grade ii/.test(text)) return out.grade === "Grade 2";
  if (/grade\s*1|grade i\b/.test(text)) return out.grade === "Grade 1";
  if (/normal diastolic|normal df\b/.test(text)) return out.grade === "Normal diastolic function";
  if (/normal lap|normal left atrial/.test(text)) return out.grade === "Normal LAP";
  if (/increased lap|elevated lap/.test(text)) {
    return out.grade === "Indeterminate grade" && out.lap === "Increased";
  }
  if (/indeterminate/.test(text)) return out.grade === "Indeterminate" || out.grade === "Indeterminate grade";
  return false;
}

test("EchoGuide diagnosis matching does not treat Normal LAP as normal diastolic function", () => {
  assert.equal(
    matchesDiagnosis({ grade: "Normal diastolic function", lap: "Normal" }, "Normal LAP"),
    false,
  );
  assert.equal(matchesDiagnosis({ grade: "Normal LAP", lap: "Normal" }, "Normal LAP"), true);
  assert.equal(
    matchesDiagnosis({ grade: "Grade 1", lap: "Normal" }, "Normal LAP"),
    false,
  );
  assert.equal(
    matchesDiagnosis({ grade: "Normal diastolic function", lap: "Normal" }, "Normal diastolic function"),
    true,
  );
  assert.equal(matchesDiagnosis({ grade: "Indeterminate", lap: null }, INSUFFICIENT), false);
  assert.equal(matchesDiagnosis({ grade: INSUFFICIENT, lap: null }, INSUFFICIENT), true);
  assert.equal(
    matchesDiagnosis({ grade: "Normal LAP", lap: "Normal" }, INSUFFICIENT),
    false,
  );
});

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

const INCOMPLETE_NORMAL_E = [
  { eReduced: "absent", eeIncreased: "absent", trIncreased: "unknown" },
  { eReduced: "absent", eeIncreased: "unknown", trIncreased: "absent" },
  { eReduced: "absent", eeIncreased: "unknown", trIncreased: "unknown" },
];

test("normal e' with E/e' or TR not measured uses the second stage, not normal diastolic function", () => {
  for (const core of INCOMPLETE_NORMAL_E) {
    const label = JSON.stringify(core);
    assert.equal(needsSecond(core), true, label);
    assert.equal(needsSupplemental(core), true, label);

    const pending = gradeStandard(core);
    assert.equal(pending.grade, "Indeterminate", label);
    assert.notEqual(pending.grade, "Normal diastolic function", label);

    const elevatedMid = gradeStandard({ ...core, eaBand: "mid", larsLow: "present" });
    assert.equal(elevatedMid.grade, "Grade 2", label);
    const elevatedLow = gradeStandard({ ...core, eaBand: "le08", larsLow: "present" });
    assert.equal(elevatedLow.grade, "Grade 2", label);
    const elevatedHigh = gradeStandard({ ...core, eaBand: "ge2", larsLow: "present" });
    assert.equal(elevatedHigh.grade, "Grade 3", label);
    const elevatedMissingEa = gradeStandard({ ...core, larsLow: "present" });
    assert.equal(elevatedMissingEa.grade, "Indeterminate grade", label);
    assert.equal(elevatedMissingEa.lap, "Increased", label);

    const none = gradeStandard({ ...core, eaBand: "mid", larsLow: "absent" });
    assert.equal(none.grade, "Normal LAP", label);
    assert.notEqual(none.grade, "Normal diastolic function", label);

    const suppYes = gradeStandard({ ...core, eaBand: "mid", supplemental: "yes" });
    assert.equal(suppYes.grade, "Grade 2", label);
    const suppYesHigh = gradeStandard({ ...core, eaBand: "ge2", supplemental: "yes" });
    assert.equal(suppYesHigh.grade, "Grade 3", label);
    const suppYesMissingEa = gradeStandard({ ...core, supplemental: "yes" });
    assert.equal(suppYesMissingEa.grade, "Indeterminate grade", label);
    assert.equal(suppYesMissingEa.lap, "Increased", label);

    const suppNo = gradeStandard({ ...core, supplemental: "no" });
    assert.equal(suppNo.grade, "Normal LAP", label);

    const suppMissing = gradeStandard({ ...core, supplemental: "unknown" });
    assert.equal(suppMissing.grade, "Indeterminate", label);
  }

  const allNormal = gradeStandard({
    eReduced: "absent",
    eeIncreased: "absent",
    trIncreased: "absent",
  });
  assert.equal(allNormal.grade, "Normal diastolic function");
  assert.equal(needsSecond({ eReduced: "absent", eeIncreased: "absent", trIncreased: "absent" }), false);
});

test("missing e' and E/e' is insufficient data, including when TR is normal or increased", () => {
  const cases = [
    {},
    { trIncreased: "absent" },
    { trIncreased: "present" },
    { eReduced: "unknown", eeIncreased: "unknown", trIncreased: "unknown" },
    { eReduced: "unknown", eeIncreased: "unknown", trIncreased: "absent" },
    { eReduced: "unknown", eeIncreased: "unknown", trIncreased: "present", eaBand: "mid", larsLow: "present" },
  ];
  for (const input of cases) {
    const out = gradeStandard(input);
    assert.equal(out.grade, INSUFFICIENT, JSON.stringify(input));
    assert.equal(out.lap, null, JSON.stringify(input));
    assert.equal(out.indeterminate, true, JSON.stringify(input));
    assert.equal(needsSecond(input), false, JSON.stringify(input));
  }
});
