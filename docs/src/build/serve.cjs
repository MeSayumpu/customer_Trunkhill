const http = require('http'), fs = require('fs'), path = require('path')
const roots = { '/docs/': 'D:/customer_Trunkhill/docs/', '/pdfjs/': path.join(__dirname, 'node_modules/pdfjs-dist/build/'), '/': __dirname + '/' }
const types = { '.html': 'text/html', '.mjs': 'text/javascript', '.js': 'text/javascript', '.pdf': 'application/pdf' }
http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0])
  const key = Object.keys(roots).find(k => url.startsWith(k))
  fs.readFile(path.join(roots[key], url.slice(key.length)), (e, data) => { if (e) { res.writeHead(404); res.end('nf') } else { res.writeHead(200, { 'content-type': types[path.extname(url)] || 'application/octet-stream' }); res.end(data) } })
}).listen(9444, '127.0.0.1')
