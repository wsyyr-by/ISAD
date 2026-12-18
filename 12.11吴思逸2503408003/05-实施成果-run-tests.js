"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const root = path.resolve(__dirname, "..");
const jsDir = path.join(root, "js");
const modules = ["05-实施成果-privacy.js", "05-实施成果-roster-validation.js", "05-实施成果-stats-enhancer.js", "05-实施成果-archive-exporter.js"];

modules.forEach((name) => {
  execFileSync(process.execPath, ["--check", path.join(jsDir, name)], { stdio: "pipe" });
});
console.log("PASS  node --check：4 个源文件语法检查通过");

const html = fs.readFileSync(path.join(root, "05-实施成果-index.html"), "utf8");
modules.forEach((name) => {
  assert(html.includes("js/" + name), "05-实施成果-index.html 缺少脚本引用：" + name);
});
console.log("PASS  05-实施成果-index.html 已引用全部运行时模块");

const privacy = require(path.join(jsDir, "05-实施成果-privacy.js"));
assert.strictEqual(privacy.pseudonymizeStudentId("20231234567", "last4"), "****4567");
assert(privacy.pseudonymizeStudentId("20231234567", "alias").startsWith("S-"));
assert(privacy.pseudonymizeStudentId("20231234567", "hash").startsWith("sid_"));
assert.strictEqual(privacy.pseudonymizeStudentId("20231234567", "raw"), "20231234567");
console.log("PASS  TC-20 / 隐私模式：last4、alias、hash、raw 均可用");

const roster = require(path.join(jsDir, "05-实施成果-roster-validation.js"));
const sample =
  "学号\t姓名\t专业\n" +
  "20231234567\t张三\t信息资源管理\n" +
  "20231234567\t张三\t信息资源管理\n" +
  "12345\t李四\t档案学\n" +
  "20239876543\t王五\t\n" +
  "20237776655\t赵六\t图书馆学";

const parsed = roster.parseRosterTextSafe(sample);
const result = roster.validateRosterRows(parsed, roster.guessMapping(parsed));
assert.strictEqual(result.summary.success, 3);
assert.strictEqual(result.summary.skipped, 2);
assert.strictEqual(result.summary.warnings, 1);
assert(result.issues.some((issue) => issue.reason === "DUPLICATE_ID" && issue.line === 3 && issue.relatedLine === 2));
assert(result.issues.some((issue) => issue.reason === "INVALID_ID_FORMAT" && issue.line === 4));
assert(result.issues.some((issue) => issue.reason === "MISSING_MAJOR" && issue.line === 5));
assert.strictEqual(result.accepted[1].专业, "未填写");
assert(roster.renderImportSummary(result).includes("成功 3 行 / 跳过 2 行"));
console.log("PASS  TC-01～TC-05 / 名单校验：重复、非法、缺省、汇总均通过");

const stats = require(path.join(jsDir, "05-实施成果-stats-enhancer.js"));
const answers = [
  { id: 1, question_id: 101, display_name: "S-1", choice: 0 },
  { id: 2, question_id: 101, display_name: "S-2", choice: 1 },
  { id: 3, question_id: 101, display_name: "S-3", choice: 1 },
  { id: 4, question_id: 101, display_name: "S-4", choice: 1 },
  { id: 5, question_id: 101, display_name: "S-2", choice: 0 }
];
const deduped = stats.dedupeAnswers(answers, "display_name");
assert.strictEqual(deduped.uniqueRows.length, 4);
assert.strictEqual(deduped.duplicates.length, 1);
assert.strictEqual(deduped.duplicates[0].reason, "DUPLICATE_ANSWER");

const computed = stats.computeStats(deduped.uniqueRows, { question_id: 101, correct_index: 1 });
assert.deepStrictEqual(computed.counts, [1, 3, 0, 0]);
assert.deepStrictEqual(computed.ratios, [25, 75, 0, 0]);
assert.strictEqual(computed.correctRate, 75);
assert.strictEqual(computed.empty, false);

const csv = stats.exportStatsCsv(computed);
assert(csv.includes("question_id,option,count,ratio,correct_rate"));
assert(csv.includes("101,A,1,25%,75%"));
assert(csv.includes("101,TOTAL,4,100%,75%"));

const emptyStats = stats.computeStats([], { question_id: 101, correct_index: 1 });
assert.strictEqual(emptyStats.empty, true);
assert.strictEqual(emptyStats.correctRate, null);
assert(stats.exportStatsCsv(emptyStats).includes("101,TOTAL,0,0%,"));
console.log("PASS  TC-12／TC-14～TC-15／TC-21：去重、统计、CSV、空状态均通过");

const report = stats.buildLearningReport([
  stats.computeStats([{ question_id: 102, display_name: "S-1", choice: 0 }], { question_id: 102, correct_index: 1 })
]);
assert(report.suggestions.length > 0);
console.log("PASS  TC-27 / 学情提示：正确率低于 60% 时给出建议");

const archive = require(path.join(jsDir, "05-实施成果-archive-exporter.js"));
const session = archive.createSessionManifest("ISAD", "20261211", 1);
assert.strictEqual(session.session_id, "ISAD-20261211-001");
assert.strictEqual(
  session.base_path,
  "data/classrooms/ISAD/20261211/ISAD-20261211-001/"
);

const bundle = archive.buildArchiveBundle(session, {
  privacy_mode: "hash",
  roster: result.accepted,
  attendance: [{ student_id: "20231234567", status: "请假", remark: "测试" }],
  danmaku: [{ id: 9, content: "测试弹幕" }],
  questions: [{ id: 101, question_id: 101, stem: "测试题" }],
  answers: deduped.uniqueRows,
  stats: [csv]
});
assert.strictEqual(bundle.length, 7);
assert.strictEqual(bundle[0].path, session.paths.manifest);
const manifest = JSON.parse(bundle[0].content);
const rosterFile = JSON.parse(bundle[1].content);
assert.strictEqual(manifest.contains_pat, false);
assert.strictEqual(manifest.counts.roster, 3);
assert(rosterFile[0].student_id.startsWith("sid_"));
assert.strictEqual(manifest.idempotency.danmaku.max_id, 9);

assert.throws(() => archive.makeIdempotencyKey(session, ""), /缺少归档幂等参数/);
assert.strictEqual(archive.handleArchiveFailure({ status: 409 }).category, "conflict");
assert.strictEqual(archive.handleArchiveFailure({ message: "Failed to fetch" }).category, "network");
console.log("PASS  TC-07～TC-10／TC-19／TC-22：会话清单、六类归档、幂等键与失败分类均通过");

console.log("\n全部测试通过：0 失败");
