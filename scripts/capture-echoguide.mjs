/**
 * Drive ASE EchoGuide and write tests/fixtures/echoguide-sinus.json.
 *
 * Requires Playwright and a browser that can open
 * https://echoguide.asecho.org/lvdf-diastology. This VM was stopped by a
 * Cloudflare challenge, so the committed fixture records that failure.
 *
 *   npx playwright install chromium
 *   node scripts/capture-echoguide.mjs
 */
import { writeFileSync } from "node:fs";
import { chromium } from "playwright";

const URL = "https://echoguide.asecho.org/lvdf-diastology";
const TRI = ["Yes", "No", "N/A"];
const EA = ["N/A", "<=0.8", ">0.8 and <2", ">=2"];
const SECOND = [">=1 present", "None present", "None available or unreliable"];
const SUPP = ["Yes", "No"];

async function clickId(page, id) {
  const el = page.locator(`[id="${id}"]`);
  if ((await el.count()) === 0) return false;
  await el.first().click();
  return true;
}

async function diagnosis(page) {
  const text = await page.locator("body").innerText();
  const lines = text.split("\n").map((line) => line.trim()).filter(Boolean);
  const hit = lines.find((line) =>
    /grade|normal|indeterminate|verify|pulmonary|increased lap|diastolic/i.test(line),
  );
  return hit || lines.slice(-8).join(" | ");
}

async function setSpecial(page) {
  const select = page.locator("#holodiastolic-flow-reversal");
  if ((await select.count()) === 0) return;
  const options = await select.locator("option").allTextContents();
  const match = options.find((text) => /no special populations/i.test(text));
  if (match) await select.selectOption({ label: match });
}

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
await page.goto(URL, { waitUntil: "networkidle", timeout: 60000 });
await page.waitForTimeout(2000);
const title = await page.title();
if (/just a moment/i.test(title) || (await page.locator("#EVelocity_Yes").count()) === 0) {
  await browser.close();
  throw new Error(`EchoGuide did not load. Title: ${title}`);
}

const leaves = [];
for (const e of TRI) {
  for (const ee of TRI) {
    for (const tr of TRI) {
      await page.goto(URL, { waitUntil: "networkidle", timeout: 60000 });
      await setSpecial(page);
      await clickId(page, `EVelocity_${e}`);
      await clickId(page, `SeptalVelocity_${ee}`);
      await clickId(page, `TRVelocity_${tr}`);
      const blocked = e === "N/A" && ee !== "N/A";
      if (blocked) {
        leaves.push({
          e,
          ee,
          tr,
          ea: null,
          second: null,
          supplemental: null,
          ea2: null,
          diagnosis: await diagnosis(page),
        });
        continue;
      }
      for (const ea of EA) {
        await clickId(page, `EARatio_${ea}`);
        const secondVisible = (await page.locator('[id="AccessPulmonary_>=1 present"]').count()) > 0
          || (await page.getByText("None available or unreliable").count()) > 0;
        if (!secondVisible) {
          leaves.push({
            e, ee, tr, ea, second: null, supplemental: null, ea2: null,
            diagnosis: await diagnosis(page),
          });
          continue;
        }
        for (const second of SECOND) {
          await clickId(page, `AccessPulmonary_${second}`);
          if (second !== "None available or unreliable") {
            leaves.push({
              e, ee, tr, ea, second, supplemental: null, ea2: null,
              diagnosis: await diagnosis(page),
            });
            continue;
          }
          for (const supplemental of SUPP) {
            await clickId(page, `SupplementalMethods_${supplemental}`);
            if (supplemental === "No") {
              leaves.push({
                e, ee, tr, ea, second, supplemental, ea2: null,
                diagnosis: await diagnosis(page),
              });
              continue;
            }
            for (const ea2 of EA) {
              const usedSecond = await clickId(page, `EARatio2_${ea2}`);
              leaves.push({
                e, ee, tr, ea, second, supplemental,
                ea2: usedSecond ? ea2 : null,
                diagnosis: await diagnosis(page),
              });
            }
          }
        }
      }
    }
  }
}

await browser.close();
const fixture = {
  source: URL,
  capturedAt: new Date().toISOString(),
  reachable: true,
  reason: null,
  expectedLeafCount: 138,
  exceptions: [
    {
      id: "isolated-tr",
      rule: "Isolated increased TR/PASP keeps Figure 3 second-stage routing plus the non-cardiac PH caution.",
    },
    {
      id: "double-ea",
      rule: "A leaf whose first E/A and second E/A disagree is not expressible, because this calculator reuses the first E/A.",
    },
  ],
  leaves,
};
writeFileSync(new URL("../tests/fixtures/echoguide-sinus.json", import.meta.url), JSON.stringify(fixture, null, 2));
console.log(`wrote ${leaves.length} leaves`);
