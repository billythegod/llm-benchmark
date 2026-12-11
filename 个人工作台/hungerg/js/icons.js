(function () {
  /* 图标：线性 SVG，避免外部字体与图标库依赖 */
  const PATHS = {
    grid: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
    sun: "M12 7a5 5 0 100 10 5 5 0 000-10zM12 1v2M12 21v2M4.2 4.2l1.5 1.5M18.3 18.3l1.5 1.5M1 12h2M21 12h2M4.2 19.8l1.5-1.5M18.3 5.7l1.5-1.5",
    tray: "M3 13h4l1.5 3h7L17 13h4M3 13V5h18v8M8 8h8",
    arrow: "M5 12h13M13 7l5 5-5 5",
    clock: "M12 7v5l3 2M12 3a9 9 0 100 18 9 9 0 000-18z",
    cloud: "M7 18h10a4 4 0 000-8 6 6 0 00-11 2 3.5 3.5 0 001 6z",
    columns: "M4 4h5v16H4zM10 4h4v16h-4zM15 4h5v11h-5z",
    star: "M12 3.5l2.6 5.4 5.9.8-4.3 4.2 1 5.9-5.2-2.8-5.2 2.8 1-5.9L3.5 9.7l5.9-.8z",
    check: "M4.5 12.5l5 5 10-11",
    search: "M10.5 3a7.5 7.5 0 100 15 7.5 7.5 0 000-15zM16 16l4.5 4.5",
    book: "M5 4h9a3 3 0 013 3v13H8a3 3 0 01-3-3zM5 4v13a3 3 0 003 3M17 20a3 3 0 003-3V4h-6",
    box: "M4 8h16v12H4zM2 4h20v4H2zM9 12h6",
    gear: "M12 8.5a3.5 3.5 0 100 7 3.5 3.5 0 000-7zM12 2v2.5M12 19.5V22M4.2 4.2l1.8 1.8M18 18l1.8 1.8M2 12h2.5M19.5 12H22M4.2 19.8L6 18M18 6l1.8-1.8",
    plus: "M12 5v14M5 12h14",
    x: "M6 6l12 12M18 6L6 18",
    dots: "M6 12h.01M12 12h.01M18 12h.01",
    trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6",
    pencil: "M4 20h4L20 8l-4-4L4 16zM14 6l4 4",
    eye: "M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6zM12 9.5a2.5 2.5 0 100 5 2.5 2.5 0 000-5z",
    split: "M4 4h16v16H4zM12 4v16",
    tag: "M11 3H4v7l10 10 7-7zM7.5 7.5h.01",
    flag: "M6 3v18M6 4h12l-2.5 4L18 12H6",
    history: "M3.5 12a8.5 8.5 0 108.5-8.5A8.4 8.4 0 005 7M5 3v4h4M12 8v4.5l3 1.8",
    download: "M12 4v11M7 11l5 5 5-5M4 20h16",
    upload: "M12 20V9M7 13l5-5 5 5M4 4h16",
    db: "M12 3c4.4 0 8 1.3 8 3s-3.6 3-8 3-8-1.3-8-3 3.6-3 8-3zM4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6",
    repeat: "M4 9a5 5 0 015-5h8l-2.5-2.5M20 15a5 5 0 01-5 5H7l2.5 2.5",
    calendar: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
    bolt: "M13 2L4 14h7l-1 8 9-12h-7z",
  };

  function icon(name, size = 16) {
    const d = PATHS[name] ?? PATHS.dots;
    return `<svg class="svg-ico" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none"
      stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"
      aria-hidden="true"><path d="${d}"/></svg>`;
  }

  /** Hydrate `<i data-ico="name">` placeholders, keeping any extra classes. */
  function hydrateIcons(root = document) {
    root.querySelectorAll("[data-ico]").forEach((el) => {
      const extra = [...el.classList].filter((c) => c !== "svg-ico").join(" ");
      const svg = document.createElement("div");
      svg.innerHTML = icon(el.dataset.ico, Number(el.dataset.size) || 16);
      const node = svg.firstElementChild;
      if (extra) node.setAttribute("class", `svg-ico ${extra}`);
      el.replaceWith(node);
    });
  }
  window.Icons = { icon, hydrate: hydrateIcons, names: Object.keys(PATHS) };

})();
