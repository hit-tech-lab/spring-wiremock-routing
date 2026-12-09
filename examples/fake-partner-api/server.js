// Giả lập "API thật" của 2 đối tác (payment & sms) cho demo
const http = require('http');
http.createServer((req, res) => {
  let body = '';
  req.on('data', c => body += c);
  req.on('end', () => {
    console.log(`[REAL API] host=${req.headers.host} ${req.method} ${req.url} ${body}`);
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/v1/payments') {
      const p = JSON.parse(body || '{}');
      return res.end(JSON.stringify({ source: 'REAL', transactionId: 'TX-' + Date.now(), orderId: p.orderId, status: 'SUCCESS' }));
    }
    if (req.url === '/v1/send') return res.end(JSON.stringify({ source: 'REAL', messageId: 'SMS-' + Date.now(), status: 'SENT' }));
    res.statusCode = 404; res.end('{"error":"not found"}');
  });
}).listen(process.env.PORT || 9090, () => console.log('Real partner API on', process.env.PORT || 9090));
