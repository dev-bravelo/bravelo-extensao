// Collects the images a page shows (for example a feed grid) and packs them into a ZIP inside the page, so
// everything is saved with one click. Validated 2026-12-02 with about 60 images (15 MB). See
// lists-and-downloads.md for the why. Two blocks to paste into separate `bsk_interact evaluate` calls
// (always with `contextId` and an `expect` on a stable element such as `main`).
//
//   1. COLLECTOR: run once, then scroll with real wheel input (`wheel`, target = list container). Items that
//      leave the DOM stay in `window.__fm`.
//   2. PACKER: fetches each collected image, builds a stored ZIP, and adds the link #__zipdl in a corner.
//      Then `bsk_session sync`, `bsk_interact click` on `#__zipdl`, and fetch the file from the downloads
//      folder (it may be a `.tmp` with the exact blob size; copy it with a .zip name).
// Adapt the selector `main a[href*="/p/"], main a[href*="/reel/"]` and `cod` (file name from the link) to the site.
// It reads no cookie or token: only the image addresses the page already shows.

// ---- COLLECTOR (run once; then scroll the page) ----
(() => {
  window.__fm = window.__fm || new Map();
  const grab = () =>
    document.querySelectorAll('main a[href*="/p/"], main a[href*="/reel/"]').forEach((a) => {
      const h = a.getAttribute("href");
      const i = a.querySelector("img");
      const cur = window.__fm.get(h);
      if (!cur || (!cur.src && i))
        window.__fm.set(h, {
          href: h,
          alt: i ? i.getAttribute("alt") : null,
          src: i ? i.currentSrc || i.src : null,
        });
    });
  grab();
  if (!window.__fmObs) {
    window.__fmObs = new MutationObserver(grab);
    window.__fmObs.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["src"],
    });
  }
  return { guardados: window.__fm.size };
})()(
  // ---- PACKER (run after scrolling; filter `itens` to pack only a subset) ----
  async () => {
    const crcT = new Uint32Array(256).map((_, n) => {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      return c >>> 0;
    });
    const crc32 = (b) => {
      let c = 0xffffffff;
      for (let i = 0; i < b.length; i++) c = crcT[(c ^ b[i]) & 255] ^ (c >>> 8);
      return (c ^ 0xffffffff) >>> 0;
    };
    const enc = new TextEncoder();
    const cod = (h) => (h.match(/\/(?:p|reel)\/([^\/?]+)/) || [])[1] || h.replace(/\W+/g, "_");
    const itens = [...window.__fm.values()].filter((x) => x.src);
    const files = [],
      falhas = [];
    let idx = 0;
    const worker = async () => {
      while (idx < itens.length) {
        const it = itens[idx++];
        try {
          const r = await fetch(it.src);
          if (!r.ok) throw new Error("http " + r.status);
          files.push({ name: cod(it.href) + ".jpg", data: new Uint8Array(await r.arrayBuffer()) });
        } catch (e) {
          falhas.push([it.href, String(e)]);
        }
      }
    };
    await Promise.all([worker(), worker(), worker(), worker(), worker()]);
    const u16 = (v) => {
      const a = new Uint8Array(2);
      new DataView(a.buffer).setUint16(0, v, true);
      return a;
    };
    const u32 = (v) => {
      const a = new Uint8Array(4);
      new DataView(a.buffer).setUint32(0, v >>> 0, true);
      return a;
    };
    const parts = [],
      cds = [];
    let off = 0;
    for (const f of files) {
      const nm = enc.encode(f.name),
        crc = crc32(f.data);
      const head = [
        u32(0x04034b50),
        u16(20),
        u16(0),
        u16(0),
        u16(0),
        u16(0x21),
        u32(crc),
        u32(f.data.length),
        u32(f.data.length),
        u16(nm.length),
        u16(0),
        nm,
      ];
      const hlen = head.reduce((s, x) => s + x.length, 0);
      head.forEach((x) => parts.push(x));
      parts.push(f.data);
      cds.push([
        u32(0x02014b50),
        u16(20),
        u16(20),
        u16(0),
        u16(0),
        u16(0),
        u16(0x21),
        u32(crc),
        u32(f.data.length),
        u32(f.data.length),
        u16(nm.length),
        u16(0),
        u16(0),
        u16(0),
        u16(0),
        u32(0),
        u32(off),
        nm,
      ]);
      off += hlen + f.data.length;
    }
    let cdLen = 0;
    for (const cd of cds) {
      cd.forEach((x) => parts.push(x));
      cdLen += cd.reduce((s, x) => s + x.length, 0);
    }
    [
      u32(0x06054b50),
      u16(0),
      u16(0),
      u16(files.length),
      u16(files.length),
      u32(cdLen),
      u32(off),
      u16(0),
    ].forEach((x) => parts.push(x));
    const blob = new Blob(parts, { type: "application/zip" });
    const old = document.getElementById("__zipdl");
    if (old) old.remove();
    const a = document.createElement("a");
    a.id = "__zipdl";
    a.href = URL.createObjectURL(blob);
    a.download = "imagens.zip";
    a.textContent = "baixar zip";
    a.style.cssText =
      "position:fixed;top:8px;left:8px;z-index:2147483647;background:#fff;color:#000;padding:8px;border:1px solid #000";
    document.body.appendChild(a);
    return { arquivos: files.length, falhas, bytes: blob.size };
  },
)();
