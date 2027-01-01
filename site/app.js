const dict = {
  en: {
    nav_features: 'Features',
    nav_compare: 'Store vs Full',
    nav_setup: '4K/8K Setup',
    nav_privacy: 'Privacy',
    hero_pill: '100% Free · Local-first',
    hero_title: 'Pick the exact media, save it at max quality.',
    hero_sub: 'Tap <strong>Ctrl × 2</strong> or click the extension icon, point at any photo or video — SaveAll grabs the sharpest stream and muxes Video + Audio locally on your machine.',
    cta_full: 'Download Full (GitHub)',
    cta_store: 'Compare Store build',
    hero_meta: 'Chrome, Edge, Brave, Chromium · No ads · No tracking',
    mock_lead: 'Select any photo or video directly on the page.',
    mock_btn: 'Pick media',
    mock_sc_title: 'Quick shortcut',
    mock_sc_desc: 'Tap Ctrl twice anywhere to toggle Pick mode.',
    feat_heading: 'Simpler, faster, only what you need',
    f1_title: '1-click Pick & Ctrl × 2',
    f1_desc: 'No noisy auto-scan lists. Point directly at the photo, video, Story, or chat clip you want — see thumbnail, duration, and file size instantly.',
    f2_title: 'Original quality & 4K / 8K',
    f2_desc: 'Prefers Max-Res images and highest-bitrate video. Full build reads every available 8K, 4K, 2K, 1080p, 720p, 480p, and Audio M4A tier on YouTube.',
    f3_title: 'Local Video + Audio muxing',
    f3_desc: 'Merges separate video and audio streams into a playable MP4 right inside your browser. Zero relay servers.',
    studio_note: 'Filter and select multiple files or check your download history. In Studio, convert images, export MP4 or M4A, make a GIF or save a video frame on your device.',
    plat_label: 'Supported sites',
    sites_note: 'Roadmap sites are experimental. Pick works with direct media on the page. Video playback alone does not guarantee a download. Some sites require sign-in. Only save content you have permission to download.',
    search_sites: 'Find a site',
    edition: 'Edition',
    all_sites: 'All',
    no_sites: 'No matching sites.',
    cmp_heading: 'Store vs Full build',
    cmp_col_feat: 'Feature',
    cmp_r1: 'Pick media + Ctrl × 2 shortcut',
    cmp_r2: 'Facebook, Instagram, TikTok, X, Pinterest',
    cmp_r3: 'Local Video + Audio MP4 muxing',
    cmp_r4: 'YouTube (Thumbnail, direct 360p, HD/4K/8K via companion)',
    cmp_r5: 'Extra install on first run',
    cmp_none: 'None',
    cmp_opt: 'Optional (YouTube HD/4K/8K only)',
    setup_heading: 'One-time companion setup for YouTube 4K / 8K',
    setup_lead: 'Facebook, Instagram, TikTok, X, Pinterest, and YouTube 360p / Thumbnail download directly without this step. Run once if you want free local 480p–8K downloads.',
    copy: 'Copy',
    copied: 'Copied',
    install_full: 'Extract the Full ZIP. In chrome://extensions/ enable Developer mode and select the folder containing manifest.json with Load unpacked. For high resolution video, download <a href="https://github.com/taict-dev/ex-SaveAll/releases/latest/download/saveall-companion.zip">saveall-companion.zip</a> and extract it to a permanent location.',
    run_host: 'Open a new terminal in the parent folder of companion and run the command below. On Linux, first install Node.js 18+, yt-dlp and FFmpeg with your package manager.',
    setup_note: 'Reload SaveAll (Full) after setup. The script uses the fixed ID <code>pdgjpakapfkglkbmcagigepcdjhpoifi</code> automatically.',
    priv_heading: 'Privacy',
    priv_desc: 'SaveAll processes files on your device. Your browser connects directly to the source site to retrieve media. When assembling audio or video, SaveAll may use a temporary file on your device. It removes the file when the download ends.',
    priv_link: 'Read the Store edition privacy policy',
  },
};

const originals = new Map();
let lang = 'vi';

const toggle = document.getElementById('langToggle');
toggle?.addEventListener('click', () => {
  lang = lang === 'vi' ? 'en' : 'vi';
  document.documentElement.lang = lang;
  toggle.textContent = lang === 'vi' ? 'EN' : 'VI';
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.dataset.i18n;
    if (!originals.has(el)) originals.set(el, el.innerHTML);
    el.innerHTML = lang === 'en' ? (dict.en[key] ?? originals.get(el)) : originals.get(el);
  });
});

document.querySelectorAll('.copy-btn').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const target = document.getElementById(btn.dataset.copy);
    if (!target) return;
    try {
      await navigator.clipboard.writeText(target.textContent ?? '');
      const prev = btn.textContent;
      btn.textContent = lang === 'en' ? dict.en.copied : 'Đã chép';
      setTimeout(() => { btn.textContent = prev; }, 1400);
    } catch {
      btn.textContent = 'Ctrl+C';
    }
  });
});

const siteGroups = [
  ['', ['Facebook', 'Instagram', 'Threads', 'TikTok', 'X (Twitter)', 'Pinterest', 'Reddit', 'Douyin', 'Bilibili', 'Shopee', 'Lazada', 'YouTube']],
  ['0.2', ['Xiaohongshu (Rednote)', 'Kuaishou', 'Lemon8', 'Bluesky', 'Tumblr']],
  ['0.3', ['Vimeo', 'Dailymotion', 'Weibo', 'Flickr']],
  ['0.4', ['Taobao', 'Tmall', '1688', 'AliExpress', 'Amazon', 'ArtStation', 'DeviantArt', 'Pixiv', 'Unsplash', 'Pexels', 'Pixabay', 'VK', 'Kwai', 'Imgur', 'Giphy', 'Tenor']],
  ['0.4', ['Behance', 'Dribbble', 'Mastodon (mastodon.social, mastodon.online)']],
];
const siteList = document.getElementById('site-list');
const search = document.getElementById('site-search');
const edition = document.getElementById('edition');

function renderSites() {
  const term = search.value.trim().toLowerCase();
  siteList.replaceChildren();
  for (const [version, names] of siteGroups) {
    for (const name of names) {
      const fullOnly = name === 'YouTube';
      if (fullOnly && edition.value === 'Store') continue;
      if (!name.toLowerCase().includes(term)) continue;
      const li = document.createElement('li');
      li.className = fullOnly ? 'chip chip-full' : 'chip';
      li.textContent = [name, fullOnly ? 'Full' : 'Store + Full', version].filter(Boolean).join(' · ');
      siteList.append(li);
    }
  }
  document.getElementById('no-sites').hidden = Boolean(siteList.childElementCount);
}
search.addEventListener('input', renderSites);
edition.addEventListener('change', renderSites);
renderSites();
