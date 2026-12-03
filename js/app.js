import { ComicReader, loadAllProgress } from "./reader.js";
import { importLocalFiles } from "./pdf-importer.js";

const THEME_KEY = "panelflip_theme_v1";
const REMOTE_BASE_KEY = "panelflip_remote_base_v1";
const THEMES = [
  { id: "dark", label: "Dark", color: "#09090B" },
  { id: "paper", label: "Kertas", color: "#F6F1E7" },
  { id: "midnight", label: "Midnight", color: "#0B1120" }
];

function resolveRemoteUrl(baseUrl, path) {
  if (!path) return path;
  if (/^https?:\/\//i.test(path) || path.startsWith("blob:") || path.startsWith("data:")) {
    return path;
  }
  const cleanBase = baseUrl.replace(/\/+$/, "");
  const cleanPath = path.replace(/^\.\//, "");
  return `${cleanBase}/${cleanPath}`;
}

class PanelFlipApp {
  constructor() {
    this.catalogComics = [];
    this.localComics = [];
    this.activeCategory = "Semua";
    this.searchQuery = "";
    this.sortBy = "default";
    this.deferredInstallPrompt = null;
    this.toastTimer = null;
    this.remoteBaseUrl = localStorage.getItem(REMOTE_BASE_KEY) || "";

    this.reader = new ComicReader({
      onClose: () => {
        this.clearUrlParams();
        this.renderLibrary();
      },
      onProgressChange: () => this.renderLibrary(),
      showToast: (msg) => this.showToast(msg)
    });

    window.panelflipCloseReaderIfOpen = () => {
      if (!this.reader.root.hidden) {
        this.reader.close();
        return true;
      }
      return false;
    };

    this.cacheDom();
    this.initTheme();
    this.bindEvents();
    this.registerServiceWorker();
    this.loadCatalog();
  }

  cacheDom() {
    this.heroSection = document.getElementById("heroSection");
    this.searchInput = document.getElementById("searchInput");
    this.clearSearchBtn = document.getElementById("clearSearchBtn");
    this.categoryPills = document.getElementById("categoryPills");
    this.sortSelect = document.getElementById("sortSelect");
    this.comicGrid = document.getElementById("comicGrid");
    this.shelfCountText = document.getElementById("shelfCountText");
    this.emptyState = document.getElementById("emptyState");
    this.emptyResetBtn = document.getElementById("emptyResetBtn");

    this.themeCycleBtn = document.getElementById("themeCycleBtn");
    this.themeLabel = document.getElementById("themeLabel");
    this.metaThemeColor = document.getElementById("metaThemeColor");

    this.openSyncBtn = document.getElementById("openSyncBtn");
    this.syncModal = document.getElementById("syncModal");
    this.closeSyncBtn = document.getElementById("closeSyncBtn");
    this.remoteBaseInput = document.getElementById("remoteBaseInput");
    this.saveSyncBtn = document.getElementById("saveSyncBtn");
    this.clearSyncBtn = document.getElementById("clearSyncBtn");

    this.openImportBtn = document.getElementById("openImportBtn");
    this.importModal = document.getElementById("importModal");
    this.closeImportBtn = document.getElementById("closeImportBtn");
    this.dropzone = document.getElementById("dropzone");
    this.pickFilesBtn = document.getElementById("pickFilesBtn");
    this.localFileInput = document.getElementById("localFileInput");
    this.importStatus = document.getElementById("importStatus");
    this.importStatusText = document.getElementById("importStatusText");

    this.installAppBtn = document.getElementById("installAppBtn");
    this.installModal = document.getElementById("installModal");
    this.closeInstallBtn = document.getElementById("closeInstallBtn");
    this.triggerNativeInstallBtn = document.getElementById("triggerNativeInstallBtn");

    this.mobileNavItems = Array.from(document.querySelectorAll(".mnav-item"));
    this.toastEl = document.getElementById("toast");
  }

  initTheme() {
    const saved = localStorage.getItem(THEME_KEY) || "dark";
    this.applyTheme(saved);
  }

  applyTheme(themeId) {
    const found = THEMES.find((t) => t.id === themeId) || THEMES[0];
    document.documentElement.setAttribute("data-theme", found.id);
    this.themeLabel.textContent = found.label;
    this.metaThemeColor.setAttribute("content", found.color);
    localStorage.setItem(THEME_KEY, found.id);
  }

  cycleTheme() {
    const current = document.documentElement.getAttribute("data-theme") || "dark";
    const idx = THEMES.findIndex((t) => t.id === current);
    const next = THEMES[(idx + 1) % THEMES.length];
    this.applyTheme(next.id);
    this.showToast(`Tema diubah ke ${next.label}`);
  }

  bindEvents() {
    this.themeCycleBtn.addEventListener("click", () => this.cycleTheme());

    this.searchInput.addEventListener("input", (e) => {
      this.searchQuery = e.target.value.trim();
      this.clearSearchBtn.hidden = !this.searchQuery;
      this.renderGrid();
    });

    this.clearSearchBtn.addEventListener("click", () => {
      this.searchInput.value = "";
      this.searchQuery = "";
      this.clearSearchBtn.hidden = true;
      this.renderGrid();
    });

    this.sortSelect.addEventListener("change", (e) => {
      this.sortBy = e.target.value;
      this.renderGrid();
    });

    this.emptyResetBtn.addEventListener("click", () => {
      this.searchInput.value = "";
      this.searchQuery = "";
      this.clearSearchBtn.hidden = true;
      this.activeCategory = "Semua";
      this.renderLibrary();
    });

    // GitHub Sync Modal
    this.openSyncBtn?.addEventListener("click", () => {
      this.remoteBaseInput.value = this.remoteBaseUrl;
      this.syncModal.hidden = false;
    });
    this.closeSyncBtn?.addEventListener("click", () => (this.syncModal.hidden = true));
    this.syncModal?.addEventListener("click", (e) => {
      if (e.target === this.syncModal) this.syncModal.hidden = true;
    });
    this.saveSyncBtn?.addEventListener("click", async () => {
      const url = this.remoteBaseInput.value.trim().replace(/\/+$/, "");
      if (url && !/^https?:\/\//i.test(url)) {
        this.showToast("Masukkan URL lengkap berawalan https://");
        return;
      }
      this.remoteBaseUrl = url;
      localStorage.setItem(REMOTE_BASE_KEY, url);
      this.syncModal.hidden = true;
      await this.loadCatalog();
      this.showToast(url ? "Katalog GitHub berhasil disinkronkan!" : "Sinkronisasi GitHub dimatikan.");
    });
    this.clearSyncBtn?.addEventListener("click", async () => {
      this.remoteBaseInput.value = "";
      this.remoteBaseUrl = "";
      localStorage.removeItem(REMOTE_BASE_KEY);
      this.syncModal.hidden = true;
      await this.loadCatalog();
      this.showToast("Menggunakan katalog bawaan perangkat.");
    });

    // Import Modal
    this.openImportBtn.addEventListener("click", () => this.openImportModal());
    this.closeImportBtn.addEventListener("click", () => (this.importModal.hidden = true));
    this.importModal.addEventListener("click", (e) => {
      if (e.target === this.importModal) this.importModal.hidden = true;
    });

    this.pickFilesBtn.addEventListener("click", () => this.localFileInput.click());
    this.localFileInput.addEventListener("change", (e) => {
      if (e.target.files?.length) this.handleLocalImport(e.target.files);
      e.target.value = "";
    });

    this.dropzone.addEventListener("dragover", (e) => {
      e.preventDefault();
      this.dropzone.classList.add("dragover");
    });

    this.dropzone.addEventListener("dragleave", () => {
      this.dropzone.classList.remove("dragover");
    });

    this.dropzone.addEventListener("drop", (e) => {
      e.preventDefault();
      this.dropzone.classList.remove("dragover");
      if (e.dataTransfer?.files?.length) {
        this.handleLocalImport(e.dataTransfer.files);
      }
    });

    // Install PWA
    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      this.deferredInstallPrompt = e;
      this.triggerNativeInstallBtn.hidden = false;
    });

    this.installAppBtn.addEventListener("click", () => this.openInstallPrompt());
    this.closeInstallBtn.addEventListener("click", () => (this.installModal.hidden = true));
    this.installModal.addEventListener("click", (e) => {
      if (e.target === this.installModal) this.installModal.hidden = true;
    });

    this.triggerNativeInstallBtn.addEventListener("click", async () => {
      if (!this.deferredInstallPrompt) return;
      this.deferredInstallPrompt.prompt();
      const choice = await this.deferredInstallPrompt.userChoice;
      if (choice.outcome === "accepted") {
        this.showToast("PanelFlip dipasang ke layar utama HP!");
      }
      this.deferredInstallPrompt = null;
      this.triggerNativeInstallBtn.hidden = true;
      this.installModal.hidden = true;
    });

    // Mobile Bottom Nav
    this.mobileNavItems.forEach((btn) => {
      btn.addEventListener("click", () => {
        const action = btn.dataset.action;
        this.mobileNavItems.forEach((b) => b.classList.toggle("active", b === btn));
        if (action === "home") {
          window.scrollTo({ top: 0, behavior: "smooth" });
        } else if (action === "continue") {
          const heroComic = this.getSpotlightComic();
          if (heroComic) this.openComic(heroComic);
        } else if (action === "import") {
          this.openImportModal();
        } else if (action === "install") {
          this.openInstallPrompt();
        }
      });
    });
  }

  openImportModal() {
    this.importStatus.hidden = true;
    this.importModal.hidden = false;
  }

  openInstallPrompt() {
    this.triggerNativeInstallBtn.hidden = !this.deferredInstallPrompt;
    this.installModal.hidden = false;
  }

  async handleLocalImport(fileList) {
    this.importStatus.hidden = false;
    this.importStatusText.textContent = "Membaca file...";
    try {
      const comic = await importLocalFiles(fileList, (msg) => {
        this.importStatusText.textContent = msg;
      });
      this.localComics.unshift(comic);
      this.importModal.hidden = true;
      this.importStatus.hidden = true;
      this.renderLibrary();
      this.openComic(comic);
      this.showToast(`"${comic.title}" siap dibaca bebas iklan!`);
    } catch (err) {
      this.importStatus.hidden = true;
      this.showToast(err.message || "Gagal memproses file.");
    }
  }

  async loadCatalog() {
    let bundledComics = [];
    try {
      const cfgRes = await fetch("./config.json", { cache: "no-cache" });
      if (cfgRes.ok) {
        const cfg = await cfgRes.json();
        if (!this.remoteBaseUrl && cfg.remoteBaseUrl) {
          this.remoteBaseUrl = cfg.remoteBaseUrl.replace(/\/+$/, "");
        }
      }
    } catch {
      // Optional config.json
    }

    try {
      const res = await fetch("./comics/catalog.json", { cache: "no-cache" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      bundledComics = Array.isArray(data.comics) ? data.comics : [];
    } catch (err) {
      console.error("Gagal memuat catalog.json:", err);
      bundledComics = [];
    }

    const mergedMap = new Map();
    for (const c of bundledComics) {
      if (c?.id) mergedMap.set(c.id, c);
    }

    if (this.remoteBaseUrl) {
      try {
        const remoteRes = await fetch(`${this.remoteBaseUrl}/comics/catalog.json?t=${Date.now()}`, {
          cache: "no-store"
        });
        if (remoteRes.ok) {
          const remoteData = await remoteRes.json();
          const remoteList = Array.isArray(remoteData.comics) ? remoteData.comics : [];
          for (const c of remoteList) {
            if (!c?.id) continue;
            mergedMap.set(c.id, {
              ...c,
              cover: resolveRemoteUrl(this.remoteBaseUrl, c.cover),
              pages: (c.pages || []).map((p) => ({
                ...p,
                src: resolveRemoteUrl(this.remoteBaseUrl, p.src)
              })),
              isRemoteSynced: true
            });
          }
        }
      } catch (err) {
        console.warn("Sinkronisasi katalog GitHub dilewati (offline/tidak terjangkau):", err);
      }
    }

    this.catalogComics = Array.from(mergedMap.values());
    if (!this.catalogComics.length) {
      this.showToast("Katalog komik belum termuat. Pastikan dibuka lewat server/GitHub Pages.");
    }

    this.renderLibrary();
    this.handleDeepLink();
  }

  getAllComics() {
    return [...this.localComics, ...this.catalogComics];
  }

  getSpotlightComic() {
    const all = this.getAllComics();
    if (!all.length) return null;
    const progress = loadAllProgress();
    let latestComic = null;
    let latestTime = 0;

    for (const c of all) {
      const p = progress[c.id];
      if (p && p.updatedAt > latestTime) {
        latestTime = p.updatedAt;
        latestComic = c;
      }
    }
    return latestComic || all[0];
  }

  renderLibrary() {
    this.renderHero();
    this.renderCategoryPills();
    this.renderGrid();
  }

  renderHero() {
    const comic = this.getSpotlightComic();
    if (!comic) {
      this.heroSection.innerHTML = "";
      return;
    }

    const progress = loadAllProgress()[comic.id];
    const totalPages = comic.pages.length;
    const currentIdx = progress ? Math.min(totalPages - 1, progress.page) : 0;
    const pct = totalPages > 0 ? Math.round(((currentIdx + 1) / totalPages) * 100) : 0;
    const hasStarted = Boolean(progress && currentIdx > 0);

    this.heroSection.innerHTML = `
      <article class="hero-card">
        <div class="hero-backdrop" style="background-image: url('${comic.cover}')"></div>
        <div class="hero-cover" id="heroCoverClick">
          <img src="${comic.cover}" alt="Sampul ${comic.title}" />
        </div>
        <div class="hero-content">
          <span class="hero-kicker">${hasStarted ? "Lanjutkan Membaca" : "Komik Pilihan"} &bull; Bebas Iklan</span>
          <h1>${comic.title}</h1>
          <p class="hero-subtitle">${comic.description || comic.subtitle || ""}</p>
          <div class="hero-meta-row">
            <span class="meta-chip">${comic.category}</span>
            <span class="meta-chip">${totalPages} Halaman</span>
            <span class="meta-chip">${comic.author || "Koleksi Pribadi"}</span>
          </div>
          ${
            hasStarted
              ? `<div class="hero-progress">
                  <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
                  <small style="display:block;margin-top:5px;color:var(--text-muted);font-size:0.76rem">Terakhir di halaman ${currentIdx + 1} dari ${totalPages} (${pct}%)</small>
                </div>`
              : ""
          }
          <div class="hero-actions">
            <button class="pill-btn primary" id="heroReadFlipBtn">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>
              <span>${hasStarted ? `Lanjutkan (Hal. ${currentIdx + 1})` : "Baca Mode 3D Flip"}</span>
            </button>
            <button class="pill-btn" id="heroReadWebtoonBtn">
              <span>Mode Webtoon HP</span>
            </button>
          </div>
        </div>
      </article>
    `;

    document.getElementById("heroCoverClick")?.addEventListener("click", () => this.openComic(comic));
    document.getElementById("heroReadFlipBtn")?.addEventListener("click", () => this.openComic(comic, { mode: "flip" }));
    document
      .getElementById("heroReadWebtoonBtn")
      ?.addEventListener("click", () => this.openComic(comic, { mode: "webtoon" }));
  }

  renderCategoryPills() {
    const all = this.getAllComics();
    const categories = ["Semua", ...new Set(all.map((c) => c.category).filter(Boolean))];
    if (!categories.includes(this.activeCategory)) {
      this.activeCategory = "Semua";
    }

    this.categoryPills.innerHTML = categories
      .map(
        (cat) => `
        <button class="cat-pill ${cat === this.activeCategory ? "active" : ""}" data-cat="${cat}">
          ${cat}
        </button>
      `
      )
      .join("");

    this.categoryPills.querySelectorAll(".cat-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.activeCategory = btn.dataset.cat;
        this.renderCategoryPills();
        this.renderGrid();
      });
    });
  }

  getFilteredComics() {
    const all = this.getAllComics();
    const progress = loadAllProgress();
    const q = this.searchQuery.toLowerCase();

    const filtered = all.filter((c) => {
      const catMatch = this.activeCategory === "Semua" || c.category === this.activeCategory;
      if (!catMatch) return false;
      if (!q) return true;
      const haystack = `${c.title} ${c.subtitle || ""} ${c.category || ""} ${(c.tags || []).join(" ")}`.toLowerCase();
      return haystack.includes(q);
    });

    if (this.sortBy === "recent") {
      filtered.sort((a, b) => (progress[b.id]?.updatedAt || 0) - (progress[a.id]?.updatedAt || 0));
    } else if (this.sortBy === "pages-desc") {
      filtered.sort((a, b) => b.pages.length - a.pages.length);
    } else if (this.sortBy === "title-asc") {
      filtered.sort((a, b) => a.title.localeCompare(b.title));
    }

    return filtered;
  }

  renderGrid() {
    const list = this.getFilteredComics();
    const progress = loadAllProgress();

    this.shelfCountText.textContent = `${list.length} komik siap dibaca di HP & Web`;
    this.emptyState.hidden = list.length > 0;
    this.comicGrid.innerHTML = "";

    list.forEach((comic) => {
      const p = progress[comic.id];
      const total = comic.pages.length;
      const pageLabel = p ? `Hal. ${Math.min(total, p.page + 1)}/${total}` : `${total} Hal.`;

      const card = document.createElement("article");
      card.className = "comic-card";
      card.innerHTML = `
        <div class="comic-cover-wrap">
          <img src="${comic.cover}" alt="Sampul ${comic.title}" loading="lazy" />
          <div class="card-badges">
            <span class="card-badge">${pageLabel}</span>
            ${comic.isLocal ? '<span class="card-badge local">Lokal</span>' : ""}
          </div>
          <div class="card-hover-cta">Buka Flipbook</div>
        </div>
        <div class="comic-card-body">
          <span class="comic-cat">${comic.category || "Komik"}</span>
          <h3 class="comic-title">${comic.title}</h3>
          <p class="comic-sub">${comic.subtitle || comic.description || ""}</p>
          <div class="comic-card-foot">
            <span>${comic.year || "2026"}</span>
            <button class="card-mini-btn" type="button" data-webtoon="${comic.id}">Scroll HP</button>
          </div>
        </div>
      `;

      card.querySelector(".comic-cover-wrap").addEventListener("click", () => this.openComic(comic));
      card.querySelector(".comic-title").addEventListener("click", () => this.openComic(comic));
      card.querySelector("[data-webtoon]").addEventListener("click", (e) => {
        e.stopPropagation();
        this.openComic(comic, { mode: "webtoon" });
      });

      this.comicGrid.appendChild(card);
    });
  }

  openComic(comic, options = {}) {
    if (!comic.isLocal) {
      const url = new URL(window.location.href);
      url.searchParams.set("comic", comic.id);
      if (options.mode) url.searchParams.set("mode", options.mode);
      history.replaceState(null, "", url.toString());
    }
    this.reader.open(comic, options);
  }

  clearUrlParams() {
    const url = new URL(window.location.href);
    url.searchParams.delete("comic");
    url.searchParams.delete("page");
    url.searchParams.delete("mode");
    history.replaceState(null, "", url.toString());
  }

  handleDeepLink() {
    const params = new URLSearchParams(window.location.search);
    const comicId = params.get("comic");
    if (!comicId) return;

    const comic = this.getAllComics().find((c) => c.id === comicId);
    if (!comic) return;

    const pageParam = params.get("page");
    const modeParam = params.get("mode");
    const startPage = pageParam ? Math.max(0, Number(pageParam) - 1) : null;
    this.reader.open(comic, { startPage, mode: modeParam || null });
  }

  registerServiceWorker() {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("./sw.js").catch(() => {
        // Ignore registration errors in insecure/unsupported contexts
      });
    }
  }

  showToast(message) {
    this.toastEl.textContent = message;
    this.toastEl.hidden = false;
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      this.toastEl.hidden = true;
    }, 2800);
  }
}

window.addEventListener("DOMContentLoaded", () => {
  new PanelFlipApp();
});
