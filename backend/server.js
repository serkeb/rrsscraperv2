/**
 * Viral Content Analyzer - Main Server
 * Express server with endpoints for analyzing Instagram/TikTok profiles
 */

// Load .env file only if it exists (not required in Docker/Easypanel)
const path = require('path');
const fs = require('fs');
const envPath = path.join(__dirname, '../.env');
if (fs.existsSync(envPath)) {
  require('dotenv').config({ path: envPath });
} else {
  console.log('[ENV] No .env file found, using environment variables from system');
}

const express = require('express');
const cors = require('cors');
const compression = require('compression');
const rateLimit = require('express-rate-limit');

const scraperController = require('./controllers/scraperController');
const analysisController = require('./controllers/analysisController');

const app = express();
const PORT = process.env.PORT || 3000;

// =============================================================================
// MIDDLEWARE CONFIGURATION
// =============================================================================

// Enable CORS for all origins (adjust in production)
app.use(cors({
  origin: '*',
  methods: ['GET', 'POST'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));

// Compress responses
app.use(compression());

// Parse JSON bodies
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Serve static frontend files
app.use(express.static(path.join(__dirname, '../frontend')));

// Rate limiting - ONLY for /api/analyze endpoint
const analyzeLimiter = rateLimit({
  windowMs: 60000, // 1 minute window
  max: 5, // 5 analysis requests per minute
  message: {
    success: false,
    error: 'Too many analysis requests. Please wait 1 minute.',
    retryAfter: 60
  },
  standardHeaders: true,
  legacyHeaders: false
});

// Apply rate limiting ONLY to analyze endpoint (not status/results)
app.use('/api/analyze', analyzeLimiter);

// Request logging middleware
app.use((req, res, next) => {
  const timestamp = new Date().toISOString();
  console.log(`[${timestamp}] ${req.method} ${req.path}`);
  next();
});

// =============================================================================
// API ROUTES
// =============================================================================

/**
 * POST /api/analyze
 * Start a new analysis job for a social media profile
 * Body: { username: string, platform: 'instagram' | 'tiktok' }
 */
app.post('/api/analyze', async (req, res) => {
  try {
    const { username, platform } = req.body;

    // Input validation
    if (!username || typeof username !== 'string') {
      return res.status(400).json({
        success: false,
        error: 'Username is required and must be a string'
      });
    }

    if (!platform || !['instagram', 'tiktok'].includes(platform.toLowerCase())) {
      return res.status(400).json({
        success: false,
        error: 'Platform must be either "instagram" or "tiktok"'
      });
    }

    // Clean username (remove @ if present)
    const cleanUsername = username.replace(/^@/, '').trim();

    if (cleanUsername.length < 1 || cleanUsername.length > 50) {
      return res.status(400).json({
        success: false,
        error: 'Username must be between 1 and 50 characters'
      });
    }

    // Validate username format (alphanumeric, underscores, dots)
    if (!/^[a-zA-Z0-9._]+$/.test(cleanUsername)) {
      return res.status(400).json({
        success: false,
        error: 'Username contains invalid characters'
      });
    }

    console.log(`[INFO] Starting analysis for @${cleanUsername} on ${platform}`);

    // Start the analysis job
    const jobId = await scraperController.startAnalysisJob(cleanUsername, platform.toLowerCase());

    res.json({
      success: true,
      jobId,
      message: `Analysis started for @${cleanUsername} on ${platform}`,
      statusUrl: `/api/status/${jobId}`,
      resultsUrl: `/api/results/${jobId}`
    });

  } catch (error) {
    console.error('[ERROR] Failed to start analysis:', error.message);
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to start analysis'
    });
  }
});

/**
 * POST /api/analyze-with-apify
 * Start a new analysis job using Apify scraper (Instagram only)
 * Body: { username: string, platform: 'instagram' }
 */
app.post('/api/analyze-with-apify', async (req, res) => {
  try {
    const { username, platform } = req.body;

    // Input validation
    if (!username || typeof username !== 'string') {
      return res.status(400).json({
        success: false,
        error: 'Username is required and must be a string'
      });
    }

    // Only Instagram is supported with Apify
    if (platform !== 'instagram') {
      return res.status(400).json({
        success: false,
        error: 'Apify integration currently only supports Instagram platform'
      });
    }

    // Check if Apify token is configured
    if (!process.env.APIFY_API_TOKEN || process.env.APIFY_API_TOKEN === 'your_apify_api_key_here') {
      return res.status(500).json({
        success: false,
        error: 'Apify API token not configured. Please set APIFY_API_TOKEN environment variable.'
      });
    }

    // Clean username (remove @ if present)
    const cleanUsername = username.replace(/^@/, '').trim();

    if (cleanUsername.length < 1 || cleanUsername.length > 50) {
      return res.status(400).json({
        success: false,
        error: 'Username must be between 1 and 50 characters'
      });
    }

    // Validate username format (alphanumeric, underscores, dots)
    if (!/^[a-zA-Z0-9._]+$/.test(cleanUsername)) {
      return res.status(400).json({
        success: false,
        error: 'Username contains invalid characters'
      });
    }

    console.log(`[INFO] Starting Apify-based analysis for @${cleanUsername} on ${platform}`);

    // Force Apify usage by temporarily setting the token (if not already configured)
    const originalToken = process.env.APIFY_API_TOKEN;
    process.env.APIFY_API_TOKEN = originalToken;

    // Start analysis job
    const jobId = await scraperController.startAnalysisJob(cleanUsername, platform.toLowerCase());

    res.json({
      success: true,
      jobId,
      message: `Apify-based analysis started for @${cleanUsername} on ${platform}`,
      scraper: 'apify',
      statusUrl: `/api/status/${jobId}`,
      resultsUrl: `/api/results/${jobId}`
    });

  } catch (error) {
    console.error('[ERROR] Failed to start Apify analysis:', error.message);
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to start Apify analysis'
    });
  }
});

/**
 * POST /api/analyze-urls
 * Analyze videos from provided URLs
 * Body: { urls: string[], creatorName: string, customization: object }
 */
app.post('/api/analyze-urls', async (req, res) => {
  try {
    const { urls, creatorName, customization } = req.body;

    // Validate URLs
    if (!urls || !Array.isArray(urls) || urls.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'At least one URL is required'
      });
    }

    if (urls.length > 10) {
      return res.status(400).json({
        success: false,
        error: 'Maximum 10 URLs allowed'
      });
    }

    // Filter valid URLs
    const validUrls = urls.filter(url =>
      url && (url.includes('tiktok.com') || url.includes('instagram.com'))
    );

    if (validUrls.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'No valid TikTok or Instagram URLs provided'
      });
    }

    console.log(`[INFO] Starting URL-based analysis for ${validUrls.length} videos`);
    console.log(`[INFO] Customization:`, customization);

    // Start the analysis job with customization options
    const jobId = await scraperController.startUrlAnalysisJob(validUrls, creatorName || 'Creator', customization);

    res.json({
      success: true,
      jobId,
      message: `Analysis started for ${validUrls.length} videos`,
      statusUrl: `/api/status/${jobId}`,
      resultsUrl: `/api/results/${jobId}`
    });

  } catch (error) {
    console.error('[ERROR] Failed to start URL analysis:', error.message);
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to start analysis'
    });
  }
});

/**
 * GET /api/status/:jobId or /api/status?jobId=xxx
 * Get the current status and progress of an analysis job
 */
app.get('/api/status/:jobId?', (req, res) => {
  try {
    // Support both path param and query param
    const jobId = req.params.jobId || req.query.jobId;

    if (!jobId) {
      return res.status(400).json({
        success: false,
        error: 'Job ID is required'
      });
    }

    const status = scraperController.getJobStatus(jobId);

    if (!status) {
      return res.status(404).json({
        success: false,
        error: 'Job not found'
      });
    }

    res.json({
      success: true,
      ...status
    });

  } catch (error) {
    console.error('[ERROR] Failed to get job status:', error.message);
    res.status(500).json({
      success: false,
      error: 'Failed to get job status'
    });
  }
});

/**
 * GET /api/results/:jobId or /api/results?jobId=xxx
 * Get the final results of a completed analysis job
 */
app.get('/api/results/:jobId?', (req, res) => {
  try {
    // Support both path param and query param
    const jobId = req.params.jobId || req.query.jobId;

    if (!jobId) {
      return res.status(400).json({
        success: false,
        error: 'Job ID is required'
      });
    }

    const results = scraperController.getJobResults(jobId);

    if (!results) {
      return res.status(404).json({
        success: false,
        error: 'Job not found or results not ready'
      });
    }

    if (results.status === 'error') {
      return res.status(400).json({
        success: false,
        error: results.error
      });
    }

    if (results.status !== 'completed') {
      return res.status(202).json({
        success: true,
        status: results.status,
        message: 'Analysis still in progress',
        progress: results.progress
      });
    }

    res.json({
      success: true,
      results: results.data
    });

  } catch (error) {
    console.error('[ERROR] Failed to get job results:', error.message);
    res.status(500).json({
      success: false,
      error: 'Failed to get job results'
    });
  }
});

/**
 * GET /api/jobs
 * List all active jobs (for debugging)
 */
app.get('/api/jobs', (req, res) => {
  try {
    const jobs = scraperController.getAllJobs();
    res.json({
      success: true,
      count: Object.keys(jobs).length,
      jobs
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: 'Failed to get jobs list'
    });
  }
});

/**
 * DELETE /api/jobs/:jobId
 * Cancel a running job
 */
app.delete('/api/jobs/:jobId', (req, res) => {
  try {
    const { jobId } = req.params;
    const cancelled = scraperController.cancelJob(jobId);

    if (!cancelled) {
      return res.status(404).json({
        success: false,
        error: 'Job not found or already completed'
      });
    }

    res.json({
      success: true,
      message: 'Job cancelled successfully'
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: 'Failed to cancel job'
    });
  }
});

/**
 * POST /api/generate-scripts
 * Generate additional scripts based on existing analysis
 */
app.post('/api/generate-scripts', analysisController.generateMoreScripts);

/**
 * POST /api/generate-custom-script
 * Generate a custom script with specific parameters
 */
app.post('/api/generate-custom-script', analysisController.generateCustomScript);

/**
 * POST /api/word-frequency
 * Get word frequency analysis from transcriptions
 */
app.post('/api/word-frequency', analysisController.getWordFrequency);

/**
 * POST /api/compare-profiles
 * Compare two profiles' content styles
 */
app.post('/api/compare-profiles', analysisController.compareProfiles);

/**
 * POST /api/export-results
 * Export analysis results to different formats
 */
app.post('/api/export-results', analysisController.exportResults);

// =============================================================================
// HEALTH CHECK & FALLBACK ROUTES
// =============================================================================

/**
 * GET /api/health
 * Health check endpoint
 */
app.get('/api/health', (req, res) => {
  res.json({
    success: true,
    status: 'healthy',
    timestamp: new Date().toISOString(),
    version: '1.0.0'
  });
});

/**
 * Serve frontend for all other routes
 */
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '../frontend/index.html'));
});

// =============================================================================
// ERROR HANDLING
// =============================================================================

// 404 handler for API routes
app.use('/api/*', (req, res) => {
  res.status(404).json({
    success: false,
    error: 'API endpoint not found'
  });
});

// Global error handler
app.use((err, req, res, next) => {
  console.error('[ERROR] Unhandled error:', err);

  // Don't expose internal errors in production
  const message = process.env.NODE_ENV === 'production'
    ? 'Internal server error'
    : err.message;

  res.status(500).json({
    success: false,
    error: message
  });
});

// =============================================================================
// SERVER STARTUP
// =============================================================================

app.listen(PORT, () => {
  console.log('='.repeat(60));
  console.log('  VIRAL CONTENT ANALYZER SERVER');
  console.log('='.repeat(60));
  console.log(`  Status: Running`);
  console.log(`  Port: ${PORT}`);
  console.log(`  Environment: ${process.env.NODE_ENV || 'development'}`);
  console.log(`  Frontend: http://localhost:${PORT}`);
  console.log(`  API Base: http://localhost:${PORT}/api`);
  console.log('='.repeat(60));
  console.log('  Endpoints:');
  console.log('    POST /api/analyze                - Start new analysis (auto-detects scraper)');
  console.log('    POST /api/analyze-with-apify     - Start Instagram analysis using Apify API');
  console.log('    POST /api/analyze-urls            - Analyze specific video URLs');
  console.log('    GET  /api/status/:id              - Check job status');
  console.log('    GET  /api/results/:id             - Get final results');
  console.log('    GET  /api/jobs                    - List all active jobs');
  console.log('    DELETE /api/jobs/:id               - Cancel a running job');
  console.log('    POST /api/generate-scripts        - Generate additional scripts');
  console.log('    POST /api/generate-custom-script  - Generate custom script');
  console.log('    POST /api/word-frequency          - Analyze word frequency');
  console.log('    POST /api/compare-profiles        - Compare two profiles');
  console.log('    POST /api/export-results           - Export results (JSON/CSV/MD)');
  console.log('    GET  /api/health                  - Health check');
  console.log('='.repeat(60));
});

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('[INFO] SIGTERM received, shutting down gracefully...');
  process.exit(0);
});

process.on('SIGINT', () => {
  console.log('[INFO] SIGINT received, shutting down gracefully...');
  process.exit(0);
});

module.exports = app;
