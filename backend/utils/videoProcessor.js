/**
 * Video Processor Service
 * Uses FFmpeg to extract audio from video files
 */

const ffmpeg = require('fluent-ffmpeg');
const path = require('path');
const fs = require('fs').promises;
const { fileExists, generateUniqueFilename } = require('./helpers');

// Try to set FFmpeg path if available
try {
  const ffmpegPath = require('@ffmpeg-installer/ffmpeg')?.path;
  if (ffmpegPath) {
    ffmpeg.setFfmpegPath(ffmpegPath);
  }
} catch {
  // FFmpeg should be installed system-wide
  console.log('[FFmpeg] Using system FFmpeg installation');
}

/**
 * Extract audio from video file
 * @param {string} videoPath - Path to input video file
 * @param {string} outputDir - Directory for output audio file
 * @returns {Promise<string>} Path to extracted audio file
 */
async function extractAudio(videoPath, outputDir) {
  // Validate input file exists
  if (!await fileExists(videoPath)) {
    throw new Error(`Video file not found: ${videoPath}`);
  }

  // Generate output filename
  const audioFilename = generateUniqueFilename('audio', 'mp3');
  const audioPath = path.join(outputDir, audioFilename);

  console.log(`[FFmpeg] Extracting audio from: ${path.basename(videoPath)}`);

  return new Promise((resolve, reject) => {
    ffmpeg(videoPath)
      .noVideo()                          // Remove video stream
      .audioCodec('libmp3lame')           // Use MP3 codec
      .audioFrequency(44100)              // Set sample rate
      .audioBitrate('128k')               // Set bitrate
      .audioChannels(1)                   // Mono for speech (reduces file size)
      .format('mp3')
      .on('start', (command) => {
        console.log(`[FFmpeg] Command: ${command}`);
      })
      .on('progress', (progress) => {
        if (progress.percent) {
          process.stdout.write(`\r[FFmpeg] Progress: ${progress.percent.toFixed(1)}%`);
        }
      })
      .on('end', async () => {
        console.log('\n[FFmpeg] Audio extraction complete');

        // Verify output file was created
        if (await fileExists(audioPath)) {
          const stats = await fs.stat(audioPath);
          console.log(`[FFmpeg] Output file size: ${(stats.size / 1024).toFixed(2)} KB`);
          resolve(audioPath);
        } else {
          reject(new Error('Audio file was not created'));
        }
      })
      .on('error', (err, stdout, stderr) => {
        console.error('[FFmpeg] Error:', err.message);
        if (stderr) {
          console.error('[FFmpeg] Stderr:', stderr);
        }
        reject(new Error(`FFmpeg error: ${err.message}`));
      })
      .save(audioPath);
  });
}

/**
 * Get video metadata
 * @param {string} videoPath - Path to video file
 * @returns {Promise<Object>} Video metadata
 */
async function getVideoMetadata(videoPath) {
  if (!await fileExists(videoPath)) {
    throw new Error(`Video file not found: ${videoPath}`);
  }

  return new Promise((resolve, reject) => {
    ffmpeg.ffprobe(videoPath, (err, metadata) => {
      if (err) {
        reject(new Error(`Failed to get video metadata: ${err.message}`));
        return;
      }

      const videoStream = metadata.streams.find(s => s.codec_type === 'video');
      const audioStream = metadata.streams.find(s => s.codec_type === 'audio');

      resolve({
        duration: metadata.format.duration || 0,
        size: metadata.format.size || 0,
        bitrate: metadata.format.bit_rate || 0,
        video: videoStream ? {
          codec: videoStream.codec_name,
          width: videoStream.width,
          height: videoStream.height,
          fps: eval(videoStream.r_frame_rate) || 0
        } : null,
        audio: audioStream ? {
          codec: audioStream.codec_name,
          sampleRate: audioStream.sample_rate,
          channels: audioStream.channels
        } : null
      });
    });
  });
}

/**
 * Extract thumbnail from video
 * @param {string} videoPath - Path to video file
 * @param {string} outputDir - Directory for output thumbnail
 * @param {number} timestamp - Timestamp in seconds (default: 1 second)
 * @returns {Promise<string>} Path to thumbnail image
 */
async function extractThumbnail(videoPath, outputDir, timestamp = 1) {
  if (!await fileExists(videoPath)) {
    throw new Error(`Video file not found: ${videoPath}`);
  }

  const thumbnailFilename = generateUniqueFilename('thumb', 'jpg');
  const thumbnailPath = path.join(outputDir, thumbnailFilename);

  return new Promise((resolve, reject) => {
    ffmpeg(videoPath)
      .screenshots({
        timestamps: [timestamp],
        filename: thumbnailFilename,
        folder: outputDir,
        size: '320x?'  // 320px width, proportional height
      })
      .on('end', async () => {
        if (await fileExists(thumbnailPath)) {
          resolve(thumbnailPath);
        } else {
          reject(new Error('Thumbnail was not created'));
        }
      })
      .on('error', (err) => {
        reject(new Error(`Thumbnail extraction error: ${err.message}`));
      });
  });
}

/**
 * Split audio file into chunks for processing large files
 * @param {string} audioPath - Path to audio file
 * @param {string} outputDir - Directory for output chunks
 * @param {number} chunkDuration - Duration per chunk in seconds (default: 10 minutes)
 * @returns {Promise<string[]>} Array of chunk file paths
 */
async function splitAudio(audioPath, outputDir, chunkDuration = 600) {
  if (!await fileExists(audioPath)) {
    throw new Error(`Audio file not found: ${audioPath}`);
  }

  // Get audio duration
  const metadata = await getVideoMetadata(audioPath);
  const totalDuration = metadata.duration;

  // If audio is shorter than chunk duration, return original file
  if (totalDuration <= chunkDuration) {
    return [audioPath];
  }

  console.log(`[FFmpeg] Splitting audio (${totalDuration.toFixed(0)}s) into ${chunkDuration}s chunks`);

  const chunks = [];
  const numChunks = Math.ceil(totalDuration / chunkDuration);

  for (let i = 0; i < numChunks; i++) {
    const startTime = i * chunkDuration;
    const chunkFilename = generateUniqueFilename(`chunk_${i}`, 'mp3');
    const chunkPath = path.join(outputDir, chunkFilename);

    await new Promise((resolve, reject) => {
      ffmpeg(audioPath)
        .setStartTime(startTime)
        .setDuration(Math.min(chunkDuration, totalDuration - startTime))
        .audioCodec('libmp3lame')
        .on('end', () => {
          chunks.push(chunkPath);
          resolve();
        })
        .on('error', reject)
        .save(chunkPath);
    });

    console.log(`[FFmpeg] Created chunk ${i + 1}/${numChunks}`);
  }

  return chunks;
}

/**
 * Check if FFmpeg is available
 * @returns {Promise<boolean>}
 */
async function checkFFmpeg() {
  return new Promise((resolve) => {
    ffmpeg.getAvailableFormats((err, formats) => {
      if (err) {
        console.error('[FFmpeg] Not available:', err.message);
        resolve(false);
      } else {
        console.log('[FFmpeg] Available and working');
        resolve(true);
      }
    });
  });
}

/**
 * Convert video to compatible format
 * @param {string} inputPath - Path to input video
 * @param {string} outputDir - Directory for output video
 * @returns {Promise<string>} Path to converted video
 */
async function convertVideo(inputPath, outputDir) {
  if (!await fileExists(inputPath)) {
    throw new Error(`Input file not found: ${inputPath}`);
  }

  const outputFilename = generateUniqueFilename('converted', 'mp4');
  const outputPath = path.join(outputDir, outputFilename);

  return new Promise((resolve, reject) => {
    ffmpeg(inputPath)
      .videoCodec('libx264')
      .audioCodec('aac')
      .format('mp4')
      .on('end', () => resolve(outputPath))
      .on('error', reject)
      .save(outputPath);
  });
}

module.exports = {
  extractAudio,
  getVideoMetadata,
  extractThumbnail,
  splitAudio,
  checkFFmpeg,
  convertVideo
};
