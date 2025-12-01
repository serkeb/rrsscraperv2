/**
 * Analysis Controller
 * Additional analysis endpoints and utilities
 */

const aiAnalysisService = require('../services/aiAnalysisService');
const transcriptionService = require('../services/transcriptionService');

/**
 * Analyze a single video URL (for quick analysis)
 * @param {Object} req - Express request
 * @param {Object} res - Express response
 */
async function analyzeVideo(req, res) {
  try {
    const { videoUrl, platform } = req.body;

    if (!videoUrl) {
      return res.status(400).json({
        success: false,
        error: 'Video URL is required'
      });
    }

    // This would need implementation to:
    // 1. Download the video
    // 2. Extract audio
    // 3. Transcribe
    // 4. Analyze

    res.json({
      success: true,
      message: 'Single video analysis not yet implemented',
      suggestion: 'Use the full profile analysis endpoint instead'
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
}

/**
 * Generate additional scripts based on existing analysis
 * @param {Object} req - Express request
 * @param {Object} res - Express response
 */
async function generateMoreScripts(req, res) {
  try {
    const { analysis, count = 3, options = {} } = req.body;

    if (!analysis) {
      return res.status(400).json({
        success: false,
        error: 'Analysis data is required'
      });
    }

    const profileInfo = {
      username: options.username || 'user',
      platform: options.platform || 'instagram'
    };

    const scripts = await aiAnalysisService.generateScripts(
      { analysis, metadata: {} },
      profileInfo,
      count
    );

    res.json({
      success: true,
      scripts: scripts.scripts
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
}

/**
 * Generate a custom script with specific parameters
 * @param {Object} req - Express request
 * @param {Object} res - Express response
 */
async function generateCustomScript(req, res) {
  try {
    const { analysis, options } = req.body;

    if (!analysis) {
      return res.status(400).json({
        success: false,
        error: 'Analysis data is required'
      });
    }

    const script = await aiAnalysisService.generateCustomScript(
      { analysis },
      options
    );

    res.json({
      success: true,
      script
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
}

/**
 * Get word frequency analysis from transcriptions
 * @param {Object} req - Express request
 * @param {Object} res - Express response
 */
async function getWordFrequency(req, res) {
  try {
    const { texts } = req.body;

    if (!texts || !Array.isArray(texts)) {
      return res.status(400).json({
        success: false,
        error: 'Array of texts is required'
      });
    }

    const combinedText = texts.join(' ');
    const frequency = transcriptionService.getWordFrequency(combinedText);

    // Sort by frequency and get top 50
    const sorted = Object.entries(frequency)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 50);

    res.json({
      success: true,
      wordFrequency: sorted,
      totalWords: Object.values(frequency).reduce((a, b) => a + b, 0),
      uniqueWords: Object.keys(frequency).length
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
}

/**
 * Compare two profiles' content styles
 * @param {Object} req - Express request
 * @param {Object} res - Express response
 */
async function compareProfiles(req, res) {
  try {
    const { analysis1, analysis2 } = req.body;

    if (!analysis1 || !analysis2) {
      return res.status(400).json({
        success: false,
        error: 'Two analysis results are required'
      });
    }

    // This would provide a comparison of:
    // - Hook styles
    // - Content structure
    // - Tone differences
    // - Engagement patterns

    res.json({
      success: true,
      message: 'Profile comparison not yet implemented',
      suggestion: 'Run analysis on both profiles and compare results manually'
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
}

/**
 * Export analysis results to different formats
 * @param {Object} req - Express request
 * @param {Object} res - Express response
 */
async function exportResults(req, res) {
  try {
    const { data, format = 'json' } = req.body;

    if (!data) {
      return res.status(400).json({
        success: false,
        error: 'Data is required'
      });
    }

    switch (format.toLowerCase()) {
      case 'json':
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Content-Disposition', 'attachment; filename=analysis-results.json');
        res.send(JSON.stringify(data, null, 2));
        break;

      case 'csv':
        // Convert scripts to CSV format
        if (data.scripts && Array.isArray(data.scripts)) {
          const csv = convertScriptsToCSV(data.scripts);
          res.setHeader('Content-Type', 'text/csv');
          res.setHeader('Content-Disposition', 'attachment; filename=scripts.csv');
          res.send(csv);
        } else {
          res.status(400).json({
            success: false,
            error: 'No scripts data available for CSV export'
          });
        }
        break;

      case 'markdown':
        const markdown = convertToMarkdown(data);
        res.setHeader('Content-Type', 'text/markdown');
        res.setHeader('Content-Disposition', 'attachment; filename=analysis-results.md');
        res.send(markdown);
        break;

      default:
        res.status(400).json({
          success: false,
          error: `Unsupported format: ${format}. Supported: json, csv, markdown`
        });
    }

  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
}

/**
 * Convert scripts array to CSV
 */
function convertScriptsToCSV(scripts) {
  const headers = ['ID', 'Title', 'Hook', 'Duration', 'Virality Score'];
  const rows = scripts.map(s => [
    s.id,
    `"${(s.title || '').replace(/"/g, '""')}"`,
    `"${(s.hook?.text || '').replace(/"/g, '""')}"`,
    s.estimatedDurationSeconds || '',
    s.viralityScore?.score || ''
  ]);

  return [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
}

/**
 * Convert analysis data to Markdown
 */
function convertToMarkdown(data) {
  let md = '# Viral Content Analysis Results\n\n';

  if (data.profile) {
    md += `## Profile: @${data.profile.username}\n`;
    md += `**Platform:** ${data.profile.platform}\n`;
    md += `**Followers:** ${data.profile.followers}\n\n`;
  }

  if (data.analysis) {
    md += '## Content Analysis\n\n';

    if (data.analysis.hooks) {
      md += '### Hook Patterns\n';
      data.analysis.hooks.patterns?.forEach(p => {
        md += `- **${p.type}**: ${p.example} (${p.effectiveness}% effective)\n`;
      });
      md += '\n';
    }

    if (data.analysis.themesAndKeywords) {
      md += '### Key Themes\n';
      data.analysis.themesAndKeywords.mainTopics?.forEach(t => {
        md += `- ${t}\n`;
      });
      md += '\n';
    }
  }

  if (data.scripts) {
    md += '## Generated Scripts\n\n';
    data.scripts.forEach((script, i) => {
      md += `### Script ${i + 1}: ${script.title}\n`;
      md += `**Hook:** ${script.hook?.text}\n`;
      md += `**Duration:** ${script.estimatedDurationSeconds}s\n`;
      md += `**Virality Score:** ${script.viralityScore?.score}/10\n\n`;

      if (script.development?.points) {
        md += '**Development:**\n';
        script.development.points.forEach(p => {
          md += `- ${p}\n`;
        });
        md += '\n';
      }

      if (script.closing) {
        md += `**Closing:** ${script.closing.text}\n`;
        md += `**CTA:** ${script.closing.cta}\n\n`;
      }

      md += '---\n\n';
    });
  }

  return md;
}

module.exports = {
  analyzeVideo,
  generateMoreScripts,
  generateCustomScript,
  getWordFrequency,
  compareProfiles,
  exportResults
};
