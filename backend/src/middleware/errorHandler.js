export function errorHandler(err, _req, res, _next) {
  if (err?.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ error: 'Uploaded file exceeds the maximum allowed size limit.' });
  }
  if (err?.code === 'LIMIT_UNEXPECTED_FILE') {
    return res.status(400).json({ error: 'Unexpected file field in upload request.' });
  }
  if (err?.name === 'ZodError') {
    return res.status(400).json({
      error: 'Validation failed',
      details: err.errors?.map((e) => `${e.path.join('.')}: ${e.message}`),
    });
  }

  const status = err?.statusCode || err?.status || 500;
  res.status(status).json({
    error: err?.message || 'Internal server error',
  });
}
