/* HV's Needle Art gallery. Visitors browse the pieces and leave reviews; nothing is sold on this site.
   Catalogue = data/products.json (story text and images only, synced from the Shopier listings). */
(() => {
  "use strict";
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const app = $("#app");
  const IG = "https://www.instagram.com/hvsneedleart/";
  const IG_DM = "https://ig.me/m/hvsneedleart";

  let DB = null;               // {categories, collections, products}
  let IMGN = {};               // product id -> local image count
  // customer reviews (Google Sheet + Apps Script web app; only approved ones are served)
  const REV = { api: "", list: [], loaded: false };
  // the site used to keep a list and favourites in the browser; drop what earlier visits left behind
  try { localStorage.removeItem("hvs_cart"); localStorage.removeItem("hvs_fav"); } catch { /* private mode */ }

  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const trLower = s => s.toLocaleLowerCase("tr-TR");
  const norm = s => trLower(s).normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ı/g, "i");

  /* ---------- product helpers ---------- */
  const byId = id => DB.products.find(p => p.id === id);
  const bySlug = s => DB.products.find(p => p.slug === s);
  const catName = id => (DB.categories.find(c => c.id === id) || DB.collections.find(c => c.id === id) || {}).name || "";
  function imgs(p, small) {
    const n = IMGN[p.id] || 0;
    const local = Array.from({ length: n }, (_, i) => `img/p/${p.slug}/${i + 1}${small ? "_s" : ""}.webp`);
    return local.length ? local : (p.fallback_images || []);
  }

  /* ---------- UI bits ---------- */
  let toastT;
  function toast(html) {
    const t = $("#toast"); t.innerHTML = html; t.classList.add("show");
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("show"), 3800);
  }
  const chevL = `<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>`;
  const chevR = `<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>`;

  function card(p) {
    const im = imgs(p, true);
    const n = revFor(p.id).length;
    return `<article class="card" data-pid="${p.id}">
      <a class="c-img" href="#/u/${p.slug}" aria-label="${esc(p.name)}">
        <img src="${im[0]}" alt="${esc(p.name)}" loading="lazy">
        ${im[1] ? `<img class="alt" src="${im[1]}" alt="" loading="lazy">` : ""}
      </a>
      <div class="tags">${p.is_new ? `<span class="tag new">Yeni</span>` : ""}</div>
      <a class="btn light quick" href="#/u/${p.slug}#yorumlar">${n ? "Yorumları oku" : "İlk yorumu yaz"}</a>
      <a class="c-body" href="#/u/${p.slug}">
        <div class="c-name">${esc(p.short || p.name)}</div>
        <div class="c-rate">${ratingLine(p.id, true) || `<span class="c-opts">Henüz yorum yok</span>`}</div>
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
    { href: "#/k/abajur", label: "Abajur" },
    { href: "#/k/bebek", label: "Bebek" },
    { href: "#/k/kisiye-ozel", label: "Kişiye Özel" },
    { href: "#/k/tum", label: "Tüm Çalışmalar" },
  ];
  const navImg = { yilbasi: "yilbasi", tablo: "tablo", abajur: "abajur", bebek: "bebek", "kisiye-ozel": "aile", tum: "kediler" };
  function buildNav() {
    $("#mainnav").innerHTML = NAV().map(n => `<a href="${n.href}" class="${n.hot ? "hot" : ""}">${n.label}</a>`).join("");
    $("#drawerNav").innerHTML = NAV().map(n => {
      const k = n.href.split("/").pop();
      return `<a href="${n.href}"><img src="img/h/${navImg[k]}_s.webp" alt="">${n.label}</a>`;
    }).join("") + `
      <a href="#/sayfa/yorumlar"><span class="sub">Yorumlar nasıl yayınlanır?</span></a>
      <a href="#/sayfa/hakkinda"><span class="sub">Hakkımızda</span></a>
      <a href="${IG}" target="_blank" rel="noopener"><span class="sub">Instagram @hvsneedleart</span></a>`;
    $("#footCats").innerHTML = NAV().map(n => `<li><a href="${n.href}">${n.label}</a></li>`).join("");
  }
  function markNav(hash) {
    $$(".mainnav a").forEach(a => a.classList.toggle("on", hash.startsWith(a.getAttribute("href"))));
    const tab = hash === "#/" || hash === "" ? "home" : hash.startsWith("#/k") || hash.startsWith("#/kategoriler") ? "cats" : hash.startsWith("#/sayfa/yorumlar") ? "rev" : "";
    $$(".tabbar a").forEach(a => a.classList.toggle("on", a.dataset.tab === tab));
  }

  /* ---------- pages ---------- */
  function home() {
    const P = DB.products;
    const yilbasi = P.filter(p => p.collections.includes("yilbasi"));
    const tablo = P.filter(p => p.category === "tablo" && !p.collections.includes("yilbasi"));
    const slides = [
      { cls: "dark", img: "yilbasi", eyebrow: "Yeni koleksiyon", title: "Yılbaşı<br><i>Koleksiyonu</i>", text: "Hello 2027! Geyik, penguen ve elf; ışıklara dolanmış kara kedi, tepesinde çam ağacı taşıyan kırmızı araba, ağaç süsleyen kediler.", href: "#/k/yilbasi", cta: "Koleksiyonu gör" },
      { cls: "cream", img: "aile", eyebrow: "Kişiye özel", title: "Ailenizin<br><i>portresi</i>", text: "Fotoğraftan çizilir, en az 8 iplik rengiyle katman katman işlenir. Doğum günü, yıl dönümü, ilk yaş için.", href: "#/u/aile-portresi-nakis-cerceve", cta: "İncele" },
      { cls: "ink", img: "bebek", eyebrow: "Nakış kasnak", title: "İsimli<br><i>kasnaklar</i>", text: "Bebek odası için isim ve doğum tarihli nakış kasnaklar.", href: "#/k/bebek", cta: "Kasnaklar" },
      { cls: "cream", img: "ataturk", eyebrow: "Nakış tablo", title: "Atatürk<br><i>portresi</i>", text: "Siyah-altın eskitme çerçevede, ilmek ilmek işlenmiş portre.", href: "#/u/ataturk-portresi-nakis-tablo", cta: "İncele" },
    ];
    const rounds = [["yilbasi", "Yılbaşı", "yilbasi"], ["tablo", "Nakış Tablolar", "tablo"], ["abajur", "Abajur", "abajur"], ["kisiye-ozel", "Aile Portresi", "aile"], ["bebek", "Bebek", "bebek"]];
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
      <div class="sec-head"><div><h2>Yılbaşı Koleksiyonu</h2><p>Yeni yıl için ilmek ilmek işlenen çalışmalar</p></div><a class="link-all" href="#/k/yilbasi">Tümünü gör</a></div>
      <div class="grid cols3">${yilbasi.map(card).join("")}</div>
    </section>

    <section class="sec wrap">
      <div class="tiles">
        <a class="tile" href="#/k/tablo"><img src="img/h/kitap_tablo.webp" alt="" loading="lazy"><div class="t-cap"><h3>Nakış Tablolar</h3><span>Keşfet</span></div></a>
        <a class="tile" href="#/k/kisiye-ozel"><img src="img/h/aile.webp" alt="" loading="lazy"><div class="t-cap"><h3>Kişiye Özel</h3><span>Keşfet</span></div></a>
        <a class="tile" href="#/k/bebek"><img src="img/h/bebek.webp" alt="" loading="lazy"><div class="t-cap"><h3>Bebek</h3><span>Keşfet</span></div></a>
      </div>
    </section>

    <section class="sec wrap">
      <div class="sec-head"><div><h2>Nakış Tablolar</h2><p>Çerçeveli nakış tablolarımız</p></div><a class="link-all" href="#/k/tablo">Tümünü gör</a></div>
      ${rail(tablo)}
    </section>

    <section class="band">
      <div class="b-img"><img src="img/h/detay_aile.webp" alt="Nakış detayı" loading="lazy"></div>
      <div class="b-txt">
        <span class="eyebrow" style="color:var(--bordo)">Sizden gelenler</span>
        <h2>Yorumunuzu<br>bekliyoruz</h2>
        <ol>
          <li><span><b>Çalışmayı bulun.</b> Size ulaşan tabloyu ya da kasnağı açın.</span></li>
          <li><span><b>Puan verin, yazın.</b> Nakışı, renkleri, paketlemeyi; aklınızdan geçeni.</span></li>
          <li><span><b>Yayınlanır.</b> Yorumunuz kontrol edildikten sonra o çalışmanın sayfasında görünür.</span></li>
        </ol>
        <a class="btn" href="#/k/tum" style="align-self:flex-start">Çalışmalara göz atın</a>
      </div>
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
    } catch { /* the gallery works without reviews; the form says so if it cannot send */ }
  }
  // reviews load after the page is drawn: patch them in without redrawing the page
  function refreshReviewsUI() {
    renderHomeReviews();
    $$(".card").forEach(c => {
      const pid = c.dataset.pid, box = $(".c-rate", c), q = $(".quick", c);
      if (!pid || !box) return;
      const line = ratingLine(pid, true);
      if (line) { box.innerHTML = line; if (q) q.textContent = "Yorumları oku"; }
    });
    const slug = (location.hash.match(/^#\/u\/([^?#]+)/) || [])[1];
    const p = slug && bySlug(decodeURIComponent(slug));
    if (p && $("#yorumlar")) {
      const open = $("#revForm") && !$("#revForm").hidden;
      reviewSection(p);
      if (open) openForm(false);
      const h1 = $(".info h1");
      if (h1 && !$(".rating-link") && revFor(p.id).length) h1.insertAdjacentHTML("afterend", `<a href="#yorumlar" class="rating-link">${ratingLine(p.id)}</a>`);
      const cnt = $("#revCount"); if (cnt) cnt.textContent = revCountText(p);
    }
  }
  function renderHomeReviews() {
    const box = $("#homeReviews"); if (!box) return;
    const list = REV.list.filter(r => byId(r.pid)).slice(0, 8);
    if (!list.length) { box.innerHTML = ""; return; }
    box.innerHTML = `<div class="sec-head"><div><h2>Sizden gelenler</h2><p>${stars(avg(REV.list))} &nbsp;${avg(REV.list).toFixed(1).replace(".", ",")} / 5 · ${REV.list.length} değerlendirme</p></div></div>
      <div class="rev-rail">${list.map(r => reviewItem(r, true)).join("")}</div>`;
  }
  const revCountText = p => { const n = revFor(p.id).length; return n ? `${n} değerlendirme` : "Henüz yorum yok, ilk yorumu siz yazın"; };
  function openForm(scroll = true) {
    const form = $("#revForm"), btn = $("#revOpen");
    if (!form) { $("#yorumlar")?.scrollIntoView({ behavior: "smooth" }); return; }
    form.hidden = false; if (btn) btn.hidden = true;
    if (scroll) form.scrollIntoView({ behavior: "smooth", block: "center" });
  }
  function reviewSection(p) {
    const box = $("#yorumlar"); if (!box) return;
    const l = revFor(p.id), a = avg(l);
    const dist = [5, 4, 3, 2, 1].map(s => [s, l.filter(r => r.puan === s).length]);
    box.innerHTML = `<div class="sec-head"><div><h2>Değerlendirmeler</h2><p>${l.length ? `${l.length} değerlendirme` : "Bu çalışmayı ilk siz değerlendirin"}</p></div></div>
      <div class="rev-layout">
        <aside class="rev-sum">
          ${l.length ? `<div class="rev-avg"><b>${a.toFixed(1).replace(".", ",")}</b>${stars(a, "lg")}<span>${l.length} değerlendirme</span></div>
          <div class="rev-dist">${dist.map(([s, n]) => `<div><span>${s}</span>${STAR}<i><em style="width:${l.length ? n / l.length * 100 : 0}%"></em></i><span>${n}</span></div>`).join("")}</div>` :
          `<p class="rev-empty">Henüz yorum yok. Bu çalışma size ulaştıysa deneyiminizi paylaşın.</p>`}
          <button class="btn block" id="revOpen">Yorum yaz</button>
        </aside>
        <div>
          <form class="rev-form" id="revForm" hidden novalidate>
            <h3>Yorumunuzu yazın</h3>
            <div class="rf-stars" role="radiogroup" aria-label="Puanınız">${[1, 2, 3, 4, 5].map(s => `<button type="button" role="radio" aria-checked="false" data-s="${s}" aria-label="${s} yıldız">${STAR}</button>`).join("")}<span id="rfLbl">Puan verin</span></div>
            <label>Adınız<input id="rfName" maxlength="60" autocomplete="name" placeholder="Örn. Ayşe K."></label>
            <label>Yorumunuz<textarea id="rfText" maxlength="1500" placeholder="Nakış, renkler, paketleme, iletişim… Deneyiminizi anlatın."></textarea></label>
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
    $("#revOpen").onclick = () => openForm();
    $("#rfCancel").onclick = () => { form.hidden = true; $("#revOpen").hidden = false; };
    form.onsubmit = async e => {
      e.preventDefault();
      const msg = $("#rfMsg"), ad = $("#rfName").value.trim(), yorum = $("#rfText").value.trim();
      msg.className = "rf-msg err";
      if (!puan) return msg.textContent = "Lütfen yıldızlara dokunarak puan verin.";
      if (ad.length < 2) return msg.textContent = "Lütfen adınızı yazın.";
      if (yorum.length < 5) return msg.textContent = "Yorumunuz biraz kısa, birkaç kelime daha yazar mısınız?";
      if (!REV.api) return msg.textContent = "Yorumlar şu an alınamıyor, lütfen biraz sonra tekrar deneyin.";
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
  function listing(key, query) {
    const q = Object.fromEntries(new URLSearchParams(query || ""));
    let list, title, sub;
    if (key === "tum") { list = DB.products; title = "Tüm Çalışmalar"; }
    else if (key === "yeni") { list = DB.products.filter(p => p.is_new); title = "Yeni Çalışmalar"; }
    else if (key === "ara") { const t = norm(q.q || ""); list = DB.products.filter(p => norm(p.name + " " + catName(p.category) + " " + p.collections.map(catName).join(" ")).includes(t) || t.split(/\s+/).every(w => norm(p.name).includes(w))); title = `“${esc(q.q || "")}” için sonuçlar`; }
    else {
      const c = DB.categories.find(c => c.id === key), col = DB.collections.find(c => c.id === key);
      if (!c && !col) return notFound();
      list = c ? DB.products.filter(p => p.category === key) : DB.products.filter(p => p.collections.includes(key));
      title = (c || col).name; sub = (c || col).tagline;
    }
    app.innerHTML = `<div class="wrap">
      <nav class="crumbs"><a href="#/">Anasayfa</a> / <span>${title}</span></nav>
      <div class="list-head"><div><h1>${title}</h1>${sub ? `<div class="count">${esc(sub)}</div>` : ""}</div><span class="count">${list.length} çalışma</span></div>
      ${list.length ? `<div class="grid">${list.map(card).join("")}</div>` :
      `<div class="empty"><h2>Çalışma bulunamadı</h2><p>Başka bir kelimeyle aramayı deneyin.</p><a class="btn" href="#/k/tum">Tüm çalışmalar</a></div>`}</div>`;
  }

  function categoriesPage() {
    const items = [["yilbasi", "Yılbaşı Koleksiyonu", "yilbasi"], ["tablo", "Nakış Tablolar", "tablo"], ["abajur", "Abajur", "abajur"], ["kisiye-ozel", "Kişiye Özel Portreler", "aile"], ["bebek", "Bebek", "bebek"], ["tum", "Tüm Çalışmalar", "kediler"], ["yeni", "Yeni Çalışmalar", "kirmizi_araba"]];
    app.innerHTML = `<div class="wrap"><nav class="crumbs"><a href="#/">Anasayfa</a> / <span>Kategoriler</span></nav>
      <div class="list-head"><h1>Kategoriler</h1></div>
      <div class="cat-index">${items.map(([k, l, im]) => `<a class="tile" href="#/k/${k}" style="aspect-ratio:1"><img src="img/h/${im}_s.webp" alt="" loading="lazy"><div class="t-cap"><h3>${l}</h3></div></a>`).join("")}</div></div>`;
  }

  /* piece detail: gallery, story, reviews */
  function product(slug, jump) {
    const p = bySlug(slug); if (!p) return notFound();
    document.title = `${p.short || p.name} | HV's Needle Art`;
    const base = imgs(p, false), thumbs = imgs(p, true);
    const st = { img: 0 };
    const related = DB.products.filter(x => x.id !== p.id && (x.category === p.category || x.collections.some(c => p.collections.includes(c)))).slice(0, 8);
    const related2 = related.length >= 4 ? related : [...related, ...DB.products.filter(x => x.id !== p.id && !related.includes(x))].slice(0, 8);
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
          <div class="story">${p.story_html || ""}</div>
          <div class="rev-cta">
            <button class="btn primary block" id="writeRev">Yorum yaz</button>
            <a href="#yorumlar" class="rating-link rev-count" id="revCount">${revCountText(p)}</a>
          </div>
          <div class="acc">
            <details><summary>Soru sorun</summary><div class="acc-body"><p>Bu çalışmayla ilgili bir sorunuz mu var? <a href="${IG_DM}" target="_blank" rel="noopener"><b>Instagram'dan bize yazın</b></a>.</p></div></details>
          </div>
        </div>
      </div>
      <section class="sec" id="yorumlar"></section>
      <section class="sec"><div class="sec-head"><h2>Diğer çalışmalarımız</h2></div>${rail(related2)}</section>
    </div>`;

    function renderGallery() {
      st.img = Math.min(st.img, base.length - 1);
      $("#mainImg").src = base[st.img];
      $("#counter").textContent = `${st.img + 1} / ${base.length}`;
      $("#thumbs").innerHTML = thumbs.map((s, i) => `<button class="${i === st.img ? "on" : ""}" data-i="${i}" aria-label="${i + 1}. görsel"><img src="${s}" alt="" loading="lazy"></button>`).join("");
      $$("#thumbs button").forEach(b => b.onclick = () => { st.img = +b.dataset.i; renderGallery(); });
    }
    const stage = $("#stage");
    $(".s-nav.prev", stage).onclick = e => { e.stopPropagation(); st.img = (st.img - 1 + base.length) % base.length; renderGallery(); };
    $(".s-nav.next", stage).onclick = e => { e.stopPropagation(); st.img = (st.img + 1) % base.length; renderGallery(); };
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
    reviewSection(p);
    $("#writeRev").onclick = () => openForm();
    if (jump) requestAnimationFrame(() => $("#yorumlar")?.scrollIntoView());
  }

  const PAGES = {
    hakkinda: ["Hakkımızda", `<p class="lead">HV's Needle Art'ta her parça nakış makinemizde ilmek ilmek işlenir; tasarımdan çerçevelemeye kadar her adımla tek tek ilgileniyoruz. Çerçeveli nakış tablolar, kişiye özel portreler, bebek odası için isimli kasnaklar…</p>
      <p>Tasarımları isim, tarih, kısa bir söz ya da bambaşka bir çizimle kişiye göre hazırlıyoruz. Bu sitede çalışmalarımızı görebilir, size ulaşan parça hakkında yorumunuzu paylaşabilirsiniz.</p>
      <p>Her ilmek bir hikâye.</p>
      <p><a class="btn" href="${IG}" target="_blank" rel="noopener">Instagram'da bizi takip edin</a></p>`],
    yorumlar: ["Yorumlar nasıl yayınlanır?", `<ol>
      <li><b>Çalışmayı açın.</b> Size ulaşan tabloyu ya da kasnağı bulun, sayfasındaki “Yorum yaz”a dokunun.</li>
      <li><b>Puan verin ve yazın.</b> Adınızı ve deneyiminizi yazın. Telefon, adres gibi kişisel bilgileri yazmayın.</li>
      <li><b>Kontrol edilir, yayınlanır.</b> Her yorum okunduktan sonra o çalışmanın sayfasında görünür. Hakaret, reklam ya da konu dışı yorumlar yayınlanmaz.</li></ol>
      <p>Yorumunuzla ilgili bir sorunuz olursa <a href="${IG_DM}" target="_blank" rel="noopener"><b>Instagram'dan yazın</b></a>.</p>`],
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
    const [path0, query] = h.slice(1).split("?");
    const jump = /#yorumlar$/.test(path0);          // "#/u/<slug>#yorumlar" opens the piece at its reviews
    const parts = path0.replace(/#yorumlar$/, "").split("/").filter(Boolean);
    document.title = "HV's Needle Art | Nakış Tablolar ve Kasnaklar";
    clearInterval(heroTimer);
    $("#drawer").classList.remove("open");
    $("#header").classList.remove("searching");
    if (!parts.length) home();
    else if (parts[0] === "k") listing(decodeURIComponent(parts[1] || "tum"), query);
    else if (parts[0] === "u") product(decodeURIComponent(parts[1] || ""), jump);
    else if (parts[0] === "kategoriler") categoriesPage();
    else if (parts[0] === "sayfa") page(parts[1]);
    else if (parts[0] === "sepet" || parts[0] === "favoriler") { location.replace("#/k/tum"); return; }
    else notFound();
    markNav(h);
    if (!jump) window.scrollTo(0, 0);
  }

  document.addEventListener("click", e => {
    const rl = e.target.closest(".rating-link");
    if (rl) { e.preventDefault(); $("#yorumlar")?.scrollIntoView({ behavior: "smooth" }); return; }
    const rb = e.target.closest(".rail-btn");
    if (rb) { const r = rb.parentElement.querySelector(".rail"); r.scrollBy({ left: (rb.classList.contains("next") ? 1 : -1) * r.clientWidth * .9, behavior: "smooth" }); }
  });
  window.addEventListener("hashchange", route);
  $("#menuBtn").onclick = () => $("#drawer").classList.add("open");
  $("#drawerClose").onclick = () => $("#drawer").classList.remove("open");
  $("#drawer").onclick = e => { if (e.target.id === "drawer") $("#drawer").classList.remove("open"); };
  $("#searchToggle").onclick = () => { $("#header").classList.toggle("searching"); $("#searchInput").focus(); };
  $("#searchForm").onsubmit = e => { e.preventDefault(); const q = $("#searchInput").value.trim(); if (q) { location.hash = `#/k/ara?q=${encodeURIComponent(q)}`; $("#searchInput").blur(); } };
  $("#year").textContent = new Date().getFullYear();

  Promise.all([fetch("data/products.json", { cache: "no-cache" }).then(r => r.json()), fetch("data/images.json", { cache: "no-cache" }).then(r => r.json()).catch(() => ({}))])
    .then(([db, im]) => {
      DB = db; IMGN = im; buildNav(); route();
      // reviews arrive after the gallery is already usable; patch them into the page once they do
      loadReviews().then(refreshReviewsUI);
    })
    .catch(() => { app.innerHTML = `<div class="empty"><h2>Çalışmalar yüklenemedi</h2><p>Sayfayı yenileyin ya da <a href="${IG}">Instagram hesabımıza</a> göz atın.</p></div>`; });
})();
