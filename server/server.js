const express = require('express');
const path = require('path');
const cors = require('cors');
const fs = require('fs');
const fetch = require('node-fetch');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Load keywords-urls database
let keywordsData = {};
try {
  const dataPath = path.join(__dirname, 'keywords-urls.json');
  keywordsData = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
  console.log('[INFO] ✅ База данных ключевых слов загружена');
} catch (err) {
  console.error('[ERROR] ❌ Ошибка при загрузке базы данных:', err.message);
  keywordsData = {};
}

// Logging middleware
app.use((req, res, next) => {
  const timestamp = new Date().toISOString();
  console.log(`[${timestamp}] ${req.method} ${req.path}`);
  next();
});

// API Routes

/**
 * GET /api/search?keyword=<keyword>
 * Поиск URL по ключевому слову
 */
app.get('/api/search', (req, res) => {
  const { keyword } = req.query;

  // Валидация входных данных
  if (!keyword || typeof keyword !== 'string' || keyword.trim() === '') {
    return res.status(400).json({
      success: false,
      error: 'Ключевое слово не может быть пустым',
      code: 'EMPTY_KEYWORD'
    });
  }

  const normalizedKeyword = keyword.toLowerCase().trim();

  // Поиск в базе данных
  if (keywordsData[normalizedKeyword]) {
    const urls = keywordsData[normalizedKeyword];
    console.log(`[INFO] 🔍 Найдено ${urls.length} URL для ключевого слова: ${normalizedKeyword}`);
    return res.json({
      success: true,
      keyword: normalizedKeyword,
      count: urls.length,
      urls: urls
    });
  }

  // Ключевое слово не найдено
  console.log(`[WARNING] ⚠️ Ключевое слово не найдено: ${normalizedKeyword}`);
  return res.status(404).json({
    success: false,
    error: 'Ключевое слово не найдено в базе данных',
    code: 'KEYWORD_NOT_FOUND',
    suggestions: 'Попробуйте другое ключевое слово или проверьте орфографию'
  });
});

/**
 * GET /api/download?url=<url>
 * Загрузка контента по URL
 */
app.get('/api/download', async (req, res) => {
  const { url } = req.query;

  // Валидация входных данных
  if (!url || typeof url !== 'string' || url.trim() === '') {
    return res.status(400).json({
      success: false,
      error: 'URL не может быть пустым',
      code: 'EMPTY_URL'
    });
  }

  // Валидация URL
  let parsedUrl;
  try {
    parsedUrl = new URL(url);
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      throw new Error('Только HTTP/HTTPS протоколы разрешены');
    }
  } catch (err) {
    console.log(`[WARNING] ⚠️ Некорректный URL: ${url}`);
    return res.status(400).json({
      success: false,
      error: 'Некорректный URL',
      code: 'INVALID_URL',
      details: err.message
    });
  }

  try {
    console.log(`[INFO] 📥 Начало загрузки: ${url}`);
    const startTime = Date.now();

    // Загрузка контента с timeout
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30000); // 30 секунд

    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Content-Downloader/1.0'
      }
    });

    clearTimeout(timeout);

    // Проверка статуса ответа
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }

    // Получение размера контента
    const contentLength = response.headers.get('content-length');
    const contentType = response.headers.get('content-type') || 'application/octet-stream';

    if (contentLength && parseInt(contentLength) > 52428800) { // 50MB
      return res.status(413).json({
        success: false,
        error: 'Файл слишком большой (максимум 50MB)',
        code: 'FILE_TOO_LARGE',
        size: parseInt(contentLength)
      });
    }

    // Установка заголовков ответа
    res.setHeader('Content-Type', contentType);
    if (contentLength) {
      res.setHeader('Content-Length', contentLength);
    }
    res.setHeader('X-Download-URL', url);

    // Потоковая передача контента
    response.body.pipe(res);

    // Обработка завершения
    response.body.on('end', () => {
      const duration = ((Date.now() - startTime) / 1000).toFixed(2);
      const size = contentLength ? `${(parseInt(contentLength) / 1024).toFixed(2)}KB` : 'unknown';
      console.log(`[INFO] ✅ Загрузка завершена: ${size} за ${duration}s`);
    });

  } catch (err) {
    if (err.name === 'AbortError') {
      console.error(`[ERROR] ❌ Timeout при загрузке: ${url}`);
      return res.status(504).json({
        success: false,
        error: 'Timeout при загрузке (превышено время ожидания 30 секунд)',
        code: 'DOWNLOAD_TIMEOUT'
      });
    }

    console.error(`[ERROR] ❌ Ошибка при загрузке: ${err.message}`);
    return res.status(500).json({
      success: false,
      error: 'Не удалось загрузить контент',
      code: 'DOWNLOAD_ERROR',
      details: err.message
    });
  }
});

/**
 * GET /api/health
 * Проверка здоровья сервера
 */
app.get('/api/health', (req, res) => {
  res.json({
    success: true,
    status: 'healthy',
    uptime: process.uptime(),
    timestamp: new Date().toISOString()
  });
});

/**
 * GET /
 * Главная страница
 */
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// 404 handler
app.use((req, res) => {
  console.log(`[WARNING] ⚠️ 404 Not Found: ${req.method} ${req.path}`);
  res.status(404).json({
    success: false,
    error: 'Маршрут не найден',
    code: 'NOT_FOUND',
    path: req.path
  });
});

// Error handler
app.use((err, req, res, next) => {
  console.error(`[ERROR] ❌ Необработанная ошибка:`, err);
  res.status(500).json({
    success: false,
    error: 'Внутренняя ошибка сервера',
    code: 'INTERNAL_SERVER_ERROR',
    message: process.env.NODE_ENV === 'development' ? err.message : undefined
  });
});

// Start server
app.listen(PORT, () => {
  console.log(`\n╔════════════════════════════════════════════╗`);
  console.log(`║  🚀 Content Downloader Server              ║`);
  console.log(`║  Version: 1.0.0                            ║`);
  console.log(`║  http://localhost:${PORT}${' '.repeat(20 - PORT.toString().length)}║`);
  console.log(`╚════════════════════════════════════════════╝\n`);
  console.log(`[INFO] ✅ Сервер запущен на порту ${PORT}`);
  console.log(`[INFO] 📂 Статические файлы: ${path.join(__dirname, 'public')}`);
  console.log(`[INFO] 📊 База данных: ${Object.keys(keywordsData).length} ключевых слов`);
  console.log(`[INFO] 🌐 Откройте http://localhost:${PORT} в браузере\n`);
});

module.exports = app;
