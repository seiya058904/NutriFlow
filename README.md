<p align="center">
  <img src="readme-cover.svg" width="100%" alt="NutriFlow — A plate of radial leaves and a golden yolk beside a four-point daily log." />
</p>

<h1 align="center">NutriFlow 2.0</h1>

<p align="center">
  <strong>Small daily entries. A clearer view of your progress.</strong><br />
  A calm, local-first tracker for calories, protein, water, and weight — no account, no backend, no noise.
</p>

<p align="center">
  <a href="https://seiya058904.github.io/NutriFlow/"><strong>Open NutriFlow</strong></a>
  &nbsp;·&nbsp; <a href="#a-look-inside">Screenshots</a>
  &nbsp;·&nbsp; <a href="#the-daily-picture">What you track</a>
  &nbsp;·&nbsp; <a href="#choose-your-entry">Online or offline</a>
  &nbsp;·&nbsp; <a href="#your-data-stays-yours">Data &amp; backups</a>
  &nbsp;·&nbsp; <a href="#for-developers">Development</a>
</p>

<p align="center"><sub>Four daily metrics · Long-term trends · Light &amp; dark · Local storage only · Simplified Chinese UI</sub></p>

<p align="center">
  <img src="docs/screenshots/desktop-light.jpg" width="100%" alt="A week picker and daily energy dial beside the editor, followed by a 30-day intake chart and weekly statistics" />
</p>

---

Consistency is easier to understand when you can see it. NutriFlow keeps everyday measurements and longer-term trends in one quiet workspace—a personal tracking tool, not a calorie prescription, diet plan, or substitute for medical advice.

<a id="a-look-inside"></a>
## A look inside

Pick a day in the week strip to inspect saved readings, edit any of the four metrics inline (unsaved edits follow their date while the page stays open), or switch tabs on mobile to review a full month without popping open the keyboard.

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/mobile-light.jpg" width="300" alt="Today's nutrition, water and weight above a two-column phone editor and bottom navigation" /><br />
      <sub>Daily overview &amp; editor</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/mobile-dark.jpg" width="300" alt="NutriFlow on a phone in dark mode: monthly calendar with colored target markers and the selected day's review" /><br />
      <sub>Calendar with daily target markers</sub>
    </td>
  </tr>
</table>

<details>
<summary>Dark mode on desktop</summary>
<p align="center">
  <img src="docs/screenshots/desktop-dark.jpg" width="100%" alt="NutriFlow in dark mode with a moonlit landscape, daily progress, trend chart and weekly summaries" />
</p>
</details>

<sub>Screenshots use synthetic demo data.</sub>

<a id="the-daily-picture"></a>
## What you track

| Metric | Unit | Purpose |
| :--- | :--- | :--- |
| Calorie intake | kcal | Simple daily energy log against your personal target |
| Protein | g | Track daily consistency alongside other metrics |
| Water | ml | Lightweight hydration log next to nutrition and weight |
| Weight | kg | Follow multi-day trends rather than reacting to one reading |

- **Calendar & streaks** — Browse recorded days and navigate history effortlessly.
- **Trends at different scales** — 7-day, 30-day, and full-history views with touch, hover, and arrow-key inspection (weekly averages include recorded days only).
- **Light & dark, two layouts** — Switch between Classic (经典, default) and Forest (森系); backups carry light/dark mode while layout stays per device.
- **Mobile-first ergonomics** — Bottom tab bar, large touch targets, and readable narrow-screen charts.
- **Safe imports & honest saves** — Preview pasted text/tables, import CSV/TSV/JSON with overwrite confirmation, and surface failed saves immediately.

<a id="choose-your-entry"></a>
## Online or offline

- **Online (GitHub Pages):** [seiya058904.github.io/NutriFlow](https://seiya058904.github.io/NutriFlow/) — deploys the clean, seed-free standalone build.
- **Offline (single HTML file):** Open [`NutriFlow.html`](NutriFlow.html), click **Download raw file**, and open it locally in a modern browser. Zero backend, build step, or dependencies.

> [!IMPORTANT]
> [`NutriFlow.html`](NutriFlow.html) is the canonical seed-free application. [`index.html`](index.html) holds **development/demo seed data** and extra PWA wiring and is not the official offline distribution.

<a id="your-data-stays-yours"></a>
## Data & backups

Records and preferences live in the current browser's `localStorage` with no server uploads or account sync. Hosted and `file://` copies keep separate storage—move between them with a **Full backup**.

| Export format | Best for | Includes |
| :--- | :--- | :--- |
| CSV | Spreadsheets and review | Daily measurements |
| JSON | Interchange and older formats | Daily record array |
| Full backup | Moving or restoring state | Records, personal targets, and theme |

- Pasted records show a preview; replacing files and full restores require confirmation and check for cross-tab changes.
- Duplicate dates within a single import batch are rejected atomically.
- Empty fields and numeric zero remain distinct when parsing structured columns.
- Full-backup restores keep rollback and recovery-journal guards; unresolved recovery pauses writes rather than risking damage.

<details>
<summary>Copy-ready import examples</summary>

CSV / tab-separated (`date, intake kcal, weight kg, protein g, water ml`; leave missing values blank):

```csv
2026-01-01,1800,70.0,100,2000
2026-01-02,1750,,105,2100
```

Labeled plain text (optional measurements, any order):

```text
2026-01-02 protein 105g intake 1750kcal water 2100ml
```

</details>

<a id="for-developers"></a>
<details>
<summary><strong>For developers — source map &amp; verification</strong></summary>

Plain HTML, CSS, and JavaScript with zero runtime packages or build step.

| Path | Purpose |
| :--- | :--- |
| [`NutriFlow.html`](NutriFlow.html) | Canonical seed-free standalone and Pages source |
| [`index.html`](index.html) | Development/demo variant with intentional seed data and PWA wiring |
| [`test-reliability.js`](test-reliability.js) | Persistence, import, backup, and shared-logic regression tests |
| [`test-parity.js`](test-parity.js) | Structure, style, and behavior parity across both HTML entries |
| [`check-html-syntax.js`](check-html-syntax.js) | Inline JavaScript syntax validation |
| [`check-repo-structure.js`](check-repo-structure.js) | Entry-point and seed-boundary checks |
| [`manifest.json`](manifest.json) · [`sw.js`](sw.js) | PWA resources for the development/demo entry |

```bash
node test-reliability.js
node test-service-worker.js
node test-parity.js
node check-html-syntax.js
node check-repo-structure.js
```

UI/storage browser tests (`python tests/browser-regressions.py` and `python tests/experience.py`) use Playwright 1.58.0 and Chromium with temporary contexts (`NUTRIFLOW_CHROMIUM`, `NUTRIFLOW_EVIDENCE` optional). The [Pages workflow](.github/workflows/pages.yml) validates and publishes `NutriFlow.html`; see [`AGENTS.md`](AGENTS.md).

</details>

## License & scope

No repository-wide open-source license has been declared. NutriFlow is a personal tracking tool, not a medical or nutritional recommendation service. Production HTML embeds all styles, illustrations, icons, and scripts with zero analytics beacons or external asset requests.
