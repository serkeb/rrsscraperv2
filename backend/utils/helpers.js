/**
 * Utility Helper Functions
 * Common utilities used across the application
 */

const crypto = require('crypto');
const path = require('path');
const fs = require('fs').promises;
const fsSync = require('fs');

/**
 * Generate a unique filename with timestamp and hash
 * @param {string} prefix - Prefix for the filename
 * @param {string} extension - File extension (without dot)
 * @returns {string} Unique filename
 */
function generateUniqueFilename(prefix = 'file', extension = 'mp4') {
  const timestamp = Date.now();
  const hash = crypto.randomBytes(8).toString('hex');
  return `${prefix}_${timestamp}_${hash}.${extension}`;
}

/**
 * Generate a unique job ID
 * @returns {string} UUID-like job ID
 */
function generateJobId() {
  return `job_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
}

/**
 * Clean username from various formats
 * @param {string} username - Raw username input
 * @returns {string} Cleaned username
 */
function cleanUsername(username) {
  if (!username) return '';

  // Remove @ symbol if present
  let clean = username.replace(/^@/, '');

  // Remove URL parts if full URL was provided
  clean = clean.replace(/^(https?:\/\/)?(www\.)?(instagram\.com|tiktok\.com)\//i, '');

  // Remove trailing slashes and query params
  clean = clean.split('/')[0].split('?')[0];

  return clean.trim().toLowerCase();
}

/**
 * Format number with K/M suffix
 * @param {number} num - Number to format
 * @returns {string} Formatted number
 */
function formatNumber(num) {
  if (num === null || num === undefined) return '0';

  const n = parseInt(num);
  if (isNaN(n)) return '0';

  if (n >= 1000000) {
    return (n / 1000000).toFixed(1) + 'M';
  }
  if (n >= 1000) {
    return (n / 1000).toFixed(1) + 'K';
  }
  return n.toString();
}

/**
 * Parse formatted numbers (K/M) back to integers
 * @param {string} str - Formatted number string
 * @returns {number} Parsed number
 */
function parseFormattedNumber(str) {
  if (!str) return 0;

  const clean = str.toString().replace(/,/g, '').trim();

  if (clean.toLowerCase().endsWith('m')) {
    return parseFloat(clean) * 1000000;
  }
  if (clean.toLowerCase().endsWith('k')) {
    return parseFloat(clean) * 1000;
  }

  return parseInt(clean) || 0;
}

/**
 * Sleep for specified milliseconds
 * @param {number} ms - Milliseconds to sleep
 * @returns {Promise<void>}
 */
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Retry a function with exponential backoff
 * @param {Function} fn - Async function to retry
 * @param {number} maxRetries - Maximum number of retries
 * @param {number} baseDelay - Base delay in ms (doubles each retry)
 * @returns {Promise<any>} Result of the function
 */
async function retryWithBackoff(fn, maxRetries = 3, baseDelay = 1000) {
  let lastError;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      console.log(`[RETRY] Attempt ${attempt}/${maxRetries} failed: ${error.message}`);

      if (attempt < maxRetries) {
        const delay = baseDelay * Math.pow(2, attempt - 1);
        console.log(`[RETRY] Waiting ${delay}ms before next attempt...`);
        await sleep(delay);
      }
    }
  }

  throw lastError;
}

/**
 * Clean up old files in a directory
 * @param {string} directory - Directory path
 * @param {number} maxAgeHours - Max age in hours before deletion
 */
async function cleanupOldFiles(directory, maxAgeHours = 24) {
  try {
    const files = await fs.readdir(directory);
    const now = Date.now();
    const maxAge = maxAgeHours * 60 * 60 * 1000;

    let deletedCount = 0;

    for (const file of files) {
      if (file.startsWith('.')) continue; // Skip hidden files

      const filePath = path.join(directory, file);

      try {
        const stat = await fs.stat(filePath);

        if (now - stat.mtimeMs > maxAge) {
          await fs.unlink(filePath);
          deletedCount++;
          console.log(`[CLEANUP] Deleted old file: ${file}`);
        }
      } catch (err) {
        console.error(`[CLEANUP] Error processing ${file}:`, err.message);
      }
    }

    if (deletedCount > 0) {
      console.log(`[CLEANUP] Removed ${deletedCount} old files from ${directory}`);
    }

    return deletedCount;
  } catch (error) {
    console.error('[CLEANUP] Error cleaning directory:', error.message);
    return 0;
  }
}

/**
 * Ensure a directory exists, create if it doesn't
 * @param {string} dirPath - Directory path
 */
async function ensureDirectory(dirPath) {
  try {
    await fs.access(dirPath);
  } catch {
    await fs.mkdir(dirPath, { recursive: true });
    console.log(`[DIR] Created directory: ${dirPath}`);
  }
}

/**
 * Check if a file exists
 * @param {string} filePath - File path to check
 * @returns {Promise<boolean>}
 */
async function fileExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

/**
 * Get file size in bytes
 * @param {string} filePath - File path
 * @returns {Promise<number>} File size in bytes
 */
async function getFileSize(filePath) {
  try {
    const stat = await fs.stat(filePath);
    return stat.size;
  } catch {
    return 0;
  }
}

/**
 * Format bytes to human readable size
 * @param {number} bytes - Bytes to format
 * @returns {string} Formatted size
 */
function formatBytes(bytes) {
  if (bytes === 0) return '0 Bytes';

  const k = 1024;
  const sizes = ['Bytes', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));

  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

/**
 * Sanitize string for safe file naming
 * @param {string} str - String to sanitize
 * @returns {string} Sanitized string
 */
function sanitizeFilename(str) {
  return str
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .substring(0, 100);
}

/**
 * Extract text snippets around keywords
 * @param {string} text - Full text
 * @param {string} keyword - Keyword to find
 * @param {number} contextChars - Characters around keyword
 * @returns {string[]} Array of snippets
 */
function extractSnippets(text, keyword, contextChars = 50) {
  const snippets = [];
  const regex = new RegExp(keyword, 'gi');
  let match;

  while ((match = regex.exec(text)) !== null) {
    const start = Math.max(0, match.index - contextChars);
    const end = Math.min(text.length, match.index + keyword.length + contextChars);
    snippets.push('...' + text.slice(start, end) + '...');
  }

  return snippets;
}

/**
 * Calculate engagement rate
 * @param {number} likes - Number of likes
 * @param {number} comments - Number of comments
 * @param {number} views - Number of views (optional)
 * @param {number} shares - Number of shares (optional)
 * @returns {number} Engagement score
 */
function calculateEngagement(likes = 0, comments = 0, views = 0, shares = 0) {
  // Weight: likes=1, comments=3 (more valuable), shares=2
  const weightedEngagement = likes + (comments * 3) + (shares * 2);

  // If we have views, calculate rate
  if (views > 0) {
    return (weightedEngagement / views) * 100;
  }

  // Otherwise just return raw weighted engagement
  return weightedEngagement;
}

/**
 * Truncate text to max length with ellipsis
 * @param {string} text - Text to truncate
 * @param {number} maxLength - Max length
 * @returns {string} Truncated text
 */
function truncate(text, maxLength = 100) {
  if (!text || text.length <= maxLength) return text;
  return text.substring(0, maxLength - 3) + '...';
}

/**
 * Get random user agent string
 * @returns {string} User agent string
 */
function getRandomUserAgent() {
  const userAgents = [
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Safari/605.1.15',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:121.0) Gecko/20100101 Firefox/121.0'
  ];

  return userAgents[Math.floor(Math.random() * userAgents.length)];
}

/**
 * Parse duration string to seconds
 * @param {string} duration - Duration string (e.g., "1:30", "2:15:30")
 * @returns {number} Duration in seconds
 */
function parseDuration(duration) {
  if (!duration) return 0;

  const parts = duration.toString().split(':').map(Number);

  if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  }

  return parseInt(duration) || 0;
}

/**
 * Format seconds to duration string
 * @param {number} seconds - Duration in seconds
 * @returns {string} Formatted duration
 */
function formatDuration(seconds) {
  if (!seconds || seconds < 0) return '0:00';

  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);

  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

/**
 * Batch array into chunks
 * @param {Array} array - Array to batch
 * @param {number} size - Chunk size
 * @returns {Array[]} Array of chunks
 */
function batchArray(array, size) {
  const batches = [];
  for (let i = 0; i < array.length; i += size) {
    batches.push(array.slice(i, i + size));
  }
  return batches;
}

module.exports = {
  generateUniqueFilename,
  generateJobId,
  cleanUsername,
  formatNumber,
  parseFormattedNumber,
  sleep,
  retryWithBackoff,
  cleanupOldFiles,
  ensureDirectory,
  fileExists,
  getFileSize,
  formatBytes,
  sanitizeFilename,
  extractSnippets,
  calculateEngagement,
  truncate,
  getRandomUserAgent,
  parseDuration,
  formatDuration,
  batchArray
};
