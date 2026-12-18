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

  function trim(value) {
    return String(value == null ? "" : value).trim();
  }

  // 同步、确定性的演示哈希。生产环境应替换为服务端加盐哈希。
  function hashText(text) {
    var value = trim(text);
    var hash = 0x811c9dc5;
    for (var i = 0; i < value.length; i++) {
      hash ^= value.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash.toString(16).padStart(8, "0");
  }

  function pseudonymizeStudentId(studentId, mode) {
    var sid = trim(studentId);
    var selected = trim(mode) || "hash";

    if (selected === "raw") return sid;
    if (selected === "last4") {
      var digits = sid.replace(/\D/g, "");
      return digits.length >= 4 ? "****" + digits.slice(-4) : "****";
    }

    var digest = hashText(sid || "unknown");
    if (selected === "alias") return "S-" + digest.slice(0, 6).toUpperCase();
    return "sid_" + digest;
  }

  return {
    hashText: hashText,
    pseudonymizeStudentId: pseudonymizeStudentId
  };
});
