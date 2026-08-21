/**
 * SSE 流式对话：模型边生成边推 delta，不再等全文后再假切块。
 */
export async function chatStream(chatFn, body, res, req, corsHeaders) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
    ...corsHeaders(req),
  });
  if (typeof res.flushHeaders === 'function') res.flushHeaders();

  const write = (event, data) => {
    res.write(`event: ${event}\n`);
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  };

  try {
    write('status', { phase: 'thinking' });
    let streamed = false;
    const result = await chatFn({
      ...body,
      onStatus: (info) => {
        if (info && typeof info === 'object') write('status', info);
      },
      onDelta: (text) => {
        if (!text) return;
        streamed = true;
        write('delta', { text });
      },
    });
    if (!streamed && result.reply) {
      write('delta', { text: result.reply });
    }
    write('done', {
      sessionId: result.sessionId,
      pluginId: result.pluginId,
      citations: result.citations || [],
      actions: result.actions || [],
      requestId: result.requestId,
      meta: result.meta || {},
    });
  } catch (err) {
    write('error', { error: err.message || String(err) });
  } finally {
    res.end();
  }
}
