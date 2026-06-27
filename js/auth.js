// ===== KESF AUTH + PERSISTENCE LAYER =====
// Backend-first storage. The Express API persists users, sessions, reviews,
// bookmarks, business profiles, and contact messages in SQLite. Local storage
// remains as a cache/fallback so the static frontend keeps working offline.

const AUTH = (() => {
  const KEYS = {
    USERS: 'kesf_users',
    SESSION: 'kesf_session',
    REVIEWS: 'kesf_reviews',
    BOOKMARKS: 'kesf_bookmarks',
    RATE_LIMIT: 'kesf_rate',
    BUSINESSES: 'kesf_businesses',
    RESERVATIONS: 'kesf_reservations',
    BUSINESS_PLAN: 'kesf_business_plan',
  };

  const PBKDF2_ITERATIONS = 100000;
  const apiEnabled = () => typeof KESF_API !== 'undefined';
  const genId = () => Date.now().toString(36) + Math.random().toString(36).substr(2, 9);

  function bufToHex(buf) {
    return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
  }
  function hexToBuf(hex) {
    const bytes = new Uint8Array(hex.length / 2);
    for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.substr(i * 2, 2), 16);
    return bytes;
  }
  function randomSaltHex(bytes = 16) {
    const arr = new Uint8Array(bytes);
    crypto.getRandomValues(arr);
    return bufToHex(arr);
  }
  async function deriveHash(password, saltHex) {
    const enc = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey('raw', enc.encode(password), { name: 'PBKDF2' }, false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: hexToBuf(saltHex), iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' }, keyMaterial, 256);
    return bufToHex(bits);
  }
  async function hashPassword(password) {
    const salt = randomSaltHex();
    return `${salt}:${await deriveHash(password, salt)}`;
  }
  async function verifyPassword(password, stored) {
    if (!stored || typeof stored !== 'string' || !stored.includes(':')) return false;
    const [salt, expectedHash] = stored.split(':');
    const candidateHash = await deriveHash(password, salt);
    if (candidateHash.length !== expectedHash.length) return false;
    let diff = 0;
    for (let i = 0; i < candidateHash.length; i++) diff |= candidateHash.charCodeAt(i) ^ expectedHash.charCodeAt(i);
    return diff === 0;
  }

  function readJson(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key) || JSON.stringify(fallback)); } catch (e) { return fallback; }
  }
  function writeJson(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
  }
  function upsertById(key, item) {
    const rows = readJson(key, []);
    const idx = rows.findIndex(r => r.id === item.id);
    if (idx >= 0) rows[idx] = { ...rows[idx], ...item };
    else rows.push(item);
    writeJson(key, rows);
    return item;
  }
  function cacheUser(user) {
    if (!user) return null;
    return upsertById(KEYS.USERS, {
      id: user.id,
      name: user.name,
      email: user.email,
      userType: user.userType || user.user_type || 'user',
      phone: user.phone || '',
      avatar: user.avatar,
      created: user.createdAt || user.created_at || Date.now(),
      reviewCount: user.reviewCount || 0,
      businessName: user.businessName,
      businessCategory: user.businessCategory,
      businessCity: user.businessCity,
      subscriptionPlan: user.subscriptionPlan || user.subscription_plan,
      verified: !!user.verified,
    });
  }
  function cacheBusiness(business) {
    if (!business) return null;
    return upsertById(KEYS.BUSINESSES, {
      id: business.id,
      ownerId: business.ownerId || business.owner_id,
      name: business.name,
      category: business.category,
      city: business.city,
      address: business.address || '',
      phone: business.phone || '',
      website: business.website || '',
      description: business.description || '',
      verified: !!business.verified,
      subscriptionPlan: business.subscriptionPlan || business.subscription_plan || 'basic',
      views: business.views || 0,
      created: business.createdAt || business.created_at || Date.now(),
    });
  }
  function cacheSession(token, user) {
    if (apiEnabled()) KESF_API.setToken(token);
    const s = {
      userId: user.id,
      userType: user.userType || 'user',
      token,
      api: !!token,
      created: Date.now(),
      expires: Date.now() + 7 * 24 * 60 * 60 * 1000,
    };
    writeJson(KEYS.SESSION, s);
    return s;
  }
  function cacheReviews(placeId, reviews) {
    const local = readJson(KEYS.REVIEWS, []).filter(r => r.placeId !== placeId);
    writeJson(KEYS.REVIEWS, [...local, ...reviews]);
  }
  function currentUserId() {
    const s = getSession();
    return s ? s.userId : null;
  }

  function sanitize(str) {
    if (typeof str !== 'string') return '';
    return str.trim().replace(/[<>"']/g, '').substring(0, 200);
  }
  function sanitizeLong(str, max = 2000) {
    if (typeof str !== 'string') return '';
    return str.trim().replace(/[<>]/g, '').substring(0, max);
  }
  function validateEmail(e) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e); }
  function validatePhone(p) { return /^\+?[\d\s\-()]{7,20}$/.test(p); }
  function validatePassword(p) {
    if (!p || p.length < 8) return 'Password must be at least 8 characters';
    if (!/[A-Za-z]/.test(p)) return 'Password must contain letters';
    if (!/[0-9]/.test(p)) return 'Password must contain numbers';
    return null;
  }
  function passwordStrength(p) {
    if (!p) return 0;
    let score = 0;
    if (p.length >= 8) score++;
    if (p.length >= 12) score++;
    if (/[A-Z]/.test(p) && /[a-z]/.test(p)) score++;
    if (/[0-9]/.test(p)) score++;
    if (/[^A-Za-z0-9]/.test(p)) score++;
    return Math.min(score, 5);
  }

  function getUsers() { return readJson(KEYS.USERS, []); }
  function saveUsers(users) { writeJson(KEYS.USERS, users); }
  function getBusinesses() { return readJson(KEYS.BUSINESSES, []); }
  function saveBusinesses(list) { writeJson(KEYS.BUSINESSES, list); }
  function getReviews() { return readJson(KEYS.REVIEWS, []); }

  function checkRateLimit(id) {
    try {
      const limits = readJson(KEYS.RATE_LIMIT, {});
      const now = Date.now(), win = 15 * 60 * 1000;
      if (!limits[id]) limits[id] = { attempts: 0, first: now };
      if (now - limits[id].first > win) limits[id] = { attempts: 0, first: now };
      limits[id].attempts++;
      writeJson(KEYS.RATE_LIMIT, limits);
      return limits[id].attempts <= 5;
    } catch (e) { return true; }
  }
  function getRateLimitRemaining(id) {
    const limits = readJson(KEYS.RATE_LIMIT, {});
    if (!limits[id]) return 0;
    const win = 15 * 60 * 1000;
    const elapsed = Date.now() - limits[id].first;
    return elapsed > win ? 0 : Math.max(0, Math.ceil((win - elapsed) / 60000));
  }
  function resetRateLimit(id) {
    const limits = readJson(KEYS.RATE_LIMIT, {});
    delete limits[id];
    writeJson(KEYS.RATE_LIMIT, limits);
  }

  function getSession() {
    try {
      const s = JSON.parse(localStorage.getItem(KEYS.SESSION));
      if (!s) return null;
      if (Date.now() > s.expires) { logout(); return null; }
      return s;
    } catch (e) { return null; }
  }
  function getCurrentUser() {
    const s = getSession();
    if (!s) return null;
    return getUsers().find(u => u.id === s.userId) || null;
  }
  function logout() {
    localStorage.removeItem(KEYS.SESSION);
    if (apiEnabled()) KESF_API.setToken('');
    window.dispatchEvent(new CustomEvent('kesf:logout'));
  }

  async function hydrateFromApi({ refresh = false } = {}) {
    if (!apiEnabled() || !KESF_API.getToken()) return { offline: true };
    try {
      const data = await KESF_API.request('/auth/me');
      const user = cacheUser(data.user);
      const business = cacheBusiness(data.business);
      if (business && user) {
        Object.assign(user, {
          businessName: business.name,
          businessCategory: business.category,
          businessCity: business.city,
          subscriptionPlan: business.subscriptionPlan,
          verified: business.verified,
        });
        cacheUser(user);
        writeJson(KEYS.BUSINESS_PLAN, business.subscriptionPlan || 'basic');
      }

      const bookmarks = await KESF_API.request('/bookmarks').catch(() => null);
      if (bookmarks && user) {
        const all = readJson(KEYS.BOOKMARKS, {});
        all[user.id] = bookmarks.placeIds || [];
        writeJson(KEYS.BOOKMARKS, all);
      }

      const myReviews = await KESF_API.request('/users/me/reviews').catch(() => null);
      if (myReviews) {
        const otherReviews = getReviews().filter(r => r.userId !== user.id);
        writeJson(KEYS.REVIEWS, [...otherReviews, ...myReviews.reviews]);
      }

      if (user.userType === 'business') {
        const reservations = await KESF_API.request('/reservations/me').catch(() => null);
        if (reservations) writeJson(KEYS.RESERVATIONS, reservations.reservations || []);
      }

      if (refresh && typeof APP !== 'undefined') {
        setTimeout(() => ROUTER.navigate(location.pathname + location.search, false), 50);
      }
      return { success: true, user, business };
    } catch (e) {
      if (e.status === 401) logout();
      return { offline: true, error: e.message };
    }
  }

  async function registerUser(data) {
    if (apiEnabled()) {
      try {
        const result = await KESF_API.request('/auth/register', { method: 'POST', body: data });
        const user = cacheUser(result.user);
        const session = cacheSession(result.token, user);
        await hydrateFromApi();
        window.dispatchEvent(new CustomEvent('kesf:login', { detail: { user, session } }));
        return { success: true, user: getCurrentUser() || user, session };
      } catch (e) {
        if (e.status || e.message === 'Failed to fetch') return { error: e.message === 'Failed to fetch' ? 'API is offline. Start the backend on port 4000.' : e.message };
      }
    }
    return registerUserLocal(data);
  }

  async function loginUser(email, password) {
    if (apiEnabled()) {
      try {
        const result = await KESF_API.request('/auth/login', { method: 'POST', body: { email, password } });
        const user = cacheUser(result.user);
        const session = cacheSession(result.token, user);
        await hydrateFromApi();
        window.dispatchEvent(new CustomEvent('kesf:login', { detail: { user, session } }));
        return { success: true, user: getCurrentUser() || user, session };
      } catch (e) {
        if (e.status || e.message === 'Failed to fetch') return { error: e.message === 'Failed to fetch' ? 'API is offline. Start the backend on port 4000.' : e.message };
      }
    }
    return loginUserLocal(email, password);
  }

  async function registerUserLocal(data) {
    const { name, email, password, userType = 'user' } = data;
    if (!sanitize(name) || sanitize(name).length < 2) return { error: 'Name must be at least 2 characters' };
    if (!validateEmail(email)) return { error: 'Invalid email address' };
    const pwErr = validatePassword(password);
    if (pwErr) return { error: pwErr };
    const users = getUsers();
    if (users.find(u => u.email.toLowerCase() === email.toLowerCase())) return { error: 'Email already registered' };

    const user = {
      id: genId(), name: sanitize(name), email: email.toLowerCase(),
      passwordHash: await hashPassword(password), userType,
      avatar: `https://ui-avatars.com/api/?name=${encodeURIComponent(sanitize(name))}&background=181818&color=fff`,
      created: Date.now(), reviewCount: 0, bookmarks: [],
      phone: data.phone ? sanitize(data.phone) : '',
    };

    if (userType === 'business') {
      const businessId = genId();
      user.businessId = businessId;
      user.businessName = sanitize(data.businessName);
      user.businessCategory = data.businessCategory || 'restaurant';
      user.businessCity = data.businessCity || 'baku';
      user.verified = false;
      cacheBusiness({
        id: businessId,
        ownerId: user.id,
        name: user.businessName,
        category: user.businessCategory,
        city: user.businessCity,
        address: sanitize(data.businessAddress || ''),
        phone: sanitize(data.businessPhone || ''),
        website: sanitize(data.businessWebsite || ''),
        description: sanitizeLong(data.businessDescription || '', 600),
        verified: false,
        created: Date.now(),
        views: 0,
      });
    }

    users.push(user);
    saveUsers(users);
    const session = cacheSession('', user);
    window.dispatchEvent(new CustomEvent('kesf:login', { detail: { user, session } }));
    return { success: true, user, session };
  }

  async function loginUserLocal(email, password) {
    const rateKey = (email || '').toLowerCase();
    if (!checkRateLimit(rateKey)) return { error: `Too many attempts. Please wait ${getRateLimitRemaining(rateKey) || 15} minute(s) and try again.` };
    if (!validateEmail(email)) return { error: 'Invalid email' };
    const user = getUsers().find(u => u.email.toLowerCase() === email.toLowerCase());
    if (!user || !(await verifyPassword(password, user.passwordHash))) return { error: 'Invalid email or password' };
    resetRateLimit(rateKey);
    const session = cacheSession('', user);
    window.dispatchEvent(new CustomEvent('kesf:login', { detail: { user, session } }));
    return { success: true, user, session };
  }

  async function updateUser(userId, updates) {
    if (apiEnabled() && KESF_API.getToken()) {
      try {
        const data = await KESF_API.request('/auth/me', { method: 'PATCH', body: updates });
        return { success: true, user: cacheUser(data.user) };
      } catch (e) { return { error: e.message }; }
    }
    const users = getUsers();
    const idx = users.findIndex(u => u.id === userId);
    if (idx === -1) return { error: 'User not found' };
    const safeUpdates = {};
    if (updates.name) safeUpdates.name = sanitize(updates.name);
    if (updates.phone !== undefined) safeUpdates.phone = sanitize(updates.phone);
    if (updates.avatar) safeUpdates.avatar = updates.avatar;
    users[idx] = { ...users[idx], ...safeUpdates };
    saveUsers(users);
    return { success: true, user: users[idx] };
  }

  async function changePassword(userId, currentPassword, newPassword) {
    if (apiEnabled() && KESF_API.getToken()) {
      try {
        await KESF_API.request('/auth/change-password', { method: 'POST', body: { currentPassword, newPassword } });
        return { success: true };
      } catch (e) { return { error: e.message }; }
    }
    const users = getUsers();
    const idx = users.findIndex(u => u.id === userId);
    if (idx === -1) return { error: 'User not found' };
    if (!(await verifyPassword(currentPassword, users[idx].passwordHash))) return { error: 'Current password is incorrect' };
    const pwErr = validatePassword(newPassword);
    if (pwErr) return { error: pwErr };
    users[idx].passwordHash = await hashPassword(newPassword);
    saveUsers(users);
    return { success: true };
  }

  function getAllReviewsForPlace(placeId) {
    const seeded = (typeof SEED_REVIEWS !== 'undefined') ? SEED_REVIEWS.filter(r => r.placeId === placeId) : [];
    const userReviews = getReviews().filter(r => r.placeId === placeId);
    return [...userReviews, ...seeded].sort((a, b) => b.date - a.date);
  }
  function syncPlaceReviews(placeId) {
    if (!apiEnabled()) return;
    KESF_API.request(`/places/${placeId}/reviews?page=1&pageSize=50`)
      .then(data => cacheReviews(placeId, data.reviews || []))
      .catch(() => { });
  }
  function getReviewsForPlace(placeId) {
    syncPlaceReviews(placeId);
    return getAllReviewsForPlace(placeId);
  }
  function getUserReviewForPlace(placeId) {
    const userId = currentUserId();
    if (!userId) return null;
    return getReviews().find(r => r.placeId === placeId && r.userId === userId) || null;
  }
  async function addReview(placeId, rating, text, userName) {
    const session = getSession();
    if (!session) return { error: 'Must be logged in' };
    if (apiEnabled() && KESF_API.getToken()) {
      try {
        const data = await KESF_API.request(`/places/${placeId}/reviews`, { method: 'POST', body: { rating, text } });
        const reviews = getReviews();
        reviews.push(data.review);
        writeJson(KEYS.REVIEWS, reviews);
        return { success: true, review: data.review };
      } catch (e) { return { error: e.message }; }
    }
    const reviews = getReviews();
    if (reviews.find(r => r.placeId === placeId && r.userId === session.userId)) return { error: 'You already reviewed this place' };
    const cleanText = sanitizeLong(text, 500);
    if (cleanText.length < 10) return { error: 'Review must be at least 10 characters' };
    const rNum = Math.max(1, Math.min(5, parseInt(rating) || 0));
    if (!rNum) return { error: 'Please select a rating' };
    const review = { id: genId(), placeId, userId: session.userId, userName: sanitize(userName), rating: rNum, text: cleanText, date: Date.now(), helpful: 0 };
    reviews.push(review);
    writeJson(KEYS.REVIEWS, reviews);
    return { success: true, review };
  }
  async function toggleHelpful(reviewId) {
    const session = getSession();
    if (!session) return { error: 'Must be logged in' };
    if (String(reviewId).startsWith('seed')) return { error: 'Seed reviews cannot be voted on yet' };
    if (apiEnabled() && KESF_API.getToken()) {
      try { return await KESF_API.request(`/reviews/${reviewId}/helpful`, { method: 'POST' }); }
      catch (e) { return { error: e.message }; }
    }
    const reviews = getReviews();
    const review = reviews.find(r => r.id === reviewId);
    if (!review) return { error: 'Review not found' };
    if (!review.helpfulUsers) review.helpfulUsers = [];
    const idx = review.helpfulUsers.indexOf(session.userId);
    if (idx > -1) {
      review.helpfulUsers.splice(idx, 1);
      review.helpful = Math.max(0, (review.helpful || 0) - 1);
    } else {
      review.helpfulUsers.push(session.userId);
      review.helpful = (review.helpful || 0) + 1;
    }
    writeJson(KEYS.REVIEWS, reviews);
    return { success: true, helpful: review.helpful, active: idx === -1 };
  }

  function getBookmarks() {
    const s = getSession();
    if (!s) return [];
    return readJson(KEYS.BOOKMARKS, {})[s.userId] || [];
  }
  async function toggleBookmark(placeId) {
    const s = getSession();
    if (!s) return { error: 'Must be logged in' };
    if (apiEnabled() && KESF_API.getToken()) {
      try {
        const result = await KESF_API.request(`/bookmarks/${placeId}/toggle`, { method: 'POST' });
        const all = readJson(KEYS.BOOKMARKS, {});
        const list = all[s.userId] || [];
        all[s.userId] = result.bookmarked
          ? [...new Set([...list, placeId])]
          : list.filter(id => id !== placeId);
        writeJson(KEYS.BOOKMARKS, all);
        return result;
      } catch (e) { return { error: e.message }; }
    }
    const all = readJson(KEYS.BOOKMARKS, {});
    if (!all[s.userId]) all[s.userId] = [];
    const idx = all[s.userId].indexOf(placeId);
    if (idx > -1) {
      all[s.userId].splice(idx, 1);
      writeJson(KEYS.BOOKMARKS, all);
      return { bookmarked: false };
    }
    all[s.userId].push(placeId);
    writeJson(KEYS.BOOKMARKS, all);
    return { bookmarked: true };
  }
  function isBookmarked(placeId) { return getBookmarks().includes(placeId); }

  function getBusinessByOwner(userId) {
    return getBusinesses().find(b => b.ownerId === userId) || null;
  }
  async function updateBusiness(businessId, updates) {
    if (apiEnabled() && KESF_API.getToken()) {
      try {
        const data = await KESF_API.request('/business/me', { method: 'PATCH', body: updates });
        const business = cacheBusiness(data.business);
        const user = getCurrentUser();
        if (user) cacheUser({ ...user, businessName: business.name, businessCategory: business.category, businessCity: business.city, subscriptionPlan: business.subscriptionPlan, verified: business.verified });
        return { success: true, business };
      } catch (e) { return { error: e.message }; }
    }
    const list = getBusinesses();
    const idx = list.findIndex(b => b.id === businessId);
    if (idx === -1) return { error: 'Business not found' };
    const safe = {};
    if (updates.name) safe.name = sanitize(updates.name);
    if (updates.category) safe.category = updates.category;
    if (updates.city) safe.city = updates.city;
    if (updates.address !== undefined) safe.address = sanitize(updates.address);
    if (updates.phone !== undefined) safe.phone = sanitize(updates.phone);
    if (updates.website !== undefined) safe.website = sanitize(updates.website);
    if (updates.description !== undefined) safe.description = sanitizeLong(updates.description, 600);
    list[idx] = { ...list[idx], ...safe };
    saveBusinesses(list);
    return { success: true, business: list[idx] };
  }
  function incrementBusinessViews(businessId) {
    if (apiEnabled()) KESF_API.request(`/business/${businessId}/view`, { method: 'POST' }).catch(() => { });
    const list = getBusinesses();
    const idx = list.findIndex(b => b.id === businessId);
    if (idx === -1) return;
    list[idx].views = (list[idx].views || 0) + 1;
    saveBusinesses(list);
  }

  async function submitContact(data) {
    if (apiEnabled()) {
      try {
        await KESF_API.request('/contact', { method: 'POST', body: data });
        return { success: true };
      } catch (e) {
        if (e.status) return { error: e.message };
      }
    }
    const messages = readJson('kesf_contact_messages', []);
    messages.push({
      id: Date.now().toString(36),
      name: sanitize(data.name),
      email: data.email.toLowerCase(),
      subject: data.subject || 'general',
      message: sanitizeLong(data.message, 2000),
      date: Date.now(),
    });
    writeJson('kesf_contact_messages', messages);
    return { success: true };
  }

  function getReservations() {
    return readJson(KEYS.RESERVATIONS, []);
  }

  function getReservationsForBusiness(business) {
    const reservations = getReservations();
    if (!business) return reservations;
    return reservations.filter(r =>
      r.businessId === business.id ||
      r.placeName === business.name ||
      (r.category === business.category && r.city === business.city)
    );
  }

  async function createReservation(data) {
    if (apiEnabled()) {
      try {
        const result = await KESF_API.request('/reservations', { method: 'POST', body: data });
        const reservations = getReservations();
        reservations.unshift(result.reservation);
        writeJson(KEYS.RESERVATIONS, reservations);
        return { success: true, reservation: result.reservation };
      } catch (e) {
        if (e.status) return { error: e.message };
      }
    }

    const reservation = {
      id: genId(),
      placeId: data.placeId,
      placeName: data.placeName || 'Unknown place',
      category: data.category || '',
      city: data.city || '',
      name: sanitize(data.name),
      phone: sanitize(data.phone),
      date: data.date,
      time: data.time,
      guests: parseInt(data.guests, 10),
      occasion: data.occasion || 'casual',
      notes: sanitizeLong(data.notes || '', 500),
      status: 'new',
      created: Date.now(),
    };
    const reservations = getReservations();
    reservations.unshift(reservation);
    writeJson(KEYS.RESERVATIONS, reservations);
    return { success: true, reservation };
  }

  function getBusinessPlan() {
    const user = getCurrentUser();
    const business = user ? getBusinessByOwner(user.id) : null;
    return (business && business.subscriptionPlan) || localStorage.getItem(KEYS.BUSINESS_PLAN) || 'basic';
  }

  // ===== CHAT =====
  async function startConversation(businessId) {
    if (!apiEnabled() || !KESF_API.getToken()) return { error: 'Çat üçün login lazımdır.' };
    try {
      const data = await KESF_API.request('/chat/start', { method: 'POST', body: { businessId } });
      return { success: true, conversation: data.conversation };
    } catch (e) { return { error: e.message }; }
  }

  async function getConversations() {
    if (!apiEnabled() || !KESF_API.getToken()) return { conversations: [] };
    try { return await KESF_API.request('/chat'); }
    catch (e) { return { conversations: [] }; }
  }

  async function getMessages(conversationId) {
    if (!apiEnabled() || !KESF_API.getToken()) return { messages: [] };
    try { return await KESF_API.request(`/chat/${conversationId}/messages`); }
    catch (e) { return { messages: [] }; }
  }

  async function sendMessage(conversationId, body) {
    if (!apiEnabled() || !KESF_API.getToken()) return { error: 'Login lazımdır.' };
    try {
      const data = await KESF_API.request(`/chat/${conversationId}/messages`, { method: 'POST', body: { body } });
      return { success: true, message: data.message };
    } catch (e) { return { error: e.message }; }
  }

  async function adminListBusinesses(status = 'pending') {
    if (!apiEnabled() || !KESF_API.getToken()) return { error: 'Admin tools require the backend API to be running.' };
    try {
      const data = await KESF_API.request(`/admin/businesses?status=${encodeURIComponent(status)}`);
      return { success: true, businesses: data.businesses };
    } catch (e) {
      return { error: e.message };
    }
  }

  async function adminGetStats() {
    if (!apiEnabled() || !KESF_API.getToken()) return { error: 'Admin tools require the backend API to be running.' };
    try {
      return { success: true, ...(await KESF_API.request('/admin/stats')) };
    } catch (e) {
      return { error: e.message };
    }
  }

  async function adminApproveBusiness(businessId) {
    if (!apiEnabled() || !KESF_API.getToken()) return { error: 'Admin tools require the backend API to be running.' };
    try {
      const data = await KESF_API.request(`/admin/businesses/${businessId}/approve`, { method: 'POST' });
      return { success: true, business: data.business };
    } catch (e) {
      return { error: e.message };
    }
  }

  async function adminRejectBusiness(businessId) {
    if (!apiEnabled() || !KESF_API.getToken()) return { error: 'Admin tools require the backend API to be running.' };
    try {
      const data = await KESF_API.request(`/admin/businesses/${businessId}/reject`, { method: 'POST' });
      return { success: true, business: data.business };
    } catch (e) {
      return { error: e.message };
    }
  }

  async function updateReservationStatus(reservationId, status) {
    if (!apiEnabled() || !KESF_API.getToken()) return { error: 'Backend required' };
    try {
      const data = await KESF_API.request(`/reservations/${reservationId}/status`, {
        method: 'PATCH',
        body: { status },
      });
      return { success: true, reservation: data.reservation };
    } catch (e) {
      return { error: e.message };
    }
  }

  async function getNotifications() {
    if (!apiEnabled() || !KESF_API.getToken()) return { notifications: [], unreadCount: 0 };
    try {
      return await KESF_API.request('/reservations/notifications');
    } catch (e) {
      return { notifications: [], unreadCount: 0 };
    }
  }

  async function markNotificationsRead() {
    if (!apiEnabled() || !KESF_API.getToken()) return;
    try {
      await KESF_API.request('/reservations/notifications/read-all', { method: 'POST' });
    } catch (e) { }
  }

  async function selectBusinessPlan(plan) {
    const plans = ['basic', 'medium', 'premium'];
    if (!plans.includes(plan)) return { error: 'Invalid subscription plan' };

    if (apiEnabled() && KESF_API.getToken()) {
      try {
        const data = await KESF_API.request('/business/me/subscription', { method: 'PATCH', body: { plan } });
        const business = cacheBusiness(data.business);
        const user = getCurrentUser();
        if (user) cacheUser({ ...user, subscriptionPlan: business.subscriptionPlan });
        localStorage.setItem(KEYS.BUSINESS_PLAN, business.subscriptionPlan || plan);
        return { success: true, plan: business.subscriptionPlan || plan, business };
      } catch (e) { return { error: e.message }; }
    }

    localStorage.setItem(KEYS.BUSINESS_PLAN, plan);
    const user = getCurrentUser();
    const business = user ? getBusinessByOwner(user.id) : null;
    if (business) {
      business.subscriptionPlan = plan;
      cacheBusiness(business);
    }
    return { success: true, plan };
  }

  return {
    hydrateFromApi,
    registerUser, loginUser, logout, getCurrentUser, getSession, updateUser, changePassword,
    addReview, getReviewsForPlace, getUserReviewForPlace, toggleHelpful,
    getBookmarks, toggleBookmark, isBookmarked,
    getBusinessByOwner, updateBusiness, incrementBusinessViews,
    submitContact, createReservation, getReservationsForBusiness, getBusinessPlan, selectBusinessPlan,
    sanitize, sanitizeLong, validateEmail, validatePhone, validatePassword, passwordStrength,
    getRateLimitRemaining, adminListBusinesses, adminGetStats, adminApproveBusiness, adminRejectBusiness, updateReservationStatus, getNotifications, markNotificationsRead, startConversation, getConversations, getMessages, sendMessage,
  };
})();
