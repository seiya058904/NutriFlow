"""Real same-origin Chromium pages; synthetic local data only, no production calls."""
from functools import partial
import os
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
server = ThreadingHTTPServer(('127.0.0.1', 0), partial(SimpleHTTPRequestHandler, directory=str(ROOT)))
Thread(target=server.serve_forever, daemon=True).start()
url = f'http://127.0.0.1:{server.server_port}'

# Delay delivery of storage notifications, not application reads/writes or lock semantics.
INIT = """() => {
 localStorage.setItem('dailyDietSeed20260212To20260508', 'done');
 const add = window.addEventListener.bind(window);
 window.delayedStorageEvents = [];
 window.addEventListener = (name, fn, options) => {
   if (name !== 'storage') return add(name, fn, options);
   return add(name, e => window.holdStorageEvents ? window.delayedStorageEvents.push(e) : fn(e), options);
 };
}"""

def dates(page):
    return page.evaluate("JSON.parse(localStorage.getItem('dailyDietRecordsV1')).map(r => r.date)")

def save(page, date):
    page.locator('#dateInput').fill(date)
    page.locator('#intakeInput').fill('100')
    page.locator('#recordForm button[type=submit]').click()
    page.wait_for_function('(date) => { try { return JSON.parse(localStorage.getItem("dailyDietRecordsV1")).some(r => r.date === date); } catch { return false; } }', arg=date)

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.getenv('NUTRIFLOW_CHROMIUM'))
    for entry in ['NutriFlow.html', 'index.html']:
        for width, height in [(1280, 900), (390, 844)]:
            context = browser.new_context(viewport={'width': width, 'height': height}, service_workers='block')
            context.add_init_script('('+INIT+')()')
            a, b = context.new_page(), context.new_page()
            errors = []
            for page in [a,b]:
                page.on('pageerror', lambda error: errors.append(str(error)))
                page.goto(f'{url}/{entry}')
            a.evaluate("localStorage.setItem('dailyDietRecordsV1', '[]')")
            a.reload(); b.reload()
            a.locator('details.data-panel > summary').click()
            b.evaluate("""() => { window.held = false; navigator.locks.request('nutriflow-data-v1-write', () => { window.held = true; return new Promise(resolve => window.releaseWrite = resolve); }); }""")
            b.wait_for_function('window.held')
            a.locator('#importText').fill('2026-09-01,100')
            a.locator('#importBtn').click()
            a.locator('#confirmImportBtn').click()
            a.locator('#importText').fill('2026-09-02,200')
            a.locator('#importBtn').click()
            assert a.locator('#confirmImportBtn').is_disabled()
            b.evaluate('window.releaseWrite()')
            a.wait_for_function('!document.querySelector("#confirmImportBtn").disabled')
            assert dates(a) == ['2026-09-01'], dates(a)
            assert '2026-09-02' in a.locator('#importPreview').inner_text()
            a.locator('#confirmImportBtn').click()
            a.wait_for_function('JSON.parse(localStorage.getItem("dailyDietRecordsV1")).length === 2')
            assert dates(a) == ['2026-09-01','2026-09-02']

            # Use the actual exported file, including its BOM and empty middle cells.
            expected = [
                {'date': '2026-09-10', 'intake': 1500.5, 'weight': '', 'protein': 60, 'water': 2000},
                {'date': '2026-09-11', 'intake': 1500, 'weight': 70, 'protein': '', 'water': 2000},
                {'date': '2026-09-12', 'intake': 0, 'weight': 0, 'protein': 0, 'water': ''},
                {'date': '2026-09-13', 'intake': 1500, 'weight': '', 'protein': '', 'water': ''}
            ]
            a.evaluate('(records) => localStorage.setItem("dailyDietRecordsV1", JSON.stringify(records))', expected)
            a.reload()
            a.locator('details.data-panel > summary').click()
            with a.expect_download() as pending:
                a.locator('#exportBtn').click()
            csv = Path(pending.value.path()).read_bytes()
            assert csv.startswith(b'\xef\xbb\xbf')
            a.evaluate('localStorage.setItem("dailyDietRecordsV1", "[]")')
            a.reload()
            a.locator('details.data-panel > summary').click()
            a.locator('#fileImportInput').set_input_files({'name': 'roundtrip.csv', 'mimeType': 'text/csv', 'buffer': csv})
            a.wait_for_function('(expected) => localStorage.getItem("dailyDietRecordsV1") === JSON.stringify(expected)', arg=expected)
            a.reload()
            assert a.evaluate('JSON.parse(localStorage.getItem("dailyDietRecordsV1"))') == expected
            tsv = '\ufeff日期\t摄入(kcal)\t体重(kg)\t蛋白质(g)\t饮水(ml)\r\n2026-09-14\t1500\t\t0\t2000\r\n'
            a.locator('details.data-panel > summary').click()
            a.locator('#fileImportInput').set_input_files({'name': 'optional.tsv', 'mimeType': 'text/tab-separated-values', 'buffer': tsv.encode('utf-8')})
            a.wait_for_function('JSON.parse(localStorage.getItem("dailyDietRecordsV1")).length === 5')
            a.reload()
            assert a.evaluate('JSON.parse(localStorage.getItem("dailyDietRecordsV1")).at(-1)') == {'date': '2026-09-14', 'intake': 1500, 'weight': '', 'protein': 0, 'water': 2000}

            # Free text is imported through the real preview/confirm UI. A rejected
            # expression must never change the persisted records.
            a.locator('details.data-panel > summary').click()
            for text in [
                '2026-10-03 1500kcal 70kg 60g 2000ml.',
                '2026-10-03 ate 2eggs 1500kcal 70kg 60g 2000ml',
                '2026-10-03 1500kcal ate 2eggs 70kg 60g 2000ml',
                '2026-10-03 2000ml 60g 1500kcal 70kg',
                '2026-10-03 12:30-13:00 1500kcal 70kg 60g 2000ml',
            ]:
                a.locator('#importText').fill(text)
                a.locator('#importBtn').click()
                assert not a.locator('#confirmImportBtn').is_disabled()
                a.locator('#confirmImportBtn').click()
                a.wait_for_function('JSON.parse(localStorage.getItem("dailyDietRecordsV1")).some(r => r.date === "2026-10-03")')
                assert a.evaluate('JSON.parse(localStorage.getItem("dailyDietRecordsV1")).find(r => r.date === "2026-10-03")') == {'date': '2026-10-03', 'intake': 1500, 'weight': 70, 'protein': 60, 'water': 2000}
                a.wait_for_function('!document.querySelector("#confirmImportBtn").disabled')
            a.reload()
            assert a.evaluate('JSON.parse(localStorage.getItem("dailyDietRecordsV1")).find(r => r.date === "2026-10-03")') == {'date': '2026-10-03', 'intake': 1500, 'weight': 70, 'protein': 60, 'water': 2000}
            a.locator('details.data-panel > summary').click()
            before = a.evaluate('localStorage.getItem("dailyDietRecordsV1")')
            for text in [
                '2026-10-04 12:30-13:00+500 1500 70 60 2000',
                '2026-10-04 12:30+500 1500 70 60 2000',
                '2026-10-04 1500kcal 70kg 71kg 60g 2000ml',
                '2026-10-04 1500kcal ate 2 eggs 60g 2000ml',
            ]:
                a.locator('#importText').fill(text)
                a.locator('#importBtn').click()
                assert 'confirm-ready' not in (a.locator('#confirmImportBtn').get_attribute('class') or '')
                a.locator('#confirmImportBtn').click()
                assert a.evaluate('localStorage.getItem("dailyDietRecordsV1")') == before
            for text in ['1e3', '2÷500', '2/500', '1.2.3', '1500.', '−+1500']:
                a.locator('#importText').fill(f'2026-10-04 {text}kcal 70kg 60g 2000ml')
                a.locator('#importBtn').click()
                assert 'confirm-ready' not in (a.locator('#confirmImportBtn').get_attribute('class') or '')
                a.locator('#confirmImportBtn').click()
                assert a.evaluate('localStorage.getItem("dailyDietRecordsV1")') == before

            # Both pages load damaged data. B repairs; A consumes that real event.
            a.evaluate("localStorage.setItem('dailyDietRecordsV1', 'broken json')")
            a.reload(); b.reload()
            save(b, '2026-09-01')
            a.wait_for_function("recordsByDate.has('2026-09-01')")
            a.evaluate('window.holdStorageEvents = true')
            save(b, '2026-09-02')
            a.wait_for_function('window.delayedStorageEvents.length > 0')
            save(a, '2026-09-03')
            assert dates(a) == ['2026-09-01','2026-09-02','2026-09-03'], dates(a)
            assert a.evaluate("localStorage.getItem('dailyDietRecordsV1CorruptBackupV1')") == 'broken json'
            assert a.title() and a.locator('#recordForm').is_visible()
            assert not errors, errors
            evidence = Path(os.getenv('NUTRIFLOW_EVIDENCE', '/tmp/nutriflow-browser'))
            evidence.mkdir(parents=True, exist_ok=True)
            a.screenshot(path=str(evidence / f'{entry}-{width}.png'), full_page=True)
            print(f'PASS {entry} {width}x{height}: exported CSV/file import/reload + TSV empty columns + two-page canonical recovery; no page errors', flush=True)
            context.close()
    browser.close()
server.shutdown()
