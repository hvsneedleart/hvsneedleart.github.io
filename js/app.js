/* HV's Needle Art storefront. Catalogue = data/products.json (synced from Shopier).
   Payment happens on Shopier's secure checkout; this site never touches card data. */
(() => {
  "use strict";
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const app = $("#app");
  const IG_DM = "https://ig.me/m/hvsneedleart";

  let DB = null;               // {categories, collections, products}
  let IMGN = {};               // product id -> local image count
  // customer reviews (Google Sheet + Apps Script web app; only approved ones are served)
  const REV = { api: "", list: [], loaded: false };
  const state = {
    cart: load("hvs_cart", []),   // [{pid, vid, qty, note}]
    fav: load("hvs_fav", []),     // [pid]
  };

  function load(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }
  function save() {
    localStorage.setItem("hvs_cart", JSON.stringify(state.cart));
    localStorage.setItem("hvs_fav", JSON.stringify(state.fav));
    badges();
  }
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const tl = n => n.toLocaleString("tr-TR") + " TL";
  const trLower = s => s.toLocaleLowerCase("tr-TR");
  const norm = s => trLower(s).normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ı/g, "i");

  /* ---------- product helpers ---------- */
  const byId = id => DB.products.find(p => p.id === id);
  const bySlug = s => DB.products.find(p => p.slug === s);
  const catName = id => (DB.categories.find(c => c.id === id) || DB.collections.find(c => c.id === id) || {}).name || "";
  function imgs(p, small) {
    const n = IMGN[p.id] || 0;
    const local = Array.from({ length: n }, (_, i) => `img/p/${p.slug}/${i + 1}${small ? "_s" : ""}.webp`);
    return local.length ? local : p.shopier_images;
  }
  const inStock = p => p.stock > 0 && (!p.variants.length || p.variants.some(v => v.stock > 0));
  const variant = (p, vid) => p.variants.find(v => String(v.id) === String(vid));

  // "15x20 cm Gri Kahve" -> {size:"15x20 cm", color:"Gri Kahve"}; "M" -> {size:"M", color:null}
  function splitVar(name) {
    const m = name.match(/^(\d+\s*x\s*\d+\s*cm)\s*(.*)$/i);
    return m ? { size: m[1].replace(/\s+/g, " "), color: m[2] || null } : { size: name, color: null };
  }
  const SW = {
    "Pembe": "#eab9c3", "Gri": "#a5a3a1", "Beyaz": "#ffffff", "Bej": "#dcc7a8", "Mavi": "#95b6d8",
    "Gri Kahve": "#7d6c60", "Yeşil": "#7e9c80",
    "Siyah Altın": "linear-gradient(135deg,#1c1a18 55%,#c29a45 56%)",
    "Yeşil Altın": "linear-gradient(135deg,#2f4a36 55%,#c29a45 56%)",
  };
  const swatch = c => `<i style="background:${SW[c] || "#ccc"}"></i>`;

  function priceHtml(p) {
    return p.price === p.price_max ? tl(p.price) : `${tl(p.price)}<small>'den başlayan</small>`;
  }

  /* ---------- UI bits ---------- */
  function badges() {
    const c = state.cart.reduce((a, l) => a + l.qty, 0);
    for (const id of ["cartCount", "cartCount2"]) { const b = $("#" + id); b.textContent = c; b.hidden = !c; }
    const f = $("#favCount"); f.textContent = state.fav.length; f.hidden = !state.fav.length;
  }
  let toastT;
  function toast(html) {
    const t = $("#toast"); t.innerHTML = html; t.classList.add("show");
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("show"), 3800);
  }
  function toggleFav(pid) {
    const i = state.fav.indexOf(pid);
    if (i >= 0) state.fav.splice(i, 1); else state.fav.push(pid);
    save();
    $$(`[data-fav="${pid}"]`).forEach(b => b.classList.toggle("on", state.fav.includes(pid)));
    toast(i >= 0 ? "Favorilerden çıkarıldı" : `Favorilere eklendi <a href="#/favoriler">Favorilerim</a>`);
  }
  const heart = `<svg viewBox="0 0 24 24"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/></svg>`;
  const chevL = `<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>`;
  const chevR = `<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>`;

  function card(p) {
    const im = imgs(p, true);
    const tags = [];
    if (p.is_new) tags.push(`<span class="tag new">Yeni</span>`);
    if (!inStock(p)) tags.push(`<span class="tag out">Tükendi</span>`);
    else if (p.stock <= 2) tags.push(`<span class="tag low">Son ${p.stock} adet</span>`);
    let opts = "";
    if (p.variants.length) {
      const sp = p.variants.map(v => splitVar(v.name));
      const colors = [...new Set(sp.map(s => s.color).filter(Boolean))];
      const sizes = [...new Set(sp.map(s => s.size))];
      opts = colors.length
        ? `<div class="swatches">${colors.slice(0, 6).map(swatch).join("")}<span class="c-opts">&nbsp;${sizes.length} ölçü</span></div>`
        : `<div class="c-opts">${sizes.join(" · ")}</div>`;
    }
    return `<article class="card">
      <a class="c-img" href="#/u/${p.slug}" aria-label="${esc(p.name)}">
        <img src="${im[0]}" alt="${esc(p.name)}" loading="lazy">
        ${im[1] ? `<img class="alt" src="${im[1]}" alt="" loading="lazy">` : ""}
      </a>
      <div class="tags">${tags.join("")}</div>
      <button class="fav ${state.fav.includes(p.id) ? "on" : ""}" data-fav="${p.id}" aria-label="Favorilere ekle">${heart}</button>
      <a class="btn light quick" href="#/u/${p.slug}">Seçenekleri gör</a>
      <a class="c-body" href="#/u/${p.slug}">
        <div class="c-name">${esc(p.name)}</div>
        ${opts}
        ${ratingLine(p.id, true)}
        <div class="c-price">${priceHtml(p)}</div>
      </a>
    </article>`;
  }

  function rail(list) {
    return `<div class="rail-wrap"><button class="rail-btn prev" aria-label="Önceki">${chevL}</button>
      <div class="rail">${list.map(card).join("")}</div>
      <button class="rail-btn next" aria-label="Sonraki">${chevR}</button></div>`;
  }

  /* ---------- navigation ---------- */
  const NAV = () => [
    { href: "#/k/yilbasi", label: "Yılbaşı", hot: true },
    { href: "#/k/tablo", label: "Nakış Tablolar" },
    { href: "#/k/sweatshirt", label: "Sweatshirt" },
    { href: "#/k/tisort", label: "Tişört" },
    { href: "#/k/bebek", label: "Bebek" },
    { href: "#/k/kisiye-ozel", label: "Kişiye Özel" },
    { href: "#/k/tum", label: "Tüm Ürünler" },
  ];
  const navImg = { yilbasi: "yilbasi", tablo: "tablo", sweatshirt: "sweatshirt", tisort: "tisort", bebek: "bebek", "kisiye-ozel": "aile", tum: "kediler" };
  function buildNav() {
    $("#mainnav").innerHTML = NAV().map(n => `<a href="${n.href}" class="${n.hot ? "hot" : ""}">${n.label}</a>`).join("");
    $("#drawerNav").innerHTML = NAV().map(n => {
      const k = n.href.split("/").pop();
      return `<a href="${n.href}"><img src="img/h/${navImg[k]}_s.webp" alt="">${n.label}</a>`;
    }).join("") + `
      <a href="#/favoriler"><span class="sub">Favorilerim</span></a>
      <a href="#/sayfa/siparis"><span class="sub">Nasıl sipariş verilir?</span></a>
      <a href="#/sayfa/sss"><span class="sub">Sıkça sorulan sorular</span></a>
      <a href="#/sayfa/hakkinda"><span class="sub">Hakkımızda</span></a>
      <a href="https://www.instagram.com/hvsneedleart/" target="_blank" rel="noopener"><span class="sub">Instagram @hvsneedleart</span></a>`;
    $("#footCats").innerHTML = NAV().map(n => `<li><a href="${n.href}">${n.label}</a></li>`).join("");
  }
  function markNav(hash) {
    $$(".mainnav a").forEach(a => a.classList.toggle("on", hash.startsWith(a.getAttribute("href"))));
    const tab = hash === "#/" || hash === "" ? "home" : hash.startsWith("#/sepet") ? "cart" : hash.startsWith("#/favoriler") ? "fav" : hash.startsWith("#/k") || hash.startsWith("#/kategoriler") ? "cats" : "";
    $$(".tabbar a").forEach(a => a.classList.toggle("on", a.dataset.tab === tab));
  }

  /* ---------- pages ---------- */
  function home() {
    const P = DB.products;
    const yilbasi = P.filter(p => p.collections.includes("yilbasi"));
    const tablo = P.filter(p => p.category === "tablo" && !p.collections.includes("yilbasi"));
    const giyim = P.filter(p => p.category === "sweatshirt" || p.category === "tisort");
    const slides = [
      { cls: "dark", img: "yilbasi", eyebrow: "Yeni koleksiyon", title: "Yılbaşı<br><i>Koleksiyonu</i>", text: "Hello 2027! Geyik, penguen ve elf; ışıklara dolanmış kara kedi, kırmızı arabalı Snoopy, ağaç süsleyen kediler. Yılbaşına yetişmesi için erken sipariş verin.", href: "#/k/yilbasi", cta: "Koleksiyonu keşfet" },
      { cls: "cream", img: "aile", eyebrow: "Kişiye özel", title: "Ailenizin<br><i>portresi</i>", text: "Fotoğrafınızdan çizilir, en az 8 iplik rengiyle katman katman işlenir. Doğum günü, yıl dönümü, ilk yaş için.", href: "#/u/aile-portresi-nakis-cerceve", cta: "Hemen incele" },
      { cls: "ink", img: "sweatshirt", eyebrow: "Giyim", title: "Nakışlı<br><i>sweatshirt</i>", text: "Mor sweatshirt üzerine renk renk iplikle işlenen tasarımlar. Yazıyı, rengi, deseni siz seçin.", href: "#/k/sweatshirt", cta: "Sweatshirtler" },
      { cls: "cream", img: "ataturk", eyebrow: "Nakış tablo", title: "Atatürk<br><i>portresi</i>", text: "Siyah-altın eskitme çerçevede, ilmek ilmek işlenmiş portre. 13x18 ve 15x21 cm.", href: "#/u/ataturk-portresi-nakis-tablo", cta: "Hemen incele" },
    ];
    const rounds = [["yilbasi", "Yılbaşı", "yilbasi"], ["tablo", "Nakış Tablolar", "tablo"], ["kisiye-ozel", "Aile Portresi", "aile"], ["sweatshirt", "Sweatshirt", "sweatshirt"], ["tisort", "Tişört", "tisort"], ["bebek", "Bebek", "bebek"]];
    app.innerHTML = `
    <section class="hero" aria-roledescription="carousel">
      <div class="hero-track">${slides.map(s => `
        <div class="slide ${s.cls}">
          <a class="s-img" href="${s.href}"><img src="img/h/${s.img}.webp" alt=""></a>
          <div class="s-txt"><span class="eyebrow">${s.eyebrow}</span><h2>${s.title}</h2><p>${s.text}</p>
            <a class="btn ${s.cls === "cream" ? "" : "light"}" href="${s.href}">${s.cta}</a></div>
        </div>`).join("")}</div>
      <button class="hero-arrow prev" aria-label="Önceki">${chevL}</button>
      <button class="hero-arrow next" aria-label="Sonraki">${chevR}</button>
      <div class="hero-dots">${slides.map((_, i) => `<button aria-label="${i + 1}. görsel"></button>`).join("")}</div>
    </section>

    <section class="sec wrap"><div class="cat-rounds">${rounds.map(([k, l, im]) => `
      <a class="cat-round" href="#/k/${k}"><span class="ring"><img src="img/h/${im}_s.webp" alt=""></span>${l}</a>`).join("")}</div></section>

    <section class="sec wrap">
      <div class="sec-head"><div><h2>Yılbaşı Koleksiyonu</h2><p>Yeni yıl masanıza, sevdiklerinize ilmek ilmek</p></div><a class="link-all" href="#/k/yilbasi">Tümünü gör</a></div>
      <div class="grid cols3">${yilbasi.map(card).join("")}</div>
    </section>

    <section class="sec wrap">
      <div class="tiles">
        <a class="tile" href="#/k/tablo"><img src="img/h/kitap_tablo.webp" alt="" loading="lazy"><div class="t-cap"><h3>Nakış Tablolar</h3><span>Keşfet</span></div></a>
        <a class="tile" href="#/k/tisort"><img src="img/h/tisort.webp" alt="" loading="lazy"><div class="t-cap"><h3>Tişört</h3><span>Keşfet</span></div></a>
        <a class="tile" href="#/k/bebek"><img src="img/h/bebek.webp" alt="" loading="lazy"><div class="t-cap"><h3>Bebek</h3><span>Keşfet</span></div></a>
      </div>
    </section>

    <section class="sec wrap">
      <div class="sec-head"><div><h2>Nakış Tablolar</h2><p>Çerçevesiyle, duvarınıza ya da masanıza hazır</p></div><a class="link-all" href="#/k/tablo">Tümünü gör</a></div>
      ${rail(tablo)}
    </section>

    <section class="band">
      <div class="b-img"><img src="img/h/detay_aile.webp" alt="Nakış detayı" loading="lazy"></div>
      <div class="b-txt">
        <span class="eyebrow" style="color:var(--bordo)">Size özel işlenir</span>
        <h2>Nasıl sipariş<br>verilir?</h2>
        <ol>
          <li><span><b>Ürünü ve seçeneği seçin.</b> Beden ya da çerçeve ölçüsü ve rengi.</span></li>
          <li><span><b>İsteğinizi yazın.</b> İsim, tarih, iplik rengi numarası (49 renk), desen değişikliği. Değişiklik yoksa “Aynısı olsun”.</span></li>
          <li><span><b>Önizlemeyi onaylayın.</b> İşlemeye başlamadan önce dijital önizlemeyi size gönderiyoruz.</span></li>
          <li><span><b>Kargoya verilir.</b> Onaydan sonra en fazla 14 günde işlenip ücretsiz kargoyla gönderilir.</span></li>
        </ol>
        <a class="btn" href="#/sayfa/siparis" style="align-self:flex-start">Detaylı bilgi</a>
      </div>
    </section>

    <section class="sec wrap">
      <div class="sec-head"><div><h2>Nakışlı Giyim</h2><p>Sweatshirt ve tişörtler, bedeninize göre</p></div><a class="link-all" href="#/k/sweatshirt">Tümünü gör</a></div>
      <div class="grid">${giyim.map(card).join("")}</div>
    </section>
    <section class="sec wrap" id="homeReviews"></section>`;
    heroInit();
    renderHomeReviews();
  }

  /* ---------- reviews ---------- */
  const STAR = `<svg viewBox="0 0 24 24"><path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9l-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z"/></svg>`;
  const stars = (v, cls = "") => `<span class="stars ${cls}" style="--v:${(v / 5 * 100).toFixed(1)}%" aria-label="5 üzerinden ${v.toFixed(1).replace(".", ",")}"><span class="s-bg">${STAR.repeat(5)}</span><span class="s-fg">${STAR.repeat(5)}</span></span>`;
  const revFor = pid => REV.list.filter(r => r.pid === pid);
  function avg(list) { return list.length ? list.reduce((a, r) => a + r.puan, 0) / list.length : 0; }
  function ratingLine(pid, small) {
    const l = revFor(pid); if (!l.length) return "";
    const a = avg(l);
    return `<div class="rating ${small ? "sm" : ""}">${stars(a)}<b>${a.toFixed(1).replace(".", ",")}</b><span>(${l.length})</span></div>`;
  }
  const trDate = s => { if (!s) return ""; const [y, m, d] = s.split("-"); return `${+d} ${["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"][+m - 1]} ${y}`; };
  function reviewItem(r, withProduct) {
    const p = withProduct ? byId(r.pid) : null;
    return `<article class="review">
      <div class="r-head">${stars(r.puan, "sm")}<b class="r-name">${esc(r.ad)}</b><span class="r-date">${trDate(r.tarih)}</span></div>
      <p class="r-text">${esc(r.yorum)}</p>
      ${p ? `<a class="r-prod" href="#/u/${p.slug}"><img src="${imgs(p, true)[0]}" alt="">${esc(p.short || p.name)}</a>` : ""}
      ${r.yanit ? `<div class="r-reply"><b>HV's Needle Art</b><p>${esc(r.yanit)}</p></div>` : ""}
    </article>`;
  }
  async function loadReviews() {
    try {
      const cfg = await fetch("data/config.json", { cache: "no-cache" }).then(r => r.json()).catch(() => ({}));
      REV.api = cfg.reviews_api || "";
      if (["localhost", "127.0.0.1"].includes(location.hostname) && localStorage.getItem("hvs_reviews_api")) REV.api = localStorage.getItem("hvs_reviews_api");
      if (!REV.api) return;
      const ck = sessionStorage.getItem("hvs_rev");
      if (ck) { const c = JSON.parse(ck); if (c.api === REV.api && Date.now() - c.t < 180000) { REV.list = c.list; REV.loaded = true; return; } }
      const j = await fetch(REV.api).then(r => r.json());
      if (j && j.ok) {
        REV.list = (j.yorumlar || []).filter(r => r && r.pid && r.puan);
        REV.loaded = true;
        sessionStorage.setItem("hvs_rev", JSON.stringify({ api: REV.api, t: Date.now(), list: REV.list }));
      }
    } catch { /* reviews are optional; the shop works without them */ }
  }
  // reviews load after the page is drawn: patch them in without resetting the shopper's choices
  function refreshReviewsUI() {
    if (!REV.api) return;
    renderHomeReviews();
    $$(".card").forEach(c => {
      const pid = $("[data-fav]", c)?.dataset.fav; const body = $(".c-body", c);
      if (pid && body && !$(".rating", body)) body.querySelector(".c-price").insertAdjacentHTML("beforebegin", ratingLine(pid, true));
    });
    const slug = (location.hash.match(/^#\/u\/([^?]+)/) || [])[1];
    const p = slug && bySlug(decodeURIComponent(slug));
    if (p && $("#yorumlar")) {
      reviewSection(p);
      const h1 = $(".info h1");
      if (h1 && !$(".rating-link") && revFor(p.id).length) h1.insertAdjacentHTML("afterend", `<a href="#yorumlar" class="rating-link">${ratingLine(p.id)}</a>`);
    }
  }
  function renderHomeReviews() {
    const box = $("#homeReviews"); if (!box) return;
    const list = REV.list.filter(r => byId(r.pid)).slice(0, 8);
    if (!list.length) { box.innerHTML = ""; return; }
    box.innerHTML = `<div class="sec-head"><div><h2>Müşterilerimiz ne diyor?</h2><p>${stars(avg(REV.list))} &nbsp;${avg(REV.list).toFixed(1).replace(".", ",")} / 5 · ${REV.list.length} değerlendirme</p></div></div>
      <div class="rev-rail">${list.map(r => reviewItem(r, true)).join("")}</div>`;
  }
  function reviewSection(p) {
    const box = $("#yorumlar"); if (!box) return;
    if (!REV.api) { box.innerHTML = ""; return; }
    const l = revFor(p.id), a = avg(l);
    const dist = [5, 4, 3, 2, 1].map(s => [s, l.filter(r => r.puan === s).length]);
    box.innerHTML = `<div class="sec-head"><div><h2>Değerlendirmeler</h2><p>${l.length ? `${l.length} değerlendirme` : "Bu ürünü ilk siz değerlendirin"}</p></div></div>
      <div class="rev-layout">
        <aside class="rev-sum">
          ${l.length ? `<div class="rev-avg"><b>${a.toFixed(1).replace(".", ",")}</b>${stars(a, "lg")}<span>${l.length} değerlendirme</span></div>
          <div class="rev-dist">${dist.map(([s, n]) => `<div><span>${s}</span>${STAR}<i><em style="width:${l.length ? n / l.length * 100 : 0}%"></em></i><span>${n}</span></div>`).join("")}</div>` :
          `<p class="rev-empty">Henüz yorum yok. Ürünü aldıysanız deneyiminizi paylaşın; diğer müşterilere çok yardımcı olur.</p>`}
          <button class="btn block" id="revOpen">Yorum yaz</button>
        </aside>
        <div>
          <form class="rev-form" id="revForm" hidden novalidate>
            <h3>Yorumunuzu yazın</h3>
            <div class="rf-stars" role="radiogroup" aria-label="Puanınız">${[1, 2, 3, 4, 5].map(s => `<button type="button" role="radio" aria-checked="false" data-s="${s}" aria-label="${s} yıldız">${STAR}</button>`).join("")}<span id="rfLbl">Puan verin</span></div>
            <label>Adınız<input id="rfName" maxlength="60" autocomplete="name" placeholder="Örn. Ayşe K."></label>
            <label>Yorumunuz<textarea id="rfText" maxlength="1500" placeholder="Ürün, nakış kalitesi, paketleme, iletişim… Deneyiminizi anlatın."></textarea></label>
            <label class="hp" aria-hidden="true">Web sitesi<input id="rfWeb" tabindex="-1" autocomplete="off"></label>
            <small>Yorumunuz kontrol edildikten sonra yayınlanır. Adınız yorumla birlikte görünür; telefon, adres gibi bilgiler yazmayın.</small>
            <div class="rf-actions"><button type="submit" class="btn primary" id="rfSend">Gönder</button><button type="button" class="btn ghost" id="rfCancel">Vazgeç</button></div>
            <div class="rf-msg" id="rfMsg" role="status"></div>
          </form>
          <div class="rev-list">${l.map(r => reviewItem(r)).join("")}</div>
        </div>
      </div>`;
    const form = $("#revForm"); let puan = 0;
    const lbl = ["", "Çok kötü", "Kötü", "Orta", "İyi", "Çok iyi"];
    const paint = n => $$(".rf-stars button", form).forEach(b => { const on = +b.dataset.s <= n; b.classList.toggle("on", on); b.setAttribute("aria-checked", String(+b.dataset.s === puan)); });
    $$(".rf-stars button", form).forEach(b => {
      b.onclick = () => { puan = +b.dataset.s; $("#rfLbl").textContent = lbl[puan]; paint(puan); };
      b.onmouseenter = () => paint(+b.dataset.s);
      b.onmouseleave = () => paint(puan);
    });
    $("#revOpen").onclick = () => { form.hidden = false; $("#revOpen").hidden = true; form.scrollIntoView({ behavior: "smooth", block: "center" }); };
    $("#rfCancel").onclick = () => { form.hidden = true; $("#revOpen").hidden = false; };
    form.onsubmit = async e => {
      e.preventDefault();
      const msg = $("#rfMsg"), ad = $("#rfName").value.trim(), yorum = $("#rfText").value.trim();
      msg.className = "rf-msg err";
      if (!puan) return msg.textContent = "Lütfen yıldızlara dokunarak puan verin.";
      if (ad.length < 2) return msg.textContent = "Lütfen adınızı yazın.";
      if (yorum.length < 5) return msg.textContent = "Yorumunuz biraz kısa, birkaç kelime daha yazar mısınız?";
      const btn = $("#rfSend"); btn.disabled = true; btn.textContent = "Gönderiliyor…"; msg.textContent = "";
      try {
        const j = await fetch(REV.api, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({ pid: p.id, urun: p.name, ad, puan, yorum, web: $("#rfWeb").value }) }).then(r => r.json());
        if (!j.ok) throw new Error(j.hata || "Gönderilemedi");
        form.innerHTML = `<div class="rf-done">${STAR}<h3>Teşekkür ederiz!</h3><p>Yorumunuz bize ulaştı. Kontrol edildikten sonra bu sayfada yayınlanacak.</p></div>`;
      } catch (err) {
        msg.textContent = (err && err.message && err.message !== "Failed to fetch") ? err.message : "Bağlantı sorunu, lütfen tekrar deneyin.";
        btn.disabled = false; btn.textContent = "Gönder";
      }
    };
  }

  let heroTimer;
  function heroInit() {
    const track = $(".hero-track"); if (!track) return;
    const dots = $$(".hero-dots button"); const n = dots.length; let i = 0;
    const go = k => { i = (k + n) % n; track.style.transform = `translateX(${-100 * i}%)`; dots.forEach((d, j) => d.classList.toggle("on", j === i)); };
    const auto = () => { clearInterval(heroTimer); heroTimer = setInterval(() => { if (!document.hidden && $(".hero-track")) go(i + 1); }, 6000); };
    $(".hero-arrow.prev").onclick = () => { go(i - 1); auto(); };
    $(".hero-arrow.next").onclick = () => { go(i + 1); auto(); };
    dots.forEach((d, j) => d.onclick = () => { go(j); auto(); });
    let x0 = null;
    track.addEventListener("touchstart", e => x0 = e.touches[0].clientX, { passive: true });
    track.addEventListener("touchend", e => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 40) { go(i + (dx < 0 ? 1 : -1)); auto(); } x0 = null; });
    go(0); auto();
  }

  /* listing */
  const SORTS = { rec: "Önerilen", new: "En yeniler", asc: "Fiyat: Düşükten yükseğe", desc: "Fiyat: Yüksekten düşüğe" };
  function listing(key, query) {
    const q = Object.fromEntries(new URLSearchParams(query || ""));
    let base, title, sub;
    if (key === "tum") { base = DB.products; title = "Tüm Ürünler"; }
    else if (key === "yeni") { base = DB.products.filter(p => p.is_new); title = "Yeni Gelenler"; }
    else if (key === "ara") { const t = norm(q.q || ""); base = DB.products.filter(p => norm(p.name + " " + catName(p.category) + " " + p.collections.map(catName).join(" ")).includes(t) || t.split(/\s+/).every(w => norm(p.name).includes(w))); title = `“${esc(q.q || "")}” için sonuçlar`; }
    else {
      const c = DB.categories.find(c => c.id === key), col = DB.collections.find(c => c.id === key);
      if (!c && !col) return notFound();
      base = c ? DB.products.filter(p => p.category === key) : DB.products.filter(p => p.collections.includes(key));
      title = (c || col).name; sub = (c || col).tagline;
    }
    const sizesOf = p => [...new Set(p.variants.map(v => splitVar(v.name).size))];
    const allSizes = [...new Set(base.flatMap(sizesOf))].sort((a, b) => {
      const o = ["S", "M", "L", "XL", "XXL"]; const ia = o.indexOf(a), ib = o.indexOf(b);
      return ia >= 0 && ib >= 0 ? ia - ib : ia >= 0 ? 1 : ib >= 0 ? -1 : a.localeCompare(b, "tr", { numeric: true });
    });
    const sel = { cat: (q.cat || "").split(",").filter(Boolean), size: (q.size || "").split(",").filter(Boolean), stok: q.stok === "1", sort: q.sort || "rec", max: q.max ? +q.max : null };
    let list = base.filter(p => (!sel.cat.length || sel.cat.includes(p.category)) &&
      (!sel.size.length || p.variants.some(v => sel.size.includes(splitVar(v.name).size) && (!sel.stok || v.stock > 0))) &&
      (!sel.stok || inStock(p)) && (sel.max == null || p.price <= sel.max));
    if (sel.sort === "asc") list.sort((a, b) => a.price - b.price);
    else if (sel.sort === "desc") list.sort((a, b) => b.price - a.price);
    else if (sel.sort === "new") list.sort((a, b) => (b.is_new - a.is_new) || (+b.id - +a.id));
    const cats = [...new Set(base.map(p => p.category))];
    const priceSteps = [1500, 1800, 2000].filter(v => base.some(p => p.price <= v) && base.some(p => p.price > v));
    const fGroup = (title, inner) => `<div class="f-group"><h4>${title}</h4>${inner}</div>`;
    app.innerHTML = `<div class="wrap">
      <nav class="crumbs"><a href="#/">Anasayfa</a> / <span>${title}</span></nav>
      <div class="list-head"><div><h1>${title}</h1>${sub ? `<div class="count">${esc(sub)}</div>` : ""}</div>
        <div class="sortbar"><button class="filter-open" id="fOpen"><svg viewBox="0 0 24 24" style="width:18px;height:18px"><path d="M4 6h16M7 12h10M10 18h4"/></svg>Filtrele</button>
        <span class="count">${list.length} ürün</span>
        <select id="sort" aria-label="Sırala">${Object.entries(SORTS).map(([k, v]) => `<option value="${k}" ${sel.sort === k ? "selected" : ""}>${v}</option>`).join("")}</select></div></div>
      <div class="list-layout">
        <aside class="filters" id="filters">
          <div class="f-close" style="display:none;justify-content:space-between;align-items:center;margin-bottom:8px"><b style="font-size:18px">Filtrele</b><button class="icon-btn" id="fClose" aria-label="Kapat"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
          ${cats.length > 1 ? fGroup("Kategori", cats.map(c => `<label><input type="checkbox" data-f="cat" value="${c}" ${sel.cat.includes(c) ? "checked" : ""}>${catName(c)}<span class="n">${base.filter(p => p.category === c).length}</span></label>`).join("")) : ""}
          ${allSizes.length ? fGroup("Beden / Ölçü", allSizes.map(s => `<label><input type="checkbox" data-f="size" value="${esc(s)}" ${sel.size.includes(s) ? "checked" : ""}>${esc(s)}</label>`).join("")) : ""}
          ${priceSteps.length ? fGroup("Fiyat", `<label><input type="radio" name="max" data-f="max" value="" ${sel.max == null ? "checked" : ""}>Tümü</label>` + priceSteps.map(v => `<label><input type="radio" name="max" data-f="max" value="${v}" ${sel.max === v ? "checked" : ""}>${tl(v)} ve altı</label>`).join("")) : ""}
          ${fGroup("Stok", `<label><input type="checkbox" data-f="stok" value="1" ${sel.stok ? "checked" : ""}>Yalnız stoktakiler</label>`)}
          <button class="btn block f-close" id="fApply" style="display:none;margin-top:16px">${list.length} ürünü göster</button>
        </aside>
        <div>${list.length ? `<div class="grid cols3">${list.map(card).join("")}</div>` :
        `<div class="empty"><h2>Ürün bulunamadı</h2><p>Filtreleri değiştirmeyi deneyin ya da aradığınız tasarımı bize yazın; size özel işleyelim.</p><a class="btn" href="#/k/tum">Tüm ürünler</a></div>`}</div>
      </div></div>`;
    const upd = () => {
      const p = new URLSearchParams();
      if (key === "ara" && q.q) p.set("q", q.q);
      const cat = $$('[data-f="cat"]:checked').map(i => i.value); if (cat.length) p.set("cat", cat.join(","));
      const size = $$('[data-f="size"]:checked').map(i => i.value); if (size.length) p.set("size", size.join(","));
      const max = $('[data-f="max"]:checked'); if (max && max.value) p.set("max", max.value);
      if ($('[data-f="stok"]:checked')) p.set("stok", "1");
      const s = $("#sort").value; if (s !== "rec") p.set("sort", s);
      const qs = p.toString();
      const open = $("#filters").classList.contains("open");
      location.replace(`#/k/${key}${qs ? "?" + qs : ""}`);
      if (open) requestAnimationFrame(() => $("#filters")?.classList.add("open"));
    };
    $$("[data-f]").forEach(i => i.onchange = upd);
    $("#sort").onchange = upd;
    $("#fOpen").onclick = () => $("#filters").classList.add("open");
    $("#fClose").onclick = $("#fApply").onclick = () => $("#filters").classList.remove("open");
  }

  function categoriesPage() {
    const items = [["yilbasi", "Yılbaşı Koleksiyonu", "yilbasi"], ["tablo", "Nakış Tablolar", "tablo"], ["kisiye-ozel", "Kişiye Özel Portreler", "aile"], ["sweatshirt", "Sweatshirt", "sweatshirt"], ["tisort", "Tişört", "tisort"], ["bebek", "Bebek", "bebek"], ["tum", "Tüm Ürünler", "kediler"], ["yeni", "Yeni Gelenler", "snoopy"]];
    app.innerHTML = `<div class="wrap"><nav class="crumbs"><a href="#/">Anasayfa</a> / <span>Kategoriler</span></nav>
      <div class="list-head"><h1>Kategoriler</h1></div>
      <div class="cat-index">${items.map(([k, l, im]) => `<a class="tile" href="#/k/${k}" style="aspect-ratio:1"><img src="img/h/${im}_s.webp" alt="" loading="lazy"><div class="t-cap"><h3>${l}</h3></div></a>`).join("")}</div></div>`;
  }

  /* product detail */
  function product(slug) {
    const p = bySlug(slug); if (!p) return notFound();
    document.title = `${p.short || p.name} | HV's Needle Art`;
    const base = imgs(p, false), thumbs = imgs(p, true);
    const sp = p.variants.map(v => ({ ...v, ...splitVar(v.name) }));
    const sizes = [...new Set(sp.map(v => v.size))];
    const hasColor = sp.some(v => v.color);
    const st = { size: null, color: null, vid: null, img: 0, qty: 1, extra: null };
    // single-variant or no-variant products
    if (!p.variants.length) st.vid = "";
    const related = DB.products.filter(x => x.id !== p.id && (x.category === p.category || x.collections.some(c => p.collections.includes(c)))).slice(0, 8);
    const related2 = related.length >= 4 ? related : [...related, ...DB.products.filter(x => x.id !== p.id && !related.includes(x))].slice(0, 8);
    const noteHint = p.category === "tablo" ? "Örn. isimler, yazı, tarih, iplik rengi numarası (49 renk). Değişiklik istemiyorsanız “Aynısı olsun”."
      : "Örn. yazı, tarih, iplik rengi numarası, desen değişikliği. Değişiklik istemiyorsanız “Aynısı olsun”.";
    app.innerHTML = `<div class="wrap">
      <nav class="crumbs"><a href="#/">Anasayfa</a> / <a href="#/k/${p.category}">${catName(p.category)}</a> / <span>${esc(p.short || p.name)}</span></nav>
      <div class="pdp">
        <div class="gallery">
          <div class="thumbs" id="thumbs"></div>
          <div class="stage" id="stage"><img id="mainImg" alt="${esc(p.name)}">
            <button class="s-nav prev" aria-label="Önceki görsel">${chevL}</button><button class="s-nav next" aria-label="Sonraki görsel">${chevR}</button>
            <span class="counter" id="counter"></span></div>
        </div>
        <div class="info">
          <div>${p.is_new ? `<span class="tag new" style="display:inline-block;margin-bottom:10px">Yeni</span>` : ""}<h1>${esc(p.name)}</h1>${revFor(p.id).length ? `<a href="#yorumlar" class="rating-link">${ratingLine(p.id)}</a>` : ""}</div>
          <div class="p-price" id="pprice">${priceHtml(p)}</div>
          <div class="ship-note"><svg viewBox="0 0 24 24"><path d="M3 7h11v9H3zM14 10h4l3 3v3h-7z"/><circle cx="7" cy="17.5" r="1.6"/><circle cx="17" cy="17.5" r="1.6"/></svg>Ücretsiz kargo · En fazla 14 günde kargoda</div>
          ${p.variants.length ? `
          <div class="opt"><h3>${p.variant_label === "Beden" ? "Beden" : "Ölçü"} <span id="selSize">Seçiniz</span></h3>
            <div class="opts" id="sizeOpts">${sizes.map(s => {
              const any = sp.some(v => v.size === s && v.stock > 0);
              return `<button class="optb ${any ? "" : "out"}" data-size="${esc(s)}" ${any ? "" : 'disabled aria-disabled="true" title="Tükendi"'}>${esc(s)}</button>`;
            }).join("")}</div></div>
          ${hasColor ? `<div class="opt"><h3>Çerçeve rengi <span id="selColor">Seçiniz</span></h3><div class="opts" id="colorOpts"></div></div>` : ""}` : ""}
          <div class="stock-low" id="stockMsg"></div>
          <div class="note"><label for="note">Kişiselleştirme notunuz</label>
            <textarea id="note" maxlength="500" placeholder="${esc(noteHint)}"></textarea>
            <small>Bu not, Shopier'deki “sipariş notu” alanına yapıştırmanız için hazır tutulur.</small></div>
          <div class="buy-row">
            <div class="qty"><button id="qm" aria-label="Azalt">−</button><input id="qty" type="number" value="1" min="1" aria-label="Adet"><button id="qp" aria-label="Artır">+</button></div>
            <button class="btn primary" id="addCart">Sepete ekle</button>
            <button class="fav-big ${state.fav.includes(p.id) ? "on" : ""}" data-fav="${p.id}" aria-label="Favorilere ekle">${heart}</button>
          </div>
          <button class="btn ghost block" id="buyNow">Hemen satın al</button>
          <div class="secure"><svg viewBox="0 0 24 24"><rect x="4" y="10" width="16" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>
            Ödeme Shopier'in güvenli ödeme sayfasında alınır: kredi/banka kartı, taksit seçenekleri.</div>
          <div class="acc">
            <details open><summary>Ürün açıklaması</summary><div class="acc-body">${p.description_html}</div></details>
            <details><summary>Teslimat ve kargo</summary><div class="acc-body"><p>Her ürün siparişinize özel işlenir. Dijital önizlemeyi onayladıktan sonra en fazla 14 gün içinde özenle paketlenip <b>ücretsiz kargoyla</b> gönderilir.</p></div></details>
            <details><summary>İade koşulları</summary><div class="acc-body"><p>Kişiye özel ürünler olduğu için iade alınmaz. Bu yüzden işlemeye başlamadan önce dijital önizlemeyi onayınıza sunuyoruz; onaydan sonra değişiklik yapılamaz.</p></div></details>
            <details><summary>Soru sorun</summary><div class="acc-body"><p>Bambaşka bir desen, farklı renk ya da ölçü mü istiyorsunuz? <a href="${IG_DM}" target="_blank" rel="noopener"><b>Instagram'dan bize yazın</b></a>, tasarımı birlikte belirleyelim.</p></div></details>
          </div>
        </div>
      </div>
      <section class="sec" id="yorumlar"></section>
      <section class="sec"><div class="sec-head"><h2>Bunları da beğenebilirsiniz</h2></div>${rail(related2)}</section>
    </div>
    <div class="mobile-buy"><span class="mp" id="mprice">${tl(p.price)}</span><button class="btn primary" id="addCart2">Sepete ekle</button></div>`;

    const gallery = () => (st.extra ? [st.extra] : []).concat(base);
    const gthumbs = () => (st.extra ? [st.extra] : []).concat(thumbs);
    function renderGallery() {
      const g = gallery(), t = gthumbs();
      st.img = Math.min(st.img, g.length - 1);
      $("#mainImg").src = g[st.img];
      $("#counter").textContent = `${st.img + 1} / ${g.length}`;
      $("#thumbs").innerHTML = t.map((s, i) => `<button class="${i === st.img ? "on" : ""}" data-i="${i}" aria-label="${i + 1}. görsel"><img src="${s}" alt="" loading="lazy"></button>`).join("");
      $$("#thumbs button").forEach(b => b.onclick = () => { st.img = +b.dataset.i; renderGallery(); });
    }
    const stage = $("#stage");
    $(".s-nav.prev", stage).onclick = e => { e.stopPropagation(); st.img = (st.img - 1 + gallery().length) % gallery().length; renderGallery(); };
    $(".s-nav.next", stage).onclick = e => { e.stopPropagation(); st.img = (st.img + 1) % gallery().length; renderGallery(); };
    stage.onclick = e => {
      if (matchMedia("(max-width:720px)").matches) return;
      if (stage.classList.toggle("zoom")) zoomMove(e);
    };
    const zoomMove = e => { if (!stage.classList.contains("zoom")) return; const r = stage.getBoundingClientRect(); $("#mainImg").style.transformOrigin = `${(e.clientX - r.left) / r.width * 100}% ${(e.clientY - r.top) / r.height * 100}%`; };
    stage.onmousemove = zoomMove;
    stage.onmouseleave = () => stage.classList.remove("zoom");
    let x0 = null;
    stage.addEventListener("touchstart", e => x0 = e.touches[0].clientX, { passive: true });
    stage.addEventListener("touchend", e => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 40) $(dx < 0 ? ".s-nav.next" : ".s-nav.prev", stage).click(); x0 = null; });
    renderGallery();

    function resolve() {
      const v = sp.find(v => v.size === st.size && (!hasColor || v.color === st.color));
      st.vid = v ? v.id : (p.variants.length ? null : "");
      const price = v ? v.price : null;
      $("#pprice").innerHTML = price ? tl(price) : priceHtml(p);
      $("#mprice").textContent = tl(price || p.price);
      const msg = $("#stockMsg");
      if (v && v.stock > 0 && v.stock <= 2) msg.textContent = `Bu seçenekte son ${v.stock} adet`;
      else if (!p.variants.length && p.stock > 0 && p.stock <= 2) msg.textContent = `Son ${p.stock} adet`;
      else msg.textContent = "";
      if (v && v.image && hasColor) { if (st.extra !== v.image) { st.extra = v.image; st.img = 0; renderGallery(); } }
    }
    function renderColors() {
      const box = $("#colorOpts"); if (!box) return;
      const list = sp.filter(v => !st.size || v.size === st.size);
      const colors = [...new Set(list.map(v => v.color))];
      if (st.color && !colors.includes(st.color)) st.color = null;
      if (colors.length === 1) st.color = colors[0];
      box.innerHTML = colors.map(c => {
        const ok = list.some(v => v.color === c && v.stock > 0);
        return `<button class="optb colorb ${st.color === c ? "on" : ""} ${ok ? "" : "out"}" data-color="${esc(c)}" ${ok ? "" : "disabled"}>${swatch(c)}${esc(c)}</button>`;
      }).join("") || `<span class="c-opts">Önce ölçü seçin</span>`;
      $("#selColor").textContent = st.color || "Seçiniz";
      $$("#colorOpts button").forEach(b => b.onclick = () => { st.color = b.dataset.color; renderColors(); resolve(); });
    }
    $$("#sizeOpts button").forEach(b => b.onclick = () => {
      st.size = b.dataset.size;
      $$("#sizeOpts button").forEach(x => x.classList.toggle("on", x === b));
      $("#selSize").textContent = st.size;
      renderColors(); resolve();
    });
    // a single size (e.g. only 13x18 frames) is preselected
    const avail = $$("#sizeOpts button:not([disabled])");
    if (sizes.length === 1 && avail.length === 1) avail[0].click();
    renderColors();
    reviewSection(p);

    const qty = $("#qty");
    $("#qm").onclick = () => qty.value = Math.max(1, (+qty.value || 1) - 1);
    $("#qp").onclick = () => qty.value = (+qty.value || 1) + 1;

    function validate() {
      if (!inStock(p)) { toast("Bu ürün şu an tükendi. Instagram'dan yazarsanız sizin için işleyebiliriz."); return false; }
      if (p.variants.length && !st.vid) {
        const what = !st.size ? (p.variant_label === "Beden" ? "beden" : "ölçü") : "çerçeve rengi";
        toast(`Lütfen ${what} seçin`);
        $(".opt")?.scrollIntoView({ behavior: "smooth", block: "center" });
        return false;
      }
      const v = variant(p, st.vid);
      if (v && v.stock <= 0) { toast("Bu seçenek tükendi"); return false; }
      return true;
    }
    function add() {
      if (!validate()) return false;
      const note = $("#note").value.trim();
      const q = Math.max(1, +qty.value || 1);
      const ex = state.cart.find(l => l.pid === p.id && String(l.vid) === String(st.vid) && l.note === note);
      if (ex) ex.qty += q; else state.cart.push({ pid: p.id, vid: st.vid, qty: q, note });
      save();
      return true;
    }
    $("#addCart").onclick = $("#addCart2").onclick = () => { if (add()) toast(`Sepete eklendi <a href="#/sepet">Sepete git</a>`); };
    $("#buyNow").onclick = () => { if (add()) location.hash = "#/sepet"; };
  }

  /* cart */
  async function copyText(t) {
    try { await navigator.clipboard.writeText(t); return true; }
    catch { const a = document.createElement("textarea"); a.value = t; document.body.appendChild(a); a.select(); let ok = false; try { ok = document.execCommand("copy"); } catch { } a.remove(); return ok; }
  }
  async function payLine(l) {
    const p = byId(l.pid), v = variant(p, l.vid);
    const note = [l.note, l.qty > 1 ? `Adet: ${l.qty}` : ""].filter(Boolean).join("\n");
    if (note) await copyText(note);
    window.open(p.shopier_url, "_blank", "noopener");
    toast(`Shopier açıldı.${v ? ` Orada <b>${esc(v.name)}</b> seçin.` : ""}${note ? " Notunuz kopyalandı; “sipariş notu”na yapıştırın." : ""}`);
  }
  function cart() {
    const lines = state.cart.map((l, i) => ({ ...l, i, p: byId(l.pid) })).filter(l => l.p);
    if (lines.length !== state.cart.length) { state.cart = lines.map(({ pid, vid, qty, note }) => ({ pid, vid, qty, note })); save(); }
    if (!lines.length) {
      app.innerHTML = `<div class="wrap"><div class="empty"><h2>Sepetiniz boş</h2><p>Nakış tablolarımıza ve nakışlı giyim ürünlerimize göz atın.</p><a class="btn" href="#/k/tum">Alışverişe başla</a></div></div>`;
      return;
    }
    const total = lines.reduce((a, l) => { const v = variant(l.p, l.vid); return a + (v ? v.price : l.p.price) * l.qty; }, 0);
    app.innerHTML = `<div class="wrap"><nav class="crumbs"><a href="#/">Anasayfa</a> / <span>Sepetim</span></nav>
    <div class="cart"><div><h1>Sepetim <span style="font:400 16px var(--sans);color:var(--muted)">(${lines.reduce((a, l) => a + l.qty, 0)} ürün)</span></h1>
      ${lines.map(l => {
        const v = variant(l.p, l.vid), price = v ? v.price : l.p.price;
        return `<div class="line">
          <a href="#/u/${l.p.slug}"><img src="${imgs(l.p, true)[0]}" alt=""></a>
          <div><a class="l-name" href="#/u/${l.p.slug}">${esc(l.p.name)}</a>
            <div class="l-meta">${v ? `${esc(l.p.variant_label || "Seçenek")}: <b>${esc(v.name)}</b> · ` : ""}${tl(price)}</div>
            ${l.note ? `<div class="l-note">${esc(l.note)}</div>` : ""}
            ${lines.length > 1 ? `<button class="btn ghost pay-one" data-pay="${l.i}">Bu ürünü Shopier'de öde</button>` : ""}
          </div>
          <div class="l-right"><div class="l-price">${tl(price * l.qty)}</div>
            <div class="qty"><button data-q="${l.i}" data-d="-1" aria-label="Azalt">−</button><input value="${l.qty}" readonly aria-label="Adet"><button data-q="${l.i}" data-d="1" aria-label="Artır">+</button></div>
            <button class="rm" data-rm="${l.i}">Kaldır</button></div>
        </div>`;
      }).join("")}
    </div>
    <aside class="summary"><h2>Sipariş özeti</h2>
      <div class="row"><span>Ürünler</span><span>${tl(total)}</span></div>
      <div class="row"><span>Kargo</span><span class="free">Ücretsiz</span></div>
      <div class="row total"><span>Toplam</span><span>${tl(total)}</span></div>
      ${lines.length === 1 ? `<button class="btn primary block" data-pay="${lines[0].i}" style="margin-top:14px">Güvenli ödemeye geç</button>` : ""}
      <div class="steps"><b>Ödeme nasıl yapılır?</b><ol>
        <li>${lines.length === 1 ? "“Güvenli ödemeye geç”e" : "Her ürünün altındaki “Shopier'de öde” düğmesine"} basın; ürün Shopier'de açılır${lines.some(l => l.note) ? " ve notunuz kopyalanır" : ""}.</li>
        <li>Shopier'de sepetinizdeki seçeneği (beden / çerçeve) seçin${lines.some(l => l.note) ? ", notu “sipariş notu”na yapıştırın" : ""}.</li>
        <li>Kartınızla güvenle ödeyin. Siparişinizden sonra önizleme için size ulaşıyoruz.</li></ol>
        ${lines.length > 1 ? `<p style="margin:8px 0 0">Ödemeler Shopier'de ürün ürün alınır.</p>` : ""}</div>
      <a class="btn ghost block" href="${IG_DM}" target="_blank" rel="noopener" style="margin-top:12px">Sorunuz mu var? Bize yazın</a>
    </aside></div></div>`;
    $$("[data-q]").forEach(b => b.onclick = () => { const l = state.cart[+b.dataset.q]; l.qty = Math.max(1, l.qty + +b.dataset.d); save(); cart(); });
    $$("[data-rm]").forEach(b => b.onclick = () => { state.cart.splice(+b.dataset.rm, 1); save(); cart(); });
    $$("[data-pay]").forEach(b => b.onclick = () => payLine(state.cart[+b.dataset.pay]));
  }

  function favorites() {
    const list = state.fav.map(byId).filter(Boolean);
    app.innerHTML = `<div class="wrap"><nav class="crumbs"><a href="#/">Anasayfa</a> / <span>Favorilerim</span></nav>
      <div class="list-head"><h1>Favorilerim</h1><span class="count">${list.length} ürün</span></div>
      ${list.length ? `<div class="grid">${list.map(card).join("")}</div>` : `<div class="empty"><h2>Henüz favoriniz yok</h2><p>Beğendiğiniz ürünlerdeki kalbe dokunun, burada saklayalım.</p><a class="btn" href="#/k/tum">Ürünlere göz at</a></div>`}</div>`;
  }

  const PAGES = {
    hakkinda: ["Hakkımızda", `<p class="lead">HV's Needle Art'ta her ürün siparişinize özel, ilmek ilmek işlenir. Çerçeveli nakış tablolar, nakışlı sweatshirt ve tişörtler, bebek odası için isimli kasnaklar…</p>
      <p>Tasarımı sizinle birlikte belirliyoruz: isim, tarih, kısa bir söz, iplik rengi ya da bambaşka bir çizim. İşlemeye başlamadan önce dijital önizlemeyi onayınıza sunuyor, onayınızdan sonra ürününüzü işleyip özenle paketliyoruz.</p>
      <p>Her ilmek bir hikâye. Sizin hikâyenizi işlemek için buradayız.</p>
      <p><a class="btn" href="https://www.instagram.com/hvsneedleart/" target="_blank" rel="noopener">Instagram'da bizi takip edin</a></p>`],
    siparis: ["Nasıl sipariş verilir?", `<ol>
      <li><b>Ürünü seçin.</b> Giyimde bedeninizi, tablolarda çerçeve ölçüsünü ve rengini seçin.</li>
      <li><b>Kişiselleştirme notunuzu yazın.</b> İsim, tarih, yazı, iplik rengi numarası (49 renk), desen değişikliği. Değişiklik istemiyorsanız “Aynısı olsun” yazmanız yeterli.</li>
      <li><b>Güvenli ödemeye geçin.</b> Ödeme Shopier'in güvenli ödeme sayfasında alınır. Notunuz otomatik kopyalanır; Shopier'deki “sipariş notu” alanına yapıştırın.</li>
      <li><b>Önizlemeyi onaylayın.</b> İşlemeye başlamadan önce dijital önizlemeyi size gönderiyoruz. Aile portresi gibi ürünlerde fotoğrafınızı bu aşamada alıyoruz.</li>
      <li><b>Kargoya verilir.</b> Onayınızdan sonra en fazla 14 gün içinde işlenip ücretsiz kargoyla gönderilir. Onaydan sonra değişiklik yapılamaz.</li></ol>
      <p>Bambaşka bir desen mi istiyorsunuz? <a href="${IG_DM}" target="_blank" rel="noopener"><b>Instagram'dan yazın</b></a>, tasarımı birlikte belirleyelim.</p>`],
    kargo: ["Teslimat ve kargo", `<p>Tüm siparişlerde kargo <b>ücretsizdir</b>.</p><p>Her ürün siparişe özel işlendiği için hazırlık süresi, dijital önizlemeyi onaylamanızdan sonra <b>en fazla 14 gündür</b>. Yılbaşı gibi özel günlere yetişmesi için siparişinizi erken vermenizi öneririz.</p>`],
    iade: ["İade koşulları", `<p>Ürünlerimiz kişiye özel işlendiği için <b>iade alınmaz</b>.</p><p>Bu nedenle işlemeye başlamadan önce dijital önizlemeyi onayınıza sunuyoruz; onaydan sonra değişiklik yapılamaz. Renk tonları ekrana göre, dikiş görünümü kumaşa göre küçük farklar gösterebilir.</p>`],
    sss: ["Sıkça sorulan sorular", `<div class="faq">
      <details><summary>Fotoğraftaki tasarımı değiştirebilir miyim?</summary><p>Evet. Yazı, isim, tarih, iplik renkleri ve desen size göre değişebilir. İsteğinizi kişiselleştirme notuna yazın.</p></details>
      <details><summary>Kaç iplik rengi var?</summary><p>49 iplik rengimiz var. Ürün görsellerindeki renk kartından numarasını seçip notunuza yazabilirsiniz.</p></details>
      <details><summary>Sipariş ne zaman elime ulaşır?</summary><p>Önizleme onayınızdan sonra en fazla 14 gün içinde kargoya verilir. Kargo ücretsizdir.</p></details>
      <details><summary>İşlemeden önce nasıl görüneceğini görebilir miyim?</summary><p>Evet. Her siparişte işlemeye başlamadan önce dijital önizlemeyi onayınıza sunuyoruz.</p></details>
      <details><summary>Ödeme nasıl yapılıyor, güvenli mi?</summary><p>Ödemeler Shopier'in güvenli ödeme altyapısıyla alınır; kredi ve banka kartı, taksit seçenekleri vardır. Kart bilgileriniz bu sitede tutulmaz.</p></details>
      <details><summary>İade var mı?</summary><p>Kişiye özel ürünler olduğu için iade alınmaz. Bu yüzden önizlemeyi onayınıza sunuyoruz.</p></details>
      <details><summary>Tişört ve sweatshirtleri nasıl yıkamalıyım?</summary><p>Ters çevirip 30 derecede yıkayın, çamaşır suyu kullanmayın. Nakışın üzerini değil, tersini ütüleyin.</p></details>
    </div>`],
  };
  function page(id) {
    const pg = PAGES[id]; if (!pg) return notFound();
    app.innerHTML = `<div class="wrap"><nav class="crumbs"><a href="#/">Anasayfa</a> / <span>${pg[0]}</span></nav><article class="page"><h1>${pg[0]}</h1>${pg[1]}</article></div>`;
  }
  function notFound() {
    app.innerHTML = `<div class="wrap"><div class="empty"><h2>Sayfa bulunamadı</h2><p>Aradığınız sayfa kaldırılmış ya da adı değişmiş olabilir.</p><a class="btn" href="#/">Anasayfaya dön</a></div></div>`;
  }

  /* ---------- router ---------- */
  function route() {
    const h = location.hash || "#/";
    const [path, query] = h.slice(1).split("?");
    const parts = path.split("/").filter(Boolean);
    document.title = "HV's Needle Art | Kişiye Özel Nakış Tablolar, Sweatshirt ve Tişört";
    clearInterval(heroTimer);
    $("#drawer").classList.remove("open");
    $("#header").classList.remove("searching");
    if (!parts.length) home();
    else if (parts[0] === "k") listing(decodeURIComponent(parts[1] || "tum"), query);
    else if (parts[0] === "u") product(decodeURIComponent(parts[1] || ""));
    else if (parts[0] === "sepet") cart();
    else if (parts[0] === "favoriler") favorites();
    else if (parts[0] === "kategoriler") categoriesPage();
    else if (parts[0] === "sayfa") page(parts[1]);
    else notFound();
    markNav(h);
    if (!route.keepScroll) window.scrollTo(0, 0);
    route.keepScroll = false;
  }

  document.addEventListener("click", e => {
    const f = e.target.closest("[data-fav]");
    if (f) { e.preventDefault(); toggleFav(f.dataset.fav); return; }
    const rl = e.target.closest(".rating-link");
    if (rl) { e.preventDefault(); $("#yorumlar")?.scrollIntoView({ behavior: "smooth" }); return; }
    const rb = e.target.closest(".rail-btn");
    if (rb) { const r = rb.parentElement.querySelector(".rail"); r.scrollBy({ left: (rb.classList.contains("next") ? 1 : -1) * r.clientWidth * .9, behavior: "smooth" }); }
  });
  window.addEventListener("hashchange", () => {
    if (/^#\/k\/[^?]+\?/.test(location.hash) || /^#\/k\/[^?]+$/.test(location.hash) && route.lastList === location.hash.split("?")[0]) route.keepScroll = true;
    route.lastList = location.hash.startsWith("#/k/") ? location.hash.split("?")[0] : null;
    route();
  });
  $("#menuBtn").onclick = () => $("#drawer").classList.add("open");
  $("#drawerClose").onclick = () => $("#drawer").classList.remove("open");
  $("#drawer").onclick = e => { if (e.target.id === "drawer") $("#drawer").classList.remove("open"); };
  $("#searchToggle").onclick = () => { $("#header").classList.toggle("searching"); $("#searchInput").focus(); };
  $("#searchForm").onsubmit = e => { e.preventDefault(); const q = $("#searchInput").value.trim(); if (q) { location.hash = `#/k/ara?q=${encodeURIComponent(q)}`; $("#searchInput").blur(); } };
  $("#year").textContent = new Date().getFullYear();

  Promise.all([fetch("data/products.json", { cache: "no-cache" }).then(r => r.json()), fetch("data/images.json", { cache: "no-cache" }).then(r => r.json()).catch(() => ({}))])
    .then(([db, im]) => {
      DB = db; IMGN = im; buildNav(); badges(); route();
      // reviews arrive after the shop is already usable; patch them into the page once they do
      loadReviews().then(refreshReviewsUI);
    })
    .catch(() => { app.innerHTML = `<div class="empty"><h2>Ürünler yüklenemedi</h2><p>Sayfayı yenileyin ya da <a href="https://www.shopier.com/hvsneedleart">Shopier mağazamıza</a> gidin.</p></div>`; });
})();
