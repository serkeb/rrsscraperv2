/**
 * Transcription Service
 * Uses OpenAI Whisper API to transcribe audio files
 */

const OpenAI = require('openai');
const fs = require('fs');
const path = require('path');
const {
  fileExists,
  getFileSize,
  formatBytes,
  retryWithBackoff
} = require('../utils/helpers');
const { splitAudio } = require('../utils/videoProcessor');

// Initialize OpenAI client
const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY
});

// Whisper API has a 25MB file size limit
const MAX_FILE_SIZE = 25 * 1024 * 1024; // 25MB

/**
 * Transcribe an audio file using OpenAI Whisper
 * @param {string} audioPath - Path to audio file
 * @param {string} language - Language code (optional, auto-detect if not specified)
 * @param {Function} onProgress - Progress callback
 * @returns {Promise<Object>} Transcription result
 */
async function transcribeAudio(audioPath, language = null, onProgress = () => {}) {
  // Validate file exists
  if (!await fileExists(audioPath)) {
    throw new Error(`Audio file not found: ${audioPath}`);
  }

  const fileSize = await getFileSize(audioPath);
  console.log(`[Whisper] Processing: ${path.basename(audioPath)} (${formatBytes(fileSize)})`);
  onProgress('Preparing audio for transcription...');

  // Check file size - split if too large
  if (fileSize > MAX_FILE_SIZE) {
    console.log(`[Whisper] File exceeds ${formatBytes(MAX_FILE_SIZE)}, splitting into chunks`);
    return transcribeLargeAudio(audioPath, language, onProgress);
  }

  // Transcribe single file
  return transcribeSingleFile(audioPath, language, onProgress);
}

/**
 * Transcribe a single audio file
 * @param {string} audioPath - Path to audio file
 * @param {string} language - Language code
 * @param {Function} onProgress - Progress callback
 * @returns {Promise<Object>} Transcription result
 */
async function transcribeSingleFile(audioPath, language, onProgress) {
  console.log(`[Whisper] Starting transcription...`);
  onProgress('Transcribing audio...');

  try {
    const audioFile = fs.createReadStream(audioPath);

    const transcriptionParams = {
      file: audioFile,
      model: 'whisper-1',
      response_format: 'verbose_json', // Get timestamps and metadata
    };

    // Only set language if explicitly provided
    if (language) {
      transcriptionParams.language = language;
    }

    const response = await retryWithBackoff(
      () => openai.audio.transcriptions.create(transcriptionParams),
      3,
      2000
    );

    console.log(`[Whisper] Transcription complete`);
    console.log(`[Whisper] Detected language: ${response.language}`);
    console.log(`[Whisper] Duration: ${response.duration}s`);

    return {
      text: response.text,
      language: response.language,
      duration: response.duration,
      segments: response.segments || [],
      words: response.words || []
    };

  } catch (error) {
    if (error.code === 'insufficient_quota') {
      throw new Error('OpenAI API quota exceeded. Please check your billing.');
    }
    if (error.code === 'invalid_api_key') {
      throw new Error('Invalid OpenAI API key. Please check your configuration.');
    }
    throw new Error(`Transcription failed: ${error.message}`);
  }
}

/**
 * Transcribe a large audio file by splitting into chunks
 * @param {string} audioPath - Path to audio file
 * @param {string} language - Language code
 * @param {Function} onProgress - Progress callback
 * @returns {Promise<Object>} Combined transcription result
 */
async function transcribeLargeAudio(audioPath, language, onProgress) {
  const tempDir = path.dirname(audioPath);

  // Split audio into 10-minute chunks
  const chunkPaths = await splitAudio(audioPath, tempDir, 600);
  console.log(`[Whisper] Split into ${chunkPaths.length} chunks`);

  const transcriptions = [];
  let totalDuration = 0;
  let detectedLanguage = null;

  for (let i = 0; i < chunkPaths.length; i++) {
    const chunkPath = chunkPaths[i];
    onProgress(`Transcribing chunk ${i + 1}/${chunkPaths.length}...`);

    const result = await transcribeSingleFile(chunkPath, language || detectedLanguage, () => {});

    // Use detected language for subsequent chunks
    if (!detectedLanguage && result.language) {
      detectedLanguage = result.language;
    }

    transcriptions.push(result);
    totalDuration += result.duration || 0;

    // Clean up chunk file
    if (chunkPath !== audioPath) {
      try {
        fs.unlinkSync(chunkPath);
      } catch (e) {
        // Ignore cleanup errors
      }
    }
  }

  // Combine transcriptions
  const combinedText = transcriptions.map(t => t.text).join(' ');
  const allSegments = [];
  let timeOffset = 0;

  for (const trans of transcriptions) {
    if (trans.segments) {
      for (const segment of trans.segments) {
        allSegments.push({
          ...segment,
          start: segment.start + timeOffset,
          end: segment.end + timeOffset
        });
      }
    }
    timeOffset += trans.duration || 0;
  }

  return {
    text: combinedText,
    language: detectedLanguage,
    duration: totalDuration,
    segments: allSegments,
    words: [],
    chunksProcessed: chunkPaths.length
  };
}

/**
 * Transcribe multiple audio files
 * @param {Array<Object>} audioFiles - Array of {path, metadata} objects
 * @param {string} language - Language code
 * @param {Function} onProgress - Progress callback
 * @returns {Promise<Array>} Array of transcription results
 */
async function transcribeMultiple(audioFiles, language = null, onProgress = () => {}) {
  const results = [];

  for (let i = 0; i < audioFiles.length; i++) {
    const { path: audioPath, metadata } = audioFiles[i];
    onProgress(`Transcribing audio ${i + 1}/${audioFiles.length}...`);

    try {
      const transcription = await transcribeAudio(
        audioPath,
        language,
        (msg) => onProgress(`Audio ${i + 1}/${audioFiles.length}: ${msg}`)
      );

      results.push({
        success: true,
        path: audioPath,
        metadata,
        transcription
      });

      console.log(`[Whisper] Completed ${i + 1}/${audioFiles.length}`);

    } catch (error) {
      console.error(`[Whisper] Failed to transcribe ${audioPath}:`, error.message);
      results.push({
        success: false,
        path: audioPath,
        metadata,
        error: error.message
      });
    }
  }

  return results;
}

/**
 * Extract key moments from transcription segments
 * @param {Array} segments - Transcription segments with timestamps
 * @returns {Array} Key moments with timestamps
 */
function extractKeyMoments(segments) {
  if (!segments || segments.length === 0) return [];

  const keyMoments = [];

  // First 5 seconds - the hook
  const hookSegments = segments.filter(s => s.start < 5);
  if (hookSegments.length > 0) {
    keyMoments.push({
      type: 'hook',
      start: 0,
      end: Math.min(5, hookSegments[hookSegments.length - 1].end),
      text: hookSegments.map(s => s.text).join(' ').trim()
    });
  }

  // Find potential high-energy moments (longer segments, exclamations)
  for (const segment of segments) {
    if (segment.text.includes('!') || segment.text.includes('?')) {
      keyMoments.push({
        type: 'emphasis',
        start: segment.start,
        end: segment.end,
        text: segment.text.trim()
      });
    }
  }

  // Last segment - often the CTA
  if (segments.length > 0) {
    const lastSegment = segments[segments.length - 1];
    keyMoments.push({
      type: 'cta',
      start: lastSegment.start,
      end: lastSegment.end,
      text: lastSegment.text.trim()
    });
  }

  return keyMoments;
}

/**
 * Get word frequency from transcription
 * @param {string} text - Transcription text
 * @returns {Object} Word frequency map
 */
function getWordFrequency(text) {
  if (!text) return {};

  // Common stop words to ignore
  const stopWords = new Set([
    'the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for',
    'of', 'with', 'by', 'from', 'is', 'are', 'was', 'were', 'be', 'been',
    'being', 'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would',
    'could', 'should', 'may', 'might', 'must', 'can', 'this', 'that',
    'these', 'those', 'i', 'you', 'he', 'she', 'it', 'we', 'they', 'my',
    'your', 'his', 'her', 'its', 'our', 'their', 'what', 'which', 'who',
    'when', 'where', 'why', 'how', 'all', 'each', 'every', 'both', 'few',
    'more', 'most', 'other', 'some', 'such', 'no', 'not', 'only', 'same',
    'so', 'than', 'too', 'very', 'just', 'also', 'now', 'here', 'there',
    'then', 'if', 'about', 'into', 'through', 'during', 'before', 'after',
    'above', 'below', 'between', 'under', 'again', 'further', 'once',
    'el', 'la', 'los', 'las', 'un', 'una', 'de', 'en', 'que', 'y', 'es',
    'por', 'para', 'con', 'como', 'pero', 'si', 'no', 'se', 'lo', 'le',
    'me', 'te', 'su', 'mi', 'tu', 'yo', 'eso', 'esto', 'ese', 'esta'
  ]);

  const words = text.toLowerCase()
    .replace(/[^\w\s]/g, '')
    .split(/\s+/)
    .filter(word => word.length > 2 && !stopWords.has(word));

  const frequency = {};
  for (const word of words) {
    frequency[word] = (frequency[word] || 0) + 1;
  }

  return frequency;
}

module.exports = {
  transcribeAudio,
  transcribeMultiple,
  extractKeyMoments,
  getWordFrequency
};
