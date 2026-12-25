const APP_VERSION = '2.20-dev';
const MAX_PAGES_PER_TICKET = 6;
const THEME_COLORS = {
  teal: '#1C7176',
  ocean: '#1D4ED8',
  indigo: '#4338CA',
  forest: '#15803D',
  plum: '#7E22CE',
  magenta: '#A21CAF',
  crimson: '#BE123C',
  slate: '#334155'
};
const CATEGORIES = {
  appliances: '🧺 Électroménager',
  tech: '💻 Informatique & High-Tech',
  diy: '🛠️ Bricolage & Jardin',
  auto: '🚗 Auto & Moto',
  home: '🛋️ Maison & Mobilier',
  leisure: '🚲 Sport & Loisirs',
  other: '📦 Autre'
};
const FUEL_TYPES = {
  sp95_e10: 'SP95-E10',
  sp98: 'SP98',
  diesel: 'Diesel (B7)',
  lpg: 'GPL',
  e85: 'E85',
  ev: 'Électrique (kWh)'
};
function getFuelTypeLabel(key) {
  return FUEL_TYPES[key] || FUEL_TYPES.sp95_e10;
}
function computeFuelConsumptionMap(fuelTickets) {
  const map = new Map();
  // Trier par date puis kilométrage croissant
  const sorted = [...fuelTickets]
    .filter(t => t.odometer && Number(t.odometer) > 0 && parseNumber(t.liters) > 0)
    .sort((a, b) => {
      const da = new Date(a.purchaseDate).getTime() || 0;
      const db = new Date(b.purchaseDate).getTime() || 0;
      if (da !== db) return da - db;
      return Number(a.odometer) - Number(b.odometer);
    });

  // Regrouper par famille (thermique vs électrique) pour ne pas mélanger L et kWh
  const prevByKind = { ice: null, ev: null };
  sorted.forEach(t => {
    const kind = t.fuelType === 'ev' ? 'ev' : 'ice';
    const prev = prevByKind[kind];
    const currOdo = Number(t.odometer);
    const currLiters = parseNumber(t.liters);
    if (prev) {
      const dist = currOdo - Number(prev.odometer);
      if (dist > 0 && dist < 5000) {
        const per100 = (currLiters / dist) * 100;
        const cost = parsePrice(t.price);
        map.set(t.id, { dist, per100, unit: kind === 'ev' ? 'kWh' : 'L', liters: currLiters, cost, costPerKm: cost > 0 ? cost / dist : 0 });
      }
    }
    prevByKind[kind] = t;
  });
  return map;
}

function getFuelUnit(key) {
  return key === 'ev' ? 'kWh' : 'L';
}
function parseNumber(val) {
  const raw = parseFloat(String(val || '').replace(',', '.'));
  return !Number.isNaN(raw) && raw > 0 ? raw : 0;
}
function formatNumber(val, decimals = 2) {
  return Number(val || 0).toLocaleString('fr-BE', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  });
}

const DB_NAME = 'GardeTicketDB';
const STORE_NAME = 'tickets';
let db;
let formPages = [];
let activePageIndex = 0;
let currentTicket = null;
let currentModalPageIndex = 0;
let currentFsPageIndex = 0;
let editingTicketId = null;
let currentFilter = 'all';
let currentCategoryFilter = 'all';
let currentProFilter = 'all'; // 'all' | 'perso' | 'pro'

function isProTicket(ticket) {
  return Boolean(ticket && ticket.isPro);
}
let currentSpace = 'warranty'; // 'warranty' | 'grocery' | 'fuel'
let currentStatsSpace = 'warranty'; // 'warranty' | 'grocery' | 'fuel'
let currentGroceryMonth = new Date().toISOString().slice(0, 7); // 'YYYY-MM'
let pendingImportItems = [];

function getCategoryLabel(catKey) {
  return CATEGORIES[catKey] || '';
}

function getCategoryPlainLabel(catKey) {
  const full = getCategoryLabel(catKey);
  return full ? full.replace(/^[^\p{L}\p{N}]+/u, '').trim() : '';
}

function getTicketPages(ticket) {
  if (!ticket) return [];
  if (Array.isArray(ticket.pages) && ticket.pages.length > 0) {
    return ticket.pages
      .filter(p => p && p.data)
      .map(p => ({
        data: p.data,
        mediaType: p.mediaType || (p.data.startsWith('data:application/pdf') ? 'pdf' : 'image')
      }));
  }
  if (ticket.image) {
    return [{
      data: ticket.image,
      mediaType: ticket.mediaType || (ticket.image.startsWith('data:application/pdf') ? 'pdf' : 'image')
    }];
  }
  return [];
}

const STORAGE_UNSAVED_KEY = 'gardeticket_unsaved_count';
const STORAGE_LAST_BACKUP_KEY = 'gardeticket_last_backup';
const STORAGE_REMINDER_DAYS_KEY = 'gardeticket_reminder_days';

function getReminderDays() {
  const saved = parseInt(localStorage.getItem(STORAGE_REMINDER_DAYS_KEY) || '30', 10);
  return [15, 30, 60].includes(saved) ? saved : 30;
}

function getUnsavedCount() {
  return parseInt(localStorage.getItem(STORAGE_UNSAVED_KEY) || '0', 10) || 0;
}

function incrementUnsavedCount(step = 1) {
  const next = Math.max(0, getUnsavedCount() + step);
  localStorage.setItem(STORAGE_UNSAVED_KEY, String(next));
  updateBackupStatusUI();
}

function markBackupDone() {
  localStorage.setItem(STORAGE_UNSAVED_KEY, '0');
  localStorage.setItem(STORAGE_LAST_BACKUP_KEY, new Date().toISOString().slice(0, 10));
  updateBackupStatusUI();
}

function updateBackupStatusUI(totalTicketsCount = null) {
  const unsaved = getUnsavedCount();
  const lastBackup = localStorage.getItem(STORAGE_LAST_BACKUP_KEY);

  // Pastilles sur les boutons Sauvegarder et Vers le cloud
  ['badge-unsaved-local', 'badge-unsaved-cloud'].forEach(id => {
    const badge = document.getElementById(id);
    if (!badge) return;
    if (unsaved > 0) {
      badge.textContent = unsaved > 99 ? '99+' : String(unsaved);
      badge.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
    }
  });

  // Texte du pied de page
  const footerEl = document.getElementById('footer-backup-status');
  if (footerEl) {
    if (lastBackup) {
      const [y, m, d] = lastBackup.split('-');
      const dateFr = `${d}/${m}/${y}`;
      const pendingTxt = unsaved > 0
        ? ` • <strong>${unsaved} modification${unsaved > 1 ? 's' : ''}</strong> en attente`
        : ' • Tout est à jour';
      footerEl.innerHTML = `💾 Dernière sauvegarde : <strong>${dateFr}</strong>${pendingTxt}.`;
    } else {
      footerEl.innerHTML = `💡 <strong>Aucune sauvegarde effectuée</strong> : pense à sauvegarder régulièrement tes tickets.`;
    }
  }

  // Bandeau d'alerte doux (>= 5 modifications ou >= 30 jours sans sauvegarde)
  const banner = document.getElementById('backup-alert-banner');
  if (!banner) return;

  let daysSince = 0;
  if (lastBackup) {
    daysSince = Math.floor((Date.now() - new Date(lastBackup).getTime()) / (1000 * 60 * 60 * 24));
  }

  const hasTickets = totalTicketsCount === null ? unsaved > 0 : totalTicketsCount > 0;
  const isOutdated = hasTickets && (!lastBackup || daysSince >= 30);

  if (unsaved >= 5) {
    banner.innerHTML = `<span>💾 ${unsaved} tickets modifiés depuis ta dernière sauvegarde</span><span class="alert-cta">Sauvegarder ↑</span>`;
    banner.classList.remove('hidden');
  } else if (isOutdated && unsaved > 0) {
    const delayTxt = lastBackup ? `il y a ${daysSince} j` : 'jamais effectuée';
    banner.innerHTML = `<span>💾 Dernière sauvegarde ${delayTxt} (${unsaved} modif${unsaved > 1 ? 's' : ''})</span><span class="alert-cta">Sauvegarder ↑</span>`;
    banner.classList.remove('hidden');
  } else {
    banner.classList.add('hidden');
  }
}

function initDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = (e) => {
      db = e.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = (e) => { db = e.target.result; resolve(db); };
    req.onerror = (e) => reject(e);
  });
}

function getTicketSpace(ticket) {
  if (ticket.type === 'grocery') return 'grocery';
  if (ticket.type === 'fuel') return 'fuel';
  return 'warranty';
}

// Détection précise du ticket blanc (Otsu + composante centrale + resserrement des bords)
function detectTicketBounds(sourceCanvas) {
  const w = sourceCanvas.width;
  const h = sourceCanvas.height;
  const sampleW = 160;
  const scale = sampleW / w;
  const sampleH = Math.max(40, Math.round(h * scale));

  const c = document.createElement('canvas');
  c.width = sampleW;
  c.height = sampleH;
  const ctx = c.getContext('2d');
  ctx.drawImage(sourceCanvas, 0, 0, sampleW, sampleH);
  const data = ctx.getImageData(0, 0, sampleW, sampleH).data;

  const total = sampleW * sampleH;
  const scores = new Uint8Array(total);
  const hist = new Array(256).fill(0);

  for (let i = 0, p = 0; p < total; i += 4, p++) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const luma = (r + g + b) / 3;
    const sat = Math.max(r, g, b) - Math.min(r, g, b);
    const val = Math.max(0, Math.min(255, Math.round(luma - sat * 1.6)));
    scores[p] = val;
    hist[val]++;
  }

  let sum = 0;
  for (let t = 0; t < 256; t++) sum += t * hist[t];
  let sumB = 0, wB = 0, maxVar = 0, threshold = 135;

  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const varBetween = wB * wF * (mB - mF) * (mB - mF);
    if (varBetween > maxVar) {
      maxVar = varBetween;
      threshold = t;
    }
  }
  threshold = Math.max(95, Math.min(215, threshold + 8));

  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  const cxMin = Math.floor(sampleW * 0.25);
  const cxMax = Math.floor(sampleW * 0.75);
  const cyMin = Math.floor(sampleH * 0.25);
  const cyMax = Math.floor(sampleH * 0.75);

  let bestMask = null;
  let bestBounds = null;
  let bestScore = 0;

  for (let y = 0; y < sampleH; y++) {
    for (let x = 0; x < sampleW; x++) {
      const startIdx = y * sampleW + x;
      if (visited[startIdx] || scores[startIdx] < threshold) continue;

      let head = 0, tail = 0;
      queue[tail++] = startIdx;
      visited[startIdx] = 1;

      let minX = x, maxX = x, minY = y, maxY = y;
      let area = 0, centerHits = 0;

      while (head < tail) {
        const curr = queue[head++];
        const cx = curr % sampleW;
        const cy = (curr - cx) / sampleW;

        area++;
        if (cx >= cxMin && cx <= cxMax && cy >= cyMin && cy <= cyMax) centerHits++;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        if (cx > 0) { const n = curr - 1; if (!visited[n] && scores[n] >= threshold) { visited[n] = 1; queue[tail++] = n; } }
        if (cx < sampleW - 1) { const n = curr + 1; if (!visited[n] && scores[n] >= threshold) { visited[n] = 1; queue[tail++] = n; } }
        if (cy > 0) { const n = curr - sampleW; if (!visited[n] && scores[n] >= threshold) { visited[n] = 1; queue[tail++] = n; } }
        if (cy < sampleH - 1) { const n = curr + sampleW; if (!visited[n] && scores[n] >= threshold) { visited[n] = 1; queue[tail++] = n; } }
      }

      if (centerHits > 0 && area > total * 0.015) {
        const blobScore = area + centerHits * 3;
        if (blobScore > bestScore) {
          bestScore = blobScore;
          bestBounds = { minX, maxX, minY, maxY };
          bestMask = new Uint8Array(total);
          for (let k = 0; k < tail; k++) bestMask[queue[k]] = 1;
        }
      }
    }
  }

  if (!bestBounds || !bestMask) {
    return { x: 0, y: 0, w, h };
  }

  let { minX, maxX, minY, maxY } = bestBounds;
  const rawW = maxX - minX + 1;
  const rawH = maxY - minY + 1;

  while (minY < maxY) {
    let cnt = 0;
    for (let x = minX; x <= maxX; x++) if (bestMask[minY * sampleW + x]) cnt++;
    if (cnt >= rawW * 0.45) break;
    minY++;
  }
  while (maxY > minY) {
    let cnt = 0;
    for (let x = minX; x <= maxX; x++) if (bestMask[maxY * sampleW + x]) cnt++;
    if (cnt >= rawW * 0.45) break;
    maxY--;
  }
  while (minX < maxX) {
    let cnt = 0;
    for (let y = minY; y <= maxY; y++) if (bestMask[y * sampleW + minX]) cnt++;
    if (cnt >= rawH * 0.45) break;
    minX++;
  }
  while (maxX > minX) {
    let cnt = 0;
    for (let y = minY; y <= maxY; y++) if (bestMask[y * sampleW + maxX]) cnt++;
    if (cnt >= rawH * 0.45) break;
    maxX--;
  }

  const boxW = maxX - minX;
  const boxH = maxY - minY;
  if (boxW < sampleW * 0.12 || boxH < sampleH * 0.12) {
    return { x: 0, y: 0, w, h };
  }

  const padX = Math.max(2, Math.round(boxW * 0.03));
  const padY = Math.max(2, Math.round(boxH * 0.03));
  const sx = Math.max(0, Math.round((minX - padX) / scale));
  const sy = Math.max(0, Math.round((minY - padY) / scale));
  const sw = Math.min(w - sx, Math.round((boxW + padX * 2) / scale));
  const sh = Math.min(h - sy, Math.round((boxH + padY * 2) / scale));

  return { x: sx, y: sy, w: sw, h: sh };
}

function applyScannerFilter(canvas) {
  const ctx = canvas.getContext('2d');
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = imgData.data;

  for (let i = 0; i < d.length; i += 4) {
    const gray = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
    let val = (gray - 128) * 1.65 + 142;
    val = Math.max(0, Math.min(255, val));
    d[i] = d[i + 1] = d[i + 2] = val;
  }
  ctx.putImageData(imgData, 0, 0);
}

function processImage(dataUrl, mode, rotationDeg = 0, manualPct = null, bwMode = false) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const rotCanvas = document.createElement('canvas');
      const isSideways = rotationDeg === 90 || rotationDeg === 270;
      rotCanvas.width = isSideways ? img.height : img.width;
      rotCanvas.height = isSideways ? img.width : img.height;

      const rCtx = rotCanvas.getContext('2d');
      rCtx.translate(rotCanvas.width / 2, rotCanvas.height / 2);
      rCtx.rotate((rotationDeg * Math.PI) / 180);
      rCtx.drawImage(img, -img.width / 2, -img.height / 2);

      let crop = { x: 0, y: 0, w: rotCanvas.width, h: rotCanvas.height };

      if (mode === 'auto') {
        crop = detectTicketBounds(rotCanvas);
      } else if (mode === 'manual' && manualPct) {
        const sx = Math.round(rotCanvas.width * (manualPct.left / 100));
        const sy = Math.round(rotCanvas.height * (manualPct.top / 100));
        const sw = Math.max(20, Math.round(rotCanvas.width * (1 - (manualPct.left + manualPct.right) / 100)));
        const sh = Math.max(20, Math.round(rotCanvas.height * (1 - (manualPct.top + manualPct.bottom) / 100)));
        crop = { x: sx, y: sy, w: sw, h: sh };
      }

      const maxW = 1000;
      const scale = crop.w > maxW ? maxW / crop.w : 1;
      const outCanvas = document.createElement('canvas');
      outCanvas.width = Math.round(crop.w * scale);
      outCanvas.height = Math.round(crop.h * scale);

      const oCtx = outCanvas.getContext('2d');
      oCtx.drawImage(rotCanvas, crop.x, crop.y, crop.w, crop.h, 0, 0, outCanvas.width, outCanvas.height);

      if (bwMode) {
        applyScannerFilter(outCanvas);
      }

      resolve(outCanvas.toDataURL('image/jpeg', bwMode ? 0.72 : 0.78));
    };
    img.src = dataUrl;
  });
}

function escapeHTML(str) {
  return str.replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}

function sanitizeFileName(name, fallback = 'ticket') {
  return String(name || fallback)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '_')
    .replace(/^_+|_+$/g, '') || fallback;
}

function getWarrantyStatus(purchaseDate, years) {
  if (parseInt(years) === 99) {
    return { status: 'ok', label: 'À vie', endStr: 'Garantie à vie' };
  }
  const end = new Date(purchaseDate);
  end.setFullYear(end.getFullYear() + parseInt(years));
  const now = new Date();
  const diffDays = Math.ceil((end - now) / (1000 * 60 * 60 * 24));
  const endStr = end.toLocaleDateString('fr-BE');

  if (diffDays < 0) return { status: 'expired', label: 'Expirée', endStr };
  if (diffDays <= 90) return { status: 'warn', label: `${diffDays} j restants`, endStr };
  return { status: 'ok', label: `Fin : ${endStr}`, endStr };
}

function formatEuro(amount) {
  return amount.toLocaleString('fr-BE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
}

function parsePrice(val) {
  const raw = parseFloat(String(val || '').replace(',', '.'));
  return !Number.isNaN(raw) && raw > 0 ? raw : 0;
}

function formatMonthLabel(ym) {
  const [year, month] = ym.split('-').map(Number);
  const d = new Date(year, month - 1, 1);
  const label = d.toLocaleDateString('fr-BE', { month: 'long', year: 'numeric' });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function shiftMonth(ym, delta) {
  const [year, month] = ym.split('-').map(Number);
  const d = new Date(year, month - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function updateStoresDatalist(tickets) {
  const datalist = document.getElementById('stores-datalist');
  const stores = [...new Set(
    tickets
      .filter(t => getTicketSpace(t) === currentSpace)
      .map(t => (t.store || '').trim())
      .filter(Boolean)
  )].sort((a, b) => a.localeCompare(b, 'fr'));
  datalist.innerHTML = stores.map(s => `<option value="${escapeHTML(s)}">`).join('');

  const citiesDatalist = document.getElementById('cities-datalist');
  if (citiesDatalist) {
    const cities = [...new Set(
      tickets
        .map(t => (t.city || '').trim())
        .filter(Boolean)
    )].sort((a, b) => a.localeCompare(b, 'fr'));
    citiesDatalist.innerHTML = cities.map(c => `<option value="${escapeHTML(c)}">`).join('');
  }
}

function updateCategoryFilterOptions(warrantyTickets) {
  const select = document.getElementById('category-filter');
  if (!select) return;

  const counts = {};
  let uncategorizedCount = 0;

  warrantyTickets.forEach(t => {
    if (t.category && CATEGORIES[t.category]) {
      counts[t.category] = (counts[t.category] || 0) + 1;
    } else {
      uncategorizedCount++;
    }
  });

  Array.from(select.options).forEach(opt => {
    const val = opt.value;
    if (val === 'all') {
      opt.textContent = `🗂️ Toutes les catégories (${warrantyTickets.length})`;
    } else if (val === 'uncategorized') {
      opt.textContent = `— Non classé — (${uncategorizedCount})`;
    } else if (CATEGORIES[val]) {
      const c = counts[val] || 0;
      opt.textContent = c > 0 ? `${CATEGORIES[val]} (${c})` : CATEGORIES[val];
    }
  });
}

async function renderStats(space = currentStatsSpace) {
  currentStatsSpace = ['warranty', 'grocery', 'fuel'].includes(space) ? space : 'warranty';
  const isGroceryTab = currentStatsSpace === 'grocery';
  const isFuelTab = currentStatsSpace === 'fuel';

  const tabW = document.getElementById('stats-tab-warranty');
  const tabG = document.getElementById('stats-tab-grocery');
  const tabF = document.getElementById('stats-tab-fuel');
  if (tabW && tabG && tabF) {
    tabW.classList.toggle('active', currentStatsSpace === 'warranty');
    tabW.setAttribute('aria-selected', currentStatsSpace === 'warranty' ? 'true' : 'false');
    tabG.classList.toggle('active', isGroceryTab);
    tabG.setAttribute('aria-selected', isGroceryTab ? 'true' : 'false');
    tabF.classList.toggle('active', isFuelTab);
    tabF.setAttribute('aria-selected', isFuelTab ? 'true' : 'false');
  }

  const container = document.getElementById('stats-content');
  const allTickets = await getAllTicketsAsync();

  const buildBarsHTML = (entries, maxVal, refTotal, options = {}) => {
    const { showAvg = false, isGroceryBar = false } = options;
    return entries.map(([label, d]) => {
      const metric = refTotal > 0 ? d.total : d.count;
      const pct = Math.max(4, Math.round((metric / maxVal) * 100));
      let rightText = `${d.count} ticket${d.count > 1 ? 's' : ''}`;
      if (d.total > 0) {
        const avgPart = showAvg && d.count > 1 ? ` • moy. ${formatEuro(d.total / d.count)}` : '';
        rightText = `${formatEuro(d.total)} (${d.count}${avgPart})`;
      }
      return `
        <div class="stat-bar-row">
          <div class="stat-bar-head">
            <span class="stat-bar-label">${escapeHTML(label)}</span>
            <span class="stat-bar-val">${rightText}</span>
          </div>
          <div class="stat-bar-track">
            <div class="stat-bar-fill${isGroceryBar ? ' grocery' : ''}" style="width: ${pct}%"></div>
          </div>
        </div>
      `;
    }).join('');
  };

  if (isFuelTab) {
    const fuelTickets = allTickets.filter(t => getTicketSpace(t) === 'fuel');
    if (fuelTickets.length === 0) {
      container.innerHTML = '<p class="empty-msg">Aucun ticket de carburant enregistré pour le moment.</p>';
      return;
    }

    let fuelTotal = 0;
    let fuelProTotal = 0;
    let totalLiters = 0;
    let evKwh = 0;
    let pricedCount = 0;
    let weightedPriceSum = 0;
    let weightedLiters = 0;
    const byMonth = {};
    const byStore = {};

    fuelTickets.forEach(t => {
      const price = parsePrice(t.price);
      const liters = parseNumber(t.liters);
      const unitPrice = parseNumber(t.pricePerLiter);
      const isEv = t.fuelType === 'ev';

      if (price > 0) {
        pricedCount++;
        fuelTotal += price;
        if (isProTicket(t)) fuelProTotal += price;
      }
      if (liters > 0) {
        if (isEv) evKwh += liters;
        else totalLiters += liters;
      }
      if (!isEv && liters > 0 && unitPrice > 0) {
        weightedPriceSum += liters * unitPrice;
        weightedLiters += liters;
      } else if (!isEv && liters > 0 && price > 0) {
        weightedPriceSum += price;
        weightedLiters += liters;
      }

      const ym = (t.purchaseDate || '').slice(0, 7);
      const monthKey = /^\d{4}-\d{2}$/.test(ym) ? ym : '0000-00';
      if (!byMonth[monthKey]) byMonth[monthKey] = { count: 0, total: 0 };
      byMonth[monthKey].count++;
      byMonth[monthKey].total += price;

      const storeName = (t.store || '').trim() || 'Station non précisée';
      if (!byStore[storeName]) byStore[storeName] = { count: 0, total: 0 };
      byStore[storeName].count++;
      byStore[storeName].total += price;
    });

    const validMonthKeys = Object.keys(byMonth).filter(k => k !== '0000-00');
    const monthCount = Math.max(validMonthKeys.length, 1);
    const avgPerMonth = fuelTotal / monthCount;
    const avgPricePerLiter = weightedLiters > 0 ? weightedPriceSum / weightedLiters : 0;

    const monthEntries = Object.entries(byMonth)
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([ym, d]) => [ym === '0000-00' ? 'Date inconnue' : formatMonthLabel(ym), d]);
    const maxMonthVal = Math.max(...monthEntries.map(([, d]) => (fuelTotal > 0 ? d.total : d.count)), 1);

    const storeEntries = Object.entries(byStore).sort((a, b) => (b[1].total - a[1].total) || (b[1].count - a[1].count));
    const maxStoreVal = Math.max(...storeEntries.map(([, d]) => (fuelTotal > 0 ? d.total : d.count)), 1);

    const consMap = computeFuelConsumptionMap(fuelTickets);
    const iceEntries = [...consMap.values()].filter(v => v.unit === 'L');
    const iceDist = iceEntries.reduce((acc, v) => acc + v.dist, 0);
    const iceLiters = iceEntries.reduce((acc, v) => acc + v.liters, 0);
    const iceCostEntries = iceEntries.filter(v => v.cost > 0);
    const iceCostSum = iceCostEntries.reduce((acc, v) => acc + v.cost, 0);
    const iceCostDist = iceCostEntries.reduce((acc, v) => acc + v.dist, 0);
    const avgConsumption = iceDist > 0 ? (iceLiters / iceDist) * 100 : 0;
    const avgCostPerKm = iceCostDist > 0 ? iceCostSum / iceCostDist : 0;

    const volTxt = evKwh > 0 && totalLiters === 0
      ? `${formatNumber(evKwh, 1)} kWh`
      : `${formatNumber(totalLiters, 1)} L${evKwh > 0 ? ' + ' + formatNumber(evKwh, 1) + ' kWh' : ''}`;

    container.innerHTML = `
      <div class="stat-section">
        <h4>⛽ Vue d'ensemble carburant</h4>
        <div class="stats-grid">
          <div class="stat-card">
            <span class="stat-num">${formatEuro(fuelTotal)}</span>
            <span class="stat-lbl">Total sur ${fuelTickets.length} plein${fuelTickets.length > 1 ? 's' : ''}${fuelProTotal > 0 ? ' • dont ' + formatEuro(fuelProTotal) + ' pro' : ''}</span>
          </div>
          <div class="stat-card">
            <span class="stat-num">${formatEuro(avgPerMonth)}</span>
            <span class="stat-lbl">Moyenne / mois (${monthCount} mois)</span>
          </div>
          <div class="stat-card">
            <span class="stat-num">${(totalLiters > 0 || evKwh > 0) ? volTxt : '—'}</span>
            <span class="stat-lbl">Volume total enregistré</span>
          </div>
          <div class="stat-card">
            <span class="stat-num">${avgPricePerLiter > 0 ? formatNumber(avgPricePerLiter, 3) + ' €/L' : '—'}</span>
            <span class="stat-lbl">Prix moyen pondéré / L</span>
          </div>
          ${avgConsumption > 0 ? `
          <div class="stat-card stat-card-wide">
            <span class="stat-num">📉 ${formatNumber(avgConsumption, 2)} L/100 km</span>
            <span class="stat-lbl">Consommation moyenne sur ${iceDist.toLocaleString('fr-BE')} km${avgCostPerKm > 0 ? ' • Coût moy. : ' + formatNumber(avgCostPerKm, 3) + ' €/km' : ''}</span>
          </div>` : ''}
        </div>
      </div>

      ${monthEntries.length ? `
      <div class="stat-section">
        <h4>📅 Dépenses mois par mois</h4>
        <div class="stat-bars">${buildBarsHTML(monthEntries, maxMonthVal, fuelTotal, { showAvg: true, isGroceryBar: true })}</div>
      </div>` : ''}

      ${storeEntries.length ? `
      <div class="stat-section">
        <h4>⛽ Répartition par station</h4>
        <div class="stat-bars">${buildBarsHTML(storeEntries, maxStoreVal, fuelTotal, { showAvg: true, isGroceryBar: true })}</div>
      </div>` : ''}
    `;
    return;
  }

  if (isGroceryTab) {
    const groceryTickets = allTickets.filter(t => getTicketSpace(t) === 'grocery');
    if (groceryTickets.length === 0) {
      container.innerHTML = '<p class="empty-msg">Aucun ticket de courses enregistré pour le moment.</p>';
      return;
    }

    let groceryTotal = 0;
    let groceryProTotal = 0;
    let pricedCount = 0;
    let maxTicket = 0;
    let maxTicketStore = '';
    const byMonth = {};
    const byStore = {};

    groceryTickets.forEach(t => {
      const price = parsePrice(t.price);
      if (price > 0) {
        pricedCount++;
        groceryTotal += price;
        if (isProTicket(t)) groceryProTotal += price;
        if (price > maxTicket) {
          maxTicket = price;
          maxTicketStore = (t.store || '').trim();
        }
      }

      const ym = (t.purchaseDate || '').slice(0, 7);
      const monthKey = /^\d{4}-\d{2}$/.test(ym) ? ym : '0000-00';
      if (!byMonth[monthKey]) byMonth[monthKey] = { count: 0, total: 0 };
      byMonth[monthKey].count++;
      byMonth[monthKey].total += price;

      const storeName = (t.store || '').trim() || 'Non précisé';
      if (!byStore[storeName]) byStore[storeName] = { count: 0, total: 0 };
      byStore[storeName].count++;
      byStore[storeName].total += price;
    });

    const validMonthKeys = Object.keys(byMonth).filter(k => k !== '0000-00');
    const monthCount = Math.max(validMonthKeys.length, 1);
    const avgPerMonth = groceryTotal / monthCount;
    const avgPerBasket = pricedCount > 0 ? groceryTotal / pricedCount : 0;

    const monthEntries = Object.entries(byMonth)
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([ym, d]) => [ym === '0000-00' ? 'Date inconnue' : formatMonthLabel(ym), d]);
    const maxMonthVal = Math.max(...monthEntries.map(([, d]) => (groceryTotal > 0 ? d.total : d.count)), 1);

    const storeEntries = Object.entries(byStore).sort((a, b) => (b[1].total - a[1].total) || (b[1].count - a[1].count));
    const maxStoreVal = Math.max(...storeEntries.map(([, d]) => (groceryTotal > 0 ? d.total : d.count)), 1);

    container.innerHTML = `
      <div class="stat-section">
        <h4>🛒 Vue d'ensemble des courses</h4>
        <div class="stats-grid">
          <div class="stat-card">
            <span class="stat-num">${formatEuro(groceryTotal)}</span>
            <span class="stat-lbl">Total sur ${groceryTickets.length} ticket${groceryTickets.length > 1 ? 's' : ''}${groceryProTotal > 0 ? ' • dont ' + formatEuro(groceryProTotal) + ' pro' : ''}</span>
          </div>
          <div class="stat-card">
            <span class="stat-num">${formatEuro(avgPerMonth)}</span>
            <span class="stat-lbl">Moyenne / mois (${monthCount} mois)</span>
          </div>
          <div class="stat-card">
            <span class="stat-num">${formatEuro(avgPerBasket)}</span>
            <span class="stat-lbl">Panier moyen (${pricedCount} chiffré${pricedCount > 1 ? 's' : ''})</span>
          </div>
          <div class="stat-card">
            <span class="stat-num">${maxTicket > 0 ? formatEuro(maxTicket) : '—'}</span>
            <span class="stat-lbl">Plus gros ticket${maxTicketStore ? ' (' + escapeHTML(maxTicketStore) + ')' : ''}</span>
          </div>
        </div>
      </div>

      ${monthEntries.length ? `
      <div class="stat-section">
        <h4>📅 Dépenses mois par mois</h4>
        <div class="stat-bars">${buildBarsHTML(monthEntries, maxMonthVal, groceryTotal, { showAvg: true, isGroceryBar: true })}</div>
      </div>` : ''}

      ${storeEntries.length ? `
      <div class="stat-section">
        <h4>🏪 Répartition par magasin</h4>
        <div class="stat-bars">${buildBarsHTML(storeEntries, maxStoreVal, groceryTotal, { showAvg: true, isGroceryBar: true })}</div>
      </div>` : ''}
    `;
    return;
  }

  // Onglet Garanties
  const warrantyTickets = allTickets.filter(t => getTicketSpace(t) === 'warranty');
  if (warrantyTickets.length === 0) {
    container.innerHTML = '<p class="empty-msg">Aucun ticket de garantie enregistré pour le moment.</p>';
    return;
  }

  let totalSpent = 0;
  let proSpent = 0;
  let activeSpent = 0;
  let pricedCount = 0;
  let activeCount = 0;
  const byYear = {};
  const byCategory = {};
  const byStore = {};

  warrantyTickets.forEach(t => {
    const w = getWarrantyStatus(t.purchaseDate, t.warrantyYears);
    const isUnderWarranty = w.status !== 'expired';
    if (isUnderWarranty) activeCount++;

    const price = parsePrice(t.price);
    if (price > 0) {
      pricedCount++;
      totalSpent += price;
      if (isProTicket(t)) proSpent += price;
      if (isUnderWarranty) activeSpent += price;
    }

    const year = (t.purchaseDate || '').slice(0, 4) || 'Inconnue';
    if (!byYear[year]) byYear[year] = { count: 0, total: 0 };
    byYear[year].count++;
    byYear[year].total += price;

    const catName = getCategoryLabel(t.category) || '— Non classé —';
    if (!byCategory[catName]) byCategory[catName] = { count: 0, total: 0 };
    byCategory[catName].count++;
    byCategory[catName].total += price;

    const storeName = (t.store || '').trim() || 'Non précisé';
    if (!byStore[storeName]) byStore[storeName] = { count: 0, total: 0 };
    byStore[storeName].count++;
    byStore[storeName].total += price;
  });

  const yearEntries = Object.entries(byYear).sort((a, b) => b[0].localeCompare(a[0]));
  const maxYearVal = Math.max(...yearEntries.map(([, d]) => (totalSpent > 0 ? d.total : d.count)), 1);

  const catEntries = Object.entries(byCategory).sort((a, b) => (b[1].total - a[1].total) || (b[1].count - a[1].count));
  const maxCatVal = Math.max(...catEntries.map(([, d]) => (totalSpent > 0 ? d.total : d.count)), 1);

  const storeEntries = Object.entries(byStore).sort((a, b) => (b[1].total - a[1].total) || (b[1].count - a[1].count));
  const maxStoreVal = Math.max(...storeEntries.map(([, d]) => (totalSpent > 0 ? d.total : d.count)), 1);

  container.innerHTML = `
    <div class="stat-section">
      <h4>🛡️ Équipements et garanties</h4>
      <div class="stats-grid">
        <div class="stat-card">
          <span class="stat-num">${warrantyTickets.length}</span>
          <span class="stat-lbl">Ticket${warrantyTickets.length > 1 ? 's' : ''} (${activeCount} sous garantie)</span>
        </div>
        <div class="stat-card">
          <span class="stat-num">${formatEuro(totalSpent)}</span>
          <span class="stat-lbl">Total suivi (${pricedCount} avec prix)${proSpent > 0 ? ' • dont ' + formatEuro(proSpent) + ' pro' : ''}</span>
        </div>
        <div class="stat-card stat-card-wide">
          <span class="stat-num">${formatEuro(activeSpent)}</span>
          <span class="stat-lbl">Valeur des appareils encore couverts par la garantie</span>
        </div>
      </div>
      ${yearEntries.length ? `<div class="stat-bars">${buildBarsHTML(yearEntries, maxYearVal, totalSpent)}</div>` : ''}
    </div>

    ${catEntries.length ? `
    <div class="stat-section">
      <h4>🗂️ Répartition par catégorie</h4>
      <div class="stat-bars">${buildBarsHTML(catEntries, maxCatVal, totalSpent, { showAvg: true })}</div>
    </div>` : ''}

    ${storeEntries.length ? `
    <div class="stat-section">
      <h4>🏪 Magasins (garanties)</h4>
      <div class="stat-bars">${buildBarsHTML(storeEntries, maxStoreVal, totalSpent, { showAvg: true })}</div>
    </div>` : ''}
  `;
}

function renderTickets() {
  const searchTerm = document.getElementById('search').value.toLowerCase();
  const tx = db.transaction(STORE_NAME, 'readonly');
  const store = tx.objectStore(STORE_NAME);

  store.getAll().onsuccess = (e) => {
    const rawAll = e.target.result || [];
    if (localStorage.getItem(STORAGE_UNSAVED_KEY) === null && rawAll.length > 0 && !localStorage.getItem(STORAGE_LAST_BACKUP_KEY)) {
      localStorage.setItem(STORAGE_UNSAVED_KEY, String(rawAll.length));
    }
    updateBackupStatusUI(rawAll.length);
    updateStoresDatalist(rawAll);

    const list = document.getElementById('tickets-list');
    list.innerHTML = '';

    const alertBanner = document.getElementById('expiry-alert-banner');

    if (currentSpace === 'fuel') {
      alertBanner.classList.add('hidden');
      const fuelAll = rawAll.filter(t => getTicketSpace(t) === 'fuel');

      const monthTickets = fuelAll.filter(t => (t.purchaseDate || '').startsWith(currentGroceryMonth));
      const monthTotal = monthTickets.reduce((acc, t) => acc + parsePrice(t.price), 0);
      const monthLiters = monthTickets.reduce((acc, t) => acc + (t.fuelType === 'ev' ? 0 : parseNumber(t.liters)), 0);

      document.getElementById('budget-title-lbl').textContent = 'Total carburant du mois';
      document.getElementById('grocery-month-label').textContent = formatMonthLabel(currentGroceryMonth);
      document.getElementById('grocery-month-total').textContent = formatEuro(monthTotal);
      document.getElementById('grocery-month-count').textContent = `${monthTickets.length} plein${monthTickets.length > 1 ? 's' : ''}`;
      document.getElementById('grocery-month-avg').textContent = monthLiters > 0
        ? `${formatNumber(monthLiters, 1)} L`
        : `Moy. : ${formatEuro(monthTickets.length > 0 ? monthTotal / monthTickets.length : 0)}`;

      const hasProFuel = fuelAll.some(isProTicket);
      const proBarF = document.getElementById('pro-filter-bar');
      if (proBarF) proBarF.classList.toggle('hidden', !hasProFuel);
      if (!hasProFuel) currentProFilter = 'all';

      const baseList = searchTerm ? fuelAll : monthTickets;
      const tickets = baseList
        .filter(t => {
          const matchPro = currentProFilter === 'all'
            || (currentProFilter === 'pro' && isProTicket(t))
            || (currentProFilter === 'perso' && !isProTicket(t));
          if (!matchPro) return false;
          if (!searchTerm) return true;
          return (t.name || '').toLowerCase().includes(searchTerm)
            || (t.store || '').toLowerCase().includes(searchTerm)
            || (t.city || '').toLowerCase().includes(searchTerm)
            || (t.notes || '').toLowerCase().includes(searchTerm)
            || getFuelTypeLabel(t.fuelType).toLowerCase().includes(searchTerm);
        })
        .sort((a, b) => new Date(b.purchaseDate) - new Date(a.purchaseDate));

      if (tickets.length === 0) {
        list.innerHTML = searchTerm
          ? '<p class="empty-msg">Aucun plein trouvé pour cette recherche.</p>'
          : `<p class="empty-msg">Aucun plein enregistré pour ${formatMonthLabel(currentGroceryMonth)}.</p>`;
        return;
      }

      const consMap = computeFuelConsumptionMap(fuelAll);

      tickets.forEach(ticket => {
        const pages = getTicketPages(ticket);
        const priceVal = parsePrice(ticket.price);
        const litersVal = parseNumber(ticket.liters);
        const pplVal = parseNumber(ticket.pricePerLiter);
        const unit = getFuelUnit(ticket.fuelType);
        const cons = consMap.get(ticket.id);
        const titleText = (ticket.store || '').trim() || ticket.name;
        const detailsParts = [];
        const isAutoFuelName = !ticket.name || ticket.name.trim().toLowerCase() === `plein — ${(ticket.store || '').trim()}`.toLowerCase() || ticket.name.trim().toLowerCase() === 'plein carburant';
        if (!isAutoFuelName) detailsParts.push(ticket.name.trim());
        detailsParts.push(new Date(ticket.purchaseDate).toLocaleDateString('fr-BE'));
        if (ticket.city && ticket.city.trim()) detailsParts.push(ticket.city.trim());
        if (litersVal > 0) detailsParts.push(`${formatNumber(litersVal, 2)} ${unit}`);
        if (pplVal > 0) detailsParts.push(`${formatNumber(pplVal, 3)} €/${unit}`);
        if (ticket.odometer) detailsParts.push(`${Number(ticket.odometer).toLocaleString('fr-BE')} km`);
        if (cons) detailsParts.push(`+${cons.dist.toLocaleString('fr-BE')} km`);
        if (ticket.notes) detailsParts.push(ticket.notes);

        const pills = [`<span class="fuel-pill">⛽ ${escapeHTML(getFuelTypeLabel(ticket.fuelType))}</span>`];
        if (cons) {
          pills.push(`<span class="cat-pill">📉 ${formatNumber(cons.per100, 2)} ${cons.unit}/100</span>`);
          if (cons.costPerKm > 0) pills.push(`<span class="cat-pill">💶 ${formatNumber(cons.costPerKm, 3)} €/km</span>`);
        }
        if (isProTicket(ticket)) pills.push('<span class="pro-pill">💼 Pro</span>');
        if (pages.length > 1) pills.push(`<span class="pages-pill">📑 ${pages.length} pages</span>`);

        const div = document.createElement('div');
        div.className = 'ticket-item fuel';
        div.innerHTML = `
          <div class="ticket-info">
            <h3>⛽ ${escapeHTML(titleText)}</h3>
            <p>${escapeHTML(detailsParts.join(' • '))}</p>
            <div class="ticket-pills">${pills.join('')}</div>
          </div>
          <span class="badge fuel">${priceVal > 0 ? formatEuro(priceVal) : 'Sans montant'}</span>
        `;
        div.onclick = () => openModal(ticket, null);
        list.appendChild(div);
      });
      return;
    }

    if (currentSpace === 'grocery') {
      alertBanner.classList.add('hidden');
      const groceryAll = rawAll.filter(t => getTicketSpace(t) === 'grocery');

      // Calcul du budget pour le mois sélectionné (ou global si recherche active)
      const monthTickets = groceryAll.filter(t => (t.purchaseDate || '').startsWith(currentGroceryMonth));
      const monthTotal = monthTickets.reduce((acc, t) => acc + parsePrice(t.price), 0);
      const monthAvg = monthTickets.length > 0 ? monthTotal / monthTickets.length : 0;

      document.getElementById('budget-title-lbl').textContent = 'Total courses du mois';
      document.getElementById('grocery-month-label').textContent = formatMonthLabel(currentGroceryMonth);
      document.getElementById('grocery-month-total').textContent = formatEuro(monthTotal);
      document.getElementById('grocery-month-count').textContent = `${monthTickets.length} ticket${monthTickets.length > 1 ? 's' : ''}`;
      document.getElementById('grocery-month-avg').textContent = `Moy. : ${formatEuro(monthAvg)}`;

      const hasProGrocery = groceryAll.some(isProTicket);
      const proBar = document.getElementById('pro-filter-bar');
      if (proBar) proBar.classList.toggle('hidden', !hasProGrocery);
      if (!hasProGrocery) currentProFilter = 'all';

      const baseList = searchTerm ? groceryAll : monthTickets;
      const tickets = baseList
        .filter(t => {
          const matchPro = currentProFilter === 'all'
            || (currentProFilter === 'pro' && isProTicket(t))
            || (currentProFilter === 'perso' && !isProTicket(t));
          if (!matchPro) return false;
          if (!searchTerm) return true;
          return (t.name || '').toLowerCase().includes(searchTerm)
            || (t.store || '').toLowerCase().includes(searchTerm)
            || (t.city || '').toLowerCase().includes(searchTerm)
            || (t.notes || '').toLowerCase().includes(searchTerm);
        })
        .sort((a, b) => new Date(b.purchaseDate) - new Date(a.purchaseDate));

      if (tickets.length === 0) {
        list.innerHTML = searchTerm
          ? '<p class="empty-msg">Aucun ticket de courses trouvé pour cette recherche.</p>'
          : `<p class="empty-msg">Aucun ticket de courses pour ${formatMonthLabel(currentGroceryMonth)}.</p>`;
        return;
      }

      tickets.forEach(ticket => {
        const pages = getTicketPages(ticket);
        const isPdf = pages.some(p => p.mediaType === 'pdf');
        const priceVal = parsePrice(ticket.price);
        const titleText = (ticket.store || '').trim() || ticket.name;
        const isAutoGroceryName = !ticket.name
          || ticket.name.trim().toLowerCase() === `courses — ${(ticket.store || '').trim()}`.toLowerCase()
          || ticket.name.trim().toLowerCase() === 'courses';
        const gDetailsParts = [];
        if (!isAutoGroceryName) gDetailsParts.push(ticket.name.trim());
        gDetailsParts.push(new Date(ticket.purchaseDate).toLocaleDateString('fr-BE'));
        if (ticket.city && ticket.city.trim()) gDetailsParts.push(ticket.city.trim());
        if (ticket.notes && ticket.notes.trim()) gDetailsParts.push(ticket.notes.trim());
        const gPills = [];
        if (isProTicket(ticket)) gPills.push('<span class="pro-pill">💼 Pro</span>');
        if (pages.length > 1) gPills.push(`<span class="pages-pill">📑 ${pages.length} pages</span>`);
        const pagesPill = gPills.length ? `<div class="ticket-pills">${gPills.join('')}</div>` : '';

        const div = document.createElement('div');
        div.className = 'ticket-item grocery';
        div.innerHTML = `
          <div class="ticket-info">
            <h3>🛒 ${escapeHTML(titleText)}</h3>
            <p>${escapeHTML(gDetailsParts.join(' • '))}</p>
            ${pagesPill}
          </div>
          <span class="badge grocery">${priceVal > 0 ? formatEuro(priceVal) : 'Sans montant'}</span>
        `;
        div.onclick = () => openModal(ticket, null);
        list.appendChild(div);
      });
      return;
    }

    // Espace Garanties (strictement isolé des tickets de courses)
    const allTickets = rawAll
      .filter(t => getTicketSpace(t) === 'warranty')
      .map(t => ({ ...t, warranty: getWarrantyStatus(t.purchaseDate, t.warrantyYears) }));

    updateCategoryFilterOptions(allTickets);

    const hasProWarranty = allTickets.some(isProTicket);
    const proBarW = document.getElementById('pro-filter-bar');
    if (proBarW) proBarW.classList.toggle('hidden', !hasProWarranty);
    if (!hasProWarranty) currentProFilter = 'all';

    const warnCount = allTickets.filter(t => t.warranty.status === 'warn').length;
    if (warnCount > 0 && currentFilter !== 'warn') {
      alertBanner.innerHTML = `<span>⚠️ ${warnCount} garantie${warnCount > 1 ? 's' : ''} arrive${warnCount > 1 ? 'nt' : ''} bientôt à échéance</span><span class="alert-cta">Voir →</span>`;
      alertBanner.classList.remove('hidden');
    } else {
      alertBanner.classList.add('hidden');
    }

    const tickets = allTickets
      .filter(t => {
        const catLabel = getCategoryLabel(t.category);
        const matchText = t.name.toLowerCase().includes(searchTerm)
          || (t.store || '').toLowerCase().includes(searchTerm)
          || (t.city || '').toLowerCase().includes(searchTerm)
          || (t.notes || '').toLowerCase().includes(searchTerm)
          || catLabel.toLowerCase().includes(searchTerm);
        const matchStatus = currentFilter === 'all' || t.warranty.status === currentFilter;
        const matchCategory = currentCategoryFilter === 'all'
          || (currentCategoryFilter === 'uncategorized' && (!t.category || !CATEGORIES[t.category]))
          || t.category === currentCategoryFilter;
        const matchPro = currentProFilter === 'all'
          || (currentProFilter === 'pro' && isProTicket(t))
          || (currentProFilter === 'perso' && !isProTicket(t));
        return matchText && matchStatus && matchCategory && matchPro;
      })
      .sort((a, b) => new Date(b.purchaseDate) - new Date(a.purchaseDate));

    if (tickets.length === 0) {
      list.innerHTML = '<p class="empty-msg">Aucun ticket trouvé avec ces filtres.</p>';
      return;
    }

    tickets.forEach(ticket => {
      const w = ticket.warranty;
      const pages = getTicketPages(ticket);
      const isPdf = pages.some(p => p.mediaType === 'pdf');
      const catLabel = getCategoryLabel(ticket.category);
      const pills = [];
      if (isProTicket(ticket)) pills.push('<span class="pro-pill">💼 Pro</span>');
      if (catLabel) pills.push(`<span class="cat-pill">${escapeHTML(catLabel)}</span>`);
      if (pages.length > 1) pills.push(`<span class="pages-pill">📑 ${pages.length} pages</span>`);

      const div = document.createElement('div');
      div.className = `ticket-item ${w.status}`;
      div.innerHTML = `
        <div class="ticket-info">
          <h3>${isPdf ? '📄 ' : ''}${escapeHTML(ticket.name)}</h3>
          <p>${ticket.store ? escapeHTML(ticket.store) + ' • ' : ''}${ticket.city ? escapeHTML(ticket.city) + ' • ' : ''}Acheté le ${new Date(ticket.purchaseDate).toLocaleDateString('fr-BE')}${ticket.price ? ' • ' + escapeHTML(ticket.price) + ' €' : ''}${ticket.notes ? ' • ' + escapeHTML(ticket.notes) : ''}</p>
          ${pills.length ? `<div class="ticket-pills">${pills.join('')}</div>` : ''}
        </div>
        <span class="badge ${w.status}">${w.label}</span>
      `;
      div.onclick = () => openModal(ticket, w);
      list.appendChild(div);
    });
  };
}

function renderModalPage(index = 0) {
  if (!currentTicket) return;
  const pages = getTicketPages(currentTicket);
  if (pages.length === 0) return;

  currentModalPageIndex = Math.max(0, Math.min(index, pages.length - 1));
  const activePage = pages[currentModalPageIndex];
  const isMulti = pages.length > 1;

  const pageNav = document.getElementById('modal-page-nav');
  const pageThumbs = document.getElementById('modal-page-thumbs');
  pageNav.classList.toggle('hidden', !isMulti);
  pageThumbs.classList.toggle('hidden', !isMulti);

  if (isMulti) {
    document.getElementById('modal-page-indicator').textContent = `Page ${currentModalPageIndex + 1} / ${pages.length}`;
    document.getElementById('btn-modal-prev-page').disabled = currentModalPageIndex === 0;
    document.getElementById('btn-modal-next-page').disabled = currentModalPageIndex === pages.length - 1;

    pageThumbs.innerHTML = pages.map((p, idx) => {
      const activeCls = idx === currentModalPageIndex ? ' active' : '';
      const inner = p.mediaType === 'pdf'
        ? `<span>📄 P.${idx + 1}</span>`
        : `<img src="${p.data}" alt="Page ${idx + 1}">`;
      return `<button type="button" class="modal-page-thumb${activeCls}" data-page-idx="${idx}" aria-label="Afficher la page ${idx + 1}">${inner}</button>`;
    }).join('');

    pageThumbs.querySelectorAll('.modal-page-thumb').forEach(btn => {
      btn.onclick = () => renderModalPage(parseInt(btn.dataset.pageIdx, 10));
    });
  }

  const imgWrap = document.getElementById('modal-img-wrap');
  const pdfBox = document.getElementById('modal-pdf-box');

  if (activePage.mediaType === 'pdf') {
    imgWrap.classList.add('hidden');
    pdfBox.classList.remove('hidden');
    const link = document.getElementById('btn-open-pdf');
    link.href = activePage.data;
    const suffix = isMulti ? `_p${currentModalPageIndex + 1}` : '';
    link.download = `${sanitizeFileName(currentTicket.name)}${suffix}.pdf`;
  } else {
    pdfBox.classList.add('hidden');
    imgWrap.classList.remove('hidden');
    document.getElementById('modal-img').src = activePage.data;
  }
}

function openModal(ticket, warranty) {
  currentTicket = ticket;
  const space = getTicketSpace(ticket);
  const isGrocery = space === 'grocery';
  const isFuel = space === 'fuel';
  const pages = getTicketPages(ticket);

  document.getElementById('modal-title').textContent = ticket.name;

  const reminderGroup = document.getElementById('reminder-group');
  const reminderSelect = document.getElementById('reminder-days');
  if (reminderSelect) reminderSelect.value = String(getReminderDays());
  if (isFuel) {
    const priceVal = parsePrice(ticket.price);
    const litersVal = parseNumber(ticket.liters);
    const pplVal = parseNumber(ticket.pricePerLiter);
    const unit = getFuelUnit(ticket.fuelType);
    const parts = [
      isProTicket(ticket) ? '💼 Pro' : '',
      getFuelTypeLabel(ticket.fuelType),
      ticket.store ? ticket.store : '',
      ticket.city ? ticket.city : '',
      `Plein du ${new Date(ticket.purchaseDate).toLocaleDateString('fr-BE')}`,
      litersVal > 0 ? `${formatNumber(litersVal, 2)} ${unit}` : '',
      pplVal > 0 ? `${formatNumber(pplVal, 3)} €/${unit}` : '',
      ticket.odometer ? `${Number(ticket.odometer).toLocaleString('fr-BE')} km` : '',
      priceVal > 0 ? formatEuro(priceVal) : ''
    ].filter(Boolean);
    document.getElementById('modal-details').textContent = parts.join(' • ');
    reminderGroup.classList.add('hidden');
  } else if (isGrocery) {
    const priceVal = parsePrice(ticket.price);
    document.getElementById('modal-details').textContent =
      `${isProTicket(ticket) ? '💼 Pro • ' : ''}${ticket.store ? ticket.store + (ticket.city ? ' (' + ticket.city + ')' : '') + ' — ' : (ticket.city ? ticket.city + ' — ' : '')}Courses du ${new Date(ticket.purchaseDate).toLocaleDateString('fr-BE')}${priceVal > 0 ? ' • ' + formatEuro(priceVal) : ''}`;
    reminderGroup.classList.add('hidden');
  } else {
    const catLabel = getCategoryLabel(ticket.category);
    document.getElementById('modal-details').textContent =
      `${isProTicket(ticket) ? '💼 Pro • ' : ''}${catLabel ? catLabel + ' • ' : ''}${ticket.store ? ticket.store + (ticket.city ? ' (' + ticket.city + ')' : '') + ' — ' : (ticket.city ? ticket.city + ' — ' : '')}Acheté le ${new Date(ticket.purchaseDate).toLocaleDateString('fr-BE')} (Fin garantie : ${warranty.endStr})`;
    if (parseInt(ticket.warrantyYears) === 99 || warranty.status === 'expired') {
      reminderGroup.classList.add('hidden');
    } else {
      reminderGroup.classList.remove('hidden');
    }
  }

  const notesEl = document.getElementById('modal-notes');
  if (ticket.notes && ticket.notes.trim()) {
    notesEl.textContent = `📝 ${ticket.notes.trim()}`;
    notesEl.classList.remove('hidden');
  } else {
    notesEl.classList.add('hidden');
  }

  const btnShare = document.getElementById('btn-share');
  btnShare.textContent = pages.length > 1 ? `📤 Partager (${pages.length})` : '📤 Partager';

  renderModalPage(0);
  document.getElementById('modal-ticket').showModal();
}

function escapeICS(str) {
  return (str || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
}

function formatICSDate(dateObj, timePart = '090000') {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}${m}${d}T${timePart}`;
}

function downloadWarrantyReminder(ticket, daysAhead = getReminderDays()) {
  if (getTicketSpace(ticket) !== 'warranty') return;
  const years = parseInt(ticket.warrantyYears);
  if (years === 99) return;

  const end = new Date(ticket.purchaseDate);
  end.setFullYear(end.getFullYear() + years);
  const endStr = end.toLocaleDateString('fr-BE');

  const safeDays = [15, 30, 60].includes(parseInt(daysAhead, 10)) ? parseInt(daysAhead, 10) : 30;
  const reminderDate = new Date(end);
  reminderDate.setDate(reminderDate.getDate() - safeDays);
  const now = new Date();
  if (reminderDate < now) {
    reminderDate.setTime(now.getTime());
    reminderDate.setDate(reminderDate.getDate() + 1);
  }

  const dtStamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const dtStart = formatICSDate(reminderDate, '090000');
  const dtEnd = formatICSDate(reminderDate, '093000');

  const descParts = [
    `La garantie de "${ticket.name}"${ticket.store ? ` (acheté chez ${ticket.store})` : ''} expire le ${endStr}.`
  ];
  if (ticket.notes && ticket.notes.trim()) {
    descParts.push(`Note / N° de série : ${ticket.notes.trim()}`);
  }
  descParts.push('Pense à vérifier ton appareil et retrouver ton justificatif dans GardeTicket.');

  const icsContent = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//GardeTicket//BlablaLinux//FR',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:gardeticket-${ticket.id}@blablalinux.be`,
    `DTSTAMP:${dtStamp}`,
    `DTSTART:${dtStart}`,
    `DTEND:${dtEnd}`,
    `SUMMARY:${escapeICS(`⚠️ Fin de garantie : ${ticket.name}`)}`,
    `DESCRIPTION:${escapeICS(descParts.join(' '))}`,
    'BEGIN:VALARM',
    'TRIGGER:-PT0M',
    'ACTION:DISPLAY',
    `DESCRIPTION:${escapeICS(`Fin de garantie bientôt : ${ticket.name}`)}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\r\n');

  const safeName = sanitizeFileName(ticket.name);
  const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `rappel-garantie-${safeName}-${safeDays}j.ics`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function escapeCSV(val) {
  const s = String(val ?? '').replace(/[\r\n]+/g, ' ').trim();
  return `"${s.replace(/"/g, '""')}"`;
}

async function exportTicketsCSV(space = currentStatsSpace) {
  const safeSpace = ['warranty', 'grocery', 'fuel'].includes(space) ? space : 'warranty';
  const isGrocery = safeSpace === 'grocery';
  const isFuel = safeSpace === 'fuel';
  const all = await getAllTicketsAsync();
  const rows = all
    .filter(t => getTicketSpace(t) === safeSpace)
    .sort((a, b) => new Date(b.purchaseDate) - new Date(a.purchaseDate));

  if (rows.length === 0) {
    alert(isFuel
      ? 'Aucun ticket de carburant à exporter.'
      : (isGrocery ? 'Aucun ticket de courses à exporter.' : 'Aucun ticket de garantie à exporter.'));
    return;
  }

  let headers = [];
  let lines = [];

  if (isFuel) {
    headers = ['Date', 'Station', 'Ville', 'Carburant', 'Litres/kWh', 'Prix/Unité (€)', 'Montant (€)', 'Compteur (km)', 'Pro', 'Note', 'Pages'];
    lines = rows.map(t => {
      const priceVal = parsePrice(t.price);
      const litersVal = parseNumber(t.liters);
      const pplVal = parseNumber(t.pricePerLiter);
      return [
        t.purchaseDate ? new Date(t.purchaseDate).toLocaleDateString('fr-BE') : '',
        t.store || '',
        t.city || '',
        getFuelTypeLabel(t.fuelType),
        litersVal > 0 ? litersVal.toFixed(2).replace('.', ',') : '',
        pplVal > 0 ? pplVal.toFixed(3).replace('.', ',') : '',
        priceVal > 0 ? priceVal.toFixed(2).replace('.', ',') : '',
        t.odometer || '',
        isProTicket(t) ? 'Oui' : 'Non',
        t.notes || '',
        getTicketPages(t).length
      ].map(escapeCSV).join(';');
    });
  } else if (isGrocery) {
    headers = ['Date', 'Magasin', 'Ville', 'Libellé', 'Montant (€)', 'Pro', 'Note', 'Pages'];
    lines = rows.map(t => {
      const priceVal = parsePrice(t.price);
      const priceStr = priceVal > 0 ? priceVal.toFixed(2).replace('.', ',') : '';
      return [
        t.purchaseDate ? new Date(t.purchaseDate).toLocaleDateString('fr-BE') : '',
        t.store || '',
        t.city || '',
        t.name || '',
        priceStr,
        isProTicket(t) ? 'Oui' : 'Non',
        t.notes || '',
        getTicketPages(t).length
      ].map(escapeCSV).join(';');
    });
  } else {
    headers = ['Nom', 'Magasin', 'Ville', 'Catégorie', "Date d'achat", 'Garantie (ans)', 'Fin garantie', 'Statut', 'Prix (€)', 'Pro', 'Note / N° de série', 'Pages'];
    lines = rows.map(t => {
      const years = parseInt(t.warrantyYears, 10) || 2;
      const w = getWarrantyStatus(t.purchaseDate, years);
      const priceVal = parsePrice(t.price);
      const priceStr = priceVal > 0 ? priceVal.toFixed(2).replace('.', ',') : '';
      const statusTxt = w.status === 'expired' ? 'Expirée' : (w.status === 'warn' ? 'Bientôt expirée' : 'En cours');
      return [
        t.name || '',
        t.store || '',
        t.city || '',
        getCategoryPlainLabel(t.category),
        t.purchaseDate ? new Date(t.purchaseDate).toLocaleDateString('fr-BE') : '',
        years === 99 ? 'À vie' : years,
        w.endStr,
        statusTxt,
        priceStr,
        isProTicket(t) ? 'Oui' : 'Non',
        t.notes || '',
        getTicketPages(t).length
      ].map(escapeCSV).join(';');
    });
  }

  const csvContent = '\uFEFF' + [headers.map(escapeCSV).join(';'), ...lines].join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const dateStr = new Date().toISOString().slice(0, 10);
  const prefix = isFuel ? 'carburant' : (isGrocery ? 'courses' : 'garanties');
  const a = document.createElement('a');
  a.href = url;
  a.download = `gardeticket-${prefix}-${dateStr}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Génération PDF récapitulatif 100 % locale (A4, multi-pages, sans dépendance externe)
function hexToPdfRgb(hex) {
  const clean = (hex || '#1C7176').replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return `${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)}`;
}

function encodePdfWinAnsi(str) {
  const cleaned = String(str || '').replace(/[\r\n\t\u00A0\u2007\u2009\u202F]+/g, ' ');
  const bytes = [];
  for (let i = 0; i < cleaned.length; i++) {
    const code = cleaned.charCodeAt(i);
    if (code === 0x20AC) {
      bytes.push(0x80); // Symbole Euro en WinAnsiEncoding
    } else if (code === 0x2019 || code === 0x2018) {
      bytes.push(0x27);
    } else if (code === 0x2013 || code === 0x2014) {
      bytes.push(0x2D);
    } else if (code === 0x2026) {
      bytes.push(0x2E, 0x2E, 0x2E);
    } else if (code >= 0x20 && code <= 0xFF) {
      bytes.push(code);
    } else {
      bytes.push(0x3F);
    }
  }
  return new Uint8Array(bytes);
}

function pdfTextLiteralBytes(str) {
  const raw = encodePdfWinAnsi(str);
  const out = [0x28]; // '('
  for (let i = 0; i < raw.length; i++) {
    const b = raw[i];
    if (b === 0x28 || b === 0x29 || b === 0x5C) {
      out.push(0x5C, b);
    } else {
      out.push(b);
    }
  }
  out.push(0x29); // ')'
  return new Uint8Array(out);
}

function wrapPdfLines(text, maxChars = 72, maxLines = 3) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines = [];
  let current = '';

  for (const word of words) {
    if (!current) {
      current = word.length > maxChars ? word.slice(0, maxChars - 1) + '...' : word;
    } else if ((current + ' ' + word).length <= maxChars) {
      current += ' ' + word;
    } else {
      lines.push(current);
      if (lines.length >= maxLines) break;
      current = word.length > maxChars ? word.slice(0, maxChars - 1) + '...' : word;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

function dataUrlToJpegInfo(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const width = img.naturalWidth || img.width;
      const height = img.naturalHeight || img.height;
      let jpegUrl = dataUrl;

      if (!dataUrl.startsWith('data:image/jpeg')) {
        const c = document.createElement('canvas');
        c.width = width;
        c.height = height;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0);
        jpegUrl = c.toDataURL('image/jpeg', 0.85);
      }

      const b64 = jpegUrl.split(',')[1];
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      resolve({ width, height, bytes });
    };
    img.onerror = (err) => reject(err);
    img.src = dataUrl;
  });
}

async function generateTicketSummaryPDF(ticket) {
  const pages = getTicketPages(ticket);
  if (pages.length === 0) return;

  const ticketSpacePdf = getTicketSpace(ticket);
  const isGrocery = ticketSpacePdf === 'grocery';
  const isFuel = ticketSpacePdf === 'fuel';
  const activeTheme = localStorage.getItem('gardeticket_theme') || 'teal';
  const primaryRgb = hexToPdfRgb(THEME_COLORS[activeTheme] || THEME_COLORS.teal);

  const pageAssets = [];
  for (const p of pages) {
    if (p.mediaType === 'image') {
      const info = await dataUrlToJpegInfo(p.data);
      pageAssets.push({ type: 'image', ...info });
    } else {
      pageAssets.push({ type: 'pdf' });
    }
  }

  const encoder = new TextEncoder();
  const strToBytes = (s) => encoder.encode(s);
  const concatByteArrays = (arrays) => {
    const total = arrays.reduce((acc, a) => acc + a.length, 0);
    const merged = new Uint8Array(total);
    let pos = 0;
    for (const a of arrays) {
      merged.set(a, pos);
      pos += a.length;
    }
    return merged;
  };

  // Construction du flux d'instructions PDF avec texte encodé en WinAnsi
  const createStreamBuilder = () => {
    const parts = [];
    return {
      cmd(line) {
        parts.push(strToBytes(line + '\n'));
      },
      text(fontKey, size, x, y, str, rgb = '0.06 0.09 0.16') {
        parts.push(strToBytes(`BT /${fontKey} ${size} Tf ${rgb} rg 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm `));
        parts.push(pdfTextLiteralBytes(str));
        parts.push(strToBytes(' Tj ET\n'));
      },
      toBytes() {
        return concatByteArrays(parts);
      }
    };
  };

  const A4_W = 595.28;
  const A4_H = 841.89;
  const MARGIN = 40;
  const CONTENT_W = A4_W - MARGIN * 2;

  const purchaseDateFr = new Date(ticket.purchaseDate).toLocaleDateString('fr-BE');
  const priceVal = parsePrice(ticket.price);
  const generatedFr = new Date().toLocaleDateString('fr-BE');
  const catPlain = getCategoryPlainLabel(ticket.category);

  const rows = [];
  rows.push({ label: isGrocery ? 'Libellé :' : 'Objet :', value: ticket.name || 'Non précisé' });
  if (ticket.store && ticket.store.trim()) {
    rows.push({ label: 'Magasin :', value: ticket.store.trim() });
  }
  if (ticket.city && ticket.city.trim()) {
    rows.push({ label: 'Ville :', value: ticket.city.trim() });
  }
  if (!isGrocery && catPlain) {
    rows.push({ label: 'Catégorie :', value: catPlain });
  }
  rows.push({ label: isFuel ? 'Date du plein :' : (isGrocery ? 'Date des courses :' : "Date d'achat :"), value: purchaseDateFr });

  if (isFuel) {
    rows.push({ label: 'Carburant :', value: getFuelTypeLabel(ticket.fuelType) });
    if (parseNumber(ticket.liters) > 0) rows.push({ label: 'Quantité :', value: `${formatNumber(ticket.liters, 2)} ${getFuelUnit(ticket.fuelType)}` });
    if (parseNumber(ticket.pricePerLiter) > 0) rows.push({ label: 'Prix unitaire :', value: `${formatNumber(ticket.pricePerLiter, 3)} €/${getFuelUnit(ticket.fuelType)}` });
    if (ticket.odometer) rows.push({ label: 'Compteur :', value: `${Number(ticket.odometer).toLocaleString('fr-BE')} km` });
  } else if (!isGrocery) {
    const years = parseInt(ticket.warrantyYears, 10) || 2;
    const w = getWarrantyStatus(ticket.purchaseDate, years);
    const durationTxt = years === 99 ? 'Garantie à vie' : `${years} an${years > 1 ? 's' : ''} (${w.endStr})`;
    rows.push({ label: 'Garantie :', value: durationTxt });
  }
  if (priceVal > 0) {
    rows.push({ label: 'Montant :', value: formatEuro(priceVal) });
  }
  if (ticket.notes && ticket.notes.trim()) {
    const noteLines = wrapPdfLines(ticket.notes.trim(), 66, 2);
    noteLines.forEach((ln, idx) => {
      rows.push({ label: idx === 0 ? 'Note / N° série :' : '', value: ln });
    });
  }
  rows.push({ label: 'Justificatifs :', value: `${pageAssets.length} page${pageAssets.length > 1 ? 's' : ''}` });

  // Objets PDF :
  // 1: Catalog, 2: Pages, 3: Helvetica, 4: Helvetica-Bold, 5..: XObjects images, puis Page + ContentStream par page
  const objects = new Map();
  let nextObjId = 5;

  const imageObjIds = pageAssets.map(asset => {
    if (asset.type !== 'image') return null;
    const id = nextObjId++;
    const header = strToBytes(
      `${id} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${asset.width} /Height ${asset.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${asset.bytes.length} >>\nstream\n`
    );
    const footer = strToBytes('\nendstream\nendobj\n');
    objects.set(id, concatByteArrays([header, asset.bytes, footer]));
    return id;
  });

  const pageObjIds = [];

  pageAssets.forEach((asset, idx) => {
    const sb = createStreamBuilder();
    const imgObjId = imageObjIds[idx];
    const xObjectEntries = [];

    if (idx === 0) {
      // Bandeau d'en-tête sur la page 1
      const headerH = 64;
      const headerY = A4_H - MARGIN - headerH;
      sb.cmd(`${primaryRgb} rg`);
      sb.cmd(`${MARGIN} ${headerY.toFixed(2)} ${CONTENT_W.toFixed(2)} ${headerH} re f`);

      const docTitle = isFuel ? 'RÉCAPITULATIF TICKET DE CARBURANT' : (isGrocery ? 'RÉCAPITULATIF TICKET DE COURSES' : 'DOSSIER DE GARANTIE — JUSTIFICATIF SAV');
      sb.text('F2', 14, MARGIN + 16, headerY + 38, docTitle, '1 1 1');
      sb.text('F1', 9.5, MARGIN + 16, headerY + 18, `Document généré localement par GardeTicket le ${generatedFr}`, '0.92 0.96 0.96');

      // Encadré des informations
      const rowH = 19;
      const boxPad = 14;
      const boxH = boxPad * 2 + rows.length * rowH;
      const boxY = headerY - 14 - boxH;

      sb.cmd('0.97 0.98 0.99 rg');
      sb.cmd('0.80 0.84 0.88 RG');
      sb.cmd('0.8 w');
      sb.cmd(`${MARGIN} ${boxY.toFixed(2)} ${CONTENT_W.toFixed(2)} ${boxH.toFixed(2)} re B`);

      let curY = boxY + boxH - boxPad - 12;
      rows.forEach(r => {
        if (r.label) {
          sb.text('F2', 10, MARGIN + 14, curY, r.label, '0.28 0.34 0.41');
        }
        sb.text('F1', 10, MARGIN + 135, curY, r.value, '0.06 0.09 0.16');
        curY -= rowH;
      });

      // Zone justificatif sous le tableau récapitulatif
      const captionY = boxY - 18;
      sb.text('F2', 10, MARGIN, captionY, `Justificatif (Page 1 / ${pageAssets.length})`, primaryRgb);

      const availTop = captionY - 10;
      const availBottom = MARGIN + 18;
      const availH = availTop - availBottom;

      if (asset.type === 'image' && imgObjId && availH > 60) {
        const scale = Math.min(CONTENT_W / asset.width, availH / asset.height);
        const drawW = asset.width * scale;
        const drawH = asset.height * scale;
        const drawX = MARGIN + (CONTENT_W - drawW) / 2;
        const drawY = availTop - drawH;

        sb.cmd('0.85 0.88 0.91 RG 0.6 w');
        sb.cmd(`${drawX.toFixed(2)} ${drawY.toFixed(2)} ${drawW.toFixed(2)} ${drawH.toFixed(2)} re S`);
        sb.cmd(`q ${drawW.toFixed(2)} 0 0 ${drawH.toFixed(2)} ${drawX.toFixed(2)} ${drawY.toFixed(2)} cm /Im0 Do Q`);
        xObjectEntries.push(`/Im0 ${imgObjId} 0 R`);
      } else if (asset.type === 'pdf') {
        const noticeH = 64;
        const noticeY = availTop - noticeH;
        sb.cmd('0.98 0.98 0.99 rg 0.75 0.80 0.85 RG 0.8 w');
        sb.cmd(`${MARGIN} ${noticeY.toFixed(2)} ${CONTENT_W.toFixed(2)} ${noticeH} re B`);
        sb.text('F2', 10, MARGIN + 16, noticeY + 38, 'Facture PDF originale (Page 1)', '0.06 0.09 0.16');
        sb.text('F1', 9.5, MARGIN + 16, noticeY + 20, 'Ce justificatif est un fichier PDF : pense à le joindre en pièce jointe avec ce dossier.', '0.35 0.41 0.49');
      }
    } else {
      // Pages suivantes (2..N)
      const topBarY = A4_H - MARGIN - 24;
      sb.text('F2', 11, MARGIN, topBarY + 6, `${ticket.name} — Justificatif (Page ${idx + 1} / ${pageAssets.length})`, primaryRgb);
      sb.cmd('0.82 0.85 0.89 RG 0.7 w');
      sb.cmd(`${MARGIN} ${topBarY.toFixed(2)} ${(MARGIN + CONTENT_W).toFixed(2)} ${topBarY.toFixed(2)} l S`);

      const availTop = topBarY - 14;
      const availBottom = MARGIN + 18;
      const availH = availTop - availBottom;

      if (asset.type === 'image' && imgObjId) {
        const scale = Math.min(CONTENT_W / asset.width, availH / asset.height);
        const drawW = asset.width * scale;
        const drawH = asset.height * scale;
        const drawX = MARGIN + (CONTENT_W - drawW) / 2;
        const drawY = availTop - drawH;

        sb.cmd('0.85 0.88 0.91 RG 0.6 w');
        sb.cmd(`${drawX.toFixed(2)} ${drawY.toFixed(2)} ${drawW.toFixed(2)} ${drawH.toFixed(2)} re S`);
        sb.cmd(`q ${drawW.toFixed(2)} 0 0 ${drawH.toFixed(2)} ${drawX.toFixed(2)} ${drawY.toFixed(2)} cm /Im0 Do Q`);
        xObjectEntries.push(`/Im0 ${imgObjId} 0 R`);
      } else {
        const noticeH = 72;
        const noticeY = availTop - noticeH;
        sb.cmd('0.98 0.98 0.99 rg 0.75 0.80 0.85 RG 0.8 w');
        sb.cmd(`${MARGIN} ${noticeY.toFixed(2)} ${CONTENT_W.toFixed(2)} ${noticeH} re B`);
        sb.text('F2', 10.5, MARGIN + 16, noticeY + 42, `Facture PDF originale (Page ${idx + 1} / ${pageAssets.length})`, '0.06 0.09 0.16');
        sb.text('F1', 9.5, MARGIN + 16, noticeY + 22, 'Ce justificatif est un fichier PDF : pense à le joindre en pièce jointe avec ce dossier.', '0.35 0.41 0.49');
      }
    }

    // Pied de page discret
    sb.text('F1', 8.5, MARGIN, MARGIN, `GardeTicket (BlablaLinux) — Page ${idx + 1} / ${pageAssets.length}`, '0.45 0.50 0.56');

    const streamBytes = sb.toBytes();
    const contentId = nextObjId++;
    const pageId = nextObjId++;
    pageObjIds.push(pageId);

    const contentHeader = strToBytes(`${contentId} 0 obj\n<< /Length ${streamBytes.length} >>\nstream\n`);
    const contentFooter = strToBytes('endstream\nendobj\n');
    objects.set(contentId, concatByteArrays([contentHeader, streamBytes, contentFooter]));

    const xObjDict = xObjectEntries.length ? `/XObject << ${xObjectEntries.join(' ')} >>` : '';
    const pageDict = `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4_W} ${A4_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> ${xObjDict} >> /Contents ${contentId} 0 R >>\nendobj\n`;
    objects.set(pageId, strToBytes(pageDict));
  });

  objects.set(1, strToBytes('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n'));
  objects.set(2, strToBytes(`2 0 obj\n<< /Type /Pages /Kids [${pageObjIds.map(id => `${id} 0 R`).join(' ')}] /Count ${pageObjIds.length} >>\nendobj\n`));
  objects.set(3, strToBytes('3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n'));
  objects.set(4, strToBytes('4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n'));

  const maxObjId = nextObjId - 1;
  const pdfChunks = [];
  const offsets = new Array(maxObjId + 1).fill(0);

  const headerBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2D, 0x31, 0x2E, 0x34, 0x0A, 0x25, 0xE2, 0xE3, 0xCF, 0xD3, 0x0A]);
  pdfChunks.push(headerBytes);
  let currentOffset = headerBytes.length;

  for (let id = 1; id <= maxObjId; id++) {
    offsets[id] = currentOffset;
    const objBytes = objects.get(id);
    pdfChunks.push(objBytes);
    currentOffset += objBytes.length;
  }

  const xrefOffset = currentOffset;
  let xrefStr = `xref\n0 ${maxObjId + 1}\n0000000000 65535 f \n`;
  for (let id = 1; id <= maxObjId; id++) {
    xrefStr += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  }
  xrefStr += `trailer\n<< /Size ${maxObjId + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  pdfChunks.push(strToBytes(xrefStr));

  const finalPdf = concatByteArrays(pdfChunks);
  const blob = new Blob([finalPdf], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const safeName = sanitizeFileName(ticket.name);
  const a = document.createElement('a');
  a.href = url;
  a.download = `dossier-${safeName}.pdf`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function setManualSlidersValues(page) {
  document.getElementById('crop-top').value = page ? page.cropTop : 0;
  document.getElementById('crop-bottom').value = page ? page.cropBottom : 0;
  document.getElementById('crop-left').value = page ? page.cropLeft : 0;
  document.getElementById('crop-right').value = page ? page.cropRight : 0;
}

function renderFormPagesUI() {
  const strip = document.getElementById('pages-strip');
  const thumbs = document.getElementById('pages-thumbs');
  const countLabel = document.getElementById('pages-count-label');
  const btnCamText = document.getElementById('btn-camera-text');
  const btnFileText = document.getElementById('btn-file-text');
  const camLabel = btnCamText.closest('.btn-upload');
  const fileLabel = btnFileText.closest('.btn-upload');

  const count = formPages.length;
  const reachedMax = count >= MAX_PAGES_PER_TICKET;

  if (count === 0) {
    strip.classList.add('hidden');
    btnCamText.textContent = '📷 Prendre une photo';
    btnFileText.textContent = '📁 Galerie / PDF';
    camLabel.classList.remove('disabled');
    fileLabel.classList.remove('disabled');
    document.getElementById('photo-preview').classList.add('hidden');
    document.getElementById('pdf-preview').classList.add('hidden');
    document.getElementById('crop-option').classList.add('hidden');
    document.getElementById('manual-crop-box').classList.add('hidden');
    return;
  }

  btnCamText.textContent = reachedMax ? '📷 Max 6 pages' : '➕ Photo page';
  btnFileText.textContent = reachedMax ? '📁 Max 6 pages' : '➕ Galerie / PDF';
  camLabel.classList.toggle('disabled', reachedMax);
  fileLabel.classList.toggle('disabled', reachedMax);

  strip.classList.remove('hidden');
  countLabel.textContent = `📑 ${count} / ${MAX_PAGES_PER_TICKET} page${count > 1 ? 's' : ''}`;

  thumbs.innerHTML = formPages.map((p, idx) => {
    const activeCls = idx === activePageIndex ? ' active' : '';
    const mediaHtml = p.mediaType === 'pdf'
      ? `<span class="page-thumb-pdf">📄<br>PDF</span>`
      : `<img src="${p.data}" alt="Page ${idx + 1}">`;
    return `
      <div class="page-thumb${activeCls}" data-idx="${idx}" role="button" tabindex="0" aria-label="Sélectionner la page ${idx + 1}">
        ${mediaHtml}
        <span class="page-thumb-num">P.${idx + 1}</span>
        <button type="button" class="page-thumb-del" data-del-idx="${idx}" aria-label="Supprimer la page ${idx + 1}">✕</button>
      </div>
    `;
  }).join('');

  thumbs.querySelectorAll('.page-thumb').forEach(el => {
    el.onclick = (ev) => {
      if (ev.target.closest('.page-thumb-del')) return;
      selectFormPage(parseInt(el.dataset.idx, 10));
    };
  });

  thumbs.querySelectorAll('.page-thumb-del').forEach(btn => {
    btn.onclick = (ev) => {
      ev.stopPropagation();
      removeFormPage(parseInt(btn.dataset.delIdx, 10));
    };
  });
}

function selectFormPage(index) {
  if (formPages.length === 0) {
    renderFormPagesUI();
    return;
  }
  activePageIndex = Math.max(0, Math.min(index, formPages.length - 1));
  const page = formPages[activePageIndex];
  renderFormPagesUI();

  const photoPreview = document.getElementById('photo-preview');
  const pdfPreview = document.getElementById('pdf-preview');
  const cropOption = document.getElementById('crop-option');
  const manualBox = document.getElementById('manual-crop-box');

  if (page.mediaType === 'pdf') {
    photoPreview.classList.add('hidden');
    cropOption.classList.add('hidden');
    manualBox.classList.add('hidden');
    pdfPreview.textContent = `📄 Facture PDF (Page ${activePageIndex + 1}) prête à être enregistrée`;
    pdfPreview.classList.remove('hidden');
  } else {
    pdfPreview.classList.add('hidden');
    cropOption.classList.remove('hidden');
    document.getElementById('auto-crop').checked = page.autoCrop;
    document.getElementById('bw-filter').checked = page.bwFilter;
    setManualSlidersValues(page);
    manualBox.classList.toggle('hidden', !page.manualMode);
    photoPreview.src = page.data;
    photoPreview.classList.remove('hidden');
  }
}

function removeFormPage(index) {
  formPages.splice(index, 1);
  if (formPages.length === 0) {
    activePageIndex = 0;
    renderFormPagesUI();
  } else {
    activePageIndex = Math.min(activePageIndex, formPages.length - 1);
    selectFormPage(activePageIndex);
  }
}

function updateFuelUnitLabels() {
  const type = document.getElementById('fuel-type').value;
  const isEv = type === 'ev';
  document.getElementById('label-fuel-liters').textContent = isEv ? 'Énergie (kWh)' : 'Litres (L)';
  document.getElementById('label-fuel-price-liter').textContent = isEv ? 'Prix / kWh (€)' : 'Prix / L (€)';
}

function syncFormUIForSpace(space = currentSpace) {
  const isGrocery = space === 'grocery';
  const isFuel = space === 'fuel';
  const stack = document.getElementById('form-fields-stack');
  const nameInput = document.getElementById('name');
  const storeInput = document.getElementById('store');
  const categoryWrap = document.getElementById('field-category-wrap');
  const warrantyWrap = document.getElementById('field-warranty-wrap');
  const fuelFields = document.getElementById('fuel-fields');

  stack.classList.toggle('grocery-order', isGrocery || isFuel);
  categoryWrap.classList.toggle('hidden', isGrocery || isFuel);
  warrantyWrap.classList.toggle('hidden', isGrocery || isFuel);
  fuelFields.classList.toggle('hidden', !isFuel);

  if (isFuel) {
    document.getElementById('label-store').textContent = 'Station *';
    storeInput.required = true;
    storeInput.placeholder = 'Ex : TotalEnergies, Q8, Shell, DATS 24...';

    document.getElementById('label-name').textContent = 'Libellé (optionnel)';
    nameInput.required = false;
    nameInput.placeholder = 'Ex : Plein complet (auto si vide)';

    document.getElementById('label-date').textContent = 'Date du plein *';
    document.getElementById('label-price').textContent = 'Montant total (€)';
    document.getElementById('price').placeholder = 'Ex : 68.40';
    document.getElementById('label-notes').textContent = 'Note (optionnel)';
    document.getElementById('notes').placeholder = 'Ex : Plein complet, trajet...';
    updateFuelUnitLabels();
  } else if (isGrocery) {
    document.getElementById('label-store').textContent = 'Magasin *';
    storeInput.required = true;
    storeInput.placeholder = 'Ex : Colruyt, Aldi, Delhaize, Lidl...';

    document.getElementById('label-name').textContent = 'Libellé (optionnel)';
    nameInput.required = false;
    nameInput.placeholder = 'Ex : Courses semaine (auto si vide)';

    document.getElementById('label-date').textContent = 'Date des courses *';
    document.getElementById('label-price').textContent = 'Montant total (€)';
    document.getElementById('price').placeholder = 'Ex : 64.50';
    document.getElementById('label-notes').textContent = 'Note (optionnel)';
    document.getElementById('notes').placeholder = 'Ex : Promo, liste, remarque...';
  } else {
    document.getElementById('label-name').textContent = "Nom de l'objet *";
    nameInput.required = true;
    nameInput.placeholder = 'Ex : Machine à laver, Grille-pain...';

    document.getElementById('label-store').textContent = 'Magasin';
    storeInput.required = false;
    storeInput.placeholder = 'Ex : Krëfel, Aldi...';

    document.getElementById('label-date').textContent = "Date d'achat *";
    document.getElementById('label-price').textContent = 'Prix (optionnel)';
    document.getElementById('price').placeholder = 'Ex : 299.99';
    document.getElementById('label-notes').textContent = 'Note / N° de série';
    document.getElementById('notes').placeholder = 'Ex : S/N 84920A';
  }
}

function resetFormState() {
  const form = document.getElementById('ticket-form');
  form.reset();
  editingTicketId = null;
  formPages = [];
  activePageIndex = 0;

  const isGrocery = currentSpace === 'grocery';
  const isFuel = currentSpace === 'fuel';
  syncFormUIForSpace(currentSpace);

  document.getElementById('category').value = '';
  document.getElementById('fuel-type').value = 'sp95_e10';
  document.getElementById('fuel-odometer').value = '';
  document.getElementById('fuel-liters').value = '';
  document.getElementById('fuel-price-liter').value = '';
  updateFuelUnitLabels();
  document.getElementById('is-pro').checked = false;
  document.getElementById('form-title').textContent = isFuel
    ? 'Nouveau ticket de carburant'
    : (isGrocery ? 'Nouveau ticket de courses' : 'Nouveau ticket de garantie');
  document.getElementById('file-req').textContent = '*';
  document.getElementById('purchase-date').valueAsDate = new Date();
  document.getElementById('auto-crop').checked = true;
  document.getElementById('bw-filter').checked = true;
  setManualSlidersValues(null);
  const ocrStatusReset = document.getElementById('ocr-status');
  if (ocrStatusReset) {
    ocrStatusReset.classList.add('hidden');
    ocrStatusReset.classList.remove('error');
    ocrStatusReset.textContent = '';
  }
  renderFormPagesUI();
}

function setActiveSpace(space) {
  currentSpace = ['warranty', 'grocery', 'fuel'].includes(space) ? space : 'warranty';
  const isGrocery = currentSpace === 'grocery';
  const isFuel = currentSpace === 'fuel';
  const isWarranty = currentSpace === 'warranty';

  document.getElementById('tab-warranty').classList.toggle('active', isWarranty);
  document.getElementById('tab-warranty').setAttribute('aria-selected', isWarranty ? 'true' : 'false');
  document.getElementById('tab-grocery').classList.toggle('active', isGrocery);
  document.getElementById('tab-grocery').setAttribute('aria-selected', isGrocery ? 'true' : 'false');
  document.getElementById('tab-fuel').classList.toggle('active', isFuel);
  document.getElementById('tab-fuel').setAttribute('aria-selected', isFuel ? 'true' : 'false');

  document.getElementById('btn-toggle-form').textContent = isFuel
    ? '+ Ajouter un ticket de carburant'
    : (isGrocery ? '+ Ajouter un ticket de courses' : '+ Ajouter un ticket de garantie');

  document.getElementById('grocery-budget-card').classList.toggle('hidden', isWarranty);
  document.getElementById('warranty-filters').classList.toggle('hidden', !isWarranty);
  document.getElementById('search').placeholder = isFuel
    ? '🔍 Rechercher une station, carburant ou note...'
    : (isGrocery ? '🔍 Rechercher un magasin ou une note...' : '🔍 Rechercher un objet, magasin, catégorie ou n° de série...');

  const list = document.getElementById('tickets-list');
  list.classList.remove('space-switch');
  void list.offsetWidth;
  list.classList.add('space-switch');

  const form = document.getElementById('ticket-form');
  if (!form.classList.contains('hidden')) {
    form.classList.add('hidden');
  }
  resetFormState();
  renderTickets();
}


// --- OCR local à la demande (Tesseract.js, Option 2 test sur dev) ---
let tesseractLoadPromise = null;
function loadTesseractScript() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  if (tesseractLoadPromise) return tesseractLoadPromise;
  tesseractLoadPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
    s.crossOrigin = 'anonymous';
    s.onload = () => resolve(window.Tesseract);
    s.onerror = () => {
      tesseractLoadPromise = null;
      reject(new Error('Impossible de charger Tesseract.js (vérifie la connexion et la CSP).'));
    };
    document.head.appendChild(s);
  });
  return tesseractLoadPromise;
}

function parseOcrAmount(raw) {
  const cleaned = String(raw || '').replace(/\s+/g, '').replace(',', '.');
  const val = parseFloat(cleaned);
  return (!Number.isNaN(val) && val > 0 && val < 50000) ? val : 0;
}

function extractOcrFields(text, space) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean);
  const upperText = lines.join('\n').toUpperCase();
  const result = {};

  // 1. Date (JJ/MM/AAAA, JJ-MM-AAAA, JJ.MM.AAAA ou JJ/MM/AA)
  const dateRegex = /\b(0?[1-9]|[12]\d|3[01])\s*[\/.\-,]\s*(0?[1-9]|1[0-2])\s*[\/.\-,]\s*(20\d{2}|\d{2})\b/;
  const currentYear = new Date().getFullYear();
  for (const line of lines) {
    const m = line.match(dateRegex);
    if (m) {
      const dd = m[1].padStart(2, '0');
      const mm = m[2].padStart(2, '0');
      const yy = m[3].length === 2 ? `20${m[3]}` : m[3];
      const yNum = parseInt(yy, 10);
      if (yNum >= 2015 && yNum <= currentYear + 1) {
        result.date = `${yy}-${mm}-${dd}`;
        break;
      }
    }
  }

  // 2. Montant total (priorité stricte aux lignes contenant un mot-clé de total/paiement)
  const priorityRe = /(TOTAL|NET\s*A\s*PAYER|A\s*PAYER|MONTANT|BANCONTACT|MASTERCARD|VISA|MAESTRO|CARTE|CB)/i;
  const ignoreRe = /(TVA|SOUS[\s-]*TOTAL|RENDU|REMISE|ECONOMIE|POINTS|FIDELITE|BON|TICKET)/i;
  const amountRe = /(\d{1,5}[.,]\d{2})\s*(?:€|EUR)?/g;

  const candidates = [];
  lines.forEach(line => {
    if (ignoreRe.test(line) && !priorityRe.test(line)) return;
    if (!priorityRe.test(line)) return;
    const matches = [...line.matchAll(amountRe)];
    if (matches.length > 0) {
      const val = parseOcrAmount(matches[matches.length - 1][1]);
      if (val > 0) candidates.push(val);
    }
  });
  if (candidates.length > 0) {
    result.total = Math.max(...candidates);
  }

  // 3. Carburant uniquement : volume (L / kWh), prix unitaire (€/L) et type
  if (space === 'fuel') {
    const volMatch = upperText.match(/(\d{1,3}[.,]\d{1,3})\s*(?:L|LTR|LITRE|LITRES|KWH)\b/);
    if (volMatch) {
      const v = parseOcrAmount(volMatch[1]);
      if (v > 0 && v < 250) result.liters = v;
    }

    const pplMatch = upperText.match(/(\d[.,]\d{3})\s*(?:€|EUR)?\s*(?:\/\s*(?:L|KWH)|€\/L)?/);
    if (pplMatch) {
      const p = parseFloat(pplMatch[1].replace(',', '.'));
      if (p >= 0.4 && p <= 4.5) result.pricePerLiter = p;
    }

    if (/\bSP\s*98\b|\bE5\b|\bSUPER\s*98\b/.test(upperText)) result.fuelType = 'sp98';
    else if (/\bSP\s*95\b|\bE10\b|\bEUROSUPER\b/.test(upperText)) result.fuelType = 'sp95_e10';
    else if (/\bDIESEL\b|\bB7\b|\bGAZOLE\b|\bGASOIL\b/.test(upperText)) result.fuelType = 'diesel';
    else if (/\bGPL\b|\bLPG\b/.test(upperText)) result.fuelType = 'lpg';
    else if (/\bE85\b|\bETHANOL\b/.test(upperText)) result.fuelType = 'e85';
    else if (/\bKWH\b/.test(upperText)) result.fuelType = 'ev';
  }

  // 4. Magasin connu (comparaison stricte avec les suggestions existantes)
  const storeOptions = [...document.querySelectorAll('#stores-datalist option')]
    .map(o => o.value.trim())
    .filter(s => s.length >= 3)
    .sort((a, b) => b.length - a.length);
  for (const s of storeOptions) {
    if (upperText.includes(s.toUpperCase())) {
      result.store = s;
      break;
    }
  }

  // 5. Ville connue ou code postal belge + ville (ex : 5000 Namur)
  const cityOptions = [...document.querySelectorAll('#cities-datalist option')]
    .map(o => o.value.trim())
    .filter(c => c.length >= 3)
    .sort((a, b) => b.length - a.length);
  for (const c of cityOptions) {
    if (upperText.includes(c.toUpperCase())) {
      result.city = c;
      break;
    }
  }
  if (!result.city) {
    const noiseWords = /^(RUE|AVENUE|AV|CHAUSSEE|BOULEVARD|PLACE|TEL|TVA|BTW|EUR|TOTAL|CODE|NUM|RECU|TICKET|ARTICLES|POINTS|MERCI)$/i;
    for (const line of lines) {
      const cpMatch = line.match(/^([1-9]\d{3})[ \t]+([A-ZÀ-Ÿ][a-zà-ÿ'-]{2,}|[A-ZÀ-Ÿ]{3,})(?:-[A-Za-zÀ-ÿ'-]+)*$/);
      if (cpMatch && !noiseWords.test(cpMatch[2])) {
        result.city = cpMatch[2].trim();
        break;
      }
    }
  }

  return result;
}

async function refreshActivePagePreview() {
  const page = formPages[activePageIndex];
  if (!page || page.mediaType !== 'image' || !page.rawImage) return;

  const manualBox = document.getElementById('manual-crop-box');
  const isManual = !manualBox.classList.contains('hidden');
  const isAuto = document.getElementById('auto-crop').checked;
  const isBw = document.getElementById('bw-filter').checked;

  page.manualMode = isManual;
  page.autoCrop = isAuto;
  page.bwFilter = isBw;
  page.cropTop = parseInt(document.getElementById('crop-top').value, 10) || 0;
  page.cropBottom = parseInt(document.getElementById('crop-bottom').value, 10) || 0;
  page.cropLeft = parseInt(document.getElementById('crop-left').value, 10) || 0;
  page.cropRight = parseInt(document.getElementById('crop-right').value, 10) || 0;

  let mode = 'none';
  let manualPct = null;

  if (isManual) {
    mode = 'manual';
    manualPct = {
      top: page.cropTop,
      bottom: page.cropBottom,
      left: page.cropLeft,
      right: page.cropRight
    };
  } else if (isAuto) {
    mode = 'auto';
  }

  page.data = await processImage(page.rawImage, mode, page.rotation, manualPct, isBw);
  document.getElementById('photo-preview').src = page.data;
  renderFormPagesUI();
}

function readFileAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (ev) => resolve(ev.target.result);
    reader.onerror = (err) => reject(err);
    reader.readAsDataURL(file);
  });
}

async function handleFileSelect(e) {
  const files = Array.from(e.target.files || []);
  if (files.length === 0) return;

  const remaining = MAX_PAGES_PER_TICKET - formPages.length;
  if (remaining <= 0) {
    alert(`Maximum ${MAX_PAGES_PER_TICKET} pages par ticket atteint.`);
    e.target.value = '';
    return;
  }

  const selectedFiles = files.slice(0, remaining);
  if (files.length > remaining) {
    alert(`Limite de ${MAX_PAGES_PER_TICKET} pages : seul(s) le(s) ${remaining} premier(s) fichier(s) ont été ajoutés.`);
  }

  for (const file of selectedFiles) {
    const dataUrl = await readFileAsDataURL(file);
    if (file.type === 'application/pdf') {
      formPages.push({
        mediaType: 'pdf',
        data: dataUrl,
        rawImage: '',
        rotation: 0,
        autoCrop: false,
        bwFilter: false,
        manualMode: false,
        cropTop: 0,
        cropBottom: 0,
        cropLeft: 0,
        cropRight: 0
      });
    } else {
      const processed = await processImage(dataUrl, 'auto', 0, null, true);
      formPages.push({
        mediaType: 'image',
        data: processed,
        rawImage: dataUrl,
        rotation: 0,
        autoCrop: true,
        bwFilter: true,
        manualMode: false,
        cropTop: 0,
        cropBottom: 0,
        cropLeft: 0,
        cropRight: 0
      });
    }
  }

  activePageIndex = formPages.length - 1;
  selectFormPage(activePageIndex);
  e.target.value = '';
}

function dataURLtoFile(dataUrl, filename) {
  const arr = dataUrl.split(',');
  const mime = arr[0].match(/:(.*?);/)[1];
  const bstr = atob(arr[1]);
  let n = bstr.length;
  const u8arr = new Uint8Array(n);
  while (n--) u8arr[n] = bstr.charCodeAt(n);
  return new File([u8arr], filename, { type: mime });
}

function getAllTicketsAsync() {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = (e) => resolve(e.target.result || []);
    req.onerror = (e) => reject(e);
  });
}

// Empreinte unique d'un ticket pour détecter les doublons même si l'ID a changé
function getTicketSignature(t) {
  const pagesCount = getTicketPages(t).length;
  return `${getTicketSpace(t)}|${(t.name || '').trim().toLowerCase()}|${t.purchaseDate || ''}|${(t.store || '').trim().toLowerCase()}|${t.price || ''}|${pagesCount}`;
}

function executeImport(items, replaceAll) {
  const tx = db.transaction(STORE_NAME, 'readwrite');
  const store = tx.objectStore(STORE_NAME);

  if (replaceAll) {
    store.clear();
    const seenSigs = new Set();
    let count = 0;
    items.forEach(item => {
      if (!item || !item.name || !item.purchaseDate) return;
      if (!item.type) item.type = 'warranty';
      const sig = getTicketSignature(item);
      if (seenSigs.has(sig)) return;
      seenSigs.add(sig);
      if (!item.id) item.id = Date.now().toString() + Math.random().toString(36).slice(2, 6);
      store.put(item);
      count++;
    });
    tx.oncomplete = () => {
      markBackupDone();
      alert(`${count} ticket(s) restauré(s) !`);
      renderTickets();
    };
  } else {
    store.getAll().onsuccess = (e) => {
      const existing = e.target.result;
      const existingIds = new Set(existing.map(t => t.id));
      const existingSigs = new Set(existing.map(getTicketSignature));
      let added = 0;
      let skipped = 0;

      items.forEach(item => {
        if (!item || !item.name || !item.purchaseDate) return;
        if (!item.type) item.type = 'warranty';
        const sig = getTicketSignature(item);
        if ((item.id && existingIds.has(item.id)) || existingSigs.has(sig)) {
          skipped++;
          return;
        }
        if (!item.id) item.id = Date.now().toString() + Math.random().toString(36).slice(2, 6);
        existingIds.add(item.id);
        existingSigs.add(sig);
        store.put(item);
        added++;
      });

      tx.oncomplete = () => {
        if (added > 0) incrementUnsavedCount(added);
        alert(`${added} nouveau(x) ticket(s) ajouté(s)${skipped > 0 ? ` (${skipped} doublon(s) ignoré(s))` : ''} !`);
        renderTickets();
      };
    };
  }
}

function applyColorTheme(themeName) {
  const validTheme = THEME_COLORS[themeName] ? themeName : 'teal';
  if (validTheme === 'teal') {
    delete document.documentElement.dataset.theme;
  } else {
    document.documentElement.dataset.theme = validTheme;
  }
  localStorage.setItem('gardeticket_theme', validTheme);

  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', THEME_COLORS[validTheme]);

  document.querySelectorAll('.theme-swatch').forEach(btn => {
    const isSelected = btn.dataset.theme === validTheme;
    btn.classList.toggle('active', isSelected);
    btn.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
  });
}

document.addEventListener('DOMContentLoaded', async () => {
  applyColorTheme(localStorage.getItem('gardeticket_theme') || 'teal');

  await initDB();
  setActiveSpace('warranty');

  // Navigation entre les espaces Garanties et Courses
  document.getElementById('tab-warranty').onclick = () => setActiveSpace('warranty');
  document.getElementById('tab-grocery').onclick = () => setActiveSpace('grocery');
  document.getElementById('tab-fuel').onclick = () => setActiveSpace('fuel');

  // Navigation mensuelle du budget courses
  document.getElementById('btn-prev-month').onclick = () => {
    currentGroceryMonth = shiftMonth(currentGroceryMonth, -1);
    renderTickets();
  };
  document.getElementById('btn-next-month').onclick = () => {
    currentGroceryMonth = shiftMonth(currentGroceryMonth, 1);
    renderTickets();
  };

  // Nettoyage des tickets de courses ou carburant de plus de 3 mois
  document.getElementById('btn-cleanup-grocery').onclick = async () => {
    const targetSpace = currentSpace === 'fuel' ? 'fuel' : 'grocery';
    const labelPlural = targetSpace === 'fuel' ? 'de carburant' : 'de courses';
    const cutoff = new Date();
    cutoff.setMonth(cutoff.getMonth() - 3);
    const cutoffStr = cutoff.toISOString().slice(0, 10);

    const all = await getAllTicketsAsync();
    const oldItems = all.filter(t => getTicketSpace(t) === targetSpace && (t.purchaseDate || '') < cutoffStr);

    if (oldItems.length === 0) {
      alert(`Aucun ticket ${labelPlural} de plus de 3 mois à nettoyer.`);
      return;
    }

    if (confirm(`Supprimer ${oldItems.length} ticket(s) ${labelPlural} datant de plus de 3 mois (avant le ${cutoff.toLocaleDateString('fr-BE')}) ?\n\nTes tickets de garanties ne seront pas touchés.`)) {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      oldItems.forEach(t => store.delete(t.id));
      tx.oncomplete = () => {
        incrementUnsavedCount(oldItems.length);
        renderTickets();
        alert(`${oldItems.length} ancien(s) ticket(s) ${labelPlural} supprimé(s).`);
      };
    }
  };

  if ('serviceWorker' in navigator) {
    let hadController = Boolean(navigator.serviceWorker.controller);
    let isRefreshing = false;

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController) {
        hadController = true;
        return;
      }
      if (isRefreshing) return;

      const formOpen = !document.getElementById('ticket-form').classList.contains('hidden');
      if (formOpen) {
        document.getElementById('update-banner').classList.remove('hidden');
      } else {
        isRefreshing = true;
        window.location.reload();
      }
    });

    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
      reg.update();
    }).catch(() => {});
  }

  document.getElementById('btn-reload-app').onclick = () => {
    window.location.reload();
  };

  // Menu déroulant de l'en-tête (regroupe Aide, Thème, Nouveautés et À venir)
  const btnMenu = document.getElementById('btn-menu');
  const headerMenu = document.getElementById('header-menu');
  const badgeMenuUpdate = document.getElementById('badge-menu-update');
  const closeHeaderMenu = () => {
    headerMenu.classList.add('hidden');
    btnMenu.setAttribute('aria-expanded', 'false');
  };
  btnMenu.onclick = (ev) => {
    ev.stopPropagation();
    const isHidden = headerMenu.classList.toggle('hidden');
    btnMenu.setAttribute('aria-expanded', isHidden ? 'false' : 'true');
  };
  // Sélecteur de thème par pastilles de couleur
  const btnTheme = document.getElementById('btn-theme');
  const themePicker = document.getElementById('theme-picker');
  const closeThemePicker = () => {
    themePicker.classList.add('hidden');
    btnTheme.setAttribute('aria-expanded', 'false');
  };

  document.addEventListener('click', (ev) => {
    if (!headerMenu.classList.contains('hidden') && !ev.target.closest('.header-menu-wrap')) {
      closeHeaderMenu();
    }
    if (!themePicker.classList.contains('hidden') && !ev.target.closest('#theme-picker') && !ev.target.closest('#btn-theme')) {
      closeThemePicker();
    }
  });
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      if (!headerMenu.classList.contains('hidden')) closeHeaderMenu();
      if (!themePicker.classList.contains('hidden')) closeThemePicker();
    }
  });

  btnTheme.onclick = () => {
    closeHeaderMenu();
    const isHidden = themePicker.classList.toggle('hidden');
    btnTheme.setAttribute('aria-expanded', isHidden ? 'false' : 'true');
  };
  document.querySelectorAll('.theme-swatch').forEach(btn => {
    btn.onclick = () => {
      applyColorTheme(btn.dataset.theme);
      closeThemePicker();
    };
  });

  // Modale des statistiques des achats
  const statsModal = document.getElementById('modal-stats');
  document.getElementById('btn-stats').onclick = async () => {
    await renderStats(currentSpace);
    statsModal.showModal();
  };
  document.getElementById('stats-tab-warranty').onclick = () => renderStats('warranty');
  document.getElementById('stats-tab-grocery').onclick = () => renderStats('grocery');
  document.getElementById('stats-tab-fuel').onclick = () => renderStats('fuel');
  document.getElementById('btn-export-csv').onclick = () => exportTicketsCSV(currentStatsSpace);
  document.getElementById('btn-close-stats').onclick = () => statsModal.close();

  // Modale des nouveautés (version actuelle)
  const changelogModal = document.getElementById('modal-changelog');
  const btnChangelog = document.getElementById('btn-changelog');
  const badgeNewVersion = document.getElementById('badge-new-version');
  if (localStorage.getItem('gardeticket_seen_version') !== APP_VERSION) {
    badgeNewVersion.classList.remove('hidden');
    badgeMenuUpdate.classList.remove('hidden');
    btnChangelog.classList.add('has-update');
    btnMenu.classList.add('has-update');
  }
  const openChangelog = () => {
    closeHeaderMenu();
    localStorage.setItem('gardeticket_seen_version', APP_VERSION);
    badgeNewVersion.classList.add('hidden');
    badgeMenuUpdate.classList.add('hidden');
    btnChangelog.classList.remove('has-update');
    btnMenu.classList.remove('has-update');
    changelogModal.showModal();
  };
  btnChangelog.onclick = openChangelog;
  document.getElementById('btn-version-footer').onclick = openChangelog;
  document.getElementById('btn-close-changelog').onclick = () => changelogModal.close();

  // Modale des futures fonctionnalités
  const roadmapModal = document.getElementById('modal-roadmap');
  document.getElementById('btn-roadmap').onclick = () => {
    closeHeaderMenu();
    roadmapModal.showModal();
  };
  document.getElementById('btn-close-roadmap').onclick = () => roadmapModal.close();

  const form = document.getElementById('ticket-form');

  document.getElementById('btn-toggle-form').onclick = () => {
    if (!form.classList.contains('hidden')) {
      form.classList.add('hidden');
      resetFormState();
    } else {
      resetFormState();
      form.classList.remove('hidden');
    }
  };

  document.getElementById('btn-cancel').onclick = () => {
    form.classList.add('hidden');
    resetFormState();
  };

  document.getElementById('photo-camera').onchange = handleFileSelect;
  document.getElementById('photo-file').onchange = handleFileSelect;

  document.getElementById('auto-crop').onchange = () => {
    document.getElementById('manual-crop-box').classList.add('hidden');
    refreshActivePagePreview();
  };

  document.getElementById('bw-filter').onchange = () => refreshActivePagePreview();

  document.getElementById('btn-manual-crop').onclick = () => {
    const box = document.getElementById('manual-crop-box');
    box.classList.toggle('hidden');
    if (!box.classList.contains('hidden')) {
      document.getElementById('auto-crop').checked = false;
    }
    refreshActivePagePreview();
  };

  ['crop-top', 'crop-bottom', 'crop-left', 'crop-right'].forEach(id => {
    document.getElementById(id).oninput = () => refreshActivePagePreview();
  });

  document.getElementById('btn-rotate').onclick = () => {
    const page = formPages[activePageIndex];
    if (!page || page.mediaType !== 'image') return;
    page.rotation = (page.rotation + 90) % 360;
    refreshActivePagePreview();
  };

  // Reconnaissance OCR locale à la demande (v2.20-dev)
  const btnOcr = document.getElementById('btn-ocr');
  const ocrStatus = document.getElementById('ocr-status');
  if (btnOcr && ocrStatus) {
    btnOcr.onclick = async () => {
      const page = formPages[activePageIndex];
      if (!page || page.mediaType !== 'image') return;

      btnOcr.disabled = true;
      ocrStatus.classList.remove('hidden', 'error');
      ocrStatus.textContent = '⏳ Chargement du moteur OCR...';

      try {
        const Tesseract = await loadTesseractScript();
        const res = await Tesseract.recognize(page.data, 'fra', {
          logger: (m) => {
            if (m.status === 'recognizing text' && typeof m.progress === 'number') {
              ocrStatus.textContent = `🔍 Lecture du ticket... ${Math.round(m.progress * 100)} %`;
            } else if (m.status === 'loading language traineddata') {
              ocrStatus.textContent = '⏳ Téléchargement du pack français...';
            }
          }
        });

        const found = extractOcrFields(res.data ? res.data.text : '', currentSpace);
        const filled = [];

        const storeEl = document.getElementById('store');
        if (found.store && !storeEl.value) {
          storeEl.value = found.store;
          filled.push(`magasin (${found.store})`);
        }
        const cityEl = document.getElementById('city');
        if (found.city && !cityEl.value) {
          cityEl.value = found.city;
          filled.push(`ville (${found.city})`);
        }
        if (found.date) {
          document.getElementById('purchase-date').value = found.date;
          filled.push('date');
        }
        const priceEl = document.getElementById('price');
        if (found.total && !priceEl.value) {
          priceEl.value = found.total.toFixed(2);
          filled.push(`total (${found.total.toFixed(2)} €)`);
        }
        if (currentSpace === 'fuel') {
          if (found.fuelType) {
            document.getElementById('fuel-type').value = found.fuelType;
            updateFuelUnitLabels();
            filled.push('type carburant');
          }
          const litersEl = document.getElementById('fuel-liters');
          if (found.liters && !litersEl.value) {
            litersEl.value = found.liters.toFixed(2);
            filled.push(`volume (${found.liters.toFixed(2)})`);
          }
          const pplEl = document.getElementById('fuel-price-liter');
          if (found.pricePerLiter && !pplEl.value) {
            pplEl.value = found.pricePerLiter.toFixed(3);
            filled.push(`prix/L (${found.pricePerLiter.toFixed(3)} €)`);
          }
        }

        if (filled.length > 0) {
          ocrStatus.textContent = `✅ Prérempli : ${filled.join(', ')}. Vérifie avant d'enregistrer.`;
        } else {
          ocrStatus.textContent = 'ℹ️ Aucune donnée fiable détectée. Vérifie que le ticket est bien droit et net (Scanner N&B recommandé).';
        }
      } catch (err) {
        ocrStatus.classList.add('error');
        ocrStatus.textContent = `❌ ${err && err.message ? err.message : 'Erreur lors de la lecture OCR.'}`;
      } finally {
        btnOcr.disabled = false;
      }
    };
  }


  // Calcul automatique carburant (2 valeurs remplies -> la 3e calculée)
  document.getElementById('fuel-type').onchange = () => updateFuelUnitLabels();
  const autoCalcFuel = (changedField) => {
    if (currentSpace !== 'fuel') return;
    const priceEl = document.getElementById('price');
    const litersEl = document.getElementById('fuel-liters');
    const pplEl = document.getElementById('fuel-price-liter');

    const total = parseNumber(priceEl.value);
    const liters = parseNumber(litersEl.value);
    const ppl = parseNumber(pplEl.value);

    if (changedField === 'price' || changedField === 'liters') {
      if (total > 0 && liters > 0 && pplEl.value === '') {
        pplEl.value = (total / liters).toFixed(3);
      } else if (changedField === 'liters' && liters > 0 && ppl > 0 && priceEl.value === '') {
        priceEl.value = (liters * ppl).toFixed(2);
      }
    } else if (changedField === 'ppl') {
      if (ppl > 0 && liters > 0 && priceEl.value === '') {
        priceEl.value = (liters * ppl).toFixed(2);
      } else if (ppl > 0 && total > 0 && litersEl.value === '') {
        litersEl.value = (total / ppl).toFixed(2);
      }
    }
  };
  document.getElementById('price').addEventListener('blur', () => autoCalcFuel('price'));
  document.getElementById('fuel-liters').addEventListener('blur', () => autoCalcFuel('liters'));
  document.getElementById('fuel-price-liter').addEventListener('blur', () => autoCalcFuel('ppl'));

  form.onsubmit = (e) => {
    e.preventDefault();
    if (formPages.length === 0) {
      alert('Merci de prendre une photo ou de sélectionner une facture PDF.');
      return;
    }

    const storeVal = document.getElementById('store').value.trim();
    let nameVal = document.getElementById('name').value.trim();
    const isGrocery = currentSpace === 'grocery';
    const isFuel = currentSpace === 'fuel';

    if (isGrocery && !nameVal) {
      nameVal = storeVal ? `Courses — ${storeVal}` : 'Courses';
    } else if (isFuel && !nameVal) {
      nameVal = storeVal ? `Plein — ${storeVal}` : 'Plein carburant';
    }

    const purchaseDateVal = document.getElementById('purchase-date').value;
    const serializedPages = formPages.map(p => ({
      data: p.data,
      mediaType: p.mediaType
    }));

    const ticket = {
      id: editingTicketId || Date.now().toString(),
      type: isFuel ? 'fuel' : (isGrocery ? 'grocery' : 'warranty'),
      name: nameVal,
      store: storeVal,
      city: document.getElementById('city').value.trim(),
      category: (isGrocery || isFuel) ? '' : document.getElementById('category').value,
      purchaseDate: purchaseDateVal,
      warrantyYears: (isGrocery || isFuel) ? '0' : document.getElementById('warranty-years').value,
      isPro: document.getElementById('is-pro').checked,
      price: document.getElementById('price').value,
      notes: document.getElementById('notes').value.trim(),
      mediaType: serializedPages[0].mediaType,
      image: serializedPages[0].data
    };

    if (isFuel) {
      const litersVal = parseNumber(document.getElementById('fuel-liters').value);
      const pplVal = parseNumber(document.getElementById('fuel-price-liter').value);
      const odoVal = parseInt(document.getElementById('fuel-odometer').value, 10);
      ticket.fuelType = document.getElementById('fuel-type').value || 'sp95_e10';
      if (litersVal > 0) ticket.liters = Number(litersVal.toFixed(2));
      if (pplVal > 0) ticket.pricePerLiter = Number(pplVal.toFixed(3));
      if (!Number.isNaN(odoVal) && odoVal > 0) ticket.odometer = odoVal;
    }

    if (serializedPages.length > 1) {
      ticket.pages = serializedPages;
    }

    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(ticket);
    tx.oncomplete = () => {
      if ((isGrocery || isFuel) && purchaseDateVal) {
        currentGroceryMonth = purchaseDateVal.slice(0, 7);
      }
      form.classList.add('hidden');
      resetFormState();
      incrementUnsavedCount(1);
      renderTickets();
    };
  };

  // Navigation multi-pages dans la modale détail
  document.getElementById('btn-modal-prev-page').onclick = () => {
    renderModalPage(currentModalPageIndex - 1);
  };
  document.getElementById('btn-modal-next-page').onclick = () => {
    renderModalPage(currentModalPageIndex + 1);
  };

  // Zoom plein écran (dialog au premier plan) avec navigation entre pages images
  const fsViewer = document.getElementById('fullscreen-viewer');
  const fsImg = document.getElementById('fs-img');
  const fsNav = document.getElementById('fs-page-nav');

  function updateFullscreenImage(index) {
    if (!currentTicket) return;
    const imgPages = getTicketPages(currentTicket).filter(p => p.mediaType === 'image');
    if (imgPages.length === 0) return;

    currentFsPageIndex = Math.max(0, Math.min(index, imgPages.length - 1));
    fsImg.src = imgPages[currentFsPageIndex].data;
    fsImg.classList.remove('zoomed');

    fsNav.classList.toggle('hidden', imgPages.length <= 1);
    if (imgPages.length > 1) {
      document.getElementById('fs-page-indicator').textContent = `Photo ${currentFsPageIndex + 1} / ${imgPages.length}`;
      document.getElementById('btn-fs-prev-page').disabled = currentFsPageIndex === 0;
      document.getElementById('btn-fs-next-page').disabled = currentFsPageIndex === imgPages.length - 1;
    }
  }

  document.getElementById('modal-img-wrap').onclick = () => {
    if (!currentTicket) return;
    const allPages = getTicketPages(currentTicket);
    const activePage = allPages[currentModalPageIndex];
    if (!activePage || activePage.mediaType !== 'image') return;

    const imgPages = allPages.filter(p => p.mediaType === 'image');
    const startIdx = Math.max(0, imgPages.findIndex(p => p.data === activePage.data));
    updateFullscreenImage(startIdx);
    fsViewer.showModal();
  };

  document.getElementById('btn-fs-prev-page').onclick = () => updateFullscreenImage(currentFsPageIndex - 1);
  document.getElementById('btn-fs-next-page').onclick = () => updateFullscreenImage(currentFsPageIndex + 1);
  fsImg.onclick = () => fsImg.classList.toggle('zoomed');
  document.getElementById('btn-close-fs').onclick = () => fsViewer.close();

  // Partage natif d'un ticket (mono ou multi-pages)
  document.getElementById('btn-share').onclick = async () => {
    if (!currentTicket) return;
    const pages = getTicketPages(currentTicket);
    if (pages.length === 0) return;

    const safeName = sanitizeFileName(currentTicket.name);
    const files = pages.map((p, idx) => {
      const ext = p.mediaType === 'pdf' ? 'pdf' : 'jpg';
      const suffix = pages.length > 1 ? `_p${idx + 1}` : '';
      return dataURLtoFile(p.data, `${safeName}${suffix}.${ext}`);
    });
    const text = `${currentTicket.name}${currentTicket.store ? ' (' + currentTicket.store + ')' : ''} — Acheté le ${new Date(currentTicket.purchaseDate).toLocaleDateString('fr-BE')}`;

    if (navigator.canShare && navigator.canShare({ files })) {
      try {
        await navigator.share({ title: currentTicket.name, text, files });
      } catch (err) {
        if (err.name !== 'AbortError') alert('Impossible de partager ce fichier.');
      }
    } else {
      pages.forEach((p, idx) => {
        const ext = p.mediaType === 'pdf' ? 'pdf' : 'jpg';
        const suffix = pages.length > 1 ? `_p${idx + 1}` : '';
        const a = document.createElement('a');
        a.href = p.data;
        a.download = `${safeName}${suffix}.${ext}`;
        a.click();
      });
    }
  };

  // Export PDF récapitulatif pour le SAV
  document.getElementById('btn-export-pdf').onclick = async () => {
    if (!currentTicket) return;
    const btn = document.getElementById('btn-export-pdf');
    const prevLabel = btn.textContent;
    btn.disabled = true;
    btn.textContent = '⏳ Création PDF...';
    try {
      await generateTicketSummaryPDF(currentTicket);
    } catch (err) {
      alert('Impossible de générer le dossier PDF pour ce ticket.');
    } finally {
      btn.disabled = false;
      btn.textContent = prevLabel;
    }
  };

  // Rappel dans l'agenda (.ics)
  document.getElementById('reminder-days').onchange = (e) => {
    localStorage.setItem(STORAGE_REMINDER_DAYS_KEY, e.target.value);
  };
  document.getElementById('btn-reminder').onclick = () => {
    if (!currentTicket) return;
    const days = parseInt(document.getElementById('reminder-days').value, 10) || getReminderDays();
    downloadWarrantyReminder(currentTicket, days);
  };

  const btnDuplicate = document.getElementById('btn-duplicate');
  if (btnDuplicate) {
    btnDuplicate.onclick = () => {
      if (!currentTicket) return;
      const src = currentTicket;
      const ticketSpace = getTicketSpace(src);
      document.getElementById('modal-ticket').close();
      setActiveSpace(ticketSpace);
      resetFormState();
      editingTicketId = null;

      document.getElementById('name').value = src.name || '';
      document.getElementById('store').value = src.store || '';
      document.getElementById('city').value = src.city || '';
      document.getElementById('category').value = src.category || '';
      document.getElementById('purchase-date').valueAsDate = new Date();
      document.getElementById('warranty-years').value = src.warrantyYears || '2';
      document.getElementById('price').value = src.price || '';
      document.getElementById('notes').value = src.notes || '';
      document.getElementById('is-pro').checked = isProTicket(src);

      if (ticketSpace === 'fuel') {
        document.getElementById('fuel-type').value = (src.fuelType && FUEL_TYPES[src.fuelType]) ? src.fuelType : 'sp95_e10';
        document.getElementById('fuel-liters').value = src.liters || '';
        document.getElementById('fuel-price-liter').value = src.pricePerLiter || '';
        document.getElementById('fuel-odometer').value = '';
        updateFuelUnitLabels();
      }

      document.getElementById('form-title').textContent = ticketSpace === 'fuel'
        ? 'Dupliquer le ticket de carburant'
        : (ticketSpace === 'grocery' ? 'Dupliquer le ticket de courses' : 'Dupliquer le ticket de garantie');

      form.classList.remove('hidden');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    };
  }

  document.getElementById('btn-edit').onclick = () => {
    if (!currentTicket) return;
    document.getElementById('modal-ticket').close();

    const ticketSpace = getTicketSpace(currentTicket);
    if (ticketSpace !== currentSpace) {
      setActiveSpace(ticketSpace);
    }

    editingTicketId = currentTicket.id;
    syncFormUIForSpace(ticketSpace);
    const ocrStatusEdit = document.getElementById('ocr-status');
    if (ocrStatusEdit) {
      ocrStatusEdit.classList.add('hidden');
      ocrStatusEdit.classList.remove('error');
      ocrStatusEdit.textContent = '';
    }

    document.getElementById('form-title').textContent = ticketSpace === 'fuel'
      ? 'Modifier le ticket de carburant'
      : (ticketSpace === 'grocery' ? 'Modifier le ticket de courses' : 'Modifier le ticket de garantie');
    document.getElementById('file-req').textContent = '(ajouter ou modifier les pages)';
    document.getElementById('name').value = currentTicket.name;
    document.getElementById('store').value = currentTicket.store || '';
    document.getElementById('city').value = currentTicket.city || '';
    document.getElementById('category').value = (currentTicket.category && CATEGORIES[currentTicket.category]) ? currentTicket.category : '';
    document.getElementById('purchase-date').value = currentTicket.purchaseDate;
    document.getElementById('warranty-years').value = currentTicket.warrantyYears || '2';
    document.getElementById('price').value = currentTicket.price || '';
    document.getElementById('notes').value = currentTicket.notes || '';
    document.getElementById('is-pro').checked = isProTicket(currentTicket);
    if (ticketSpace === 'fuel') {
      document.getElementById('fuel-type').value = (currentTicket.fuelType && FUEL_TYPES[currentTicket.fuelType]) ? currentTicket.fuelType : 'sp95_e10';
      document.getElementById('fuel-liters').value = currentTicket.liters || '';
      document.getElementById('fuel-price-liter').value = currentTicket.pricePerLiter || '';
      document.getElementById('fuel-odometer').value = currentTicket.odometer || '';
      updateFuelUnitLabels();
    }

    formPages = getTicketPages(currentTicket).map(p => ({
      mediaType: p.mediaType,
      data: p.data,
      rawImage: p.mediaType === 'image' ? p.data : '',
      rotation: 0,
      autoCrop: false,
      bwFilter: false,
      manualMode: false,
      cropTop: 0,
      cropBottom: 0,
      cropLeft: 0,
      cropRight: 0
    }));

    activePageIndex = 0;
    selectFormPage(0);

    form.classList.remove('hidden');
    form.scrollIntoView({ behavior: 'smooth' });
  };

  document.getElementById('search').oninput = () => renderTickets();

  document.querySelectorAll('.filter-btn').forEach(btn => {
    btn.onclick = () => {
      document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentFilter = btn.dataset.filter;
      renderTickets();
    };
  });

  document.getElementById('category-filter').onchange = (e) => {
    currentCategoryFilter = e.target.value;
    renderTickets();
  };

  document.querySelectorAll('.pro-filter-btn').forEach(btn => {
    btn.onclick = () => {
      document.querySelectorAll('.pro-filter-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentProFilter = btn.dataset.proFilter;
      renderTickets();
    };
  });

  document.getElementById('expiry-alert-banner').onclick = () => {
    document.querySelectorAll('.filter-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.filter === 'warn');
    });
    currentFilter = 'warn';
    currentCategoryFilter = 'all';
    document.getElementById('category-filter').value = 'all';
    renderTickets();
  };

  document.getElementById('backup-alert-banner').onclick = () => {
    const actionsBar = document.querySelector('.backup-actions');
    actionsBar.scrollIntoView({ behavior: 'smooth', block: 'center' });
    actionsBar.classList.remove('highlight-pulse');
    void actionsBar.offsetWidth;
    actionsBar.classList.add('highlight-pulse');
  };

  document.getElementById('btn-close-modal').onclick = () => document.getElementById('modal-ticket').close();

  document.getElementById('btn-delete').onclick = () => {
    if (confirm('Supprimer définitivement ce ticket ?')) {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(currentTicket.id);
      tx.oncomplete = () => {
        document.getElementById('modal-ticket').close();
        incrementUnsavedCount(1);
        renderTickets();
      };
    }
  };

  // 1. Sauvegarde locale directe dans le téléphone (.json)
  document.getElementById('btn-export').onclick = async () => {
    try {
      const tickets = await getAllTicketsAsync();
      const blob = new Blob([JSON.stringify(tickets)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `gardeticket-sauvegarde-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      markBackupDone();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      alert('Erreur lors de la création de la sauvegarde.');
    }
  };

  // 2. Sauvegarde vers le cloud via le menu de partage système (.txt)
  document.getElementById('btn-export-cloud').onclick = async () => {
    try {
      const tickets = await getAllTicketsAsync();
      const jsonContent = JSON.stringify(tickets);
      const dateStr = new Date().toISOString().slice(0, 10);
      const shareFile = new File([jsonContent], `gardeticket-sauvegarde-${dateStr}.txt`, { type: 'text/plain' });

      if (navigator.share && navigator.canShare && navigator.canShare({ files: [shareFile] })) {
        try {
          await navigator.share({
            title: 'Sauvegarde GardeTicket',
            text: 'Sauvegarde de mes tickets et garanties GardeTicket',
            files: [shareFile]
          });
          markBackupDone();
        } catch (err) {
          if (err && err.name !== 'AbortError') {
            alert('Impossible d’ouvrir le menu de partage.');
          }
        }
      } else {
        alert('Le partage vers le cloud n’est pas pris en charge par ce navigateur. Utilise le bouton « Sauvegarder » pour enregistrer le fichier sur ton téléphone.');
      }
    } catch (err) {
      alert('Erreur lors de la préparation de la sauvegarde.');
    }
  };

  // Import JSON / TXT sans doublons
  const importModal = document.getElementById('modal-import');
  document.getElementById('input-import').onchange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const items = JSON.parse(ev.target.result);
        if (!Array.isArray(items)) throw new Error('Format invalide');

        const tx = db.transaction(STORE_NAME, 'readonly');
        tx.objectStore(STORE_NAME).count().onsuccess = (cntEv) => {
          const existingCount = cntEv.target.result;
          if (existingCount === 0) {
            executeImport(items, true);
          } else {
            pendingImportItems = items;
            document.getElementById('import-summary').textContent =
              `Ce fichier contient ${items.length} ticket(s), et tu en as déjà ${existingCount} sur ton téléphone.`;
            importModal.showModal();
          }
        };
      } catch (err) {
        alert('Fichier de sauvegarde invalide.');
      }
      e.target.value = '';
    };
    reader.readAsText(file);
  };

  document.getElementById('btn-import-replace').onclick = () => {
    importModal.close();
    executeImport(pendingImportItems, true);
    pendingImportItems = [];
  };

  document.getElementById('btn-import-merge').onclick = () => {
    importModal.close();
    executeImport(pendingImportItems, false);
    pendingImportItems = [];
  };

  document.getElementById('btn-import-cancel').onclick = () => {
    importModal.close();
    pendingImportItems = [];
  };
});
