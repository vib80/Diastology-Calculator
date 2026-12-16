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

const NORMAL_LAP_CLASSES = new Set(["normal-df", "grade1", "normal-lap"]);

/**
 * Figure 3 (Nagueh et al., J Am Soc Echocardiogr. 2025;38:537-569) partitions
 * a fully measured study into: all normal; reduced e' only; only E/e' or only
 * TR/PASP or any two abnormal; all three abnormal. The figure has no box for
 * a core variable that was not measured.
 *
 * Each missing variable is completed once as normal and once as abnormal.
 * A grade or a LAP class is reported only when every completion produces it.
 * Section 12 says to report LAP when the grade itself cannot be assigned, so
 * a shared LAP with more than one grade stays "Indeterminate grade".
 *
 * e, ee, tr: "abnormal" | "normal" | "missing"
 * ea: "low" (at or below the grade-1 floor) | "high" | "missing"
 * second: "elevated" | "normal" | "unavailable"
 */
export function resolveFigure3({ e, ee, tr, ea, second }) {
  const completions = expandCore([e, ee, tr]);
  const branches = completions.map((filled) => figure3Branch(filled, ea));
  const expandNeedEa = branches.some((branch) => branch !== "need-ea");
  const classes = completions.flatMap((filled) =>
    classesFor(figure3Branch(filled, ea), second, expandNeedEa),
  );
  const action = actionFor(classes, branches);
  return {
    action,
    classes: [...new Set(classes)],
    branches: [...new Set(branches)],
    ambiguous: action === "indeterminate" || action === "lap-normal-grade-ambiguous",
  };
}

export function figure3NeedsSecond(spec) {
  const mid = resolveFigure3({ ...spec, second: "unavailable" }).action;
  const up = resolveFigure3({ ...spec, second: "elevated" }).action;
  const down = resolveFigure3({ ...spec, second: "normal" }).action;
  return up !== mid || down !== mid;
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

function classesFor(branch, second, expandNeedEa) {
  if (branch === "normal-df") return ["normal-df"];
  if (branch === "grade1") return ["grade1"];
  if (branch === "elevated") return ["elevated"];
  if (branch === "need-ea" && !expandNeedEa) return ["need-ea"];
  if (branch === "need-ea") return ["grade1", ...secondClasses(second)];
  return secondClasses(second);
}

function secondClasses(second) {
  if (second === "elevated") return ["elevated"];
  if (second === "normal") return ["normal-lap"];
  return ["normal-lap", "elevated"];
}

function actionFor(classes, branches) {
  if (branches.every((branch) => branch === "need-ea")) return "need-ea";
  const unique = [...new Set(classes)];
  if (unique.length === 1) return unique[0];
  if (unique.every((item) => NORMAL_LAP_CLASSES.has(item))) return "lap-normal-grade-ambiguous";
  return "indeterminate";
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
  const decision = resolveFigure3({ ...spec, second: needs ? second.status : "unavailable" });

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
      ? `A second-stage finding is abnormal. The unmeasured core finding (${gap.join(", ")}) does not change the conclusion: every Figure 3 completion has increased LAP.`
      : "A second-stage finding is abnormal.";
    return byEa(
      lead,
      second.present.map((item) => item.criterion),
      secondNote,
    );
  }
  if (decision.action === "normal-lap") {
    const lead = gap.length
      ? `Filling in ${gap.join(", ")} either way still uses the second-stage branch. `
      : "";
    return report({
      grade: "Normal LAP",
      lap: "Normal",
      reason: `${lead}The core findings do not establish elevated LAP, and every second-stage finding that was measured is not abnormal. This is not grade 1.`,
      criteria,
      note: [secondNote, partialSecond].filter(Boolean).join(" ") || null,
    });
  }
  if (decision.action === "lap-normal-grade-ambiguous") {
    return report({
      grade: "Indeterminate grade",
      lap: "Normal",
      reason: ambiguousGradeReason(decision, gap),
      criteria,
      indeterminate: true,
      ambiguous: true,
      missing: stillNeeded(spec, decision, second, needs),
      note: [secondNote, "Section 12: LAP is reported when the diastolic grade cannot be assigned."]
        .filter(Boolean)
        .join(" "),
    });
  }

  return indeterminate(indeterminateReason(decision, gap, second), stillNeeded(spec, decision, second, needs), {
    criteria,
    ambiguous: true,
    note: secondNote,
  });
}

function ambiguousGradeReason(decision, gap) {
  const classes = new Set(decision.classes);
  const parts = [
    "The Figure 3 completions that remain possible do not assign the same grade.",
  ];
  if (gap.length) parts.push(`${gap.join(", ")} was not measured.`);
  if (classes.has("normal-df") && classes.has("grade1")) {
    parts.push(
      "If e' is normal, diastolic function is normal. If e' is reduced and E/A is at or below the grade-1 floor, the grade is 1. Both have normal LAP.",
    );
  } else if (classes.has("normal-df")) {
    parts.push(
      "One completion is normal diastolic function. The other has normal LAP on the second-stage branch and is not called normal diastolic function.",
    );
  } else if (classes.has("grade1")) {
    parts.push(
      "One completion is grade 1. The other has normal LAP and is not grade 1, because grade 1 requires reduced e' to be the only core abnormality.",
    );
  }
  parts.push("LAP is normal on every completion.");
  return parts.join(" ");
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
      "A second-stage parameter below the cutoff supports normal LAP only on the branch that uses those parameters. If the unmeasured core finding is abnormal as well, all three are abnormal and Figure 3 calls LAP increased without the second stage.",
    );
  } else if (second.status === "unavailable") {
    parts.push(
      "LARS, pulmonary vein S/D, LAVi, and IVRT were not measured. Unmeasured second-stage findings are not counted as normal.",
    );
  }
  return parts.join(" ");
}

function stillNeeded(spec, decision, second, needs) {
  const missing = coreMissingLabels(spec);
  if (spec.ea === "missing" && decision.classes.includes("grade1")) missing.push("E/A ratio");
  if (needs && second.status === "unavailable") {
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
