(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.CFEnhance = root.CFEnhance || {};
    Object.keys(api).forEach(function (key) {
      root.CFEnhance[key] = api[key];
    });
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var OPTIONS = ["A", "B", "C", "D"];

  function trim(value) {
    return String(value == null ? "" : value).trim();
  }

  function round1(value) {
    return Math.round(value * 10) / 10;
  }

  function dedupeAnswers(rows, identityKey) {
    var result = { uniqueRows: [], duplicates: [] };
    if (!Array.isArray(rows)) return result;

    var keyName = trim(identityKey) || "display_name";
    var seen = {};

    rows.forEach(function (row, index) {
      var questionId = row && row.question_id !== undefined ? row.question_id : "";
      var identity = row && row[keyName] !== undefined ? trim(row[keyName]) : "";
      var key = String(questionId) + "::" + identity;

      if (!identity) {
        result.duplicates.push({
          row: row,
          index: index,
          reason: "EMPTY_IDENTITY"
        });
        return;
      }
      if (seen[key]) {
        result.duplicates.push({
          row: row,
          index: index,
          reason: "DUPLICATE_ANSWER",
          keptIndex: seen[key]
        });
        return;
      }
      seen[key] = index;
      result.uniqueRows.push(row);
    });

    return result;
  }

  function findQuestionMeta(questionMeta, questionId) {
    if (Array.isArray(questionMeta)) {
      for (var i = 0; i < questionMeta.length; i++) {
        if (String(questionMeta[i].question_id) === String(questionId)) return questionMeta[i];
      }
      return {};
    }
    return questionMeta || {};
  }

  function computeStats(answers, questionMeta) {
    var rows = Array.isArray(answers) ? answers : [];
    var meta = findQuestionMeta(questionMeta, rows.length ? rows[0].question_id : "");
    var counts = [0, 0, 0, 0];
    var total = rows.length;

    rows.forEach(function (row) {
      var choice = parseInt(row && row.choice, 10);
      if (!isNaN(choice) && choice >= 0 && choice < 4) counts[choice]++;
    });

    var ratios = counts.map(function (count) {
      return total === 0 ? 0 : round1(count * 100 / total);
    });

    var correctIndex = parseInt(meta.correct_index, 10);
    var validCorrectIndex = !isNaN(correctIndex) && correctIndex >= 0 && correctIndex < 4;
    var correctRate = total === 0 || !validCorrectIndex ? null : round1(counts[correctIndex] * 100 / total);

    return {
      question_id: meta.question_id !== undefined ? meta.question_id : "",
      counts: counts,
      ratios: ratios,
      correctRate: correctRate,
      total: total,
      empty: total === 0,
      correct_index: validCorrectIndex ? correctIndex : null,
      suggestions: correctRate !== null && correctRate < 60 ? ["建议复讲：正确率低于 60%"] : []
    };
  }

  function csvCell(value) {
    var text = String(value == null ? "" : value);
    if (/[",\r\n]/.test(text)) {
      return '"' + text.replace(/"/g, '""') + '"';
    }
    return text;
  }

  function exportStatsCsv(stats) {
    var s = stats || {};
    var questionId = s.question_id === undefined ? "" : s.question_id;
    var counts = s.counts || [0, 0, 0, 0];
    var ratios = s.ratios || [0, 0, 0, 0];
    var correctRate = s.correctRate === null || s.correctRate === undefined ? "" : s.correctRate + "%";
    var lines = ["question_id,option,count,ratio,correct_rate"];

    OPTIONS.forEach(function (option, index) {
      lines.push([
        questionId,
        option,
        counts[index] || 0,
        (ratios[index] || 0) + "%",
        correctRate
      ].map(csvCell).join(","));
    });

    lines.push([
      questionId,
      "TOTAL",
      s.total || 0,
      s.empty ? "0%" : "100%",
      correctRate
    ].map(csvCell).join(","));

    return lines.join("\r\n") + "\r\n";
  }

  function buildLearningReport(statsArray) {
    var list = Array.isArray(statsArray) ? statsArray : [];
    var suggestions = [];
    list.forEach(function (stats) {
      (stats && stats.suggestions ? stats.suggestions : []).forEach(function (item) {
        suggestions.push("题目 " + (stats.question_id || "") + "：" + item);
      });
    });
    return {
      csv: list.map(exportStatsCsv).join("\r\n"),
      suggestions: suggestions
    };
  }

  return {
    OPTIONS: OPTIONS,
    dedupeAnswers: dedupeAnswers,
    computeStats: computeStats,
    exportStatsCsv: exportStatsCsv,
    buildLearningReport: buildLearningReport
  };
});
