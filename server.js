const express = require('express');
const multer = require('multer');
const mammoth = require('mammoth');
const cors = require('cors');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3000;

const UPLOAD_DIR = path.join(__dirname, 'uploads');
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });

app.use(cors());
app.use(express.static(path.join(__dirname, 'public')));

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => {
    const safe = Date.now() + '-' + path.basename(file.originalname).replace(/[^a-zA-Z0-9._-]/g, '_');
    cb(null, safe);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ext === '.docx' || ext === '.doc') return cb(null, true);
    cb(new Error('Only .doc and .docx files are allowed'));
  }
});

// POST /convert — returns HTML so the browser generates the PDF client-side
app.post('/convert', upload.single('document'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No file uploaded' });
  }

  const inputPath = req.file.path;
  const originalName = path.basename(req.file.originalname, path.extname(req.file.originalname));

  try {
    const { value: bodyHtml, messages } = await mammoth.convertToHtml({ path: inputPath });
    if (messages.length) {
      console.warn('Mammoth warnings:', messages.map(m => m.message).join(', '));
    }
    res.json({ html: bodyHtml, filename: originalName + '.pdf' });
  } catch (err) {
    console.error('Conversion error:', err);
    res.status(500).json({ error: 'Conversion failed: ' + err.message });
  } finally {
    fs.unlink(inputPath, () => {});
  }
});

app.get('/health', (req, res) => res.json({ status: 'ok' }));

app.listen(PORT, () => {
  console.log(`Word-to-PDF tool running at http://localhost:${PORT}`);
});

// Multer config — only accept .doc/.docx, max 20 MB
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => {
    const safe = Date.now() + '-' + path.basename(file.originalname).replace(/[^a-zA-Z0-9._-]/g, '_');
    cb(null, safe);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ext === '.docx' || ext === '.doc') return cb(null, true);
    cb(new Error('Only .doc and .docx files are allowed'));
  }
});

// POST /convert — upload Word file and return PDF
app.post('/convert', upload.single('document'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No file uploaded' });
  }

  const inputPath = req.file.path;
  const outputFileName = path.basename(req.file.filename, path.extname(req.file.filename)) + '.pdf';
  const outputPath = path.join(OUTPUT_DIR, outputFileName);

  try {
    // Step 1: Convert Word → HTML using mammoth
    const { value: html, messages } = await mammoth.convertToHtml({ path: inputPath });

    if (messages.length > 0) {
      console.warn('Mammoth warnings:', messages.map(m => m.message).join(', '));
    }

    // Step 2: Wrap HTML in a styled page
    const fullHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <style>
    @page { margin: 2cm; }
    body {
      font-family: 'Calibri', 'Arial', sans-serif;
      font-size: 12pt;
      line-height: 1.5;
      color: #000;
      max-width: 800px;
      margin: 0 auto;
    }
    table { border-collapse: collapse; width: 100%; }
    td, th { border: 1px solid #ccc; padding: 6px 10px; }
    img { max-width: 100%; }
    h1, h2, h3, h4, h5, h6 { margin-top: 16px; }
  </style>
</head>
<body>${html}</body>
</html>`;

    // Step 3: Render HTML → PDF
    // On Windows use system Edge; on Linux (Render/Railway) use @sparticuz/chromium
    let launchOptions;
    if (process.platform === 'win32') {
      const edgePaths = [
        'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
        'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
      ];
      const executablePath = edgePaths.find(p => fs.existsSync(p));
      if (!executablePath) throw new Error('Microsoft Edge not found.');
      launchOptions = {
        executablePath,
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox']
      };
    } else {
      const chromium = require('@sparticuz/chromium');
      launchOptions = {
        args: chromium.args,
        defaultViewport: chromium.defaultViewport,
        executablePath: await chromium.executablePath(),
        headless: chromium.headless
      };
    }

    const browser = await puppeteer.launch(launchOptions);
    const page = await browser.newPage();
    await page.setContent(fullHtml, { waitUntil: 'networkidle0' });
    await page.pdf({
      path: outputPath,
      format: 'A4',
      printBackground: true,
      margin: { top: '2cm', bottom: '2cm', left: '2cm', right: '2cm' }
    });
    await browser.close();

    // Step 4: Send PDF back to client
    res.download(outputPath, outputFileName, err => {
      // Clean up temp files after response
      fs.unlink(inputPath, () => {});
      fs.unlink(outputPath, () => {});
      if (err && !res.headersSent) {
        console.error('Download error:', err);
      }
    });
  } catch (err) {
    console.error('Conversion error:', err);
    fs.unlink(inputPath, () => {});
    res.status(500).json({ error: 'Conversion failed: ' + err.message });
  }
});

// Health check
app.get('/health', (req, res) => res.json({ status: 'ok' }));

app.listen(PORT, () => {
  console.log(`Word-to-PDF tool running at http://localhost:${PORT}`);
});
