// ===== KESF — 2D LAYOUT EDITOR =====
// Visual floor-plan / court-plan builder for the business dashboard.
// Scope: restaurant & teahouse (tables, cabinets, toilets, staircases, terrace)
//        sports (sport-type aware courts/pitches, lanes, locker rooms, stands)
//
// Data model persisted on business.layout:
// {
//   canvasW, canvasH, shape, sportType,
//   floors: [ { id, name, isTerrace, canvasW, canvasH, shape, elements: [...] } ]
// }
// Each element: { id, type, label, x, y, w, h, rotation, seats }

const LAYOUT_EDITOR = (() => {

  const FOOD_PALETTE = [
    { type: 'table',     icon: '🪑', label: 'Masa',        defaultW: 60,  defaultH: 60,  seats: 4 },
    { type: 'cabinet',   icon: '🚪', label: 'Kabinet',     defaultW: 120, defaultH: 100, seats: 6 },
    { type: 'booth',     icon: '🛋️', label: 'Divanlı yer', defaultW: 90,  defaultH: 70,  seats: 4 },
    { type: 'bar',       icon: '🍸', label: 'Bar',         defaultW: 160, defaultH: 50,  seats: 0 },
    { type: 'kitchen',   icon: '🍳', label: 'Mətbəx',      defaultW: 120, defaultH: 100, seats: 0 },
    { type: 'toilet',    icon: '🚻', label: 'Tualet',      defaultW: 60,  defaultH: 60,  seats: 0 },
    { type: 'staircase', icon: '🪜', label: 'Pilləkən',    defaultW: 60,  defaultH: 90,  seats: 0 },
    { type: 'entrance',  icon: '🚶', label: 'Giriş',       defaultW: 50,  defaultH: 20,  seats: 0 },
    { type: 'wall',      icon: '▬',  label: 'Divar',       defaultW: 200, defaultH: 12,  seats: 0 },
  ];

  const SPORTS_PALETTE = [
    { type: 'lane',     icon: '🛣️', label: 'Zolaq/Saha',     defaultW: 100, defaultH: 300, seats: 0 },
    { type: 'goal',     icon: '🥅', label: 'Qapı',           defaultW: 40,  defaultH: 10,  seats: 0 },
    { type: 'net',      icon: '🥎', label: 'Tor',            defaultW: 10,  defaultH: 80,  seats: 0 },
    { type: 'locker',   icon: '🚪', label: 'Soyunma otağı',  defaultW: 100, defaultH: 80,  seats: 0 },
    { type: 'toilet',   icon: '🚻', label: 'Tualet',         defaultW: 60,  defaultH: 60,  seats: 0 },
    { type: 'stand',    icon: '🎫', label: 'Tribuna',        defaultW: 220, defaultH: 40,  seats: 20 },
    { type: 'entrance', icon: '🚶', label: 'Giriş',          defaultW: 50,  defaultH: 20,  seats: 0 },
    { type: 'wall',     icon: '▬',  label: 'Divar/Hasar',    defaultW: 200, defaultH: 12,  seats: 0 },
  ];

  // Sport-type definitions: each generates a locked base "court" marking,
  // sized to real-world ratio, scaled/centered to fit the active floor canvas.
  const SPORT_TYPES = {
    football:    { label: 'Futbol',          icon: '⚽',  ratio: 1.55, markings: 'football' },
    tennis:      { label: 'Tennis',          icon: '🎾',  ratio: 2.36, markings: 'tennis' },
    basketball:  { label: 'Basketbol',       icon: '🏀',  ratio: 1.87, markings: 'basketball' },
    volleyball:  { label: 'Voleybol',        icon: '🏐',  ratio: 2.0,  markings: 'volleyball' },
    padel:       { label: 'Padel',           icon: '🎾',  ratio: 2.0,  markings: 'padel' },
    tabletennis: { label: 'Stolüstü Tennis', icon: '🏓',  ratio: 1.83, markings: 'tabletennis' },
    swimming:    { label: 'Üzgüçülük',       icon: '🏊',  ratio: 2.0,  markings: 'pool' },
    gym:         { label: 'Gym / Fitness',   icon: '🏋️', ratio: 1.4,  markings: 'none' },
  };

  const GRID = 10;       // snap-to-grid size in px
  const MIN_CANVAS = 300;
  const MAX_CANVAS = 2000;

  const PALETTE_OF = (category) => category === 'sports' ? SPORTS_PALETTE : FOOD_PALETTE;
  const TYPE_META_OF = (category) => {
    const map = {};
    PALETTE_OF(category).forEach(p => map[p.type] = p);
    return map;
  };

  let state = null; // single active editor session

  function freshFloor(name, isTerrace = false) {
    return { id: 'floor_' + Math.random().toString(36).slice(2, 9), name, isTerrace, canvasW: 800, canvasH: 600, shape: 'rectangle', elements: [] };
  }

  function normalizeLayout(rawLayout, category, fallbackHasTerrace) {
    const layout = (rawLayout && typeof rawLayout === 'object') ? rawLayout : {};
    let floors = Array.isArray(layout.floors) ? layout.floors.map(f => ({
      id: f.id || ('floor_' + Math.random().toString(36).slice(2, 9)),
      name: f.name || 'Mərtəbə 1',
      isTerrace: !!f.isTerrace,
      canvasW: Math.max(MIN_CANVAS, Math.min(MAX_CANVAS, parseInt(f.canvasW, 10) || 800)),
      canvasH: Math.max(MIN_CANVAS, Math.min(MAX_CANVAS, parseInt(f.canvasH, 10) || 600)),
      shape: f.shape || 'rectangle',
      elements: Array.isArray(f.elements) ? f.elements.map(normalizeElement) : [],
    })) : [];

    if (!floors.length) {
      floors = [freshFloor('Mərtəbə 1')];
      if (fallbackHasTerrace) floors.push(freshFloor('Terras', true));
    }

    return {
      sportType: layout.sportType || (category === 'sports' ? 'football' : null),
      activeFloorIndex: 0,
      floors,
    };
  }

  function normalizeElement(el) {
    return {
      id: el.id || ('el_' + Math.random().toString(36).slice(2, 9)),
      type: el.type,
      label: el.label || '',
      x: Number(el.x) || 0,
      y: Number(el.y) || 0,
      w: Number(el.w) || 60,
      h: Number(el.h) || 60,
      rotation: Number(el.rotation) || 0,
      seats: Number(el.seats) || 0,
    };
  }

  function snap(v) { return Math.round(v / GRID) * GRID; }
  function clampCanvas(v) { return Math.max(MIN_CANVAS, Math.min(MAX_CANVAS, v)); }

  function open(business) {
    const category = business.category;
    if (category !== 'restaurant' && category !== 'teahouse' && category !== 'sports') {
      COMPONENTS.toast('Yer planı yalnız restoran, çayxana və idman üçün mövcuddur', 'info');
      return;
    }

    state = {
      businessId: business.id,
      category,
      layout: normalizeLayout(business.layout, category, business.hasTerrace),
      selectedElId: null,
      dragging: null,
      resizingEl: null,
      resizingCanvas: null,
      history: [],
    };

    renderModal();
  }

  function pushHistory() {
    const floor = currentFloor();
    state.history.push(JSON.stringify(floor.elements));
    if (state.history.length > 40) state.history.shift();
  }

  function undo() {
    if (!state.history.length) { COMPONENTS.toast('Geri qaytarmaq üçün heç nə yoxdur', 'info'); return; }
    const floor = currentFloor();
    floor.elements = JSON.parse(state.history.pop());
    state.selectedElId = null;
    renderCanvasOnly();
  }

  function currentFloor() {
    return state.layout.floors[state.layout.activeFloorIndex];
  }

  // ---- Modal shell ----
  function renderModal() {
    const isSports = state.category === 'sports';
    const title = isSports ? '🏟 İdman Sahəsi Planı' : '🗺 2D Yer Planı Redaktoru';
    const floor = currentFloor();

    const body = `
      <div class="layout-editor" id="layout-editor-root">
        ${isSports ? renderSportTypeBar() : renderFloorTabs()}
        <div class="layout-editor-body">
          <div class="layout-palette" id="layout-palette">
            ${renderPalette()}
          </div>
          <div class="layout-canvas-wrap">
            <div class="layout-toolbar">
              <button class="btn-outline le-btn" onclick="LAYOUT_EDITOR.undo()">↶ Geri al</button>
              <button class="btn-outline le-btn" onclick="LAYOUT_EDITOR.rotateSelected()">⟳ Döndər</button>
              <button class="btn-outline le-btn" onclick="LAYOUT_EDITOR.deleteSelected()">✕ Sil</button>
              <span class="le-spacer"></span>
              <label class="le-size-label">En
                <input type="number" id="le-canvas-w" value="${floor.canvasW}" min="${MIN_CANVAS}" max="${MAX_CANVAS}" step="20" onchange="LAYOUT_EDITOR.resizeCanvasFromInputs()">
              </label>
              <label class="le-size-label">Hündürlük
                <input type="number" id="le-canvas-h" value="${floor.canvasH}" min="${MIN_CANVAS}" max="${MAX_CANVAS}" step="20" onchange="LAYOUT_EDITOR.resizeCanvasFromInputs()">
              </label>
              <select id="le-shape-select" class="le-shape-select" onchange="LAYOUT_EDITOR.setShape(this.value)">
                <option value="rectangle" ${floor.shape === 'rectangle' ? 'selected' : ''}>Düzbucaqlı</option>
                <option value="lshape" ${floor.shape === 'lshape' ? 'selected' : ''}>L-formalı</option>
                <option value="square" ${floor.shape === 'square' ? 'selected' : ''}>Kvadrat</option>
              </select>
            </div>
            <div class="layout-canvas-scroll">
              <div class="layout-canvas-positioner" id="layout-canvas-positioner">
                <div id="layout-canvas" class="layout-canvas"></div>
                <div class="canvas-resize-handle" id="canvas-resize-handle" title="Sürüşdürərək planın ölçüsünü dəyiş">⤡</div>
              </div>
            </div>
            <p class="le-hint">Element əlavə etmək üçün soldakı paletdən klikləyin. Daşımaq üçün sürüşdürün, künc tutacağından çəkərək ölçü dəyişin. Planın ümumi ölçüsünü dəyişmək üçün sağ-aşağı küncdəki ⤡ işarəsini sürüşdürün.</p>
          </div>
          <div class="layout-inspector" id="layout-inspector">
            ${renderInspectorEmpty()}
          </div>
        </div>
        <div class="layout-summary" id="layout-summary"></div>
      </div>
    `;

    const actions = `
      <button class="btn-primary" onclick="LAYOUT_EDITOR.save()">Planı Yadda Saxla</button>
      <button class="btn-outline" onclick="COMPONENTS.closeModal()">Bağla</button>
    `;

    COMPONENTS.modal(title, body, actions, true);
    setTimeout(() => {
      renderCanvas();
      updateSummary();
      attachCanvasEvents();
      attachCanvasResizeHandle();
    }, 10);
  }

  function renderSportTypeBar() {
    const opts = Object.entries(SPORT_TYPES).map(([key, def]) =>
      `<option value="${key}" ${state.layout.sportType === key ? 'selected' : ''}>${def.icon} ${def.label}</option>`
    ).join('');
    return `
      <div class="layout-floor-tabs">
        <label class="le-size-label" style="min-width:auto">İdman növü
          <select id="le-sport-type" class="le-shape-select" onchange="LAYOUT_EDITOR.setSportType(this.value)">${opts}</select>
        </label>
        <span class="le-spacer"></span>
        ${renderFloorTabButtons('Sahə')}
      </div>
    `;
  }

  function renderFloorTabs() {
    return `<div class="layout-floor-tabs">${renderFloorTabButtons('Mərtəbə')}</div>`;
  }

  function renderFloorTabButtons(noun) {
    const tabs = state.layout.floors.map((f, i) => `
      <button class="floor-tab ${i === state.layout.activeFloorIndex ? 'active' : ''}" onclick="LAYOUT_EDITOR.switchFloor(${i})">
        ${f.isTerrace ? '🌿 ' : ''}${f.name}
      </button>
    `).join('');
    return `${tabs}
      <button class="floor-tab floor-tab-add" onclick="LAYOUT_EDITOR.addFloor()">+ ${noun} əlavə et</button>
      ${state.category !== 'sports' ? `<button class="floor-tab floor-tab-add" onclick="LAYOUT_EDITOR.addTerrace()">+ 🌿 Terras əlavə et</button>` : ''}
      ${state.layout.floors.length > 1 ? `<button class="floor-tab floor-tab-remove" onclick="LAYOUT_EDITOR.removeFloor()">🗑 Bu mərtəbəni sil</button>` : ''}
    `;
  }

  function renderPalette() {
    const items = PALETTE_OF(state.category).map(p => `
      <button class="palette-item" onclick="LAYOUT_EDITOR.addElement('${p.type}')" title="${p.label}">
        <span class="palette-icon">${p.icon}</span>
        <span class="palette-label">${p.label}</span>
      </button>
    `).join('');
    return `<div class="palette-title">Elementlər</div>${items}`;
  }

  function renderInspectorEmpty() {
    return `<div class="le-inspector-empty">Düzəltmək üçün bir element seçin</div>`;
  }

  // ---- Canvas rendering ----
  function renderCanvas() {
    const canvasEl = document.getElementById('layout-canvas');
    const positioner = document.getElementById('layout-canvas-positioner');
    if (!canvasEl) return;
    const floor = currentFloor();
    canvasEl.style.width = floor.canvasW + 'px';
    canvasEl.style.height = floor.canvasH + 'px';
    canvasEl.className = 'layout-canvas shape-' + floor.shape;
    if (positioner) {
      positioner.style.width = floor.canvasW + 'px';
      positioner.style.height = floor.canvasH + 'px';
    }

    let html = '';
    if (state.category === 'sports') html += renderSportMarkings(floor);
    html += floor.elements.map(renderElementHtml).join('');
    canvasEl.innerHTML = html || '';

    canvasEl.style.clipPath = floor.shape === 'lshape'
      ? 'polygon(0 0, 100% 0, 100% 60%, 60% 60%, 60% 100%, 0 100%)'
      : 'none';

    syncSizeInputs();
  }

  function syncSizeInputs() {
    const floor = currentFloor();
    const wInput = document.getElementById('le-canvas-w');
    const hInput = document.getElementById('le-canvas-h');
    if (wInput) wInput.value = floor.canvasW;
    if (hInput) hInput.value = floor.canvasH;
  }

  function renderCanvasOnly() { renderCanvas(); renderInspector(); updateSummary(); }

  function renderSportMarkings(floor) {
    const def = SPORT_TYPES[state.layout.sportType] || SPORT_TYPES.football;
    if (def.markings === 'none') {
      return `<div class="sport-base sport-base-gym"><span>${def.icon} ${def.label} Zonası</span></div>`;
    }
    const margin = 20;
    const availW = floor.canvasW - margin * 2;
    const availH = floor.canvasH - margin * 2;
    let courtW, courtH;
    if (availW / availH > def.ratio) {
      courtH = availH; courtW = courtH * def.ratio;
    } else {
      courtW = availW; courtH = courtW / def.ratio;
    }
    const left = (floor.canvasW - courtW) / 2;
    const top = (floor.canvasH - courtH) / 2;

    let inner = '';
    if (def.markings === 'football') {
      inner = `<div class="sm-line sm-center-line"></div><div class="sm-circle sm-center-circle"></div><div class="sm-box sm-box-left"></div><div class="sm-box sm-box-right"></div>`;
    } else if (def.markings === 'tennis' || def.markings === 'padel') {
      inner = `<div class="sm-line sm-net-line"></div><div class="sm-line sm-service-left"></div><div class="sm-line sm-service-right"></div><div class="sm-line sm-center-service"></div>`;
    } else if (def.markings === 'basketball') {
      inner = `<div class="sm-line sm-center-line"></div><div class="sm-circle sm-center-circle"></div><div class="sm-arc sm-arc-left"></div><div class="sm-arc sm-arc-right"></div>`;
    } else if (def.markings === 'volleyball') {
      inner = `<div class="sm-line sm-net-line"></div><div class="sm-line sm-center-service"></div>`;
    } else if (def.markings === 'tabletennis') {
      inner = `<div class="sm-line sm-net-line-thin"></div>`;
    } else if (def.markings === 'pool') {
      inner = [16.6, 33.3, 50, 66.6, 83.3].map(p => `<div class="sm-lane-divider" style="top:${p}%"></div>`).join('');
    }

    return `<div class="sport-base sport-base-${def.markings}" style="left:${left}px;top:${top}px;width:${courtW}px;height:${courtH}px">
      <span class="sport-base-label">${def.icon} ${def.label}</span>
      ${inner}
    </div>`;
  }

  function renderElementHtml(el) {
    const meta = TYPE_META_OF(state.category)[el.type] || {};
    const selected = state.selectedElId === el.id ? ' selected' : '';
    const seatsBadge = el.seats > 0 ? `<span class="el-seats">${el.seats}</span>` : '';
    return `
      <div class="layout-el el-${el.type}${selected}" data-id="${el.id}"
           style="left:${el.x}px;top:${el.y}px;width:${el.w}px;height:${el.h}px;transform:rotate(${el.rotation}deg)">
        <span class="el-icon">${meta.icon || '◻'}</span>
        <span class="el-label">${el.label || meta.label || ''}</span>
        ${seatsBadge}
        <span class="el-resize-handle" data-handle="se"></span>
      </div>
    `;
  }

  // ---- Element CRUD ----
  function addElement(type) {
    const meta = TYPE_META_OF(state.category)[type];
    if (!meta) return;
    pushHistory();
    const floor = currentFloor();
    const count = floor.elements.filter(e => e.type === type).length + 1;
    const el = {
      id: 'el_' + Math.random().toString(36).slice(2, 9),
      type,
      label: (type === 'table' || type === 'lane') ? `${meta.label} ${count}` : (count > 1 ? `${meta.label} ${count}` : meta.label),
      x: snap(Math.min(40 + (count % 6) * 70, floor.canvasW - meta.defaultW - 10)),
      y: snap(Math.min(40 + (Math.floor(count / 6)) * 80, floor.canvasH - meta.defaultH - 10)),
      w: Math.min(meta.defaultW, floor.canvasW - 20),
      h: Math.min(meta.defaultH, floor.canvasH - 20),
      rotation: 0,
      seats: meta.seats || 0,
    };
    floor.elements.push(el);
    state.selectedElId = el.id;
    renderCanvasOnly();
  }

  function selectElement(id) {
    state.selectedElId = id;
    renderInspector();
    highlightSelected();
  }

  function highlightSelected() {
    document.querySelectorAll('.layout-el').forEach(node => {
      node.classList.toggle('selected', node.dataset.id === state.selectedElId);
    });
  }

  function findSelected() {
    return currentFloor().elements.find(e => e.id === state.selectedElId) || null;
  }

  function deleteSelected() {
    if (!state.selectedElId) { COMPONENTS.toast('Əvvəlcə element seçin', 'info'); return; }
    pushHistory();
    const floor = currentFloor();
    floor.elements = floor.elements.filter(e => e.id !== state.selectedElId);
    state.selectedElId = null;
    renderCanvasOnly();
  }

  function rotateSelected() {
    const el = findSelected();
    if (!el) { COMPONENTS.toast('Əvvəlcə element seçin', 'info'); return; }
    pushHistory();
    el.rotation = (el.rotation + 90) % 360;
    renderCanvasOnly();
  }

  // ---- Inspector panel ----
  function renderInspector() {
    const panel = document.getElementById('layout-inspector');
    if (!panel) return;
    const el = findSelected();
    if (!el) { panel.innerHTML = renderInspectorEmpty(); return; }
    const meta = TYPE_META_OF(state.category)[el.type] || {};
    const showSeats = ['table', 'cabinet', 'booth', 'stand'].includes(el.type);
    panel.innerHTML = `
      <div class="le-inspector-title">${meta.icon || ''} ${meta.label || el.type}</div>
      <div class="le-inspector-row">
        <label>Ad / Nömrə</label>
        <input type="text" class="settings-input" value="${el.label}" oninput="LAYOUT_EDITOR.updateSelected('label', this.value)">
      </div>
      ${showSeats ? `
      <div class="le-inspector-row">
        <label>Oturacaq sayı</label>
        <input type="number" min="0" max="50" class="settings-input" value="${el.seats}" oninput="LAYOUT_EDITOR.updateSelected('seats', this.value)">
      </div>` : ''}
      <div class="le-inspector-row-2">
        <div><label>En</label><input type="number" min="10" class="settings-input" value="${el.w}" oninput="LAYOUT_EDITOR.updateSelected('w', this.value)"></div>
        <div><label>Hündürlük</label><input type="number" min="10" class="settings-input" value="${el.h}" oninput="LAYOUT_EDITOR.updateSelected('h', this.value)"></div>
      </div>
      <button class="btn-outline le-btn" style="width:100%;margin-top:10px" onclick="LAYOUT_EDITOR.deleteSelected()">✕ Elementi sil</button>
    `;
  }

  function updateSelected(field, value) {
    const el = findSelected();
    if (!el) return;
    if (['w', 'h', 'seats'].includes(field)) {
      el[field] = Math.max(0, parseInt(value, 10) || 0);
    } else {
      el[field] = value;
    }
    renderCanvas();
    updateSummary();
    highlightSelected();
  }

  // ---- Drag & resize: elements ----
  function attachCanvasEvents() {
    const canvasEl = document.getElementById('layout-canvas');
    if (!canvasEl) return;

    canvasEl.addEventListener('pointerdown', (e) => {
      const handle = e.target.closest('.el-resize-handle');
      const elNode = e.target.closest('.layout-el');

      if (handle && elNode) {
        e.stopPropagation();
        const id = elNode.dataset.id;
        selectElement(id);
        pushHistory();
        const el = currentFloor().elements.find(x => x.id === id);
        state.resizingEl = { id, startX: e.clientX, startY: e.clientY, startW: el.w, startH: el.h };
        canvasEl.setPointerCapture(e.pointerId);
        return;
      }

      if (elNode) {
        const id = elNode.dataset.id;
        selectElement(id);
        pushHistory();
        const el = currentFloor().elements.find(x => x.id === id);
        const rect = canvasEl.getBoundingClientRect();
        state.dragging = {
          id,
          offsetX: e.clientX - rect.left - el.x,
          offsetY: e.clientY - rect.top - el.y,
        };
        canvasEl.setPointerCapture(e.pointerId);
        return;
      }

      state.selectedElId = null;
      renderInspector();
      highlightSelected();
    });

    canvasEl.addEventListener('pointermove', (e) => {
      const floor = currentFloor();
      if (state.dragging) {
        const rect = canvasEl.getBoundingClientRect();
        const el = floor.elements.find(x => x.id === state.dragging.id);
        if (!el) return;
        let nx = e.clientX - rect.left - state.dragging.offsetX;
        let ny = e.clientY - rect.top - state.dragging.offsetY;
        nx = Math.max(0, Math.min(floor.canvasW - el.w, snap(nx)));
        ny = Math.max(0, Math.min(floor.canvasH - el.h, snap(ny)));
        el.x = nx; el.y = ny;
        renderCanvas();
        highlightSelected();
      } else if (state.resizingEl) {
        const el = floor.elements.find(x => x.id === state.resizingEl.id);
        if (!el) return;
        const dx = e.clientX - state.resizingEl.startX;
        const dy = e.clientY - state.resizingEl.startY;
        el.w = Math.max(20, snap(state.resizingEl.startW + dx));
        el.h = Math.max(20, snap(state.resizingEl.startH + dy));
        el.w = Math.min(el.w, floor.canvasW - el.x);
        el.h = Math.min(el.h, floor.canvasH - el.y);
        renderCanvas();
        highlightSelected();
      }
    });

    ['pointerup', 'pointercancel', 'pointerleave'].forEach(evt => {
      canvasEl.addEventListener(evt, () => {
        if (state.dragging || state.resizingEl) updateSummary();
        state.dragging = null;
        state.resizingEl = null;
      });
    });
  }

  // ---- Drag-to-resize the whole canvas (floor plan dimensions) ----
  function attachCanvasResizeHandle() {
    const handle = document.getElementById('canvas-resize-handle');
    if (!handle) return;

    handle.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const floor = currentFloor();
      state.resizingCanvas = {
        startX: e.clientX,
        startY: e.clientY,
        startW: floor.canvasW,
        startH: floor.canvasH,
      };
      handle.setPointerCapture(e.pointerId);
      handle.classList.add('active');
    });

    handle.addEventListener('pointermove', (e) => {
      if (!state.resizingCanvas) return;
      const floor = currentFloor();
      const dx = e.clientX - state.resizingCanvas.startX;
      const dy = e.clientY - state.resizingCanvas.startY;
      floor.canvasW = clampCanvas(snap(state.resizingCanvas.startW + dx));
      floor.canvasH = clampCanvas(snap(state.resizingCanvas.startH + dy));
      // Keep existing elements inside the new bounds
      floor.elements.forEach(el => {
        el.x = Math.min(el.x, Math.max(0, floor.canvasW - el.w));
        el.y = Math.min(el.y, Math.max(0, floor.canvasH - el.h));
      });
      renderCanvas();
    });

    ['pointerup', 'pointercancel'].forEach(evt => {
      handle.addEventListener(evt, () => {
        state.resizingCanvas = null;
        handle.classList.remove('active');
        updateSummary();
      });
    });
  }

  function resizeCanvasFromInputs() {
    const w = parseInt(document.getElementById('le-canvas-w').value, 10);
    const h = parseInt(document.getElementById('le-canvas-h').value, 10);
    const floor = currentFloor();
    floor.canvasW = clampCanvas(w || floor.canvasW);
    floor.canvasH = clampCanvas(h || floor.canvasH);
    floor.elements.forEach(el => {
      el.x = Math.min(el.x, Math.max(0, floor.canvasW - el.w));
      el.y = Math.min(el.y, Math.max(0, floor.canvasH - el.h));
    });
    renderCanvas();
  }

  // ---- Floor management ----
  function switchFloor(index) {
    state.layout.activeFloorIndex = index;
    state.selectedElId = null;
    rerenderModal();
  }

  function addFloor() {
    const n = state.layout.floors.filter(f => !f.isTerrace).length + 1;
    state.layout.floors.push(freshFloor(`Mərtəbə ${n}`));
    state.layout.activeFloorIndex = state.layout.floors.length - 1;
    rerenderModal();
  }

  function addTerrace() {
    if (state.layout.floors.some(f => f.isTerrace)) {
      COMPONENTS.toast('Artıq terras əlavə edilib', 'info');
      return;
    }
    state.layout.floors.push(freshFloor('Terras', true));
    state.layout.activeFloorIndex = state.layout.floors.length - 1;
    rerenderModal();
  }

  function removeFloor() {
    if (state.layout.floors.length <= 1) return;
    if (!confirm(`"${currentFloor().name}" silinsin? Bütün elementləri itiriləcək.`)) return;
    state.layout.floors.splice(state.layout.activeFloorIndex, 1);
    state.layout.activeFloorIndex = 0;
    rerenderModal();
  }

  function setShape(shape) {
    currentFloor().shape = shape;
    renderCanvas();
  }

  function setSportType(type) {
    state.layout.sportType = type;
    renderCanvas();
  }

  function rerenderModal() { renderModal(); }

  // ---- Summary footer ----
  function updateSummary() {
    const el = document.getElementById('layout-summary');
    if (!el) return;
    const floor = currentFloor();
    const sizeLabel = `${floor.canvasW}×${floor.canvasH}px`;
    if (state.category === 'sports') {
      const totalLanes = state.layout.floors.reduce((s, f) => s + f.elements.filter(e => e.type === 'lane').length, 0);
      const totalSeats = state.layout.floors.reduce((s, f) => s + f.elements.reduce((ss, e) => ss + (e.seats || 0), 0), 0);
      el.innerHTML = `<strong>${totalLanes}</strong> sahə/zolaq · <strong>${totalSeats}</strong> tribuna yeri · cari sahə ölçüsü <strong>${sizeLabel}</strong>`;
    } else {
      const totalTables = state.layout.floors.reduce((s, f) => s + f.elements.filter(e => ['table', 'cabinet', 'booth'].includes(e.type)).length, 0);
      const totalSeats = state.layout.floors.reduce((s, f) => s + f.elements.reduce((ss, e) => ss + (e.seats || 0), 0), 0);
      const hasTerrace = state.layout.floors.some(f => f.isTerrace);
      el.innerHTML = `<strong>${state.layout.floors.length}</strong> mərtəbə${hasTerrace ? ' (terras daxil)' : ''} · <strong>${totalTables}</strong> masa/kabinet · <strong>${totalSeats}</strong> oturacaq · cari mərtəbə ölçüsü <strong>${sizeLabel}</strong>`;
    }
  }

  // ---- Save to API ----
  async function save() {
    const primary = currentFloor();
    const payloadLayout = {
      canvasW: primary.canvasW,
      canvasH: primary.canvasH,
      shape: primary.shape,
      sportType: state.layout.sportType,
      floors: state.layout.floors,
      elements: primary.elements, // flat backward-compat view
    };

    try {
      await KESF_API.request('/business/me', { method: 'PATCH', body: { layout: payloadLayout } });
      COMPONENTS.toast('Yer planı yadda saxlanıldı!', 'success');
      COMPONENTS.closeModal();
      if (typeof AUTH.hydrateFromApi === 'function') await AUTH.hydrateFromApi();
      setTimeout(() => { if (window.PAGES && PAGES.renderDashboard) PAGES.renderDashboard(); }, 400);
    } catch (e) {
      COMPONENTS.toast(e.message || 'Plan saxlanılarkən xəta oldu', 'error');
    }
  }

  return {
    open, addElement, selectElement, deleteSelected, rotateSelected, updateSelected,
    switchFloor, addFloor, addTerrace, removeFloor, setShape, setSportType,
    resizeCanvasFromInputs, undo, save,
  };
})();
