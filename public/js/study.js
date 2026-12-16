/**
 * Chế độ Học Tập & Ôn Luyện Chuẩn 4English:
 * 1. Ôn xáo trộn các từ theo cách Điền từ (Gõ từ).
 * 2. Sau đó xáo trộn để ôn Chọn nghĩa (Trắc nghiệm xếp 1 hàng dọc như 4English).
 * 3. Nếu chọn hoặc gõ sai ở bất kỳ phần nào: từ đó ở CẢ 2 PHẦN đều bị xóa tiến trình và đưa xuống cuối để ôn lại từ đầu.
 * 4. Tùy chỉnh số lần hoàn thành (targetTyping & targetChoice) qua modal Cài Đặt.
 * 5. Trên máy tính: chỉ cần nhấn Enter để nộp bài và nhấn Enter lần nữa để sang câu tiếp theo mà không cần dùng chuột.
 * 6. Trên điện thoại (iPhone 12 Pro Max & mobile): tự động focus và kích hoạt bàn phím ảo ngay khi vào câu điền từ mới.
 * 7. Nhấn vào bất kỳ đâu trên màn hình để chuyển câu khi có kết quả.
 * 8. Không đóng khi click ra ngoài backdrop để tránh mất tiến trình. Nút ✕ có xác nhận rời.
 * 9. Lưu liên tục tiến trình vào localStorage; khi vào lại app sẽ hỏi khôi phục phiên học dở dang.
 */

class StudyManager {
  constructor() {
    this.words = [];
    this.scopeTitle = '';
    this.wordProgressMap = new Map(); // wordId -> { listeningCount, typingCount, choiceCount, aiCount }
    this.listeningQueue = []; // Hàng đợi Nghe điền từ
    this.typingQueue = []; // Hàng đợi các từ cần gõ
    this.choiceQueue = []; // Hàng đợi các từ cần chọn trắc nghiệm
    this.aiQueue = []; // Hàng đợi các từ cần điền câu ngữ cảnh AI
    this.currentPhase = 'listening'; // 'listening', 'typing', 'choice', 'ai'
    this.currentQuizItem = null;
    this.waitingForTap = false;
    this.aiData = null; // Dữ liệu câu & bài đọc AI tải từ backend
    this._aiLoading = false; // Trạng thái đang tải câu hỏi AI từ backend

    // Cài đặt số lần ôn tập theo 3 loại ([AI DISABLED])
    this.studySettings = {
      all: { listening: 0, typing: 1, choice: 1 /*, ai: 1*/ },
      unlearned: { listening: 1, typing: 1, choice: 1 /*, ai: 1*/ },
      learned: { listening: 0, typing: 1, choice: 1 /*, ai: 1*/ }
    };
    this.currentStudyProfile = 'all'; // Profile đang dùng cho phiên học
    this.currentConfigProfile = 'all'; // Profile đang được chọn để chỉnh sửa trong Cài đặt

    this.intensiveSettings = { listening: 1, typing: 1, choice: 1 /*, ai: 1*/ };

    this.loadSettings();
    this.bindEvents();
  }

  setWaitingForTap(val) {
    this.waitingForTap = val;
    const modal = document.getElementById('modal-study-room');
    if (val) {
      modal?.classList.add('waiting-for-tap');
    } else {
      modal?.classList.remove('waiting-for-tap');
    }
  }

  // === XỬ LÝ FOCUS ĐỒNG BỘ TRÊN MOBILE ===
  prepareFocusForMobile() {
    // Chỉ kích hoạt trước bàn phím nếu cấu hình phiên học BẮT ĐẦU bằng câu điền từ hoặc nghe
    const profile = this.currentStudyProfile || this.currentConfigProfile || 'all';
    const conf = profile === 'intensive' 
      ? this.intensiveSettings 
      : (this.studySettings[profile] || this.studySettings['all'] || { listening: 1, typing: 1, choice: 1, ai: 1 });
    const willStartWithTyping = ((conf.listening || 0) > 0) || ((conf.typing || 0) > 0);
    if (!willStartWithTyping) {
      // Khi câu chọn từ (trắc nghiệm) xuất hiện: Tuyệt đối KHÔNG hiển thị bàn phím
      this.hideQuizKeyboard();
      return;
    }

    const modal = document.getElementById('modal-study-room');
    const input = document.getElementById('quiz-typing-input');
    const quizView = document.getElementById('view-quiz');
    const typingContainer = document.getElementById('quiz-typing-container');

    if (modal && input && quizView && typingContainer) {
      modal.classList.add('active');
      modal.style.opacity = '0.01'; // Ẩn trực quan nhưng vẫn render để focus
      quizView.style.display = 'block';
      typingContainer.style.display = 'flex';
      input.disabled = false;
      input.readOnly = false;
      input.focus({ preventScroll: true });
      input.click();
    }
  }

  // === ẨN BÀN PHÍM ẢO KHI VÀO CÂU CHỌN TỪ HOẶC RỜI CÂU ĐIỀN TỪ ===
  hideQuizKeyboard() {
    const input = document.getElementById('quiz-typing-input');
    if (input) {
      input.blur();
      input.disabled = true;
      input.readOnly = true;
    }
    if (document.activeElement && (document.activeElement.tagName === 'INPUT' || document.activeElement.tagName === 'TEXTAREA')) {
      document.activeElement.blur();
    }
    document.body.classList.remove('keyboard-open');
    setTimeout(() => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }, 50);
  }

  // === CÀI ĐẶT SỐ LẦN ÔN TẬP ===
  loadSettings() {
    try {
      const raw = localStorage.getItem('study_settings_profiles');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed.all) {
          this.studySettings.all = Object.assign({ ai: 0 }, parsed.all, { ai: 0 });
        }
        if (parsed.unlearned) {
          this.studySettings.unlearned = Object.assign({ ai: 0 }, parsed.unlearned, { ai: 0 });
        }
        if (parsed.learned) {
          this.studySettings.learned = Object.assign({ ai: 0 }, parsed.learned, { ai: 0 });
        }
      }
      
      const activeProfile = localStorage.getItem('study_settings_active_profile') || 'unlearned';
      this.currentConfigProfile = activeProfile;
      
      // Cập nhật UI radio button ở Cài đặt
      const settingRadio = document.querySelector(`input[name="setting-profile"][value="${activeProfile}"]`);
      if (settingRadio) settingRadio.checked = true;

      // Cập nhật UI radio button ở phần Chọn ngày
      const sectionRadio = document.querySelector(`input[name="section-study-profile"][value="${activeProfile}"]`);
      if (sectionRadio) sectionRadio.checked = true;

      // Lấy cài đặt chuyên sâu
      const rawInt = localStorage.getItem('intensive_study_settings');
      if (rawInt) {
        this.intensiveSettings = Object.assign({ ai: 0 }, JSON.parse(rawInt), { ai: 0 });
      }

    } catch (e) {
      console.warn("Could not load study settings, using default.", e);
    }
  }

  saveSettings(profileToSave = null) {
    const listeningVal = parseInt(document.getElementById('setting-target-listening')?.value || 0, 10);
    const typingVal = parseInt(document.getElementById('setting-target-typing')?.value || 0, 10);
    const choiceVal = parseInt(document.getElementById('setting-target-choice')?.value || 0, 10);
    // const aiVal = parseInt(document.getElementById('setting-target-ai')?.value || 0, 10); // [AI DISABLED]
    const aiVal = 0;
    
    if (listeningVal === 0 && typingVal === 0 && choiceVal === 0) {
      if (window.showToast) window.showToast('Lỗi: Cần có ít nhất 1 phương pháp học > 0');
      return false; // Validation failed
    }

    const targetProfile = profileToSave || this.currentConfigProfile;

    this.studySettings[targetProfile] = {
      listening: Math.max(0, Math.min(10, listeningVal)),
      typing: Math.max(0, Math.min(10, typingVal)),
      choice: Math.max(0, Math.min(10, choiceVal)),
      ai: Math.max(0, Math.min(1, aiVal))
    };

    try {
      localStorage.setItem('study_settings_profiles', JSON.stringify(this.studySettings));
      // Nếu không truyền tham số profileToSave, nghĩa là click Save, ta update active_profile
      if (!profileToSave) {
          const activeProfile = document.querySelector('input[name="setting-profile"]:checked')?.value || 'unlearned';
          localStorage.setItem('study_settings_active_profile', activeProfile);
          
          // Đồng bộ sang UI phần Chọn ngày
          const sectionRadio = document.querySelector(`input[name="section-study-profile"][value="${activeProfile}"]`);
          if (sectionRadio) sectionRadio.checked = true;
      }
    } catch (e) {}
    
    return true; // Saved successfully
  }

  updateSettingsUI() {
    const listeningInput = document.getElementById('setting-target-listening');
    const typingInput = document.getElementById('setting-target-typing');
    const choiceInput = document.getElementById('setting-target-choice');
    const aiInput = document.getElementById('setting-target-ai');
    
    const currentConf = this.studySettings[this.currentConfigProfile];
    if (listeningInput) listeningInput.value = currentConf.listening;
    if (typingInput) typingInput.value = currentConf.typing;
    if (choiceInput) choiceInput.value = currentConf.choice;
    if (aiInput) aiInput.value = currentConf.ai !== undefined ? currentConf.ai : 1;
    
    // Đồng bộ UI radio button
    const radioSelected = document.querySelector(`input[name="setting-profile"][value="${this.currentConfigProfile}"]`);
    if (radioSelected) radioSelected.checked = true;
  }

  saveIntensiveSettings() {
    const listeningVal = parseInt(document.getElementById('setting-target-listening-int')?.value || 0, 10);
    const typingVal = parseInt(document.getElementById('setting-target-typing-int')?.value || 0, 10);
    const choiceVal = parseInt(document.getElementById('setting-target-choice-int')?.value || 0, 10);
    // const aiVal = parseInt(document.getElementById('setting-target-ai-int')?.value || 0, 10); // [AI DISABLED]
    const aiVal = 0;
    
    if (listeningVal === 0 && typingVal === 0 && choiceVal === 0) {
      if (window.showToast) window.showToast('Lỗi: Cần có ít nhất 1 phương pháp học > 0');
      return false;
    }

    this.intensiveSettings = {
      listening: Math.max(0, Math.min(10, listeningVal)),
      typing: Math.max(0, Math.min(10, typingVal)),
      choice: Math.max(0, Math.min(10, choiceVal)),
      ai: Math.max(0, Math.min(1, aiVal))
    };

    try {
      localStorage.setItem('intensive_study_settings', JSON.stringify(this.intensiveSettings));
    } catch (e) {}
    
    return true;
  }

  updateIntensiveSettingsUI() {
    const listeningInput = document.getElementById('setting-target-listening-int');
    const typingInput = document.getElementById('setting-target-typing-int');
    const choiceInput = document.getElementById('setting-target-choice-int');
    const aiInput = document.getElementById('setting-target-ai-int');
    
    if (listeningInput) listeningInput.value = this.intensiveSettings.listening;
    if (typingInput) typingInput.value = this.intensiveSettings.typing;
    if (choiceInput) choiceInput.value = this.intensiveSettings.choice;
    if (aiInput) aiInput.value = this.intensiveSettings.ai !== undefined ? this.intensiveSettings.ai : 1;
  }

  bindEvents() {
    // --- CÀI ĐẶT (SETTINGS) MODAL ---
    const btnOpenSettings = document.getElementById('btn-open-settings');
    const modalSettings = document.getElementById('modal-settings');
    const btnSaveSettings = document.getElementById('btn-save-settings');

    btnOpenSettings?.addEventListener('click', () => {
      this.updateSettingsUI();
      modalSettings?.classList.add('active');
    });

    // Sự kiện chuyển đổi cấu hình
    document.querySelectorAll('input[name="setting-profile"]').forEach(radio => {
      radio.addEventListener('change', (e) => {
        // Lưu lại thay đổi của profile hiện tại TRƯỚC KHI chuyển
        this.saveSettings(this.currentConfigProfile); 
        this.currentConfigProfile = e.target.value;
        this.updateSettingsUI();
      });
    });

    // Helper tạo event cho stepper
    const setupStepper = (idName, min, max) => {
      document.getElementById(`btn-dec-${idName}`)?.addEventListener('click', () => {
        const input = document.getElementById(`setting-target-${idName}`);
        if (!input) return;
        let val = parseInt(input.value, 10) || 0;
        if (val > min) input.value = val - 1;
      });
      document.getElementById(`btn-inc-${idName}`)?.addEventListener('click', () => {
        const input = document.getElementById(`setting-target-${idName}`);
        if (!input) return;
        let val = parseInt(input.value, 10) || 0;
        if (val < max) input.value = val + 1;
      });
    };

    setupStepper('listening', 0, 10);
    setupStepper('typing', 0, 10);
    setupStepper('choice', 0, 10);
    setupStepper('ai', 0, 1);
    
    setupStepper('listening-int', 0, 10);
    setupStepper('typing-int', 0, 10);
    setupStepper('choice-int', 0, 10);
    setupStepper('ai-int', 0, 1);

    // Sự kiện mở modal Bài đọc AI
    document.getElementById('btn-study-reading-passage')?.addEventListener('click', () => {
      this.openReadingModal();
    });

    // Sự kiện tạo lại bài đọc AI
    document.getElementById('btn-study-refresh-passage')?.addEventListener('click', async () => {
      await this.regenerateReadingPassage();
    });

    // Bấm ra ngoài popup tra từ trong bài đọc để ẩn popup
    document.addEventListener('click', (e) => {
      const popup = document.getElementById('reading-word-popup');
      if (popup && popup.style.display !== 'none') {
        if (!popup.contains(e.target) && !e.target.classList.contains('reading-word')) {
          popup.style.display = 'none';
        }
      }
    });

    // Lưu cài đặt
    btnSaveSettings?.addEventListener('click', () => {
      if (this.saveSettings()) {
        modalSettings?.classList.remove('active');
        if (window.showToast) {
          window.showToast('Đã lưu cài đặt ôn tập thành công!');
        }
      }
    });

    // --- CÀI ĐẶT CHUYÊN SÂU ---
    document.getElementById('btn-intensive-settings')?.addEventListener('click', () => {
      this.updateIntensiveSettingsUI();
      document.getElementById('modal-settings-intensive')?.classList.add('active');
    });

    document.getElementById('btn-save-settings-intensive')?.addEventListener('click', () => {
      if (this.saveIntensiveSettings()) {
        document.getElementById('modal-settings-intensive')?.classList.remove('active');
        if (window.showToast) {
          window.showToast('Đã lưu cài đặt ôn tập chuyên sâu!');
        }
      }
    });

    // Nút học chuyên sâu
    document.getElementById('btn-start-intensive-study')?.addEventListener('click', () => {
      this.startIntensiveStudy();
      document.getElementById('modal-intensive')?.classList.remove('active');
    });

    // --- PHÒNG HỌC (STUDY ROOM) ---
    // Nút học theo ngày
    document.getElementById('btn-study-day')?.addEventListener('click', () => {
      this.startDayStudy();
    });

    // Nút đóng phòng học (X) có xác nhận rời
    document.getElementById('btn-close-study-room')?.addEventListener('click', () => {
      this.requestExit();
    });

    // Modal chọn ngày ôn theo phần
    document.getElementById('btn-select-all-days')?.addEventListener('click', () => {
      document.querySelectorAll('#section-days-checklist input[type="checkbox"]').forEach(cb => cb.checked = true);
      this.updateSectionStudyWordCount();
    });
    document.getElementById('btn-deselect-all-days')?.addEventListener('click', () => {
      document.querySelectorAll('#section-days-checklist input[type="checkbox"]').forEach(cb => cb.checked = false);
      this.updateSectionStudyWordCount();
    });
    
    // Khi thay đổi radio mode trong modal section study
    document.querySelectorAll('input[name="section-study-profile"]').forEach(radio => {
      radio.addEventListener('change', () => {
        this.renderSectionStudyChecklist();
      });
    });

    // Khi thay đổi checkbox trong danh sách ngày
    document.getElementById('section-days-checklist')?.addEventListener('change', (e) => {
      if (e.target.tagName.toLowerCase() === 'input' && e.target.type === 'checkbox') {
        this.updateSectionStudyWordCount();
      }
    });

    document.getElementById('btn-start-section-study')?.addEventListener('click', () => {
      this.startSectionStudy();
    });

    // Nút Hoàn tất
    document.getElementById('btn-finish-study')?.addEventListener('click', () => {
      this.requestExit();
    });

    // Audio Quiz
    const playCurrentAudio = (e) => {
      if (e) {
        e.preventDefault(); // Ngăn trình duyệt làm mất focus của input
        e.stopPropagation();
      }
      if (this.currentQuizItem && window.wordsManager) {
        window.wordsManager.playPronunciation(this.currentQuizItem.word.word, this.currentQuizItem.word.audioUrl);
      }
    };
    
    const audioBtns = ['quiz-audio-btn', 'quiz-big-audio-btn'];
    audioBtns.forEach(id => {
      const btn = document.getElementById(id);
      if (btn) {
        // Dùng mousedown và touchstart để bắt sự kiện TRƯỚC KHI input bị mất focus
        btn.addEventListener('mousedown', playCurrentAudio);
        btn.addEventListener('touchstart', playCurrentAudio, { passive: false });
      }
    });

    // Submit gõ từ chính tả
    const submitBtn = document.getElementById('btn-submit-typing');
    submitBtn?.addEventListener('pointerdown', (e) => {
      // Giữ focus trên input để bàn phím ảo không bị thu lại khi chạm nút submit trên điện thoại
      e.preventDefault();
    });
    submitBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.handleTypingSubmit();
    });

    // Fix lỗi kéo thẻ lên cao trên iOS khi bị mất focus
    document.getElementById('quiz-typing-input')?.addEventListener('blur', () => {
      setTimeout(() => {
        // Cuộn về đầu trang để tránh bị khoảng trống ảo bên dưới do bàn phím tạo ra
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }, 50);
    });

    // Xử lý phím Enter trên ô gõ từ:
    // 1. Chưa submit -> Enter để nộp bài (nếu đúng thì sang câu tiếp ngay và không ẩn bàn phím)
    // 2. Đã có kết quả sai (waitingForTap) -> Enter để chuyển sang câu tiếp theo
    document.getElementById('quiz-typing-input')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        if (this.waitingForTap) {
          this.advanceToNextQuestion();
        } else {
          this.handleTypingSubmit();
        }
      }
    });

    // Xử lý phím Enter / Phím tắt toàn cục khi phòng ôn tập đang mở
    window.addEventListener('keydown', (e) => {
      const modal = document.getElementById('modal-study-room');
      if (!modal || !modal.classList.contains('active')) return;

      // Nếu đang đợi bấm bất kỳ để chuyển câu -> Enter hoặc Phím cách chuyển câu ngay!
      if (this.waitingForTap && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        e.stopPropagation();
        this.advanceToNextQuestion();
        return;
      }

      // Phím tắt bàn phím tiện lợi cho câu trắc nghiệm (1, 2, 3, 4 hoặc A, B, C, D)
      if (!this.waitingForTap && !this._choiceAnswered && this.currentQuizItem?.type === 'choice') {
        const key = e.key.toUpperCase();
        let optionIndex = -1;
        if (key === '1' || key === 'A') optionIndex = 0;
        else if (key === '2' || key === 'B') optionIndex = 1;
        else if (key === '3' || key === 'C') optionIndex = 2;
        else if (key === '4' || key === 'D') optionIndex = 3;

        if (optionIndex >= 0) {
          const btns = document.querySelectorAll('.quiz-option-btn');
          if (btns[optionIndex] && !btns[optionIndex].classList.contains('disabled')) {
            e.preventDefault();
            btns[optionIndex].click();
          }
        }
      }
    });

    // Nhấn vào BẤT KỲ ĐÂU trên toàn màn hình (khoảng trống, nền, thẻ câu hỏi, các ô lựa chọn...) để sang câu tiếp theo
    const handleStudyGlobalTap = (e) => {
      const modal = document.getElementById('modal-study-room');
      if (!modal || !modal.classList.contains('active')) return;
      if (!this.waitingForTap) return;

      // Đừng chuyển câu nếu bấm nút phát âm thanh hoặc nút đóng phòng học
      if (e.target.closest('#quiz-audio-btn') || e.target.closest('#btn-close-study-room')) {
        return;
      }

      // Đừng can thiệp nếu người dùng đang ở màn hình chúc mừng / tổng kết
      const congratsView = document.getElementById('view-congrats');
      if (congratsView && congratsView.style.display !== 'none') {
        return;
      }

      if (e) {
        e.preventDefault();
        e.stopPropagation();
      }
      this.advanceToNextQuestion();
    };

    // Bắt sự kiện click toàn cục ở Capture Phase để bao quát 100% màn hình
    document.addEventListener('click', handleStudyGlobalTap, true);

    // Hỗ trợ cảm ứng điện thoại (iOS Safari, Android Chrome) tức thì
    document.addEventListener('touchend', (e) => {
      if (this.waitingForTap) {
        const modal = document.getElementById('modal-study-room');
        if (!modal || !modal.classList.contains('active')) return;
        if (e.target.closest('#quiz-audio-btn') || e.target.closest('#quiz-big-audio-btn') || e.target.closest('#btn-close-study-room')) return;
        const congratsView = document.getElementById('view-congrats');
        if (congratsView && congratsView.style.display !== 'none') return;

        handleStudyGlobalTap(e);
      }
    }, { passive: false });

    // Cấm cuộn thẻ khi đang học (Chống scroll/bounce trên iOS và Android)
    document.addEventListener('touchmove', (e) => {
      const modal = document.getElementById('modal-study-room');
      if (modal && modal.classList.contains('active')) {
        const congratsView = document.getElementById('view-congrats');
        // Nếu đang ở màn hình chúc mừng có danh sách dài thì cho phép cuộn
        if (congratsView && congratsView.style.display !== 'none') return;
        
        e.preventDefault();
      }
    }, { passive: false });

    // Restart Quiz
    document.getElementById('btn-restart-quiz')?.addEventListener('click', () => {
      this.initQuizState();
      this.saveSessionState();
      this.nextQuizQuestion();
    });
  }

  // === XỬ LÝ LƯU & KHÔI PHỤC TIẾN TRÌNH VÀO LOCALSTORAGE ===
  saveSessionState() {
    if (!this.words || this.words.length === 0) return;
    
    // Tối ưu hóa: Dùng setTimeout (debounce) để tránh block luồng giao diện chính
    if (this._saveTimeout) clearTimeout(this._saveTimeout);
    
    this._saveTimeout = setTimeout(() => {
      try {
        const state = {
          // Lưu trực tiếp vào localStorage nhưng thay mảng object bằng mảng ID cho hàng đợi
          words: this.words,
          scopeTitle: this.scopeTitle,
          currentPhase: this.currentPhase,
          currentStudyProfile: this.currentStudyProfile,
          listeningQueue: this.listeningQueue.map(w => w.id), // Tối ưu bộ nhớ
          typingQueue: this.typingQueue.map(w => w.id), // Tối ưu bộ nhớ
          choiceQueue: this.choiceQueue.map(w => w.id), // Tối ưu bộ nhớ
          wordProgressList: Array.from(this.wordProgressMap.entries()),
          wrongWords: this.wrongWords ? Array.from(this.wrongWords) : [],
          timestamp: Date.now()
        };
        localStorage.setItem('english_study_session', JSON.stringify(state));
      } catch (e) {
        console.warn('Không thể lưu session:', e);
      }
    }, 100);
  }

  clearSessionState() {
    if (this._saveTimeout) clearTimeout(this._saveTimeout);
    try {
      localStorage.removeItem('english_study_session');
    } catch (e) {}
  }

  checkSavedSession() {
    try {
      const raw = localStorage.getItem('english_study_session');
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (saved && Array.isArray(saved.words) && saved.words.length > 0) {
        window.showConfirmDialog({
          title: 'Khôi phục phiên học?',
          message: `Bạn đang có một phiên học dở dang (${saved.words.length} từ vựng). Bạn có muốn tiếp tục phiên học trước đó không?`,
          confirmText: 'Tiếp tục học',
          cancelText: 'Bỏ qua',
          onConfirm: () => {
            this.restoreSession(saved);
          },
          onCancel: () => {
            this.clearSessionState();
          }
        });
      }
    } catch (err) {
      this.clearSessionState();
    }
  }

  restoreSession(saved) {
    this.words = saved.words || [];
    this.scopeTitle = saved.scopeTitle || '';
    this.currentPhase = saved.currentPhase || 'listening';
    this.currentStudyProfile = saved.currentStudyProfile || 'all';
    
    // Tái tạo lại Object từ ID để tránh lỗi
    const wordMap = new Map(this.words.map(w => [w.id, w]));
    
    const restoreQueue = (savedQ) => {
      if (savedQ && savedQ.length > 0 && typeof savedQ[0] !== 'object') {
        return savedQ.map(id => wordMap.get(id)).filter(Boolean);
      }
      return savedQ || [];
    };

    this.listeningQueue = restoreQueue(saved.listeningQueue);
    this.typingQueue = restoreQueue(saved.typingQueue);
    this.choiceQueue = restoreQueue(saved.choiceQueue);

    this.wordProgressMap = new Map(saved.wordProgressList || []);
    this.wrongWords = new Set(saved.wrongWords || []);
    
    this.setWaitingForTap(false);
    this._choiceAnswered = false;

    document.getElementById('view-congrats').style.display = 'none';
    document.getElementById('view-quiz').style.display = 'block';
    document.getElementById('modal-study-room').classList.add('active');

    this.nextQuizQuestion();
  }

  // === XÁC NHẬN RỜI PHÒNG HỌC ===
  requestExit() {
    const congratsView = document.getElementById('view-congrats');
    const isCompleted = congratsView && congratsView.style.display !== 'none';

    if (isCompleted) {
      this.clearSessionState();
      this.setWaitingForTap(false);
      this.hideQuizKeyboard();
      const modal = document.getElementById('modal-study-room');
      if (modal) {
        modal.classList.remove('active');
        modal.style.opacity = '';
      }
      return;
    }

    window.showConfirmDialog({
      title: 'Rời phòng ôn tập?',
      message: 'Tiến trình ôn tập hiện tại của bạn sẽ bị hủy nếu bạn thoát bây giờ. Bạn có chắc chắn muốn rời đi không?',
      confirmText: 'Rời phòng học',
      cancelText: 'Tiếp tục học',
      onConfirm: () => {
        this.clearSessionState();
        this.setWaitingForTap(false);
        this.hideQuizKeyboard();
        const modal = document.getElementById('modal-study-room');
        if (modal) {
          modal.classList.remove('active');
          modal.style.opacity = '';
        }
      }
    });
  }

  // === 1. BẮT ĐẦU HỌC THEO NGÀY ===
  async startDayStudy() {
    const dayId = window.treeViewManager?.currentDayId;
    if (!dayId) {
      alert('Vui lòng chọn một Ngày học trước.');
      return;
    }

    const profile = this.currentConfigProfile || 'all';
    this.currentStudyProfile = profile;
    this.prepareFocusForMobile(); // Kích hoạt focus đồng bộ trước khi await

    try {
      let status = 'all';
      if (profile === 'learned') status = 'learned';
      else if (profile === 'unlearned') status = 'unlearned';

      const res = await window.api.getWords(dayId, status);
      if (res.success && res.data.length > 0) {
        const dayObj = await window.api.getDay(dayId);
        const title = dayObj.data ? dayObj.data.title : `Ngày ${dayId}`;
        this.openStudyRoom(res.data, `Học theo Ngày: ${title}`);
        return;
      }

      // Nếu không có từ nào theo bộ lọc, hiển thị thông báo
      const modal = document.getElementById('modal-study-room');
      if (modal) {
        modal.classList.remove('active');
        modal.style.opacity = '';
      }
      this.hideQuizKeyboard();
      
      let filterText = '';
      if (profile === 'learned') filterText = 'đã thuộc';
      else if (profile === 'unlearned') filterText = 'chưa thuộc';
      
      // Nếu profile là unlearned, kiểm tra xem có thể gợi ý ôn lại không
      if (profile === 'unlearned') {
        const resAll = await window.api.getWords(dayId, 'all');
        if (resAll.success && resAll.data.length > 0) {
          window.showConfirmDialog({
            title: 'Tất cả từ đã thuộc',
            message: 'Tất cả từ vựng trong ngày này đều đã được đánh dấu Đã thuộc. Bạn có muốn ôn lại toàn bộ không?',
            confirmText: 'Ôn lại toàn bộ',
            cancelText: 'Hủy',
            onConfirm: async () => {
              this.currentStudyProfile = 'all'; // Tự động chuyển profile sang all để ôn
              this.prepareFocusForMobile();
              const dayObj = await window.api.getDay(dayId);
              const title = dayObj.data ? dayObj.data.title : `Ngày ${dayId}`;
              this.openStudyRoom(resAll.data, `Ôn lại toàn bộ: ${title}`);
            }
          });
          return;
        }
      }

      alert(`Ngày này chưa có từ vựng nào ${filterText} để ôn tập.`);
    } catch (err) {
      const modal = document.getElementById('modal-study-room');
      if (modal) {
        modal.classList.remove('active');
        modal.style.opacity = '';
      }
      this.hideQuizKeyboard();
      alert('Lỗi tải từ ôn tập: ' + err.message);
    }
  }

  // === BẮT ĐẦU HỌC CHUYÊN SÂU ===
  async startIntensiveStudy() {
    this.studySettings['intensive'] = this.intensiveSettings;
    this.currentStudyProfile = 'intensive'; 
    this.prepareFocusForMobile();
    try {
      const res = await window.api.getIntensiveWords();
      if (res.success && res.data.length > 0) {
        this.openStudyRoom(res.data, '🔥 Ôn tập Chuyên Sâu');
      } else {
        const modal = document.getElementById('modal-study-room');
        if (modal) {
          modal.classList.remove('active');
          modal.style.opacity = '';
        }
        this.hideQuizKeyboard();
        alert('Chưa có từ vựng nào trong danh sách chuyên sâu để ôn tập.');
      }
    } catch (err) {
      const modal = document.getElementById('modal-study-room');
      if (modal) {
        modal.classList.remove('active');
        modal.style.opacity = '';
      }
      this.hideQuizKeyboard();
      alert('Lỗi tải từ chuyên sâu: ' + err.message);
    }
  }

  // === 2. MỞ MODAL CHỌN NGÀY ÔN THEO PHẦN ===
  openSectionStudyModal(sectionId = null) {
    const secId = sectionId || window.treeViewManager?.currentSectionId;
    if (!secId) {
      alert('Vui lòng chọn một Phần trước.');
      return;
    }

    const section = window.treeViewManager.sections.find(s => s.id === secId);
    if (!section || !section.days || section.days.length === 0) {
      alert('Phần này chưa có Ngày nào.');
      return;
    }
    
    this._currentStudySection = section; // Lưu tạm section đang mở modal

    this.renderSectionStudyChecklist();
    document.getElementById('modal-section-study').classList.add('active');
  }

  renderSectionStudyChecklist() {
    if (!this._currentStudySection) return;
    const section = this._currentStudySection;
    const checklist = document.getElementById('section-days-checklist');
    const profileRadio = document.querySelector('input[name="section-study-profile"]:checked');
    const profile = profileRadio ? profileRadio.value : 'all';

    // Giữ nguyên trạng thái checked của các ngày (nếu re-render)
    const existingChecks = new Set(
      Array.from(checklist.querySelectorAll('input[type="checkbox"]:checked')).map(cb => cb.value)
    );
    const isInitialRender = checklist.innerHTML.trim() === '';

    checklist.innerHTML = section.days.map(day => {
      const total = day.totalWords || 0;
      const learned = day.learnedWords || 0;
      let count = 0;
      if (profile === 'all') count = total;
      else if (profile === 'learned') count = learned;
      else if (profile === 'unlearned') count = total - learned;
      
      const checked = isInitialRender ? 'checked' : (existingChecks.has(String(day.id)) ? 'checked' : '');

      return `
      <label class="day-check-item">
        <input type="checkbox" value="${day.id}" ${checked}>
        <span style="font-weight: 500;">${this.escapeHtml(day.title)}</span>
        <span style="font-size: 0.78rem; color: var(--text-muted); margin-left: auto;" data-count="${count}">
          (${count} từ)
        </span>
      </label>
    `}).join('');
    
    this.updateSectionStudyWordCount();
  }

  updateSectionStudyWordCount() {
    const checkedBoxes = document.querySelectorAll('#section-days-checklist input[type="checkbox"]:checked');
    let total = 0;
    checkedBoxes.forEach(cb => {
      const label = cb.closest('.day-check-item');
      if (label) {
        const countSpan = label.querySelector('[data-count]');
        if (countSpan) {
          total += parseInt(countSpan.getAttribute('data-count'), 10) || 0;
        }
      }
    });
    
    const countText = document.getElementById('section-study-total-words');
    if (countText) {
      countText.textContent = `Tổng số từ: ${total} từ`;
    }
  }

  async startSectionStudy() {
    const checkedBoxes = document.querySelectorAll('#section-days-checklist input[type="checkbox"]:checked');
    const dayIds = Array.from(checkedBoxes).map(cb => parseInt(cb.value, 10));

    if (dayIds.length === 0) {
      alert('Vui lòng chọn ít nhất một ngày để ôn tập.');
      return;
    }

    const profileRadio = document.querySelector('input[name="section-study-profile"]:checked');
    const profile = profileRadio ? profileRadio.value : 'all';
    let status = 'all';
    if (profile === 'learned') status = 'learned';
    else if (profile === 'unlearned') status = 'unlearned';

    // Cập nhật profile cho phiên học
    this.currentStudyProfile = profile;

    this.prepareFocusForMobile();

    try {
      const res = await window.api.getWordsByDays(dayIds, status);
      if (!res.success || res.data.length === 0) {
        const modal = document.getElementById('modal-study-room');
        if (modal) {
          modal.classList.remove('active');
          modal.style.opacity = '';
        }
        this.hideQuizKeyboard();
        
        let filterText = '';
        if (profile === 'learned') filterText = 'đã thuộc';
        else if (profile === 'unlearned') filterText = 'chưa thuộc';
        
        alert(`Không tìm thấy từ nào ${filterText} trong các ngày đã chọn.`);
        return;
      }

      document.getElementById('modal-section-study').classList.remove('active');
      this.openStudyRoom(res.data, `Ôn tập Phần (${dayIds.length} ngày)`);
    } catch (err) {
      const modal = document.getElementById('modal-study-room');
      if (modal) {
        modal.classList.remove('active');
        modal.style.opacity = '';
      }
      this.hideQuizKeyboard();
      alert('Lỗi tải từ: ' + err.message);
    }
  }

  // Học chỉ 1 từ duy nhất (khi nhấn đúp vào thẻ Widget)
  startSingleWordStudy(wordObj, studyModes = null) {
    if (!wordObj) return;
    const modes = studyModes || { listening: 1, typing: 1, choice: 1 };
    const listening = Math.max(0, Math.min(10, parseInt(modes.listening ?? 1, 10) || 0));
    const typing = Math.max(0, Math.min(10, parseInt(modes.typing ?? 1, 10) || 0));
    const choice = Math.max(0, Math.min(10, parseInt(modes.choice ?? 1, 10) || 0));

    this.studySettings.widget = {
      listening,
      typing,
      choice: (listening === 0 && typing === 0 && choice === 0) ? 1 : choice,
      ai: 0
    };
    this.currentStudyProfile = 'widget';
    this.prepareFocusForMobile();
    this.openStudyRoom([wordObj], `Widget: ${wordObj.word}`);
  }

  // === 3. MỞ PHÒNG HỌC THEO QUY TẮC 4ENGLISH ===
  openStudyRoom(wordsList, scopeTitle) {
    this.words = wordsList;
    this.scopeTitle = scopeTitle;
    this.loadSettings(); // Tải cài đặt mới nhất
    const modal = document.getElementById('modal-study-room');

    this.initQuizState();
    modal.classList.add('active');
    modal.style.opacity = '1'; // Phục hồi độ mờ
    this.saveSessionState();
    // this.loadAiDataForSession(wordsList); // [AI DISABLED]
    this.nextQuizQuestion();
  }

  initQuizState() {
    this.wordProgressMap.clear();
    this.wrongWords = new Set();
    this.words.forEach(w => {
      this.wordProgressMap.set(w.id, {
        listeningCount: 0,
        typingCount: 0,
        choiceCount: 0,
        aiCount: 0
      });
    });

    const conf = this.currentStudyProfile === 'intensive' ? this.intensiveSettings : this.studySettings[this.currentStudyProfile];
    this.listeningQueue = conf.listening > 0 ? this.shuffle([...this.words]) : [];
    this.typingQueue = conf.listening === 0 && conf.typing > 0 ? this.shuffle([...this.words]) : [];
    this.choiceQueue = conf.listening === 0 && conf.typing === 0 && conf.choice > 0 ? this.shuffle([...this.words]) : [];
    const targetAi = 0; // [AI DISABLED] conf.ai !== undefined ? conf.ai : 1;
    this.aiQueue = [];

    this.currentPhase = null;
    this.setWaitingForTap(false);
    this._choiceAnswered = false;

    document.getElementById('view-congrats').style.display = 'none';
    document.getElementById('view-quiz').style.display = 'block';

    // Đảm bảo thẻ học chính dùng đúng class chuyên biệt study-quiz-card
    const studyCard = document.querySelector('.study-modal-card') || document.getElementById('study-room-card');
    if (studyCard) {
      studyCard.classList.remove('study-summary-card');
      studyCard.classList.add('study-quiz-card');
    }
  }

  // Cập nhật thanh tiến độ theo số lần hoàn thành mục tiêu cài đặt
  updateProgressBar() {
    const conf = this.currentStudyProfile === 'intensive' ? this.intensiveSettings : this.studySettings[this.currentStudyProfile];
    const targetAi = 0; // [AI DISABLED] conf.ai !== undefined ? conf.ai : 1;
    const totalTasks = this.words.length * ((conf.listening || 0) + (conf.typing || 0) + (conf.choice || 0) + targetAi);
    if (totalTasks === 0) return;

    let completedTasks = 0;
    this.words.forEach(w => {
      const p = this.wordProgressMap.get(w.id);
      if (p) {
        completedTasks += Math.min(conf.listening || 0, p.listeningCount || 0);
        completedTasks += Math.min(conf.typing || 0, p.typingCount || 0);
        completedTasks += Math.min(conf.choice || 0, p.choiceCount || 0);
        completedTasks += Math.min(targetAi, p.aiCount || 0);
      }
    });

    const percent = Math.min(100, Math.round((completedTasks / totalTasks) * 100));
    const fill = document.getElementById('study-progress-fill');
    if (fill) {
      fill.style.width = `${percent}%`;
    }
  }

  // Chọn câu hỏi tiếp theo
  nextQuizQuestion() {
    this.setWaitingForTap(false);
    this._choiceAnswered = false;
    const fb = document.getElementById('quiz-feedback-box');
    if (fb) fb.style.display = 'none';

    this.updateProgressBar();
    const conf = this.studySettings[this.currentStudyProfile];

    // 1. Kiểm tra hàng đợi Nghe điền từ
    if (this.listeningQueue.length > 0) {
      this.currentPhase = 'listening';
      const word = this.listeningQueue[0];
      this.currentQuizItem = { word, type: 'listening' };
      this.renderQuizQuestion();
      this.saveSessionState();
      return;
    }

    // 2. Hàng đợi Điền từ
    if (this.typingQueue.length === 0 && conf.typing > 0) {
      const pendingTyping = this.words.filter(w => {
        const p = this.wordProgressMap.get(w.id);
        return p && p.listeningCount >= conf.listening && p.typingCount < conf.typing;
      });
      if (pendingTyping.length > 0) this.typingQueue = this.shuffle([...pendingTyping]);
    }

    if (this.typingQueue.length > 0) {
      this.currentPhase = 'typing';
      const word = this.typingQueue[0];
      this.currentQuizItem = { word, type: 'typing' };
      this.renderQuizQuestion();
      this.saveSessionState();
      return;
    }

    // 3. Hàng đợi Chọn nghĩa
    if (this.choiceQueue.length === 0 && conf.choice > 0) {
      const pendingChoice = this.words.filter(w => {
        const p = this.wordProgressMap.get(w.id);
        return p && p.listeningCount >= conf.listening && p.typingCount >= conf.typing && p.choiceCount < conf.choice;
      });
      if (pendingChoice.length > 0) this.choiceQueue = this.shuffle([...pendingChoice]);
    }

    if (this.choiceQueue.length > 0) {
      this.currentPhase = 'choice';
      const word = this.choiceQueue[0];
      this.currentQuizItem = { word, type: 'choice' };
      this.renderQuizQuestion();
      this.saveSessionState();
      return;
    }

    // 4. Hàng đợi Câu điền từ AI [AI DISABLED]
    const targetAi = 0; // conf.ai !== undefined ? conf.ai : 1;
    if (this.aiQueue.length === 0 && targetAi > 0) {
      const pendingAi = this.words.filter(w => {
        const p = this.wordProgressMap.get(w.id);
        return p && p.listeningCount >= conf.listening && p.typingCount >= conf.typing && p.choiceCount >= conf.choice && (p.aiCount || 0) < targetAi;
      });
      if (pendingAi.length > 0) this.aiQueue = this.shuffle([...pendingAi]);
    }

    if (this.aiQueue.length > 0) {
      this.currentPhase = 'ai';
      const word = this.aiQueue[0];
      this.currentQuizItem = { word, type: 'ai' };
      this.renderQuizQuestion();
      this.saveSessionState();
      return;
    }

    // 5. Kiểm tra lại phòng hờ sai/rớt nhịp (Punishment loop fallback)
    if (conf.listening > 0) {
      const unfinished = this.words.filter(w => {
        const p = this.wordProgressMap.get(w.id);
        return p && p.listeningCount < conf.listening;
      });
      if (unfinished.length > 0) {
        this.listeningQueue = this.shuffle([...unfinished]);
        this.nextQuizQuestion();
        return;
      }
    }
    
    if (conf.typing > 0) {
      const unfinished = this.words.filter(w => {
        const p = this.wordProgressMap.get(w.id);
        return p && p.typingCount < conf.typing;
      });
      if (unfinished.length > 0) {
        this.typingQueue = this.shuffle([...unfinished]);
        this.nextQuizQuestion();
        return;
      }
    }

    if (conf.choice > 0) {
      const unfinished = this.words.filter(w => {
        const p = this.wordProgressMap.get(w.id);
        return p && p.choiceCount < conf.choice;
      });
      if (unfinished.length > 0) {
        this.choiceQueue = this.shuffle([...unfinished]);
        this.nextQuizQuestion();
        return;
      }
    }

    if (targetAi > 0) {
      const unfinished = this.words.filter(w => {
        const p = this.wordProgressMap.get(w.id);
        return p && (p.aiCount || 0) < targetAi;
      });
      if (unfinished.length > 0) {
        this.aiQueue = this.shuffle([...unfinished]);
        this.nextQuizQuestion();
        return;
      }
    }

    // 6. Nếu toàn bộ từ đã pass tất cả các phần -> Kết thúc phiên ôn tập thành công!
    this.clearSessionState();
    this.showCompletionScreen();
  }

  renderQuizQuestion() {
    const item = this.currentQuizItem;
    const w = item.word;
    const progress = this.wordProgressMap.get(w.id) || { listeningCount: 0, typingCount: 0, choiceCount: 0 };

    const badge = document.getElementById('quiz-badge');
    const questionText = document.getElementById('quiz-question-text');
    const questionSubtext = document.getElementById('quiz-question-subtext');
    const audioBtn = document.getElementById('quiz-audio-btn');
    
    const promptContainer = document.getElementById('quiz-prompt-container');
    const listeningContainer = document.getElementById('quiz-listening-container');
    const optionsContainer = document.getElementById('quiz-options-container');
    const typingContainer = document.getElementById('quiz-typing-container');

    // Ẩn badge tiêu đề rườm rà theo yêu cầu của người dùng
    if (badge) badge.style.display = 'none';

    if (item.type === 'listening') {
      // Phần Nghe điền từ: Ẩn hoàn toàn prompt, hiện nút loa to
      if (promptContainer) promptContainer.style.display = 'none';
      if (listeningContainer) listeningContainer.style.display = 'flex';
      
      optionsContainer.style.display = 'none';
      typingContainer.style.display = 'flex';

      const input = document.getElementById('quiz-typing-input');
      input.disabled = false;
      input.readOnly = false;
      input.value = '';

      // Tự động phát âm thanh
      if (window.wordsManager) {
        window.wordsManager.playPronunciation(w.word, w.audioUrl);
      }

      input.focus({ preventScroll: true });
      input.click();
      requestAnimationFrame(() => input.focus({ preventScroll: true }));
      setTimeout(() => input.focus({ preventScroll: true }), 50);

    } else if (item.type === 'typing') {
      // Phần Điền từ: Hiện duy nhất nghĩa tiếng Việt làm câu hỏi, ẩn hoàn toàn phiên âm IPA
      if (promptContainer) promptContainer.style.display = 'flex';
      if (listeningContainer) listeningContainer.style.display = 'none';
      
      questionText.textContent = w.meaning;
      if (questionSubtext) {
        questionSubtext.style.display = 'none';
        questionSubtext.textContent = '';
      }
      audioBtn.style.display = 'none'; // Ẩn audio trước khi trả lời

      optionsContainer.style.display = 'none';
      typingContainer.style.display = 'flex';

      const input = document.getElementById('quiz-typing-input');
      input.disabled = false;
      input.readOnly = false;
      input.value = '';

      input.focus({ preventScroll: true });
      input.click();
      requestAnimationFrame(() => input.focus({ preventScroll: true }));
      setTimeout(() => input.focus({ preventScroll: true }), 50);

    } else if (item.type === 'ai') {
      // Chế độ 4: Câu điền từ AI theo ngữ cảnh (Điền từ vào câu chứa _____)
      if (promptContainer) promptContainer.style.display = 'flex';
      if (listeningContainer) listeningContainer.style.display = 'none';

      let sentenceText = '';
      let hintText = w.meaning;

      // 1. Ưu tiên lấy ngẫu nhiên 1 trong 5 câu đã chuẩn bị sẵn trong CSDL
      if (Array.isArray(w.aiQuestions) && w.aiQuestions.length > 0) {
        const randQ = w.aiQuestions[Math.floor(Math.random() * w.aiQuestions.length)];
        if (randQ && randQ.sentence) {
          sentenceText = randQ.sentence;
          if (randQ.hint) hintText = randQ.hint;
        }
      }

      // 2. Nếu từ chưa có sẵn trong CSDL, lấy từ this.aiData phiên học hiện tại
      if (!sentenceText && this.aiData && Array.isArray(this.aiData.sentences)) {
        const found = this.aiData.sentences.find(s => 
          (s.word && s.word.trim().toLowerCase() === w.word.trim().toLowerCase()) ||
          (s.answer && s.answer.trim().toLowerCase() === w.word.trim().toLowerCase())
        );
        if (found && found.sentence) {
          sentenceText = found.sentence;
          if (found.hint) hintText = found.hint;
        }
      }

      if (sentenceText) {
        questionText.innerHTML = sentenceText.replace(
          /_____/g, 
          '<span style="color: var(--accent-blue); text-decoration: underline; font-weight: 700;">_____</span>'
        );
      } else if (this._aiLoading) {
        questionText.innerHTML = '<span style="color: var(--accent-cyan); font-size: 1rem; font-weight: 600; display: inline-flex; align-items: center; gap: 8px;">⏳ AI đang tạo câu đố theo ngữ cảnh...</span>';
      } else {
        // AI chưa tạo hoặc danh sách bài học chưa có từ này -> Tạo ngay theo yêu cầu qua API (lưu 5 câu vào CSDL)
        questionText.innerHTML = '<span style="color: var(--accent-cyan); font-size: 1rem; font-weight: 600; display: inline-flex; align-items: center; gap: 8px;">⏳ AI đang tạo câu đố theo ngữ cảnh...</span>';
        const currentWordId = w.id;
        window.api.generateAiSentence(w.word, w.meaning)
          .then(res => {
            if (!this.aiData) this.aiData = { sentences: [] };
            if (!Array.isArray(this.aiData.sentences)) this.aiData.sentences = [];
            const genSentence = res?.sentence || res?.data?.sentence || res?.sentences?.[0]?.sentence;
            if (genSentence) {
              this.aiData.sentences.push({
                word: w.word,
                answer: w.word,
                sentence: genSentence,
                hint: res?.hint || res?.data?.hint || w.meaning
              });
              if (this.currentQuizItem && this.currentQuizItem.type === 'ai' && this.currentQuizItem.word.id === currentWordId) {
                questionText.innerHTML = genSentence.replace(
                  /_____/g,
                  '<span style="color: var(--accent-blue); text-decoration: underline; font-weight: 700;">_____</span>'
                );
                if (questionSubtext && (res?.hint || res?.data?.hint)) {
                  questionSubtext.textContent = `💡 Gợi ý nghĩa: ${res.hint || res.data.hint}`;
                }
              }
            } else {
              if (this.currentQuizItem && this.currentQuizItem.type === 'ai' && this.currentQuizItem.word.id === currentWordId) {
                questionText.innerHTML = `Complete the sentence: <span style="color: var(--accent-blue); text-decoration: underline; font-weight: 700;">_____</span>`;
              }
            }
          })
          .catch(e => {
            console.warn('Lỗi tạo câu AI đơn lẻ:', e);
            if (this.currentQuizItem && this.currentQuizItem.type === 'ai' && this.currentQuizItem.word.id === currentWordId) {
              questionText.innerHTML = `Complete the sentence: <span style="color: var(--accent-blue); text-decoration: underline; font-weight: 700;">_____</span>`;
            }
          });
      }

      if (questionSubtext) {
        questionSubtext.style.display = 'block';
        questionSubtext.textContent = `💡 Gợi ý nghĩa: ${hintText}`;
      }
      audioBtn.style.display = 'none';

      optionsContainer.style.display = 'none';
      typingContainer.style.display = 'flex';

      const input = document.getElementById('quiz-typing-input');
      input.disabled = false;
      input.readOnly = false;
      input.value = '';

      input.focus({ preventScroll: true });
      input.click();
      requestAnimationFrame(() => input.focus({ preventScroll: true }));
      setTimeout(() => input.focus({ preventScroll: true }), 50);

    } else {
      // Phần Chọn nghĩa: Hiện từ tiếng Anh, hiện phiên âm IPA và audio
      // Khi câu chọn từ xuất hiện: Tuyệt đối KHÔNG hiển thị bàn phím
      this.hideQuizKeyboard();

      if (promptContainer) promptContainer.style.display = 'flex';
      if (listeningContainer) listeningContainer.style.display = 'none';

      questionText.textContent = w.word;
      if (questionSubtext) {
        if (w.ipa) {
          questionSubtext.style.display = 'block';
          questionSubtext.textContent = w.ipa;
        } else {
          questionSubtext.style.display = 'none';
          questionSubtext.textContent = '';
        }
      }
      audioBtn.style.display = 'inline-flex';

      // Xếp 4 nút thành 1 hàng dọc chuẩn 4English
      optionsContainer.style.display = 'flex';
      typingContainer.style.display = 'none';

      const options = this.generateChoiceOptions(w);
      optionsContainer.innerHTML = options.map((opt, idx) => `
        <button type="button" class="quiz-option-btn" onclick="studyManager.handleChoiceAnswer(event, '${this.escapeJs(opt.text)}', ${opt.isCorrect})">
          <span class="quiz-opt-letter">${String.fromCharCode(65 + idx)}</span>
          <span class="quiz-opt-text">${this.escapeHtml(opt.text)}</span>
        </button>
      `).join('');
    }
  }

  generateChoiceOptions(correctWord) {
    const wrongOptions = [];

    // Lọc bỏ từ hiện tại
    const otherWords = this.words.filter(w => w.id !== correctWord.id);
    
    // Thuật toán O(1) ngẫu nhiên thay vì shuffle toàn bộ danh sách O(N) gây giật lag
    for (let i = 0; i < 15; i++) {
      if (wrongOptions.length >= 3 || otherWords.length === 0) break;
      
      const randIdx = Math.floor(Math.random() * otherWords.length);
      const other = otherWords[randIdx];
      
      if (!wrongOptions.some(o => o.text === other.meaning) && other.meaning !== correctWord.meaning) {
        wrongOptions.push({ text: other.meaning, isCorrect: false });
        otherWords.splice(randIdx, 1); // Loại bỏ để không bị chọn lại
      }
    }

    const dummyMeanings = ['thành công', 'sáng tạo', 'kiên trì', 'phát triển', 'quan trọng', 'hạnh phúc', 'nỗ lực', 'thay đổi', 'chính xác', 'cơ hội'];
    // Lấy thêm từ nghĩa giả lập nếu chưa đủ
    while (wrongOptions.length < 3 && dummyMeanings.length > 0) {
      const randIdx = Math.floor(Math.random() * dummyMeanings.length);
      const dummy = dummyMeanings[randIdx];
      
      if (!wrongOptions.some(o => o.text === dummy) && dummy !== correctWord.meaning) {
        wrongOptions.push({ text: dummy, isCorrect: false });
      }
      dummyMeanings.splice(randIdx, 1);
    }

    // Explicitly place the correct answer at a random index to guarantee randomness
    // without relying on array shuffle behavior
    const insertIndex = Math.floor(Math.random() * (wrongOptions.length + 1));
    wrongOptions.splice(insertIndex, 0, { text: correctWord.meaning, isCorrect: true });

    return wrongOptions;
  }

  handleChoiceAnswer(event, selectedText, isCorrect) {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }
    this.hideQuizKeyboard();
    if (this.waitingForTap || this._choiceAnswered) return;
    this._choiceAnswered = true;

    const buttons = document.querySelectorAll('.quiz-option-btn');
    buttons.forEach(btn => {
      btn.classList.add('disabled');
      btn.style.pointerEvents = 'none';
      if (btn.innerText.includes(this.currentQuizItem.word.meaning)) {
        btn.classList.add('correct');
      } else if (btn.innerText.includes(selectedText) && !isCorrect) {
        btn.classList.add('incorrect');
      }
    });

    this.processAnswerResult(isCorrect, 'choice');
  }

  handleTypingSubmit() {
    // Nếu đang trong trạng thái chờ để sang câu tiếp theo -> chuyển câu ngay
    if (this.waitingForTap) {
      this.advanceToNextQuestion();
      return;
    }

    const input = document.getElementById('quiz-typing-input');
    // Chuẩn hóa: trim và loại bỏ khoảng trắng thừa ở giữa các từ
    const val = input ? input.value.trim().replace(/\s+/g, ' ').toLowerCase() : '';
    const correctWord = this.currentQuizItem.word.word.trim().replace(/\s+/g, ' ').toLowerCase();

    const isCorrect = val === correctWord;

    this.processAnswerResult(isCorrect, this.currentQuizItem.type);
  }

  processAnswerResult(isCorrect, type) {
    const feedbackBox = document.getElementById('quiz-feedback-box');
    const wordObj = this.currentQuizItem.word;
    const progress = this.wordProgressMap.get(wordObj.id) || { listeningCount: 0, typingCount: 0, choiceCount: 0 };
    const conf = this.studySettings[this.currentStudyProfile];
    const isTypingMode = type === 'typing' || type === 'listening' || type === 'ai';

    // Phát âm thanh NGAY LẬP TỨC để trình duyệt iOS ghi nhận đây là kết quả của user gesture.
    // Ngoại trừ phần nghe điền (listening) để tránh loạn âm với câu tiếp theo
    if (window.wordsManager && type !== 'listening') {
      window.wordsManager.playPronunciation(wordObj.word, wordObj.audioUrl);
    }

    // NẾU LÀ DẠNG ĐIỀN TỪ (typing/listening/ai) VÀ TRẢ LỜI ĐÚNG:
    // Chuyển ngay sang câu tiếp theo, KHÔNG hiển thị đáp án và KHÔNG ẩn bàn phím
    if (isTypingMode && isCorrect) {
      if (feedbackBox) {
        feedbackBox.style.display = 'none';
        feedbackBox.textContent = '';
      }

      if (type === 'listening') {
        progress.listeningCount = (progress.listeningCount || 0) + 1;
        this.listeningQueue.shift();
        if (progress.listeningCount < conf.listening) {
          this.listeningQueue.push(wordObj);
        }
      } else if (type === 'typing') {
        progress.typingCount = (progress.typingCount || 0) + 1;
        this.typingQueue.shift();
        if (progress.typingCount < conf.typing) {
          this.typingQueue.push(wordObj);
        }
      } else {
        progress.aiCount = (progress.aiCount || 0) + 1;
        this.aiQueue.shift();
        const targetAi = conf.ai !== undefined ? conf.ai : 1;
        if (progress.aiCount < targetAi) {
          this.aiQueue.push(wordObj);
        }
      }

      this.updateProgressBar();
      this.saveSessionState();

      // Sang câu tiếp theo ngay lập tức, giữ bàn phím mở
      this.advanceToNextQuestion();
      return;
    }

    feedbackBox.style.display = 'block';

    if (isCorrect) {
      feedbackBox.style.background = 'rgba(52, 199, 89, 0.15)';
      feedbackBox.style.color = '#34c759';
      feedbackBox.style.border = '1px solid rgba(52, 199, 89, 0.3)';

      if (type === 'listening') {
        progress.listeningCount = (progress.listeningCount || 0) + 1;
        this.listeningQueue.shift();
        if (progress.listeningCount < conf.listening) {
          this.listeningQueue.push(wordObj);
        }
      } else if (type === 'typing') {
        progress.typingCount = (progress.typingCount || 0) + 1;
        this.typingQueue.shift();
        if (progress.typingCount < conf.typing) {
          this.typingQueue.push(wordObj);
        }
      } else if (type === 'choice') {
        progress.choiceCount = (progress.choiceCount || 0) + 1;
        this.choiceQueue.shift();
        if (progress.choiceCount < conf.choice) {
          this.choiceQueue.push(wordObj);
        }
      } else {
        progress.aiCount = (progress.aiCount || 0) + 1;
        this.aiQueue.shift();
        const targetAi = conf.ai !== undefined ? conf.ai : 1;
        if (progress.aiCount < targetAi) {
          this.aiQueue.push(wordObj);
        }
      }

      feedbackBox.textContent = 'Chính xác';

    } else {
      // Khi sai: Bàn phím vẫn không mất (không ẩn bàn phím) đối với dạng điền từ để người dùng có thể nhấn Enter sang câu tiếp theo
      if (isTypingMode) {
        const input = document.getElementById('quiz-typing-input');
        if (input) {
          input.disabled = false;
          input.readOnly = false;
          input.focus({ preventScroll: true });
        }
      } else {
        // Đối với câu trắc nghiệm (chọn từ) sai: Tuyệt đối KHÔNG hiển thị bàn phím
        this.hideQuizKeyboard();
      }

      // QUY TẮC PHẠT MỚI: Reset tiến trình và bắt ôn lại theo config đã chọn
      progress.listeningCount = 0;
      progress.typingCount = 0;
      progress.choiceCount = 0;
      progress.aiCount = 0;
      if (!this.wrongWords) this.wrongWords = new Set();
      this.wrongWords.add(wordObj.id);

      feedbackBox.style.background = 'rgba(255, 69, 58, 0.15)';
      feedbackBox.style.color = '#ff6b6b';
      feedbackBox.style.border = '1px solid rgba(255, 69, 58, 0.3)';

      const targetAi = conf.ai !== undefined ? conf.ai : 1;

      if (type === 'listening') {
        const failedWord = this.listeningQueue.shift();
        if (conf.listening > 0) this.listeningQueue.push(failedWord);
        feedbackBox.textContent = `Sai, từ đúng: ${wordObj.word}`;
      } else if (type === 'typing') {
        const failedWord = this.typingQueue.shift();
        if (conf.listening > 0) this.listeningQueue.push(failedWord);
        else if (conf.typing > 0) this.typingQueue.push(failedWord);
        feedbackBox.textContent = `Sai, từ đúng: ${wordObj.word}`;
      } else if (type === 'choice') {
        const failedWord = this.choiceQueue.shift();
        if (conf.listening > 0) this.listeningQueue.push(failedWord);
        else if (conf.typing > 0) this.typingQueue.push(failedWord);
        else if (conf.choice > 0) this.choiceQueue.push(failedWord);
        feedbackBox.textContent = `Sai, từ đúng: ${wordObj.meaning}`;
      } else {
        const failedWord = this.aiQueue.shift();
        if (conf.listening > 0) this.listeningQueue.push(failedWord);
        else if (conf.typing > 0) this.typingQueue.push(failedWord);
        else if (conf.choice > 0) this.choiceQueue.push(failedWord);
        else if (targetAi > 0) this.aiQueue.push(failedWord);
        feedbackBox.textContent = `Sai, từ đúng: ${wordObj.word}`;
      }
    }

    this.updateProgressBar();
    this.saveSessionState();

    // Dừng chuyển câu ngay trong cú click hiện tại, cho phép người dùng quan sát kết quả đúng/sai.
    // Kích hoạt chế độ cho phép nhấn vào BẤT KỲ ĐÂU trên toàn màn hình để chuyển sang câu tiếp theo.
    this.setWaitingForTap(false);
    setTimeout(() => {
      this.setWaitingForTap(true);
    }, 50);
  }

  advanceToNextQuestion() {
    this.nextQuizQuestion();
  }

  // === 4. KHI ÔN TẬP XONG: HIỂN THỊ DANH SÁCH CÁC TỪ VỪA HỌC KÈM NÚT SỬA TRẠNG THÁI ===
  showCompletionScreen() {
    this.clearSessionState();
    this.setWaitingForTap(false);
    this.hideQuizKeyboard();

    // Phát nhạc chúc mừng "teo tèo teo téo teooo" vui nhộn khi giao diện xuất hiện
    this.playVictoryFanfare();

    // Nếu học từ Widget -> tự động đổi sang từ mới cho Widget
    if (this.currentStudyProfile === 'widget' && this.words.length > 0 && window.api?.advanceWidgetWord) {
      window.api.advanceWidgetWord(this.words[0].id).catch(() => {});
    }
    
    // Cập nhật DOM nhanh gọn bằng requestAnimationFrame để không giật lag
    requestAnimationFrame(() => {
      document.getElementById('view-quiz').style.display = 'none';
      const congratsView = document.getElementById('view-congrats');
      if (congratsView) {
        congratsView.style.display = 'flex';
        congratsView.style.flexDirection = 'column';
      }

      // Chuyển thẻ sang class chuyên biệt study-summary-card để nới rộng không gian cho thẻ con
      const studyCard = document.querySelector('.study-modal-card') || document.getElementById('study-room-card');
      if (studyCard) {
        studyCard.classList.remove('study-quiz-card');
        studyCard.classList.add('study-summary-card');
      }

      const fill = document.getElementById('study-progress-fill');
      if (fill) fill.style.width = '100%';

      const correctList = this.words.filter(w => !this.wrongWords || !this.wrongWords.has(w.id));
      const wrongList = this.words.filter(w => this.wrongWords && this.wrongWords.has(w.id));

      // Cập nhật số lượng các từ đúng và cần ôn lại
      const countCorrect = document.getElementById('summary-count-correct');
      if (countCorrect) countCorrect.textContent = `${correctList.length} từ`;
      const countWrong = document.getElementById('summary-count-wrong');
      if (countWrong) countWrong.textContent = `${wrongList.length} từ`;

      const tbody = document.getElementById('summary-words-tbody');
      if (tbody) {
        let correctHtml = '';
        if (correctList.length === 0) {
          correctHtml = `<tr class="summary-empty-row"><td colspan="4" class="summary-empty-cell">Chưa có từ nào đúng hoàn toàn. Cố lên nhé!</td></tr>`;
        } else {
          for (let i = 0; i < correctList.length; i++) {
            const w = correctList[i];
            correctHtml += `
              <tr>
                <td class="col-idx" style="color: var(--text-muted); font-weight: 600;">${i + 1}</td>
                <td class="col-word">
                  <div style="font-weight: 700; color: #ffffff; font-size: 0.95rem; line-height: 1.3;">${this.escapeHtml(w.word)}</div>
                  ${w.ipa ? `<div style="font-size: 0.8rem; color: var(--accent-cyan); font-family: monospace;">${this.escapeHtml(w.ipa)}</div>` : ''}
                </td>
                <td class="col-status">
                  <label class="ios-switch ios-switch-sm" title="Gạt để chuyển trạng thái">
                    <input type="checkbox" ${w.isLearned ? 'checked' : ''} onchange="studyManager.toggleWordLearnedSummary(${w.id}, this.checked, this)">
                    <span class="ios-slider"></span>
                  </label>
                </td>
                <td class="col-action">
                  <button type="button" class="btn ${w.isIntensive ? 'btn-primary' : 'btn-secondary'}" style="padding: 4px 12px; font-size: 1.1rem; border-radius: 4px; font-weight: bold; line-height: 1;" onclick="studyManager.toggleWordIntensiveSummary(${w.id}, this)">
                    ${w.isIntensive ? '-' : '+'}
                  </button>
                </td>
              </tr>
            `;
          }
        }
        tbody.innerHTML = correctHtml;
      }

      // Render các từ sai
      const wrongTbody = document.getElementById('summary-wrong-words-tbody');
      if (wrongTbody) {
        let wrongHtml = '';
        if (wrongList.length === 0) {
          wrongHtml = `<tr class="summary-empty-row"><td colspan="4" class="summary-empty-cell">🎉 Tuyệt vời! Bạn không sai từ nào.</td></tr>`;
        } else {
          for (let i = 0; i < wrongList.length; i++) {
            const w = wrongList[i];
            wrongHtml += `
              <tr>
                <td class="col-idx" style="color: var(--text-muted); font-weight: 600;">${i + 1}</td>
                <td class="col-word">
                  <div style="font-weight: 700; color: #ffffff; font-size: 0.95rem; line-height: 1.3;">${this.escapeHtml(w.word)}</div>
                  ${w.ipa ? `<div style="font-size: 0.8rem; color: var(--accent-cyan); font-family: monospace;">${this.escapeHtml(w.ipa)}</div>` : ''}
                </td>
                <td class="col-status">
                  <label class="ios-switch ios-switch-sm" title="Gạt để chuyển trạng thái">
                    <input type="checkbox" ${w.isLearned ? 'checked' : ''} onchange="studyManager.toggleWordLearnedSummary(${w.id}, this.checked, this)">
                    <span class="ios-slider"></span>
                  </label>
                </td>
                <td class="col-action">
                  <button type="button" class="btn ${w.isIntensive ? 'btn-primary' : 'btn-secondary'}" style="padding: 4px 12px; font-size: 1.1rem; border-radius: 4px; font-weight: bold; line-height: 1;" onclick="studyManager.toggleWordIntensiveSummary(${w.id}, this)">
                    ${w.isIntensive ? '-' : '+'}
                  </button>
                </td>
              </tr>
            `;
          }
        }
        wrongTbody.innerHTML = wrongHtml;
      }
    });
  }

  // === ÂM THANH CHÚC MỪNG "TEO TÈO TEO" (VICTORY FANFARE) ===
  playVictoryFanfare() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      if (ctx.state === 'suspended') {
        ctx.resume();
      }

      const now = ctx.currentTime;
      // Giai điệu chúc mừng tươi vui "tèo teo téo teooo!"
      // Nốt: Sol4 -> Đô5 -> Mi5 -> Sol5 -> Đô6 (kèm Mi6 hòa âm)
      const notes = [
        { f: 392.00, start: 0.00, dur: 0.12, gain: 0.22 }, // G4  (tèo)
        { f: 523.25, start: 0.12, dur: 0.12, gain: 0.26 }, // C5  (teo)
        { f: 659.25, start: 0.24, dur: 0.12, gain: 0.26 }, // E5  (tèo)
        { f: 783.99, start: 0.36, dur: 0.14, gain: 0.28 }, // G5  (téo)
        { f: 1046.50, start: 0.50, dur: 0.55, gain: 0.32 }, // C6  (teooo!)
        { f: 1318.51, start: 0.50, dur: 0.55, gain: 0.18 }  // E6  (hoà âm vang ấm)
      ];

      const masterGain = ctx.createGain();
      masterGain.gain.setValueAtTime(0.35, now);
      masterGain.connect(ctx.destination);

      notes.forEach(n => {
        const osc = ctx.createOscillator();
        const noteGain = ctx.createGain();

        // Âm sắc triangle mềm mại, vui nhộn kiểu retro game/marimba
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(n.f, now + n.start);

        noteGain.gain.setValueAtTime(0.001, now + n.start);
        noteGain.gain.linearRampToValueAtTime(n.gain, now + n.start + 0.02);
        noteGain.gain.exponentialRampToValueAtTime(0.001, now + n.start + n.dur);

        osc.connect(noteGain);
        noteGain.connect(masterGain);

        osc.start(now + n.start);
        osc.stop(now + n.start + n.dur);
      });

      // Tự động đóng AudioContext sau khi âm thanh kết thúc
      setTimeout(() => {
        try { ctx.close(); } catch (e) { }
      }, 1300);
    } catch (e) { }
  }

  async toggleWordIntensiveSummary(wordId, buttonElement) {
    try {
      buttonElement.disabled = true;
      const originalHtml = buttonElement.innerHTML;
      buttonElement.innerHTML = '...';
      const res = await window.api.toggleWordIntensive(wordId);
      if (res.success) {
        const isIntensive = res.data.isIntensive;
        const w = this.words.find(x => x.id === wordId);
        if (w) w.isIntensive = isIntensive;
        
        if (isIntensive) {
          buttonElement.innerHTML = '-';
          buttonElement.className = 'btn btn-primary';
        } else {
          buttonElement.innerHTML = '+';
          buttonElement.className = 'btn btn-secondary';
        }
        
        // Cập nhật lại UI ở bảng Học chuyên sâu ngoài màn hình nếu cần
        if (window.loadIntensiveData) {
          window.loadIntensiveData();
        }
      } else {
        alert('Lỗi cập nhật chuyên sâu: ' + (res.message || ''));
        buttonElement.innerHTML = originalHtml;
      }
    } catch (err) {
      alert('Lỗi: ' + err.message);
      buttonElement.innerHTML = '+';
    } finally {
      buttonElement.disabled = false;
    }
  }

  async toggleWordLearnedSummary(wordId, newStatus, element = null) {
    try {
      const res = await window.api.toggleWordLearned(wordId);
      if (res.success) {
        const w = this.words.find(x => x.id === wordId);
        if (w) w.isLearned = res.data.isLearned;

        if (window.treeViewManager) window.treeViewManager.loadTree();
        if (window.wordsManager && window.treeViewManager?.currentDayId) {
          window.wordsManager.loadWords(window.treeViewManager.currentDayId);
        }
      } else {
        alert('Lỗi cập nhật trạng thái: ' + (res.message || 'Lỗi không xác định'));
        if (element) element.checked = !newStatus;
      }
    } catch (err) {
      alert('Lỗi cập nhật trạng thái: ' + err.message);
      if (element) element.checked = !newStatus;
    }
  }

  async loadAiDataForSession(wordsList) {
    this.aiData = null;
    this._aiLoading = true;
    const btnReading = document.getElementById('btn-study-reading-passage');
    if (btnReading) btnReading.style.display = 'none';

    if (!wordsList || wordsList.length === 0) {
      this._aiLoading = false;
      return;
    }

    try {
      const dayId = window.treeViewManager?.currentDayId || null;
      const res = await window.api.aiGenerate(wordsList, 'both', dayId);
      if (res && res.success) {
        this.aiData = res;
        if (btnReading && res.passage) {
          btnReading.style.display = 'inline-flex';
        }
        // Nếu hiện tại đang ở câu hỏi AI, tự động re-render để hiển thị câu hỏi AI vừa tạo
        if (this.currentQuizItem && this.currentQuizItem.type === 'ai') {
          this.renderQuizQuestion();
        }
      }
    } catch (err) {
      console.warn('AI generate error (graceful fallback):', err);
    } finally {
      this._aiLoading = false;
    }
  }

  async regenerateReadingPassage() {
    if (!this.words || this.words.length === 0) return;
    const btn = document.getElementById('btn-study-refresh-passage');
    const content = document.getElementById('study-reading-content');
    if (btn) btn.disabled = true;
    if (content) content.innerHTML = '<div style="text-align:center; padding: 24px; color: var(--text-muted);">⏳ Đang dùng AI tạo bài đọc mới theo ngữ cảnh...</div>';

    try {
      const dayId = window.treeViewManager?.currentDayId || null;
      const res = await window.api.aiGenerate(this.words, 'passage', dayId);
      if (res && res.success && res.passage) {
        if (!this.aiData) this.aiData = {};
        this.aiData.passage = res.passage;
        this.renderReadingContent(res.passage);
        if (window.showToast) window.showToast('Đã tạo lại bài đọc AI thành công!');
      } else {
        if (window.showToast) window.showToast('Không thể tạo bài đọc AI.');
        if (content && this.aiData?.passage) this.renderReadingContent(this.aiData.passage);
      }
    } catch (e) {
      if (window.showToast) window.showToast('Lỗi khi gọi AI tạo bài đọc.');
      if (content && this.aiData?.passage) this.renderReadingContent(this.aiData.passage);
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  openReadingModal() {
    if (!this.aiData || !this.aiData.passage) {
      if (window.showToast) window.showToast('Chưa có bài đọc AI cho buổi học này.');
      return;
    }
    const modal = document.getElementById('modal-study-reading');
    this.renderReadingContent(this.aiData.passage);
    modal?.classList.add('active');
  }

  renderReadingContent(passage) {
    const content = document.getElementById('study-reading-content');
    if (!content) return;

    // Tách các từ tiếng Anh để người dùng bấm vào xem popup tra nghĩa
    const tokens = passage.split(/(\b[a-zA-Z]+(?:'[a-zA-Z]+)?\b)/g);
    content.innerHTML = tokens.map(token => {
      if (/^[a-zA-Z]+(?:'[a-zA-Z]+)?$/.test(token)) {
        return `<span class="reading-word" data-word="${this.escapeHtml(token)}">${this.escapeHtml(token)}</span>`;
      }
      return this.escapeHtml(token).replace(/\n/g, '<br>');
    }).join('');

    // Gắn sự kiện click cho từng từ
    content.querySelectorAll('.reading-word').forEach(el => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        this.showWordPopup(el, el.getAttribute('data-word'));
      });
    });
  }

  showWordPopup(targetEl, wordText) {
    const popup = document.getElementById('reading-word-popup');
    const wordTitle = document.getElementById('popup-word-text');
    const wordIpa = document.getElementById('popup-word-ipa');
    const wordMeaning = document.getElementById('popup-word-meaning');
    const audioBtn = document.getElementById('popup-audio-btn');
    if (!popup || !wordTitle) return;

    const lower = wordText.toLowerCase();
    // Tìm trong danh sách từ đang học
    const matched = this.words.find(w => w.word.toLowerCase() === lower);

    wordTitle.textContent = wordText;
    if (matched) {
      wordIpa.textContent = matched.ipa ? `/${matched.ipa}/` : '';
      wordMeaning.textContent = matched.meaning || '';
      audioBtn.onclick = (e) => {
        e.stopPropagation();
        if (window.wordsManager) window.wordsManager.playPronunciation(matched.word, matched.audioUrl);
      };
    } else {
      wordIpa.textContent = '';
      wordMeaning.textContent = 'Từ bổ trợ trong ngữ cảnh';
      audioBtn.onclick = (e) => {
        e.stopPropagation();
        if (window.wordsManager) window.wordsManager.playPronunciation(wordText);
      };
    }

    popup.style.display = 'block';

    // Định vị popup tương đối với targetEl
    const rect = targetEl.getBoundingClientRect();
    const modalBody = targetEl.closest('.modal-body') || document.body;
    const bodyRect = modalBody.getBoundingClientRect();
    popup.style.left = Math.max(10, rect.left - bodyRect.left) + 'px';
    popup.style.top = Math.max(10, rect.bottom - bodyRect.top + 6) + 'px';
  }

  shuffle(array) {
    const arr = [...array];
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const temp = arr[i];
      arr[i] = arr[j];
      arr[j] = temp;
    }
    return arr;
  }

  escapeHtml(str) {
    if (!str) return '';
    return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  escapeJs(str) {
    if (!str) return '';
    return str.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/"/g, '\\"').replace(/\n/g, ' ');
  }
}

window.studyManager = new StudyManager();
