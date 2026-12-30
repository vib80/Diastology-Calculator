import assert from "node:assert/strict";
import test from "node:test";
import { assessStandard } from "../src/diastology.js";
import { gradeStandard, needsSecond, resolveFigure3 } from "../src/grade.js";

/**
 * Figure 3 of Nagueh et al., J Am Soc Echocardiogr. 2025;38:537-569.
 * Core order is e', E/e', TR/PASP. N = measured normal, A = measured abnormal,
 * M = not measured.
 *
 * These literals are the combinations that were wrong, or easy to get wrong,
 * before the missing-variable fix. Each expected grade is the result every
 * Figure 3 completion shares. Where the completions do not share a LAP, the
 * expected result is indeterminate.
 */

const LITERALS = [
  // Fully measured branches. Figure 3 boxes, unchanged by the missing-data fix.
  ["NNN", "missing", "none", "Normal diastolic function", "Normal", false],
  ["AAA", "missing", "none", "Indeterminate grade", "Increased", true],
  ["AAA", "low", "none", "Grade 2", "Mild to moderate increase", false],
  ["AAA", "ge2", "none", "Grade 3", "Marked increase", false],
  ["ANN", "low", "positive", "Grade 1", "Normal", false],
  ["ANN", "high", "negative", "Normal LAP", "Normal", false],
  ["ANN", "missing", "none", "Indeterminate", null, true],
  ["ANN", "high", "positive", "Grade 2", "Mild to moderate increase", false],
  ["ANN", "ge2", "positive", "Grade 3", "Marked increase", false],
  ["NAN", "high", "negative", "Normal LAP", "Normal", false],
  ["NNA", "low", "positive", "Grade 2", "Mild to moderate increase", false],

  // One abnormal, one normal, one missing. Both remaining branches use the
  // second stage, unless the grade-1 branch is still possible.
  // Before the fix both engines returned Indeterminate and ignored LARS.
  ["NAM", "high", "positive", "Grade 2", "Mild to moderate increase", false],
  ["NAM", "high", "negative", "Normal LAP", "Normal", false],
  ["NAM", "ge2", "positive", "Grade 3", "Marked increase", false],
  ["NAM", "high", "none", "Indeterminate", null, true],
  ["ANM", "high", "positive", "Grade 2", "Mild to moderate increase", false],
  ["ANM", "high", "negative", "Normal LAP", "Normal", false],
  ["ANM", "low", "positive", "Grade 1", "Normal", false],
  ["ANM", "low", "negative", "Grade 1", "Normal", false],
  ["AMN", "high", "positive", "Grade 2", "Mild to moderate increase", false],
  ["NMA", "high", "negative", "Normal LAP", "Normal", false],
  ["MAN", "high", "positive", "Verify measurements", null, true],

  // Two abnormal, one missing. "Any two" and "all three" agree only when LAP
  // is increased. A negative second-stage parameter must not be called normal.
  // Before the fix, gradeStandard stayed indeterminate even with LARS abnormal,
  // and assessStandard called Normal LAP when LAVi was not increased.
  ["AAM", "high", "positive", "Grade 2", "Mild to moderate increase", false],
  ["AAM", "high", "negative", "Normal LAP", "Normal", false],
  ["AAM", "ge2", "positive", "Grade 3", "Marked increase", false],
  ["AMA", "low", "negative", "Normal LAP", "Normal", false],
  ["MAA", "high", "negative", "Verify measurements", null, true],
  ["MAA", "high", "positive", "Verify measurements", null, true],

  // Only one core variable measured.
  // Abnormal, and grade 1 is impossible: a positive second-stage parameter
  // makes every completion increased LAP. A negative one does not, because
  // the two missing values can still make all three abnormal.
  ["AMM", "high", "positive", "Grade 2", "Mild to moderate increase", false],
  ["AMM", "low", "positive", "Grade 1", "Normal", false],
  ["AMM", "high", "negative", "Normal LAP", "Normal", false],
  ["MAM", "high", "positive", "Verify measurements", null, true],
  ["MMA", "high", "negative", "Insufficient data for grading LV diastolic function", null, true],

  // One or two measured normal, nothing abnormal. Normal diastolic function
  // remains possible, so an abnormal tie-breaker cannot raise LAP.
  // E/A at or below 0.8 with e' the missing variable: both completions have
  // normal LAP (normal diastolic function, or grade 1). The grade is ambiguous.
  ["NNM", "high", "positive", "Grade 2", "Mild to moderate increase", false],
  ["NNM", "high", "negative", "Normal LAP", "Normal", false],
  ["NNM", "high", "none", "Indeterminate", null, true],
  ["MNN", "low", "none", "Verify measurements", null, true],
  ["MNN", "high", "none", "Verify measurements", null, true],
  ["MNN", "high", "negative", "Verify measurements", null, true],
  ["NMM", "high", "positive", "Grade 2", "Mild to moderate increase", false],
  ["MMM", "missing", "positive", "Insufficient data for grading LV diastolic function", null, true],
];

function numericInput(code, ea, second) {
  const input = {};
  const [e, ee, tr] = code;
  if (e === "N") {
    input.septalEPrime = 8;
    input.lateralEPrime = 10;
  } else if (e === "A") {
    input.septalEPrime = 6;
    input.lateralEPrime = 7;
  }
  if (ee === "N") input.averageEe = 13.99;
  else if (ee === "A") input.averageEe = 14;
  if (tr === "N") input.tr = 2.79;
  else if (tr === "A") input.tr = 2.8;
  if (ea === "low") input.ea = 0.8;
  else if (ea === "high") input.ea = 0.81;
  else if (ea === "ge2") input.ea = 2;
  if (second === "positive") input.lars = 18;
  else if (second === "negative") input.lavi = 34;
  return input;
}

function checkboxInput(code, ea, second) {
  const map = { N: "absent", A: "present", M: "unknown" };
  const [e, ee, tr] = code;
  const eaBand = { missing: "unknown", low: "le08", high: "mid", ge2: "ge2" }[ea];
  const input = {
    eReduced: map[e],
    eeIncreased: map[ee],
    trIncreased: map[tr],
    eaBand,
  };
  if (second === "positive") input.larsLow = "present";
  else if (second === "negative") input.laviHigh = "absent";
  return input;
}

function lapOf(out) {
  return out.lap ?? null;
}

test("Figure 3 literal matrix: numeric and checkbox engines agree with the figure", () => {
  for (const [code, ea, second, grade, lap, indeterminate] of LITERALS) {
    const label = `${code} ea=${ea} second=${second}`;
    for (const out of [
      assessStandard(numericInput(code, ea, second)),
      gradeStandard(checkboxInput(code, ea, second)),
    ]) {
      assert.equal(out.grade, grade, label);
      assert.equal(lapOf(out), lap, label);
      assert.equal(Boolean(out.indeterminate), indeterminate, label);
    }
  }
});

test("Figure 3: the 27 core patterns stay in agreement across both engines", () => {
  const states = ["N", "A", "M"];
  const eas = ["missing", "low", "high", "ge2"];
  const seconds = ["none", "positive", "negative"];
  for (const e of states) {
    for (const ee of states) {
      for (const tr of states) {
        for (const ea of eas) {
          for (const second of seconds) {
            const code = `${e}${ee}${tr}`;
            const numeric = assessStandard(numericInput(code, ea, second));
            const checkbox = gradeStandard(checkboxInput(code, ea, second));
            const label = `${code} ea=${ea} second=${second}`;
            assert.equal(checkbox.grade, numeric.grade, label);
            assert.equal(lapOf(checkbox), lapOf(numeric), label);
            assert.equal(Boolean(checkbox.indeterminate), Boolean(numeric.indeterminate), label);
          }
        }
      }
    }
  }
});

test("Figure 3 cutoffs that select the branch, including equality", () => {
  const normalOther = { lateralEPrime: 10, septalEPrime: 8, tr: 2.2, lavi: 30, ea: 1 };
  assert.equal(assessStandard({ ...normalOther, averageEe: 14 }).grade, "Normal LAP");
  assert.equal(assessStandard({ ...normalOther, averageEe: 13.99 }).grade, "Normal diastolic function");
  assert.equal(
    assessStandard({ septalEPrime: 6, lateralEPrime: 9, averageEe: 8, tr: 2.2, ea: 0.8 }).grade,
    "Grade 1",
  );
  assert.equal(
    assessStandard({ septalEPrime: 6.01, lateralEPrime: 7.01, averageEe: 8, tr: 2.2, ea: 0.8 }).grade,
    "Normal diastolic function",
  );
  assert.equal(
    assessStandard({ septalEPrime: 5, averageEe: 8, tr: 2.2, ea: 0.81, lars: 18.01 }).grade,
    "Normal LAP",
  );
  assert.equal(
    assessStandard({ septalEPrime: 5, averageEe: 8, tr: 2.2, ea: 0.81, lars: 18 }).grade,
    "Grade 2",
  );
  assert.equal(
    assessStandard({ septalEPrime: 5, averageEe: 16, tr: 3, ea: 1.999 }).grade,
    "Grade 2",
  );
  assert.equal(
    assessStandard({ septalEPrime: 5, averageEe: 16, tr: 3, ea: 2 }).grade,
    "Grade 3",
  );
  assert.equal(
    assessStandard({ septalEPrime: 5, averageEe: 8, pasp: 35, ea: 1, ivrt: 70, lvef: "reduced" }).grade,
    "Grade 2",
  );
  assert.equal(
    assessStandard({ septalEPrime: 5, averageEe: 8, pasp: 34.99, ea: 1, ivrt: 71 }).grade,
    "Normal LAP",
  );
  assert.equal(
    assessStandard({ septalEPrime: 5, averageEe: 8, tr: 2.2, ea: 1, lavi: 34.01 }).grade,
    "Grade 2",
  );
  assert.equal(
    assessStandard({ septalEPrime: 5, averageEe: 8, tr: 2.2, ea: 1, sd: 0.67, lvef: "reduced" }).grade,
    "Grade 2",
  );
  assert.equal(
    assessStandard({ septalEPrime: 5, averageEe: 8, tr: 2.2, ea: 1, sd: 0.68, lvef: "reduced" }).grade,
    "Normal LAP",
  );
});

test("Section 11: preserved LVEF pulmonary vein S/D does not decide LAP by itself", () => {
  const core = { septalEPrime: 5, averageEe: 16, tr: 2.2, ea: 1.2 };
  const highOnly = assessStandard({ ...core, sd: 1, lvef: "preserved" });
  assert.equal(highOnly.indeterminate, true);
  assert.notEqual(highOnly.grade, "Normal LAP");
  assert.match(highOnly.note, /preserved/i);

  const highWithIvrt = assessStandard({ ...core, sd: 1, ivrt: 90, lvef: "preserved" });
  assert.equal(highWithIvrt.grade, "Normal LAP");

  const lowOnly = assessStandard({ ...core, sd: 0.67, lvef: "preserved" });
  assert.equal(lowOnly.indeterminate, true);
  assert.notEqual(lowOnly.grade, "Grade 2");

  const lowWithIvrt = assessStandard({ ...core, sd: 0.67, ivrt: 70, lvef: "preserved", ea: 2 });
  assert.equal(lowWithIvrt.grade, "Grade 3");

  const reduced = assessStandard({ ...core, sd: 1, lvef: "reduced" });
  assert.equal(reduced.grade, "Normal LAP");

  // LVEF was not said to be preserved. Figure 3 still uses S/D ≤ 0.67.
  // Section 11 does not withdraw the cutoff unless LVEF is normal.
  const unspecified = assessStandard({ ...core, sd: 1 });
  assert.equal(unspecified.grade, "Normal LAP");

  const bedsideHigh = gradeStandard({
    eReduced: "present",
    eeIncreased: "present",
    trIncreased: "absent",
    eaBand: "mid",
    lvef: "preserved",
    sdLow: "absent",
  });
  assert.equal(bedsideHigh.indeterminate, true);
  assert.notEqual(bedsideHigh.grade, "Normal LAP");

  const bedsideLow = gradeStandard({
    eReduced: "present",
    eeIncreased: "present",
    trIncreased: "absent",
    eaBand: "mid",
    lvef: "preserved",
    sdLow: "present",
  });
  assert.equal(bedsideLow.indeterminate, true);

  const bedsideConfirmed = gradeStandard({
    eReduced: "present",
    eeIncreased: "present",
    trIncreased: "absent",
    eaBand: "ge2",
    lvef: "preserved",
    sdLow: "present",
    ivrtShort: "present",
  });
  assert.equal(bedsideConfirmed.grade, "Grade 3");
});

test("Figure 3 footnote: a positive supplemental method agrees with a missing core variable", () => {
  const elevated = assessStandard({
    septalEPrime: 8,
    lateralEPrime: 10,
    averageEe: 14,
    ea: 1.5,
    valsalvaEaDecreasePct: 50,
  });
  assert.equal(elevated.grade, "Grade 2");

  const notQuite = assessStandard({
    septalEPrime: 8,
    lateralEPrime: 10,
    averageEe: 14,
    valsalvaEaDecreasePct: 49.9,
  });
  assert.equal(notQuite.grade, "Normal LAP");

  const twoAbnormal = assessStandard({
    septalEPrime: 5,
    averageEe: 15,
    ea: 2,
    lWave: 50,
  });
  assert.equal(twoAbnormal.grade, "Grade 3");

  const arAtCutoff = assessStandard({
    septalEPrime: 8,
    lateralEPrime: 10,
    averageEe: 14,
    arMinusA: 30,
  });
  assert.equal(arAtCutoff.grade, "Normal LAP");
});

test("second-stage fields are shown only when they can change the Figure 3 result", () => {
  assert.equal(needsSecond({}), false);
  assert.equal(
    needsSecond({ eReduced: "absent", eeIncreased: "absent", trIncreased: "absent" }),
    false,
  );
  assert.equal(
    needsSecond({
      eReduced: "present",
      eeIncreased: "present",
      trIncreased: "present",
      eaBand: "ge2",
    }),
    false,
  );
  assert.equal(
    needsSecond({
      eReduced: "present",
      eeIncreased: "absent",
      trIncreased: "absent",
      eaBand: "le08",
    }),
    false,
  );
  assert.equal(
    needsSecond({
      eReduced: "present",
      eeIncreased: "absent",
      trIncreased: "absent",
    }),
    false,
  );
  assert.equal(
    needsSecond({ eReduced: "absent", eeIncreased: "present", trIncreased: "unknown", eaBand: "mid" }),
    true,
  );
  assert.equal(
    needsSecond({ eReduced: "present", eeIncreased: "present", trIncreased: "unknown", eaBand: "mid" }),
    true,
  );
  assert.equal(
    needsSecond({ eReduced: "unknown", eeIncreased: "absent", trIncreased: "absent", eaBand: "le08" }),
    false,
  );
});

test("EchoGuide missing-core rule: an unmeasured core finding is not abnormal", () => {
  const expectBoth = (numeric, bedside, grade, lap) => {
    for (const out of [assessStandard(numeric), gradeStandard(bedside)]) {
      assert.equal(out.grade, grade);
      assert.equal(out.lap ?? null, lap);
      if (
        grade === "Indeterminate" ||
        grade === "Indeterminate grade" ||
        grade === "Verify measurements" ||
        grade === "Insufficient data for grading LV diastolic function"
      ) {
        assert.equal(out.indeterminate, true);
      }
    }
  };

  const eOnly = { septalEPrime: 5, ea: 0.8 };
  const eOnlyBed = {
    eReduced: "present",
    eeIncreased: "unknown",
    trIncreased: "unknown",
    eaBand: "le08",
  };
  expectBoth(eOnly, eOnlyBed, "Grade 1", "Normal");
  expectBoth({ ...eOnly, ea: 1.2, lars: 18 }, { ...eOnlyBed, eaBand: "mid", larsLow: "present" }, "Grade 2", "Mild to moderate increase");
  expectBoth({ ...eOnly, ea: 1.2, lavi: 34 }, { ...eOnlyBed, eaBand: "mid", laviHigh: "absent" }, "Normal LAP", "Normal");

  const two = { septalEPrime: 5, averageEe: 15, ea: 1.2 };
  const twoBed = {
    eReduced: "present",
    eeIncreased: "present",
    trIncreased: "unknown",
    eaBand: "mid",
  };
  expectBoth({ ...two, lars: 18 }, { ...twoBed, larsLow: "present" }, "Grade 2", "Mild to moderate increase");
  expectBoth({ ...two, lavi: 30 }, { ...twoBed, laviHigh: "absent" }, "Normal LAP", "Normal");

  const split = { septalEPrime: 8, lateralEPrime: 10, averageEe: 15, ea: 1.2 };
  const splitBed = {
    eReduced: "absent",
    eeIncreased: "present",
    trIncreased: "unknown",
    eaBand: "mid",
  };
  expectBoth({ ...split, lars: 18 }, { ...splitBed, larsLow: "present" }, "Grade 2", "Mild to moderate increase");
  expectBoth({ ...split, lavi: 30 }, { ...splitBed, laviHigh: "absent" }, "Normal LAP", "Normal");

  const isolated = gradeStandard({
    eReduced: "absent",
    eeIncreased: "absent",
    trIncreased: "present",
    eaBand: "mid",
    larsLow: "absent",
  });
  assert.equal(isolated.grade, "Normal LAP");
  assert.match(isolated.note, /Isolated increased TR\/PASP/);
  assert.equal(needsSecond({ eReduced: "absent", eeIncreased: "absent", trIncreased: "present" }), true);

  const supplementalYes = gradeStandard({
    eReduced: "absent",
    eeIncreased: "present",
    trIncreased: "absent",
    eaBand: "ge2",
    supplemental: "yes",
  });
  assert.equal(supplementalYes.grade, "Grade 3");
  const supplementalNo = gradeStandard({
    eReduced: "absent",
    eeIncreased: "present",
    trIncreased: "absent",
    eaBand: "mid",
    supplemental: "no",
  });
  assert.equal(supplementalNo.grade, "Normal LAP");
  const supplementalMissing = gradeStandard({
    eReduced: "absent",
    eeIncreased: "present",
    trIncreased: "absent",
    eaBand: "mid",
  });
  assert.equal(supplementalMissing.grade, "Indeterminate");

  const allNormal = assessStandard({
    septalEPrime: 8,
    lateralEPrime: 10,
    averageEe: 8,
    tr: 2.2,
    lars: 12,
  });
  assert.equal(allNormal.grade, "Normal diastolic function");
  assert.equal(allNormal.lap, "Normal");
  assert.equal(allNormal.note, null);
  assert.equal(
    gradeStandard({
      eReduced: "present",
      eeIncreased: "present",
      trIncreased: "present",
      eaBand: "ge2",
    }).grade,
    "Grade 3",
  );
  assert.equal(
    assessStandard({ septalEPrime: 5, averageEe: 8, tr: 2.2, ea: 0.8, lars: 10 }).grade,
    "Grade 1",
  );
});
