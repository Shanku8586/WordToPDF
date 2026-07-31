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
    if (ext === '.docx') return cb(null, true);
    if (ext === '.doc') return cb(new Error('Legacy .doc is not supported. Please save as .docx.'));
    cb(new Error('Only .docx files are allowed'));
  }
});

// POST /convert — server extracts text; browser generates a text-based PDF
app.post('/convert', upload.single('document'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

  const inputPath = req.file.path;
  const originalName = path.basename(req.file.originalname, path.extname(req.file.originalname));

  try {
    const { value: bodyHtml, messages } = await mammoth.convertToHtml({ path: inputPath });
    const { value: rawText } = await mammoth.extractRawText({ path: inputPath });
    if (messages.length) console.warn('Mammoth warnings:', messages.map(m => m.message).join(', '));
    const plainText = rawText.trim() || bodyHtml.replace(/<[^>]*>/g, '').trim();
    if (!plainText) {
      return res.status(422).json({ error: 'Document content is empty or unsupported. Please upload a .docx file with text.' });
    }
    res.json({ text: plainText, filename: originalName + '.pdf' });
  } catch (err) {
    console.error('Conversion error:', err);
    res.status(500).json({ error: 'Conversion failed: ' + err.message });
  } finally {
    fs.unlink(inputPath, () => {});
  }
});

app.get('/health', (req, res) => res.json({ status: 'ok' }));

app.listen(PORT, () => console.log(`Word-to-PDF running at http://localhost:${PORT}`));
