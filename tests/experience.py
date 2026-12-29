"""Exercise the real editor, charts, backup and offline entries with synthetic data."""
import json
import os
from datetime import datetime, timezone
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
TODAY = '2027-01-01'
YESTERDAY = '2026-12-31'
SUBMIT = '#recordForm button[type=submit]'


def records(page):
    return page.evaluate("JSON.parse(localStorage.getItem('dailyDietRecordsV1') || '[]')")


def decide(page, accept):
    dialog = page.locator('#decisionDialog')
    expect(dialog).to_be_visible()
    dialog.locator('#decisionAccept' if accept else '#decisionCancel').click()
    expect(dialog).to_be_hidden()


def set_goal(page, value):
    page.locator('#goalsBtn').click()
    expect(page.locator('#goalDialog')).to_be_visible()
    page.locator('#targetIntakeInput').fill(str(value))
    page.locator('#saveTargetsBtn').click()
    expect(page.locator('#goalDialog')).to_be_hidden()


def charts(page):
    q = page.locator
    plot = q('#charts .plot[role=slider]')
    for metric in ('water', 'protein', 'weight', 'intake'):
        button = q(f'#charts [data-metric="{metric}"]')
        button.click()
        expect(button).to_have_attribute('aria-pressed', 'true')
        expect(plot).to_be_visible()
    for period in (7, 0, 30):
        q(f'#charts [data-range="{period}"]').click()
        expect(plot).to_be_visible()
    q('#charts [data-view=bar]').click()
    expect(q('#charts [data-view=bar]')).to_have_attribute('aria-pressed', 'true')
    q('#charts [data-view=line]').click()
    for width in (620, 621, 1366, 390):
        page.set_viewport_size({'width': width, 'height': 844})
        q('#calendarSection').scroll_into_view_if_needed()
        for bar in ('#tabBar', '#compactBar'):
            expect(q(bar)).to_be_visible(visible=width <= 620)
        if width in (1366, 390):
            page.wait_for_function("""width =>
                document.querySelector('#charts .plot svg')?.viewBox.baseVal.width === width""",
                arg=760 if width == 1366 else 380)
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), width
    box = plot.bounding_box()
    plot.tap(position={'x': box['width'] * 0.20, 'y': box['height'] / 2})
    first = plot.get_attribute('aria-valuetext')
    assert first
    plot.press('ArrowRight')
    expect(plot).not_to_have_attribute('aria-valuetext', first)
    plot.press('ArrowLeft')
    expect(plot).to_have_attribute('aria-valuetext', first)


def exercise(page):
    q = page.locator
    expect(q('#dateInput')).to_have_value(TODAY)
    assert not records(page)
    classic, forest = q('[data-style=classic]'), q('[data-style=forest]')
    expect(classic).to_have_attribute('aria-pressed', 'true')
    expect(q('.garden')).to_be_hidden()
    page.evaluate('''() => {
        const write = Storage.prototype.setItem
        Storage.prototype.setItem = function (key, value) {
            if (key === "dailyDietStyleV1") throw new DOMException("blocked", "SecurityError")
            return write.call(this, key, value)
        }
    }''')
    forest.click()
    expect(q('#toastContainer')).to_contain_text('无法保存偏好')
    page.reload()
    expect(classic).to_have_attribute('aria-pressed', 'true')
    q('#intakeInput').fill('123')
    forest.click()
    expect(q('.garden')).to_be_visible()
    expect(q('#intakeInput')).to_have_value('123')
    page.reload()
    expect(forest).to_have_attribute('aria-pressed', 'true')
    classic.click()
    expect(classic).to_have_attribute('aria-pressed', 'true')
    expect(q('#records [data-edit]')).to_have_count(0)
    q('#themeToggle').click()
    expect(q('html')).to_have_attribute('data-theme', 'dark')
    set_goal(page, 1950)

    for key, value in [('intake', '0'), ('weight', '62.15'), ('protein', '43.25'), ('water', '255')]:
        q(f'#{key}Input').fill(value)
    q(SUBMIT).click()
    expect(q('#records [data-edit]')).to_have_count(1)
    expect(q('#todaySummary [data-field=intake] b')).to_have_text('0')
    q('#calendar .day.today').click()
    for key, month in [('ArrowLeft', '2026-12'), ('ArrowLeft', '2026-11'), ('ArrowRight', '2026-12')]:
        page.keyboard.press(key)
        expect(q('#monthPicker')).to_have_value(month)
    q('#todayBtn').click()
    q('#prevMonthBtn').click()
    q(f'#calendar .day[data-date="{YESTERDAY}"]').click()
    expect(q('#intakeInput')).not_to_be_focused()
    expect(q('#dateInput')).to_have_value(TODAY)
    q('#reviewBox button').click()
    expect(q('#dateInput')).to_have_value(YESTERDAY)
    q('#intakeInput').fill('1500.5')
    q('#waterInput').fill('0')
    q(SUBMIT).click()
    expect(q('#records [data-edit]')).to_have_count(2)
    original = [
        dict(date=YESTERDAY, intake=1500.5, weight='', protein='', water=0),
        dict(date=TODAY, intake=0, weight=62.15, protein=43.25, water=255),
    ]
    assert records(page) == original
    q('#todayBtn').click()
    expect(q(f'#calendar .day.today[data-date="{TODAY}"]')).to_be_visible()
    charts(page)

    q('details.data-panel > summary').click()
    with page.expect_download() as download:
        q('#exportFullJsonBtn').click()
    data = Path(download.value.path()).read_bytes()
    backup = json.loads(data)
    assert backup['schemaVersion'] == 1 and backup['records'] == original
    assert backup['targets']['intake'] == 1950 and backup['preferences']['theme'] == 'dark'
    q(f'#records [data-edit="{YESTERDAY}"]').click()
    expect(q('#intakeInput')).to_have_value('1500.5')
    q('#intakeInput').fill('1450')
    q(SUBMIT).click()
    page.wait_for_function("JSON.parse(localStorage.dailyDietRecordsV1)[0].intake === 1450")
    delete = q(f'#records [data-delete="{YESTERDAY}"]')
    delete.click()
    decide(page, False)
    assert records(page)[0]['intake'] == 1450
    delete.click()
    decide(page, True)
    expect(delete).to_have_count(0)
    q('#themeToggle').click()
    expect(q('html')).not_to_have_attribute('data-theme', 'dark')
    set_goal(page, 2100)
    for accept in (False, True):
        q('#fileImportInput').set_input_files(dict(name='backup.json', mimeType='application/json', buffer=data))
        decide(page, accept)
        expect(q('#records [data-edit]')).to_have_count(2 if accept else 1)
        assert records(page) == (original if accept else original[1:])
        assert page.evaluate('JSON.parse(localStorage.dailyDietTargetsV1).intake') == (1950 if accept else 2100)
        assert page.evaluate('localStorage.dailyDietThemeV1') == ('dark' if accept else 'light')
    expect(q('html')).to_have_attribute('data-theme', 'dark')
    assert page.evaluate("localStorage.getItem('dailyDietRestoreJournalV1')") is None

    # A browser refusing the write must leave the saved view and previous values intact.
    q(f'#records [data-edit="{TODAY}"]').click()
    q('#intakeInput').fill('9876')
    page.evaluate("""() => {
        const write = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
            if (key === 'dailyDietRecordsV1') throw new DOMException('full', 'QuotaExceededError');
            return write.call(this, key, value);
        };
    }""")
    q(SUBMIT).click()
    expect(q('#formMessage.error')).to_be_visible()
    expect(q('#records')).not_to_contain_text('9876')
    assert records(page) == original
    return original


def check_rollover(page):
    q = page.locator
    page.clock.set_fixed_time(datetime(2027, 1, 2, 12, tzinfo=timezone.utc))
    page.evaluate("window.dispatchEvent(new Event('pageshow'))")
    expect(q('#dateInput')).to_have_value('2027-01-02')
    q('#copyLatestBtn').click()
    expect(q('#intakeInput')).to_have_value('0')
    q('#intakeInput').fill('230.5')
    q('[data-water-step="250"]').click()
    q('#prevWeek').click()
    expect(q('#dateInput')).to_have_value('2026-12-26')
    expect(q('#intakeInput')).to_have_value('')
    q('#nextWeek').click()
    page.clock.set_fixed_time(datetime(2027, 1, 3, 12, tzinfo=timezone.utc))
    page.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
    expect(q('#calendar .day.today')).to_have_attribute('data-date', '2027-01-03')
    expect(q('#dateInput')).to_have_value('2027-01-02')
    expect(q('#intakeInput')).to_have_value('230.5')
    expect(q('#waterInput')).to_have_value('505')


def main():
    handler = partial(SimpleHTTPRequestHandler, directory=str(ROOT))
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as p:
        Thread(target=server.serve_forever, daemon=True).start()
        url = f'http://127.0.0.1:{server.server_port}'
        browser = p.chromium.launch(executable_path=os.getenv('NUTRIFLOW_CHROMIUM'))
        for entry in [(ROOT / 'NutriFlow.html').as_uri(), f'{url}/NutriFlow.html', f'{url}/index.html']:
            pwa = entry.endswith('/index.html')
            context = browser.new_context(viewport={'width': 390, 'height': 844}, has_touch=True,
                                          is_mobile=True, reduced_motion='reduce', color_scheme='light',
                                          timezone_id='UTC', service_workers='allow' if pwa else 'block')
            if pwa:
                context.add_init_script("localStorage.setItem('dailyDietSeed20260212To20260508', 'done')")
            if entry.startswith('file:'):
                context.set_offline(True)
            page = context.new_page()
            errors = []
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.clock.set_fixed_time(datetime(2027, 1, 1, 12, tzinfo=timezone.utc))
            page.goto(entry)
            original = exercise(page)
            if pwa:
                page.wait_for_function('navigator.serviceWorker.controller !== null')
                server.shutdown()  # Also cut network access from the worker itself.
                server.server_close()
                context.set_offline(True)
            response = page.reload()
            if pwa:
                assert response.ok and response.from_service_worker
            expect(page.locator('#records [data-edit]')).to_have_count(2)
            expect(page.locator('#intakeInput')).to_have_value('0')
            expect(page.locator('html')).to_have_attribute('data-theme', 'dark')
            check_rollover(page)
            assert records(page) == original and not errors, errors
            print('PASS', entry, 'offline worker reload' if pwa else 'reload', flush=True)
            context.close()
        browser.close()


if __name__ == '__main__':
    main()
