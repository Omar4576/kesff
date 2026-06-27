// ===== KESF APP CONTROLLER =====

const APP = (() => {

  // ===== INIT =====
  async function init() {
    if (typeof CATALOG !== 'undefined') {
      await CATALOG.hydrate();
    }
    AUTH.hydrateFromApi({ refresh: true });

    // Set up routes
    ROUTER.register('/', () => PAGES.renderHome());
    ROUTER.register('/explore', (params) => PAGES.renderExplore(params));
    ROUTER.register('/cities', () => PAGES.renderCities());
    ROUTER.register('/city/:id', (params) => PAGES.renderCity(params));
    ROUTER.register('/place/:id', (params) => PAGES.renderPlace(params));
    ROUTER.register('/profile', (params) => PAGES.renderProfile(params, params.tab));
    ROUTER.register('/saved', () => PAGES.renderSaved());
    ROUTER.register('/dashboard', () => PAGES.renderDashboard());
    ROUTER.register('/admin', () => PAGES.renderAdminDashboard());
    ROUTER.register('/business/register', () => PAGES.renderBusinessRegister());
    ROUTER.register('/business/login', () => PAGES.renderBusinessLogin());
    ROUTER.register('/about', () => PAGES.renderAbout());
    ROUTER.register('/contact', () => PAGES.renderContact());
    ROUTER.register('/privacy', () => PAGES.renderPrivacy());
    ROUTER.register('/terms', () => PAGES.renderTerms());

    ROUTER.init();
    if (AUTH.getCurrentUser()) {
      AUTH.getNotifications().then(({ unreadCount }) => {
        APP.updateNotifBadge(unreadCount);
      });
    }
    ROUTER.navigate(location.pathname + location.search, false);

    // Auth event listeners
    window.addEventListener('kesf:logout', () => {
      ROUTER.navigate('/');
    });

    // Close dropdowns / mobile menu on outside click
    document.addEventListener('click', (e) => {
      const menu = document.getElementById('user-dropdown');
      if (menu && !e.target.closest('.nav-user-menu')) {
        menu.classList.remove('open');
      }
      const mobileMenu = document.getElementById('mobile-menu');
      if (mobileMenu && mobileMenu.classList.contains('open') &&
        !e.target.closest('.mobile-menu') && !e.target.closest('.nav-mobile-menu')) {
        mobileMenu.classList.remove('open');
      }
    });

    // Escape key closes modals
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') COMPONENTS.closeModal();
    });
  }

  // ===== SEARCH =====
  function doSearch(query) {
    if (!query || !query.trim()) return;
    const q = query.trim();

    // Try to detect city
    const cityMatch = CITIES.find(c =>
      q.toLowerCase().includes(c.name.toLowerCase()) ||
      q.toLowerCase().includes(c.nameAz.toLowerCase())
    );

    // Try to detect category
    const catMatch = CATEGORIES.find(c =>
      q.toLowerCase().includes(c.label.toLowerCase()) ||
      q.toLowerCase().includes(c.id.toLowerCase())
    );

    let path = `/explore?q=${encodeURIComponent(q)}`;
    if (cityMatch) path += `&city=${cityMatch.id}`;
    if (catMatch) path += `&category=${catMatch.id}`;

    ROUTER.navigate(path);
  }

  // ===== FILTERS & PAGINATION =====
  function applyFilter(key, value) {
    const route = ROUTER.getCurrentRoute();
    const params = { ...(route ? route.params : {}) };
    if (value) {
      params[key] = value;
    } else {
      delete params[key];
    }
    // Changing filters resets pagination
    delete params.page;
    navigateExplore(params);
  }

  function goToPage(page) {
    const route = ROUTER.getCurrentRoute();
    const params = { ...(route ? route.params : {}) };
    params.page = page;
    navigateExplore(params);
  }

  function navigateExplore(params) {
    const query = Object.entries(params)
      .filter(([, v]) => v !== '' && v !== null && v !== undefined)
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
      .join('&');
    ROUTER.navigate(`/explore${query ? '?' + query : ''}`);
  }

  function clearFilters() {
    ROUTER.navigate('/explore');
  }

  function toggleFilters() {
    const sidebar = document.getElementById('filters-sidebar');
    if (sidebar) sidebar.classList.toggle('open');
  }

  // ===== BOOKMARKS =====
  async function toggleBookmark(placeId, btn) {
    const result = await AUTH.toggleBookmark(placeId);
    if (result.error) {
      COMPONENTS.toast('Please log in to save places', 'info');
      showLogin();
      return;
    }
    if (btn) {
      const isLarge = btn.classList.contains('bookmark-btn-large');
      btn.textContent = result.bookmarked ? (isLarge ? '♥ Saved' : '♥') : (isLarge ? '♡ Save' : '♡');
      btn.classList.toggle('active', result.bookmarked);
      // Update the other bookmark button instance on this page (card vs detail)
      const cardBtn = document.querySelector(`.place-card[data-id="${placeId}"] .bookmark-btn`);
      if (cardBtn && cardBtn !== btn) {
        cardBtn.textContent = result.bookmarked ? '♥' : '♡';
        cardBtn.classList.toggle('active', result.bookmarked);
      }
      const detailBtn = document.getElementById('detail-bookmark');
      if (detailBtn && detailBtn !== btn) {
        detailBtn.textContent = result.bookmarked ? '♥ Saved' : '♡ Save';
        detailBtn.classList.toggle('active', result.bookmarked);
      }
    }
    COMPONENTS.toast(result.bookmarked ? 'Place saved! ♥' : 'Removed from saved', result.bookmarked ? 'success' : 'info');
  }

  // ===== REVIEW MODAL =====
  function showReviewModal(placeId) {
    if (!AUTH.getSession()) { showLogin(); return; }
    let selectedRating = 0;
    window._onStarSelect = (val) => { selectedRating = val; };

    COMPONENTS.modal(
      'Write a Review',
      `<div class="review-form">
        <label>Your Rating</label>
        <div class="star-selector">${COMPONENTS.starRating(0, true)}</div>
        <label>Your Review</label>
        <textarea id="review-text" placeholder="Share your experience — what did you like, what should others know?" class="form-input review-textarea" maxlength="500"></textarea>
        <span class="char-count" id="char-count">0 / 500</span>
        <div id="review-error" class="form-error hidden"></div>
      </div>`,
      `<button onclick="APP.submitReview('${placeId}')" class="btn-primary">SUBMIT REVIEW</button>
       <button onclick="COMPONENTS.closeModal()" class="btn-outline">Cancel</button>`
    );

    const ta = document.getElementById('review-text');
    if (ta) ta.addEventListener('input', () => {
      document.getElementById('char-count').textContent = `${ta.value.length} / 500`;
    });
    window._currentRating = () => selectedRating;
  }

  async function submitReview(placeId) {
    const rating = window._currentRating ? window._currentRating() : 0;
    const text = document.getElementById('review-text').value;
    const user = AUTH.getCurrentUser();
    const errEl = document.getElementById('review-error');

    if (!rating) {
      errEl.textContent = 'Please select a rating'; errEl.classList.remove('hidden'); return;
    }
    if (!text || text.trim().length < 10) {
      errEl.textContent = 'Review must be at least 10 characters'; errEl.classList.remove('hidden'); return;
    }

    const result = await AUTH.addReview(placeId, rating, text, user.name);
    if (result.error) {
      errEl.textContent = result.error; errEl.classList.remove('hidden'); return;
    }

    COMPONENTS.closeModal();
    COMPONENTS.toast('Review submitted! Thank you.', 'success');
    PAGES.renderPlace({ id: placeId });
  }

  function loadMoreReviews(placeId) {
    const current = (window._reviewPageState && window._reviewPageState[placeId]) || 1;
    const route = ROUTER.getCurrentRoute();
    const params = { ...(route ? route.params : {}), rpage: current + 1 };
    PAGES.renderPlace(params);
  }

  async function toggleHelpful(reviewId, btn) {
    const result = await AUTH.toggleHelpful(reviewId);
    if (result.error) {
      COMPONENTS.toast('Please log in to vote', 'info');
      showLogin();
      return;
    }
    btn.classList.toggle('active', result.active);
    btn.textContent = result.helpful ? `👍 Helpful (${result.helpful})` : '👍 Helpful';
  }

  // ===== RESERVATIONS =====
  // ---- Spot picker state (lives outside modal so date/time changes can refresh it) ----
  const _resPicker = { selectedSpotId: null, selectedSpotLabel: null, takenSpots: [], place: null, activeFloor: 0 };

  function showReservationModal(placeId) {
    const allPlaces = Object.values(PLACES_DATA).flat();
    const place = allPlaces.find(p => p.id == placeId) ||
      (window._currentPlace && String(window._currentPlace.id) === String(placeId) ? window._currentPlace : null);
    if (!place) return;
    const user = AUTH.getCurrentUser();
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

    _resPicker.place = place;
    _resPicker.selectedSpotId = null;
    _resPicker.selectedSpotLabel = null;
    _resPicker.takenSpots = [];
    _resPicker.activeFloor = 0;

    const hasLayout = place.layout && Array.isArray(place.layout.floors) && place.layout.floors.length > 0
      && place.layout.floors.some(f => f.elements && f.elements.length > 0);

    const spotPickerSection = hasLayout ? `
      <div class="res-spot-section">
        <div class="res-spot-header">
          <span class="res-spot-title">Yer seçin</span>
          ${place.layout.floors.length > 1 ? `
            <div class="res-floor-tabs">
              ${place.layout.floors.map((f, i) => `
                <button class="res-floor-tab ${i === 0 ? 'active' : ''}" onclick="APP._resPickerSwitchFloor(${i})">${f.isTerrace ? '🌿 ' : ''}${f.name}</button>
              `).join('')}
            </div>
          ` : ''}
        </div>
        <div class="res-spot-canvas-wrap">
          <div id="res-spot-canvas-scroll" class="res-spot-canvas-scroll">
            <div id="res-spot-positioner" class="res-spot-positioner"></div>
          </div>
        </div>
        <div id="res-spot-chosen" class="res-spot-chosen hidden">
          ✓ Seçildi: <strong id="res-spot-chosen-label"></strong>
          <button class="res-spot-clear" onclick="APP._resPickerClear()">Ləğv et</button>
        </div>
        <p class="res-spot-hint">Masa və ya kabinet seçmək üçün kliklə. Boz olanlar artıq rezerv olunub.</p>
      </div>
    ` : '';

    COMPONENTS.modal(
      `Reserve at ${place.name}`,
      `<div class="reservation-form">
        <div class="reservation-place-mini">
          <div class="reservation-place-icon">${place.image || '📍'}</div>
          <div>
            <strong>${place.name}</strong>
            <span>${COMPONENTS.getCategoryLabel(place.category)} · ${place.city.charAt(0).toUpperCase() + place.city.slice(1)}</span>
          </div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label>Your Name</label>
            <input type="text" id="res-name" class="form-input" value="${user ? user.name : ''}" placeholder="Full name">
          </div>
          <div class="form-group">
            <label>Phone</label>
            <input type="text" id="res-phone" class="form-input" value="${user && user.phone ? user.phone : ''}" placeholder="+994 XX XXX XXXX">
          </div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label>Date</label>
            <input type="date" id="res-date" class="form-input" value="${tomorrow}" onchange="APP._resPickerRefreshAvailability()">
          </div>
          <div class="form-group">
            <label>Time</label>
            <input type="time" id="res-time" class="form-input" value="19:00" onchange="APP._resPickerRefreshAvailability()">
          </div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label>Guests</label>
            <select id="res-guests" class="form-input">
              ${[1,2,3,4,5,6,7,8,9,10].map(n => `<option value="${n}" ${n===2?'selected':''}>${n} guest${n>1?'s':''}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label>Occasion</label>
            <select id="res-occasion" class="form-input">
              <option value="casual">Casual visit</option>
              <option value="family">Family</option>
              <option value="date">Date</option>
              <option value="business">Business</option>
              <option value="birthday">Birthday</option>
            </select>
          </div>
        </div>
        ${spotPickerSection}
        <div class="form-group">
          <label>Notes</label>
          <textarea id="res-notes" class="form-input review-textarea" placeholder="Table preference, children, allergies, or anything else"></textarea>
        </div>
        <div id="reservation-error" class="form-error hidden"></div>
      </div>`,
      `<button onclick="APP.submitReservation('${placeId}')" class="btn-primary">SEND RESERVATION</button>
       <button onclick="COMPONENTS.closeModal()" class="btn-outline">Cancel</button>`,
      true
    );

    if (hasLayout) {
      setTimeout(() => {
        _resPickerRenderFloor();
        _resPickerFetchAvailability(tomorrow, '19:00');
      }, 30);
    }
  }

  // ---- Internal spot picker helpers (exposed on APP for inline handlers) ----
  function _resPickerRenderFloor() {
    const place = _resPicker.place;
    if (!place || !place.layout) return;
    const floor = place.layout.floors[_resPicker.activeFloor];
    if (!floor) return;
    const isSports = place.category === 'sports';

    const positioner = document.getElementById('res-spot-positioner');
    if (!positioner) return;

    const scale = Math.min(1, 560 / Math.max(floor.canvasW, 1));
    const displayW = Math.round(floor.canvasW * scale);
    const displayH = Math.round(floor.canvasH * scale);

    positioner.style.width = displayW + 'px';
    positioner.style.height = displayH + 'px';
    positioner.style.position = 'relative';
    positioner.style.flexShrink = '0';

    // Build canvas HTML (read-only, scaled)
    let html = `<div class="res-spot-canvas" style="width:${displayW}px;height:${displayH}px;position:relative;overflow:hidden;background:#fff;border:2px solid #000;box-sizing:border-box;">`;

    // Sport markings (reuse LAYOUT_EDITOR internals via a fake state-less render)
    if (isSports && typeof LAYOUT_EDITOR !== 'undefined') {
      const fakeFloor = { ...floor, canvasW: displayW, canvasH: displayH };
      const tmpState = { category: 'sports', layout: { sportType: place.layout.sportType || 'football' } };
      html += _resRenderSportMarkings(fakeFloor, tmpState.layout.sportType);
    }

    // Elements
    const bookableTypes = ['table','cabinet','booth','lane','stand'];
    (floor.elements || []).forEach(el => {
      const isBookable = bookableTypes.includes(el.type);
      const isTaken = _resPicker.takenSpots.includes(el.id);
      const isSelected = _resPicker.selectedSpotId === el.id;

      const sx = el.x * scale, sy = el.y * scale;
      const sw = el.w * scale, sh = el.h * scale;

      const ICONS = { table:'🪑', cabinet:'🚪', booth:'🛋️', bar:'🍸', kitchen:'🍳', toilet:'🚻', staircase:'🪜', entrance:'🚶', wall:'▬', lane:'🛣️', goal:'🥅', net:'🥎', locker:'🚪', stand:'🎫', pool:'🏊' };
      const icon = ICONS[el.type] || '◻';

      let cls = 'res-el';
      if (isBookable) cls += ' res-el-bookable';
      if (isTaken) cls += ' res-el-taken';
      if (isSelected) cls += ' res-el-selected';
      if (!isBookable) cls += ' res-el-fixed';

      const onclick = isBookable && !isTaken
        ? `onclick="APP._resPickerSelect('${el.id}','${(el.label || el.type).replace(/'/g,'')}')"` : '';

      html += `<div class="${cls}" ${onclick} style="position:absolute;left:${sx}px;top:${sy}px;width:${sw}px;height:${sh}px;transform:rotate(${el.rotation||0}deg);box-sizing:border-box;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;overflow:hidden;font-size:${Math.max(8, 11*scale)}px;">
        <span style="font-size:${Math.max(10,16*scale)}px;line-height:1">${el.type === 'wall' ? '' : icon}</span>
        <span style="font-size:${Math.max(7,10*scale)}px;line-height:1.1;text-align:center;max-width:90%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${el.label || ''}</span>
        ${el.seats > 0 ? `<span style="position:absolute;top:2px;right:2px;background:#000;color:#fff;font-size:${Math.max(6,8*scale)}px;padding:1px 3px;border-radius:2px">${el.seats}</span>` : ''}
      </div>`;
    });

    html += '</div>';
    positioner.innerHTML = html;
  }

  function _resRenderSportMarkings(floor, sportType) {
    const SPORT_TYPES = {
      football: { label:'Futbol', icon:'⚽', ratio:1.55, color:'#2d6a2d', markings:'football' },
      tennis:   { label:'Tennis', icon:'🎾', ratio:2.36, color:'#2255aa', markings:'tennis' },
      basketball:{ label:'Basketbol', icon:'🏀', ratio:1.87, color:'#c05a10', markings:'basketball' },
      volleyball:{ label:'Voleybol', icon:'🏐', ratio:2.0,  color:'#b8960c', markings:'volleyball' },
      padel:    { label:'Padel', icon:'🎾', ratio:2.0, color:'#2255aa', markings:'tennis' },
      tabletennis:{ label:'Stolüstü Tennis', icon:'🏓', ratio:1.83, color:'#1a5c1a', markings:'tabletennis' },
      swimming: { label:'Üzgüçülük', icon:'🏊', ratio:2.0, color:'#0077b6', markings:'pool' },
      gym:      { label:'Gym', icon:'🏋️', ratio:1.4, color:'#1a1a2e', markings:'none' },
    };
    const def = SPORT_TYPES[sportType] || SPORT_TYPES.football;
    if (def.markings === 'none') return `<div style="position:absolute;inset:0;background:${def.color};display:flex;align-items:center;justify-content:center;font-size:32px;opacity:0.3">${def.icon}</div>`;

    const margin = 12;
    const availW = floor.canvasW - margin * 2, availH = floor.canvasH - margin * 2;
    let cW, cH;
    if (availW / availH > def.ratio) { cH = availH; cW = cH * def.ratio; }
    else { cW = availW; cH = cW / def.ratio; }
    const left = (floor.canvasW - cW) / 2, top = (floor.canvasH - cH) / 2;

    const lineStyle = 'position:absolute;background:rgba(255,255,255,0.75);pointer-events:none';
    let inner = '';
    if (def.markings === 'football') {
      inner = `<div style="${lineStyle};left:50%;top:0;width:2px;height:100%;transform:translateX(-50%)"></div>
               <div style="position:absolute;left:50%;top:50%;width:22%;padding-bottom:22%;margin-left:-11%;margin-top:-11%;border:2px solid rgba(255,255,255,0.75);border-radius:50%;transform:none;pointer-events:none"></div>
               <div style="position:absolute;left:0;top:25%;width:12%;height:50%;border:2px solid rgba(255,255,255,0.75);pointer-events:none"></div>
               <div style="position:absolute;right:0;top:25%;width:12%;height:50%;border:2px solid rgba(255,255,255,0.75);pointer-events:none"></div>`;
    } else if (def.markings === 'tennis') {
      inner = `<div style="${lineStyle};left:50%;top:0;width:2px;height:100%;transform:translateX(-50%)"></div>
               <div style="${lineStyle};left:5%;top:25%;width:45%;height:2px"></div>
               <div style="${lineStyle};right:5%;top:25%;width:45%;height:2px"></div>
               <div style="${lineStyle};left:5%;bottom:25%;width:45%;height:2px"></div>`;
    } else if (def.markings === 'basketball') {
      inner = `<div style="${lineStyle};left:50%;top:0;width:2px;height:100%;transform:translateX(-50%)"></div>
               <div style="position:absolute;left:50%;top:50%;width:20%;padding-bottom:20%;margin-left:-10%;margin-top:-10%;border:2px solid rgba(255,255,255,0.75);border-radius:50%;pointer-events:none"></div>`;
    } else if (def.markings === 'volleyball') {
      inner = `<div style="${lineStyle};left:50%;top:0;width:3px;height:100%;transform:translateX(-50%)"></div>`;
    } else if (def.markings === 'tabletennis') {
      inner = `<div style="${lineStyle};left:50%;top:0;width:2px;height:100%;transform:translateX(-50%)"></div>`;
    } else if (def.markings === 'pool') {
      inner = [16.6,33.3,50,66.6,83.3].map(p => `<div style="${lineStyle};left:0;top:${p}%;width:100%;height:3px"></div>`).join('');
    }

    return `<div style="position:absolute;left:${left}px;top:${top}px;width:${cW}px;height:${cH}px;background:${def.color};border:2px solid rgba(255,255,255,0.6);overflow:hidden;pointer-events:none">${inner}<span style="position:absolute;top:5px;left:50%;transform:translateX(-50%);font-size:10px;color:rgba(255,255,255,0.8);white-space:nowrap;font-weight:600;text-transform:uppercase;letter-spacing:0.05em">${def.icon} ${def.label}</span></div>`;
  }

  async function _resPickerFetchAvailability(date, time) {
    const place = _resPicker.place;
    if (!place) return;
    try {
      const data = await KESF_API.request(`/reservations/availability?businessId=${place.id}&date=${date}&time=${time}`);
      _resPicker.takenSpots = data.takenSpots || [];
    } catch (e) {
      _resPicker.takenSpots = [];
    }
    // Clear selection if selected spot is now taken
    if (_resPicker.selectedSpotId && _resPicker.takenSpots.includes(_resPicker.selectedSpotId)) {
      _resPicker.selectedSpotId = null;
      _resPicker.selectedSpotLabel = null;
      _resPickerUpdateChosen();
    }
    _resPickerRenderFloor();
  }

  function _resPickerRefreshAvailability() {
    const date = document.getElementById('res-date')?.value;
    const time = document.getElementById('res-time')?.value;
    if (date && time) _resPickerFetchAvailability(date, time);
  }

  function _resPickerSwitchFloor(index) {
    _resPicker.activeFloor = index;
    // Update tab buttons
    document.querySelectorAll('.res-floor-tab').forEach((btn, i) => {
      btn.classList.toggle('active', i === index);
    });
    _resPickerRenderFloor();
  }

  function _resPickerSelect(spotId, spotLabel) {
    _resPicker.selectedSpotId = spotId;
    _resPicker.selectedSpotLabel = spotLabel;
    _resPickerUpdateChosen();
    _resPickerRenderFloor();
  }

  function _resPickerClear() {
    _resPicker.selectedSpotId = null;
    _resPicker.selectedSpotLabel = null;
    _resPickerUpdateChosen();
    _resPickerRenderFloor();
  }

  function _resPickerUpdateChosen() {
    const el = document.getElementById('res-spot-chosen');
    const lbl = document.getElementById('res-spot-chosen-label');
    if (!el) return;
    if (_resPicker.selectedSpotId) {
      el.classList.remove('hidden');
      if (lbl) lbl.textContent = _resPicker.selectedSpotLabel;
    } else {
      el.classList.add('hidden');
    }
  }

  async function submitReservation(placeId) {
    const allPlaces = Object.values(PLACES_DATA).flat();
    const place = allPlaces.find(p => p.id == placeId) ||
      (window._currentPlace && String(window._currentPlace.id) === String(placeId) ? window._currentPlace : null);
    const errEl = document.getElementById('reservation-error');
    const name = document.getElementById('res-name').value.trim();
    const phone = document.getElementById('res-phone').value.trim();
    const date = document.getElementById('res-date').value;
    const time = document.getElementById('res-time').value;
    const guests = document.getElementById('res-guests').value;
    const occasion = document.getElementById('res-occasion').value;
    const notes = document.getElementById('res-notes').value;

    if (!name || name.length < 2) {
      errEl.textContent = 'Please enter your name'; errEl.classList.remove('hidden'); return;
    }
    if (!AUTH.validatePhone(phone)) {
      errEl.textContent = 'Please enter a valid phone number'; errEl.classList.remove('hidden'); return;
    }
    if (!date || !time) {
      errEl.textContent = 'Please choose a date and time'; errEl.classList.remove('hidden'); return;
    }

    const result = await AUTH.createReservation({
      placeId,
      placeName: place ? place.name : 'Unknown place',
      city: place ? place.city : '',
      category: place ? place.category : '',
      name,
      phone,
      date,
      time,
      guests: parseInt(guests, 10),
      occasion,
      notes,
      spotId: _resPicker.selectedSpotId || undefined,
      spotLabel: _resPicker.selectedSpotLabel || undefined,
    });
    if (result.error) {
      errEl.textContent = result.error; errEl.classList.remove('hidden'); return;
    }
    COMPONENTS.closeModal();
    COMPONENTS.toast(_resPicker.selectedSpotLabel
      ? `Reservation sent — ${_resPicker.selectedSpotLabel} selected`
      : 'Reservation request sent', 'success');
    _resPicker.selectedSpotId = null;
    _resPicker.selectedSpotLabel = null;
  }

  async function requestPremium() {
    const confirmed = confirm('Premium plana keçmək üçün müraciət göndərilsin? Komandamız 24 saat ərzində sizinlə əlaqə saxlayacaq.');
    if (!confirmed) return;

    try {
      const data = await KESF_API.request('/business/me/subscription', {
        method: 'PATCH',
        body: { action: 'request_premium' },
      });
      COMPONENTS.toast('Müraciətiniz göndərildi! Tezliklə əlaqə saxlayacağıq.', 'success');
      setTimeout(() => PAGES.renderDashboard(), 600);
    } catch (e) {
      COMPONENTS.toast(e.message || 'Xəta baş verdi', 'error');
    }
  }

  async function selectBusinessPlan(plan) {
    const result = await AUTH.selectBusinessPlan(plan);
    if (result.error) { COMPONENTS.toast(result.error, 'error'); return; }
    COMPONENTS.toast(`Plan yeniləndi`, 'success');
    PAGES.renderDashboard();
  }

  // ===== PHOTO LIGHTBOX =====
  function openPhotoLightbox(placeId, index) {
    const allPlaces = Object.values(PLACES_DATA).flat();
    const place = allPlaces.find(p => p.id == placeId) ||
      (window._currentPlace && String(window._currentPlace.id) === String(placeId) ? window._currentPlace : null);
    if (!place || !place.photos || !place.photos.length) return;
    let current = index || 0;

    const render = () => `
      <div style="position:relative">
        <img src="${place.photos[current]}" class="modal-photo-img" alt="${place.name}">
        ${place.photos.length > 1 ? `
          <button onclick="APP._lightboxNav('${placeId}',-1)" style="position:absolute;left:8px;top:50%;transform:translateY(-50%);background:rgba(0,0,0,0.5);color:#fff;border:none;width:36px;height:36px;border-radius:50%;font-size:18px;cursor:pointer">‹</button>
          <button onclick="APP._lightboxNav('${placeId}',1)" style="position:absolute;right:8px;top:50%;transform:translateY(-50%);background:rgba(0,0,0,0.5);color:#fff;border:none;width:36px;height:36px;border-radius:50%;font-size:18px;cursor:pointer">›</button>
          <div style="position:absolute;bottom:8px;left:50%;transform:translateX(-50%);background:rgba(0,0,0,0.5);color:#fff;padding:4px 10px;border-radius:4px;font-family:var(--font-mono);font-size:11px">${current + 1} / ${place.photos.length}</div>
        ` : ''}
      </div>`;

    window._lightboxState = { placeId, current: () => current, set: (v) => { current = v; } };
    COMPONENTS.modal(place.name, render(), '', true);
  }

  function _lightboxNav(placeId, dir) {
    const allPlaces = Object.values(PLACES_DATA).flat();
    const place = allPlaces.find(p => p.id == placeId) ||
      (window._currentPlace && String(window._currentPlace.id) === String(placeId) ? window._currentPlace : null);
    if (!place || !window._lightboxState) return;
    let current = window._lightboxState.current();
    current = (current + dir + place.photos.length) % place.photos.length;
    window._lightboxState.set(current);
    openPhotoLightbox(placeId, current);
  }

  // ===== AUTH MODALS =====
  function showLogin() {
    COMPONENTS.modal(
      '',
      `<div class="auth-modal">
        <div class="auth-logo-sm"><span class="logo-mark">◈</span> KESF</div>
        <h2 class="auth-modal-title">Welcome back</h2>
        <p class="auth-modal-sub">Log in to save places and write reviews.</p>
        <div class="form-group">
          <label>Email</label>
          <input type="email" id="login-email" placeholder="you@example.com" class="form-input" onkeydown="if(event.key==='Enter')APP.doLogin()">
        </div>
        <div class="form-group">
          <label>Password</label>
          <input type="password" id="login-password" placeholder="Your password" class="form-input" onkeydown="if(event.key==='Enter')APP.doLogin()">
        </div>
        <div id="login-error" class="form-error hidden"></div>
        <button onclick="APP.doLogin()" class="btn-primary btn-block">LOG IN →</button>
        <p class="auth-switch">Don't have an account? <button onclick="COMPONENTS.closeModal();APP.showRegister()" class="link-btn">Sign up free</button></p>
        <div class="auth-divider"><span>OR</span></div>
        <p class="auth-switch">Own a business? <button onclick="COMPONENTS.closeModal();ROUTER.navigate('/business/login')" class="link-btn">Business login →</button></p>
      </div>`
    );
    setTimeout(() => document.getElementById('login-email')?.focus(), 100);
  }

  async function doLogin() {
    const email = document.getElementById('login-email').value;
    const password = document.getElementById('login-password').value;
    const errEl = document.getElementById('login-error');

    const result = await AUTH.loginUser(email, password);
    if (result.error) {
      errEl.textContent = result.error;
      errEl.classList.remove('hidden');
      return;
    }

    COMPONENTS.closeModal();
    COMPONENTS.toast(`Welcome back, ${result.user.name}!`, 'success');

    // If a business account logged in via the personal modal, send to dashboard
    if (result.user.userType === 'business') {
      ROUTER.navigate('/dashboard');
      return;
    }

    if (result.user.userType === 'admin') {
      ROUTER.navigate('/admin');
      return;
    }

    const route = ROUTER.getCurrentRoute();
    if (route) {
      refreshCurrentPage();
    } else {
      ROUTER.navigate('/');
    }
  }

  function refreshCurrentPage() {
    const route = ROUTER.getCurrentRoute();
    if (!route) { ROUTER.navigate('/'); return; }
    // Re-run the handler for the current path to refresh nav/login state
    ROUTER.navigate(location.pathname + location.search, false);
  }

  function showRegister() {
    COMPONENTS.modal(
      '',
      `<div class="auth-modal">
        <div class="auth-logo-sm"><span class="logo-mark">◈</span> KESF</div>
        <h2 class="auth-modal-title">Join Kesf</h2>
        <p class="auth-modal-sub">Discover and review the best places in Azerbaijan.</p>
        <div class="form-group">
          <label>Your Name</label>
          <input type="text" id="reg-name" placeholder="Your full name" class="form-input">
        </div>
        <div class="form-group">
          <label>Email</label>
          <input type="email" id="reg-email" placeholder="you@example.com" class="form-input">
        </div>
        <div class="form-group">
          <label>Password</label>
          <input type="password" id="reg-password" placeholder="Min. 8 characters with letters & numbers" class="form-input" oninput="APP.updatePasswordStrength(this.value,'reg-strength')" onkeydown="if(event.key==='Enter')APP.doRegister()">
          <div class="password-strength" id="reg-strength"><span></span><span></span><span></span><span></span><span></span></div>
        </div>
        <div id="reg-error" class="form-error hidden"></div>
        <button onclick="APP.doRegister()" class="btn-primary btn-block">CREATE ACCOUNT →</button>
        <p class="auth-switch">Already have an account? <button onclick="COMPONENTS.closeModal();APP.showLogin()" class="link-btn">Log in</button></p>
        <div class="auth-divider"><span>OR</span></div>
        <p class="auth-switch">Own a business? <button onclick="COMPONENTS.closeModal();ROUTER.navigate('/business/register')" class="link-btn">Register as a business →</button></p>
      </div>`
    );
    setTimeout(() => document.getElementById('reg-name')?.focus(), 100);
  }

  async function doRegister() {
    const name = document.getElementById('reg-name').value;
    const email = document.getElementById('reg-email').value;
    const password = document.getElementById('reg-password').value;
    const errEl = document.getElementById('reg-error');

    const result = await AUTH.registerUser({ name, email, password, userType: 'user' });
    if (result.error) {
      errEl.textContent = result.error;
      errEl.classList.remove('hidden');
      return;
    }

    COMPONENTS.closeModal();
    COMPONENTS.toast(`Welcome to Kesf, ${result.user.name}! 🎉`, 'success');
    refreshCurrentPage();
  }

  async function registerBusiness() {
    const name = document.getElementById('biz-name').value;
    const email = document.getElementById('biz-email').value;
    const password = document.getElementById('biz-password').value;
    const phone = document.getElementById('biz-phone').value;
    const businessName = document.getElementById('biz-bname').value;
    const businessCategory = document.getElementById('biz-bcat').value;
    const businessCity = document.getElementById('biz-bcity').value;
    const businessAddress = document.getElementById('biz-baddr').value;
    const businessPhone = document.getElementById('biz-bphone').value;
    const businessDescription = document.getElementById('biz-bdesc').value;
    const terms = document.getElementById('biz-terms').checked;
    const errEl = document.getElementById('biz-error');

    if (!terms) {
      errEl.textContent = 'Please agree to the Terms of Service and Privacy Policy';
      errEl.classList.remove('hidden');
      return;
    }

    const result = await AUTH.registerUser({
      name, email, password, phone, userType: 'business',
      businessName, businessCategory, businessCity, businessAddress, businessPhone, businessDescription
    });
    if (result.error) {
      errEl.textContent = result.error;
      errEl.classList.remove('hidden');
      return;
    }

    COMPONENTS.toast('Business account created! 🎉', 'success');
    ROUTER.navigate('/dashboard');
  }

  async function doBusinessLogin() {
    const email = document.getElementById('bizlogin-email').value;
    const password = document.getElementById('bizlogin-password').value;
    const errEl = document.getElementById('bizlogin-error');

    const result = await AUTH.loginUser(email, password);
    if (result.error) {
      errEl.textContent = result.error;
      errEl.classList.remove('hidden');
      return;
    }
    if (result.user.userType !== 'business') {
      errEl.textContent = 'This account is not registered as a business. Use the personal login instead.';
      errEl.classList.remove('hidden');
      return;
    }

    COMPONENTS.toast(`Welcome back, ${result.user.businessName}!`, 'success');
    ROUTER.navigate('/dashboard');
  }

  function updatePasswordStrength(password, containerId) {
    const score = AUTH.passwordStrength(password);
    const container = document.getElementById(containerId);
    if (!container) return;
    const spans = container.querySelectorAll('span');
    spans.forEach((s, i) => {
      s.className = '';
      if (i < score) {
        s.className = score <= 2 ? 'weak' : score <= 3 ? 'medium' : 'strong';
      }
    });
  }

  // ===== USER MENU =====
  function toggleUserMenu() {
    const dropdown = document.getElementById('user-dropdown');
    if (dropdown) dropdown.classList.toggle('open');
  }

  function toggleMobileMenu() {
    const menu = document.getElementById('mobile-menu');
    if (menu) menu.classList.toggle('open');
  }

  function closeMobileMenu() {
    const menu = document.getElementById('mobile-menu');
    if (menu) menu.classList.remove('open');
  }

  // ===== PROFILE ACTIONS =====
  function switchProfileTab(tab, btn) {
    document.querySelectorAll('.profile-tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.profile-tab-content').forEach(c => c.classList.add('hidden'));
    if (btn) btn.classList.add('active');
    document.getElementById(`profile-tab-${tab}`)?.classList.remove('hidden');
  }

  async function updateProfile() {
    const user = AUTH.getCurrentUser();
    if (!user) return;
    const name = document.getElementById('settings-name').value;
    const phone = document.getElementById('settings-phone').value;
    const msgEl = document.getElementById('profile-update-msg');

    if (!name || name.trim().length < 2) {
      msgEl.innerHTML = '<div class="form-error">Name must be at least 2 characters</div>';
      return;
    }
    if (phone && !AUTH.validatePhone(phone)) {
      msgEl.innerHTML = '<div class="form-error">Please enter a valid phone number</div>';
      return;
    }

    const result = await AUTH.updateUser(user.id, { name, phone });
    if (result.error) {
      msgEl.innerHTML = `<div class="form-error">${result.error}</div>`;
      return;
    }
    msgEl.innerHTML = '<div class="form-success">Profile updated!</div>';
    COMPONENTS.toast('Profile updated!', 'success');
    setTimeout(() => refreshCurrentPage(), 600);
  }

  async function changePassword() {
    const user = AUTH.getCurrentUser();
    if (!user) return;
    const current = document.getElementById('settings-current-password').value;
    const next = document.getElementById('settings-new-password').value;
    const msgEl = document.getElementById('password-update-msg');

    const result = await AUTH.changePassword(user.id, current, next);
    if (result.error) {
      msgEl.innerHTML = `<div class="form-error">${result.error}</div>`;
      return;
    }
    msgEl.innerHTML = '<div class="form-success">Password updated!</div>';
    document.getElementById('settings-current-password').value = '';
    document.getElementById('settings-new-password').value = '';
    COMPONENTS.toast('Password updated!', 'success');
  }

  async function saveBusiness() {
    const user = AUTH.getCurrentUser();
    if (!user || user.userType !== 'business') return;
    const msgEl = document.getElementById('dash-save-msg');

    const category = document.getElementById('dash-bcat')?.value || '';

    // Restoran xüsusiyyətləri
    const floorsEl = document.getElementById('dash-floors');
    const terraceEl = document.getElementById('dash-terrace');
    const tableRows = document.querySelectorAll('.dash-table-row');

    const updates = {
      name: document.getElementById('dash-bname')?.value || '',
      category,
      city: document.getElementById('dash-bcity')?.value || '',
      address: document.getElementById('dash-baddr')?.value || '',
      phone: document.getElementById('dash-bphone')?.value || '',
      website: document.getElementById('dash-bwebsite')?.value || '',
      description: document.getElementById('dash-bdesc')?.value || '',
    };

    // Restoran xüsusiyyətləri — category yoxlamadan, element varsa əlavə et
    if (floorsEl) updates.floors = parseInt(floorsEl.value, 10) || 1;
    if (terraceEl) updates.hasTerrace = terraceEl.checked;
    if (tableRows.length > 0 || floorsEl) {
      updates.tables = Array.from(tableRows).map((row, i) => ({
        id: i + 1,
        seats: parseInt(row.querySelector('.table-seats-input')?.value, 10) || 2,
      }));
    }

    if (!updates.name || updates.name.trim().length < 2) {
      msgEl.innerHTML = '<div class="form-error">Business name is required</div>';
      return;
    }

    // Həmişə API üzərindən göndər
    let result;
    if (KESF_API.getToken()) {
      try {

        const data = await KESF_API.request('/business/me', { method: 'PATCH', body: updates });
        result = { success: true, business: data.business };
      } catch (e) {
        result = { error: e.message };
      }
    } else {
      const business = AUTH.getBusinessByOwner(user.id);
      if (business) {
        result = await AUTH.updateBusiness(business.id, updates);
      } else {
        result = { error: 'Business tapılmadı' };
      }
    }

    if (result.error) {
      msgEl.innerHTML = `<div class="form-error">${result.error}</div>`;
      return;
    }

    msgEl.innerHTML = '<div class="form-success">Business info saved!</div>';
    COMPONENTS.toast('Business info saved!', 'success');

    // Cache-i təmizlə ki köhnə data göstərilməsin
    if (typeof AUTH.hydrateFromApi === 'function') {
      await AUTH.hydrateFromApi();
    }
    setTimeout(() => PAGES.renderDashboard(), 600);
  }

  // ===== CONTACT FORM =====
  async function submitContact() {
    const name = document.getElementById('contact-name').value;
    const email = document.getElementById('contact-email').value;
    const message = document.getElementById('contact-message').value;
    const msgEl = document.getElementById('contact-msg');

    if (!name || name.trim().length < 2) {
      msgEl.innerHTML = '<div class="form-error">Please enter your name</div>';
      return;
    }
    if (!AUTH.validateEmail(email)) {
      msgEl.innerHTML = '<div class="form-error">Please enter a valid email address</div>';
      return;
    }
    if (!message || message.trim().length < 10) {
      msgEl.innerHTML = '<div class="form-error">Message must be at least 10 characters</div>';
      return;
    }

    const result = await AUTH.submitContact({
      name,
      email,
      subject: document.getElementById('contact-subject').value,
      message,
    });
    if (result.error) {
      msgEl.innerHTML = `<div class="form-error">${result.error}</div>`;
      return;
    }

    msgEl.innerHTML = '<div class="form-success">Message sent! We\'ll get back to you soon.</div>';
    document.getElementById('contact-name').value = '';
    document.getElementById('contact-email').value = '';
    document.getElementById('contact-message').value = '';
    COMPONENTS.toast('Message sent — thank you!', 'success');
  }

  // ===== UTILITIES =====
  function openMaps(lat, lng, name) {
    window.open(`https://www.google.com/maps/search/?api=1&query=${lat},${lng}&query_place_id=${encodeURIComponent(name)}`, '_blank');
  }

  function copyLink() {
    const url = location.href;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(() => {
        COMPONENTS.toast('Link copied!', 'success');
      }).catch(() => fallbackCopy(url));
    } else {
      fallbackCopy(url);
    }
  }

  function fallbackCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); COMPONENTS.toast('Link copied!', 'success'); }
    catch (e) { COMPONENTS.toast('Could not copy link', 'error'); }
    document.body.removeChild(ta);
  }

  function shareWhatsApp(name) {
    window.open(`https://wa.me/?text=${encodeURIComponent(`Check out ${name} on Kesf: ${location.href}`)}`, '_blank');
  }

  async function acceptReservation(reservationId) {
    const result = await AUTH.updateReservationStatus(reservationId, 'confirmed');
    if (result.error) { COMPONENTS.toast(result.error, 'error'); return; }
    COMPONENTS.toast('Rezervasiya təsdiqləndi ✓', 'success');
    PAGES.renderDashboard();
  }

  async function declineReservation(reservationId) {
    const result = await AUTH.updateReservationStatus(reservationId, 'declined');
    if (result.error) { COMPONENTS.toast(result.error, 'error'); return; }
    COMPONENTS.toast('Rezervasiya rədd edildi', 'info');
    PAGES.renderDashboard();
  }

  // ===== CHAT =====
  async function openChat(businessId) {
    if (!AUTH.getCurrentUser()) { showLogin(); return; }
    const result = await AUTH.startConversation(businessId);
    if (result.error) { COMPONENTS.toast(result.error, 'error'); return; }
    showChatModal(result.conversation);
  }

  let _chatPollInterval = null;
  let _chatLastMsgCount = 0;

  function stopChatPolling() {
    if (_chatPollInterval) {
      clearInterval(_chatPollInterval);
      _chatPollInterval = null;
    }
  }

  async function showChatModal(conv) {
    stopChatPolling();
    const { messages } = await AUTH.getMessages(conv.id);
    _chatLastMsgCount = messages.length;

    COMPONENTS.modal(
      `💬 ${conv.business?.name || 'Çat'}`,
      `<div id="chat-messages" style="max-height:360px;overflow-y:auto;display:flex;flex-direction:column;gap:8px;padding:4px 0">
        ${renderChatMessages(messages)}
      </div>
      <div style="display:flex;gap:8px;margin-top:12px">
        <input type="text" id="chat-input" class="form-input" placeholder="Mesaj yazın…"
          style="flex:1" onkeydown="if(event.key==='Enter')APP.sendChatMessage('${conv.id}')">
        <button class="btn-primary" onclick="APP.sendChatMessage('${conv.id}')">→</button>
      </div>`,
      '',
      false
    );

    scrollChatToBottom();
    window._activeChatConvId = conv.id;

    // Polling: hər 3 saniyədə yeni mesajları yoxla
    _chatPollInterval = setInterval(async () => {
      // Modal bağlanıbsa polling-i dayandır
      if (!document.getElementById('chat-messages')) {
        stopChatPolling();
        return;
      }
      const { messages: newMessages } = await AUTH.getMessages(conv.id);
      if (newMessages.length !== _chatLastMsgCount) {
        _chatLastMsgCount = newMessages.length;
        const container = document.getElementById('chat-messages');
        if (container) {
          const wasAtBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 60;
          container.innerHTML = renderChatMessages(newMessages);
          if (wasAtBottom) scrollChatToBottom();
        }
      }
    }, 3000);
  }

  function renderChatMessages(messages) {
    if (!messages.length) {
      return '<p style="text-align:center;color:var(--color-iron-caption);font-size:var(--text-body-sm)">Hələ mesaj yoxdur. Salam yazın!</p>';
    }
    return messages.map(m => `
      <div style="display:flex;flex-direction:column;align-items:${m.mine ? 'flex-end' : 'flex-start'}">
        <div style="max-width:78%;padding:8px 12px;border-radius:12px;font-size:var(--text-body-sm);
          background:${m.mine ? 'var(--color-carbon)' : 'var(--color-frost-surface)'};
          color:${m.mine ? 'var(--color-paper-white)' : 'var(--color-carbon)'}">
          ${m.body}
        </div>
        <span style="font-size:10px;color:var(--color-pewter-rule);margin-top:2px">
          ${new Date(m.createdAt).toLocaleTimeString('az-AZ', { hour: '2-digit', minute: '2-digit' })}
        </span>
      </div>
    `).join('');
  }

  function scrollChatToBottom() {
    setTimeout(() => {
      const el = document.getElementById('chat-messages');
      if (el) el.scrollTop = el.scrollHeight;
    }, 50);
  }

  async function sendChatMessage(convId) {
    const input = document.getElementById('chat-input');
    if (!input || !input.value.trim()) return;
    const body = input.value.trim();
    input.value = '';
    input.focus();

    const result = await AUTH.sendMessage(convId, body);
    if (result.error) { COMPONENTS.toast(result.error, 'error'); return; }

    // Dərhal UI-a əlavə et, polling-i gözləmə
    const container = document.getElementById('chat-messages');
    if (container) {
      _chatLastMsgCount++;
      const div = document.createElement('div');
      div.style.cssText = 'display:flex;flex-direction:column;align-items:flex-end';
      div.innerHTML = `
        <div style="max-width:78%;padding:8px 12px;border-radius:12px;font-size:var(--text-body-sm);background:var(--color-carbon);color:var(--color-paper-white)">${body}</div>
        <span style="font-size:10px;color:var(--color-pewter-rule);margin-top:2px">${new Date().toLocaleTimeString('az-AZ', { hour: '2-digit', minute: '2-digit' })}</span>
      `;
      container.appendChild(div);
      scrollChatToBottom();
    }
  }

  async function showInbox() {
    if (!AUTH.getCurrentUser()) { showLogin(); return; }
    const { conversations } = await AUTH.getConversations();

    COMPONENTS.modal(
      '💬 Mesajlar',
      conversations.length === 0
        ? '<p style="text-align:center;color:var(--color-iron-caption)">Hələ söhbət yoxdur.</p>'
        : conversations.map(c => `
          <div onclick="APP.showChatModal(${JSON.stringify(c).replace(/"/g, '&quot;')})" 
            style="display:flex;align-items:center;gap:12px;padding:12px 0;border-bottom:1px solid var(--color-ash-hairline);cursor:pointer">
            <div style="width:40px;height:40px;border-radius:50%;background:var(--color-frost-surface);display:flex;align-items:center;justify-content:center;font-size:18px;flex-shrink:0">
              💬
            </div>
            <div style="flex:1;min-width:0">
              <strong style="display:block">${c.business?.name || 'Biznes'}</strong>
              <span style="font-size:var(--text-body-sm);color:var(--color-iron-caption);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;display:block">
                ${c.lastMessage || 'Mesaj yoxdur'}
              </span>
            </div>
            ${c.unreadCount > 0 ? `<span style="background:#e53935;color:#fff;border-radius:50%;min-width:20px;height:20px;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:700">${c.unreadCount}</span>` : ''}
          </div>
        `).join(''),
      `<button onclick="COMPONENTS.closeModal()" class="btn-outline">Bağla</button>`
    );
  }

  async function showNotifications() {
    const { notifications, unreadCount } = await AUTH.getNotifications();
    await AUTH.markNotificationsRead();
    updateNotifBadge(0);

    if (!notifications.length) {
      COMPONENTS.toast('Bildiriş yoxdur', 'info');
      return;
    }

    COMPONENTS.modal(
      `Bildirişlər`,
      notifications.map(n => `
        <div style="padding:12px 0;border-bottom:1px solid var(--color-ash-hairline)">
          <strong style="display:block;margin-bottom:4px">${n.title}</strong>
          <p style="margin:0;font-size:var(--text-body-sm);color:var(--color-iron-caption)">${n.body}</p>
          <span style="font-size:11px;color:var(--color-pewter-rule)">${new Date(n.createdAt).toLocaleString('az-AZ')}</span>
        </div>
      `).join(''),
      `<button onclick="COMPONENTS.closeModal()" class="btn-outline">Bağla</button>`
    );
  }

  function updateNotifBadge(count) {
    const badge = document.getElementById('notif-badge');
    if (!badge) return;
    if (count > 0) {
      badge.textContent = count > 99 ? '99+' : count;
      badge.style.display = 'flex';
    } else {
      badge.style.display = 'none';
    }
  }

  async function adminSwitchTab(status) {
    PAGES.renderAdminDashboard(status);
  }

  async function adminApprove(businessId, status) {
    const result = await AUTH.adminApproveBusiness(businessId);
    if (result.error) { COMPONENTS.toast(result.error, 'error'); return; }
    COMPONENTS.toast(`${result.business.name} approved ✓`, 'success');
    PAGES.renderAdminDashboard(status);
  }

  async function adminReject(businessId, status) {
    const result = await AUTH.adminRejectBusiness(businessId);
    if (result.error) { COMPONENTS.toast(result.error, 'error'); return; }
    COMPONENTS.toast(`${result.business.name} rejected`, 'success');
    PAGES.renderAdminDashboard(status);
  }

  async function uploadBusinessPhotos(files) {
    if (!files || !files.length) return;
    const token = KESF_API.getToken();
    if (!token) return;

    const progressWrap = document.getElementById('dash-photo-progress');
    const progressBar = document.getElementById('dash-photo-bar');
    const progressText = document.getElementById('dash-photo-progress-text');
    if (progressWrap) progressWrap.style.display = 'block';

    let uploaded = 0;
    for (const file of Array.from(files)) {
      if (file.size > 5 * 1024 * 1024) {
        _photoMsg(`${file.name} 5MB-dan böyükdür`, 'error'); continue;
      }
      const fd = new FormData();
      fd.append('photo', file);
      try {
        const res = await fetch('/api/business/me/photos', {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${token}` },
          body: fd,
        });
        const data = await res.json();
        if (!res.ok) { _photoMsg(data.error || 'Xəta baş verdi', 'error'); break; }
        uploaded++;
        if (progressBar) progressBar.style.width = `${(uploaded / files.length) * 100}%`;
        if (progressText) progressText.textContent = `${uploaded}/${files.length} yükləndi`;
      } catch (e) { _photoMsg('Şəbəkə xətası', 'error'); break; }
    }

    setTimeout(() => { if (progressWrap) progressWrap.style.display = 'none'; }, 1200);
    if (uploaded > 0) {
      _photoMsg(`${uploaded} foto yükləndi ✓`, 'success');
      setTimeout(() => PAGES.renderDashboard(), 900);
    }
  }

  async function deleteBusinessPhoto(index) {
    if (!confirm('Bu fotoğrafı silmək istəyirsiniz?')) return;
    const token = KESF_API.getToken();
    if (!token) return;
    try {
      const res = await fetch(`/api/business/me/photos/${index}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) return _photoMsg(data.error || 'Silinmə xətası', 'error');
      _photoMsg('Foto silindi', 'success');
      setTimeout(() => PAGES.renderDashboard(), 500);
    } catch (e) { _photoMsg('Şəbəkə xətası', 'error'); }
  }

  async function handlePhotoDrop(event) {
    event.preventDefault();
    const area = document.getElementById('dash-photo-upload-area');
    if (area) area.style.borderColor = 'var(--color-border)';
    handlePhotoSelect(event.dataTransfer?.files);
  }

  function _photoMsg(text, type) {
    const el = document.getElementById('dash-photo-msg');
    if (!el) return;
    el.style.cssText = `color:${type === 'error' ? '#e53e3e' : '#38a169'};font-size:var(--text-body-sm);padding:4px 0`;
    el.textContent = text;
    setTimeout(() => { if (el) el.textContent = ''; }, 4000);
  }

  let _pendingPhotoFiles = [];

  function handlePhotoSelect(files) {
    if (!files || !files.length) return;
    _pendingPhotoFiles = Array.from(files);
    renderPhotoPreview();
  }

  function removePendingPhoto(index) {
    _pendingPhotoFiles.splice(index, 1);
    renderPhotoPreview();
  }

  function renderPhotoPreview() {
    const wrap = document.getElementById('dash-photo-pending');
    if (!wrap) return;

    if (!_pendingPhotoFiles.length) {
      wrap.innerHTML = '';
      return;
    }

    wrap.innerHTML = `
    <div style="display:flex;flex-wrap:wrap;gap:10px;margin:12px 0">
      ${_pendingPhotoFiles.map((file, i) => `
        <div style="position:relative;width:100px;height:100px;border-radius:8px;overflow:hidden;border:1px solid var(--color-border)">
          <img src="${URL.createObjectURL(file)}" style="width:100%;height:100%;object-fit:cover">
          <button onclick="APP.removePendingPhoto(${i})"
            style="position:absolute;top:4px;right:4px;background:rgba(0,0,0,0.7);color:#fff;border:none;border-radius:50%;width:22px;height:22px;cursor:pointer;font-size:11px;line-height:22px">✕</button>
        </div>
      `).join('')}
    </div>
    <button onclick="APP.confirmUploadPhotos()" class="btn-primary">Yüklə (${_pendingPhotoFiles.length})</button>
    <button onclick="APP.cancelPendingPhotos()" class="btn-outline">Ləğv et</button>
  `;
  }

  function cancelPendingPhotos() {
    _pendingPhotoFiles = [];
    renderPhotoPreview();
    const input = document.getElementById('dash-photo-input');
    if (input) input.value = '';
  }

  async function confirmUploadPhotos() {
    const files = _pendingPhotoFiles;
    _pendingPhotoFiles = [];
    renderPhotoPreview();
    const input = document.getElementById('dash-photo-input');
    if (input) input.value = '';
    await uploadBusinessPhotos(files);
  }

  function addTableRow() {
    const list = document.getElementById('dash-tables-list');
    if (!list) return;
    const idx = list.children.length;
    const div = document.createElement('div');
    div.className = 'dash-table-row';
    div.dataset.index = idx;
    div.style.cssText = 'display:flex;align-items:center;gap:8px;background:var(--color-surface-2);padding:8px 10px;border-radius:6px';
    div.innerHTML = `
    <span style="font-size:var(--text-body-sm);color:var(--color-iron-caption);min-width:56px">Stol ${idx + 1}</span>
    <input type="number" class="table-seats-input settings-input" value="4" min="1" max="50"
      style="width:80px;margin:0;padding:4px 8px"
      oninput="APP.updateTableTotal()"
      placeholder="Oturacaq">
    <span style="font-size:11px;color:var(--color-iron-caption)">oturacaq</span>
    <button onclick="APP.removeTableRow(this)" style="margin-left:auto;background:none;border:none;color:var(--color-iron-caption);cursor:pointer;font-size:16px;line-height:1">✕</button>
  `;
    list.appendChild(div);
    updateTableTotal();
  }

  function removeTableRow(btn) {
    const row = btn.closest('.dash-table-row');
    if (!row) return;
    row.remove();
    // Stol nömrələrini yenilə
    document.querySelectorAll('.dash-table-row').forEach((r, i) => {
      const label = r.querySelector('span');
      if (label) label.textContent = `Stol ${i + 1}`;
      r.dataset.index = i;
    });
    updateTableTotal();
  }

  function updateTableTotal() {
    const inputs = document.querySelectorAll('.table-seats-input');
    let totalTables = inputs.length;
    let totalSeats = 0;
    inputs.forEach(inp => { totalSeats += Math.max(1, parseInt(inp.value, 10) || 0); });
    const el = document.getElementById('dash-table-total');
    if (el) el.innerHTML = `<strong>${totalTables} stol · ${totalSeats} oturacaq</strong>`;
  }

  function onCategoryChange(val) {
    const container = document.getElementById('dash-restaurant-features');
    if (!container) return;
    if (val === 'restaurant' || val === 'teahouse') {
      if (!container.innerHTML.trim()) {
        container.innerHTML = `
        <div class="settings-row">
          <label>Restoran Xüsusiyyətləri</label>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:12px">
            <div>
              <label style="font-size:11px;color:var(--color-iron-caption);text-transform:uppercase;letter-spacing:.05em">Mərtəbə sayı</label>
              <input type="number" id="dash-floors" value="1" min="1" max="20" class="settings-input" style="margin-top:4px">
            </div>
            <div style="display:flex;align-items:center;gap:10px;padding-top:20px">
              <input type="checkbox" id="dash-terrace" style="width:18px;height:18px;cursor:pointer">
              <label for="dash-terrace" style="font-size:var(--text-body-sm);text-transform:none;letter-spacing:0;cursor:pointer;margin:0">🌿 Terras var</label>
            </div>
          </div>
          <label style="font-size:11px;color:var(--color-iron-caption);text-transform:uppercase;letter-spacing:.05em;display:block;margin-bottom:8px">
            Stollar — Cəmi: <span id="dash-table-total"><strong>0 stol · 0 oturacaq</strong></span>
          </label>
          <div id="dash-tables-list" style="display:flex;flex-direction:column;gap:6px;margin-bottom:10px"></div>
          <button onclick="APP.addTableRow()" class="btn-outline" style="width:100%;padding:8px;font-size:var(--text-body-sm)">+ Stol əlavə et</button>
        </div>
      `;
      }
    } else {
      container.innerHTML = '';
    }
  }

  async function adminActivatePremium(businessId, status) {
    if (!confirm('Bu biznes üçün Premium planı aktivləşdirilsin?')) return;
    try {
      await KESF_API.request(`/admin/businesses/${businessId}/premium`, { method: 'POST' });
      COMPONENTS.toast('Premium aktivləşdirildi ✓', 'success');
      PAGES.renderAdminDashboard(status);
    } catch (e) {
      COMPONENTS.toast(e.message || 'Xəta', 'error');
    }
  }

  async function adminDowngradePlan(businessId, status) {
    if (!confirm('Bu biznes Basic plana qaytarılsın?')) return;
    try {
      await KESF_API.request(`/admin/businesses/${businessId}/downgrade`, { method: 'POST' });
      COMPONENTS.toast('Basic plana qaytarıldı', 'info');
      PAGES.renderAdminDashboard(status);
    } catch (e) {
      COMPONENTS.toast(e.message || 'Xəta', 'error');
    }
  }

  return {
    init, doSearch, applyFilter, goToPage, clearFilters, toggleFilters,
    toggleBookmark, showReviewModal, submitReview, loadMoreReviews, toggleHelpful,
    showReservationModal, submitReservation,
    _resPickerSwitchFloor, _resPickerSelect, _resPickerClear, _resPickerRefreshAvailability,
    selectBusinessPlan,
    openPhotoLightbox, _lightboxNav,
    showLogin, doLogin, showRegister, doRegister, registerBusiness, doBusinessLogin, updatePasswordStrength,
    toggleUserMenu, toggleMobileMenu, closeMobileMenu,
    switchProfileTab, updateProfile, changePassword, saveBusiness,
    submitContact,
    openMaps, copyLink, shareWhatsApp,
    adminSwitchTab, adminApprove, adminReject,
    uploadBusinessPhotos, deleteBusinessPhoto, handlePhotoDrop,
    handlePhotoSelect, removePendingPhoto, cancelPendingPhotos, confirmUploadPhotos,
    acceptReservation, declineReservation,
    showNotifications, updateNotifBadge,
    openChat, showChatModal, sendChatMessage, showInbox,
    addTableRow, removeTableRow, updateTableTotal, onCategoryChange, requestPremium, adminActivatePremium, adminDowngradePlan,
  };
})();
