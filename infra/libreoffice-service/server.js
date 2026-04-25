/* eslint-disable */
const express = require("express");
const multer = require("multer");
const { execFile } = require("node:child_process");
const fs = require("node:fs/promises");
const fssync = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");

const app = express();
const upload = multer({ limits: { fileSize: 25 * 1024 * 1024 } }); // 25MB
const TOKEN = process.env.LIBREOFFICE_TOKEN || "";
const PORT = Number(process.env.PORT || 8080);

const ALLOWED = new Set(["docx", "html", "pdf"]);
const MIME = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  html: "text/html; charset=utf-8",
  pdf: "application/pdf",
};

function checkAuth(req, res, next) {
  if (!TOKEN) return next();
  const h = req.headers["authorization"] || "";
  if (h === `Bearer ${TOKEN}`) return next();
  return res.status(401).json({ error: "unauthorized" });
}

app.get("/health", (_req, res) => res.type("text/plain").send("ok"));

app.post("/convert", checkAuth, upload.single("file"), async (req, res) => {
  const format = String(req.body.format || "").toLowerCase();
  if (!ALLOWED.has(format)) return res.status(400).json({ error: `unsupported format: ${format}` });
  if (!req.file) return res.status(400).json({ error: "missing file" });

  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "lo-"));
  const id = crypto.randomBytes(6).toString("hex");
  const inExt = (path.extname(req.file.originalname || "") || ".bin").toLowerCase();
  const inPath = path.join(tmpRoot, `${id}${inExt}`);
  await fs.writeFile(inPath, req.file.buffer);

  // Use a per-request user profile to avoid LO instance contention.
  const userProfile = `-env:UserInstallation=file://${path.join(tmpRoot, "lo-profile")}`;

  try {
    await new Promise((resolve, reject) => {
      execFile(
        "soffice",
        ["--headless", "--norestore", "--nologo", "--nofirststartwizard", userProfile,
          "--convert-to", format, "--outdir", tmpRoot, inPath],
        { timeout: 60_000, maxBuffer: 64 * 1024 * 1024 },
        (err, _stdout, stderr) => err ? reject(new Error(`${err.message} :: ${stderr}`)) : resolve(null),
      );
    });

    const outPath = path.join(tmpRoot, `${path.basename(inPath, inExt)}.${format}`);
    if (!fssync.existsSync(outPath)) throw new Error(`output file not produced: ${outPath}`);
    const buf = await fs.readFile(outPath);
    res.set("Content-Type", MIME[format]).send(buf);
  } catch (e) {
    console.error("convert error:", e?.message || e);
    res.status(500).json({ error: "conversion failed", details: String(e?.message || e) });
  } finally {
    fs.rm(tmpRoot, { recursive: true, force: true }).catch(() => {});
  }
});

app.listen(PORT, () => console.log(`libreoffice-service listening on :${PORT}`));