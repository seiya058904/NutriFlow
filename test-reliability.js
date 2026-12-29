const assert = require("assert");
const fs = require("fs");
const vm = require("vm");

function app(file, clock, storage = {}, contextExtras = {}) {
  const html = fs.readFileSync(file, "utf8");
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const cut = script.indexOf('document.querySelector("#recordForm")');
  const values = new Map();
  const windowEvents = {};
  const element = () => ({ listeners: {}, value: "", textContent: "", className: "", innerHTML: "", hidden: false, classList: { add() {}, remove() {} }, addEventListener(name, fn) { this.listeners[name] = fn; }, setAttribute() {}, appendChild() {} });
  const documentElement = {
    attribute: "light",
    getAttribute(name) { return name === "data-theme" ? this.attribute : null; },
    setAttribute(name, value) { if (name === "data-theme") this.attribute = value; },
    removeAttribute(name) { if (name === "data-theme") this.attribute = "light"; }
  };
  function storageError(key) {
    if (storage.__throwOn === key) return true;
    if (Array.isArray(storage.__throwOn) && storage.__throwOn.includes(key)) return true;
    if (storage.__throwSet === key) return true;
    if (Array.isArray(storage.__throwSet) && storage.__throwSet.includes(key)) return true;
    return false;
  }
  function storageRemoveError(key) {
    if (storage.__throwRemove === key) return true;
    if (Array.isArray(storage.__throwRemove) && storage.__throwRemove.includes(key)) return true;
    return storageError(key);
  }
  function makeStorageError() {
    const error = new Error(storage.__throwMessage || "storage failure");
    if (storage.__throwName) error.name = storage.__throwName;
    return error;
  }
  const setCounts = new Map();
  class TestDate extends Date { constructor(...args) { super(...(args.length ? args : [clock.value])); } static now() { return new Date(clock.value).getTime(); } }
  const context = {
    Date: TestDate,
    Map,
    Math,
    Number,
    String,
    Array,
    JSON,
    RegExp,
    setTimeout() {},
    clearTimeout() {},
    window: { setTimeout() {}, clearTimeout() {}, requestAnimationFrame(fn) { fn(); }, addEventListener(name, fn) { windowEvents[name] = fn; } },
    document: {
      documentElement,
      addEventListener() {},
      querySelector(selector) { if (!values.has(selector)) values.set(selector, element()); return values.get(selector); },
      createElement() { return element(); }
    },
    localStorage: {
      getItem(key) { return storage[key] ?? null; },
      setItem(key, value) {
        if (storageError(key)) throw makeStorageError();
        const count = (setCounts.get(key) || 0) + 1;
        const limit = storage.__failAfterSet && storage.__failAfterSet[key];
        if (limit !== undefined && count > limit) throw makeStorageError();
        setCounts.set(key, count);
        storage[key] = value;
      },
      removeItem(key) { if (storageRemoveError(key)) throw makeStorageError(); delete storage[key]; }
    },
    confirm() { return true; },
    location: { protocol: "http:" },
    applyTheme(theme) { documentElement.setAttribute("data-theme", theme); },
    THEME_KEY: "dailyDietThemeV1"
  };
  Object.assign(context, contextExtras);
  vm.createContext(context);
  vm.runInContext(`${script.slice(0, cut)}; globalThis.test = { loadRecords, loadTargets, saveRecords, getSortedRecords, consecutiveRecordDays, refreshToday, makeIntakeOverview, movingAverage, groupRecordsByCalendarWeek, parseImportRows, findDuplicateDates, applyRecordMutationAndSave, recordsByDate, renderTargetProgress, metricTargetStatus, restoreFullBackup, normalizeTargetsObject, writeStorageDirect, makeCompactChart, setDailyTargets: (targets) => { dailyTargets = targets; }, getDailyTargets: () => ({ ...dailyTargets }), renderStorageStatus, getStorageUnavailable: () => storageUnavailable, writeTargets, saveTargets, storageSet, recoverRestoreJournal, ensureRestoreRecovery, importInitialRecords: typeof importInitialRecords === "function" ? importInitialRecords : undefined, persistThemeToggle, isValidRestoreJournal, getRestoreRecoveryPending: () => restoreRecoveryPending, getState: () => ({ today, selectedDate, calendarYear, calendarMonth }) };`, context);
  const importStart = script.indexOf('confirmImportBtn.addEventListener("click"');
  const importEnd = script.indexOf('document.querySelector("#exportBtn")', importStart);
  vm.runInContext(script.slice(importStart, importEnd), context);
  vm.runInContext('render = () => {}; globalThis.test.renderImportPreview = renderImportPreview; globalThis.test.clearImportPreview = clearImportPreview;', context);
  // Exercise the actual file handler. Only the file bytes and the user's
  // response to the confirmation dialog are supplied by this harness.
  function importJson(data, approve = () => true) {
    const start = script.indexOf('document.querySelector("#fileImportInput").addEventListener("change"');
    const end = script.indexOf('const goalDialog =', start);
    assert.ok(start >= 0 && end > start, "expected the file import handler");
    let completion;
    context.ask = approve;
    context.FileReader = class {
      readAsText(file) { completion = this.onload({ target: { result: file.text } }); }
    };
    vm.runInContext(script.slice(start, end), context);
    const input = values.get("#fileImportInput");
    input.files = [{ name: "example.json", text: JSON.stringify(data) }];
    input.listeners.change({ target: input });
    assert.ok(completion, "file reader did not dispatch the import");
    return completion;
  }
  return { api: context.test, storage, context, values, windowEvents, importJson, setCounts };
}

(async () => {
for (const file of ["NutriFlow.html", "index.html"]) {
  const raw = '[{"date":"2026-07-20","intake":1500},{"date":"bad","intake":-1}]';
  const clock = { value: "2026-07-27T12:00:00" };

  const row = (date, intake = 100) => ({ date, intake, weight: "", protein: "", water: "" });
  for (const action of ["clear", "edit", "replace", "duplicate"]) {
    let release;
    let lockCalls = 0;
    const pending = app(file, clock, {}, { navigator: { locks: { request(name, fn) {
      lockCalls++;
      return new Promise((resolve, reject) => { release = () => { try { resolve(fn()); } catch (error) { reject(error); } }; });
    } } } });
    pending.api.renderImportPreview([row("2026-09-01")]);
    const click = pending.values.get("#confirmImportBtn").listeners.click;
    const completion = click();
    if (action === "clear") pending.values.get("#clearImportBtn").listeners.click();
    if (action === "edit") pending.values.get("#importText").listeners.input();
    if (action === "replace") pending.api.renderImportPreview([row("2026-09-02", 200)]);
    if (action === "duplicate") await click();
    release();
    await completion;
    assert.deepEqual(JSON.parse(pending.storage.dailyDietRecordsV1).map(r => r.date), ["2026-09-01"], `${file}: ${action} preserves confirmed batch`);
    assert.equal(lockCalls, 1, `${file}: one import commit`);
    assert.equal(pending.values.get("#confirmImportBtn").disabled, false, `${file}: import unlocks`);
    if (action === "replace") {
      const next = click(); release(); await next;
      assert.equal(JSON.parse(pending.storage.dailyDietRecordsV1).length, 2, `${file}: later preview survives old completion`);
    }
  }
  for (const failure of ["lock", "write"]) {
    let rejectLock = failure === "lock";
    const pending = app(file, clock, failure === "write" ? { __throwSet: "dailyDietRecordsV1" } : {}, {
      navigator: { locks: { request(name, fn) { return rejectLock ? Promise.reject(new Error("lock failed")) : Promise.resolve().then(fn); } } }
    });
    pending.api.renderImportPreview([row("2026-09-01")]);
    const click = pending.values.get("#confirmImportBtn").listeners.click;
    await click();
    assert.equal(pending.storage.dailyDietRecordsV1, undefined, `${file}: ${failure} does not claim saved`);
    assert.equal(pending.values.get("#confirmImportBtn").disabled, false);
    assert.ok(pending.values.get("#importMessage").className.includes("error"));
    rejectLock = false; delete pending.storage.__throwSet;
    await click();
    assert.equal(JSON.parse(pending.storage.dailyDietRecordsV1).length, 1, `${file}: ${failure} retry keeps preview`);
  }
  // A pending original backup must survive a valid replacement; failed backup prevents overwriting it.
  const recovered = app(file, clock, { dailyDietRecordsV1: "old broken raw" });
  recovered.api.loadRecords();
  recovered.storage.dailyDietRecordsV1 = "[]";
  recovered.api.loadRecords();
  recovered.storage.__throwSet = "dailyDietRecordsV1CorruptBackupV1";
  assert.equal(await recovered.api.applyRecordMutationAndSave(() => recovered.api.recordsByDate.set("2026-09-01", row("2026-09-01"))), false);
  assert.equal(recovered.storage.dailyDietRecordsV1, "[]");
  delete recovered.storage.__throwSet;
  assert.equal(await recovered.api.applyRecordMutationAndSave(() => recovered.api.recordsByDate.set("2026-09-01", row("2026-09-01"))), true);
  assert.equal(recovered.storage.dailyDietRecordsV1CorruptBackupV1, "old broken raw");
  for (const initial of ["broken json", "[]"]) {
    const shared = { dailyDietRecordsV1: initial };
    const a = app(file, clock, shared), b = app(file, clock, shared);
    a.api.loadRecords(); b.api.loadRecords();
    const save = (page, date) => page.api.applyRecordMutationAndSave(() => page.api.recordsByDate.set(date, row(date)));
    assert.equal(await save(b, "2026-09-01"), true);
    a.windowEvents.storage({ key: "dailyDietRecordsV1" });
    assert.equal(await save(b, "2026-09-02"), true);
    assert.equal(await save(a, "2026-09-03"), true);
    assert.deepEqual(JSON.parse(shared.dailyDietRecordsV1).map(r => r.date), ["2026-09-01", "2026-09-02", "2026-09-03"], `${file}: repaired storage merges latest canonical records`);
    if (initial !== "[]") assert.equal(shared.dailyDietRecordsV1CorruptBackupV1, initial);
  }

  let instance = app(file, clock, { dailyDietRecordsV1: raw });
  instance.api.loadRecords();
  assert.equal(instance.api.getSortedRecords().length, 1, `${file}: keeps valid partial record`);
  assert.equal(instance.api.saveRecords(), true, `${file}: saves after backup`);
  assert.equal(instance.storage.dailyDietRecordsV1CorruptBackupV1, raw, `${file}: preserves exact partial raw value`);

  const nonArray = "{}";
  instance = app(file, clock, { dailyDietRecordsV1: nonArray });
  instance.api.loadRecords();
  assert.equal(instance.api.saveRecords(), true, `${file}: backs up non-array`);
  assert.equal(instance.storage.dailyDietRecordsV1CorruptBackupV1, nonArray, `${file}: preserves exact non-array raw value`);

  const malformed = "[{";
  instance = app(file, clock, { dailyDietRecordsV1: malformed });
  instance.api.loadRecords();
  assert.equal(instance.api.saveRecords(), true, `${file}: backs up malformed JSON`);
  assert.equal(instance.storage.dailyDietRecordsV1CorruptBackupV1, malformed, `${file}: preserves exact malformed raw value`);

  instance = app(file, clock, { dailyDietRecordsV1: '[{"date":"2026-07-20","intake":1500}]' });
  instance.api.loadRecords();
  assert.equal(instance.api.saveRecords(), true, `${file}: saves valid data`);
  assert.equal(instance.storage.dailyDietRecordsV1CorruptBackupV1, undefined, `${file}: valid data has no backup`);
  instance = app(file, clock, { dailyDietRecordsV1: '[{"date":"2026-07-20","intake":1500}]', __throwOn: "dailyDietRecordsV1" });
  instance.api.loadRecords();
  assert.equal(instance.api.saveRecords(), false, `${file}: reports storage write failure`);

  const before = JSON.stringify(instance.api.getSortedRecords());
  const beforeState = JSON.stringify(instance.api.getState());
  assert.equal(instance.api.applyRecordMutationAndSave(() => instance.api.recordsByDate.set("2026-07-27", { date: "2026-07-27", intake: 900 })), false, `${file}: transaction reports failed write`);
  assert.equal(JSON.stringify(instance.api.getSortedRecords()), before, `${file}: failed transaction rolls records back`);
  assert.equal(JSON.stringify(instance.api.getState()), beforeState, `${file}: failed transaction restores selection`);
  assert.match(instance.api.parseImportRows("2026-07-20,100\n2026-07-20,200").errors.join(" "), /日期重复/, `${file}: text duplicate rejected`);
  assert.deepEqual(JSON.parse(JSON.stringify(instance.api.findDuplicateDates([{ date: "2026-07-20" }, { date: "2026-07-20" }, { date: "2026-07-21" }, { date: "2026-07-21" }]))), ["2026-07-20", "2026-07-21"], `${file}: shared duplicate helper`);

  // 跨窗口同步：另一标签页的写入不得被本标签页的陈旧快照覆盖，删除不得被复活
  const sharedStorage = {};
  const windowA = app(file, clock, sharedStorage);
  const windowB = app(file, clock, sharedStorage);
  windowA.api.loadRecords();
  windowB.api.loadRecords();
  windowB.api.applyRecordMutationAndSave(() => windowB.api.recordsByDate.set("2026-07-20", { date: "2026-07-20", intake: 900, weight: "", protein: "", water: "" }));
  windowA.api.applyRecordMutationAndSave(() => windowA.api.recordsByDate.set("2026-07-21", { date: "2026-07-21", intake: 800, weight: "", protein: "", water: "" }));
  const sharedFinal = JSON.parse(sharedStorage.dailyDietRecordsV1);
  assert.ok(sharedFinal.some((r) => r.date === "2026-07-20" && r.intake === 900), `${file}: cross-tab added record survives other window's save`);
  assert.ok(sharedFinal.some((r) => r.date === "2026-07-21" && r.intake === 800), `${file}: local mutation still applies after external write`);
  windowB.api.applyRecordMutationAndSave(() => windowB.api.recordsByDate.delete("2026-07-21"));
  windowA.api.applyRecordMutationAndSave(() => windowA.api.recordsByDate.set("2026-07-22", { date: "2026-07-22", intake: 700, weight: "", protein: "", water: "" }));
  const sharedAfterDelete = JSON.parse(sharedStorage.dailyDietRecordsV1);
  assert.ok(!sharedAfterDelete.some((r) => r.date === "2026-07-21"), `${file}: cross-tab deletion is not resurrected by stale snapshot`);
  assert.ok(sharedAfterDelete.some((r) => r.date === "2026-07-22"), `${file}: addition after external delete still lands`);

  // Web Locks 互斥路径：两个窗口从同一基线“同时”发起保存（两次调用都不等待），
  // 锁把两次 read-modify-write 串行化，最终两条记录都必须存在
  const lockChains = {};
  const makeLockContext = () => ({
    navigator: {
      locks: {
        request(name, callback) {
          lockChains[name] = (lockChains[name] || Promise.resolve()).then(() => Promise.resolve().then(callback));
          return lockChains[name];
        }
      }
    }
  });
  // A preview is bound to the days it showed, even if another page changes
  // a day before confirmation or while the write is queued behind a lock.
  for (const notify of [true, false]) {
    const batch = [row("2026-09-01"), row("2026-09-02")];
    const shared = { dailyDietRecordsV1: JSON.stringify(notify ? [] : [row("2026-09-02", 500)]) };
    const pending = app(file, clock, shared, makeLockContext());
    pending.api.loadRecords();
    pending.api.renderImportPreview(batch);
    const click = pending.values.get("#confirmImportBtn").listeners.click;
    const queued = notify ? null : click();
    const changed = JSON.stringify([{ ...row("2026-09-02", 900), water: 1500 }]);
    shared.dailyDietRecordsV1 = changed;
    if (notify) pending.windowEvents.storage({ key: "dailyDietRecordsV1" });
    await (queued || click());
    assert.equal(shared.dailyDietRecordsV1, changed, `${file}: stale preview rejects the whole batch`);
    assert.equal(pending.values.get("#importPreview").innerHTML, "");
    assert.ok(pending.values.get("#importMessage").className.includes("error"));
    pending.api.renderImportPreview(batch);
    await click();
    assert.deepEqual(JSON.parse(shared.dailyDietRecordsV1), batch, `${file}: fresh preview permits intentional replacement`);
  }

  const lockStorage = {};
  const lockedA = app(file, clock, lockStorage, makeLockContext());
  const lockedB = app(file, clock, lockStorage, makeLockContext());
  lockedA.api.loadRecords();
  lockedB.api.loadRecords();
  const pendingA = lockedA.api.applyRecordMutationAndSave(() => lockedA.api.recordsByDate.set("2026-07-20", { date: "2026-07-20", intake: 900, weight: "", protein: "", water: "" }));
  const pendingB = lockedB.api.applyRecordMutationAndSave(() => lockedB.api.recordsByDate.set("2026-07-21", { date: "2026-07-21", intake: 800, weight: "", protein: "", water: "" }));
  assert.equal(typeof pendingA.then, "function", `${file}: locked path returns a promise`);
  await Promise.all([pendingA, pendingB]);
  const lockedFinal = JSON.parse(lockStorage.dailyDietRecordsV1);
  assert.ok(lockedFinal.some((r) => r.date === "2026-07-20" && r.intake === 900), `${file}: simultaneous save keeps A's record`);
  assert.ok(lockedFinal.some((r) => r.date === "2026-07-21" && r.intake === 800), `${file}: simultaneous save keeps B's record`);

  // targets 锁：并发保存时后写入者发现基线变化被阻止并得到解释
  const targetsLockStorage = {};
  const targetsLockChains = {};
  const makeTargetsLockContext = () => ({
    navigator: {
      locks: {
        request(name, callback) {
          targetsLockChains[name] = (targetsLockChains[name] || Promise.resolve()).then(() => Promise.resolve().then(callback));
          return targetsLockChains[name];
        }
      }
    }
  });
  const targetsOwnerA = app(file, clock, targetsLockStorage, makeTargetsLockContext());
  const targetsOwnerB = app(file, clock, targetsLockStorage, makeTargetsLockContext());
  targetsOwnerA.api.loadTargets();
  targetsOwnerB.api.loadTargets();
  targetsOwnerA.context.document.querySelector("#targetIntakeInput").value = "2100";
  targetsOwnerB.context.document.querySelector("#targetIntakeInput").value = "2200";
  await Promise.all([
    targetsOwnerA.api.saveTargets(),
    targetsOwnerB.api.saveTargets()
  ]);
  const storedTargetsIntake = JSON.parse(targetsLockStorage.dailyDietTargetsV1).intake;
  assert.ok(storedTargetsIntake === 2100 || storedTargetsIntake === 2200, `${file}: simultaneous target saves keep one coherent value`);
  const targetsMsgA = targetsOwnerA.context.document.querySelector("#targetMessage").textContent;
  const targetsMsgB = targetsOwnerB.context.document.querySelector("#targetMessage").textContent;
  assert.ok(
    (storedTargetsIntake === 2100 && /另一个窗口/.test(targetsMsgB)) || (storedTargetsIntake === 2200 && /另一个窗口/.test(targetsMsgA)),
    `${file}: loser of simultaneous target save gets conflict notice`
  );

  // 目标跨窗口覆盖防护：表单种子之后持久化值被外部改写时，保存被阻止并刷新
  const targetsStorage = {};
  const targetsOwner = app(file, clock, targetsStorage);
  targetsOwner.api.loadTargets();
  targetsOwner.context.document.querySelector("#targetIntakeInput").value = "2000";
  targetsOwner.api.saveTargets();
  assert.deepEqual(JSON.parse(targetsStorage.dailyDietTargetsV1), { intake: 2000, protein: "", height: "", water: "" }, `${file}: targets save writes form values`);
  const otherWindow = app(file, clock, targetsStorage);
  otherWindow.api.loadTargets();
  assert.equal(otherWindow.api.writeTargets({ intake: 2500, protein: "", height: "", water: "" }), true, `${file}: other window writes targets`);
  targetsOwner.context.document.querySelector("#targetIntakeInput").value = "2100";
  targetsOwner.api.saveTargets();
  assert.deepEqual(JSON.parse(targetsStorage.dailyDietTargetsV1), { intake: 2500, protein: "", height: "", water: "" }, `${file}: stale target save is blocked by cross-window guard`);
  assert.match(targetsOwner.context.document.querySelector("#targetMessage").textContent, /另一个窗口/, `${file}: cross-window target conflict explains itself`);
  targetsOwner.api.loadTargets();
  targetsOwner.api.saveTargets();
  assert.deepEqual(JSON.parse(targetsStorage.dailyDietTargetsV1), { intake: 2500, protein: "", height: "", water: "" }, `${file}: refreshed form re-saves latest values`);

  const waterSamples = [
    { name: "LF with header", text: "日期,摄入(kcal),体重(kg),蛋白质(g),饮水(ml)\n2026-07-20,1500,70,60,2000", date: "2026-07-20", water: 2000 },
    { name: "CRLF with header and zero water", text: "日期,摄入(kcal),体重(kg),蛋白质(g),饮水(ml)\r\n2026-07-20,1500,70,60,2000\r\n2026-07-21,1600,71,65,0", date: "2026-07-21", water: 0 },
    { name: "no header empty water", text: "2026-07-20,1500,70,60,", date: "2026-07-20", water: "" },
    { name: "no header missing water", text: "2026-07-20,1500,70,60", date: "2026-07-20", water: "" },
    { name: "Chinese units", text: "2026年7月20日 1500大卡 体重70kg 蛋白质60g 饮水2000ml", date: "2026-07-20", water: 2000 }
  ];
  for (const sample of waterSamples) {
    const parsed = instance.api.parseImportRows(sample.text);
    assert.equal(parsed.errors.length, 0, `${file}: ${sample.name} has no errors`);
    const record = parsed.records.find((item) => item.date === sample.date);
    assert.ok(record, `${file}: ${sample.name} contains expected date`);
    assert.equal(record.water, sample.water, `${file}: ${sample.name} preserves water`);
  }
  assert.equal(instance.api.parseImportRows("日期,摄入(kcal),体重(kg),蛋白质(g),饮水(ml)\r\n2026-07-20,1500,70,60,2000\r\n2026-07-21,1600,71,65,2000").records.length, 2, `${file}: CRLF import reads all rows`);

  const csvRoundTrips = [
    { name: "LF header full", text: "日期,摄入(kcal),体重(kg),蛋白质(g),饮水(ml)\n2026-07-20,1500,70,60,2000", expected: { date: "2026-07-20", intake: 1500, weight: 70, protein: 60, water: 2000 } },
    { name: "CRLF header decimals", text: "日期,摄入(kcal),体重(kg),蛋白质(g),饮水(ml)\r\n2026-07-20,1500.5,70.2,60.3,2000.75", expected: { date: "2026-07-20", intake: 1500.5, weight: 70.2, protein: 60.3, water: 2000.75 } },
    { name: "BOM header", text: "\ufeff日期,摄入(kcal),体重(kg),蛋白质(g),饮水(ml)\n2026-07-20,1500,70,60,2000", expected: { date: "2026-07-20", intake: 1500, weight: 70, protein: 60, water: 2000 } },
    { name: "no header empty optionals", text: "2026-07-20,1500,,,", expected: { date: "2026-07-20", intake: 1500, weight: "", protein: "", water: "" } },
    { name: "no header explicit zero", text: "2026-07-20,1500,0,0,0", expected: { date: "2026-07-20", intake: 1500, weight: 0, protein: 0, water: 0 } }
  ];
  for (const sample of csvRoundTrips) {
    const parsed = instance.api.parseImportRows(sample.text);
    assert.equal(parsed.errors.length, 0, `${file}: ${sample.name} has no errors`);
    const rec = parsed.records[0];
    assert.deepEqual({ date: rec.date, intake: rec.intake, weight: rec.weight, protein: rec.protein, water: rec.water }, sample.expected, `${file}: ${sample.name} round-trips exactly`);
  }

  for (const delimiter of [",", "\t"]) {
    for (const newline of ["\n", "\r\n"]) {
      for (const optionals of [["", "60", "2000"], ["70", "", "2000"], ["70", "60", ""], ["", "", ""], ["0", "0", "0"], ["70.2", "60.3", "2000.75"]]) {
        const cells = ["2026-09-10", "1500.5", ...optionals];
        const parsed = instance.api.parseImportRows("\ufeff" + ["日期", "摄入(kcal)", "体重(kg)", "蛋白质(g)", "饮水(ml)"].join(delimiter) + newline + cells.join(delimiter), true);
        assert.equal(parsed.errors.length, 0, `${file}: structured columns parse`);
        const expected = { date: cells[0], intake: 1500.5, weight: optionals[0] === "" ? "" : Number(optionals[0]), protein: optionals[1] === "" ? "" : Number(optionals[1]), water: optionals[2] === "" ? "" : Number(optionals[2]) };
        assert.deepEqual(JSON.parse(JSON.stringify(parsed.records[0])), expected, `${file}: optional column positions preserved`);
        const persisted = app(file, clock, {});
        persisted.api.renderImportPreview(parsed.records);
        await persisted.values.get("#confirmImportBtn").listeners.click();
        const reloaded = app(file, clock, persisted.storage);
        reloaded.api.loadRecords();
        assert.deepEqual(JSON.parse(JSON.stringify(reloaded.api.getSortedRecords())), [expected], `${file}: columns survive import and reload`);
      }
    }
    for (const index of [1, 2, 3, 4]) {
      const cells = ["2026-09-10", "1500", "70", "60", "2000"];
      cells[index] = "-0.5";
      assert.ok(instance.api.parseImportRows(cells.join(delimiter), true).errors.length, `${file}: negative value is rejected without losing its sign`);
    }
  }

  const adversarialSamples = [
    { name: "numeric note after intake", text: "2026-10-03 1500kcal ate 2eggs 70kg 60g 2000ml", expected: { intake: 1500, weight: 70, protein: 60, water: 2000 } },
    { name: "units own reordered fields", text: "2026-10-03 2000ml 60g 1500kcal 70kg", expected: { intake: 1500, weight: 70, protein: 60, water: 2000 } },
    { name: "missing weight stays empty", text: "2026-10-03 1500kcal ate 2eggs 60g 2000ml", expected: { intake: 1500, weight: "", protein: 60, water: 2000 } },
    { name: "Chinese note after intake", text: "2026-10-03 1500大卡 吃了2个鸡蛋 70公斤 60克 2000毫升", expected: { intake: 1500, weight: 70, protein: 60, water: 2000 } },
    { name: "time ignored", text: "2026-07-20 12:30 1500 70 60 2000", expected: { intake: 1500, weight: 70, protein: 60, water: 2000 } },
    { name: "time with seconds ignored", text: "2026-07-20 12:30:45 1500", expected: { intake: 1500, weight: "", protein: "", water: "" } },
    { name: "percentage ignored", text: "2026-07-20 1500 体脂率20% 70kg", expected: { intake: 1500, weight: 70, protein: "", water: "" } },
    { name: "note before labeled intake", text: "2026-07-20 吃了3个鸡蛋 1500大卡", expected: { intake: 1500, weight: "", protein: "", water: "" } },
    { name: "units attached", text: "2026-07-20 1500大卡 70kg 60g 2000ml", expected: { intake: 1500, weight: 70, protein: 60, water: 2000 } },
    { name: "labeled intake then positional", text: "2026-07-20 1500大卡 70 60 2000", expected: { intake: 1500, weight: 70, protein: 60, water: 2000 } },
    { name: "Chinese punctuation", text: "2026年7月20日，1500大卡，体重70kg，蛋白质60g，饮水2000ml", expected: { intake: 1500, weight: 70, protein: 60, water: 2000 } },
    { name: "tab separated", text: "2026-07-20\t1500\t70\t60\t2000", expected: { intake: 1500, weight: 70, protein: 60, water: 2000 } }
  ];
  for (const sample of adversarialSamples) {
    const parsed = instance.api.parseImportRows(sample.text);
    assert.equal(parsed.errors.length, 0, `${file}: ${sample.name} has no errors`);
    const rec = parsed.records[0];
    assert.deepEqual({ intake: rec.intake, weight: rec.weight, protein: rec.protein, water: rec.water }, sample.expected, `${file}: ${sample.name} parses conservatively`);
  }

  for (const text of [
    "2026-10-03 12:30-13:00+500 1500 70 60 2000",
    "2026-10-03 12:30+500 1500 70 60 2000",
    "2026-10-03 12:30:45.5 1500 70 60 2000",
    "2026-10-03 1500kcal 70kg 71kg 60g 2000ml",
    "2026-10-03 1500 70 60 2000 500",
    "2026-10-03 1500kcal ate 2 eggs 60g 2000ml",
    "2026-10-03 1500kcal day2 60g 2000ml",
  ]) {
    const parsed = instance.api.parseImportRows(text);
    assert.ok(parsed.errors.length, `${file}: ambiguous or malformed row is rejected (${text})`);
    assert.deepEqual(parsed.records, []);
  }



  // Structured columns must not shorten longer values or reinterpret a
  // different year's date as a month/day in the current year.
  for (const separator of [",", "\t"]) {
    for (const structured of [false, true]) {
      const parse = cell => instance.api.parseImportRows([cell, "100"].join(separator), structured);
      for (const bad of ["04/11/2025", "12026-04-11", "2026-04-111", "2026-04-11 24:00"]) {
        const rejected = parse(bad);
        assert.ok(rejected.errors.length, `${file}: reject ambiguous date cell ${bad}`);
        assert.equal(rejected.records.length, 0);
      }
      for (const good of ["04/11", "2026年4月11日", "2026-04-11 12:30", "2026-04-11T23:59:59"]) {
        assert.deepEqual(parse(good).records, [row("2026-04-11")], `${file}: valid date cell ${good}`);
      }
    }
  }

  const progressInstance = app(file, clock, {});
  progressInstance.api.setDailyTargets({ intake: "", protein: "", height: "", water: 1500 });
  progressInstance.context.document.querySelector("#waterInput").value = "750";
  progressInstance.api.renderTargetProgress();
  const progressHtml = progressInstance.context.document.querySelector("#targetProgress").innerHTML;
  assert.match(progressHtml, /饮水达成度/, `${file}: live target progress includes water`);
  assert.match(progressHtml, /50%/, `${file}: live target progress reflects water ratio`);
  const policyCheck = progressInstance.api.metricTargetStatus("饮水", 750, 1500, "ml");
  assert.equal(policyCheck.policy, "minimum", `${file}: metric policy is explicit`);
  assert.equal(policyCheck.level, "low", `${file}: minimum policy keeps current behavior`);



  assert.match(instance.api.makeIntakeOverview([], [], null), /该范围暂无记录/, `${file}: empty chart range is safe`);
  const streak = (dates) => instance.api.consecutiveRecordDays(dates.map(date => ({ date })));
  assert.equal(streak(["2026-07-27"]), 1, `${file}: today streak`);
  assert.equal(streak(["2026-07-26"]), 1, `${file}: yesterday streak`);
  assert.equal(streak(["2026-07-25"]), 0, `${file}: old streak`);
  assert.equal(streak(["2026-07-28"]), 0, `${file}: future streak`);
  assert.equal(streak(["2026-07-27", "2026-07-28"]), 0, `${file}: future tail streak`);
  assert.equal(streak(["2026-07-26", "2026-07-27"]), 2, `${file}: yesterday plus today streak`);
  assert.equal(streak(["2026-07-25", "2026-07-26"]), 2, `${file}: previous two-day streak`);

  const duplicate = '[{"date":"2026-07-20","intake":1500},{"date":"2026-07-20","intake":1600}]';
  instance = app(file, clock, { dailyDietRecordsV1: duplicate });
  instance.api.loadRecords();
  assert.equal(instance.api.getSortedRecords().length, 1, `${file}: keeps one duplicate-date record`);
  assert.equal(instance.api.saveRecords(), true, `${file}: backs up duplicate dates`);
  assert.equal(instance.storage.dailyDietRecordsV1CorruptBackupV1, duplicate, `${file}: preserves duplicate raw value`);

  const secondCorrupt = '"not-array"';
  instance = app(file, clock, {
    dailyDietRecordsV1: secondCorrupt,
    dailyDietRecordsV1CorruptBackupV1: "OLD_RAW"
  });
  instance.api.loadRecords();
  assert.equal(instance.api.saveRecords(), true, `${file}: different second corruption still saves via archive`);
  assert.equal(instance.storage.dailyDietRecordsV1CorruptBackupV1, "OLD_RAW", `${file}: never overwrites existing raw backup`);
  const archive = JSON.parse(instance.storage.dailyDietRecordsV1CorruptBackupV2);
  assert.equal(archive.length, 1, `${file}: archives second corruption`);
  assert.equal(archive[0].raw, secondCorrupt, `${file}: archived raw content is exact`);

  // A storage event can arrive after the next lock acquisition. Never overwrite
  // newly damaged data, or lose an older unarchived value when a page reloads it.
  for (const viaEvent of [false, true]) {
    const shared = { dailyDietRecordsV1: "" };
    const pending = app(file, clock, shared, makeLockContext());
    pending.api.loadRecords();
    shared.dailyDietRecordsV1 = raw;
    const save = () => pending.api.applyRecordMutationAndSave(() =>
      pending.api.recordsByDate.set("2026-09-01", row("2026-09-01")));
    if (viaEvent) {
      pending.windowEvents.storage({ key: "dailyDietRecordsV1" });
    } else {
      assert.equal(await save(), false, `${file}: lock rejects an unseen damaged value`);
      assert.deepEqual(shared, { dailyDietRecordsV1: raw });
    }
    shared.__throwSet = "dailyDietRecordsV1CorruptBackupV2";
    assert.equal(await save(), false, `${file}: failed second archive blocks the save`);
    assert.equal(shared.dailyDietRecordsV1, raw);
    assert.equal(shared.dailyDietRecordsV1CorruptBackupV1, "", `${file}: preserves empty raw data`);
    assert.ok(!pending.api.recordsByDate.has("2026-09-01"));
    shared.__throwSet = "dailyDietRecordsV1";
    assert.equal(await save(), false, `${file}: record failure after archival rolls back`);
    assert.equal(shared.dailyDietRecordsV1, raw);
    delete shared.__throwSet;
    assert.equal(await save(), true);
    assert.deepEqual(JSON.parse(shared.dailyDietRecordsV1CorruptBackupV2).map(entry => entry.raw), [raw]);
    assert.deepEqual(JSON.parse(shared.dailyDietRecordsV1).map(entry => entry.date), ["2026-07-20", "2026-09-01"]);
  }

  for (const archiveRaw of ["", "{", "{}"]) {
    const storage = { dailyDietRecordsV1: raw, dailyDietRecordsV1CorruptBackupV1: "first", dailyDietRecordsV1CorruptBackupV2: archiveRaw };
    const pending = app(file, clock, storage);
    pending.api.loadRecords();
    const before = { ...storage };
    assert.equal(pending.api.saveRecords(), false, `${file}: damaged archive blocks overwriting original records`);
    assert.deepEqual(storage, before);
  }

  const backup = {
    schemaVersion: 1,
    records: [{ date: "2026-08-01", intake: 2200, weight: 70, protein: 120, water: 2000 }],
    targets: { intake: 2500, protein: 120, height: 170, water: 2000 },
    preferences: { theme: "dark" }
  };
  const originalRecordsJson = JSON.stringify([{ date: "2026-07-20", intake: 1500, weight: "", protein: "", water: "" }]);
  const originalTargetsJson = JSON.stringify({ intake: 2000, protein: "", height: "", water: "" });
  function makeBackupInstance() {
    const inst = app(file, clock, {
      dailyDietRecordsV1: originalRecordsJson,
      dailyDietTargetsV1: originalTargetsJson,
      dailyDietThemeV1: "light"
    });
    inst.api.loadRecords();
    inst.api.loadTargets();
    inst.context.applyTheme("light");
    return inst;
  }
  const mixedDuplicates = [row("2026-07-20"), row("2026-07-20", -1), row("2026-07-21")];
  for (const data of [mixedDuplicates, { ...backup, records: mixedDuplicates }]) {
    const pending = makeBackupInstance();
    const before = { ...pending.storage };
    await pending.importJson(data, () => assert.fail("duplicate dates must be rejected before confirmation"));
    assert.deepEqual(pending.storage, before, `${file}: invalid duplicate cannot bypass JSON batch rejection`);
  }
  for (const [key, value] of Object.entries({
    dailyDietRecordsV1: JSON.stringify([row("2026-07-20"), row("2026-07-21")]),
    dailyDietTargetsV1: JSON.stringify({ intake: 1900 }),
    dailyDietThemeV1: "dark"
  })) {
    const pending = makeBackupInstance();
    const expected = { ...pending.storage, [key]: value };
    await pending.importJson(backup, () => {
      pending.storage[key] = value;
      return true;
    });
    assert.deepEqual(pending.storage, expected, `${file}: restore preserves changes to ${key} during confirmation`);
    assert.equal(pending.setCounts.size, 0, `${file}: conflict is checked before writing the recovery journal`);
    await pending.importJson(backup);
    assert.deepEqual(JSON.parse(pending.storage.dailyDietRecordsV1), backup.records);
    assert.deepEqual(JSON.parse(pending.storage.dailyDietTargetsV1), backup.targets);
    assert.equal(pending.storage.dailyDietThemeV1, backup.preferences.theme);
    assert.equal(pending.storage.dailyDietRestoreJournalV1, undefined);
  }

  for (const damage of ["", "{", "{}", duplicate, raw]) {
    const pending = makeBackupInstance();
    pending.storage.dailyDietRecordsV1 = damage;
    const before = { ...pending.storage };
    assert.equal(pending.api.restoreFullBackup(backup), false, `${file}: restore rejects unseen damage`);
    assert.deepEqual(pending.storage, before, `${file}: restore leaves all keys untouched`);
  }

  function assertRestoreRolledBack(inst, label) {
    assert.equal(inst.api.restoreFullBackup(backup), false, `${file}: ${label} returns false`);
    assert.deepEqual(JSON.parse(inst.storage.dailyDietRecordsV1), JSON.parse(originalRecordsJson), `${file}: ${label} restores persisted records`);
    assert.equal(inst.storage.dailyDietTargetsV1, originalTargetsJson, `${file}: ${label} restores persisted targets`);
    assert.equal(inst.storage.dailyDietThemeV1, "light", `${file}: ${label} restores persisted theme`);
    assert.deepEqual(JSON.parse(JSON.stringify(inst.api.getSortedRecords())), JSON.parse(originalRecordsJson), `${file}: ${label} restores memory records`);
    assert.deepEqual(JSON.parse(JSON.stringify(inst.api.getDailyTargets())), JSON.parse(originalTargetsJson), `${file}: ${label} restores memory targets`);
    assert.equal(inst.context.document.documentElement.getAttribute("data-theme"), "light", `${file}: ${label} restores DOM theme`);
    assert.equal(inst.storage.dailyDietRestoreJournalV1, undefined, `${file}: ${label} removes journal after clean rollback`);
  }

  let backupInstance = makeBackupInstance();
  backupInstance.storage.__throwSet = "dailyDietRecordsV1";
  assertRestoreRolledBack(backupInstance, "records write failure");

  backupInstance = makeBackupInstance();
  backupInstance.storage.__throwSet = "dailyDietTargetsV1";
  assertRestoreRolledBack(backupInstance, "targets write failure");

  backupInstance = makeBackupInstance();
  backupInstance.storage.__throwSet = "dailyDietThemeV1";
  assertRestoreRolledBack(backupInstance, "theme write failure");

  backupInstance = makeBackupInstance();
  backupInstance.storage.__throwSet = "dailyDietThemeV1";
  backupInstance.storage.__failAfterSet = { dailyDietRecordsV1: 1 };
  assert.equal(backupInstance.api.restoreFullBackup(backup), false, `${file}: rollback write failure returns false`);
  assert.deepEqual(JSON.parse(JSON.stringify(backupInstance.api.getSortedRecords())), JSON.parse(originalRecordsJson), `${file}: rollback write failure restores memory records`);
  assert.deepEqual(JSON.parse(JSON.stringify(backupInstance.api.getDailyTargets())), JSON.parse(originalTargetsJson), `${file}: rollback write failure restores memory targets`);
  assert.equal(backupInstance.context.document.documentElement.getAttribute("data-theme"), "light", `${file}: rollback write failure restores DOM theme`);
  assert.ok(backupInstance.storage.dailyDietRestoreJournalV1, `${file}: rollback write failure keeps recovery journal`);

  const storageFailureCases = [
    { name: "SecurityError" },
    { name: "QuotaExceededError" },
    { name: "GenericError" }
  ];
  for (const failure of storageFailureCases) {
    const errorName = failure.name === "GenericError" ? undefined : failure.name;

    let failureInstance = app(file, clock, {});
    failureInstance.api.loadRecords();
    failureInstance.storage.__throwName = errorName;
    failureInstance.storage.__throwSet = "dailyDietRecordsV1";
    failureInstance.api.recordsByDate.set("2026-07-27", { date: "2026-07-27", intake: 900, weight: "", protein: "", water: "" });
    assert.equal(failureInstance.api.saveRecords(), false, `${file}: ${failure.name} records save fails`);
    failureInstance.api.renderStorageStatus();
    if (failure.name === "SecurityError") {
      assert.equal(failureInstance.api.getStorageUnavailable(), true, `${file}: ${failure.name} marks storage unavailable`);
      assert.equal(failureInstance.context.document.querySelector("#storageWarning").hidden, false, `${file}: ${failure.name} shows storage warning`);
    } else {
      assert.equal(failureInstance.api.getStorageUnavailable(), false, `${file}: ${failure.name} does not mark storage unavailable`);
      assert.equal(failureInstance.context.document.querySelector("#storageWarning").hidden, true, `${file}: ${failure.name} does not show permanent warning`);
    }

    failureInstance = app(file, clock, {});
    failureInstance.api.loadTargets();
    failureInstance.storage.__throwName = errorName;
    failureInstance.storage.__throwSet = "dailyDietTargetsV1";
    assert.equal(failureInstance.api.writeTargets({ intake: 2000, protein: "", height: "", water: "" }), false, `${file}: ${failure.name} targets save fails`);

    failureInstance = app(file, clock, {});
    failureInstance.storage.__throwName = errorName;
    failureInstance.storage.__throwSet = "dailyDietThemeV1";
    assert.notEqual(failureInstance.api.storageSet("dailyDietThemeV1", "dark"), true, `${file}: ${failure.name} theme save does not claim success`);

    failureInstance = makeBackupInstance();
    failureInstance.storage.__throwName = errorName;
    failureInstance.storage.__throwSet = "dailyDietRecordsV1";
    assertRestoreRolledBack(failureInstance, `${failure.name} full-backup records failure`);
  }


  let schemaInstance = makeBackupInstance();
  assert.equal(schemaInstance.api.restoreFullBackup(backup), true, `${file}: current full backup restores`);
  assert.deepEqual(JSON.parse(JSON.stringify(schemaInstance.api.getSortedRecords())), backup.records, `${file}: current full backup records applied`);
  assert.deepEqual(JSON.parse(JSON.stringify(schemaInstance.api.getDailyTargets())), backup.targets, `${file}: current full backup targets applied`);

  schemaInstance = makeBackupInstance();
  assert.equal(schemaInstance.api.restoreFullBackup({ ...backup, schemaVersion: undefined }), true, `${file}: missing schemaVersion is accepted as current`);
  schemaInstance = makeBackupInstance();
  assert.equal(schemaInstance.api.restoreFullBackup({ ...backup, targets: undefined }), true, `${file}: missing targets defaults safely`);
  schemaInstance = makeBackupInstance();
  assert.equal(schemaInstance.api.restoreFullBackup({ ...backup, preferences: undefined }), true, `${file}: missing preferences defaults safely`);
  assert.equal(schemaInstance.context.document.documentElement.getAttribute("data-theme"), "light", `${file}: missing preferences keeps light theme`);
  schemaInstance = makeBackupInstance();
  assert.equal(schemaInstance.api.restoreFullBackup({ ...backup, targets: "bad" }), true, `${file}: malformed targets defaults safely`);
  assert.deepEqual(JSON.parse(JSON.stringify(schemaInstance.api.getDailyTargets())), { intake: "", protein: "", height: "", water: "" }, `${file}: malformed targets become empty`);
  schemaInstance = makeBackupInstance();
  assert.equal(schemaInstance.api.restoreFullBackup({ ...backup, preferences: { theme: "blue" } }), true, `${file}: invalid theme falls back to light`);
  assert.equal(schemaInstance.context.document.documentElement.getAttribute("data-theme"), "light", `${file}: invalid theme is not applied`);
  schemaInstance = makeBackupInstance();
  assert.equal(schemaInstance.api.restoreFullBackup({ schemaVersion: 999, records: backup.records }), false, `${file}: unsupported schemaVersion is rejected`);
  assert.deepEqual(JSON.parse(JSON.stringify(schemaInstance.api.getSortedRecords())), JSON.parse(originalRecordsJson), `${file}: unsupported schemaVersion changes nothing`);
  assert.deepEqual(JSON.parse(JSON.stringify(schemaInstance.api.getDailyTargets())), JSON.parse(originalTargetsJson), `${file}: unsupported schemaVersion keeps targets`);
  assert.equal(schemaInstance.context.document.documentElement.getAttribute("data-theme"), "light", `${file}: unsupported schemaVersion keeps theme`);

  function makePendingJournalInstance(failRecovery) {
    const partialRecords = JSON.stringify([{ date: "2026-08-01", intake: 2000, weight: "", protein: "", water: "" }]);
    const partialTargets = JSON.stringify({ intake: 2500, protein: "", height: "", water: "" });
    const inst = app(file, clock, {
      dailyDietRecordsV1: partialRecords,
      dailyDietTargetsV1: partialTargets,
      dailyDietThemeV1: "dark",
      dailyDietRestoreJournalV1: JSON.stringify({
        schemaVersion: 1,
        savedAt: new Date().toISOString(),
        records: originalRecordsJson,
        targets: originalTargetsJson,
        theme: "light"
      })
    });
    inst.api.loadRecords();
    inst.api.loadTargets();
    inst.context.applyTheme("dark");
    if (failRecovery) {
      inst.storage.__throwSet = ["dailyDietRecordsV1", "dailyDietTargetsV1", "dailyDietThemeV1"];
    }
    return inst;
  }

  let pendingJournal = makePendingJournalInstance(true);
  assert.equal(pendingJournal.api.recoverRestoreJournal(), false, `${file}: repeated recovery failure returns false`);
  assert.equal(pendingJournal.api.getRestoreRecoveryPending(), true, `${file}: repeated recovery failure marks pending`);
  assert.ok(pendingJournal.storage.dailyDietRestoreJournalV1, `${file}: repeated recovery failure keeps journal`);
  assert.equal(pendingJournal.api.saveRecords(), false, `${file}: pending journal blocks record save`);
  assert.equal(pendingJournal.api.writeTargets({ intake: 1, protein: "", height: "", water: "" }), false, `${file}: pending journal blocks target save`);
  assert.equal(pendingJournal.api.restoreFullBackup(backup), false, `${file}: pending journal blocks full-backup restore`);
  assert.equal(pendingJournal.api.storageSet("dailyDietThemeV1", "light"), false, `${file}: pending journal blocks theme persistence`);
  assert.equal(pendingJournal.api.applyRecordMutationAndSave(() => {
    pendingJournal.api.recordsByDate.set("2026-09-01", { date: "2026-09-01", intake: 1, weight: "", protein: "", water: "" });
  }), false, `${file}: pending journal blocks record mutation transaction`);
  assert.ok(pendingJournal.storage.dailyDietRestoreJournalV1, `${file}: mutation attempts do not discard journal`);
  pendingJournal.api.renderStorageStatus();
  assert.match(pendingJournal.context.document.querySelector("#storageWarning").textContent, /恢复日志/, `${file}: pending journal warning is visible`);

  let recoveredJournal = makePendingJournalInstance(false);
  assert.equal(recoveredJournal.api.recoverRestoreJournal(), true, `${file}: recovery success returns true`);
  assert.equal(recoveredJournal.api.getRestoreRecoveryPending(), false, `${file}: recovery success clears pending`);
  assert.equal(recoveredJournal.storage.dailyDietRestoreJournalV1, undefined, `${file}: recovery success removes journal`);
  assert.deepEqual(JSON.parse(recoveredJournal.storage.dailyDietRecordsV1), JSON.parse(originalRecordsJson), `${file}: recovery success restores records`);
  assert.equal(recoveredJournal.storage.dailyDietTargetsV1, originalTargetsJson, `${file}: recovery success restores targets`);
  assert.equal(recoveredJournal.storage.dailyDietThemeV1, "light", `${file}: recovery success restores theme`);
  assert.deepEqual(JSON.parse(JSON.stringify(recoveredJournal.api.getSortedRecords())), JSON.parse(originalRecordsJson), `${file}: recovery success reloads records`);
  assert.deepEqual(JSON.parse(JSON.stringify(recoveredJournal.api.getDailyTargets())), JSON.parse(originalTargetsJson), `${file}: recovery success reloads targets`);
  assert.equal(recoveredJournal.context.document.documentElement.getAttribute("data-theme"), "light", `${file}: recovery success applies recovered theme`);
  assert.equal(recoveredJournal.api.saveRecords(), true, `${file}: normal persistence works after recovery`);

  let malformedJournal = makePendingJournalInstance(false);
  malformedJournal.storage.dailyDietRestoreJournalV1 = "{not-json";
  assert.equal(malformedJournal.api.recoverRestoreJournal(), false, `${file}: malformed journal fails safely`);
  assert.equal(malformedJournal.api.getRestoreRecoveryPending(), true, `${file}: malformed journal marks pending`);
  assert.equal(malformedJournal.api.saveRecords(), false, `${file}: malformed journal blocks saves`);
  assert.ok(malformedJournal.storage.dailyDietRestoreJournalV1, `${file}: malformed journal is preserved`);

  const emptyJournal = makeBackupInstance();
  emptyJournal.storage.dailyDietRestoreJournalV1 = "";
  const frozen = { ...emptyJournal.storage };
  assert.equal(emptyJournal.api.recoverRestoreJournal(), false, `${file}: empty journal is damaged, not absent`);
  assert.equal(emptyJournal.api.getRestoreRecoveryPending(), true);
  assert.equal(emptyJournal.api.applyRecordMutationAndSave(() => emptyJournal.api.recordsByDate.clear()), false);
  assert.equal(emptyJournal.api.restoreFullBackup(backup), false);
  assert.equal(emptyJournal.api.writeTargets({ intake: 1 }), false);
  assert.equal(emptyJournal.api.persistThemeToggle(), false);
  assert.deepEqual(emptyJournal.storage, frozen, `${file}: empty journal blocks all writes`);

  let badSchemaJournal = makePendingJournalInstance(false);
  badSchemaJournal.storage.dailyDietRestoreJournalV1 = JSON.stringify({ schemaVersion: 999, records: "x", targets: "y", theme: "z" });
  assert.equal(badSchemaJournal.api.recoverRestoreJournal(), false, `${file}: bad schema journal fails safely`);
  assert.equal(badSchemaJournal.api.getRestoreRecoveryPending(), true, `${file}: bad schema journal marks pending`);
  assert.equal(badSchemaJournal.api.saveRecords(), false, `${file}: bad schema journal blocks saves`);
  assert.ok(badSchemaJournal.storage.dailyDietRestoreJournalV1, `${file}: bad schema journal is preserved`);


  let removeFailBackup = makeBackupInstance();
  removeFailBackup.storage.__throwRemove = "dailyDietRestoreJournalV1";
  assert.equal(removeFailBackup.api.restoreFullBackup(backup), false, `${file}: full backup with journal-removal failure returns false`);
  assert.equal(removeFailBackup.api.getRestoreRecoveryPending(), true, `${file}: full backup with journal-removal failure keeps recovery pending`);
  assert.ok(removeFailBackup.storage.dailyDietRestoreJournalV1, `${file}: full backup with journal-removal failure preserves journal`);
  assert.deepEqual(JSON.parse(removeFailBackup.storage.dailyDietRecordsV1), JSON.parse(originalRecordsJson), `${file}: full backup with journal-removal failure rolls records back to old state`);
  assert.equal(removeFailBackup.storage.dailyDietTargetsV1, originalTargetsJson, `${file}: full backup with journal-removal failure rolls targets back to old state`);
  assert.equal(removeFailBackup.storage.dailyDietThemeV1, "light", `${file}: full backup with journal-removal failure rolls theme back to old state`);
  assert.equal(removeFailBackup.api.applyRecordMutationAndSave(() => {
    removeFailBackup.api.recordsByDate.set("2026-09-01", { date: "2026-09-01", intake: 1, weight: "", protein: "", water: "" });
  }), false, `${file}: stale journal from failed full backup blocks record mutation`);
  assert.equal(removeFailBackup.api.writeTargets({ intake: 1, protein: "", height: "", water: "" }), false, `${file}: stale journal from failed full backup blocks target save`);
  assert.equal(removeFailBackup.api.storageSet("dailyDietThemeV1", "dark"), false, `${file}: stale journal from failed full backup blocks theme persistence`);
  assert.equal(removeFailBackup.api.restoreFullBackup(backup), false, `${file}: stale journal from failed full backup blocks another restore`);
  assert.ok(removeFailBackup.storage.dailyDietRestoreJournalV1, `${file}: stale journal from failed full backup remains intact`);
  removeFailBackup.storage.__throwRemove = undefined;
  assert.equal(removeFailBackup.api.recoverRestoreJournal(), true, `${file}: failed full backup recovery can finalize after removeItem is available`);
  assert.equal(removeFailBackup.api.getRestoreRecoveryPending(), false, `${file}: failed full backup recovery clears pending after finalize`);
  assert.equal(removeFailBackup.storage.dailyDietRestoreJournalV1, undefined, `${file}: failed full backup recovery removes journal after finalize`);
  assert.equal(removeFailBackup.api.saveRecords(), true, `${file}: normal persistence works after failed full backup finalizes`);

  let removeFailRecovery = makePendingJournalInstance(false);
  removeFailRecovery.storage.__throwRemove = "dailyDietRestoreJournalV1";
  assert.equal(removeFailRecovery.api.recoverRestoreJournal(), false, `${file}: journal recovery with removal failure returns false`);
  assert.equal(removeFailRecovery.api.getRestoreRecoveryPending(), true, `${file}: journal recovery with removal failure keeps recovery pending`);
  assert.ok(removeFailRecovery.storage.dailyDietRestoreJournalV1, `${file}: journal recovery with removal failure preserves journal`);
  assert.equal(removeFailRecovery.api.applyRecordMutationAndSave(() => {
    removeFailRecovery.api.recordsByDate.set("2026-09-01", { date: "2026-09-01", intake: 1, weight: "", protein: "", water: "" });
  }), false, `${file}: unresolved journal recovery blocks record mutation`);
  assert.equal(removeFailRecovery.api.writeTargets({ intake: 1, protein: "", height: "", water: "" }), false, `${file}: unresolved journal recovery blocks target save`);
  assert.equal(removeFailRecovery.api.storageSet("dailyDietThemeV1", "dark"), false, `${file}: unresolved journal recovery blocks theme persistence`);
  assert.equal(removeFailRecovery.api.restoreFullBackup(backup), false, `${file}: unresolved journal recovery blocks another restore`);
  assert.ok(removeFailRecovery.storage.dailyDietRestoreJournalV1, `${file}: unresolved journal recovery remains intact`);
  removeFailRecovery.storage.__throwRemove = undefined;
  assert.equal(removeFailRecovery.api.recoverRestoreJournal(), true, `${file}: journal recovery can finalize after removeItem is available`);
  assert.equal(removeFailRecovery.api.getRestoreRecoveryPending(), false, `${file}: journal recovery clears pending after finalize`);
  assert.equal(removeFailRecovery.storage.dailyDietRestoreJournalV1, undefined, `${file}: journal recovery removes journal after finalize`);
  assert.deepEqual(JSON.parse(removeFailRecovery.storage.dailyDietRecordsV1), JSON.parse(originalRecordsJson), `${file}: journal recovery finalizes records`);
  assert.equal(removeFailRecovery.api.saveRecords(), true, `${file}: normal persistence works after journal recovery finalizes`);

  // —— 恢复 / 日志恢复与普通写入的互斥（统一 nutriflow-data-v1-write 锁）——
  const makeRestoreLockStub = () => {
    const chains = {};
    return {
      context: () => ({
        navigator: {
          locks: {
            request(name, callback) {
              chains[name] = (chains[name] || Promise.resolve()).then(() => Promise.resolve().then(callback));
              return chains[name];
            }
          }
        }
      }),
      chain: (name) => chains[name]
    };
  };
  const DATA_WRITE_LOCK_NAME = "nutriflow-data-v1-write";

  const rgFinalProbe = (storage) => {
    const records = JSON.parse(storage.dailyDietRecordsV1);
    return records.some((r) => r.date === "2026-08-01");
  };

  // 1) 恢复与普通保存同时发起：串行化后终态必须是完整串行顺序（恢复单元整体生效，保存落在其上）
  const rsLock = makeRestoreLockStub();
  const rsStorage = {};
  const restoreFirst = app(file, clock, rsStorage, rsLock.context());
  const saveSecond = app(file, clock, rsStorage, rsLock.context());
  restoreFirst.api.loadRecords();
  restoreFirst.api.loadTargets();
  saveSecond.api.loadRecords();
  saveSecond.api.loadTargets();
  const restorePending = restoreFirst.api.restoreFullBackup(backup);
  const savePending = saveSecond.api.applyRecordMutationAndSave(() => saveSecond.api.recordsByDate.set("2026-07-21", { date: "2026-07-21", intake: 800, weight: "", protein: "", water: "" }));
  assert.equal(await restorePending, true, `${file}: concurrent restore succeeds`);
  assert.equal(await savePending, true, `${file}: concurrent save succeeds`);
  const rsFinalRecords = JSON.parse(rsStorage.dailyDietRecordsV1);
  assert.deepEqual(JSON.parse(rsStorage.dailyDietTargetsV1), backup.targets, `${file}: restore applies targets as a unit`);
  assert.ok(backup.records.every((r) => rsFinalRecords.some((x) => x.date === r.date && x.intake === r.intake)), `${file}: restore applies records as a unit`);
  assert.ok(rsFinalRecords.every((r) => r.date === "2026-07-21" || backup.records.some((x) => x.date === r.date)), `${file}: final state matches one complete serial order`);
  assert.ok(!rsStorage.dailyDietRestoreJournalV1, `${file}: successful restore leaves no journal`);

  // 2) 恢复中途失败回滚与普通保存同时发起：回滚先完成，随后普通保存落在回滚后状态上并幸存
  const rbLock = makeRestoreLockStub();
  const rbStorage = {};
  const restoreFails = app(file, clock, rbStorage, rbLock.context());
  const saveQueued = app(file, clock, rbStorage, rbLock.context());
  restoreFails.api.loadRecords();
  restoreFails.api.loadTargets();
  saveQueued.api.loadRecords();
  saveQueued.api.loadTargets();
  rbStorage.__throwSet = "dailyDietTargetsV1"; // 恢复的 targets 写入失败 → 触发完整回滚
  const failedRestorePending = restoreFails.api.restoreFullBackup(backup);
  // 恢复的锁回调结束后、排队的普通保存开始前解除注入（锁链保证顺序）
  rbLock.chain(DATA_WRITE_LOCK_NAME).then(() => { delete rbStorage.__throwSet; });
  const queuedSavePending = saveQueued.api.applyRecordMutationAndSave(() => saveQueued.api.recordsByDate.set("2026-07-21", { date: "2026-07-21", intake: 800, weight: "", protein: "", water: "" }));
  assert.equal(await failedRestorePending, false, `${file}: restore with failing targets write reports failure`);
  assert.equal(await queuedSavePending, true, `${file}: queued normal save succeeds after failed restore's rollback`);
  const rbFinalRecords = JSON.parse(rbStorage.dailyDietRecordsV1);
  assert.ok(rbFinalRecords.some((r) => r.date === "2026-07-21" && r.intake === 800), `${file}: rollback does not wipe concurrently saved record`);
  assert.ok(!rbFinalRecords.some((r) => r.date === "2026-08-01"), `${file}: failed restore leaves no restored records`);
  assert.ok(!rbStorage.dailyDietRestoreJournalV1, `${file}: rollback after cleared injection removes journal`);

  // 3) 日志恢复与普通保存同时发起：恢复先完成，普通保存落在恢复后状态上并幸存
  const rcLock = makeRestoreLockStub();
  const rcStorage = {
    dailyDietRecordsV1: JSON.stringify([{ date: "2026-08-01", intake: 2000, weight: "", protein: "", water: "" }]),
    dailyDietTargetsV1: JSON.stringify({ intake: 2500, protein: "", height: "", water: "" }),
    dailyDietThemeV1: "dark",
    dailyDietRestoreJournalV1: JSON.stringify({
      schemaVersion: 1,
      records: originalRecordsJson,
      targets: originalTargetsJson,
      theme: "light"
    })
  };
  const recoveryTab = app(file, clock, rcStorage, rcLock.context());
  const saveTabRc = app(file, clock, rcStorage, rcLock.context());
  recoveryTab.api.loadRecords();
  recoveryTab.api.loadTargets();
  saveTabRc.api.loadRecords();
  saveTabRc.api.loadTargets();
  const recoveryPending = recoveryTab.api.recoverRestoreJournal();
  const saveAfterRecoveryPending = saveTabRc.api.applyRecordMutationAndSave(() => saveTabRc.api.recordsByDate.set("2026-07-21", { date: "2026-07-21", intake: 800, weight: "", protein: "", water: "" }));
  assert.equal(await recoveryPending, true, `${file}: journal recovery succeeds under lock`);
  assert.equal(await saveAfterRecoveryPending, true, `${file}: normal save after recovery succeeds`);
  assert.ok(!rcStorage.dailyDietRestoreJournalV1, `${file}: recovery removes journal under lock`);
  const rcFinalRecords = JSON.parse(rcStorage.dailyDietRecordsV1);
  assert.ok(rcFinalRecords.some((r) => r.date === "2026-07-20" && r.intake === 1500), `${file}: recovery restores journaled records`);
  assert.ok(rcFinalRecords.some((r) => r.date === "2026-07-21" && r.intake === 800), `${file}: normal save survives journal recovery`);
  assert.ok(!rcFinalRecords.some((r) => r.date === "2026-08-01"), `${file}: journal recovery replaces partial restored state`);

  // 4) 跨窗口遗留日志防护：普通保存发现遗留日志时先恢复，再应用本次变更
  const staleStorage = {
    dailyDietRecordsV1: JSON.stringify([{ date: "2026-08-01", intake: 2000, weight: "", protein: "", water: "" }]),
    dailyDietTargetsV1: JSON.stringify({ intake: 2500, protein: "", height: "", water: "" }),
    dailyDietThemeV1: "dark",
    dailyDietRestoreJournalV1: JSON.stringify({
      schemaVersion: 1,
      records: originalRecordsJson,
      targets: originalTargetsJson,
      theme: "light"
    })
  };
  const staleTab = app(file, clock, staleStorage);
  staleTab.api.loadRecords();
  staleTab.api.loadTargets();
  assert.equal(
    await staleTab.api.applyRecordMutationAndSave(() => staleTab.api.recordsByDate.set("2026-07-21", { date: "2026-07-21", intake: 800, weight: "", protein: "", water: "" })),
    true,
    `${file}: gated save with stale journal succeeds`
  );
  assert.ok(!staleStorage.dailyDietRestoreJournalV1, `${file}: gated save consumes stale journal`);
  const staleFinalRecords = JSON.parse(staleStorage.dailyDietRecordsV1);
  assert.ok(staleFinalRecords.some((r) => r.date === "2026-07-20" && r.intake === 1500), `${file}: gated save lands on recovered records`);
  assert.ok(staleFinalRecords.some((r) => r.date === "2026-07-21" && r.intake === 800), `${file}: gated save applies its own mutation`);

  // 5) targets 遗留日志防护：gate 恢复会改写基线，恢复前冻结的表单基线必须仍判 stale
  const stgLock = makeRestoreLockStub();
  const stgStorage = {
    dailyDietRecordsV1: JSON.stringify([]),
    dailyDietTargetsV1: JSON.stringify({ intake: 2500, protein: "", height: "", water: "" }),
    dailyDietThemeV1: "light",
    dailyDietRestoreJournalV1: JSON.stringify({
      schemaVersion: 1,
      records: JSON.stringify([]),
      targets: JSON.stringify({ intake: 1500, protein: "", height: "", water: "" }),
      theme: "light"
    })
  };
  const staleTargetsLocked = app(file, clock, stgStorage, stgLock.context());
  staleTargetsLocked.api.loadTargets();
  staleTargetsLocked.context.document.querySelector("#targetIntakeInput").value = "2100";
  assert.equal(await staleTargetsLocked.api.saveTargets(), false, `${file}: targets save across stale-journal recovery is judged stale and blocked`);
  assert.deepEqual(JSON.parse(stgStorage.dailyDietTargetsV1), { intake: 1500, protein: "", height: "", water: "" }, `${file}: recovered targets are preserved`);
  assert.equal(staleTargetsLocked.context.document.querySelector("#targetIntakeInput").value, "1500", `${file}: UI refreshed to recovered targets`);
  assert.match(staleTargetsLocked.context.document.querySelector("#targetMessage").textContent, /另一个窗口/, `${file}: blocked targets save explains the conflict`);
  assert.ok(!stgStorage.dailyDietRestoreJournalV1, `${file}: gate consumed the stale journal`);

  // 6) 恢复入口遗留日志防护：gate 先恢复 O，新恢复 N 在 targets 写入失败后回滚——终态必须是 O 而不是 P
  const rgLock = makeRestoreLockStub();
  const rgStorage = {
    dailyDietRecordsV1: JSON.stringify([{ date: "2026-08-01", intake: 2000, weight: "", protein: "", water: "" }]),
    dailyDietTargetsV1: JSON.stringify({ intake: 2500, protein: "", height: "", water: "" }),
    dailyDietThemeV1: "light",
    dailyDietRestoreJournalV1: JSON.stringify({
      schemaVersion: 1,
      records: originalRecordsJson,
      targets: JSON.stringify({ intake: 1500, protein: "", height: "", water: "" }),
      theme: "light"
    })
  };
  const restoreGate = app(file, clock, rgStorage, rgLock.context());
  restoreGate.api.loadRecords();
  restoreGate.api.loadTargets();
  rgStorage.__failAfterSet = { dailyDietTargetsV1: 1 }; // 恢复 O 的 targets 写入成功后，N 的 targets 写入失败
  assert.equal(await restoreGate.api.restoreFullBackup(backup), false, `${file}: gated restore N fails at targets write`);
  assert.deepEqual(JSON.parse(rgStorage.dailyDietRecordsV1), JSON.parse(originalRecordsJson), `${file}: gate recovered O before N and rollback returns to O`);
  assert.equal(JSON.parse(rgStorage.dailyDietTargetsV1).intake, 1500, `${file}: O targets preserved through failed restore N`);
  assert.ok(!rgStorage.dailyDietRestoreJournalV1, `${file}: clean rollback removes journal`);
  assert.ok(!rgFinalProbe(rgStorage), `${file}: no partial restored records remain`);

  // 7) seed 锁：种子导入走统一事务，不覆盖真实用户记录（仅 index.html 具备种子导入）
  const seedApiProbe = app(file, clock, {}).api;
  if (seedApiProbe.importInitialRecords) {
  const seedStorage = {};
  const seedChains = {};
  const makeSeedLockContext = () => ({
    navigator: {
      locks: {
        request(name, callback) {
          seedChains[name] = (seedChains[name] || Promise.resolve()).then(() => Promise.resolve().then(callback));
          return seedChains[name];
        }
      }
    }
  });
  const seedUser = app(file, clock, seedStorage, makeSeedLockContext());
  const seedDemo = app(file, clock, seedStorage, makeSeedLockContext());
  seedUser.api.loadRecords();
  seedDemo.api.loadRecords();
  assert.equal(
    await seedUser.api.applyRecordMutationAndSave(() => seedUser.api.recordsByDate.set("2026-07-21", { date: "2026-07-21", intake: 800, weight: "", protein: "", water: "" })),
    true,
    `${file}: user record saved before seed`
  );
  await seedDemo.api.importInitialRecords();
  const seedFinal = JSON.parse(seedStorage.dailyDietRecordsV1);
  assert.ok(seedFinal.some((r) => r.date === "2026-07-21" && r.intake === 800), `${file}: user record survives seed import under lock`);
  assert.ok(seedFinal.some((r) => r.date === "2026-02-12" && r.intake === 650), `${file}: seed fills only dates missing from latest state`);
  assert.equal(seedStorage.dailyDietSeed20260212To20260508, "done", `${file}: seed marker set after locked import`);
  }

  // 8) theme 事务：遗留日志存在时先恢复，再基于恢复后的主题切换并持久化
  const themeGateStorage = {
    dailyDietRecordsV1: JSON.stringify([]),
    dailyDietTargetsV1: JSON.stringify({ intake: 2500, protein: "", height: "", water: "" }),
    dailyDietThemeV1: "light",
    dailyDietRestoreJournalV1: JSON.stringify({
      schemaVersion: 1,
      records: JSON.stringify([]),
      targets: JSON.stringify({ intake: 1500, protein: "", height: "", water: "" }),
      theme: "dark"
    })
  };
  const themeGateTab = app(file, clock, themeGateStorage, makeRestoreLockStub().context());
  assert.equal(await themeGateTab.api.persistThemeToggle(), true, `${file}: theme toggle under lock succeeds after gated recovery`);
  assert.equal(themeGateTab.context.document.documentElement.getAttribute("data-theme"), "light", `${file}: recovery applied dark then toggle flipped to light`);
  assert.ok(!themeGateStorage.dailyDietRestoreJournalV1, `${file}: theme transaction consumes stale journal`);
  assert.equal(themeGateStorage.dailyDietThemeV1, "light", `${file}: toggled theme persisted`);




  instance = app(file, clock, {});
  instance.context.document.querySelector("#dateInput").value = "2026-07-27";
  clock.value = "2026-08-01T00:00:02";
  instance.api.refreshToday();
  assert.deepEqual(JSON.parse(JSON.stringify(instance.api.getState())), { today: "2026-08-01", selectedDate: "2026-08-01", calendarYear: 2026, calendarMonth: 7 }, `${file}: midnight month sync`);

  const sparse = [
    { index: 0, date: "2026-07-01", value: 1000 }, { index: 1, date: "2026-07-02", value: 1200 },
    { index: 2, date: "2026-07-15", value: 2000 }, { index: 3, date: "2026-07-16", value: 2200 }
  ];
  assert.deepEqual(JSON.parse(JSON.stringify(instance.api.movingAverage(sparse, sparse, 7).map(x => x.value))), [1000, 1100, 2000, 2100], `${file}: calendar 7-day average`);
  const sparseRecords = sparse.map(({ date, value: intake }) => ({ date, intake }));
  assert.equal(instance.api.groupRecordsByCalendarWeek(sparseRecords).length, 2, `${file}: calendar-week buckets`);
  assert.deepEqual(JSON.parse(JSON.stringify(instance.api.groupRecordsByCalendarWeek(sparseRecords).map(x => x.label))), ["2026-06-29 至 2026-07-05", "2026-07-13 至 2026-07-19"], `${file}: Monday-Sunday labels`);
  assert.deepEqual(JSON.parse(JSON.stringify(instance.api.groupRecordsByCalendarWeek(sparseRecords).map(x => x.avg))), [1100, 2100], `${file}: sparse weeks are not merged`);

  // O(n) 滑动窗口实现必须与朴素参考实现逐点一致（含跨月/跨年与稀疏间隙）。
  const dayMs = 86400000;
  const toOrdinal = (dateString) => {
    const [year, month, day] = dateString.split("-").map(Number);
    return Math.round(Date.UTC(year, month - 1, day) / dayMs);
  };
  const fromOrdinal = (ordinal) => new Date(ordinal * dayMs).toISOString().slice(0, 10);
  const slidingDates = [];
  let cursor = toOrdinal("2025-11-20");
  for (let i = 0; i < 140; i += 1) {
    slidingDates.push(fromOrdinal(cursor));
    cursor += (i % 7 === 3) ? 3 : 1;
  }
  const slidingValues = slidingDates.map((date, index) => ({ index, date, value: 500 + ((index * 137) % 1900) }));
  for (const windowDays of [3, 7, 30]) {
    const sliding = instance.api.movingAverage(slidingValues, slidingValues, windowDays).map((x) => x.value);
    const naive = slidingValues.map((point) => {
      const startString = fromOrdinal(toOrdinal(point.date) - (windowDays - 1));
      const group = slidingValues.filter((item) => item.date >= startString && item.date <= point.date);
      return Math.round(group.reduce((sum, item) => sum + Number(item.value), 0) / group.length);
    });
    assert.deepEqual(sliding, naive, `${file}: sliding-window average matches naive reference (${windowDays}d)`);
  }
  // 部分值序列 + 完整序列（摄入图的真实调用形态）也要一致。
  const partialValues = slidingValues.filter((_, index) => index % 2 === 0);
  const partialSliding = instance.api.movingAverage(partialValues, slidingValues, 7).map((x) => x.value);
  const partialNaive = partialValues.map((point) => {
    const startString = fromOrdinal(toOrdinal(point.date) - 6);
    const group = slidingValues.filter((item) => item.date >= startString && item.date <= point.date);
    return Math.round(group.reduce((sum, item) => sum + Number(item.value), 0) / group.length);
  });
  assert.deepEqual(partialSliding, partialNaive, `${file}: sliding-window average matches naive reference (partial vs all)`);

  // NF-01：自由文本两条解析分支都必须先识别完整带符号/前导点数值 token，
  // 再交给既有 readNumber 的有限非负校验；不能先截掉小数点或负号。
  const importParser = app(file, clock);
  const parseRows = (text) => importParser.api.parseImportRows(text);
  assert.equal(parseRows("2026-10-03 1500大卡 70kg .5g 2000ml").records[0].protein, 0.5, `${file}: leading-dot decimal must not lose its dot`);
  assert.equal(parseRows("2026-10-03 1500大卡 70kg 0.5g 2000ml").records[0].protein, 0.5, `${file}: full decimal keeps working`);
  assert.equal(parseRows("2026-10-03 +1500大卡 70kg 60g 2000ml").records[0].intake, 1500, `${file}: explicit plus sign keeps the value`);
  for (const negative of [
    "2026-10-03 -1500大卡 70kg 60g 2000ml",
    "2026-10-03 -1500 70kg 60g 2000ml",
    "2026-10-03 1500大卡 -70kg 60g 2000ml",
    "2026-10-03 1500大卡 70kg -.5g 2000ml",
    "2026-10-03 1500大卡 70kg 60g -2000ml",
  ]) {
    const parsed = parseRows(negative);
    assert.deepEqual(parsed.records, [], `${file}: negative token must reject the line (${negative})`);
    assert.ok(parsed.errors.length >= 1, `${file}: negative token must surface an error (${negative})`);
  }
  const csvNegative = parseRows("2026-10-03,-1500,70,60,2000");
  assert.deepEqual(csvNegative.records, [], `${file}: CSV negative intake must be rejected`);
  assert.ok(csvNegative.errors.length >= 1, `${file}: CSV negative intake must surface an error`);
  assert.deepEqual(
    parseRows("2026-10-03,1500,70,,2000").records,
    [{ date: "2026-10-03", intake: 1500, weight: 70, protein: "", water: 2000 }],
    `${file}: CSV empty middle column stays empty and keeps later columns aligned`
  );
  assert.deepEqual(
    parseRows("2026-10-03,0,.5,\"0.7\",0").records,
    [{ date: "2026-10-03", intake: 0, weight: 0.5, protein: 0.7, water: 0 }],
    `${file}: zero, leading-dot decimals and quoted fields survive CSV`
  );
  // Preview→Confirm→存储 哨兵链路：负数被拒后既有记录不变；有效自由文本全链路落库。
  const seedRecords = [{ date: "2026-09-01", intake: 100, weight: "", protein: "", water: "" }];
  const flow = app(file, clock, { dailyDietRecordsV1: JSON.stringify(seedRecords) });
  flow.api.loadRecords();
  const negativePreview = flow.api.parseImportRows("2026-10-03 -1500大卡 70kg 60g 2000ml");
  assert.deepEqual(negativePreview.records, [], `${file}: negative preview yields no records`);
  assert.equal(flow.storage.dailyDietRecordsV1, JSON.stringify(seedRecords), `${file}: rejected import leaves the sentinel record untouched`);
  const okPreview = flow.api.parseImportRows("2026-10-03 1500大卡 70kg .5g 2000ml");
  assert.equal(okPreview.records.length, 1, `${file}: valid free text parses to one record`);
  flow.api.renderImportPreview(okPreview.records);
  await flow.values.get("#confirmImportBtn").listeners.click();
  const savedAfterImport = JSON.parse(flow.storage.dailyDietRecordsV1);
  assert.equal(savedAfterImport.length, 2, `${file}: confirmed import persists both records`);
  assert.equal(savedAfterImport.find((r) => r.date === "2026-10-03").protein, 0.5, `${file}: persisted protein keeps full precision`);

  // F-2：非法整体 token（科学计数法、多小数点）不得被部分截取后落库，
  // 必须整行拒绝、报错并保留旧存储（不增新数字语法）。
  for (const malformed of [
    "2026-10-03 1e3大卡 70kg 60g 2000ml",
    "2026-10-03 1.e3大卡 70kg 60g 2000ml",
    "2026-10-03 1.2.3大卡 70kg 60g 2000ml",
    "2026-10-03 1500大卡 70kg 1e3g 2000ml",
    "2026-10-03 1500 1.2.3 60g 2000ml",
    "2026-10-03 1500大卡 70kg 60g 2E3ml",
  ]) {
    const parsed = parseRows(malformed);
    assert.deepEqual(parsed.records, [], `${file}: malformed whole token must reject the line (${malformed})`);
    assert.ok(parsed.errors.length >= 1, `${file}: malformed whole token must surface an error (${malformed})`);
  }
  const malformedFlow = app(file, clock, { dailyDietRecordsV1: JSON.stringify(seedRecords) });
  malformedFlow.api.loadRecords();
  const malformedPreview = malformedFlow.api.parseImportRows("2026-10-03 1e3大卡 70kg 60g 2000ml");
  assert.deepEqual(malformedPreview.records, [], `${file}: malformed preview yields no records`);
  assert.equal(malformedFlow.storage.dailyDietRecordsV1, JSON.stringify(seedRecords), `${file}: malformed preview leaves the sentinel record untouched`);

  // F-2 返修（第二轮审计）：token 完整性校验后的漏网反例——
  // 1e.3 被.3 部分截取、1e 被截成 1、-+1500 被截成 +1500，
  // 三者都必须整行拒绝、报错，且不得触碰旧存储。
  for (const leaked of [
    "2026-10-03 1e.3大卡 70kg 60g 2000ml",
    "2026-10-03 1e大卡 70kg 60g 2000ml",
    "2026-10-03 -+1500大卡 70kg 60g 2000ml",
  ]) {
    const parsed = parseRows(leaked);
    assert.deepEqual(parsed.records, [], `${file}: partially-extracted illegal token must reject the line (${leaked})`);
    assert.ok(parsed.errors.length >= 1, `${file}: partially-extracted illegal token must surface an error (${leaked})`);
  }
  const leakedFlow = app(file, clock, { dailyDietRecordsV1: JSON.stringify(seedRecords) });
  leakedFlow.api.loadRecords();
  for (const leaked of [
    "2026-10-03 1e.3大卡 70kg 60g 2000ml",
    "2026-10-03 1e大卡 70kg 60g 2000ml",
    "2026-10-03 -+1500大卡 70kg 60g 2000ml",
    "2026-10-03 2x500大卡 70kg 60g 2000ml",
    "2026-10-03 2x+500大卡 70kg 60g 2000ml",
    "2026-10-03 2x.500大卡 70kg 60g 2000ml",
    "2026-10-03 −1500大卡 70kg 60g 2000ml",
    "2026-10-03 －1500大卡 70kg 60g 2000ml",
    "2026-10-03 2×500大卡 70kg 60g 2000ml",
    "2026-10-03 2*500大卡 70kg 60g 2000ml",
    "2026-10-03 −.5g 70kg 60g 2000ml",
    "2026-10-03 －.5大卡 70kg 60g 2000ml",
    "2026-10-03 −+1500大卡 70kg 60g 2000ml",
  ]) {
    const leakedPreview = leakedFlow.api.parseImportRows(leaked);
    assert.deepEqual(leakedPreview.records, [], `${file}: leaked-token preview yields no records (${leaked})`);
  }
  assert.equal(leakedFlow.storage.dailyDietRecordsV1, JSON.stringify(seedRecords), `${file}: leaked-token previews leave the sentinel record untouched`);
  // Preview 不可确认：空预览点击确认后旧存储必须原样保留。
  leakedFlow.api.renderImportPreview([]);
  await leakedFlow.values.get("#confirmImportBtn").listeners.click();
  assert.equal(leakedFlow.storage.dailyDietRecordsV1, JSON.stringify(seedRecords), `${file}: confirming an empty preview leaves the sentinel record untouched`);

  // F-2b（第三轮审计）：数字-字母词法边界。
  // 兼容契约：字母词干/词缀紧贴数字（intake1500 / coffee2000ml / intake:1500）
  // 必须与原始基线一致继续解析；未定义表达式（2x500）不得静默截取为 500。
  assert.deepEqual(
    parseRows("2026-10-03 intake1500 70kg 60g 2000ml").records,
    [{ date: "2026-10-03", intake: 1500, weight: 70, protein: 60, water: 2000 }],
    `${file}: word-stem glued to digits keeps baseline compatibility (intake1500)`
  );
  assert.deepEqual(
    parseRows("2026-10-03 1500大卡 70kg 60g coffee2000ml").records,
    [{ date: "2026-10-03", intake: 1500, weight: 70, protein: 60, water: 2000 }],
    `${file}: word-suffix letters after digits keep baseline compatibility (coffee2000ml)`
  );
  assert.deepEqual(
    parseRows("2026-10-03 intake:1500 70kg 60g 2000ml").records,
    [{ date: "2026-10-03", intake: 1500, weight: 70, protein: 60, water: 2000 }],
    `${file}: label colon form keeps baseline compatibility (intake:1500)`
  );
  const crossed = parseRows("2026-10-03 2x500大卡 70kg 60g 2000ml");
  assert.deepEqual(crossed.records, [], `${file}: digit-letter-digit expression (2x500) must reject the line`);
  assert.ok(crossed.errors.length >= 1, `${file}: digit-letter-digit expression must surface an error`);
  // F-2b 第四轮：字母间隙后以符号/小数点重新开段（2x+500 / 2x.500）
  // 同属未定义表达式，不得静默截取为 500 / 0.5。
  for (const crossedVariant of [
    "2026-10-03 2x+500大卡 70kg 60g 2000ml",
    "2026-10-03 2x.500大卡 70kg 60g 2000ml",
  ]) {
    const parsed = parseRows(crossedVariant);
    assert.deepEqual(parsed.records, [], `${file}: letter-gap then sign/dot expression must reject the line (${crossedVariant})`);
    assert.ok(parsed.errors.length >= 1, `${file}: letter-gap then sign/dot expression must surface an error (${crossedVariant})`);
  }
  // F-2b 第五轮：非 ASCII 类数字符号（Unicode 负号/全角负号/乘号/星号）
  // 紧贴数字时属于同一完整 token 的一部分，不受支持 → 整行拒绝，
  // 不得转成正数（−1500 → 1500）或部分截取（2×500 → 500）。
  for (const nonAscii of [
    "2026-10-03 −1500大卡 70kg 60g 2000ml",
    "2026-10-03 －1500大卡 70kg 60g 2000ml",
    "2026-10-03 2×500大卡 70kg 60g 2000ml",
    "2026-10-03 2*500大卡 70kg 60g 2000ml",
  ]) {
    const parsed = parseRows(nonAscii);
    assert.deepEqual(parsed.records, [], `${file}: non-ASCII numeric symbol glued to digits must reject the line (${nonAscii})`);
    assert.ok(parsed.errors.length >= 1, `${file}: non-ASCII numeric symbol must surface an error (${nonAscii})`);
  }
  // F-2b 第六轮（集中收敛）：系统化矩阵——符号 × 数值形态 × 位置。
  // 非 ASCII 类数字符号以任何位置/组合粘连数值片段（含符号链 −+、
  // 符号+前导点 −.5）都使完整 token 非法，整行拒绝；
  // ASCII 符号保持既有语义（+form 接受、-form 由非负校验拒绝）。
  for (const sym of ["−", "－", "×", "*"]) {
    for (const form of ["1500", "70.5", ".5"]) {
      for (const glued of [`${sym}${form}`, `${form}${sym}`, `${sym}+${form}`]) {
        const parsed = parseRows(`2026-10-03 ${glued}大卡 70kg 60g 2000ml`);
        assert.deepEqual(parsed.records, [], `${file}: unsupported numeric symbol glue must reject the line (${glued})`);
        assert.ok(parsed.errors.length >= 1, `${file}: unsupported numeric symbol glue must surface an error (${glued})`);
      }
    }
  }
  assert.equal(
    parseRows("2026-10-03 +.5大卡 70kg 60g 2000ml").records[0].intake,
    0.5,
    `${file}: ASCII signed leading-dot decimal keeps working (contrast with Unicode minus)`
  );
  assert.equal(
    parseRows("2026-10-03 +70.5大卡 70kg 60g 2000ml").records[0].intake,
    70.5,
    `${file}: ASCII signed decimal keeps working`
  );

  // F-2b 第七轮（NF-03）：除号 ÷ 与斜杠 / 同属类数字符号——
  // 2÷500 / 2/500 不得把 500 部分截取为摄入值，任何位置粘连均整行拒绝。
  for (const sym of ["÷", "/"]) {
    for (const form of ["1500", "70.5", ".5"]) {
      for (const glued of [`${sym}${form}`, `${form}${sym}`, `${sym}+${form}`, `2${sym}${form}`]) {
        const parsed = parseRows(`2026-10-03 ${glued}大卡 70kg 60g 2000ml`);
        assert.deepEqual(parsed.records, [], `${file}: division/slash glue must reject the line (${glued})`);
        assert.ok(parsed.errors.length >= 1, `${file}: division/slash glue must surface an error (${glued})`);
      }
    }
  }
  assert.deepEqual(
    parseRows("2026/10/03 1500大卡 70kg 60g 2000ml").records,
    [{ date: "2026-10-03", intake: 1500, weight: 70, protein: 60, water: 2000 }],
    `${file}: slash-separated date stays compatible (date is stripped before the integrity check)`
  );
  assert.deepEqual(
    parseRows("2026-10-03 12:30 1500大卡 70kg 60g 2000ml").records,
    [{ date: "2026-10-03", intake: 1500, weight: 70, protein: 60, water: 2000 }],
    `${file}: time colon stays compatible (colon is not a numeric glue symbol)`
  );

  for (const freeText of [
    "2026-10-03 1500kcal 70kg 60g 2000ml.",
    "2026-10-03 ate 2eggs 1500kcal 70kg 60g 2000ml",
    "2026-10-03 12:30-13:00 1500kcal 70kg 60g 2000ml",
  ]) {
    assert.deepEqual(parseRows(freeText).records,
      [{ date: "2026-10-03", intake: 1500, weight: 70, protein: 60, water: 2000 }],
      `${file}: ordinary notes, time ranges and sentence punctuation remain valid (${freeText})`);
  }
  for (const malformed of ["1e", "1e.3", "1e3", "2E+3", "1.2.3", "1500.", "1500ml..", "2÷500", "2/500", "2x+500", "−+1500"]) {
    assert.deepEqual(parseRows(`2026-10-03 ${malformed} 70kg 60g 2000ml`).records, [],
      `${file}: malformed numbers cannot be mistaken for sentence punctuation (${malformed})`);
  }

  // Labels retain identity even without units or a weight column.
  for (const input of [
    "摄入 1500 蛋白质 80 饮水 2000",
    "饮水 2000 蛋白质 80 摄入 1500",
    "protein 80g intake 1500kcal water 2000",
  ]) {
    const parsed = parseRows(`2026-10-28 ${input}`);
    assert.deepEqual(parsed.records, [{ date: "2026-10-28", intake: 1500, weight: "", protein: 80, water: 2000 }]);
    assert.equal(parsed.errors.length, 0);
  }
  for (const input of ["摄入 1500 蛋白质 80kg", "摄入 1500 饮水 2000g", "摄入 1500 蛋白质 80 蛋白质 90"]) {
    assert.deepEqual(parseRows(`2026-10-28 ${input}`).records, [], `${file}: conflicting field identity is rejected`);
  }

  // NF-02：SVG 顶/底轴标签必须反映绘图实际采用的扩展上下界，
  // 且精度足以区分两个不同边界（kg 最小留白 0.5）。
  const chartInstance = app(file, clock);
  const makeChart = (valueA, valueB) => chartInstance.api.makeCompactChart(
    [{ date: "2026-10-02" }, { date: "2026-10-03" }],
    [{ index: 0, value: valueA }, { index: 1, value: valueB }],
    [], "#8ec5ff", "#0057d9", "kg"
  );
  const narrowSvg = makeChart(70, 70.1);
  assert.ok(narrowSvg.includes(">70.6<"), `${file}: top label must show the extended upper bound 70.6`);
  assert.ok(narrowSvg.includes(">69.5<"), `${file}: bottom label must show the extended lower bound 69.5`);
  assert.ok(!narrowSvg.includes(">70<") && !narrowSvg.includes(">70.1<"), `${file}: raw min/max must no longer be the edge labels`);
  const flatSvg = makeChart(70, 70);
  assert.ok(flatSvg.includes(">70.5<") && flatSvg.includes(">69.5<"), `${file}: constant series still shows two distinct extended bounds`);
}

console.log("NutriFlow reliability regression tests passed");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
