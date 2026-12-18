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

  var MAX_COLUMNS = 12;
  var HEADER_PATTERN = /学号|姓名|专业|序号|student|name|major|^id$|^sno$|^no\.?$/i;

  function trim(value) {
    return String(value == null ? "" : value).trim();
  }

  function detectDelimiter(line) {
    var candidate = ["\t", ",", ";"];
    var best = "\t";
    var bestCount = -1;
    candidate.forEach(function (delimiter) {
      var count = 0;
      var quoted = false;
      for (var i = 0; i < line.length; i++) {
        var ch = line.charAt(i);
        if (ch === '"') {
          if (quoted && line.charAt(i + 1) === '"') {
            i++;
          } else {
            quoted = !quoted;
          }
        } else if (!quoted && ch === delimiter) {
          count++;
        }
      }
      if (count > bestCount) {
        bestCount = count;
        best = delimiter;
      }
    });
    return best;
  }

  function splitLine(line, delimiter) {
    var cells = [];
    var cell = "";
    var quoted = false;
    for (var i = 0; i < line.length; i++) {
      var ch = line.charAt(i);
      if (ch === '"') {
        if (quoted && line.charAt(i + 1) === '"') {
          cell += '"';
          i++;
        } else {
          quoted = !quoted;
        }
      } else if (!quoted && ch === delimiter) {
        cells.push(trim(cell));
        cell = "";
      } else {
        cell += ch;
      }
    }
    cells.push(trim(cell));
    return cells;
  }

  function normalizeStudentId(raw) {
    var value = trim(raw);
    if (!/^\d{8,12}$/.test(value)) {
      return { valid: false, value: value, reason: "INVALID_ID_FORMAT" };
    }
    return { valid: true, value: value, reason: "" };
  }

  function fillDefaultMajor(value) {
    return trim(value) === "" ? "未填写" : trim(value);
  }

  function normalizeJsonRecords(data) {
    var list = data;
    if (!Array.isArray(list) && data && typeof data === "object") {
      list = data.学生 || data.students || data.rows || data.records || [];
    }
    if (!Array.isArray(list)) return [];

    var aliases = {
      序号: ["序号", "index", "no", "No", "编号"],
      学号: ["学号", "studentId", "student_id", "id", "ID", "sno", "no", "No"],
      姓名: ["姓名", "name", "Name", "名字"],
      专业: ["专业", "major", "Major", "院系"],
      状态: ["状态", "status", "Status", "考勤"],
      备注: ["备注", "remark", "note", "说明"]
    };

    return list.map(function (item) {
      var row = {};
      Object.keys(aliases).forEach(function (standardKey) {
        for (var i = 0; i < aliases[standardKey].length; i++) {
          var alias = aliases[standardKey][i];
          if (item[alias] !== undefined) {
            row[standardKey] = item[alias];
            break;
          }
        }
        if (row[standardKey] === undefined) row[standardKey] = "";
      });
      return row;
    });
  }

  function parseRosterTextSafe(text) {
    var source = String(text == null ? "" : text);
    if (!source.trim()) {
      return { header: [], rows: [], hasHeader: false, delimiter: "", issues: [] };
    }

    var issues = [];
    var first = source.trim().charAt(0);

    if (first === "[" || first === "{") {
      var data;
      try {
        data = JSON.parse(source);
      } catch (error) {
        issues.push({ line: 1, field: "JSON", reason: "JSON_PARSE_FAILED", level: "error", value: error.message });
        return { header: [], rows: [], hasHeader: true, delimiter: "", issues: issues };
      }
      var records = normalizeJsonRecords(data);
      if (!records.length) {
        issues.push({ line: 1, field: "JSON", reason: "NO_STUDENT_RECORDS", level: "error", value: "" });
      }
      var keys = ["序号", "学号", "姓名", "专业", "状态", "备注"];
      return {
        header: keys,
        rows: records.map(function (record) {
          return keys.map(function (key) { return trim(record[key]); });
        }),
        hasHeader: true,
        delimiter: "",
        issues: issues
      };
    }

    var lines = source.split(/\r?\n/).filter(function (line) { return line.trim() !== ""; });
    var delimiter = detectDelimiter(lines[0] || "");
    var matrix = lines.map(function (line) { return splitLine(line, delimiter); });
    var width = 0;
    matrix.forEach(function (row) { if (row.length > width) width = row.length; });

    if (width > MAX_COLUMNS) {
      issues.push({
        line: 1,
        field: "COLUMN",
        reason: "COLUMNS_TRUNCATED",
        level: "warning",
        value: width + " -> " + MAX_COLUMNS
      });
      width = MAX_COLUMNS;
    }

    var hasHeader = matrix.length > 0 && matrix[0].some(function (cell) {
      return HEADER_PATTERN.test(cell);
    });
    var header = [];
    var rows = [];

    if (hasHeader) {
      header = matrix[0].slice(0, width);
      rows = matrix.slice(1);
    } else {
      for (var i = 1; i <= width; i++) header.push("列" + i);
      rows = matrix;
    }

    rows = rows.map(function (row) {
      var padded = row.slice(0, width);
      while (padded.length < width) padded.push("");
      return padded;
    });

    return {
      header: header,
      rows: rows,
      hasHeader: hasHeader,
      delimiter: delimiter,
      issues: issues
    };
  }

  function guessMapping(parsed) {
    var mapping = {};
    if (!parsed || !parsed.header) return mapping;

    var patterns = {
      学号: /学号|student\s*id|^id$|^sno$|^no\./i,
      姓名: /姓名|名字|^name$/i,
      专业: /专业|major|院系/i,
      状态: /状态|考勤|status/i,
      备注: /备注|说明|note|remark/i,
      序号: /序号|^no\.?$|编号|index|序/i
    };

    Object.keys(patterns).forEach(function (key) {
      for (var i = 0; i < parsed.header.length; i++) {
        if (mapping[key] === undefined && patterns[key].test(trim(parsed.header[i]))) {
          mapping[key] = i;
        }
      }
    });

    if (!parsed.hasHeader) {
      if (parsed.header.length >= 4) {
        mapping.序号 = 0;
        mapping.学号 = 1;
        mapping.姓名 = 2;
        mapping.专业 = 3;
      } else if (parsed.header.length === 3) {
        mapping.学号 = 0;
        mapping.姓名 = 1;
        mapping.专业 = 2;
      } else if (parsed.header.length === 2) {
        mapping.学号 = 0;
        mapping.姓名 = 1;
      }
    }
    return mapping;
  }

  function validateRosterRows(parsed, mapping) {
    var result = {
      accepted: [],
      skipped: [],
      issues: [],
      summary: { success: 0, skipped: 0, warnings: 0 }
    };
    if (!parsed || !parsed.rows) return result;

    var selectedMapping = mapping || guessMapping(parsed);
    if (selectedMapping.学号 === undefined && selectedMapping.姓名 === undefined) {
      result.issues.push({
        line: 0,
        field: "MAPPING",
        reason: "NO_IDENTITY_COLUMN",
        level: "error",
        value: ""
      });
      result.skipped = parsed.rows.slice();
      result.summary.skipped = parsed.rows.length;
      return result;
    }

    var seen = {};
    parsed.issues.forEach(function (issue) {
      result.issues.push(issue);
      if (issue.level === "warning") result.summary.warnings++;
    });

    parsed.rows.forEach(function (row, index) {
      var line = parsed.hasHeader ? index + 2 : index + 1;
      var sid = selectedMapping.学号 !== undefined ? trim(row[selectedMapping.学号]) : "";
      var name = selectedMapping.姓名 !== undefined ? trim(row[selectedMapping.姓名]) : "";

      if (!sid && !name) {
        result.skipped.push(row);
        result.summary.skipped++;
        result.issues.push({ line: line, field: "ROW", reason: "EMPTY_ROW", level: "error", value: "" });
        return;
      }

      var normalized = normalizeStudentId(sid);
      if (!normalized.valid) {
        result.skipped.push(row);
        result.summary.skipped++;
        result.issues.push({
          line: line,
          field: "学号",
          reason: normalized.reason,
          level: "error",
          value: sid
        });
        return;
      }

      if (seen[normalized.value]) {
        result.skipped.push(row);
        result.summary.skipped++;
        result.issues.push({
          line: line,
          field: "学号",
          reason: "DUPLICATE_ID",
          level: "error",
          value: sid,
          relatedLine: seen[normalized.value]
        });
        return;
      }
      seen[normalized.value] = line;

      var major = selectedMapping.专业 !== undefined ? trim(row[selectedMapping.专业]) : "";
      if (major === "") {
        major = fillDefaultMajor(major);
        result.issues.push({
          line: line,
          field: "专业",
          reason: "MISSING_MAJOR",
          level: "warning",
          value: ""
        });
        result.summary.warnings++;
      }

      result.accepted.push({
        序号: result.accepted.length + 1,
        学号: normalized.value,
        姓名: name || "未填写",
        专业: major,
        状态: "正常",
        备注: "",
        line: line
      });
      result.summary.success++;
    });

    return result;
  }

  function renderImportSummary(result) {
    if (!result || !result.summary) return "成功 0 行 / 跳过 0 行";
    var s = result.summary;
    return "成功 " + s.success + " 行 / 跳过 " + s.skipped + " 行（提示 " + s.warnings + " 项）";
  }

  return {
    MAX_COLUMNS: MAX_COLUMNS,
    parseRosterTextSafe: parseRosterTextSafe,
    guessMapping: guessMapping,
    normalizeStudentId: normalizeStudentId,
    fillDefaultMajor: fillDefaultMajor,
    validateRosterRows: validateRosterRows,
    renderImportSummary: renderImportSummary
  };
});
