const express = require('express');
const router = express.Router();
const { Op } = require('sequelize');
const { Word, GameState } = require('../models');

const WIDGET_SETTINGS_KEY = 'widget_settings_default';

const DEFAULT_WIDGET_SETTINGS = {
  filter: 'unlearned', // 'all' | 'unlearned' | 'learned'
  studyModes: {
    listening: 1,
    typing: 1,
    choice: 1
  },
  themeId: 'classic-light',
  refreshMinutes: 30, // 0 = chỉ đổi khi nhấn
  currentWordId: null,
  slotWordIds: {},
  slotStates: {}
};

const MEMSY_THEMES = {
  'classic-light': {
    id: 'classic-light',
    name: 'Trắng Kem',
    bg: '#F8F7F4',
    text: '#1A1A1E',
    subtext: '#6E6E73',
    border: '#E5E5EA'
  },
  'midnight-dark': {
    id: 'midnight-dark',
    name: 'Than Tối',
    bg: '#1C1C1E',
    text: '#FFFFFF',
    subtext: '#A1A1A6',
    border: '#2C2C2E'
  },
  'sky-pastel': {
    id: 'sky-pastel',
    name: 'Xanh Da Trời',
    bg: '#E8F1FA',
    text: '#102A43',
    subtext: '#486581',
    border: '#C5DCF2'
  },
  'sage-mint': {
    id: 'sage-mint',
    name: 'Xanh Bạc Hà',
    bg: '#E6F4EA',
    text: '#133A27',
    subtext: '#3E6B54',
    border: '#C3E6CD'
  },
  'soft-lavender': {
    id: 'soft-lavender',
    name: 'Tím Oải Hương',
    bg: '#F2ECFA',
    text: '#2B1B47',
    subtext: '#5E4B7A',
    border: '#DECFF2'
  },
  'warm-butter': {
    id: 'warm-butter',
    name: 'Vàng Bơ',
    bg: '#FDF6E2',
    text: '#3D2E0A',
    subtext: '#7A632B',
    border: '#F2E2B6'
  }
};

async function loadWidgetSettings() {
  try {
    const record = await GameState.findOne({ where: { key: WIDGET_SETTINGS_KEY } });
    if (record && record.data) {
      const parsed = JSON.parse(record.data);
      return {
        ...DEFAULT_WIDGET_SETTINGS,
        ...parsed,
        studyModes: {
          ...DEFAULT_WIDGET_SETTINGS.studyModes,
          ...(parsed.studyModes || {})
        }
      };
    }
  } catch (e) {
    console.warn('[Widget] Failed to load settings:', e.message);
  }
  return { ...DEFAULT_WIDGET_SETTINGS, studyModes: { ...DEFAULT_WIDGET_SETTINGS.studyModes } };
}

async function saveWidgetSettingsRecord(nextSettings) {
  const existing = await GameState.findOne({ where: { key: WIDGET_SETTINGS_KEY } });
  if (existing) {
    existing.data = JSON.stringify(nextSettings);
    existing.clientUpdatedAt = Date.now();
    await existing.save();
  } else {
    await GameState.create({
      key: WIDGET_SETTINGS_KEY,
      slot: 'default',
      gameType: 'widget',
      data: JSON.stringify(nextSettings),
      clientUpdatedAt: Date.now()
    });
  }
}

// GET /api/widget/settings
router.get('/settings', async (req, res) => {
  try {
    const settings = await loadWidgetSettings();
    res.json({ success: true, data: settings, themes: Object.values(MEMSY_THEMES) });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// POST /api/widget/settings
router.post('/settings', async (req, res) => {
  try {
    const current = await loadWidgetSettings();
    const { filter, studyModes, themeId, refreshMinutes } = req.body || {};

    const nextSettings = {
      filter: ['all', 'unlearned', 'learned'].includes(filter) ? filter : current.filter,
      studyModes: {
        listening: Math.max(0, Math.min(10, parseInt(studyModes?.listening ?? current.studyModes.listening, 10) || 0)),
        typing: Math.max(0, Math.min(10, parseInt(studyModes?.typing ?? current.studyModes.typing, 10) || 0)),
        choice: Math.max(0, Math.min(10, parseInt(studyModes?.choice ?? current.studyModes.choice, 10) || 0))
      },
      themeId: MEMSY_THEMES[themeId] ? themeId : current.themeId,
      refreshMinutes: refreshMinutes !== undefined
        ? Math.max(0, Math.min(1440, parseInt(refreshMinutes, 10) || 0))
        : (current.refreshMinutes ?? 30),
      currentWordId: current.currentWordId ?? null,
      slotWordIds: current.slotWordIds || {},
      slotStates: current.slotStates || {}
    };

    await saveWidgetSettingsRecord(nextSettings);

    res.json({ success: true, data: nextSettings });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Helper: chọn và lưu từ tiếp theo cho Widget
async function pickAndSaveWidgetWord(settings, filter, excludeId = null) {
  const where = {};
  if (filter === 'learned') where.isLearned = true;
  else if (filter === 'unlearned') where.isLearned = false;

  const words = await Word.findAll({
    where,
    attributes: ['id', 'word', 'ipa', 'meaning', 'example', 'audioUrl', 'isLearned'],
    order: [['id', 'ASC']]
  });

  if (words.length === 0) {
    return { picked: null, totalCount: 0 };
  }

  let pool = words;
  if (excludeId && words.length > 1) {
    const filtered = words.filter(w => w.id !== excludeId);
    if (filtered.length > 0) pool = filtered;
  }

  const picked = pool[Math.floor(Math.random() * pool.length)];
  if (picked && picked.id !== settings.currentWordId) {
    settings.currentWordId = picked.id;
    await saveWidgetSettingsRecord(settings);
  }

  return { picked, totalCount: words.length };
}

// GET /api/widget/word - Lấy từ hiện tại trên Widget (hoặc chọn từ mới nếu chưa có)
router.get('/word', async (req, res) => {
  try {
    const settings = await loadWidgetSettings();
    const filter = ['all', 'unlearned', 'learned'].includes(req.query.filter)
      ? req.query.filter
      : settings.filter;
    const forceNext = req.query.next === '1';
    const slot = req.query.slot ? String(req.query.slot).trim() : '1';
    const excludeId = req.query.excludeId ? parseInt(req.query.excludeId, 10) : null;

    const where = {};
    if (filter === 'learned') where.isLearned = true;
    else if (filter === 'unlearned') where.isLearned = false;

    const words = await Word.findAll({
      where,
      attributes: ['id', 'word', 'ipa', 'meaning', 'example', 'audioUrl', 'isLearned'],
      order: [['id', 'ASC']]
    });

    if (words.length === 0) {
      return res.json({
        success: true,
        data: null,
        totalCount: 0,
        settings,
        theme: MEMSY_THEMES[settings.themeId] || MEMSY_THEMES['classic-light']
      });
    }

    const slotStates = { ...(settings.slotStates || {}) };
    const slotState = slotStates[slot] || null;
    const savedId = slotState?.wordId || (settings.slotWordIds && settings.slotWordIds[slot]) || null;
    const refreshMinutes = settings.refreshMinutes !== undefined ? settings.refreshMinutes : 30;
    const isExpired = refreshMinutes > 0 && slotState?.updatedAt
      ? (Date.now() - slotState.updatedAt >= refreshMinutes * 60 * 1000)
      : false;

    let picked = null;
    if (!forceNext && !excludeId && !isExpired && savedId) {
      picked = words.find(w => w.id === savedId) || null;
    }

    if (!picked) {
      let pool = words;
      const usedOtherIds = Object.entries(slotStates)
        .filter(([k]) => k !== slot)
        .map(([, v]) => v?.wordId)
        .filter(Boolean);
      const avoidIds = new Set([excludeId, savedId, ...usedOtherIds].filter(Boolean));
      if (words.length > 1) {
        const filtered = words.filter(w => !avoidIds.has(w.id));
        if (filtered.length > 0) {
          pool = filtered;
        } else if (savedId) {
          const notSame = words.filter(w => w.id !== savedId);
          if (notSame.length > 0) pool = notSame;
        }
      }
      picked = pool[Math.floor(Math.random() * pool.length)];
      slotStates[slot] = { wordId: picked.id, updatedAt: Date.now() };
      settings.slotStates = slotStates;
      settings.slotWordIds = { ...(settings.slotWordIds || {}), [slot]: picked.id };
      if (slot === '1') settings.currentWordId = picked.id;
      await saveWidgetSettingsRecord(settings);
    }

    res.json({
      success: true,
      data: picked,
      totalCount: words.length,
      settings,
      theme: MEMSY_THEMES[settings.themeId] || MEMSY_THEMES['classic-light']
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// POST /api/widget/next - Đổi sang từ khác sau khi học xong từ hiện tại
router.post('/next', async (req, res) => {
  try {
    const settings = await loadWidgetSettings();
    const excludeId = req.body?.excludeId ? parseInt(req.body.excludeId, 10) : settings.currentWordId;
    const { picked, totalCount } = await pickAndSaveWidgetWord(settings, settings.filter, excludeId);

    res.json({
      success: true,
      data: picked,
      totalCount,
      theme: MEMSY_THEMES[settings.themeId] || MEMSY_THEMES['classic-light']
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// GET /api/widget/word/:id - Lấy chi tiết 1 từ để mở giao diện học chỉ từ đó
router.get('/word/:id', async (req, res) => {
  try {
    const word = await Word.findByPk(req.params.id);
    if (!word) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy từ vựng.' });
    }
    res.json({ success: true, data: word });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

module.exports = router;
