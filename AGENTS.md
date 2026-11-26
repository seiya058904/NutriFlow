# Repository Guidelines

## 双入口与存储硬约束
- 零依赖中文单文件 HTML 工具（无 `package.json`/构建/lint）：`NutriFlow.html` 为无种子发布入口（生产功能以此为准）；`index.html` 仅允许保留演示种子与 PWA（`manifest.json`/`sw.js`）差异，其余逻辑必须同步两份 HTML。
- **持久化事务红线**：严禁修改 `dailyDietRecordsV1`、`dailyDietTargetsV1`、`dailyDietThemeV1` 键名/格式。写/覆盖/导入/删除须保持事务性（失败不渲染为已保存）；导入批内重复日期整批拒绝，覆盖既有日期允许；二次不同损坏值归档到 `dailyDietRecordsV1CorruptBackupV2`；完整恢复先写 `dailyDietRestoreJournalV1` 日志，失败回滚，未完日志进入恢复待处理态阻止新写入。
- CSV/TSV 及含逗号/制表符文本由 `parseImportColumns` 按固定列（日期/摄入/体重/蛋白质/饮水）解析，保留空单元格并区分空值与 `0`；不改变 `readNumber` 有限非负约束。用户输入/导入进 DOM 禁不安全 `innerHTML` 拼接。

## 验证命令
```powershell
node test-reliability.js && node test-parity.js && node check-html-syntax.js && node check-repo-structure.js
python tests/browser-regressions.py   # 独立本机 HTTP 来源验证双入口；不混同 file:// 与 HTTP/PWA 结果
```
- 涉日期、导入、图表或持久化须核空数据、跨月/跨年、写入失败与双入口一致；不引入框架/依赖/后端/遥测。

## 视觉与移动端不变量
- iOS 单层设计系统：`<style>` 按 tokens → base → layout → components → motion → responsive 组织，唯一一处 `:root` / `[data-theme="dark"]`（禁末尾追加覆盖层）；复用现有 CSS/SVG `--chart-*` 与 `--chart-point-core` 令牌，禁硬编码颜色。
- 图表 viewBox 由 `chartViewportWidth()` 跨档位（380 / 760）重绘；`≤620px`（因桌面 headless Chrome 最小窗宽/DPI 限制合并移动断点，须用真实视口仿真验证）显示 `#tabBar`/`#compactBar` 仅做导航，所有区块常驻 DOM；动效用 `--ease-ios`/`--ease-spring` 并受 `prefers-reduced-motion` 约束。
- 日历 `today` class 渲染时动态取当天并在 `visibilitychange`/`pageshow` 跨午夜同步，禁启动长期缓存。

## 安全与授权
- 禁提交凭据、浏览器数据、缓存或临时文件；提交、推送、部署、发布、依赖安装、全仓格式化及生产/数据完整性变更须获明确授权。
