# Diastology Calculator

Educational calculator for left-ventricular diastolic-function grading and left-atrial pressure estimation.

The decision logic follows the 2025 American Society of Echocardiography update:

Nagueh SF, Sanborn DY, Oh JK, et al. Recommendations for the Evaluation of Left Ventricular Diastolic Function by Echocardiography and for Heart Failure With Preserved Ejection Fraction Diagnosis: An Update From the American Society of Echocardiography. *J Am Soc Echocardiogr.* 2025;38(7):537-569. [https://doi.org/10.1016/j.echo.2025.03.011](https://doi.org/10.1016/j.echo.2025.03.011)

Primary PDF: [https://www.asecho.org/wp-content/uploads/2025/07/Left-Ventricular-Diastolic-Function.pdf](https://www.asecho.org/wp-content/uploads/2025/07/Left-Ventricular-Diastolic-Function.pdf)

This document is an ASE update. It supersedes the 2016 ASE/EACVI diastolic-function guideline. It is not a new joint ASE/EACVI guideline. No newer ASE or ASE/EACVI recommendation was identified as of November 2026. ASE also lists a diastolic-function reference booklet with a later publishing date; that booklet was not a replacement document with different cutoffs.

## Use

Serve the folder and open `index.html`. ES modules do not load reliably from a `file://` URL.

```bash
python3 -m http.server 4173
```

Then open `http://127.0.0.1:4173/`.

Each finding starts as not measured. Mark present or absent only when that finding was assessed. On the atrial fibrillation, mitral annular calcification, pulmonary hypertension, and heart-transplant paths, not measured is never treated as normal. On the sinus-rhythm path, a core finding marked not measured is treated as not abnormal, matching ASE EchoGuide (`https://echoguide.asecho.org/lvdf-diastology`). Normal diastolic function still requires e′, E/e′, and TR/PASP all measured and normal. If e′ is normal and E/e′ or TR/PASP was not measured, the second-stage findings are used. If e′ and E/e′ are both not measured, the result is “Insufficient data for grading LV diastolic function.” E/e′ is not graded when e′ was not measured.

## Test

```bash
npm test
```

The tests encode each Figure 3, 4, 5, 6, and 8 branch used by the calculator, plus threshold boundaries (`>` versus `≥`, and the matching `<` / `≤` pairs).

## What the calculator applies

- Figure 2, presence of diastolic dysfunction, reported alongside the Figure 3 grade
- Figure 3, sinus-rhythm LAP and grade, aligned with ASE EchoGuide on the paths that calculator can express. A core variable marked not measured is treated as not abnormal, and the branch is chosen from the abnormal count among the measured core variables. Normal diastolic function requires all three core variables measured and normal. If e′ is normal, no core variable is abnormal, and E/e′ or TR/PASP was not measured, the second stage is used, then supplemental methods if the second stage is unavailable. If e′ and E/e′ are both not measured, the result is “Insufficient data for grading LV diastolic function.” If e′ is not measured and E/e′ was entered, the result is “Verify measurements. E/e′ cannot be calculated without e′” and no grade is assigned. Second-stage findings are LARS ≤ 18%, pulmonary vein S/D ≤ 0.67, LAVi > 34 mL/m², or IVRT ≤ 70 ms. Pulmonary vein S/D is not used alone when LVEF is preserved (Section 11). If those second-stage findings are unavailable, supplemental methods are used: PR end-diastolic velocity ≥ 2 m/s, PA diastolic pressure ≥ 16 mm Hg, mitral L-wave ≥ 50 cm/s, Ar−A > 30 ms, or a Valsalva E/A decrease ≥ 50%. One positive supplemental method grades LAP from E/A. None positive gives normal LAP. If supplemental methods are also unavailable, the result is indeterminate. Two exceptions stay with Figure 3 rather than EchoGuide: isolated increased TR/PASP, with e′ and E/e′ normal, still uses the second stage and adds the caution “Isolated increased TR/PASP: exclude non-cardiac pulmonary hypertension before applying this algorithm.” EchoGuide redirects that leaf to a pulmonary-hypertension path. A second E/A question after supplemental methods is not shown when E/A was already entered; that earlier E/A is reused. The bedside form also offers “Not available” for supplemental methods, which EchoGuide does not, and that choice is indeterminate.
- Table 6 age-specific e' limits and Table 5 age-specific E/A floors, used only when that option is turned on
- Figure 4, moderate or severe mitral annular calcification
- Figure 5 / Table 7, heart transplant recipients in sinus rhythm
- Figure 6, pulmonary hypertension when the standard algorithm does not apply
- Figure 8, atrial fibrillation
- Table 7 indicator lists for hypertrophic cardiomyopathy, restrictive cardiomyopathy, LVAD, sinus tachycardia, mitral regurgitation, and mitral stenosis
- Narrative criteria for pericardial constriction, aortic regurgitation, post-TEER transseptal LAP, and a uniphasic mitral A wave

## What it intentionally does not turn into a grade

The guideline names supportive findings for several populations without a counted algorithm. Those screens list the findings and do not invent a “how many positives” rule. In particular:

- Clinical history is outside this calculator. It reports the diastolic-function grade and the LAP estimate from the echocardiogram.
- H2FPEF and HFA-PEFF scores are discussed in the guideline and are not calculated here
- The Mayo constriction-versus-restriction tree (Figure 7) is cited by description; the figure itself is not reproduced as a numeric score
- Aortic stenosis uses the standard algorithm unless moderate or severe MAC is present; there is no separate AS tree
- Vendor-specific LA-strain normal ranges in Table 5 are reference data, not LAP cutoffs

Where the guideline text and a figure use different inequalities, the result follows the decision figure and the screen states the conflicting sentence.

## Disclaimer

This tool is for educational and decision-support purposes only. It is not a substitute for independent clinical judgment. Results must be verified by a qualified clinician against the full echocardiographic study and current guidelines. The tool is provided “as is,” without warranties of any kind, express or implied, including warranties of accuracy, completeness, merchantability, or fitness for a particular purpose. The author assumes no liability for clinical decisions or outcomes arising from its use.
