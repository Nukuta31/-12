/**
 * Content Downloader - Client Application
 * Загрузка контента по ключевым словам с оффлайн-поддержкой
 */

class ContentDownloader {
    constructor() {
        this.apiBase = window.location.origin;
        this.selectedUrl = null;
        this.activeDownloads = new Map();
        this.init();
    }

    /**
     * Инициализация приложения
     */
    init() {
        this.setupEventListeners();
        this.loadLibraryFromStorage();
        this.logEvent('info', 'Приложение инициализировано');
    }

    /**
     * Настройка обработчиков событий
     */
    setupEventListeners() {
        // Tab switching
        document.querySelectorAll('.tab-button').forEach(button => {
            button.addEventListener('click', (e) => this.switchTab(e.target.closest('.tab-button')));
        });

        // Search functionality
        const keywordInput = document.getElementById('keywordInput');
        const searchBtn = document.getElementById('searchBtn');
        const suggestionTags = document.querySelectorAll('.suggestion-tag');

        searchBtn.addEventListener('click', () => this.search());
        keywordInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') this.search();
        });

        suggestionTags.forEach(tag => {
            tag.addEventListener('click', (e) => {
                keywordInput.value = e.target.dataset.keyword;
                this.search();
            });
        });

        // Library controls
        document.getElementById('clearAllBtn').addEventListener('click', () => this.clearAll());

        // Modal close
        document.getElementById('closePreviewBtn').addEventListener('click', () => this.closePreview());

        // Modal click outside
        document.getElementById('previewModal').addEventListener('click', (e) => {
            if (e.target.id === 'previewModal') this.closePreview();
        });
    }

    /**
     * Переключение вкладок
     */
    switchTab(button) {
        document.querySelectorAll('.tab-button').forEach(b => b.classList.remove('active'));
        document.querySelectorAll('.tab-content').forEach(content => content.classList.remove('active'));

        button.classList.add('active');
        const tabId = button.dataset.tab;
        document.getElementById(tabId).classList.add('active');
    }

    /**
     * Поиск контента по ключевому слову
     */
    async search() {
        const keyword = document.getElementById('keywordInput').value.trim();
        const searchResults = document.getElementById('searchResults');
        const searchMessage = document.getElementById('searchMessage');
        const urlList = document.getElementById('urlList');

        // Валидация
        if (!keyword) {
            this.showMessage(searchMessage, 'Пожалуйста, введите ключевое слово', 'warning');
            return;
        }

        searchResults.classList.add('hidden');
        searchMessage.classList.add('hidden');

        try {
            this.logEvent('info', `🔍 Поиск: ${keyword}`);
            const response = await fetch(`${this.apiBase}/api/search?keyword=${encodeURIComponent(keyword)}`);
            const data = await response.json();

            if (!data.success) {
                this.showMessage(searchMessage, `❌ ${data.error}`, 'error');
                return;
            }

            // Отобразить результаты
            urlList.innerHTML = '';
            data.urls.forEach((url, index) => {
                const item = document.createElement('div');
                item.className = 'url-item';
                item.innerHTML = `
                    <input 
                        type="radio" 
                        name="urlSelect" 
                        id="url_${index}" 
                        value="${url}"
                        ${index === 0 ? 'checked' : ''}
                    >
                    <label for="url_${index}" title="${url}">${url}</label>
                    <button class="btn btn-primary btn-small" onclick="app.downloadSelected('${url}')">
                        ⬇️ Загрузить
                    </button>
                `;
                urlList.appendChild(item);
            });

            searchResults.classList.remove('hidden');
            this.showMessage(searchMessage, `✅ Найдено ${data.count} URL`, 'success');
            this.logEvent('success', `Найдено ${data.count} URL`);

        } catch (error) {
            this.showMessage(searchMessage, `❌ Ошибка сети: ${error.message}`, 'error');
            this.logEvent('error', `Ошибка поиска: ${error.message}`);
        }
    }

    /**
     * Загрузить выбранный контент
     */
    downloadSelected(url) {
        if (!url) {
            this.showToast('Пожалуйста, выберите URL', 'warning');
            return;
        }
        this.download(url);
    }

    /**
     * Загрузка контента
     */
    async download(url) {
        // Валидация URL
        try {
            new URL(url);
        } catch {
            this.showToast('❌ Некорректный URL', 'error');
            return;
        }

        // Проверка, не загружается ли уже
        if (this.activeDownloads.has(url)) {
            this.showToast('Этот файл уже загружается', 'warning');
            return;
        }

        const downloadId = `download_${Date.now()}`;
        const downloadItem = this.createDownloadItem(url, downloadId);

        try {
            this.logEvent('info', `📥 Начало загрузки: ${url}`);
            this.switchTab(document.querySelector('[data-tab="downloads"]'));

            const response = await fetch(
                `${this.apiBase}/api/download?url=${encodeURIComponent(url)}`
            );

            if (!response.ok) {
                const errorData = await response.json();
                throw new Error(errorData.error || 'Ошибка при загрузке');
            }

            // Получение размера файла
            const contentLength = response.headers.get('content-length');
            const total = parseInt(contentLength) || 0;
            const fileName = this.extractFileName(url);

            // Чтение потока с отслеживанием прогресса
            const reader = response.body.getReader();
            let received = 0;
            const chunks = [];

            while (true) {
                const { done, value } = await reader.read();
                if (done) break;

                chunks.push(value);
                received += value.length;

                // Обновление прогресса
                const progress = total ? Math.round((received / total) * 100) : 0;
                this.updateDownloadProgress(downloadId, received, total, progress);
            }

            // Объединение чанков
            const blob = new Blob(chunks);
            const content = await blob.text();

            // Сохранение в LocalStorage
            const storageKey = `content_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
            const storageItem = {
                id: storageKey,
                name: fileName,
                url: url,
                size: blob.size,
                content: content,
                timestamp: new Date().toISOString()
            };

            try {
                localStorage.setItem(storageKey, JSON.stringify(storageItem));
                this.updateDownloadStatus(downloadId, 'completed');
                this.showToast(`✅ Загрузка завершена: ${fileName}`, 'success');
                this.logEvent('success', `Загружено: ${fileName} (${this.formatSize(blob.size)})`);
                this.loadLibraryFromStorage();
            } catch (e) {
                if (e.name === 'QuotaExceededError') {
                    throw new Error('Превышен лимит LocalStorage. Удалите некоторые файлы.');
                }
                throw e;
            }

        } catch (error) {
            this.updateDownloadStatus(downloadId, 'error', error.message);
            this.showToast(`❌ Ошибка загрузки: ${error.message}`, 'error');
            this.logEvent('error', `Ошибка загрузки: ${error.message}`);
        } finally {
            this.activeDownloads.delete(url);
        }
    }

    /**
     * Создание элемента загрузки
     */
    createDownloadItem(url, id) {
        const downloadsList = document.getElementById('downloadsList');
        const fileName = this.extractFileName(url);

        if (downloadsList.querySelector('.empty-message')) {
            downloadsList.innerHTML = '';
        }

        const item = document.createElement('div');
        item.id = id;
        item.className = 'download-item';
        item.innerHTML = `
            <div class="download-header">
                <div class="download-title" title="${fileName}">${fileName}</div>
                <div class="download-status downloading">⬇️ Загрузка</div>
            </div>
            <div class="download-info">
                <span id="${id}_info">Инициализация...</span>
                <span id="${id}_percent">0%</span>
            </div>
            <div class="progress-container">
                <div class="progress-bar">
                    <div class="progress-fill" id="${id}_fill" style="width: 0%"></div>
                </div>
            </div>
        `;

        downloadsList.insertBefore(item, downloadsList.firstChild);
        this.activeDownloads.set(url, id);
        return item;
    }

    /**
     * Обновление прогресса загрузки
     */
    updateDownloadProgress(id, received, total, percent) {
        const fill = document.getElementById(`${id}_fill`);
        const info = document.getElementById(`${id}_info`);
        const percentEl = document.getElementById(`${id}_percent`);

        if (fill) fill.style.width = `${percent}%`;
        if (info) info.textContent = `${this.formatSize(received)} / ${this.formatSize(total)}`;
        if (percentEl) percentEl.textContent = `${percent}%`;
    }

    /**
     * Обновление статуса загрузки
     */
    updateDownloadStatus(id, status, message = '') {
        const item = document.getElementById(id);
        if (!item) return;

        const statusEl = item.querySelector('.download-status');
        const infoEl = item.querySelector('[id$="_info"]');

        statusEl.classList.remove('downloading', 'completed', 'error');

        if (status === 'completed') {
            statusEl.classList.add('completed');
            statusEl.textContent = '✅ Завершено';
        } else if (status === 'error') {
            statusEl.classList.add('error');
            statusEl.textContent = '❌ Ошибка';
            if (infoEl) infoEl.textContent = message;
        }
    }

    /**
     * Загрузка библиотеки из LocalStorage
     */
    loadLibraryFromStorage() {
        const libraryList = document.getElementById('libraryList');
        const storageText = document.getElementById('storageText');
        const storageUsed = document.getElementById('storageUsed');

        const items = [];
        let totalSize = 0;

        // Получить все элементы из LocalStorage
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (key.startsWith('content_')) {
                try {
                    const item = JSON.parse(localStorage.getItem(key));
                    items.push(item);
                    totalSize += item.size || 0;
                } catch (e) {
                    console.error('Ошибка при парсинге:', e);
                }
            }
        }

        // Сортировка по дате (новые первыми)
        items.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

        // Обновить отображение
        if (items.length === 0) {
            libraryList.innerHTML = '<p class="empty-message">Контент не загружен</p>';
        } else {
            libraryList.innerHTML = '';
            items.forEach(item => {
                const libraryItem = document.createElement('div');
                libraryItem.className = 'library-item';
                libraryItem.innerHTML = `
                    <div class="library-item-info">
                        <div class="library-item-name" title="${item.name}">${item.name}</div>
                        <div class="library-item-size">${this.formatSize(item.size)} • ${this.formatDate(item.timestamp)}</div>
                    </div>
                    <div class="library-item-actions">
                        <button class="btn btn-primary btn-small" onclick="app.previewContent('${item.id}')">
                            👁️ Просмотр
                        </button>
                        <button class="btn btn-secondary btn-small" onclick="app.deleteItem('${item.id}')">
                            🗑️ Удалить
                        </button>
                    </div>
                `;
                libraryList.appendChild(libraryItem);
            });
        }

        // Обновить информацию о хранилище
        const maxStorage = 5120; // KB
        const percentUsed = (totalSize / 1024 / maxStorage) * 100;
        storageUsed.style.width = `${Math.min(percentUsed, 100)}%`;
        storageText.textContent = `LocalStorage: ${Math.round(totalSize / 1024)} / ${maxStorage} KB`;
    }

    /**
     * Предпросмотр контента
     */
    previewContent(id) {
        try {
            const item = JSON.parse(localStorage.getItem(id));
            if (!item) {
                this.showToast('Файл не найден', 'error');
                return;
            }

            const modal = document.getElementById('previewModal');
            const title = document.getElementById('previewTitle');
            const body = document.getElementById('previewBody');

            title.textContent = item.name;
            body.innerHTML = `<pre>${this.escapeHtml(item.content.substring(0, 10000))}</pre>`;
            if (item.content.length > 10000) {
                const remainingSize = item.content.length - 10000;
                body.innerHTML += `<p style="color: var(--text-secondary); margin-top: 1rem;">... еще ${this.formatSize(remainingSize)}</p>`;
            }

            modal.classList.remove('hidden');
            this.logEvent('info', `Просмотр: ${item.name}`);
        } catch (error) {
            this.showToast(`❌ Ошибка при загрузке: ${error.message}`, 'error');
            this.logEvent('error', `Ошибка предпросмотра: ${error.message}`);
        }
    }

    /**
     * Закрытие предпросмотра
     */
    closePreview() {
        document.getElementById('previewModal').classList.add('hidden');
    }

    /**
     * Удаление элемента
     */
    deleteItem(id) {
        if (confirm('Вы уверены, что хотите удалить этот файл?')) {
            try {
                const item = JSON.parse(localStorage.getItem(id));
                localStorage.removeItem(id);
                this.loadLibraryFromStorage();
                this.showToast(`✅ Файл удален: ${item.name}`, 'success');
                this.logEvent('info', `Удален файл: ${item.name}`);
            } catch (error) {
                this.showToast('❌ Ошибка при удалении', 'error');
            }
        }
    }

    /**
     * Очистить все
     */
    clearAll() {
        const count = Object.keys(localStorage).filter(k => k.startsWith('content_')).length;
        if (count === 0) {
            this.showToast('Нет файлов для удаления', 'warning');
            return;
        }

        if (confirm(`Удалить все ${count} файлов? Это действие не может быть отменено.`)) {
            Object.keys(localStorage).forEach(key => {
                if (key.startsWith('content_')) {
                    localStorage.removeItem(key);
                }
            });
            this.loadLibraryFromStorage();
            this.showToast('✅ Все файлы удалены', 'success');
            this.logEvent('info', `Удалены все файлы (${count} шт.)`);
        }
    }

    /**
     * Вспомогательные методы
     */

    showMessage(element, message, type) {
        element.textContent = message;
        element.className = `message show ${type}`;
    }

    showToast(message, type = 'info') {
        const container = document.getElementById('toastContainer');
        const toast = document.createElement('div');
        toast.className = `toast ${type}`;
        toast.textContent = message;
        container.appendChild(toast);

        setTimeout(() => {
            toast.style.animation = 'slideOut 0.3s ease-out';
            setTimeout(() => toast.remove(), 300);
        }, 3000);
    }

    formatSize(bytes) {
        if (bytes === 0) return '0 B';
        const k = 1024;
        const sizes = ['B', 'KB', 'MB', 'GB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
    }

    formatDate(dateString) {
        const date = new Date(dateString);
        const now = new Date();
        const diff = now - date;
        const minutes = Math.floor(diff / 60000);
        const hours = Math.floor(diff / 3600000);
        const days = Math.floor(diff / 86400000);

        if (minutes < 1) return 'только что';
        if (minutes < 60) return `${minutes} мин. назад`;
        if (hours < 24) return `${hours} ч. назад`;
        if (days < 30) return `${days} дн. назад`;

        return date.toLocaleDateString('ru-RU');
    }

    extractFileName(url) {
        try {
            const urlObj = new URL(url);
            const pathname = urlObj.pathname;
            const filename = pathname.split('/').pop();
            return filename || urlObj.hostname || 'Загруженный файл';
        } catch {
            return 'Загруженный файл';
        }
    }

    escapeHtml(text) {
        const map = {
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#039;'
        };
        return text.replace(/[&<>"']/g, m => map[m]);
    }

    logEvent(type, message) {
        const timestamp = new Date().toLocaleTimeString('ru-RU');
        console.log(`[${timestamp}] [${type.toUpperCase()}] ${message}`);
    }
}

// Инициализация приложения
const app = new ContentDownloader();
