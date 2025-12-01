/**
 * Instagram Scraper Service using Apify API
 * Uses Apify's Instagram scraper to extract video content more reliably
 */

const { ApifyClient } = require('apify-client');
const { retryWithBackoff } = require('../utils/helpers');

// Initialize Apify client
const apifyClient = new ApifyClient({
  token: process.env.APIFY_API_TOKEN,
});

const MAX_VIDEOS = parseInt(process.env.MAX_VIDEOS) || 10;
const MAX_RETRIES = parseInt(process.env.MAX_RETRIES) || 3;
const ACTOR_ID = process.env.APIFY_INSTAGRAM_SCRAPER_ID || 'apify/instagram-scraper';

/**
 * Scrape Instagram profile using Apify API
 * @param {string} username - Instagram username (without @)
 * @param {Function} onProgress - Progress callback function
 * @returns {Promise<Object>} Profile data with videos
 */
async function scrapeInstagramWithApify(username, onProgress = () => {}) {
  try {
    console.log(`[Apify Instagram] Starting scrape for @${username}`);
    onProgress('Connecting to Apify API...');

    // Prepare input for Apify Instagram scraper
    const input = {
      directUrls: [`https://www.instagram.com/${username}/`],
      resultsLimit: MAX_VIDEOS * 2, // Get more to filter for videos
      addParentData: true,
      proxy: {
        useApifyProxy: true,
        apifyProxyGroups: ['RESIDENTIAL'],
      },
    };

    onProgress(`Fetching data for @${username}...`);

    // Run the Apify actor
    const run = await apifyClient.actor(ACTOR_ID).call(input);

    console.log(`[Apify Instagram] Actor run started: ${run.id}`);
    onProgress('Processing Instagram data...');

    // Wait for the run to finish
    let runInfo;
    let attempts = 0;
    const maxAttempts = 60; // Maximum wait time: 10 minutes

    while (attempts < maxAttempts) {
      runInfo = await apifyClient.run(run.id).get();

      if (runInfo.status === 'SUCCEEDED') {
        console.log(`[Apify Instagram] Run succeeded`);
        break;
      } else if (runInfo.status === 'FAILED' || runInfo.status === 'ABORTED') {
        throw new Error(`Apify run failed with status: ${runInfo.status}`);
      }

      // Wait 10 seconds before checking again
      await new Promise(resolve => setTimeout(resolve, 10000));
      attempts++;

      // Update progress every 30 seconds
      if (attempts % 3 === 0) {
        onProgress(`Processing Instagram data... (${Math.round(attempts * 10 / 60)}m)`);
      }
    }

    if (runInfo.status !== 'SUCCEEDED') {
      throw new Error(`Apify run timed out or failed with status: ${runInfo.status}`);
    }

    // Get the results
    const { items } = await apifyClient.run(run.id).dataset().listItems();
    console.log(`[Apify Instagram] Retrieved ${items.length} items`);

    onProgress('Processing profile information...');

    // Process and filter the results
    const processedData = await processApifyResults(items, username, onProgress);

    console.log(`[Apify Instagram] Found ${processedData.videos.length} videos`);

    return processedData;

  } catch (error) {
    console.error(`[Apify Instagram] Scrape error:`, error.message);
    throw error;
  }
}

/**
 * Process Apify results to match our expected format
 * @param {Array} items - Raw items from Apify
 * @param {string} username - Instagram username
 * @param {Function} onProgress - Progress callback
 * @returns {Promise<Object>} Processed profile data
 */
async function processApifyResults(items, username, onProgress) {
  const videos = [];
  let profileInfo = null;

  onProgress('Processing posts and videos...');

  // Process each item
  for (const item of items) {
    // Extract profile info from the first item
    if (!profileInfo && item.owner) {
      profileInfo = {
        followers: item.owner.followersCount || 0,
        posts: item.owner.postsCount || 0,
        bio: item.owner.biography || '',
        fullName: item.owner.fullName || item.owner.username || username,
        profilePic: item.owner.profilePicUrl || '',
      };
    }

    // Only process video posts
    if (item.type === 'video' && item.videoUrl) {
      const video = {
        id: item.id || item.shortcode,
        url: item.url || `https://www.instagram.com/p/${item.shortcode}/`,
        videoSrc: item.videoUrl,
        thumbnail: item.displayUrl || '',
        caption: item.caption || '',
        likes: item.likesCount || 0,
        comments: item.commentsCount || 0,
        views: item.videoViewCount || 0,
        timestamp: item.timestamp || item.takenAt || new Date().toISOString(),
        hashtags: item.hashtags || [],
        mentions: item.mentions || [],
        duration: item.videoDuration || 0,
        type: 'video',
      };

      videos.push(video);
    }
  }

  onProgress('Sorting videos by engagement...');

  // Sort videos by engagement (combination of likes, comments, and views)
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
    profileUrl: `https://www.instagram.com/${username}/`,
    followers: parseFormattedNumber(profileInfo?.followers || 0),
    postsCount: parseFormattedNumber(profileInfo?.posts || 0),
    bio: profileInfo?.bio || '',
    fullName: profileInfo?.fullName || username,
    profilePic: profileInfo?.profilePic || '',
    videosFound: sortedVideos.length,
    videos: sortedVideos,
    scrapedAt: new Date().toISOString(),
  };
}

/**
 * Calculate engagement score
 * @param {number} likes - Number of likes
 * @param {number} comments - Number of comments
 * @param {number} views - Number of views
 * @returns {number} Engagement score
 */
function calculateEngagement(likes, comments, views) {
  // Weight the different metrics
  // Views count for 50%, likes for 35%, comments for 15%
  const viewsWeight = 0.5;
  const likesWeight = 0.35;
  const commentsWeight = 0.15;

  // Normalize views (assuming most videos have more views than likes)
  const normalizedViews = views / 100; // Divide by 100 to bring it closer to like/comment range

  return (normalizedViews * viewsWeight) + (likes * likesWeight) + (comments * commentsWeight);
}

/**
 * Parse formatted numbers (1K, 2.5M, etc.)
 * @param {string|number} num - Number to parse
 * @returns {number} Parsed number
 */
function parseFormattedNumber(num) {
  if (typeof num === 'number') return num;
  if (!num) return 0;

  const str = num.toString().toUpperCase();
  const match = str.match(/^([\d,.]+)([KM]?)/);

  if (!match) return 0;

  const [, numberPart, suffix] = match;
  const number = parseFloat(numberPart.replace(/,/g, ''));

  switch (suffix) {
    case 'K': return Math.round(number * 1000);
    case 'M': return Math.round(number * 1000000);
    default: return Math.round(number);
  }
}

/**
 * Get detailed video information (placeholder for potential future use)
 * @param {string} videoUrl - URL of the video
 * @returns {Promise<Object>} Detailed video info
 */
async function getVideoDetails(videoUrl) {
  // For now, we can extract most info from the main scrape
  // This could be enhanced later if needed
  return {
    videoSrc: videoUrl,
    caption: '',
    likes: 0,
    comments: 0,
    views: 0,
  };
}

/**
 * Main export function with retry logic
 */
async function scrapeProfile(username, onProgress = () => {}) {
  return retryWithBackoff(
    () => scrapeInstagramWithApify(username, onProgress),
    MAX_RETRIES,
    2000
  );
}

module.exports = {
  scrapeProfile,
  scrapeInstagramWithApify,
  getVideoDetails,
  calculateEngagement,
  parseFormattedNumber,
};