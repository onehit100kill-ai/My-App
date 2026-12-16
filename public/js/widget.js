/**
 * Widget Từ Vựng (Phong cách Memsy)
 * - Thẻ 2 dòng: Dòng 1 từ cỡ lớn, Dòng 2 nghĩa cỡ nhỏ.
 * - Nút loa đọc từ, nhấn 1 lần bất kỳ đâu trên thẻ để đổi từ mới, nhấn đúp 2 lần để mở giao diện học chỉ từ đó.
 * - Cài đặt: lọc từ (tất cả / chưa thuộc / đã thuộc), cách học (nghe viết / điền từ / chọn đáp án), và 6 màu nền Memsy.
 * - Hỗ trợ đồng bộ với Widget Màn hình chính & Màn hình khóa iPhone qua Scriptable.
 */

const MEMSY_THEMES = [
  {
    id: 'classic-light',
    name: 'Trắng Kem',
    bg: '#F8F7F4',
    text: '#1A1A1E',
    subtext: '#6E6E73',
    border: '#E5E5EA'
  },
  {
    id: 'midnight-dark',
    name: 'Than Tối',
    bg: '#1C1C1E',
    text: '#FFFFFF',
    subtext: '#A1A1A6',
    border: '#2C2C2E'
  },
  {
    id: 'sky-pastel',
    name: 'Xanh Da Trời',
    bg: '#E8F1FA',
    text: '#102A43',
    subtext: '#486581',
    border: '#C5DCF2'
  },
  {
    id: 'sage-mint',
    name: 'Xanh Bạc Hà',
    bg: '#E6F4EA',
    text: '#133A27',
    subtext: '#3E6B54',
    border: '#C3E6CD'
  },
  {
    id: 'soft-lavender',
    name: 'Tím Oải Hương',
    bg: '#F2ECFA',
    text: '#2B1B47',
    subtext: '#5E4B7A',
    border: '#DECFF2'
  },
  {
    id: 'warm-butter',
    name: 'Vàng Bơ',
    bg: '#FDF6E2',
    text: '#3D2E0A',
    subtext: '#7A632B',
    border: '#F2E2B6'
  }
];

class WidgetManager {
  constructor() {
    this.currentWord = null;
    this.totalCount = 0;
    this._tapTimer = null;
    this._lastTapTime = 0;
    this.settings = {
      filter: 'unlearned',
      studyModes: {
        listening: 1,
        typing: 1,
        choice: 1
      },
      themeId: 'classic-light',
      refreshMinutes: 30
    };

    this.loadLocalSettings();
    this.bindEvents();
    this.syncSettingsFromServer();
  }

  loadLocalSettings() {
    try {
      const raw = localStorage.getItem('vocab_widget_settings');
      if (raw) {
        const parsed = JSON.parse(raw);
        this.settings = {
          filter: parsed.filter || 'unlearned',
          studyModes: {
            listening: parsed.studyModes?.listening ?? 1,
            typing: parsed.studyModes?.typing ?? 1,
            choice: parsed.studyModes?.choice ?? 1
          },
          themeId: parsed.themeId || 'classic-light',
          refreshMinutes: parsed.refreshMinutes !== undefined ? parsed.refreshMinutes : 30
        };
      }
    } catch (e) {
      console.warn('[Widget] Could not parse local settings:', e);
    }
  }

  saveLocalSettings() {
    try {
      localStorage.setItem('vocab_widget_settings', JSON.stringify(this.settings));
    } catch (e) { }
  }

  async syncSettingsFromServer() {
    try {
      const res = await window.api.getWidgetSettings();
      if (res?.success && res.data) {
        this.settings = res.data;
        this.saveLocalSettings();
        this.applyCardTheme();
      }
    } catch (e) { }
  }

  getTheme() {
    return MEMSY_THEMES.find(t => t.id === this.settings.themeId) || MEMSY_THEMES[0];
  }

  applyCardTheme() {
    const card = document.getElementById('widget-flashcard');
    if (!card) return;
    const theme = this.getTheme();
    card.style.backgroundColor = theme.bg;
    card.style.color = theme.text;
    card.style.borderColor = theme.border;

    const meaningEl = document.getElementById('widget-card-meaning');
    if (meaningEl) {
      meaningEl.style.color = theme.subtext;
    }

    const speakBtn = document.getElementById('widget-btn-speak');
    if (speakBtn) {
      const isDark = theme.id === 'midnight-dark';
      speakBtn.style.backgroundColor = isDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.06)';
      speakBtn.style.color = theme.text;
    }
  }

  async openWidgetModal() {
    const modal = document.getElementById('modal-widget');
    if (!modal) return;
    this.applyCardTheme();
    modal.classList.add('active');
    await this.loadNextWord(false);
  }

  closeWidgetModal() {
    document.getElementById('modal-widget')?.classList.remove('active');
  }

  async loadNextWord(animate = true) {
    const wordEl = document.getElementById('widget-card-word');
    const meaningEl = document.getElementById('widget-card-meaning');
    const card = document.getElementById('widget-flashcard');

    if (animate && card) {
      card.classList.add('widget-card-switching');
      setTimeout(() => card.classList.remove('widget-card-switching'), 180);
    }

    try {
      const excludeId = this.currentWord?.id || null;
      const res = await window.api.getWidgetWord(this.settings.filter, excludeId);
      if (res?.success) {
        this.currentWord = res.data;
        this.totalCount = res.totalCount || 0;
        if (this.currentWord) {
          if (wordEl) wordEl.textContent = this.currentWord.word;
          if (meaningEl) meaningEl.textContent = this.currentWord.meaning;
        } else {
          if (wordEl) wordEl.textContent = 'Trống';
          if (meaningEl) meaningEl.textContent = 'Không có từ nào phù hợp bộ lọc';
        }
      }
    } catch (err) {
      if (wordEl) wordEl.textContent = 'Lỗi tải từ';
      if (meaningEl) meaningEl.textContent = err.message || 'Vui lòng thử lại';
    }
  }

  speakCurrentWord(e) {
    if (e) {
      e.stopPropagation();
      e.preventDefault();
    }
    if (!this.currentWord?.word) return;

    if (window.wordManager?.speakWord) {
      window.wordManager.speakWord(this.currentWord.word, this.currentWord.audioUrl);
    } else if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(this.currentWord.word);
      u.lang = 'en-US';
      window.speechSynthesis.speak(u);
    }
  }

  studyCurrentWord() {
    if (!this.currentWord) return;
    if (!window.studyManager) return;

    this.closeWidgetModal();
    window.studyManager.startSingleWordStudy(this.currentWord, this.settings.studyModes);
  }

  openSettingsModal() {
    const modal = document.getElementById('modal-widget-settings');
    if (!modal) return;

    // Populate filter radio
    const filterRadio = document.querySelector(`input[name="widget-filter"][value="${this.settings.filter}"]`);
    if (filterRadio) filterRadio.checked = true;

    // Populate study mode steppers
    const lInput = document.getElementById('widget-setting-listening');
    const tInput = document.getElementById('widget-setting-typing');
    const cInput = document.getElementById('widget-setting-choice');
    if (lInput) lInput.value = this.settings.studyModes.listening ?? 1;
    if (tInput) tInput.value = this.settings.studyModes.typing ?? 1;
    if (cInput) cInput.value = this.settings.studyModes.choice ?? 1;

    const refreshSelect = document.getElementById('widget-setting-refresh');
    if (refreshSelect) refreshSelect.value = String(this.settings.refreshMinutes ?? 30);

    // Render Memsy color swatches
    this.renderThemeSwatches();

    modal.classList.add('active');
  }

  renderThemeSwatches() {
    const container = document.getElementById('widget-memsy-themes');
    if (!container) return;

    container.innerHTML = MEMSY_THEMES.map(theme => {
      const isActive = theme.id === this.settings.themeId;
      return `
        <button type="button" class="widget-theme-swatch ${isActive ? 'active' : ''}" data-theme-id="${theme.id}"
          style="background: ${theme.bg}; color: ${theme.text}; border-color: ${isActive ? 'var(--accent-blue)' : theme.border};">
          <span class="swatch-preview-word" style="color: ${theme.text};">Aa</span>
          <span class="swatch-name" style="color: ${theme.subtext};">${theme.name}</span>
          ${isActive ? '<span class="swatch-check">✓</span>' : ''}
        </button>
      `;
    }).join('');

    container.querySelectorAll('.widget-theme-swatch').forEach(btn => {
      btn.addEventListener('click', () => {
        this._pendingThemeId = btn.getAttribute('data-theme-id');
        container.querySelectorAll('.widget-theme-swatch').forEach(b => {
          const tid = b.getAttribute('data-theme-id');
          const t = MEMSY_THEMES.find(x => x.id === tid);
          const active = tid === this._pendingThemeId;
          b.classList.toggle('active', active);
          b.style.borderColor = active ? 'var(--accent-blue)' : (t?.border || '#ccc');
          const existingCheck = b.querySelector('.swatch-check');
          if (active && !existingCheck) {
            b.insertAdjacentHTML('beforeend', '<span class="swatch-check">✓</span>');
          } else if (!active && existingCheck) {
            existingCheck.remove();
          }
        });
      });
    });

    this._pendingThemeId = this.settings.themeId;
  }

  async saveSettings() {
    const filter = document.querySelector('input[name="widget-filter"]:checked')?.value || 'unlearned';
    const listening = parseInt(document.getElementById('widget-setting-listening')?.value || 0, 10);
    const typing = parseInt(document.getElementById('widget-setting-typing')?.value || 0, 10);
    const choice = parseInt(document.getElementById('widget-setting-choice')?.value || 0, 10);

    if (listening === 0 && typing === 0 && choice === 0) {
      if (window.showToast) window.showToast('Lỗi: Cần chọn ít nhất 1 cách học > 0');
      return;
    }

    const refreshMinutes = parseInt(document.getElementById('widget-setting-refresh')?.value ?? 30, 10);

    this.settings = {
      filter,
      studyModes: {
        listening: Math.max(0, Math.min(10, listening)),
        typing: Math.max(0, Math.min(10, typing)),
        choice: Math.max(0, Math.min(10, choice))
      },
      themeId: this._pendingThemeId || this.settings.themeId,
      refreshMinutes: isNaN(refreshMinutes) ? 30 : refreshMinutes
    };

    this.saveLocalSettings();
    this.applyCardTheme();

    try {
      await window.api.saveWidgetSettings(this.settings);
    } catch (e) { }

    document.getElementById('modal-widget-settings')?.classList.remove('active');
    if (window.showToast) window.showToast('Đã lưu cài đặt Widget!');

    // Reload word if widget modal is open
    if (document.getElementById('modal-widget')?.classList.contains('active')) {
      this.currentWord = null;
      await this.loadNextWord(false);
    }
  }

  getScriptableCode() {
    const baseUrl = window.location.origin;
    return `// VocabMaster iPhone Widget (Home Screen & Lock Screen) - Scriptable
const BASE_URL = "${baseUrl}";
const SLOT = args.widgetParameter ? String(args.widgetParameter).trim() : "1";

async function fetchWord(forceNext) {
  let url = BASE_URL + "/api/widget/word?slot=" + encodeURIComponent(SLOT);
  if (forceNext) url += "&next=1";

  const req = new Request(url);
  req.timeoutInterval = 10;
  return await req.loadJSON();
}

// Khi nhấn vào thẻ ngoài màn hình -> chỉ đổi từ của đúng thẻ (slot) này, không ảnh hưởng thẻ khác
const forceNext = !config.runsInWidget;
const res = await fetchWord(forceNext);
const item = res.data;
const theme = res.theme || { bg: "#F8F7F4", text: "#1A1A1E", subtext: "#6E6E73" };
const refreshMinutes = res.settings?.refreshMinutes ?? 30;

const widget = new ListWidget();
widget.backgroundColor = new Color(theme.bg);
widget.setPadding(14, 16, 14, 16);
if (refreshMinutes > 0) {
  widget.refreshAfterDate = new Date(Date.now() + refreshMinutes * 60 * 1000);
}

if (!item) {
  const emptyTxt = widget.addText("Không có từ");
  emptyTxt.textColor = new Color(theme.text);
} else if (config.widgetFamily === "accessoryInline") {
  widget.addText(item.word + " — " + item.meaning);
} else if (config.widgetFamily === "accessoryRectangular") {
  const w1 = widget.addText(item.word);
  w1.font = Font.boldSystemFont(19);
  w1.lineLimit = 1;
  w1.minimumScaleFactor = 0.65;
  const w2 = widget.addText(item.meaning);
  w2.font = Font.systemFont(14);
  w2.lineLimit = 1;
} else {
  // Home Screen (Small / Medium) - 2 dòng tối giản
  widget.addSpacer();

  const wordTxt = widget.addText(item.word);
  wordTxt.font = Font.boldSystemFont(28);
  wordTxt.textColor = new Color(theme.text);
  wordTxt.lineLimit = 1;
  wordTxt.minimumScaleFactor = 0.6;

  widget.addSpacer(4);

  const meanTxt = widget.addText(item.meaning);
  meanTxt.font = Font.mediumSystemFont(15);
  meanTxt.textColor = new Color(theme.subtext);
  meanTxt.lineLimit = 2;

  widget.addSpacer();
}

Script.setWidget(widget);
if (!config.runsInWidget) {
  App.close();
}
Script.complete();`;
  }

  async copyScriptableCode() {
    const code = this.getScriptableCode();
    try {
      await navigator.clipboard.writeText(code);
      if (window.showToast) window.showToast('Đã copy script iPhone (Scriptable)!');
    } catch (e) {
      // Fallback textarea copy
      const ta = document.createElement('textarea');
      ta.value = code;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      if (window.showToast) window.showToast('Đã copy script iPhone (Scriptable)!');
    }
  }

  bindEvents() {
    // Header button opens Widget Settings directly (for iPhone Home/Lock Screen)
    document.getElementById('btn-open-widget')?.addEventListener('click', () => {
      this.openSettingsModal();
    });

    // Widget Settings button
    document.getElementById('btn-widget-settings')?.addEventListener('click', () => {
      this.openSettingsModal();
    });

    // Save Widget Settings
    document.getElementById('btn-save-widget-settings')?.addEventListener('click', () => {
      this.saveSettings();
    });

    // Copy Scriptable code
    document.getElementById('btn-copy-scriptable')?.addEventListener('click', () => {
      this.copyScriptableCode();
    });

    // Speaker button inside Widget card
    const speakBtn = document.getElementById('widget-btn-speak');
    if (speakBtn) {
      speakBtn.addEventListener('click', (e) => this.speakCurrentWord(e));
      speakBtn.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        e.preventDefault();
      });
    }

    // Card single-tap (next word) vs double-tap (study only this word)
    const card = document.getElementById('widget-flashcard');
    if (card) {
      card.addEventListener('click', (e) => {
        if (e.target.closest('#widget-btn-speak')) return;

        const now = Date.now();
        if (now - this._lastTapTime < 260) {
          // Double tap/click detected -> open study for ONLY this word
          clearTimeout(this._tapTimer);
          this._tapTimer = null;
          this._lastTapTime = 0;
          this.studyCurrentWord();
        } else {
          this._lastTapTime = now;
          clearTimeout(this._tapTimer);
          this._tapTimer = setTimeout(() => {
            this._tapTimer = null;
            this.loadNextWord(true);
          }, 260);
        }
      });
    }

    // Stepper buttons inside Widget Settings
    const stepperPairs = [
      ['btn-dec-widget-listening', 'widget-setting-listening', -1, 0, 10],
      ['btn-inc-widget-listening', 'widget-setting-listening', 1, 0, 10],
      ['btn-dec-widget-typing', 'widget-setting-typing', -1, 0, 10],
      ['btn-inc-widget-typing', 'widget-setting-typing', 1, 0, 10],
      ['btn-dec-widget-choice', 'widget-setting-choice', -1, 0, 10],
      ['btn-inc-widget-choice', 'widget-setting-choice', 1, 0, 10]
    ];

    stepperPairs.forEach(([btnId, inputId, delta, min, max]) => {
      document.getElementById(btnId)?.addEventListener('click', () => {
        const input = document.getElementById(inputId);
        if (!input) return;
        const val = parseInt(input.value || 0, 10);
        input.value = Math.max(min, Math.min(max, val + delta));
      });
    });
  }
}

document.addEventListener('DOMContentLoaded', () => {
  window.widgetManager = new WidgetManager();
});
