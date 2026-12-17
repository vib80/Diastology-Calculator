/**
 * Bedside finding grades for the 2025 ASE update.
 *
 * Each finding is "present", "absent", or "unknown" (not measured).
 * Unknown is never treated as absent. Figure 3 has no box for an unmeasured
 * core finding, so each missing finding is completed as both present and
 * absent. A grade or LAP is reported only when every completion agrees.
 */

export function findingState(value) {
  if (value === "present" || value === true) return "present";
  if (value === "absent" || value === false) return "absent";
  return "unknown";
}

export function countPresent(input, keys) {
  return keys.filter((key) => findingState(input[key]) === "present").length;
}

function withState(defs, input) {
  return defs.map((item) => ({ ...item, state: findingState(input[item.key]) }));
}

function report(fields) {
  return {
    grade: "Indeterminate",
    lap: null,
    reason: "",
    criteria: [],
    note: null,
    figure: "",
    indeterminate: false,
    missing: [],
    ...fields,
  };
}

function indeterminate(reason, missing, extra = {}) {
  return report({
    indeterminate: true,
    reason,
    missing,
    ...extra,
  });
}

function eaBand(input) {
  if (!input.eaBand || input.eaBand === "unknown") return "unknown";
  return input.eaBand;
}

const STANDARD_CORE = [
  { key: "eReduced", missing: "Reduced e'", criterion: "Reduced e' velocity" },
  { key: "eeIncreased", missing: "Increased E/e'", criterion: "Increased E/e' ratio" },
  {
    key: "trIncreased",
    missing: "TR velocity or PASP",
    criterion: "TR velocity ≥ 2.8 m/s or PASP ≥ 35 mm Hg",
  },
];

const STANDARD_SECOND = [
  { key: "larsLow", missing: "LARS", criterion: "LARS ≤ 18%" },
  { key: "sdLow", missing: "Pulmonary vein S/D", criterion: "Pulmonary vein S/D ≤ 0.67" },
  { key: "laviHigh", missing: "LAVi", criterion: "LAVi > 34 mL/m²" },
  { key: "ivrtShort", missing: "IVRT", criterion: "IVRT ≤ 70 ms" },
];

/**
 * Figure 3 has no box for an unmeasured core variable. The grade is assigned
 * only when every completion (each missing variable tried as normal and as
 * abnormal) produces that same grade. LAP is stepwise, after Lababidi et al.,
 * Circulation 2025: if the measured core variables do not already determine
 * LAP, the Figure 3 second-stage rule is applied (≥1 abnormal tie-breaker
 * means increased LAP; a measured tie-breaker that is not abnormal means
 * normal LAP). An unmeasured value is never treated as normal.
 *
 * e, ee, tr: "abnormal" | "normal" | "missing"
 * ea: "low" | "high" | "missing" (high means above the grade-1 floor)
 * eaDetail: "low" | "mid" | "ge2" | "missing"
 * second: "elevated" | "normal" | "unavailable"
 */
export function resolveFigure3({ e, ee, tr, ea, eaDetail, second }) {
  const detail = eaDetail || (ea === "low" ? "low" : ea === "missing" ? "missing" : "mid");
  const missingCount = [e, ee, tr].filter((state) => state === "missing").length;
  const completions = expandCore([e, ee, tr]);
  const branches = completions.map((filled) => figure3Branch(filled, ea));
  const expandNeedEa = branches.some((branch) => branch !== "need-ea");
  if (!expandNeedEa && branches[0] === "need-ea") {
    return decision({
      action: "need-ea",
      grade: "Indeterminate",
      lap: null,
      indeterminate: true,
      missingCore: false,
      stepwise: false,
      classes: ["need-ea"],
      branches,
    });
  }
  const outcomes = completions.flatMap((filled) =>
    outcomesFor(figure3Branch(filled, ea), detail, second, expandNeedEa),
  );
  const grades = [...new Set(outcomes.map((item) => item.grade))];
  const laps = [...new Set(outcomes.map((item) => item.lap))];
  const classes = [...new Set(outcomes.map((item) => item.className))];
  const unanimousGrade = grades.length === 1 ? grades[0] : null;
  const unanimousLap = laps.length === 1 ? laps[0] : null;
  const usedSecondStage = branches.includes("second");

  if (unanimousGrade) {
    return decision({
      action: actionForGrade(unanimousGrade),
      grade: unanimousGrade,
      lap: lapWording(unanimousLap, unanimousGrade, detail),
      indeterminate: unanimousGrade === "Indeterminate grade",
      missingCore: missingCount > 0,
      stepwise: false,
      usedSecondStage,
      classes,
      branches,
    });
  }

  let lapClass = unanimousLap;
  let stepwise = false;
  if (
    lapClass == null &&
    missingCount > 0 &&
    missingCount < 3 &&
    (second === "elevated" || second === "normal")
  ) {
    lapClass = second === "normal" ? "normal" : "elevated";
    stepwise = true;
  }
  if (lapClass == null) {
    return decision({
      action: "indeterminate",
      grade: "Indeterminate",
      lap: null,
      indeterminate: true,
      missingCore: missingCount > 0,
      stepwise: false,
      usedSecondStage,
      classes,
      branches,
    });
  }
  return decision({
    action: "indeterminate-grade",
    grade: "Indeterminate grade",
    lap: lapWording(lapClass, null, detail),
    indeterminate: true,
    missingCore: missingCount > 0,
    stepwise,
    usedSecondStage,
    classes,
    branches,
  });
}

export function missingCoreNote(result) {
  if (!result?.missingCore) return null;
  const rule = "The 2025 guideline gives no explicit rule for missing core variables.";
  if (result.lap == null) {
    return `A core variable was not measured. ${rule} Tie-breakers were unavailable or inconclusive, so LAP is indeterminate.`;
  }
  if (result.stepwise || result.usedSecondStage) {
    const how = result.supplemental
      ? "LAP was estimated from a supplemental method because the second-stage parameters were unavailable or inconclusive."
      : "LAP was estimated stepwise from the second-stage parameters.";
    return `A core variable was not measured. ${how} ${rule}`;
  }
  return `A core variable was not measured. ${rule}`;
}

export function figure3NeedsSecond(spec) {
  if ([spec.e, spec.ee, spec.tr].every((state) => state === "missing")) return false;
  const mid = resolveFigure3({ ...spec, second: "unavailable" });
  const up = resolveFigure3({ ...spec, second: "elevated" });
  const down = resolveFigure3({ ...spec, second: "normal" });
  return mid.grade !== up.grade || mid.grade !== down.grade || mid.lap !== up.lap || mid.lap !== down.lap;
}

function decision(fields) {
  return {
    supplemental: false,
    usedSecondStage: false,
    ...fields,
  };
}

function actionForGrade(grade) {
  if (grade === "Normal diastolic function") return "normal-df";
  if (grade === "Grade 1") return "grade1";
  if (grade === "Normal LAP") return "normal-lap";
  if (grade === "Indeterminate grade") return "indeterminate-grade";
  return "elevated";
}

function outcomesFor(branch, eaDetail, second, expandNeedEa) {
  if (branch === "normal-df") {
    return [{ grade: "Normal diastolic function", lap: "normal", className: "normal-df" }];
  }
  if (branch === "grade1") return [{ grade: "Grade 1", lap: "normal", className: "grade1" }];
  if (branch === "elevated") return [elevatedOutcome(eaDetail)];
  if (branch === "need-ea" && !expandNeedEa) {
    return [{ grade: "need-ea", lap: null, className: "need-ea" }];
  }
  if (branch === "need-ea") {
    return [
      { grade: "Grade 1", lap: "normal", className: "grade1" },
      ...outcomesFor("second", eaDetail, second, true),
    ];
  }
  if (second === "elevated") return [elevatedOutcome(eaDetail)];
  if (second === "normal") return [{ grade: "Normal LAP", lap: "normal", className: "normal-lap" }];
  return [
    { grade: "Normal LAP", lap: "normal", className: "normal-lap" },
    elevatedOutcome(eaDetail),
  ];
}

function elevatedOutcome(eaDetail) {
  if (eaDetail === "ge2") return { grade: "Grade 3", lap: "elevated", className: "elevated" };
  if (eaDetail === "missing") {
    return { grade: "Indeterminate grade", lap: "elevated", className: "elevated" };
  }
  return { grade: "Grade 2", lap: "elevated", className: "elevated" };
}

function lapWording(lapClass, grade, eaDetail) {
  if (lapClass === "normal") return "Normal";
  if (grade === "Grade 3" || eaDetail === "ge2") return "Marked increase";
  if (grade === "Grade 2" || eaDetail === "low" || eaDetail === "mid") return "Mild to moderate increase";
  return "Increased";
}

function expandCore(states) {
  const missingAt = [];
  states.forEach((state, index) => {
    if (state === "missing") missingAt.push(index);
  });
  const total = 1 << missingAt.length;
  const completions = [];
  for (let mask = 0; mask < total; mask += 1) {
    const filled = states.map((state) => (state === "missing" ? "normal" : state));
    missingAt.forEach((index, bit) => {
      filled[index] = mask & (1 << bit) ? "abnormal" : "normal";
    });
    completions.push(filled);
  }
  return completions;
}

function figure3Branch(filled, ea) {
  const abnormal = filled.filter((state) => state === "abnormal").length;
  if (abnormal === 0) return "normal-df";
  if (abnormal === 3) return "elevated";
  if (abnormal === 1 && filled[0] === "abnormal") {
    if (ea === "low") return "grade1";
    if (ea === "missing") return "need-ea";
  }
  return "second";
}

const AFIB_CORE = [
  { key: "afibE", missing: "Mitral E velocity", criterion: "Mitral E velocity ≥ 100 cm/s" },
  { key: "afibEe", missing: "Septal E/e'", criterion: "Septal E/e' > 11" },
  {
    key: "afibTr",
    missing: "TR velocity or PASP",
    criterion: "TR velocity > 2.8 m/s or PASP > 35 mm Hg",
  },
  { key: "afibDt", missing: "Deceleration time", criterion: "Deceleration time ≤ 160 ms" },
];

const AFIB_SUPP = [
  { key: "afibLars", missing: "LARS", criterion: "LARS < 18%" },
  { key: "afibSd", missing: "Pulmonary vein S/D", criterion: "Pulmonary vein S/D < 1" },
  { key: "afibBmi", missing: "BMI", criterion: "BMI > 30 kg/m²" },
];

function coreSpec(input) {
  const core = withState(STANDARD_CORE, input);
  const asState = (item) =>
    item.state === "present" ? "abnormal" : item.state === "absent" ? "normal" : "missing";
  const ea = eaBand(input);
  return {
    core,
    e: asState(core[0]),
    ee: asState(core[1]),
    tr: asState(core[2]),
    ea: ea === "le08" ? "low" : ea === "unknown" ? "missing" : "high",
    eaDetail: ea === "le08" ? "low" : ea === "ge2" ? "ge2" : ea === "unknown" ? "missing" : "mid",
    eaBand: ea,
  };
}

export function needsSecond(input) {
  const spec = coreSpec(input);
  return figure3NeedsSecond(spec);
}

function secondFromFindings(input) {
  const preserved = input.lvef === "preserved";
  const second = withState(STANDARD_SECOND, input);
  const present = [];
  const absent = [];
  const unknown = [];
  const notes = [];
  for (const item of second) {
    if (item.key === "sdLow" && preserved && item.state !== "unknown") {
      notes.push(
        item.state === "present"
          ? "Pulmonary vein S/D ≤ 0.67 was not used as elevated LAP because LVEF is preserved. Section 11 asks for IVRT confirmation. IVRT ≤ 70 ms is counted on its own."
          : "Pulmonary vein S/D above 0.67 was not used as normal LAP because LVEF is preserved. Section 11 says the ratio can remain above 0.67 despite elevated LAP, and asks for IVRT or a supplemental method.",
      );
      continue;
    }
    if (item.state === "present") present.push(item);
    else if (item.state === "absent") absent.push(item);
    else unknown.push(item);
  }
  return {
    status: present.length > 0 ? "elevated" : absent.length > 0 ? "normal" : "unavailable",
    present,
    absent,
    unknown,
    notes,
  };
}

function coreMissingLabels(spec) {
  const labels = [];
  if (spec.e === "missing") labels.push("Reduced e'");
  if (spec.ee === "missing") labels.push("Increased E/e'");
  if (spec.tr === "missing") labels.push("TR velocity or PASP");
  return labels;
}

export function gradeStandard(input = {}) {
  const spec = coreSpec(input);
  const { core, eaBand: ea } = spec;
  const present = core.filter((item) => item.state === "present");
  const unknown = core.filter((item) => item.state === "unknown");
  const criteria = present.map((item) => item.criterion);
  const needs = figure3NeedsSecond(spec);
  const second = needs ? secondFromFindings(input) : secondFromFindings({});
  const decision = resolveFigure3({
    ...spec,
    second: needs ? second.status : "unavailable",
  });

  const byEa = (lead, extraCriteria = [], note = null) => {
    const names = [...criteria, ...extraCriteria];
    if (ea === "ge2") {
      return report({
        grade: "Grade 3",
        lap: "Marked increase",
        reason: `${lead} E/A is ≥ 2.`,
        criteria: names,
        note,
      });
    }
    if (ea === "le08" || ea === "mid") {
      return report({
        grade: "Grade 2",
        lap: "Mild to moderate increase",
        reason: `${lead} E/A is < 2.`,
        criteria: names,
        note,
      });
    }
    return report({
      grade: "Indeterminate grade",
      lap: "Increased",
      reason: `${lead} E/A was not measured, so grade 2 cannot be separated from grade 3.`,
      criteria: names,
      indeterminate: true,
      missing: ["E/A ratio"],
      note,
    });
  };

  if (present.length === 0 && unknown.length === core.length && ea === "unknown" && !needs) {
    return indeterminate(
      "No core findings have been measured. An unmeasured finding is not counted as normal.",
      unknown.map((item) => item.missing),
    );
  }

  const gap = coreMissingLabels(spec);
  const secondNote = second.notes.filter(Boolean).join(" ") || null;
  const partialSecond =
    second.unknown.length && (second.present.length || second.absent.length)
      ? "Unmeasured second-stage findings were not counted as normal."
      : null;
  const gapNote = missingCoreNote(decision);
  const secondNames = second.present.map((item) => item.criterion);

  if (decision.action === "normal-df") {
    return report({
      grade: "Normal diastolic function",
      lap: "Normal",
      reason: "e', E/e', and TR velocity or PASP are not increased.",
    });
  }
  if (decision.action === "grade1") {
    return report({
      grade: "Grade 1",
      lap: "Normal",
      reason: "Only e' is reduced, and E/A is ≤ 0.8.",
      criteria: [...criteria, "E/A ≤ 0.8"],
    });
  }
  if (decision.action === "need-ea") {
    return indeterminate(
      "Only e' is reduced. E/A was not measured: ≤ 0.8 is grade 1, and a higher E/A uses the second-stage findings.",
      ["E/A ratio"],
      { criteria },
    );
  }
  if (decision.action === "elevated" && present.length === 3) {
    return byEa("All three core findings are abnormal.");
  }
  if (decision.action === "elevated") {
    const lead = gap.length
      ? `Every completion of the unmeasured core finding (${gap.join(", ")}) has the same increased-LAP grade.`
      : "A second-stage finding is abnormal.";
    return byEa(lead, secondNames, joinNotes(secondNote, gapNote));
  }
  if (decision.action === "normal-lap") {
    const lead = gap.length
      ? `Filling in ${gap.join(", ")} either way still gives normal LAP. `
      : "";
    return report({
      grade: "Normal LAP",
      lap: "Normal",
      reason: `${lead}The core findings do not establish elevated LAP, and every second-stage finding that was measured is not abnormal. This is not grade 1.`,
      criteria,
      note: joinNotes(secondNote, partialSecond, gapNote),
    });
  }
  if (decision.action === "indeterminate-grade") {
    return report({
      grade: "Indeterminate grade",
      lap: decision.lap,
      reason: indeterminateGradeReason(decision, gap),
      criteria: decision.lap === "Normal" ? criteria : [...criteria, ...secondNames],
      indeterminate: true,
      ambiguous: true,
      missing: stillNeeded(spec, decision, second, needs),
      note: joinNotes(secondNote, gapNote, "Section 12: the grade is indeterminate and the LAP status is reported."),
    });
  }

  return indeterminate(indeterminateReason(decision, gap, second), stillNeeded(spec, decision, second, needs), {
    criteria,
    ambiguous: true,
    note: joinNotes(secondNote, gapNote),
  });
}

function joinNotes(...parts) {
  return parts.filter(Boolean).join(" ") || null;
}

function indeterminateGradeReason(decision, gap) {
  const gapText = gap.length ? `${gap.join(", ")} was not measured. ` : "";
  if (decision.stepwise && decision.lap === "Normal") {
    return `${gapText}The measured core findings do not determine LAP for every possible value of the unmeasured finding. The tie-breakers that were measured are not abnormal, so LAP is normal. The completions do not all assign the same grade.`;
  }
  if (decision.stepwise) {
    return `${gapText}The measured core findings do not determine LAP for every possible value of the unmeasured finding. A tie-breaker meets the elevated cutoff, so LAP is increased. The completions do not all assign the same grade.`;
  }
  return `${gapText}The completions do not assign the same grade. LAP is ${decision.lap} on every completion.`;
}

function indeterminateReason(decision, gap, second) {
  const classes = new Set(decision.classes);
  const parts = ["Figure 3 does not give one LAP conclusion for this combination."];
  if (gap.length) parts.push(`${gap.join(", ")} was not measured.`);
  if (classes.has("normal-df") && classes.has("elevated")) {
    parts.push(
      "One completion is normal diastolic function, which does not use second-stage parameters. Another completion has increased LAP.",
    );
  } else if (classes.has("grade1") && classes.has("elevated")) {
    parts.push(
      "Grade 1, with normal LAP, is still possible. Grade 1 requires reduced e' as the only core abnormality and an E/A at or below the low cutoff. Another completion has increased LAP.",
    );
  } else if (classes.has("normal-lap") && classes.has("elevated")) {
    parts.push(
      "The tie-breakers were not available, so LAP was not taken from an assumed value of the unmeasured core finding.",
    );
  } else if (second.status === "unavailable") {
    parts.push(
      "LARS, pulmonary vein S/D, LAVi, and IVRT were not measured. Unmeasured second-stage findings are not counted as normal.",
    );
  }
  return parts.join(" ");
}

function stillNeeded(spec, decision, second, needs) {
  const missing = [];
  if (decision.grade === "Indeterminate" || decision.grade === "Indeterminate grade") {
    missing.push(...coreMissingLabels(spec));
  }
  if (spec.ea === "missing" && decision.classes?.includes("grade1")) missing.push("E/A ratio");
  if (spec.ea === "missing" && decision.lap && decision.lap !== "Normal") missing.push("E/A ratio");
  if (needs && second.status === "unavailable" && decision.lap == null) {
    missing.push(...second.unknown.map((item) => item.missing));
  }
  return [...new Set(missing)];
}

export function gradeAfib(input = {}) {
  const core = withState(AFIB_CORE, input);
  const supp = withState(AFIB_SUPP, input);
  const positive = core.filter((item) => item.state === "present");
  const unknown = core.filter((item) => item.state === "unknown");
  const criteria = positive.map((item) => item.criterion);

  if (positive.length === 0 && unknown.length === core.length) {
    return indeterminate(
      "No atrial fibrillation findings have been measured. An unmeasured finding is not counted as normal.",
      core.map((item) => item.missing),
    );
  }
  if (positive.length >= 3) {
    return report({
      grade: "Elevated LAP",
      lap: "Elevated",
      reason: "Three or more core criteria are positive.",
      criteria,
    });
  }
  if (positive.length === 2) {
    const suppPos = supp.filter((item) => item.state === "present");
    const suppUnknown = supp.filter((item) => item.state === "unknown");
    const names = [...criteria, ...suppPos.map((item) => item.criterion)];
    if (unknown.length > 0 && suppPos.length < 2) {
      return indeterminate(
        "Two core criteria are positive and another core finding was not measured, so this study could still meet three or more core criteria. It is not called normal.",
        [...unknown.map((item) => item.missing), ...suppUnknown.map((item) => item.missing)],
        { criteria: names },
      );
    }
    if (suppPos.length >= 2) {
      return report({
        grade: "Elevated LAP",
        lap: "Elevated",
        reason: "Two core criteria are positive and at least two supplemental criteria are positive.",
        criteria: names,
      });
    }
    if (suppPos.length === 1 && suppUnknown.length === 0) {
      return report({
        grade: "Indeterminate",
        lap: null,
        reason: "Two core criteria are positive and only one supplemental criterion is positive.",
        criteria: names,
        indeterminate: true,
      });
    }
    if (suppUnknown.length > 0) {
      return indeterminate(
        suppPos.length === 1
          ? "Two core criteria are positive and only one supplemental criterion is positive. The other supplemental findings were not measured."
          : "Two core criteria are positive, and the supplemental findings were not measured. They are not counted as normal.",
        suppUnknown.map((item) => item.missing),
        { criteria: names },
      );
    }
    return report({
      grade: "Normal LAP",
      lap: "Normal",
      reason: "Two core criteria are positive and all three supplemental criteria are negative.",
      criteria,
    });
  }
  if (unknown.length > 0) {
    return indeterminate(
      "Fewer than two core criteria are positive, but not every core finding was measured. LAP is normal only when none or one criterion is positive after every core finding has been measured.",
      unknown.map((item) => item.missing),
      { criteria },
    );
  }
  return report({
    grade: "Normal LAP",
    lap: "Normal",
    reason:
      positive.length === 0
        ? "All four core criteria were measured and none is positive."
        : "All four core criteria were measured and only one is positive.",
    criteria,
  });
}

export function gradeMac(input = {}) {
  const ea = input.macEa;
  if (!ea || ea === "unknown") {
    return indeterminate("E/A was not measured.", ["E/A ratio"]);
  }
  if (ea === "low") {
    return report({
      grade: "Normal LAP",
      lap: "Normal",
      reason: "In moderate or severe MAC, E/A < 0.8 usually means LAP is normal.",
    });
  }
  if (ea === "high") {
    return report({
      grade: "Elevated LAP",
      lap: "Elevated",
      reason: "In moderate or severe MAC, E/A > 1.8 usually means LAP is elevated.",
    });
  }
  const ivrt = findingState(input.macIvrtShort);
  if (ivrt === "unknown") {
    return indeterminate(
      "E/A is 0.8 to 1.8. IVRT was not measured, and a missing IVRT is not treated as ≥ 80 ms.",
      ["IVRT"],
    );
  }
  if (ivrt === "present") {
    return report({
      grade: "Elevated LAP",
      lap: "Elevated",
      reason: "E/A is 0.8 to 1.8 and IVRT is < 80 ms, so LAP is elevated.",
      criteria: ["IVRT < 80 ms"],
    });
  }
  return report({
    grade: "Normal LAP",
    lap: "Normal",
    reason: "E/A is 0.8 to 1.8 and IVRT is ≥ 80 ms, so LAP is usually normal.",
    criteria: ["IVRT ≥ 80 ms"],
  });
}

export function gradePh(input = {}) {
  if (!input.phPath || input.phPath === "unknown") {
    return indeterminate("Mitral filling was not measured.", ["Mitral filling"]);
  }
  if (input.phPath === "normal") {
    return report({
      grade: "Normal LAP",
      lap: "Normal",
      reason: "E/A ≤ 0.8 and E ≤ 50 cm/s.",
    });
  }
  if (input.phPath === "high") {
    return report({
      grade: "Elevated LAP",
      lap: "Elevated",
      reason: "E/A ≥ 2 and e' is reduced.",
    });
  }
  const lars = findingState(input.phLarsLow);
  if (lars === "present") {
    return report({
      grade: "Elevated LAP",
      lap: "Elevated",
      reason: "The mitral filling pattern is intermediate and LARS is ≤ 18%.",
      criteria: ["LARS ≤ 18%"],
    });
  }
  if (lars === "absent") {
    return report({
      grade: "Normal LAP",
      lap: "Normal",
      reason: "The mitral filling pattern is intermediate and LARS is > 18%.",
    });
  }
  if (!input.phEe || input.phEe === "unknown") {
    return indeterminate("LARS was not measured, and lateral E/e' was not measured.", [
      "LARS",
      "Lateral E/e'",
    ]);
  }
  if (input.phEe === "low") {
    return report({
      grade: "Normal LAP",
      lap: "Normal",
      reason: "LARS was not measured and lateral E/e' is < 8.",
    });
  }
  if (input.phEe === "high") {
    return report({
      grade: "Elevated LAP",
      lap: "Elevated",
      reason: "LARS was not measured and lateral E/e' is > 13.",
    });
  }
  return report({
    grade: "Indeterminate",
    indeterminate: true,
    reason: "LARS was not measured and lateral E/e' is 8 to 13.",
  });
}

export function gradeHtx(input = {}) {
  if (!input.htxEe || input.htxEe === "unknown") {
    return indeterminate(
      "Average E/e' was not measured. A single annulus is not the average.",
      ["Average E/e'"],
    );
  }
  if (input.htxEe === "low") {
    return report({ grade: "Normal LAP", lap: "Normal", reason: "Average E/e' is < 7." });
  }
  if (input.htxEe === "high") {
    return report({ grade: "Elevated LAP", lap: "Elevated", reason: "Average E/e' is > 14." });
  }
  const sr = findingState(input.htxSrHigh);
  if (sr === "present") {
    return report({
      grade: "Elevated LAP",
      lap: "Elevated",
      reason: "Average E/e' is intermediate and E/SRIVR is > 200 cm.",
    });
  }
  if (sr === "absent") {
    return report({
      grade: "Normal LAP",
      lap: "Normal",
      reason: "Average E/e' is intermediate and E/SRIVR is ≤ 200 cm.",
    });
  }
  const tr = findingState(input.htxTrHigh);
  if (tr === "unknown") {
    return indeterminate(
      "Average E/e' is intermediate. E/SRIVR was not measured, and TR velocity was not measured.",
      ["E/SRIVR", "TR velocity"],
    );
  }
  if (tr === "absent") {
    return report({
      grade: "Normal LAP",
      lap: "Normal",
      reason: "E/SRIVR is unavailable and TR velocity is ≤ 2.8 m/s.",
    });
  }
  return report({
    grade: "Elevated LAP",
    lap: "Elevated",
    reason: "E/SRIVR is unavailable and TR velocity is > 2.8 m/s.",
  });
}
