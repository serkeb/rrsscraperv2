/**
 * Instagram Scraper Service
 * Uses Puppeteer to scrape public Instagram profiles for video content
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
 * Scrape Instagram profile for videos/reels
 * @param {string} username - Instagram username (without @)
 * @param {Function} onProgress - Progress callback function
 * @returns {Promise<Object>} Profile data with videos
 */
async function scrapeInstagramProfile(username, onProgress = () => {}) {
  let browser = null;

  try {
    console.log(`[Instagram] Starting scrape for @${username}`);
    onProgress('Launching browser...');

    // Launch browser with stealth settings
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
        '--disable-features=IsolateOrigins,site-per-process'
      ]
    });

    const page = await browser.newPage();

    // Set realistic viewport and user agent
    await page.setViewport({ width: 1920, height: 1080 });
    await page.setUserAgent(getRandomUserAgent());

    // Set extra headers to appear more human
    await page.setExtraHTTPHeaders({
      'Accept-Language': 'en-US,en;q=0.9',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8'
    });

    // Navigate to profile
    const profileUrl = `https://www.instagram.com/${username}/`;
    console.log(`[Instagram] Navigating to: ${profileUrl}`);
    onProgress(`Loading profile @${username}...`);

    await page.goto(profileUrl, {
      waitUntil: 'networkidle2',
      timeout: SCROLL_TIMEOUT
    });

    // Check if profile exists and is public
    const pageContent = await page.content();

    if (pageContent.includes("Sorry, this page isn't available") ||
        pageContent.includes('Page Not Found')) {
      throw new Error(`Profile @${username} not found`);
    }

    if (pageContent.includes('This Account is Private') ||
        pageContent.includes('is private')) {
      throw new Error(`Profile @${username} is private. Only public profiles can be analyzed.`);
    }

    // Wait for content to load
    await sleep(2000);

    onProgress('Extracting profile information...');

    // Extract profile info
    const profileInfo = await page.evaluate(() => {
      const getTextContent = (selector) => {
        const el = document.querySelector(selector);
        return el ? el.textContent.trim() : '';
      };

      // Try multiple selectors for different Instagram layouts
      let followers = '';
      let posts = '';
      let bio = '';
      let fullName = '';
      let profilePic = '';

      // Profile stats - Instagram changes these frequently
      const statsElements = document.querySelectorAll('ul li span, header section ul li');
      statsElements.forEach(el => {
        const text = el.textContent.toLowerCase();
        if (text.includes('followers') || text.includes('seguidores')) {
          const match = el.textContent.match(/[\d,.KMkm]+/);
          if (match) followers = match[0];
        }
        if (text.includes('posts') || text.includes('publicaciones')) {
          const match = el.textContent.match(/[\d,.]+/);
          if (match) posts = match[0];
        }
      });

      // Bio
      const bioEl = document.querySelector('header section > div > span, .-vDIg span');
      if (bioEl) bio = bioEl.textContent.trim();

      // Full name
      const nameEl = document.querySelector('header section h1, header section h2');
      if (nameEl) fullName = nameEl.textContent.trim();

      // Profile picture
      const profilePicEl = document.querySelector('header img[alt*="profile"], header img');
      if (profilePicEl) profilePic = profilePicEl.src;

      return {
        followers,
        posts,
        bio,
        fullName,
        profilePic
      };
    });

    console.log(`[Instagram] Profile info:`, profileInfo);

    // Navigate to Reels tab
    onProgress('Loading reels/videos...');

    const reelsUrl = `https://www.instagram.com/${username}/reels/`;
    await page.goto(reelsUrl, {
      waitUntil: 'networkidle2',
      timeout: SCROLL_TIMEOUT
    });

    await sleep(2000);

    // Scroll to load more content
    onProgress('Scrolling to load more videos...');

    const videos = await scrollAndExtractVideos(page, MAX_VIDEOS, onProgress);

    console.log(`[Instagram] Found ${videos.length} videos`);

    // Sort by engagement and get top videos
    const sortedVideos = videos
      .map(v => ({
        ...v,
        engagement: calculateEngagement(v.likes, v.comments, v.views)
      }))
      .sort((a, b) => b.engagement - a.engagement)
      .slice(0, MAX_VIDEOS);

    return {
      username,
      platform: 'instagram',
      profileUrl,
      ...profileInfo,
      followers: parseFormattedNumber(profileInfo.followers),
      postsCount: parseFormattedNumber(profileInfo.posts),
      videosFound: sortedVideos.length,
      videos: sortedVideos,
      scrapedAt: new Date().toISOString()
    };

  } catch (error) {
    console.error(`[Instagram] Scrape error:`, error.message);
    throw error;
  } finally {
    if (browser) {
      await browser.close();
      console.log('[Instagram] Browser closed');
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

      // Instagram Reels grid items
      const reelLinks = document.querySelectorAll('a[href*="/reel/"], a[href*="/p/"]');

      reelLinks.forEach(link => {
        const href = link.href;

        // Find video/image container
        const container = link.closest('div');
        const img = link.querySelector('img');

        // Try to find view count
        let views = 0;
        let likes = 0;

        // Look for stats overlay
        const statsOverlay = link.querySelector('[aria-label*="views"], [aria-label*="plays"]');
        if (statsOverlay) {
          const viewMatch = statsOverlay.getAttribute('aria-label').match(/[\d,.KMkm]+/);
          if (viewMatch) views = viewMatch[0];
        }

        // Some layouts show likes
        const likeEl = link.querySelector('[aria-label*="likes"]');
        if (likeEl) {
          const likeMatch = likeEl.getAttribute('aria-label').match(/[\d,.KMkm]+/);
          if (likeMatch) likes = likeMatch[0];
        }

        // Extract video ID from URL
        const idMatch = href.match(/\/(reel|p)\/([A-Za-z0-9_-]+)/);
        const videoId = idMatch ? idMatch[2] : null;

        if (videoId) {
          videoData.push({
            id: videoId,
            url: href,
            thumbnail: img ? img.src : null,
            views: views,
            likes: likes,
            comments: 0,
            caption: img ? img.alt : ''
          });
        }
      });

      return videoData;
    });

    // Add new videos to our collection
    newVideos.forEach(video => {
      if (!videos.has(video.id)) {
        videos.set(video.id, video);
      }
    });

    onProgress(`Found ${videos.size}/${targetCount} videos...`);

    // Check if we're making progress
    if (videos.size === lastCount) {
      staleCount++;
      if (staleCount >= 3) {
        console.log('[Instagram] No new videos found after 3 scrolls, stopping');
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

    await sleep(1500 + Math.random() * 1000); // Random delay to appear human
    scrollAttempts++;
  }

  // Convert Map to array and process
  const videoArray = Array.from(videos.values()).map(video => ({
    ...video,
    views: parseFormattedNumber(video.views),
    likes: parseFormattedNumber(video.likes),
    comments: parseFormattedNumber(video.comments)
  }));

  return videoArray;
}

/**
 * Get detailed video info by visiting the video page
 * @param {string} videoUrl - URL of the video
 * @returns {Promise<Object>} Detailed video info
 */
async function getVideoDetails(videoUrl) {
  let browser = null;

  try {
    browser = await puppeteer.launch({
      headless: 'new',
      args: ['--no-sandbox', '--disable-setuid-sandbox']
    });

    const page = await browser.newPage();
    await page.setUserAgent(getRandomUserAgent());

    await page.goto(videoUrl, {
      waitUntil: 'networkidle2',
      timeout: SCROLL_TIMEOUT
    });

    await sleep(2000);

    const details = await page.evaluate(() => {
      // Get video URL from video element or meta tags
      let videoSrc = '';
      const videoEl = document.querySelector('video');
      if (videoEl) {
        videoSrc = videoEl.src || '';
        // Also check for source elements
        const sourceEl = videoEl.querySelector('source');
        if (sourceEl) videoSrc = sourceEl.src;
      }

      // Try meta tag
      if (!videoSrc) {
        const metaVideo = document.querySelector('meta[property="og:video"]');
        if (metaVideo) videoSrc = metaVideo.content;
      }

      // Get caption
      let caption = '';
      const captionEl = document.querySelector('[class*="Caption"] span, article span[dir="auto"]');
      if (captionEl) caption = captionEl.textContent;

      // Get likes
      let likes = 0;
      const likesEl = document.querySelector('[aria-label*="likes"], button[aria-label*="like"] span');
      if (likesEl) {
        const match = likesEl.textContent.match(/[\d,.KMkm]+/);
        if (match) likes = match[0];
      }

      // Get comments count
      let comments = 0;
      const commentsEl = document.querySelector('[aria-label*="comments"]');
      if (commentsEl) {
        const match = commentsEl.getAttribute('aria-label').match(/[\d,.KMkm]+/);
        if (match) comments = match[0];
      }

      // Get views
      let views = 0;
      const viewsEl = document.querySelector('[class*="views"], span[class*="Plays"]');
      if (viewsEl) {
        const match = viewsEl.textContent.match(/[\d,.KMkm]+/);
        if (match) views = match[0];
      }

      return {
        videoSrc,
        caption,
        likes,
        comments,
        views
      };
    });

    return {
      ...details,
      likes: parseFormattedNumber(details.likes),
      comments: parseFormattedNumber(details.comments),
      views: parseFormattedNumber(details.views)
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
    () => scrapeInstagramProfile(username, onProgress),
    MAX_RETRIES,
    2000
  );
}

module.exports = {
  scrapeProfile,
  scrapeInstagramProfile,
  getVideoDetails
};
