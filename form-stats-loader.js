/**
 * SAFE CHOICE — Google Form / Google Sheets Live Data Loader
 * Tách biệt logic lấy & xử lý dữ liệu khỏi file HTML chính.
 * Hỗ trợ:
 *  - Đọc trực tiếp link Google Sheets xuất bản CSV (.pub?output=csv)
 *  - Tự động tính: tổng lượt khảo sát, phân bổ Khối 10/11/12, điểm trung bình Likert (1-5),
 *    tỷ lệ % chọn phương án an toàn (A) ở Tình huống 1, 2, 3 và từng tình huống riêng lẻ
 *  - Phát sự kiện 'safechoice:stats-loaded' để giao diện (DOM / Chart) tự cập nhật linh hoạt
 */

(function () {
  const DEFAULT_CSV_URL =
    "https://docs.google.com/spreadsheets/d/e/2PACX-1vRD-k7pOp9bvZOKg-lfRH56_QC1RLX10slE39EHnUUDBd13kt1jNChJVQ6Z5431l2_vXW95HGLSHMMR/pub?output=csv";

  /**
   * Bộ phân tích CSV chuẩn RFC 4180:
   * Xử lý đúng dấu phẩy, xuống dòng và dấu ngoặc kép lồng nhau trong câu trả lời Google Form.
   */
  function parseCSV(text) {
    const rows = [];
    let row = [];
    let cell = "";
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
      const char = text[i];
      const nextChar = text[i + 1];

      if (char === '"' && inQuotes && nextChar === '"') {
        cell += '"';
        i++;
      } else if (char === '"') {
        inQuotes = !inQuotes;
      } else if (char === "," && !inQuotes) {
        row.push(cell.trim());
        cell = "";
      } else if ((char === "\n" || char === "\r") && !inQuotes) {
        if (char === "\r" && nextChar === "\n") i++;
        row.push(cell.trim());
        if (row.some((c) => c !== "")) rows.push(row);
        row = [];
        cell = "";
      } else {
        cell += char;
      }
    }

    if (cell !== "" || row.length > 0) {
      row.push(cell.trim());
      rows.push(row);
    }
    return rows;
  }

  /**
   * Tính toán toàn bộ chỉ số thống kê từ mảng các dòng dữ liệu khảo sát.
   */
  function computeStatistics(dataRows, options = {}) {
    const excludeTestRows = options.excludeTestRows !== false;
    const filtered = excludeTestRows
      ? dataRows.filter((r) => String(r[2] || "").trim().toLowerCase() !== "hdhd")
      : dataRows;

    const total = filtered.length;
    const grades = { 10: 0, 11: 0, 12: 0, other: 0 };
    const scenarioSafe = { s1: 0, s2: 0, s3: 0 };
    const scenarioChoiceCounts = {
      s1: { A: 0, B: 0, C: 0, D: 0 },
      s2: { A: 0, B: 0, C: 0, D: 0 },
      s3: { A: 0, B: 0, C: 0, D: 0 },
    };

    let likertSum = 0;
    let likertCount = 0;

    filtered.forEach((r) => {
      // Cột 1: Khối
      const gradeRaw = String(r[1] || "").trim();
      if (gradeRaw === "10") grades[10]++;
      else if (gradeRaw === "11") grades[11]++;
      else if (gradeRaw === "12") grades[12]++;
      else grades.other++;

      // Cột 3 -> 14: 12 câu hỏi thang đo Likert 1-5
      for (let c = 3; c <= 14; c++) {
        const val = parseFloat(String(r[c] || "").replace(",", "."));
        if (!Number.isNaN(val) && val >= 1 && val <= 5) {
          likertSum += val;
          likertCount++;
        }
      }

      // Cột 15 (Tình huống 1), Cột 17 (Tình huống 2), Cột 18 (Tình huống 3)
      const c1 = String(r[15] || "").trim();
      const c2 = String(r[17] || "").trim();
      const c3 = String(r[18] || "").trim();

      const key1 = c1.charAt(0).toUpperCase();
      const key2 = c2.charAt(0).toUpperCase();
      const key3 = c3.charAt(0).toUpperCase();

      if (scenarioChoiceCounts.s1[key1] !== undefined) scenarioChoiceCounts.s1[key1]++;
      if (scenarioChoiceCounts.s2[key2] !== undefined) scenarioChoiceCounts.s2[key2]++;
      if (scenarioChoiceCounts.s3[key3] !== undefined) scenarioChoiceCounts.s3[key3]++;

      if (c1.startsWith("A.")) scenarioSafe.s1++;
      if (c2.startsWith("A.")) scenarioSafe.s2++;
      if (c3.startsWith("A.")) scenarioSafe.s3++;
    });

    const pct = (count, denom) => (denom > 0 ? Math.round((count / denom) * 100) : 0);

    const s1Rate = pct(scenarioSafe.s1, total);
    const s2Rate = pct(scenarioSafe.s2, total);
    const s3Rate = pct(scenarioSafe.s3, total);
    const overallSafeRate = pct(
      scenarioSafe.s1 + scenarioSafe.s2 + scenarioSafe.s3,
      total * 3
    );
    const likertAvg = likertCount > 0 ? Number((likertSum / likertCount).toFixed(2)) : 0;

    return {
      total,
      grades,
      likertAvg,
      likertCount,
      safeRates: {
        s1: s1Rate,
        s2: s2Rate,
        s3: s3Rate,
        overall: overallSafeRate,
      },
      safeCounts: scenarioSafe,
      scenarioChoiceCounts,
      rawRows: filtered,
    };
  }

  /**
   * Tự động điền dữ liệu vào các phần tử HTML nếu tồn tại trên trang.
   */
  function renderToDOM(stats) {
    const setText = (id, text) => {
      const el = document.getElementById(id);
      if (el) el.textContent = text;
    };

    setText("stat-total", `${stats.total} học sinh`);
    setText(
      "stat-grades",
      `Khối 10: ${stats.grades[10]} | Khối 11: ${stats.grades[11]} | Khối 12: ${stats.grades[12]}`
    );
    setText("stat-safe-rate", `${stats.safeRates.overall}%`);
    setText(
      "stat-scenarios",
      `TH1: ${stats.safeRates.s1}% • TH2: ${stats.safeRates.s2}% • TH3: ${stats.safeRates.s3}%`
    );
    setText("stat-likert-avg", `${stats.likertAvg.toFixed(2)} / 5.0`);
  }

  /**
   * Hàm chính tải CSV từ Google Sheets, tính thống kê và cập nhật giao diện.
   */
  async function loadSafeChoiceFormStats(customCsvUrl, options = {}) {
    const baseUrl = customCsvUrl || window.SAFE_CHOICE_CSV_URL || DEFAULT_CSV_URL;
    const separator = baseUrl.includes("?") ? "&" : "?";
    const requestUrl = `${baseUrl}${separator}_t=${Date.now()}`;

    try {
      const response = await fetch(requestUrl, { cache: "no-store" });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const csvText = await response.text();
      const rows = parseCSV(csvText);
      const dataRows = rows.length > 1 ? rows.slice(1) : [];
      const stats = computeStatistics(dataRows, options);

      renderToDOM(stats);
      window.SAFE_CHOICE_STATS = stats;

      window.dispatchEvent(
        new CustomEvent("safechoice:stats-loaded", { detail: stats })
      );

      return stats;
    } catch (error) {
      console.error("[SAFE CHOICE] Lỗi tải dữ liệu Google Form/Sheets:", error);
      const totalEl = document.getElementById("stat-total");
      if (totalEl && totalEl.textContent.includes("Đang tải")) {
        totalEl.textContent = "Chưa tải được dữ liệu";
      }
      window.dispatchEvent(
        new CustomEvent("safechoice:stats-error", { detail: error })
      );
      return null;
    }
  }

  // Xuất API ra window để gọi thủ công hoặc lắng nghe sự kiện khi cần
  window.SafeChoiceFormLoader = {
    load: loadSafeChoiceFormStats,
    parseCSV,
    computeStatistics,
    defaultUrl: DEFAULT_CSV_URL,
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => loadSafeChoiceFormStats());
  } else {
    loadSafeChoiceFormStats();
  }
})();
