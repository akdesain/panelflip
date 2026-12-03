/**
 * Client-side local comic importer (Images & PDF) — zero server upload.
 */

const PDFJS_URL = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.6.82/build/pdf.min.mjs";
const PDFJS_WORKER_URL = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.6.82/build/pdf.worker.min.mjs";

function naturalSort(a, b) {
  return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
}

function cleanTitle(filename) {
  return filename
    .replace(/\.[^/.]+$/, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export async function importLocalFiles(fileList, onProgress = () => {}) {
  const files = Array.from(fileList || []);
  if (!files.length) {
    throw new Error("Tidak ada file yang dipilih.");
  }

  const pdfFile = files.find((f) => f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf"));
  if (pdfFile) {
    return importPdfFile(pdfFile, onProgress);
  }

  const imageFiles = files
    .filter((f) => f.type.startsWith("image/") || /\.(jpe?g|png|webp|svg|gif)$/i.test(f.name))
    .sort(naturalSort);

  if (!imageFiles.length) {
    throw new Error("Format file tidak didukung. Pilih file PDF atau gambar (JPG, PNG, WebP, SVG).");
  }

  onProgress(`Menyiapkan ${imageFiles.length} halaman gambar...`);
  const pages = imageFiles.map((file, idx) => ({
    src: URL.createObjectURL(file),
    label: `Hal. ${idx + 1} — ${file.name}`
  }));

  const firstTitle = imageFiles.length === 1
    ? cleanTitle(imageFiles[0].name)
    : `${cleanTitle(imageFiles[0].name)} (+${imageFiles.length - 1} hal)`;

  return {
    id: `local-${Date.now()}`,
    title: firstTitle || "Komik Lokal",
    subtitle: `${imageFiles.length} halaman gambar dari perangkat`,
    author: "File Lokal",
    category: "Impor Lokal",
    tags: ["Lokal", "Bebas Iklan"],
    direction: "ltr",
    defaultMode: "flip",
    year: String(new Date().getFullYear()),
    accent: "#f59e0b",
    isLocal: true,
    description: "Komik lokal yang dibuka langsung di browser tanpa diunggah ke server.",
    cover: pages[0].src,
    pages
  };
}

async function importPdfFile(pdfFile, onProgress) {
  onProgress("Memuat mesin pembaca PDF...");
  let pdfjsLib;
  try {
    pdfjsLib = await import(PDFJS_URL);
    pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL;
  } catch {
    throw new Error(
      "Mesin PDF membutuhkan koneksi internet saat pertama kali dibuka. Untuk offline penuh, ubah PDF ke gambar menggunakan scripts/sync_comics.py."
    );
  }

  const arrayBuffer = await pdfFile.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  const total = pdf.numPages;
  const pages = [];

  for (let i = 1; i <= total; i++) {
    onProgress(`Merender halaman PDF ${i} dari ${total}...`);
    const page = await pdf.getPage(i);
    const baseViewport = page.getViewport({ scale: 1 });
    const targetScale = Math.min(2.2, Math.max(1.3, 1400 / baseViewport.width));
    const viewport = page.getViewport({ scale: targetScale });

    const canvas = document.createElement("canvas");
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    const ctx = canvas.getContext("2d", { alpha: false });

    await page.render({ canvasContext: ctx, viewport }).promise;
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/webp", 0.9));
    const url = URL.createObjectURL(blob);
    pages.push({
      src: url,
      label: `Hal. ${i}`
    });
  }

  return {
    id: `local-pdf-${Date.now()}`,
    title: cleanTitle(pdfFile.name) || "Komik PDF Lokal",
    subtitle: `PDF Interaktif • ${total} Halaman`,
    author: "Impor PDF Lokal",
    category: "PDF Lokal",
    tags: ["PDF", "Flipbook", "Lokal"],
    direction: "ltr",
    defaultMode: "flip",
    year: String(new Date().getFullYear()),
    accent: "#6366f1",
    isLocal: true,
    description: `File PDF "${pdfFile.name}" dikonversi langsung di perangkat menjadi flipbook & webtoon bebas iklan.`,
    cover: pages[0]?.src || "",
    pages
  };
}
