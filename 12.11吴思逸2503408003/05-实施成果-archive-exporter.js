(function (root, factory) {
  var api = factory(root);
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.CFEnhance = root.CFEnhance || {};
    Object.keys(api).forEach(function (key) {
      root.CFEnhance[key] = api[key];
    });
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";

  var privacy = (typeof module === "object" && module.exports)
    ? require("./05-实施成果-privacy.js")
    : (root.CFEnhance || {});

  function trim(value) {
    return String(value == null ? "" : value).trim();
  }

  function pad(value, width) {
    return String(value).padStart(width, "0");
  }

  function todayCompact() {
    return new Date().toISOString().slice(0, 10).replace(/-/g, "");
  }

  function stringify(value) {
    return JSON.stringify(value, null, 2) + "\n";
  }

  function createSessionManifest(room, date, seq) {
    var safeRoom = trim(room) || "ISAD";
    var safeDate = trim(date) || todayCompact();
    var safeSeq = parseInt(seq, 10) > 0 ? parseInt(seq, 10) : 1;
    var sessionId = safeRoom + "-" + safeDate + "-" + pad(safeSeq, 3);
    var base = "data/classrooms/" + safeRoom + "/" + safeDate + "/" + sessionId + "/";

    return {
      session_id: sessionId,
      room: safeRoom,
      date: safeDate,
      seq: safeSeq,
      base_path: base,
      paths: {
        manifest: base + "manifest.json",
        roster: base + "roster.json",
        attendance: base + "attendance.json",
        danmaku: base + "danmaku.json",
        questions: base + "questions.json",
        answers: base + "answers.json",
        stats: base + "stats.csv"
      },
      schema_version: "1.0",
      privacy: "hash",
      created_at: new Date().toISOString()
    };
  }

  function makeIdempotencyKey(session, category, maxId) {
    var sid = session && session.session_id ? session.session_id : "";
    var name = trim(category);
    if (!sid || !name) throw new Error("缺少归档幂等参数");
    var largest = parseInt(maxId, 10) > 0 ? parseInt(maxId, 10) : 0;
    return {
      session_id: sid,
      category: name,
      max_id: largest,
      key: sid + "|" + name + "|" + largest
    };
  }

  function pseudonym(value, mode) {
    if (typeof privacy.pseudonymizeStudentId === "function") {
      return privacy.pseudonymizeStudentId(value, mode);
    }
    return String(value == null ? "" : value);
  }

  function maxIdOf(rows) {
    if (!Array.isArray(rows)) return 0;
    return rows.reduce(function (max, row) {
      var id = parseInt(row && row.id, 10);
      return id > max ? id : max;
    }, 0);
  }

  function buildArchiveBundle(session, data) {
    var s = session || createSessionManifest();
    var source = data || {};
    var mode = trim(source.privacy_mode || s.privacy || "hash");
    var rosterRows = Array.isArray(source.roster) ? source.roster : [];
    var attendanceRows = Array.isArray(source.attendance) ? source.attendance : [];
    var danmakuRows = Array.isArray(source.danmaku) ? source.danmaku : [];
    var questionRows = Array.isArray(source.questions) ? source.questions : [];
    var answerRows = Array.isArray(source.answers) ? source.answers : [];
    var statsRows = Array.isArray(source.stats) ? source.stats : [];

    var roster = rosterRows.map(function (row, index) {
      var sid = row.学号 !== undefined ? row.学号 : row.student_id;
      var masked = pseudonym(sid, mode);
      return {
        sequence: row.序号 !== undefined ? row.序号 : index + 1,
        student_id: masked,
        display_name: "学生-" + String(masked).replace(/[^a-zA-Z0-9]/g, "").slice(0, 6),
        major: row.专业 !== undefined ? row.专业 : (row.major || "未填写"),
        status: row.状态 !== undefined ? row.状态 : (row.status || "正常"),
        remark: row.备注 !== undefined ? row.备注 : (row.remark || ""),
        line: row.line !== undefined ? row.line : index + 1
      };
    });

    var attendance = attendanceRows.map(function (row) {
      return {
        student_id: pseudonym(row.student_id || row.学号, mode),
        status: row.status || row.状态 || "正常",
        remark: row.remark || row.备注 || "",
        updated_at: row.updated_at || new Date().toISOString()
      };
    });

    var answers = answerRows.map(function (row) {
      return {
        id: row.id || "",
        question_id: row.question_id || "",
        student_id: pseudonym(row.student_id || row.display_name, mode),
        choice: row.choice,
        created_at: row.created_at || ""
      };
    });

    var idempotency = {
      roster: makeIdempotencyKey(s, "roster", rosterRows.length),
      attendance: makeIdempotencyKey(s, "attendance", attendanceRows.length),
      danmaku: makeIdempotencyKey(s, "danmaku", maxIdOf(danmakuRows)),
      questions: makeIdempotencyKey(s, "questions", maxIdOf(questionRows)),
      answers: makeIdempotencyKey(s, "answers", maxIdOf(answerRows))
    };

    var manifest = {
      session_id: s.session_id,
      room: s.room,
      date: s.date,
      schema_version: s.schema_version,
      privacy: mode,
      generated_at: new Date().toISOString(),
      contains_pat: false,
      counts: {
        roster: roster.length,
        attendance: attendance.length,
        danmaku: danmakuRows.length,
        questions: questionRows.length,
        answers: answers.length,
        stats: statsRows.length
      },
      idempotency: idempotency,
      files: Object.keys(s.paths).map(function (key) { return s.paths[key]; })
    };

    return [
      { path: s.paths.manifest, content: stringify(manifest), mime: "application/json" },
      { path: s.paths.roster, content: stringify(roster), mime: "application/json" },
      { path: s.paths.attendance, content: stringify(attendance), mime: "application/json" },
      { path: s.paths.danmaku, content: stringify(danmakuRows), mime: "application/json" },
      { path: s.paths.questions, content: stringify(questionRows), mime: "application/json" },
      { path: s.paths.answers, content: stringify(answers), mime: "application/json" },
      { path: s.paths.stats, content: statsRows.join("") || "", mime: "text/csv" }
    ];
  }

  function handleArchiveFailure(error) {
    var err = error || {};
    var status = err.status !== undefined ? String(err.status) : "";
    var message = trim(err.message || String(err));

    if (status === "401") {
      return { category: "auth", message: "令牌无效或已过期，请重新输入 PAT", retryable: true };
    }
    if (status === "403") {
      return { category: "permission", message: "权限不足或请求过于频繁，请检查仓库权限", retryable: true };
    }
    if (status === "409") {
      return { category: "conflict", message: "文件冲突，请拉取最新 SHA 后重试", retryable: true };
    }
    if (status === "429") {
      return { category: "rate_limit", message: "请求过于频繁，请稍后重试", retryable: true };
    }
    if (/fetch|network|Failed|timeout/i.test(message)) {
      return { category: "network", message: "网络请求失败，请检查网络后重试", retryable: true };
    }
    return {
      category: "unknown",
      message: "归档失败：" + (message || "未知错误"),
      retryable: false
    };
  }

  function downloadText(filename, text, mime) {
    if (typeof document === "undefined" || typeof URL.createObjectURL !== "function") return false;
    var blob = new Blob([text], { type: mime || "text/plain;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
    return true;
  }

  return {
    createSessionManifest: createSessionManifest,
    makeIdempotencyKey: makeIdempotencyKey,
    buildArchiveBundle: buildArchiveBundle,
    handleArchiveFailure: handleArchiveFailure,
    downloadText: downloadText
  };
});
