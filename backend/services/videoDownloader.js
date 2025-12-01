/**
 * Video Downloader Service
 * Downloads videos from URLs and manages temporary files
 */

const axios = require('axios');
const fs = require('fs');
const path = require('path');
const {
  generateUniqueFilename,
  sleep,
  retryWithBackoff,
  cleanupOldFiles,
  ensureDirectory,
  fileExists,
  getFileSize,
  formatBytes,
  getRandomUserAgent
} = require('../utils/helpers');

const TEMP_DIR = path.join(__dirname, '../temp');
const CLEANUP_HOURS = parseInt(process.env.TEMP_CLEANUP_HOURS) || 24;

/**
 * Initialize the temp directory
 */
async function initTempDirectory() {
  await ensureDirectory(TEMP_DIR);

  // Create .gitkeep to preserve directory in git
  const gitkeepPath = path.join(TEMP_DIR, '.gitkeep');
  if (!await fileExists(gitkeepPath)) {
    fs.writeFileSync(gitkeepPath, '');
  }
}

// Initialize on module load
initTempDirectory().catch(console.error);

/**
 * Download a video from URL
 * @param {string} url - Video URL to download
 * @param {string} filename - Optional custom filename
 * @param {Function} onProgress - Progress callback
 * @returns {Promise<string>} Path to downloaded file
 */
async function downloadVideo(url, filename = null, onProgress = () => {}) {
  if (!url) {
    throw new Error('Video URL is required');
  }

  await ensureDirectory(TEMP_DIR);

  const outputFilename = filename || generateUniqueFilename('video', 'mp4');
  const outputPath = path.join(TEMP_DIR, outputFilename);

  console.log(`[Download] Starting download: ${url.substring(0, 80)}...`);
  onProgress('Starting download...');

  try {
    const response = await axios({
      method: 'GET',
      url: url,
      responseType: 'stream',
      timeout: 120000, // 2 minute timeout
      headers: {
        'User-Agent': getRandomUserAgent(),
        'Accept': 'video/mp4,video/*;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
        'Referer': url.includes('tiktok') ? 'https://www.tiktok.com/' : 'https://www.instagram.com/'
      },
      maxRedirects: 5
    });

    // Get content length if available
    const totalLength = parseInt(response.headers['content-length']) || 0;
    let downloadedLength = 0;

    const writer = fs.createWriteStream(outputPath);

    response.data.on('data', (chunk) => {
      downloadedLength += chunk.length;
      if (totalLength > 0) {
        const progress = Math.round((downloadedLength / totalLength) * 100);
        process.stdout.write(`\r[Download] Progress: ${progress}% (${formatBytes(downloadedLength)}/${formatBytes(totalLength)})`);
        onProgress(`Downloading: ${progress}%`);
      } else {
        process.stdout.write(`\r[Download] Downloaded: ${formatBytes(downloadedLength)}`);
        onProgress(`Downloaded: ${formatBytes(downloadedLength)}`);
      }
    });

    // Pipe the response to file
    response.data.pipe(writer);

    // Wait for download to complete
    await new Promise((resolve, reject) => {
      writer.on('finish', resolve);
      writer.on('error', reject);
      response.data.on('error', reject);
    });

    console.log('\n[Download] Complete');

    // Verify file was created and has content
    const finalSize = await getFileSize(outputPath);
    if (finalSize === 0) {
      // Clean up empty file
      fs.unlinkSync(outputPath);
      throw new Error('Downloaded file is empty');
    }

    console.log(`[Download] Saved to: ${outputPath} (${formatBytes(finalSize)})`);

    return outputPath;

  } catch (error) {
    // Clean up partial file on error
    if (await fileExists(outputPath)) {
      fs.unlinkSync(outputPath);
    }

    if (error.response) {
      throw new Error(`Download failed: HTTP ${error.response.status} - ${error.response.statusText}`);
    } else if (error.code === 'ECONNABORTED') {
      throw new Error('Download timed out');
    } else {
      throw new Error(`Download failed: ${error.message}`);
    }
  }
}

/**
 * Download video with retry logic
 * @param {string} url - Video URL
 * @param {string} filename - Optional filename
 * @param {Function} onProgress - Progress callback
 * @returns {Promise<string>} Path to downloaded file
 */
async function downloadWithRetry(url, filename = null, onProgress = () => {}) {
  return retryWithBackoff(
    () => downloadVideo(url, filename, onProgress),
    3,
    2000
  );
}

/**
 * Download multiple videos in parallel with concurrency limit
 * @param {Array<Object>} videos - Array of video objects with url property
 * @param {number} concurrency - Max parallel downloads (default: 3)
 * @param {Function} onProgress - Progress callback
 * @returns {Promise<Array>} Array of download results
 */
async function downloadMultiple(videos, concurrency = 3, onProgress = () => {}) {
  if (!Array.isArray(videos) || videos.length === 0) {
    return [];
  }

  console.log(`[Download] Downloading ${videos.length} videos (concurrency: ${concurrency})`);

  const results = [];
  const queue = [...videos];
  let completed = 0;
  let activeDownloads = 0;

  // Process queue with concurrency limit
  const processQueue = async () => {
    while (queue.length > 0) {
      if (activeDownloads >= concurrency) {
        await sleep(100);
        continue;
      }

      const video = queue.shift();
      if (!video || !video.url) continue;

      activeDownloads++;

      downloadWithRetry(video.url, null, (msg) => {
        onProgress(`Video ${completed + 1}/${videos.length}: ${msg}`);
      })
        .then(filePath => {
          results.push({
            success: true,
            video,
            filePath
          });
          completed++;
          onProgress(`Downloaded ${completed}/${videos.length} videos`);
        })
        .catch(error => {
          results.push({
            success: false,
            video,
            error: error.message
          });
          completed++;
          console.error(`[Download] Failed: ${video.url} - ${error.message}`);
        })
        .finally(() => {
          activeDownloads--;
        });
    }

    // Wait for all active downloads to complete
    while (activeDownloads > 0) {
      await sleep(100);
    }
  };

  await processQueue();

  console.log(`[Download] Completed: ${results.filter(r => r.success).length}/${videos.length} successful`);

  return results;
}

/**
 * Clean up old temporary files
 * @returns {Promise<number>} Number of files deleted
 */
async function cleanupTempFiles() {
  console.log(`[Cleanup] Cleaning files older than ${CLEANUP_HOURS} hours`);
  return cleanupOldFiles(TEMP_DIR, CLEANUP_HOURS);
}

/**
 * Delete a specific file
 * @param {string} filePath - Path to file to delete
 * @returns {Promise<boolean>} Success status
 */
async function deleteFile(filePath) {
  try {
    if (await fileExists(filePath)) {
      fs.unlinkSync(filePath);
      console.log(`[Cleanup] Deleted: ${path.basename(filePath)}`);
      return true;
    }
    return false;
  } catch (error) {
    console.error(`[Cleanup] Error deleting ${filePath}:`, error.message);
    return false;
  }
}

/**
 * Delete multiple files
 * @param {Array<string>} filePaths - Array of file paths
 * @returns {Promise<number>} Number of files deleted
 */
async function deleteFiles(filePaths) {
  let deleted = 0;
  for (const filePath of filePaths) {
    if (await deleteFile(filePath)) {
      deleted++;
    }
  }
  return deleted;
}

/**
 * Get the temp directory path
 * @returns {string} Temp directory path
 */
function getTempDir() {
  return TEMP_DIR;
}

/**
 * List all files in temp directory
 * @returns {Promise<Array>} Array of file info objects
 */
async function listTempFiles() {
  try {
    const files = fs.readdirSync(TEMP_DIR);
    const fileInfos = [];

    for (const file of files) {
      if (file.startsWith('.')) continue;

      const filePath = path.join(TEMP_DIR, file);
      const stats = fs.statSync(filePath);

      fileInfos.push({
        name: file,
        path: filePath,
        size: stats.size,
        sizeFormatted: formatBytes(stats.size),
        created: stats.birthtime,
        modified: stats.mtime
      });
    }

    return fileInfos;
  } catch (error) {
    console.error('[Temp] Error listing files:', error.message);
    return [];
  }
}

module.exports = {
  downloadVideo,
  downloadWithRetry,
  downloadMultiple,
  cleanupTempFiles,
  deleteFile,
  deleteFiles,
  getTempDir,
  listTempFiles
};
