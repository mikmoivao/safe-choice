(function () {
  const APPS_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbwkeNxUk564Kbu8ISHoITlsTYLEl-b2MYAV5BWzlXTjIweBPu3a4BGKB66UTIGE913d/exec';

  function getSessionInfo() {
    const bodyText = document.body ? document.body.innerText : '';
    const match = bodyText.match(/SC-[A-Z0-9]{4,8}/);
    const pid = match ? match[0] : (localStorage.getItem('sc_participant_id') || 'SC-GUEST');
    let sid = sessionStorage.getItem('sc_session_id');
    if (!sid) {
      sid = 'SES-' + Date.now().toString(36).toUpperCase();
      sessionStorage.setItem('sc_session_id', sid);
    }
    return { participant_id: pid, session_id: sid };
  }

  async function sendPayload(payload) {
    if (!APPS_SCRIPT_URL || APPS_SCRIPT_URL.includes('DÁN_LẠI_LINK')) {
      console.warn('[SAFE CHOICE] Chưa dán Web App URL vào data-sync.js');
      return;
    }
    const base = getSessionInfo();
    try {
      await fetch(APPS_SCRIPT_URL, {
        method: 'POST',
        mode: 'no-cors',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ ...base, ...payload })
      });
      console.log('[SAFE CHOICE] Đã lưu vào Google Sheets:', payload.action);
    } catch (err) {
      console.error('[SAFE CHOICE] Lỗi gửi dữ liệu:', err);
    }
  }

  function collectSurveyData(container) {
    const checkedRadios = Array.from(container.querySelectorAll('input[type="radio"]:checked'));
    const scores = checkedRadios.map((r, idx) => {
      const labelText = r.parentElement ? r.parentElement.innerText.trim() : '';
      const numMatch = (r.value + ' ' + labelText).match(/[1-5]/);
      return numMatch ? Number(numMatch[0]) : (idx + 1);
    });

    const avg = scores.length > 0
      ? (scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(2)
      : '';

    const detailParts = scores.map((s, i) => `Câu ${i + 1}: Mức ${s}`);
    return {
      confidence_score: avg,
      feedback: detailParts.join(' | ') || 'Chưa chọn mức độ'
    };
  }

  function collectAssessmentItems(container) {
    const items = [];
    const text = container.innerText || '';

    const hazardMatch = text.match(/Đã tìm thấy:\s*(\d+\s*\/\s*\d+)/i);
    const hazardSummary = hazardMatch ? hazardMatch[1].replace(/\s+/g, '') : '0/4';
    items.push({
      scenario_id: 'HAZARD_MAP',
      selected_option: `Tìm thấy ${hazardSummary} nguy cơ`,
      is_correct: hazardSummary === '4/4'
    });

    const questionCards = Array.from(container.querySelectorAll('div')).filter(el =>
      /^Câu\s*[1-3]\s*:/i.test((el.innerText || '').trim()) && el.querySelectorAll('input[type="radio"]').length >= 2
    );

    const uniqueCards = questionCards.filter(card =>
      !questionCards.some(other => other !== card && other.contains(card))
    );

    const correctKeywords = [
      /nước hoặc bình bọt dẫn điện/i,
      /xả ngay dưới vòi rửa mắt khẩn cấp/i,
      /không bấm vào đường dẫn/i
    ];

    uniqueCards.slice(0, 3).forEach((card, idx) => {
      const checked = card.querySelector('input[type="radio"]:checked');
      const optionText = checked && checked.parentElement
        ? checked.parentElement.innerText.trim().replace(/\s+/g, ' ')
        : 'Chưa chọn';
      const isCorrect = checked ? correctKeywords[idx].test(optionText) : false;

      items.push({
        scenario_id: `MCQ_${idx + 1}`,
        selected_option: optionText,
        is_correct: isCorrect
      });
    });

    return items;
  }

  // Bắt sự kiện ở pha CAPTURE (tham số true ở cuối) để lấy dữ liệu TRƯỚC khi giao diện xóa trắng form
  document.addEventListener('click', function (e) {
    const btn = e.target.closest('button');
    if (!btn) return;
    const btnLabel = (btn.innerText || '').replace(/\s+/g, ' ').trim();

    if (/Lưu Khảo Sát Đầu Vào/i.test(btnLabel)) {
      const panel = btn.closest('div[class]')?.parentElement || document.body;
      const survey = collectSurveyData(panel);
      sendPayload({
        action: 'submit_survey',
        survey_type: 'PRE',
        ...survey
      });
    } else if (/Chấm Điểm\s*&\s*Cập Nhật Báo Cáo Cá Nhân/i.test(btnLabel)) {
      const panel = btn.closest('div[class]')?.parentElement || document.body;
      const items = collectAssessmentItems(panel);
      sendPayload({
        action: 'log_response',
        items
      });
    } else if (/Hoàn Tất\s*&\s*Xem Báo Cáo Tổng Hợp/i.test(btnLabel)) {
      const panel = btn.closest('div[class]')?.parentElement || document.body;
      const survey = collectSurveyData(panel);
      sendPayload({
        action: 'submit_survey',
        survey_type: 'POST',
        ...survey
      });
    } else if (/Gửi Phản Ánh|Đồng Bộ Google Sheets/i.test(btnLabel)) {
      let card = btn.parentElement;
      while (card && card !== document.body && card.querySelectorAll('input, textarea').length < 2) {
        card = card.parentElement;
      }
      const scope = card || document.body;
      const inputs = scope.querySelectorAll('input:not([type="radio"]):not([type="checkbox"]), textarea');
      const selectEl = scope.querySelector('select');

      const locationVal = inputs[0] ? inputs[0].value.trim() : '';
      const typeVal = selectEl ? (selectEl.options[selectEl.selectedIndex]?.text || selectEl.value) : '';
      const descVal = inputs[1] ? inputs[1].value.trim() : '';

      console.log('[SAFE CHOICE] Bắt được dữ liệu Report:', { locationVal, typeVal, descVal });

      if (locationVal || descVal) {
        sendPayload({
          action: 'submit_report',
          location: locationVal,
          hazard_type: typeVal,
          description: descVal
        });
      }
    }
  }, true);

  window.addEventListener('load', function () {
    setTimeout(() => {
      sendPayload({ action: 'init_session', grade: 'THPT' });
    }, 1000);
  });
})();
