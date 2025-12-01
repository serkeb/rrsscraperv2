/**
 * TikTok Scraper Service
 * Uses Puppeteer to scrape public TikTok profiles for video content
 */

const puppeteer = require('puppeteer');
const {
  getRandomUserAgent,
  sleep,
  retryWithBackoff,
  parseFormattedNumber,
  calculateEngagement
} = require('../utils/helpers');

const MAX_VIDEOS = parseInt(process.env.MAX_VIDEOS) || 10;
const SCROLL_TIMEOUT = parseInt(process.env.SCROLL_TIMEOUT) || 30000;
const MAX_RETRIES = parseInt(process.env.MAX_RETRIES) || 3;

/**
 * Scrape TikTok profile for videos
 * @param {string} username - TikTok username (without @)
 * @param {Function} onProgress - Progress callback function
 * @returns {Promise<Object>} Profile data with videos
 */
async function scrapeTikTokProfile(username, onProgress = () => {}) {
  let browser = null;

  try {
    console.log(`[TikTok] Starting scrape for @${username}`);
    onProgress('Launching browser...');

    // Launch browser with settings optimized for TikTok
    browser = await puppeteer.launch({
      headless: 'new',
      executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || undefined,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-accelerated-2d-canvas',
        '--disable-gpu',
        '--window-size=1920,1080',
        '--disable-web-security',
        '--disable-features=IsolateOrigins,site-per-process',
        '--disable-blink-features=AutomationControlled'
      ]
    });

    const page = await browser.newPage();

    // Evade bot detection
    await page.evaluateOnNewDocument(() => {
      Object.defineProperty(navigator, 'webdriver', {
        get: () => undefined
      });
    });

    // Set realistic viewport and user agent
    await page.setViewport({ width: 1920, height: 1080 });
    await page.setUserAgent(getRandomUserAgent());

    // Set headers
    await page.setExtraHTTPHeaders({
      'Accept-Language': 'en-US,en;q=0.9',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8'
    });

    // Navigate to profile
    const profileUrl = `https://www.tiktok.com/@${username}`;
    console.log(`[TikTok] Navigating to: ${profileUrl}`);
    onProgress(`Loading profile @${username}...`);

    await page.goto(profileUrl, {
      waitUntil: 'networkidle2',
      timeout: SCROLL_TIMEOUT
    });

    // Handle potential TikTok challenges/captchas
    await sleep(3000);

    // Check if profile exists
    const pageContent = await page.content();

    if (pageContent.includes("Couldn't find this account") ||
        pageContent.includes('User not found') ||
        pageContent.includes('Page not available')) {
      throw new Error(`Profile @${username} not found on TikTok`);
    }

    // Check for private account
    if (pageContent.includes('This account is private') ||
        pageContent.includes('private account')) {
      throw new Error(`Profile @${username} is private. Only public profiles can be analyzed.`);
    }

    onProgress('Extracting profile information...');

    // Extract profile info
    const profileInfo = await page.evaluate(() => {
      const getTextContent = (selectors) => {
        for (const selector of selectors) {
          const el = document.querySelector(selector);
          if (el) return el.textContent.trim();
        }
        return '';
      };

      // Multiple possible selectors for TikTok's varying layouts
      const followers = getTextContent([
        '[data-e2e="followers-count"]',
        '[title*="Followers"] strong',
        '.follower-count'
      ]);

      const following = getTextContent([
        '[data-e2e="following-count"]',
        '[title*="Following"] strong'
      ]);

      const likes = getTextContent([
        '[data-e2e="likes-count"]',
        '[title*="Likes"] strong',
        '.like-count'
      ]);

      const bio = getTextContent([
        '[data-e2e="user-bio"]',
        '.user-bio',
        'h2[data-e2e="user-subtitle"]'
      ]);

      const fullName = getTextContent([
        '[data-e2e="user-title"]',
        'h1[data-e2e="user-title"]',
        '.user-title'
      ]);

      // Profile picture
      let profilePic = '';
      const avatarEl = document.querySelector('[data-e2e="user-avatar"] img, .avatar img');
      if (avatarEl) profilePic = avatarEl.src;

      return {
        followers,
        following,
        likes,
        bio,
        fullName,
        profilePic
      };
    });

    console.log(`[TikTok] Profile info:`, profileInfo);

    // Scroll and extract videos
    onProgress('Loading videos...');

    const videos = await scrollAndExtractVideos(page, MAX_VIDEOS, onProgress);

    console.log(`[TikTok] Found ${videos.length} videos`);

    // Sort by views and get top videos
    const sortedVideos = videos
      .map(v => ({
        ...v,
        engagement: calculateEngagement(v.likes, v.comments, v.views, v.shares)
      }))
      .sort((a, b) => b.views - a.views)
      .slice(0, MAX_VIDEOS);

    return {
      username,
      platform: 'tiktok',
      profileUrl,
      ...profileInfo,
      followers: parseFormattedNumber(profileInfo.followers),
      following: parseFormattedNumber(profileInfo.following),
      totalLikes: parseFormattedNumber(profileInfo.likes),
      videosFound: sortedVideos.length,
      videos: sortedVideos,
      scrapedAt: new Date().toISOString()
    };

  } catch (error) {
    console.error(`[TikTok] Scrape error:`, error.message);
    throw error;
  } finally {
    if (browser) {
      await browser.close();
      console.log('[TikTok] Browser closed');
    }
  }
}

/**
 * Scroll page and extract video data
 * @param {Page} page - Puppeteer page instance
 * @param {number} targetCount - Number of videos to find
 * @param {Function} onProgress - Progress callback
 * @returns {Promise<Array>} Array of video data
 */
async function scrollAndExtractVideos(page, targetCount, onProgress) {
  const videos = new Map(); // Use Map to avoid duplicates
  let scrollAttempts = 0;
  const maxScrollAttempts = 20;
  let lastCount = 0;
  let staleCount = 0;

  while (videos.size < targetCount && scrollAttempts < maxScrollAttempts) {
    // Extract videos from current view
    const newVideos = await page.evaluate(() => {
      const videoData = [];

      // TikTok video items
      const videoItems = document.querySelectorAll('[data-e2e="user-post-item"], [class*="DivItemContainer"], a[href*="/video/"]');

      videoItems.forEach(item => {
        // Get video link
        let link = item;
        if (!item.href) {
          link = item.querySelector('a[href*="/video/"]');
        }
        if (!link || !link.href) return;

        const href = link.href;

        // Extract video ID
        const idMatch = href.match(/\/video\/(\d+)/);
        const videoId = idMatch ? idMatch[1] : null;
        if (!videoId) return;

        // Get thumbnail
        const img = item.querySelector('img');
        const thumbnail = img ? img.src : null;

        // Get stats - TikTok shows views on thumbnails
        let views = 0;
        let likes = 0;
        let comments = 0;
        let shares = 0;

        // Views often shown as overlay
        const statsEl = item.querySelector('[data-e2e="video-views"], strong, [class*="VideoCount"]');
        if (statsEl) {
          const text = statsEl.textContent;
          const match = text.match(/[\d,.KMBkmb]+/);
          if (match) views = match[0];
        }

        // Caption/description
        let caption = '';
        const descEl = item.querySelector('[data-e2e="video-desc"], [class*="Description"]');
        if (descEl) caption = descEl.textContent.trim();

        videoData.push({
          id: videoId,
          url: href,
          thumbnail,
          views,
          likes,
          comments,
          shares,
          caption
        });
      });

      return videoData;
    });

    // Add new videos to collection
    newVideos.forEach(video => {
      if (!videos.has(video.id)) {
        videos.set(video.id, video);
      }
    });

    onProgress(`Found ${videos.size}/${targetCount} videos...`);

    // Check progress
    if (videos.size === lastCount) {
      staleCount++;
      if (staleCount >= 3) {
        console.log('[TikTok] No new videos found after 3 scrolls, stopping');
        break;
      }
    } else {
      staleCount = 0;
      lastCount = videos.size;
    }

    // Scroll down
    await page.evaluate(() => {
      window.scrollBy(0, window.innerHeight * 2);
    });

    await sleep(1500 + Math.random() * 1000);
    scrollAttempts++;
  }

  // Convert and process
  const videoArray = Array.from(videos.values()).map(video => ({
    ...video,
    views: parseFormattedNumber(video.views),
    likes: parseFormattedNumber(video.likes),
    comments: parseFormattedNumber(video.comments),
    shares: parseFormattedNumber(video.shares)
  }));

  return videoArray;
}

/**
 * Get detailed video info by visiting the video page
 * @param {string} videoUrl - URL of the video
 * @returns {Promise<Object>} Detailed video info with download URL
 */
async function getVideoDetails(videoUrl) {
  let browser = null;

  try {
    browser = await puppeteer.launch({
      headless: 'new',
      args: ['--no-sandbox', '--disable-setuid-sandbox']
    });

    const page = await browser.newPage();

    await page.evaluateOnNewDocument(() => {
      Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
    });

    await page.setUserAgent(getRandomUserAgent());

    await page.goto(videoUrl, {
      waitUntil: 'networkidle2',
      timeout: SCROLL_TIMEOUT
    });

    await sleep(3000);

    // Extract video source and details
    const details = await page.evaluate(() => {
      // Try to find video source
      let videoSrc = '';
      const videoEl = document.querySelector('video');
      if (videoEl) {
        videoSrc = videoEl.src || '';
        const sourceEl = videoEl.querySelector('source');
        if (sourceEl) videoSrc = sourceEl.src;
      }

      // Get stats
      let views = 0;
      let likes = 0;
      let comments = 0;
      let shares = 0;
      let caption = '';

      // Views
      const viewsEl = document.querySelector('[data-e2e="video-views"], [class*="PlayCount"]');
      if (viewsEl) {
        const match = viewsEl.textContent.match(/[\d,.KMBkmb]+/);
        if (match) views = match[0];
      }

      // Likes
      const likesEl = document.querySelector('[data-e2e="like-count"], [data-e2e="browse-like-count"]');
      if (likesEl) {
        const match = likesEl.textContent.match(/[\d,.KMBkmb]+/);
        if (match) likes = match[0];
      }

      // Comments
      const commentsEl = document.querySelector('[data-e2e="comment-count"], [data-e2e="browse-comment-count"]');
      if (commentsEl) {
        const match = commentsEl.textContent.match(/[\d,.KMBkmb]+/);
        if (match) comments = match[0];
      }

      // Shares
      const sharesEl = document.querySelector('[data-e2e="share-count"]');
      if (sharesEl) {
        const match = sharesEl.textContent.match(/[\d,.KMBkmb]+/);
        if (match) shares = match[0];
      }

      // Caption
      const captionEl = document.querySelector('[data-e2e="browse-video-desc"], [class*="VideoInfoContainer"] span');
      if (captionEl) caption = captionEl.textContent.trim();

      // Music
      let music = '';
      const musicEl = document.querySelector('[data-e2e="browse-music"], [class*="MusicName"]');
      if (musicEl) music = musicEl.textContent.trim();

      return {
        videoSrc,
        views,
        likes,
        comments,
        shares,
        caption,
        music
      };
    });

    return {
      ...details,
      views: parseFormattedNumber(details.views),
      likes: parseFormattedNumber(details.likes),
      comments: parseFormattedNumber(details.comments),
      shares: parseFormattedNumber(details.shares)
    };

  } finally {
    if (browser) {
      await browser.close();
    }
  }
}

/**
 * Main export function with retry logic
 */
async function scrapeProfile(username, onProgress = () => {}) {
  return retryWithBackoff(
    () => scrapeTikTokProfile(username, onProgress),
    MAX_RETRIES,
    2000
  );
}

module.exports = {
  scrapeProfile,
  scrapeTikTokProfile,
  getVideoDetails
};
