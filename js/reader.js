import { soundEngine } from "./sound.js";

const STORAGE_PROGRESS_KEY = "panelflip_progress_v1";
const STORAGE_BOOKMARKS_KEY = "panelflip_bookmarks_v1";

export function loadAllProgress() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_PROGRESS_KEY) || "{}");
  } catch {
    return {};
  }
}

export function loadBookmarks() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_BOOKMARKS_KEY) || "{}");
  } catch {
    return {};
  }
}

export class ComicReader {
  constructor({ onClose, onProgressChange, showToast }) {
    this.onClose = onClose;
    this.onProgressChange = onProgressChange;
    this.showToast = showToast;

    this.comic = null;
    this.currentPage = 0; // 0-indexed
    this.mode = "flip"; // flip | slide | webtoon | grid
    this.direction = "ltr"; // ltr | rtl
    this.soundEnabled = true;
    this.hudHidden = false;
    this.isAnimating = false;

    // Zoom & Pan state
    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;

    // Pointer / Touch tracking
    this.pointers = new Map();
    this.dragStart = null;
    this.pinchStartDist = 0;
    this.pinchStartZoom = 1;
    this.lastTapTime = 0;
    this.webtoonObserver = null;

    this.cacheDom();
    this.bindEvents();
  }

  cacheDom() {
    this.root = document.getElementById("readerView");
    this.hudTop = document.getElementById("readerHudTop");
    this.hudBottom = document.getElementById("readerHudBottom");
    this.titleEl = document.getElementById("readerTitle");
    this.metaEl = document.getElementById("readerPageMeta");

    this.backBtn = document.getElementById("readerBackBtn");
    this.modeBtns = Array.from(document.querySelectorAll(".mode-btn"));
    this.directionBtn = document.getElementById("directionBtn");
    this.directionLabel = document.getElementById("directionLabel");
    this.soundBtn = document.getElementById("soundBtn");
    this.soundIconOn = document.getElementById("soundIconOn");
    this.soundIconOff = document.getElementById("soundIconOff");
    this.bookmarkBtn = document.getElementById("bookmarkBtn");
    this.shareBtn = document.getElementById("shareComicBtn");
    this.fullscreenBtn = document.getElementById("fullscreenBtn");

    this.stage = document.getElementById("readerStage");
    this.pagedViewport = document.getElementById("pagedViewport");
    this.zoomLayer = document.getElementById("zoomLayer");
    this.bookContainer = document.getElementById("bookContainer");
    this.prevBtn = document.getElementById("prevPageBtn");
    this.nextBtn = document.getElementById("nextPageBtn");

    this.webtoonViewport = document.getElementById("webtoonViewport");
    this.webtoonStrip = document.getElementById("webtoonStrip");
    this.gridViewport = document.getElementById("gridViewport");
    this.thumbsGrid = document.getElementById("thumbsGrid");

    this.zoomControls = document.getElementById("zoomControls");
    this.zoomInBtn = document.getElementById("zoomInBtn");
    this.zoomOutBtn = document.getElementById("zoomOutBtn");
    this.zoomResetBtn = document.getElementById("zoomResetBtn");
    this.zoomPctLabel = document.getElementById("zoomPctLabel");

    this.pageSlider = document.getElementById("pageSlider");
    this.hudPrevBtn = document.getElementById("hudPrevBtn");
    this.hudNextBtn = document.getElementById("hudNextBtn");
    this.hudCounter = document.getElementById("hudPageCounter");
  }

  bindEvents() {
    this.backBtn.addEventListener("click", () => this.close());

    this.modeBtns.forEach((btn) => {
      btn.addEventListener("click", () => this.setMode(btn.dataset.mode));
    });

    this.directionBtn.addEventListener("click", () => {
      this.direction = this.direction === "ltr" ? "rtl" : "ltr";
      this.directionLabel.textContent = this.direction.toUpperCase();
      this.showToast(
        this.direction === "rtl" ? "Arah baca Manga (Kanan → Kiri)" : "Arah baca Standar (Kiri → Kanan)"
      );
      this.renderStage();
    });

    this.soundBtn.addEventListener("click", () => {
      this.soundEnabled = !this.soundEnabled;
      soundEngine.setEnabled(this.soundEnabled);
      this.soundIconOn.hidden = !this.soundEnabled;
      this.soundIconOff.hidden = this.soundEnabled;
      this.showToast(this.soundEnabled ? "Suara balik halaman aktif" : "Suara dimatikan");
    });

    this.bookmarkBtn.addEventListener("click", () => this.toggleBookmark());
    this.shareBtn.addEventListener("click", () => this.shareCurrentComic());
    this.fullscreenBtn.addEventListener("click", () => this.toggleFullscreen());

    this.prevBtn.addEventListener("click", () => this.step(-1));
    this.nextBtn.addEventListener("click", () => this.step(1));
    this.hudPrevBtn.addEventListener("click", () => this.step(-1));
    this.hudNextBtn.addEventListener("click", () => this.step(1));

    this.pageSlider.addEventListener("input", (e) => {
      const targetIdx = Math.max(0, Number(e.target.value) - 1);
      this.goToPage(targetIdx, false);
    });

    // Zoom buttons
    this.zoomInBtn.addEventListener("click", () => this.setZoom(this.zoom + 0.35));
    this.zoomOutBtn.addEventListener("click", () => this.setZoom(this.zoom - 0.35));
    this.zoomResetBtn.addEventListener("click", () => this.resetZoom());

    // Wheel zoom (Ctrl+Wheel or trackpad pinch)
    this.pagedViewport.addEventListener(
      "wheel",
      (e) => {
        if (e.ctrlKey || Math.abs(e.deltaY) > 0 && this.zoom > 1.02) {
          e.preventDefault();
          const delta = e.deltaY < 0 ? 0.2 : -0.2;
          this.setZoom(this.zoom + delta);
        }
      },
      { passive: false }
    );

    // Unified Pointer Events for Touch Swipe, Pinch-to-Zoom, Pan, and Tap Zones
    this.pagedViewport.addEventListener("pointerdown", (e) => this.handlePointerDown(e));
    this.pagedViewport.addEventListener("pointermove", (e) => this.handlePointerMove(e));
    this.pagedViewport.addEventListener("pointerup", (e) => this.handlePointerUp(e));
    this.pagedViewport.addEventListener("pointercancel", (e) => this.handlePointerUp(e));

    // Webtoon tap to toggle HUD
    this.webtoonViewport.addEventListener("click", (e) => {
      if (e.target.closest("button")) return;
      this.toggleHud();
    });

    // Resize adaptive spread check
    window.addEventListener("resize", () => {
      if (!this.root.hidden && (this.mode === "flip" || this.mode === "slide")) {
        this.renderPagedView();
      }
    });

    // Keyboard shortcuts
    window.addEventListener("keydown", (e) => {
      if (this.root.hidden) return;
      if (e.key === "Escape") {
        if (this.zoom > 1.02) {
          this.resetZoom();
        } else {
          this.close();
        }
      } else if (e.key === "ArrowRight") {
        this.step(this.direction === "rtl" ? -1 : 1);
      } else if (e.key === "ArrowLeft") {
        this.step(this.direction === "rtl" ? 1 : -1);
      } else if (e.key === " ") {
        if (this.mode !== "webtoon") {
          e.preventDefault();
          this.step(1);
        }
      } else if (e.key === "Home") {
        this.goToPage(0, false);
      } else if (e.key === "End") {
        this.goToPage(this.comic.pages.length - 1, false);
      } else if (e.key === "+" || e.key === "=") {
        this.setZoom(this.zoom + 0.35);
      } else if (e.key === "-") {
        this.setZoom(this.zoom - 0.35);
      } else if (e.key === "0") {
        this.resetZoom();
      } else if (e.key.toLowerCase() === "f") {
        this.toggleFullscreen();
      }
    });
  }

  open(comic, { startPage = null, mode = null } = {}) {
    this.comic = comic;
    const allProgress = loadAllProgress();
    const saved = allProgress[comic.id];

    const defaultMobileMode = window.innerWidth < 680 ? "flip" : comic.defaultMode || "flip";
    this.mode = mode || saved?.mode || defaultMobileMode;
    this.direction = comic.direction || "ltr";
    this.directionLabel.textContent = this.direction.toUpperCase();

    const maxIdx = Math.max(0, comic.pages.length - 1);
    const initialIdx =
      startPage !== null
        ? Math.min(maxIdx, Math.max(0, startPage))
        : Math.min(maxIdx, Math.max(0, saved?.page || 0));

    this.currentPage = initialIdx;
    this.hudHidden = false;
    this.updateHudVisibility();
    this.resetZoom();

    this.titleEl.textContent = comic.title;
    this.pageSlider.max = String(comic.pages.length);
    this.root.hidden = false;
    document.body.style.overflow = "hidden";

    this.setMode(this.mode, true);
  }

  close() {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
    this.cleanupWebtoonObserver();
    this.root.hidden = true;
    document.body.style.overflow = "";
    this.comic = null;
    if (this.onClose) this.onClose();
  }

  isTwoPageSpread() {
    if (this.mode !== "flip") return false;
    return window.innerWidth >= 840 && window.innerWidth > window.innerHeight * 0.95;
  }

  setMode(newMode, forceRender = false) {
    if (!this.comic) return;
    if (this.mode === newMode && !forceRender) return;

    this.mode = newMode;
    this.modeBtns.forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.mode === newMode);
    });

    this.resetZoom();
    this.cleanupWebtoonObserver();

    this.pagedViewport.hidden = newMode !== "flip" && newMode !== "slide";
    this.webtoonViewport.hidden = newMode !== "webtoon";
    this.gridViewport.hidden = newMode !== "grid";
    this.zoomControls.hidden = newMode === "webtoon" || newMode === "grid";

    this.renderStage();
    this.saveProgress();
  }

  renderStage() {
    if (!this.comic) return;
    if (this.mode === "flip" || this.mode === "slide") {
      this.renderPagedView();
    } else if (this.mode === "webtoon") {
      this.renderWebtoonView();
    } else if (this.mode === "grid") {
      this.renderGridView();
    }
    this.updateMetaAndControls();
    this.preloadNearbyPages();
  }

  getVisibleIndices(pageIdx = this.currentPage) {
    const total = this.comic.pages.length;
    if (!this.isTwoPageSpread() || pageIdx === 0) {
      return [pageIdx];
    }
    const leftIdx = pageIdx % 2 === 1 ? pageIdx : pageIdx - 1;
    const rightIdx = leftIdx + 1 < total ? leftIdx + 1 : null;
    return rightIdx !== null ? [leftIdx, rightIdx] : [leftIdx];
  }

  renderPagedView() {
    const indices = this.getVisibleIndices();
    const isSingle = indices.length === 1;
    this.bookContainer.classList.toggle("single-mode", isSingle);

    if (isSingle) {
      const page = this.comic.pages[indices[0]];
      this.bookContainer.innerHTML = `
        <div class="book-spread">
          <div class="page-slot">
            <img src="${page.src}" alt="${page.label || "Halaman"}" draggable="false" />
          </div>
        </div>
      `;
    } else {
      const [firstIdx, secondIdx] = indices;
      const leftIdx = this.direction === "rtl" ? secondIdx : firstIdx;
      const rightIdx = this.direction === "rtl" ? firstIdx : secondIdx;

      const leftPage = this.comic.pages[leftIdx];
      const rightPage = this.comic.pages[rightIdx];

      this.bookContainer.innerHTML = `
        <div class="book-spread">
          <div class="page-slot left-slot">
            <img src="${leftPage.src}" alt="${leftPage.label || "Halaman"}" draggable="false" />
          </div>
          <div class="page-slot right-slot">
            <img src="${rightPage.src}" alt="${rightPage.label || "Halaman"}" draggable="false" />
          </div>
        </div>
      `;
    }
  }

  renderWebtoonView() {
    this.webtoonStrip.innerHTML = this.comic.pages
      .map(
        (page, idx) => `
        <div class="webtoon-page" data-page-idx="${idx}">
          <img src="${page.src}" alt="${page.label || `Halaman ${idx + 1}`}" loading="${idx < 3 ? "eager" : "lazy"}" />
          <span class="webtoon-page-tag">${idx + 1} / ${this.comic.pages.length}</span>
        </div>
      `
      )
      .join("");

    // Scroll to active page
    const targetEl = this.webtoonStrip.querySelector(`[data-page-idx="${this.currentPage}"]`);
    if (targetEl) {
      requestAnimationFrame(() => targetEl.scrollIntoView({ behavior: "auto", block: "start" }));
    }

    this.webtoonObserver = new IntersectionObserver(
      (entries) => {
        let bestEntry = null;
        for (const entry of entries) {
          if (entry.isIntersecting) {
            if (!bestEntry || entry.intersectionRatio > bestEntry.intersectionRatio) {
              bestEntry = entry;
            }
          }
        }
        if (bestEntry) {
          const idx = Number(bestEntry.target.dataset.pageIdx);
          if (idx !== this.currentPage) {
            this.currentPage = idx;
            this.updateMetaAndControls();
            this.saveProgress();
          }
        }
      },
      { root: this.webtoonViewport, threshold: [0.25, 0.55] }
    );

    this.webtoonStrip.querySelectorAll(".webtoon-page").forEach((el) => {
      this.webtoonObserver.observe(el);
    });
  }

  cleanupWebtoonObserver() {
    if (this.webtoonObserver) {
      this.webtoonObserver.disconnect();
      this.webtoonObserver = null;
    }
  }

  renderGridView() {
    const bookmarks = loadBookmarks()[this.comic.id] || [];
    this.thumbsGrid.innerHTML = this.comic.pages
      .map(
        (page, idx) => `
        <button class="thumb-item ${idx === this.currentPage ? "current" : ""}" data-jump="${idx}">
          <img src="${page.src}" alt="${page.label || `Hal. ${idx + 1}`}" loading="lazy" />
          <div class="thumb-caption">
            <span>Hal. ${idx + 1}</span>
            <span>${bookmarks.includes(idx) ? "🔖" : ""}</span>
          </div>
        </button>
      `
      )
      .join("");

    this.thumbsGrid.querySelectorAll(".thumb-item").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.jump);
        this.currentPage = idx;
        this.setMode("flip", true);
      });
    });
  }

  step(delta) {
    if (!this.comic) return;
    const total = this.comic.pages.length;
    if (this.mode === "webtoon") {
      this.goToPage(Math.min(total - 1, Math.max(0, this.currentPage + delta)), false);
      return;
    }

    let target = this.currentPage;
    if (this.isTwoPageSpread()) {
      if (delta > 0) {
        target = this.currentPage === 0 ? 1 : this.currentPage + 2;
        if (target % 2 === 0 && target > 0) target -= 1;
      } else {
        if (this.currentPage <= 1) target = 0;
        else target = (this.currentPage % 2 === 1 ? this.currentPage : this.currentPage - 1) - 2;
      }
    } else {
      target = this.currentPage + delta;
    }

    target = Math.min(total - 1, Math.max(0, target));
    if (target === this.currentPage) return;

    this.goToPage(target, this.mode === "flip");
  }

  goToPage(targetIdx, animateFlip = true) {
    if (!this.comic) return;
    const total = this.comic.pages.length;
    const clamped = Math.min(total - 1, Math.max(0, targetIdx));
    if (clamped === this.currentPage && this.mode !== "webtoon") return;

    const prevIdx = this.currentPage;
    const isForward = clamped > prevIdx;
    this.resetZoom();

    if (this.mode === "webtoon") {
      this.currentPage = clamped;
      const el = this.webtoonStrip.querySelector(`[data-page-idx="${clamped}"]`);
      if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
      this.updateMetaAndControls();
      this.saveProgress();
      return;
    }

    if (animateFlip && this.mode === "flip" && !this.isAnimating) {
      this.animateBookFlip(prevIdx, clamped, isForward);
    } else {
      this.currentPage = clamped;
      soundEngine.playFlip();
      this.renderPagedView();
      this.updateMetaAndControls();
      this.saveProgress();
      this.preloadNearbyPages();
    }
  }

  animateBookFlip(fromIdx, toIdx, isForward) {
    this.isAnimating = true;
    soundEngine.playFlip();

    const twoPage = this.isTwoPageSpread();
    const fromVisible = this.getVisibleIndices(fromIdx);
    const frontPage = this.comic.pages[isForward ? fromVisible[fromVisible.length - 1] : fromVisible[0]];
    const backPage = this.comic.pages[toIdx];

    const leaf = document.createElement("div");
    const flipDirClass =
      this.direction === "rtl"
        ? isForward
          ? "from-left"
          : "from-right"
        : isForward
        ? "from-right"
        : "from-left";

    leaf.className = `flip-leaf ${twoPage ? "" : "single-leaf"} ${flipDirClass}`;
    leaf.innerHTML = `
      <div class="leaf-face front">
        <img src="${frontPage.src}" alt="" />
      </div>
      <div class="leaf-face back">
        <img src="${backPage.src}" alt="" />
      </div>
    `;

    this.currentPage = toIdx;
    this.renderPagedView();
    const spread = this.bookContainer.querySelector(".book-spread");
    if (spread) spread.appendChild(leaf);

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        leaf.classList.add("flipped");
      });
    });

    setTimeout(() => {
      leaf.remove();
      this.isAnimating = false;
      this.updateMetaAndControls();
      this.saveProgress();
      this.preloadNearbyPages();
    }, 520);
  }

  updateMetaAndControls() {
    if (!this.comic) return;
    const total = this.comic.pages.length;
    const visible = this.getVisibleIndices();
    const pageObj = this.comic.pages[this.currentPage];

    const labelStr =
      visible.length === 2
        ? `Hal. ${visible[0] + 1}–${visible[1] + 1} / ${total}`
        : `Hal. ${this.currentPage + 1} / ${total}${pageObj?.label ? ` • ${pageObj.label}` : ""}`;

    this.metaEl.textContent = labelStr;
    this.hudCounter.textContent = `${this.currentPage + 1} / ${total}`;
    this.pageSlider.value = String(this.currentPage + 1);

    const isAtStart = this.currentPage === 0;
    const isAtEnd = visible[visible.length - 1] >= total - 1;
    this.prevBtn.disabled = this.direction === "rtl" ? isAtEnd : isAtStart;
    this.nextBtn.disabled = this.direction === "rtl" ? isAtStart : isAtEnd;

    const bookmarks = loadBookmarks()[this.comic.id] || [];
    this.bookmarkBtn.classList.toggle("active", bookmarks.includes(this.currentPage));
  }

  preloadNearbyPages() {
    if (!this.comic) return;
    const candidates = [this.currentPage - 1, this.currentPage + 1, this.currentPage + 2];
    for (const idx of candidates) {
      const p = this.comic.pages[idx];
      if (p) {
        const img = new Image();
        img.src = p.src;
      }
    }
  }

  /* ================= Zoom & Touch Gesture Engine ================= */

  setZoom(nextZoom) {
    this.zoom = Math.min(3, Math.max(1, Number(nextZoom.toFixed(2))));
    if (this.zoom <= 1.02) {
      this.zoom = 1;
      this.panX = 0;
      this.panY = 0;
    }
    this.applyZoomTransform();
  }

  resetZoom() {
    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;
    this.applyZoomTransform();
  }

  applyZoomTransform() {
    this.zoomLayer.style.transform = `translate3d(${this.panX}px, ${this.panY}px, 0) scale(${this.zoom})`;
    this.zoomPctLabel.textContent = `${Math.round(this.zoom * 100)}%`;
    this.zoomResetBtn.hidden = this.zoom <= 1.02;
  }

  handlePointerDown(e) {
    if (e.target.closest("button")) return;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (this.pointers.size === 2) {
      const [p1, p2] = Array.from(this.pointers.values());
      this.pinchStartDist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      this.pinchStartZoom = this.zoom;
      this.dragStart = null;
      return;
    }

    if (this.pointers.size === 1) {
      this.dragStart = {
        x: e.clientX,
        y: e.clientY,
        panX: this.panX,
        panY: this.panY,
        moved: false,
        time: Date.now()
      };
    }
  }

  handlePointerMove(e) {
    if (!this.pointers.has(e.pointerId)) return;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (this.pointers.size === 2 && this.pinchStartDist > 0) {
      const [p1, p2] = Array.from(this.pointers.values());
      const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      const scale = dist / this.pinchStartDist;
      this.setZoom(this.pinchStartZoom * scale);
      return;
    }

    if (this.pointers.size === 1 && this.dragStart) {
      const dx = e.clientX - this.dragStart.x;
      const dy = e.clientY - this.dragStart.y;
      if (Math.hypot(dx, dy) > 8) {
        this.dragStart.moved = true;
      }

      if (this.zoom > 1.02) {
        const limitX = (this.pagedViewport.clientWidth * (this.zoom - 1)) / 2;
        const limitY = (this.pagedViewport.clientHeight * (this.zoom - 1)) / 2;
        this.panX = Math.max(-limitX, Math.min(limitX, this.dragStart.panX + dx));
        this.panY = Math.max(-limitY, Math.min(limitY, this.dragStart.panY + dy));
        this.applyZoomTransform();
      }
    }
  }

  handlePointerUp(e) {
    const wasSingle = this.pointers.size === 1;
    const start = this.dragStart;
    this.pointers.delete(e.pointerId);

    if (this.pointers.size < 2) {
      this.pinchStartDist = 0;
    }

    if (!wasSingle || !start) return;
    this.dragStart = null;

    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;

    // Smart Zoom Lock: swipe only flips pages when NOT zoomed in!
    if (this.zoom <= 1.02 && Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      const delta = dx < 0 ? 1 : -1;
      this.step(this.direction === "rtl" ? -delta : delta);
      return;
    }

    // Tap detection (minimal movement)
    if (!start.moved && Date.now() - start.time < 300) {
      const now = Date.now();
      if (now - this.lastTapTime < 260) {
        // Double tap toggles 2x zoom!
        this.lastTapTime = 0;
        this.setZoom(this.zoom > 1.1 ? 1 : 2);
        return;
      }
      this.lastTapTime = now;

      // Single tap zones after slight double-tap window
      const rect = this.pagedViewport.getBoundingClientRect();
      const relX = (e.clientX - rect.left) / rect.width;
      setTimeout(() => {
        if (this.lastTapTime !== now || this.root.hidden) return;
        if (this.zoom <= 1.02 && relX < 0.24) {
          this.step(this.direction === "rtl" ? 1 : -1);
        } else if (this.zoom <= 1.02 && relX > 0.76) {
          this.step(this.direction === "rtl" ? -1 : 1);
        } else {
          this.toggleHud();
        }
      }, 220);
    }
  }

  toggleHud() {
    this.hudHidden = !this.hudHidden;
    this.updateHudVisibility();
  }

  updateHudVisibility() {
    this.hudTop.classList.toggle("hud-hidden", this.hudHidden);
    this.hudBottom.classList.toggle("hud-hidden", this.hudHidden);
  }

  toggleBookmark() {
    if (!this.comic) return;
    const all = loadBookmarks();
    const list = new Set(all[this.comic.id] || []);
    if (list.has(this.currentPage)) {
      list.delete(this.currentPage);
      this.showToast("Bookmark halaman dihapus");
    } else {
      list.add(this.currentPage);
      this.showToast(`Halaman ${this.currentPage + 1} ditandai`);
    }
    all[this.comic.id] = Array.from(list).sort((a, b) => a - b);
    localStorage.setItem(STORAGE_BOOKMARKS_KEY, JSON.stringify(all));
    this.updateMetaAndControls();
  }

  async shareCurrentComic() {
    if (!this.comic) return;
    if (this.comic.isLocal) {
      this.showToast("File lokal hanya ada di perangkat ini. Upload ke GitHub agar bisa dibagikan.");
      return;
    }

    const url = new URL(window.location.href);
    url.searchParams.set("comic", this.comic.id);
    url.searchParams.set("page", String(this.currentPage + 1));
    url.searchParams.set("mode", this.mode);

    const shareUrl = url.toString();
    if (window.AndroidBridge?.shareText) {
      window.AndroidBridge.shareText(this.comic.title, `Baca komik "${this.comic.title}" bebas iklan di PanelFlip!`);
      return;
    }

    if (navigator.share) {
      try {
        await navigator.share({
          title: this.comic.title,
          text: `Baca komik "${this.comic.title}" bebas iklan di PanelFlip!`,
          url: shareUrl
        });
        return;
      } catch {
        // Fallback to clipboard
      }
    }

    try {
      await navigator.clipboard.writeText(shareUrl);
      this.showToast("Link komik disalin ke clipboard!");
    } catch {
      this.showToast("Salin URL di bilah alamat untuk membagikan komik.");
    }
  }

  toggleFullscreen() {
    if (!document.fullscreenElement) {
      this.root.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }

  saveProgress() {
    if (!this.comic || this.comic.isLocal) return;
    const all = loadAllProgress();
    all[this.comic.id] = {
      page: this.currentPage,
      mode: this.mode,
      updatedAt: Date.now()
    };
    localStorage.setItem(STORAGE_PROGRESS_KEY, JSON.stringify(all));
    if (this.onProgressChange) this.onProgressChange();
  }
}
