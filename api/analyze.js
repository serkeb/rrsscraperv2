// Vercel Serverless Function - Analyze Profile
// NOTA: Puppeteer no funciona en Vercel, este endpoint usa datos de demo

const OpenAI = require('openai');

// In-memory job storage (solo para demo, se pierde entre invocaciones)
const jobs = new Map();

module.exports = async (req, res) => {
  // Enable CORS
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  try {
    const { username, platform } = req.body;

    if (!username || !platform) {
      return res.status(400).json({
        success: false,
        error: 'Username and platform are required'
      });
    }

    // Clean username
    const cleanUsername = username.replace(/^@/, '').trim();

    // Generate job ID
    const jobId = `job_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    // En Vercel, no podemos hacer scraping real con Puppeteer
    // Retornamos un mensaje explicativo y datos de demo

    // Check if OpenAI key is configured
    if (!process.env.OPENAI_API_KEY) {
      return res.status(200).json({
        success: true,
        jobId,
        message: `Demo mode: Analysis started for @${cleanUsername} on ${platform}`,
        note: 'Vercel deployment - Using demo data. For full functionality with real scraping, deploy to Railway, Render, or a VPS.',
        statusUrl: `/api/status?jobId=${jobId}`,
        resultsUrl: `/api/results?jobId=${jobId}&username=${cleanUsername}&platform=${platform}`
      });
    }

    res.json({
      success: true,
      jobId,
      message: `Analysis started for @${cleanUsername} on ${platform}`,
      note: 'Vercel has limitations for Puppeteer scraping. Results will use AI-generated demo data.',
      statusUrl: `/api/status?jobId=${jobId}`,
      resultsUrl: `/api/results?jobId=${jobId}&username=${cleanUsername}&platform=${platform}`
    });

  } catch (error) {
    console.error('Analyze error:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Internal server error'
    });
  }
};
