/**
 * Scraper Controller
 * Main controller that orchestrates the entire analysis workflow
 */

const { v4: uuidv4 } = require('uuid');
const path = require('path');

// Services
const instagramScraper = require('../services/instagramScraper');
const instagramApifyScraper = require('../services/instagramApifyScraper');
const tiktokScraper = require('../services/tiktokScraper');
const videoDownloader = require('../services/videoDownloader');
const { extractAudio, checkFFmpeg } = require('../utils/videoProcessor');
const transcriptionService = require('../services/transcriptionService');
const aiAnalysisService = require('../services/aiAnalysisService');
const { ensureDirectory, cleanUsername } = require('../utils/helpers');

// In-memory job storage
const jobs = new Map();

// Job status constants
const JOB_STATUS = {
  PENDING: 'pending',
  SCRAPING: 'scraping',
  DOWNLOADING: 'downloading',
  EXTRACTING_AUDIO: 'extracting_audio',
  TRANSCRIBING: 'transcribing',
  ANALYZING: 'analyzing',
  GENERATING_SCRIPTS: 'generating_scripts',
  COMPLETED: 'completed',
  ERROR: 'error',
  CANCELLED: 'cancelled'
};

// Progress steps for frontend display
const PROGRESS_STEPS = {
  [JOB_STATUS.PENDING]: { step: 0, total: 7, message: 'Initializing...' },
  [JOB_STATUS.SCRAPING]: { step: 1, total: 7, message: 'Scraping profile...' },
  [JOB_STATUS.DOWNLOADING]: { step: 2, total: 7, message: 'Downloading videos...' },
  [JOB_STATUS.EXTRACTING_AUDIO]: { step: 3, total: 7, message: 'Extracting audio...' },
  [JOB_STATUS.TRANSCRIBING]: { step: 4, total: 7, message: 'Transcribing videos...' },
  [JOB_STATUS.ANALYZING]: { step: 5, total: 7, message: 'Analyzing patterns...' },
  [JOB_STATUS.GENERATING_SCRIPTS]: { step: 6, total: 7, message: 'Generating scripts...' },
  [JOB_STATUS.COMPLETED]: { step: 7, total: 7, message: 'Analysis complete!' },
  [JOB_STATUS.ERROR]: { step: -1, total: 7, message: 'Error occurred' },
  [JOB_STATUS.CANCELLED]: { step: -1, total: 7, message: 'Job cancelled' }
};

/**
 * Start a new analysis job
 * @param {string} username - Social media username
 * @param {string} platform - Platform (instagram or tiktok)
 * @returns {string} Job ID
 */
async function startAnalysisJob(username, platform) {
  const jobId = `job_${Date.now()}_${uuidv4().slice(0, 8)}`;

  // Initialize job
  jobs.set(jobId, {
    id: jobId,
    username: cleanUsername(username),
    platform,
    status: JOB_STATUS.PENDING,
    progress: PROGRESS_STEPS[JOB_STATUS.PENDING],
    statusMessage: 'Job created',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    data: null,
    error: null
  });

  console.log(`[Job ${jobId}] Created for @${username} on ${platform}`);

  // Start processing asynchronously
  processJob(jobId).catch(error => {
    console.error(`[Job ${jobId}] Fatal error:`, error.message);
    updateJobStatus(jobId, JOB_STATUS.ERROR, error.message);
  });

  return jobId;
}

/**
 * Update job status
 * @param {string} jobId - Job ID
 * @param {string} status - New status
 * @param {string} message - Status message
 */
function updateJobStatus(jobId, status, message = '') {
  const job = jobs.get(jobId);
  if (!job) return;

  job.status = status;
  job.progress = PROGRESS_STEPS[status] || job.progress;
  job.statusMessage = message || job.progress.message;
  job.updatedAt = new Date().toISOString();

  if (status === JOB_STATUS.ERROR) {
    job.error = message;
  }

  console.log(`[Job ${jobId}] Status: ${status} - ${job.statusMessage}`);
}

/**
 * Main job processing function
 * @param {string} jobId - Job ID
 */
async function processJob(jobId) {
  const job = jobs.get(jobId);
  if (!job) {
    throw new Error('Job not found');
  }

  const { username, platform } = job;
  const tempDir = path.join(__dirname, '../temp');
  await ensureDirectory(tempDir);

  // Arrays to track files for cleanup
  const downloadedFiles = [];
  const audioFiles = [];

  try {
    // Check if FFmpeg is available
    const ffmpegAvailable = await checkFFmpeg();
    if (!ffmpegAvailable) {
      console.warn('[Job] FFmpeg not available, audio extraction may fail');
    }

    // =================================================================
    // STEP 1: Scrape profile
    // =================================================================
    updateJobStatus(jobId, JOB_STATUS.SCRAPING, `Scraping @${username} profile...`);

    // Choose scraper based on platform and availability
    let scraper;
    let scraperType;

    if (platform === 'instagram') {
      // Check if Apify API is configured and prefer it
      if (process.env.APIFY_API_TOKEN && process.env.APIFY_API_TOKEN !== 'your_apify_api_key_here') {
        scraper = instagramApifyScraper;
        scraperType = 'apify';
        console.log(`[Job ${jobId}] Using Apify scraper for Instagram`);
      } else {
        scraper = instagramScraper;
        scraperType = 'puppeteer';
        console.log(`[Job ${jobId}] Using Puppeteer scraper for Instagram (Apify not configured)`);
      }
    } else {
      scraper = tiktokScraper;
      scraperType = 'tiktok';
    }

    const profileData = await scraper.scrapeProfile(username, (msg) => {
      updateJobStatus(jobId, JOB_STATUS.SCRAPING, msg);
    });

    if (!profileData.videos || profileData.videos.length === 0) {
      throw new Error(`No videos found for @${username}. Make sure the profile is public and has video content.`);
    }

    console.log(`[Job ${jobId}] Found ${profileData.videos.length} videos`);

    // =================================================================
    // STEP 2: Download videos
    // =================================================================
    updateJobStatus(jobId, JOB_STATUS.DOWNLOADING, 'Downloading videos...');

    // Filter videos that have valid URLs
    const videosToDownload = profileData.videos.filter(v => v.url);

    // For demonstration, we'll use the video URLs directly
    // In production, you'd need to extract the actual video file URLs
    const downloadResults = [];

    for (let i = 0; i < videosToDownload.length; i++) {
      const video = videosToDownload[i];
      updateJobStatus(
        jobId,
        JOB_STATUS.DOWNLOADING,
        `Downloading video ${i + 1}/${videosToDownload.length}...`
      );

      try {
        // Get video details (including download URL)
        const details = await scraper.getVideoDetails(video.url);

        if (details.videoSrc) {
          const filePath = await videoDownloader.downloadWithRetry(
            details.videoSrc,
            null,
            (msg) => updateJobStatus(jobId, JOB_STATUS.DOWNLOADING, msg)
          );

          downloadedFiles.push(filePath);
          downloadResults.push({
            success: true,
            video: { ...video, ...details },
            filePath
          });
        } else {
          console.log(`[Job ${jobId}] No video source found for video ${i + 1}`);
          downloadResults.push({
            success: false,
            video,
            error: 'Could not extract video URL'
          });
        }
      } catch (error) {
        console.error(`[Job ${jobId}] Download error for video ${i + 1}:`, error.message);
        downloadResults.push({
          success: false,
          video,
          error: error.message
        });
      }
    }

    const successfulDownloads = downloadResults.filter(r => r.success);
    console.log(`[Job ${jobId}] Downloaded ${successfulDownloads.length}/${videosToDownload.length} videos`);

    // If no videos were downloaded, use mock data for demo
    if (successfulDownloads.length === 0) {
      console.log(`[Job ${jobId}] Using video metadata only (no actual downloads)`);
      // Continue with just the scraped metadata
    }

    // =================================================================
    // STEP 3: Extract audio
    // =================================================================
    updateJobStatus(jobId, JOB_STATUS.EXTRACTING_AUDIO, 'Extracting audio from videos...');

    const audioExtractionResults = [];

    for (let i = 0; i < successfulDownloads.length; i++) {
      const { filePath, video } = successfulDownloads[i];
      updateJobStatus(
        jobId,
        JOB_STATUS.EXTRACTING_AUDIO,
        `Extracting audio ${i + 1}/${successfulDownloads.length}...`
      );

      try {
        const audioPath = await extractAudio(filePath, tempDir);
        audioFiles.push(audioPath);
        audioExtractionResults.push({
          success: true,
          audioPath,
          metadata: video
        });
      } catch (error) {
        console.error(`[Job ${jobId}] Audio extraction error:`, error.message);
        audioExtractionResults.push({
          success: false,
          error: error.message,
          metadata: video
        });
      }
    }

    const successfulExtractions = audioExtractionResults.filter(r => r.success);
    console.log(`[Job ${jobId}] Extracted ${successfulExtractions.length} audio files`);

    // =================================================================
    // STEP 4: Transcribe audio
    // =================================================================
    updateJobStatus(jobId, JOB_STATUS.TRANSCRIBING, 'Transcribing videos...');

    let transcriptions = [];

    if (successfulExtractions.length > 0) {
      // Transcribe extracted audio
      transcriptions = await transcriptionService.transcribeMultiple(
        successfulExtractions.map(r => ({
          path: r.audioPath,
          metadata: r.metadata
        })),
        null, // Auto-detect language
        (msg) => updateJobStatus(jobId, JOB_STATUS.TRANSCRIBING, msg)
      );
    } else {
      // If no audio was extracted, create mock transcriptions from captions
      console.log(`[Job ${jobId}] Using captions as transcriptions (no audio available)`);
      transcriptions = profileData.videos.map(video => ({
        success: true,
        metadata: video,
        transcription: {
          text: video.caption || 'No caption available',
          duration: 30,
          language: 'es'
        }
      }));
    }

    const successfulTranscriptions = transcriptions.filter(t => t.success);
    console.log(`[Job ${jobId}] Transcribed ${successfulTranscriptions.length} videos`);

    if (successfulTranscriptions.length === 0) {
      throw new Error('No transcriptions were successful. Please try again.');
    }

    // =================================================================
    // STEP 5: Analyze patterns
    // =================================================================
    updateJobStatus(jobId, JOB_STATUS.ANALYZING, 'Analyzing content patterns...');

    const analysisResults = await aiAnalysisService.analyzeTranscriptions(
      transcriptions,
      profileData,
      (msg) => updateJobStatus(jobId, JOB_STATUS.ANALYZING, msg)
    );

    // =================================================================
    // STEP 6: Generate scripts
    // =================================================================
    updateJobStatus(jobId, JOB_STATUS.GENERATING_SCRIPTS, 'Generating viral scripts...');

    const scriptsResults = await aiAnalysisService.generateScripts(
      analysisResults,
      profileData,
      5,
      (msg) => updateJobStatus(jobId, JOB_STATUS.GENERATING_SCRIPTS, msg)
    );

    // =================================================================
    // STEP 7: Complete
    // =================================================================
    updateJobStatus(jobId, JOB_STATUS.COMPLETED, 'Analysis complete!');

    // Store results
    job.data = {
      profile: {
        username: profileData.username,
        platform: profileData.platform,
        profileUrl: profileData.profileUrl,
        fullName: profileData.fullName,
        bio: profileData.bio,
        followers: profileData.followers,
        profilePic: profileData.profilePic
      },
      videos: profileData.videos.map((v, i) => ({
        ...v,
        transcription: transcriptions[i]?.transcription?.text || v.caption || null
      })),
      analysis: analysisResults.analysis,
      scripts: scriptsResults.scripts,
      metadata: {
        videosAnalyzed: successfulTranscriptions.length,
        totalVideosFound: profileData.videos.length,
        analysisDate: new Date().toISOString(),
        processingTime: Date.now() - new Date(job.createdAt).getTime()
      }
    };

    console.log(`[Job ${jobId}] Completed successfully`);

  } catch (error) {
    console.error(`[Job ${jobId}] Error:`, error.message);
    updateJobStatus(jobId, JOB_STATUS.ERROR, error.message);
    throw error;

  } finally {
    // Cleanup temporary files
    console.log(`[Job ${jobId}] Cleaning up temporary files...`);

    for (const file of [...downloadedFiles, ...audioFiles]) {
      try {
        await videoDownloader.deleteFile(file);
      } catch (e) {
        // Ignore cleanup errors
      }
    }
  }
}

/**
 * Get job status
 * @param {string} jobId - Job ID
 * @returns {Object|null} Job status or null if not found
 */
function getJobStatus(jobId) {
  const job = jobs.get(jobId);
  if (!job) return null;

  return {
    id: job.id,
    username: job.username,
    platform: job.platform,
    status: job.status,
    progress: job.progress,
    statusMessage: job.statusMessage,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    error: job.error
  };
}

/**
 * Get job results
 * @param {string} jobId - Job ID
 * @returns {Object|null} Job results or null if not found
 */
function getJobResults(jobId) {
  const job = jobs.get(jobId);
  if (!job) return null;

  return {
    id: job.id,
    status: job.status,
    progress: job.progress,
    error: job.error,
    data: job.data
  };
}

/**
 * Get all jobs (for debugging)
 * @returns {Object} All jobs
 */
function getAllJobs() {
  const allJobs = {};
  for (const [id, job] of jobs) {
    allJobs[id] = {
      id: job.id,
      username: job.username,
      platform: job.platform,
      status: job.status,
      createdAt: job.createdAt
    };
  }
  return allJobs;
}

/**
 * Cancel a running job
 * @param {string} jobId - Job ID
 * @returns {boolean} Success status
 */
function cancelJob(jobId) {
  const job = jobs.get(jobId);
  if (!job) return false;

  if (job.status === JOB_STATUS.COMPLETED || job.status === JOB_STATUS.ERROR) {
    return false;
  }

  updateJobStatus(jobId, JOB_STATUS.CANCELLED, 'Job cancelled by user');
  return true;
}

/**
 * Clean up old jobs (older than 1 hour)
 */
function cleanupOldJobs() {
  const maxAge = 60 * 60 * 1000; // 1 hour
  const now = Date.now();

  for (const [id, job] of jobs) {
    const jobAge = now - new Date(job.createdAt).getTime();
    if (jobAge > maxAge) {
      jobs.delete(id);
      console.log(`[Cleanup] Removed old job: ${id}`);
    }
  }
}

// Run cleanup every 15 minutes
setInterval(cleanupOldJobs, 15 * 60 * 1000);

/**
 * Start a URL-based analysis job (no scraping required)
 * @param {Array<string>} urls - Array of video URLs
 * @param {string} creatorName - Creator name or niche description
 * @param {Object} customization - Customization options for script generation
 * @returns {string} Job ID
 */
async function startUrlAnalysisJob(urls, creatorName, customization = {}) {
  const jobId = `job_${Date.now()}_${uuidv4().slice(0, 8)}`;

  // Detect platform from URLs
  const platform = urls[0].includes('tiktok') ? 'tiktok' : 'instagram';

  // Default customization values
  const defaultCustomization = {
    tone: 'energetico',
    hookStyle: 'pregunta',
    scriptLength: 'medio',
    numScripts: 5,
    ctaType: 'mixto',
    targetAudience: 'general',
    additionalInstructions: ''
  };

  const finalCustomization = { ...defaultCustomization, ...customization };

  // Initialize job
  jobs.set(jobId, {
    id: jobId,
    username: creatorName,
    platform,
    urls,
    customization: finalCustomization,
    status: JOB_STATUS.PENDING,
    progress: PROGRESS_STEPS[JOB_STATUS.PENDING],
    statusMessage: 'Job created',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    data: null,
    error: null
  });

  console.log(`[Job ${jobId}] Created URL analysis for ${urls.length} videos`);
  console.log(`[Job ${jobId}] Customization:`, finalCustomization);

  // Start processing asynchronously
  processUrlJob(jobId).catch(error => {
    console.error(`[Job ${jobId}] Fatal error:`, error.message);
    updateJobStatus(jobId, JOB_STATUS.ERROR, error.message);
  });

  return jobId;
}

/**
 * Process URL-based job - downloads videos, transcribes, and analyzes
 * @param {string} jobId - Job ID
 */
async function processUrlJob(jobId) {
  const job = jobs.get(jobId);
  if (!job) {
    throw new Error('Job not found');
  }

  const { urls, username: creatorName, platform, customization } = job;
  const tempDir = path.join(__dirname, '../temp');
  await ensureDirectory(tempDir);

  // Track files for cleanup
  const downloadedFiles = [];
  const audioFiles = [];

  try {
    const OpenAI = require('openai');
    const { exec } = require('child_process');
    const util = require('util');
    const execPromise = util.promisify(exec);
    const fs = require('fs');

    if (!process.env.OPENAI_API_KEY) {
      throw new Error('OpenAI API key not configured. Please set OPENAI_API_KEY environment variable.');
    }

    const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

    // =================================================================
    // STEP 1: Validate URLs
    // =================================================================
    updateJobStatus(jobId, JOB_STATUS.SCRAPING, `Validating ${urls.length} video URLs...`);
    console.log(`[Job ${jobId}] Starting URL analysis for ${urls.length} videos`);

    // =================================================================
    // STEP 2: Download videos using yt-dlp
    // =================================================================
    updateJobStatus(jobId, JOB_STATUS.DOWNLOADING, 'Downloading videos...');

    const videoResults = [];

    for (let i = 0; i < urls.length; i++) {
      const url = urls[i];
      updateJobStatus(jobId, JOB_STATUS.DOWNLOADING, `Downloading video ${i + 1}/${urls.length}...`);

      try {
        const videoId = `video_${jobId}_${i}`;
        const outputPath = path.join(tempDir, `${videoId}.mp4`);

        // Use yt-dlp to download the video
        const ytDlpCmd = `yt-dlp -f "best[ext=mp4]/best" --no-playlist --max-filesize 50M -o "${outputPath}" "${url}"`;

        console.log(`[Job ${jobId}] Downloading: ${url}`);
        await execPromise(ytDlpCmd, { timeout: 120000 }); // 2 min timeout

        if (fs.existsSync(outputPath)) {
          downloadedFiles.push(outputPath);
          videoResults.push({
            success: true,
            url,
            filePath: outputPath,
            index: i
          });
          console.log(`[Job ${jobId}] Downloaded video ${i + 1}`);
        } else {
          throw new Error('Video file not created');
        }
      } catch (error) {
        console.error(`[Job ${jobId}] Failed to download video ${i + 1}:`, error.message);
        videoResults.push({
          success: false,
          url,
          error: error.message,
          index: i
        });
      }
    }

    const successfulDownloads = videoResults.filter(v => v.success);
    console.log(`[Job ${jobId}] Downloaded ${successfulDownloads.length}/${urls.length} videos`);

    if (successfulDownloads.length === 0) {
      throw new Error('No videos could be downloaded. Check that the URLs are valid and public.');
    }

    // =================================================================
    // STEP 3: Extract audio
    // =================================================================
    updateJobStatus(jobId, JOB_STATUS.EXTRACTING_AUDIO, 'Extracting audio from videos...');

    const audioResults = [];

    for (let i = 0; i < successfulDownloads.length; i++) {
      const { filePath, url, index } = successfulDownloads[i];
      updateJobStatus(jobId, JOB_STATUS.EXTRACTING_AUDIO, `Extracting audio ${i + 1}/${successfulDownloads.length}...`);

      try {
        const audioPath = path.join(tempDir, `audio_${jobId}_${index}.mp3`);

        // Use ffmpeg to extract audio
        const ffmpegCmd = `ffmpeg -i "${filePath}" -vn -acodec libmp3lame -ar 16000 -ac 1 -q:a 9 -y "${audioPath}"`;

        await execPromise(ffmpegCmd, { timeout: 60000 });

        if (fs.existsSync(audioPath)) {
          audioFiles.push(audioPath);
          audioResults.push({
            success: true,
            audioPath,
            url,
            index
          });
          console.log(`[Job ${jobId}] Extracted audio ${i + 1}`);
        } else {
          throw new Error('Audio file not created');
        }
      } catch (error) {
        console.error(`[Job ${jobId}] Failed to extract audio ${i + 1}:`, error.message);
        audioResults.push({
          success: false,
          url,
          error: error.message,
          index
        });
      }
    }

    const successfulExtractions = audioResults.filter(a => a.success);
    console.log(`[Job ${jobId}] Extracted ${successfulExtractions.length} audio files`);

    // =================================================================
    // STEP 4: Transcribe with Whisper
    // =================================================================
    updateJobStatus(jobId, JOB_STATUS.TRANSCRIBING, 'Transcribing videos with Whisper...');

    const transcriptions = [];

    for (let i = 0; i < successfulExtractions.length; i++) {
      const { audioPath, url, index } = successfulExtractions[i];
      updateJobStatus(jobId, JOB_STATUS.TRANSCRIBING, `Transcribing video ${i + 1}/${successfulExtractions.length}...`);

      try {
        const audioFile = fs.createReadStream(audioPath);

        const transcription = await openai.audio.transcriptions.create({
          file: audioFile,
          model: 'whisper-1',
          language: 'es',
          response_format: 'text'
        });

        transcriptions.push({
          success: true,
          url,
          index,
          text: transcription
        });

        console.log(`[Job ${jobId}] Transcribed video ${i + 1}: ${transcription.substring(0, 100)}...`);
      } catch (error) {
        console.error(`[Job ${jobId}] Failed to transcribe video ${i + 1}:`, error.message);
        transcriptions.push({
          success: false,
          url,
          index,
          text: '',
          error: error.message
        });
      }
    }

    const successfulTranscriptions = transcriptions.filter(t => t.success && t.text);
    console.log(`[Job ${jobId}] Transcribed ${successfulTranscriptions.length} videos`);

    if (successfulTranscriptions.length === 0) {
      throw new Error('No videos could be transcribed. The videos may not have speech or audio.');
    }

    // =================================================================
    // STEP 5: Analyze patterns with GPT-4
    // =================================================================
    updateJobStatus(jobId, JOB_STATUS.ANALYZING, 'Analyzing viral patterns with AI...');

    // Prepare transcription text for analysis
    const transcriptionText = successfulTranscriptions
      .map((t, i) => `--- VIDEO ${i + 1} ---\n${t.text}`)
      .join('\n\n');

    const analysisResponse = await openai.chat.completions.create({
      model: 'gpt-4-turbo-preview',
      messages: [
        {
          role: 'system',
          content: `Eres un experto en contenido viral para ${platform}. Analiza las TRANSCRIPCIONES REALES de videos exitosos y detecta patrones especificos. Siempre responde en espanol.`
        },
        {
          role: 'user',
          content: `Analiza estas ${successfulTranscriptions.length} transcripciones REALES de videos de ${platform} del creador/nicho "${creatorName}".

TRANSCRIPCIONES:
${transcriptionText}

Basandote en el CONTENIDO REAL de estas transcripciones, genera un analisis detallado. Identifica:
- Los hooks exactos que usan (las primeras frases)
- El tono y estilo de comunicacion real
- Los temas especificos que tratan
- Las frases y palabras que repiten
- Como cierran los videos

Genera un JSON con esta estructura exacta:
{
  "hooks": {
    "patterns": [
      {"type": "string", "example": "frase exacta del video", "effectiveness": 85}
    ],
    "bestPerforming": "frase exacta del mejor hook",
    "commonElements": ["elementos especificos encontrados"]
  },
  "toneAndStyle": {
    "formalityLevel": 5,
    "energyLevel": 8,
    "emotionalTone": "string",
    "recurringPhrases": ["frases exactas que repiten"],
    "characteristics": ["caracteristicas especificas"]
  },
  "themesAndKeywords": {
    "mainTopics": ["temas especificos de los videos"],
    "keywords": ["palabras clave reales usadas"],
    "painPoints": ["problemas que mencionan"],
    "niche": "nicho especifico"
  },
  "callToActions": {
    "types": ["tipos de CTA usados"],
    "bestExamples": ["CTAs exactos de los videos"],
    "optimalPosition": "donde los colocan",
    "effectiveness": "string"
  },
  "retentionTechniques": {
    "openLoops": ["frases de open loops usadas"],
    "valuePromises": ["promesas de valor hechas"],
    "curiosityElements": ["elementos de curiosidad"]
  },
  "optimalDuration": {
    "averageSeconds": 45,
    "recommendedRange": {"min": 30, "max": 60},
    "correlation": "string"
  },
  "overallStrategy": "estrategia general basada en el contenido real"
}`
        }
      ],
      temperature: 0.7,
      response_format: { type: 'json_object' }
    });

    let analysis;
    try {
      analysis = JSON.parse(analysisResponse.choices[0].message.content);
    } catch (e) {
      console.error('Failed to parse analysis response:', e);
      analysis = getDefaultAnalysis();
    }

    // =================================================================
    // STEP 6: Generate Scripts based on real content
    // =================================================================
    updateJobStatus(jobId, JOB_STATUS.GENERATING_SCRIPTS, 'Generating viral scripts based on real content...');

    // Build customization context
    const toneDescriptions = {
      'energetico': 'Energetico, entusiasta, con mucha energia y emocion. Usa exclamaciones y un ritmo rapido.',
      'casual': 'Casual, relajado, como hablando con un amigo. Usa lenguaje coloquial y cercano.',
      'profesional': 'Profesional y serio, con autoridad y credibilidad. Evita coloquialismos.',
      'educativo': 'Educativo y didactico, explicando paso a paso con claridad.',
      'humor': 'Con humor, entretenido, usando chistes, ironias o situaciones comicas.',
      'controversial': 'Controversial y provocador, desafiando creencias comunes o generando debate.',
      'inspirador': 'Inspirador y emotivo, conectando con las emociones y motivando a la accion.'
    };

    const hookStyleDescriptions = {
      'pregunta': 'Empieza con una PREGUNTA INTRIGANTE que genere curiosidad inmediata. Ej: "¿Sabias que...?", "¿Por que nadie habla de...?", "¿Te has preguntado...?"',
      'dato': 'Empieza con un DATO IMPACTANTE o estadistica sorprendente. Ej: "El 90% de las personas no sabe esto...", "Solo el 1% conoce este truco..."',
      'historia': 'Empieza con el INICIO DE UNA HISTORIA personal o de alguien mas. Ej: "Hace 2 meses estaba igual que tu...", "Te cuento lo que me paso..."',
      'controversia': 'Empieza con una AFIRMACION CONTROVERSIAL que desafie lo establecido. Ej: "Todo lo que te dijeron sobre X es mentira", "Esto va a molestar a muchos pero..."',
      'secreto': 'Empieza REVELANDO UN SECRETO o informacion exclusiva. Ej: "Nadie te cuenta esto pero...", "El secreto que los expertos no quieren que sepas..."',
      'error': 'Empieza mencionando un ERROR COMUN que la gente comete. Ej: "El error #1 que estas cometiendo es...", "Si haces esto estas perdiendo dinero..."',
      'transformacion': 'Empieza con un ANTES/DESPUES o transformacion. Ej: "Antes no podia... ahora...", "De ganar X a ganar Y en solo..."',
      'urgencia': 'Empieza generando URGENCIA o escasez. Ej: "Solo tienes hasta...", "Esto va a desaparecer pronto...", "Si no haces esto hoy..."'
    };

    const lengthDescriptions = {
      'corto': '15-30 segundos. Hook de 3 seg, desarrollo de 15-20 seg, cierre de 5 seg. MUY conciso.',
      'medio': '30-60 segundos. Hook de 3-5 seg, desarrollo de 20-40 seg, cierre de 10 seg. Balance perfecto.',
      'largo': '60-90 segundos. Hook de 5 seg, desarrollo de 45-60 seg, cierre de 15 seg. Mas detallado.',
      'extendido': '90+ segundos. Hook de 5-7 seg, desarrollo de 70+ seg, cierre de 15-20 seg. Contenido profundo.'
    };

    const ctaDescriptions = {
      'seguir': 'CTA enfocado en conseguir seguidores: "Sigueme para mas", "Dale follow para no perderte nada"',
      'guardar': 'CTA enfocado en guardar el video: "Guarda esto", "Guardalo antes de que se te olvide"',
      'compartir': 'CTA enfocado en compartir: "Mandalo a alguien que necesita ver esto", "Compartelo con quien..."',
      'comentar': 'CTA enfocado en comentarios: "Dejame en los comentarios si...", "Comenta tu opinion"',
      'link': 'CTA enfocado en visitar link: "Link en mi bio", "Toda la info en el link de mi perfil"',
      'mixto': 'Varia el CTA en cada guion usando diferentes tipos'
    };

    const audienceDescriptions = {
      'general': 'Audiencia general, lenguaje universal',
      'jovenes': 'Jovenes 18-25: usa slang actual, referencias a redes sociales y cultura pop',
      'adultos': 'Adultos 25-40: enfocate en productividad, dinero, familia, crecimiento profesional',
      'profesionales': 'Profesionales: lenguaje tecnico apropiado, enfocate en resultados y eficiencia',
      'emprendedores': 'Emprendedores: habla de negocios, ventas, marketing, libertad financiera',
      'estudiantes': 'Estudiantes: tips de estudio, productividad academica, ahorro, primer empleo'
    };

    const numScripts = customization?.numScripts || 5;
    const toneDesc = toneDescriptions[customization?.tone] || toneDescriptions['energetico'];
    const hookDesc = hookStyleDescriptions[customization?.hookStyle] || hookStyleDescriptions['pregunta'];
    const lengthDesc = lengthDescriptions[customization?.scriptLength] || lengthDescriptions['medio'];
    const ctaDesc = ctaDescriptions[customization?.ctaType] || ctaDescriptions['mixto'];
    const audienceDesc = audienceDescriptions[customization?.targetAudience] || audienceDescriptions['general'];
    const additionalInstructions = customization?.additionalInstructions || '';

    const scriptsResponse = await openai.chat.completions.create({
      model: 'gpt-4-turbo-preview',
      messages: [
        {
          role: 'system',
          content: `Eres un EXPERTO GUIONISTA de contenido viral para ${platform} con anos de experiencia creando videos que superan el millon de vistas.

Tu especialidad es analizar videos exitosos y crear guiones NUEVOS que replican sus patrones de exito pero con contenido original.

REGLAS CRITICAS:
1. Los guiones deben ser LISTOS PARA GRABAR - el creador debe poder leerlos y grabar directamente
2. Cada frase del guion debe ser EXACTAMENTE lo que el creador dira frente a camara
3. NO uses indicaciones como "[pausa]" o "[enfasis]" - escribe el texto natural
4. Los hooks deben captar atencion en los PRIMEROS 2 SEGUNDOS
5. El desarrollo debe mantener la atencion con micro-hooks cada 10-15 segundos
6. El cierre debe ser memorable y el CTA debe sentirse natural, no forzado

Siempre responde en espanol.`
        },
        {
          role: 'user',
          content: `MISION: Crear ${numScripts} guiones virales ORIGINALES para "${creatorName}" basados en el analisis de sus videos exitosos.

=== TRANSCRIPCIONES REALES DE VIDEOS EXITOSOS ===
${transcriptionText}

=== PATRONES DETECTADOS EN EL ANALISIS ===
- Nicho: ${analysis.themesAndKeywords?.niche || 'Contenido general'}
- Temas principales: ${analysis.themesAndKeywords?.mainTopics?.join(', ') || 'Varios'}
- Tono detectado: ${analysis.toneAndStyle?.emotionalTone || 'Energetico'}
- Frases que repite: ${analysis.toneAndStyle?.recurringPhrases?.join(', ') || 'N/A'}
- Hooks que funcionan: ${analysis.hooks?.patterns?.map(p => `"${p.example}"`).join(', ') || 'N/A'}
- CTAs usados: ${analysis.callToActions?.bestExamples?.join(', ') || 'N/A'}

=== PERSONALIZACION SOLICITADA ===
TONO: ${toneDesc}

ESTILO DE HOOK: ${hookDesc}

DURACION: ${lengthDesc}

TIPO DE CTA: ${ctaDesc}

AUDIENCIA: ${audienceDesc}

${additionalInstructions ? `INSTRUCCIONES ADICIONALES DEL USUARIO:\n${additionalInstructions}\n` : ''}

=== INSTRUCCIONES PARA LOS GUIONES ===

1. HOOK (Primeros 2-3 segundos):
   - Debe seguir el estilo de hook solicitado
   - Debe ser IMPOSIBLE de ignorar
   - Crea curiosidad o genera una emocion fuerte inmediata

2. DESARROLLO:
   - Escribe EXACTAMENTE lo que el creador dira, palabra por palabra
   - Divide en puntos claros que fluyan naturalmente
   - Incluye "micro-hooks" cada 10-15 segundos para mantener atencion
   - Mantén el tono consistente en todo el guion

3. CIERRE + CTA:
   - El cierre debe resumir el valor o dar un remate memorable
   - El CTA debe sentirse natural, no forzado
   - Usa el estilo de CTA solicitado

Genera un JSON con esta estructura:
{
  "scripts": [
    {
      "id": 1,
      "title": "titulo corto y descriptivo del guion",
      "hook": {
        "text": "TEXTO EXACTO del hook para decir",
        "technique": "tecnica usada (pregunta, dato, etc)",
        "durationSeconds": 3
      },
      "development": {
        "points": [
          "Primera frase del desarrollo...",
          "Segunda frase...",
          "Tercera frase...",
          "Cuarta frase..."
        ],
        "keyMessages": ["mensaje clave 1", "mensaje clave 2"]
      },
      "closing": {
        "text": "TEXTO EXACTO del cierre",
        "cta": "TEXTO EXACTO del CTA",
        "ctaType": "tipo de CTA"
      },
      "fullScript": "GUION COMPLETO: Hook + Desarrollo + Cierre todo junto, listo para leer y grabar",
      "estimatedDurationSeconds": 45,
      "productionNotes": {
        "cameraAngles": ["sugerencias de angulos"],
        "suggestedMusic": "tipo de musica o trending sound",
        "visualCues": ["que mostrar visualmente"],
        "bodyLanguage": ["expresiones y gestos sugeridos"]
      },
      "viralityScore": {
        "score": 8,
        "justification": "explicacion de por que este guion funcionara"
      },
      "targetEmotion": "emocion principal que genera",
      "hashtags": ["hashtag1", "hashtag2", "hashtag3"]
    }
  ]
}`
        }
      ],
      temperature: 0.85,
      response_format: { type: 'json_object' }
    });

    let scriptsData;
    try {
      scriptsData = JSON.parse(scriptsResponse.choices[0].message.content);
    } catch (e) {
      console.error('Failed to parse scripts response:', e);
      scriptsData = { scripts: getDefaultScripts() };
    }

    // =================================================================
    // STEP 7: Complete
    // =================================================================
    updateJobStatus(jobId, JOB_STATUS.COMPLETED, 'Analysis complete!');

    // Create video entries with real transcriptions
    const videos = urls.map((url, i) => {
      const transcription = transcriptions.find(t => t.index === i);
      return {
        id: `video_${i + 1}`,
        url: url,
        thumbnail: null,
        views: null,
        likes: null,
        comments: null,
        caption: `Video ${i + 1}`,
        transcription: transcription?.text || 'Transcripcion no disponible'
      };
    });

    // Store results
    job.data = {
      profile: {
        username: creatorName,
        platform: platform,
        profileUrl: urls[0],
        followers: null,
        note: 'Analisis basado en transcripciones reales de los videos'
      },
      videos: videos,
      analysis: analysis,
      scripts: scriptsData.scripts || [],
      metadata: {
        videosAnalyzed: successfulTranscriptions.length,
        totalVideosFound: urls.length,
        videosDownloaded: successfulDownloads.length,
        videosTranscribed: successfulTranscriptions.length,
        analysisDate: new Date().toISOString(),
        processingTime: Date.now() - new Date(job.createdAt).getTime(),
        mode: 'url-based-with-transcription'
      }
    };

    console.log(`[Job ${jobId}] URL analysis completed successfully with real transcriptions`);

  } catch (error) {
    console.error(`[Job ${jobId}] Error:`, error.message);
    updateJobStatus(jobId, JOB_STATUS.ERROR, error.message);
    throw error;

  } finally {
    // Cleanup temporary files
    console.log(`[Job ${jobId}] Cleaning up temporary files...`);
    const fs = require('fs');

    for (const file of [...downloadedFiles, ...audioFiles]) {
      try {
        if (fs.existsSync(file)) {
          fs.unlinkSync(file);
          console.log(`[Job ${jobId}] Deleted: ${file}`);
        }
      } catch (e) {
        // Ignore cleanup errors
      }
    }
  }
}

/**
 * Get default analysis structure
 */
function getDefaultAnalysis() {
  return {
    hooks: {
      patterns: [
        { type: 'Pregunta directa', example: '¿Sabias que...?', effectiveness: 85 },
        { type: 'Afirmacion impactante', example: 'Esto cambio mi vida', effectiveness: 78 }
      ],
      bestPerforming: '¿Quieres saber el secreto?',
      commonElements: ['Curiosidad', 'Urgencia', 'Valor']
    },
    toneAndStyle: {
      formalityLevel: 4,
      energyLevel: 8,
      emotionalTone: 'Energetico y motivacional',
      recurringPhrases: ['Escucha esto', 'Te voy a contar'],
      characteristics: ['Directo', 'Conversacional']
    },
    themesAndKeywords: {
      mainTopics: ['Contenido viral', 'Crecimiento'],
      keywords: ['exito', 'viral', 'tips'],
      painPoints: ['No saber por donde empezar'],
      niche: 'Contenido general'
    },
    callToActions: {
      types: ['Seguir', 'Guardar', 'Compartir'],
      bestExamples: ['Guarda esto', 'Sigueme para mas'],
      optimalPosition: 'Final del video',
      effectiveness: 'Alto'
    },
    retentionTechniques: {
      openLoops: ['Espera al final...'],
      valuePromises: ['Te doy 3 tips'],
      curiosityElements: ['Pattern interrupt']
    },
    optimalDuration: {
      averageSeconds: 45,
      recommendedRange: { min: 30, max: 60 },
      correlation: 'Videos cortos tienen mejor retencion'
    },
    overallStrategy: 'Contenido educativo con hooks fuertes y CTAs claros.'
  };
}

/**
 * Get default scripts
 */
function getDefaultScripts() {
  return [
    {
      id: 1,
      title: 'Hook de Curiosidad',
      hook: {
        text: 'Nadie te cuenta esto pero...',
        technique: 'Curiosidad + exclusividad',
        durationSeconds: 3
      },
      development: {
        points: ['Punto 1 del desarrollo', 'Punto 2 del desarrollo', 'Punto 3 del desarrollo'],
        keyMessages: ['Mensaje clave']
      },
      closing: {
        text: 'Pruebalo y me cuentas',
        cta: 'Guarda este video',
        ctaType: 'Save'
      },
      estimatedDurationSeconds: 45,
      productionNotes: {
        cameraAngles: ['Close-up'],
        suggestedMusic: 'Trending sound',
        bodyLanguage: ['Contacto visual']
      },
      viralityScore: { score: 8, justification: 'Hook fuerte' },
      targetEmotion: 'Curiosidad',
      hashtags: ['viral', 'tips', 'fyp']
    }
  ];
}

module.exports = {
  startAnalysisJob,
  startUrlAnalysisJob,
  getJobStatus,
  getJobResults,
  getAllJobs,
  cancelJob
};
