// Vercel Serverless Function - Job Status
module.exports = (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');

  const { jobId } = req.query;

  if (!jobId) {
    return res.status(400).json({ success: false, error: 'Job ID required' });
  }

  // En Vercel serverless, simulamos que el job esta completo inmediatamente
  // porque no hay persistencia entre invocaciones
  res.json({
    success: true,
    id: jobId,
    status: 'completed',
    progress: { step: 7, total: 7, message: 'Analysis complete!' },
    statusMessage: 'Demo analysis complete - Ready to view results'
  });
};
