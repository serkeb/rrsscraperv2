/**
 * Viral Content Analyzer - Frontend Application
 * URL-based video analysis mode
 */

// =============================================================================
// Configuration
// =============================================================================

const API_BASE = window.location.origin + '/api';
const POLLING_INTERVAL = 2000;

// =============================================================================
// State
// =============================================================================

let currentJobId = null;
let pollingTimer = null;
let startTime = null;
let analysisResults = null;
let currentVideoUrls = [];
let currentCreatorName = '';

// =============================================================================
// DOM Elements
// =============================================================================

const elements = {
  inputSection: document.getElementById('inputSection'),
  progressSection: document.getElementById('progressSection'),
  resultsSection: document.getElementById('resultsSection'),
  errorSection: document.getElementById('errorSection'),
  analyzeForm: document.getElementById('analyzeForm'),
  videoUrlsInput: document.getElementById('videoUrls'),
  creatorNameInput: document.getElementById('creatorName'),
  // Customization options
  toneSelect: document.getElementById('tone'),
  hookStyleSelect: document.getElementById('hookStyle'),
  scriptLengthSelect: document.getElementById('scriptLength'),
  numScriptsSelect: document.getElementById('numScripts'),
  ctaTypeSelect: document.getElementById('ctaType'),
  targetAudienceSelect: document.getElementById('targetAudience'),
  additionalInstructionsInput: document.getElementById('additionalInstructions'),
  analyzeBtn: document.getElementById('analyzeBtn'),
  platformBadge: document.getElementById('platformBadge'),
  usernameDisplay: document.getElementById('usernameDisplay'),
  progressFill: document.getElementById('progressFill'),
  progressStep: document.getElementById('progressStep'),
  progressPercent: document.getElementById('progressPercent'),
  statusText: document.getElementById('statusText'),
  timeRemaining: document.getElementById('timeRemaining'),
  cancelBtn: document.getElementById('cancelBtn'),
  tabs: document.querySelectorAll('.tab'),
  videoCount: document.getElementById('videoCount'),
  videosGrid: document.getElementById('videosGrid'),
  analysisContent: document.getElementById('analysisContent'),
  scriptsContainer: document.getElementById('scriptsContainer'),
  downloadJson: document.getElementById('downloadJson'),
  downloadMd: document.getElementById('downloadMd'),
  newAnalysisBtn: document.getElementById('newAnalysisBtn'),
  errorMessage: document.getElementById('errorMessage'),
  retryBtn: document.getElementById('retryBtn'),
  themeToggle: document.getElementById('themeToggle'),
  toastContainer: document.getElementById('toastContainer')
};

// =============================================================================
// Initialization
// =============================================================================

document.addEventListener('DOMContentLoaded', () => {
  initTheme();
  initEventListeners();
});

function initTheme() {
  const savedTheme = localStorage.getItem('theme') || 'light';
  document.documentElement.setAttribute('data-theme', savedTheme);
  updateThemeIcon(savedTheme);
}

function initEventListeners() {
  elements.analyzeForm.addEventListener('submit', handleFormSubmit);
  elements.cancelBtn.addEventListener('click', handleCancel);
  elements.themeToggle.addEventListener('click', toggleTheme);
  elements.tabs.forEach(tab => {
    tab.addEventListener('click', () => switchTab(tab.dataset.tab));
  });
  elements.downloadJson.addEventListener('click', () => downloadResults('json'));
  elements.downloadMd.addEventListener('click', () => downloadResults('markdown'));
  elements.newAnalysisBtn.addEventListener('click', resetToInput);
  elements.retryBtn.addEventListener('click', resetToInput);
}

// =============================================================================
// Theme Management
// =============================================================================

function toggleTheme() {
  const currentTheme = document.documentElement.getAttribute('data-theme');
  const newTheme = currentTheme === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', newTheme);
  localStorage.setItem('theme', newTheme);
  updateThemeIcon(newTheme);
}

function updateThemeIcon(theme) {
  const icon = elements.themeToggle.querySelector('.theme-icon');
  icon.textContent = theme === 'dark' ? '\u2600' : '\u263E';
}

// =============================================================================
// Form Handling
// =============================================================================

async function handleFormSubmit(e) {
  e.preventDefault();

  const urlsText = elements.videoUrlsInput.value.trim();
  const creatorName = elements.creatorNameInput.value.trim();

  // Parse URLs (one per line)
  const urls = urlsText
    .split('\n')
    .map(url => url.trim())
    .filter(url => url.length > 0 && (url.includes('tiktok.com') || url.includes('instagram.com')));

  if (urls.length < 1) {
    showToast('Ingresa al menos 1 URL valida de TikTok o Instagram', 'error');
    return;
  }

  if (urls.length > 10) {
    showToast('Maximo 10 URLs permitidas', 'error');
    return;
  }

  currentVideoUrls = urls;
  currentCreatorName = creatorName || 'Creador';

  // Get customization options
  const customization = {
    tone: elements.toneSelect?.value || 'energetico',
    hookStyle: elements.hookStyleSelect?.value || 'pregunta',
    scriptLength: elements.scriptLengthSelect?.value || 'medio',
    numScripts: parseInt(elements.numScriptsSelect?.value) || 5,
    ctaType: elements.ctaTypeSelect?.value || 'mixto',
    targetAudience: elements.targetAudienceSelect?.value || 'general',
    additionalInstructions: elements.additionalInstructionsInput?.value?.trim() || ''
  };

  try {
    setFormLoading(true);

    const response = await fetch(`${API_BASE}/analyze-urls`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        urls,
        creatorName: currentCreatorName,
        customization
      })
    });

    const data = await response.json();

    if (!data.success) {
      throw new Error(data.error || 'Error al iniciar el analisis');
    }

    currentJobId = data.jobId;
    startTime = Date.now();

    showProgressSection(urls.length);
    startPolling();

  } catch (error) {
    console.error('Form submission error:', error);
    showError(error.message);
    setFormLoading(false);
  }
}

function setFormLoading(loading) {
  elements.analyzeBtn.disabled = loading;
  elements.videoUrlsInput.disabled = loading;
  elements.creatorNameInput.disabled = loading;

  if (loading) {
    elements.analyzeBtn.innerHTML = '<span class="spinner"></span> Iniciando...';
  } else {
    elements.analyzeBtn.innerHTML = '<span class="btn-text">Analizar y Generar Guiones</span><span class="btn-icon">\u2192</span>';
  }
}

// =============================================================================
// Progress Section
// =============================================================================

function showProgressSection(videoCount) {
  elements.usernameDisplay.textContent = `${videoCount} videos`;
  elements.platformBadge.textContent = currentCreatorName;
  updateProgress(0, 5, 'Iniciando...');

  elements.inputSection.classList.add('hidden');
  elements.progressSection.classList.remove('hidden');
  elements.resultsSection.classList.add('hidden');
  elements.errorSection.classList.add('hidden');
}

function updateProgress(step, total, message) {
  const percent = Math.round((step / total) * 100);
  elements.progressFill.style.width = `${percent}%`;
  elements.progressStep.textContent = `Paso ${step} de ${total}`;
  elements.progressPercent.textContent = `${percent}%`;
  elements.statusText.textContent = message;
  updateTimeEstimate(step, total);
}

function updateTimeEstimate(currentStep, totalSteps) {
  if (currentStep === 0) {
    elements.timeRemaining.textContent = 'calculando...';
    return;
  }
  const elapsed = (Date.now() - startTime) / 1000;
  const avgTimePerStep = elapsed / currentStep;
  const remainingSteps = totalSteps - currentStep;
  const estimatedRemaining = Math.ceil(avgTimePerStep * remainingSteps);

  if (estimatedRemaining > 60) {
    const mins = Math.floor(estimatedRemaining / 60);
    const secs = estimatedRemaining % 60;
    elements.timeRemaining.textContent = `~${mins}m ${secs}s`;
  } else {
    elements.timeRemaining.textContent = `~${estimatedRemaining}s`;
  }
}

// =============================================================================
// Polling
// =============================================================================

function startPolling() {
  if (pollingTimer) clearInterval(pollingTimer);
  pollingTimer = setInterval(checkJobStatus, POLLING_INTERVAL);
  checkJobStatus();
}

function stopPolling() {
  if (pollingTimer) {
    clearInterval(pollingTimer);
    pollingTimer = null;
  }
}

async function checkJobStatus() {
  if (!currentJobId) return;

  try {
    const response = await fetch(`${API_BASE}/status?jobId=${currentJobId}`);
    const data = await response.json();

    if (!data.success) {
      throw new Error(data.error || 'Error al obtener estado');
    }

    const { status, progress, statusMessage, error } = data;

    if (progress) {
      updateProgress(progress.step, progress.total, statusMessage || progress.message);
    }

    if (status === 'completed') {
      stopPolling();
      await fetchResults();
    }

    if (status === 'error') {
      stopPolling();
      showError(error || 'Error durante el analisis');
    }

    if (status === 'cancelled') {
      stopPolling();
      showToast('Analisis cancelado', 'info');
      resetToInput();
    }

  } catch (error) {
    console.error('Polling error:', error);
  }
}

async function fetchResults() {
  try {
    const response = await fetch(`${API_BASE}/results?jobId=${currentJobId}`);
    const data = await response.json();

    if (!data.success) {
      throw new Error(data.error || 'Error al obtener resultados');
    }

    if (data.status && data.status !== 'completed') {
      return;
    }

    analysisResults = data.results;
    displayResults(analysisResults);

  } catch (error) {
    console.error('Fetch results error:', error);
    showError(error.message);
  }
}

// =============================================================================
// Cancel
// =============================================================================

async function handleCancel() {
  stopPolling();
  showToast('Analisis cancelado', 'info');
  resetToInput();
}

// =============================================================================
// Results Display
// =============================================================================

function displayResults(results) {
  displayVideos(results.videos || []);
  displayAnalysis(results.analysis || {});
  displayScripts(results.scripts || []);

  elements.inputSection.classList.add('hidden');
  elements.progressSection.classList.add('hidden');
  elements.resultsSection.classList.remove('hidden');
  elements.errorSection.classList.add('hidden');

  switchTab('videos');
  showToast('Analisis completado!', 'success');
}

function displayVideos(videos) {
  elements.videoCount.textContent = `${videos.length} videos analizados`;

  if (videos.length === 0) {
    elements.videosGrid.innerHTML = '<p class="text-muted text-center">No se procesaron videos</p>';
    return;
  }

  elements.videosGrid.innerHTML = videos.map((video, index) => `
    <div class="video-card">
      <div class="video-info" style="padding: 1rem;">
        <div style="font-weight: 600; margin-bottom: 0.5rem;">Video ${index + 1}</div>
        <p class="video-caption" style="font-size: 0.85rem; color: var(--text-secondary);">
          ${escapeHtml(video.transcription || video.url || 'Sin transcripcion')}
        </p>
        ${video.url ? `<a href="${video.url}" target="_blank" style="font-size: 0.8rem; color: var(--accent-primary);">Ver original</a>` : ''}
      </div>
    </div>
  `).join('');
}

function displayAnalysis(analysis) {
  if (!analysis || Object.keys(analysis).length === 0) {
    elements.analysisContent.innerHTML = '<p class="text-muted">No hay datos de analisis disponibles</p>';
    return;
  }

  let html = '';

  if (analysis.hooks) {
    html += `
      <div class="analysis-section">
        <h4>&#127919; Patrones de Hooks</h4>
        ${analysis.hooks.bestPerforming ? `<p><strong>Mejor hook:</strong> "${analysis.hooks.bestPerforming}"</p>` : ''}
        ${analysis.hooks.patterns?.length > 0 ? `
          <ul class="analysis-list">
            ${analysis.hooks.patterns.map(p => `
              <li><strong>${p.type}:</strong> "${p.example}" - ${p.effectiveness}% efectividad</li>
            `).join('')}
          </ul>
        ` : ''}
      </div>
    `;
  }

  if (analysis.toneAndStyle) {
    html += `
      <div class="analysis-section">
        <h4>&#127912; Tono y Estilo</h4>
        <div class="analysis-metrics">
          <span class="analysis-metric">
            <span class="metric-label">Formalidad:</span>
            <span class="metric-value">${analysis.toneAndStyle.formalityLevel}/10</span>
          </span>
          <span class="analysis-metric">
            <span class="metric-label">Energia:</span>
            <span class="metric-value">${analysis.toneAndStyle.energyLevel}/10</span>
          </span>
        </div>
        ${analysis.toneAndStyle.emotionalTone ? `<p><strong>Tono:</strong> ${analysis.toneAndStyle.emotionalTone}</p>` : ''}
      </div>
    `;
  }

  if (analysis.themesAndKeywords) {
    html += `
      <div class="analysis-section">
        <h4>&#128209; Temas y Palabras Clave</h4>
        ${analysis.themesAndKeywords.niche ? `<p><strong>Nicho:</strong> ${analysis.themesAndKeywords.niche}</p>` : ''}
        ${analysis.themesAndKeywords.mainTopics?.length > 0 ? `
          <p><strong>Temas:</strong> ${analysis.themesAndKeywords.mainTopics.join(', ')}</p>
        ` : ''}
      </div>
    `;
  }

  if (analysis.overallStrategy) {
    html += `
      <div class="analysis-section">
        <h4>&#127942; Estrategia General</h4>
        <p>${analysis.overallStrategy}</p>
      </div>
    `;
  }

  elements.analysisContent.innerHTML = html || '<p class="text-muted">Sin analisis detallado</p>';
}

function displayScripts(scripts) {
  if (!scripts || scripts.length === 0) {
    elements.scriptsContainer.innerHTML = '<p class="text-muted text-center">No se generaron guiones</p>';
    return;
  }

  elements.scriptsContainer.innerHTML = scripts.map((script, index) => `
    <div class="script-card" data-script-index="${index}">
      <div class="script-header">
        <div>
          <span class="script-number">Guion #${script.id || index + 1}</span>
          <h3 class="script-title">${escapeHtml(script.title || 'Sin titulo')}</h3>
        </div>
        <div class="virality-score">
          <span class="score-value">${script.viralityScore?.score || '?'}</span>
          <span class="score-max">/10</span>
        </div>
      </div>
      <div class="script-body">
        ${script.fullScript ? `
          <div class="script-section" style="background: var(--bg-tertiary); padding: 1rem; border-radius: 8px; margin-bottom: 1rem;">
            <div class="script-section-title" style="color: var(--accent-primary); font-weight: 600;">&#127916; Guion Completo (Listo para grabar)</div>
            <div class="full-script-text" style="white-space: pre-wrap; line-height: 1.6; margin-top: 0.5rem;">${escapeHtml(script.fullScript)}</div>
          </div>
        ` : ''}

        ${script.hook?.text ? `
          <div class="script-section">
            <div class="script-section-title">&#127919; Hook <span style="font-size: 0.8rem; color: var(--text-secondary);">(${script.hook.technique || 'tecnica'})</span></div>
            <div class="hook-text" style="font-size: 1.1rem; font-weight: 500;">${escapeHtml(script.hook.text)}</div>
          </div>
        ` : ''}

        ${script.development?.points?.length > 0 ? `
          <div class="script-section">
            <div class="script-section-title">&#128221; Desarrollo</div>
            <ul class="development-points">
              ${script.development.points.map(point => `<li>${escapeHtml(point)}</li>`).join('')}
            </ul>
          </div>
        ` : ''}

        ${script.closing ? `
          <div class="script-section">
            <div class="script-section-title">&#127937; Cierre + CTA</div>
            <div class="cta-text">
              ${script.closing.text ? `<p>${escapeHtml(script.closing.text)}</p>` : ''}
              ${script.closing.cta ? `<p><strong>CTA:</strong> "${escapeHtml(script.closing.cta)}"</p>` : ''}
            </div>
          </div>
        ` : ''}

        ${script.productionNotes ? `
          <div class="script-section" style="background: var(--bg-secondary); padding: 0.75rem; border-radius: 6px; font-size: 0.85rem;">
            <div class="script-section-title" style="font-size: 0.9rem;">&#127909; Notas de Produccion</div>
            ${script.productionNotes.visualCues?.length > 0 ? `<p><strong>Visual:</strong> ${script.productionNotes.visualCues.join(', ')}</p>` : ''}
            ${script.productionNotes.suggestedMusic ? `<p><strong>Musica:</strong> ${script.productionNotes.suggestedMusic}</p>` : ''}
            ${script.productionNotes.bodyLanguage?.length > 0 ? `<p><strong>Expresion:</strong> ${script.productionNotes.bodyLanguage.join(', ')}</p>` : ''}
          </div>
        ` : ''}

        ${script.hashtags?.length > 0 ? `
          <div class="script-hashtags" style="margin-top: 0.75rem;">
            ${script.hashtags.map(tag => `<span style="background: var(--accent-primary); color: white; padding: 0.25rem 0.5rem; border-radius: 4px; font-size: 0.8rem; margin-right: 0.25rem;">#${tag}</span>`).join('')}
          </div>
        ` : ''}

        <div class="script-actions" style="margin-top: 1rem; display: flex; gap: 0.5rem;">
          <button class="copy-btn" onclick="copyScript(${index})">Copiar Guion</button>
          <button class="copy-btn" onclick="copyFullScript(${index})" style="background: var(--accent-secondary);">Copiar Completo</button>
        </div>
      </div>
    </div>
  `).join('');
}

// =============================================================================
// Tab Navigation
// =============================================================================

function switchTab(tabName) {
  elements.tabs.forEach(tab => {
    tab.classList.toggle('active', tab.dataset.tab === tabName);
  });
  document.querySelectorAll('.tab-content').forEach(content => {
    content.classList.remove('active');
  });
  const tabContent = document.getElementById(`${tabName}Tab`);
  if (tabContent) tabContent.classList.add('active');
}

// =============================================================================
// Copy & Download Functions
// =============================================================================

window.copyScript = function(index) {
  if (!analysisResults?.scripts?.[index]) return;
  const script = analysisResults.scripts[index];
  let text = `GUION: ${script.title || 'Sin titulo'}\n\n`;
  text += `HOOK:\n${script.hook?.text || ''}\n\n`;
  if (script.development?.points) {
    text += `DESARROLLO:\n${script.development.points.map(p => `- ${p}`).join('\n')}\n\n`;
  }
  if (script.closing) {
    text += `CIERRE: ${script.closing.text || ''}\n`;
    text += `CTA: ${script.closing.cta || ''}\n`;
  }
  copyToClipboard(text, 'Guion copiado!');
};

window.copyFullScript = function(index) {
  if (!analysisResults?.scripts?.[index]) return;
  const script = analysisResults.scripts[index];
  if (script.fullScript) {
    copyToClipboard(script.fullScript, 'Guion completo copiado!');
  } else {
    // Fallback: build full script from parts
    let text = script.hook?.text || '';
    if (script.development?.points) {
      text += ' ' + script.development.points.join(' ');
    }
    if (script.closing?.text) {
      text += ' ' + script.closing.text;
    }
    if (script.closing?.cta) {
      text += ' ' + script.closing.cta;
    }
    copyToClipboard(text, 'Guion completo copiado!');
  }
};

function copyToClipboard(text, successMessage) {
  navigator.clipboard.writeText(text).then(() => {
    showToast(successMessage, 'success');
  }).catch(() => {
    showToast('Error al copiar', 'error');
  });
}

function downloadResults(format) {
  if (!analysisResults) {
    showToast('No hay resultados', 'error');
    return;
  }

  let content, filename, mimeType;
  if (format === 'json') {
    content = JSON.stringify(analysisResults, null, 2);
    filename = `viral-analysis-${Date.now()}.json`;
    mimeType = 'application/json';
  } else {
    content = generateMarkdown(analysisResults);
    filename = `viral-analysis-${Date.now()}.md`;
    mimeType = 'text/markdown';
  }

  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
  showToast(`${format.toUpperCase()} descargado`, 'success');
}

function generateMarkdown(results) {
  let md = `# Analisis de Contenido Viral\n\n`;
  md += `**Fecha:** ${new Date().toLocaleString()}\n\n`;

  if (results.scripts?.length > 0) {
    md += `## Guiones Generados\n\n`;
    results.scripts.forEach((script, i) => {
      md += `### ${i + 1}. ${script.title || 'Sin titulo'}\n\n`;
      md += `**Hook:**\n> ${script.hook?.text || 'N/A'}\n\n`;
      if (script.development?.points) {
        md += `**Desarrollo:**\n`;
        script.development.points.forEach(p => { md += `- ${p}\n`; });
        md += `\n`;
      }
      if (script.closing) {
        md += `**CTA:** ${script.closing.cta || ''}\n\n`;
      }
      md += `---\n\n`;
    });
  }
  return md;
}

// =============================================================================
// Error & UI Helpers
// =============================================================================

function showError(message) {
  elements.errorMessage.textContent = message;
  elements.inputSection.classList.add('hidden');
  elements.progressSection.classList.add('hidden');
  elements.resultsSection.classList.add('hidden');
  elements.errorSection.classList.remove('hidden');
}

function resetToInput() {
  stopPolling();
  currentJobId = null;
  startTime = null;
  analysisResults = null;
  elements.analyzeForm.reset();
  setFormLoading(false);
  elements.inputSection.classList.remove('hidden');
  elements.progressSection.classList.add('hidden');
  elements.resultsSection.classList.add('hidden');
  elements.errorSection.classList.add('hidden');
}

function showToast(message, type = 'info') {
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = message;
  elements.toastContainer.appendChild(toast);
  setTimeout(() => {
    toast.style.animation = 'slideIn 0.3s ease reverse';
    setTimeout(() => toast.remove(), 300);
  }, 4000);
}

function escapeHtml(text) {
  if (!text) return '';
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}
